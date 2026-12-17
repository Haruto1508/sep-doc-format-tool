use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Deserialize, Serialize, Default)]
struct Node {
    #[serde(rename = "type")]
    kind: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    attrs: Option<BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    children: Option<Vec<Node>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    raw: Option<String>,
}

#[derive(Deserialize, Serialize)]
struct Change {
    node: Node,
    #[serde(skip_serializing)]
    actions: Vec<Value>,
}

fn units(n: f64, scale: f64) -> String {
    ((n * scale).round() as i64).to_string()
}
const TWIPS: f64 = 1440.0 / 2.54;

impl Node {
    fn children_mut(&mut self) -> &mut Vec<Node> {
        self.children.get_or_insert_default()
    }
    fn attrs_mut(&mut self) -> &mut BTreeMap<String, String> {
        self.attrs.get_or_insert_default()
    }
    fn ensure(&mut self, name: &str) -> &mut Self {
        let nodes = self.children_mut();
        let index = nodes
            .iter()
            .position(|n| n.name == name)
            .unwrap_or_else(|| {
                let pos = if matches!(name, "w:pPr" | "w:rPr") {
                    0
                } else {
                    nodes.len()
                };
                nodes.insert(
                    pos,
                    Node {
                        kind: "element".into(),
                        name: name.into(),
                        attrs: Some(BTreeMap::new()),
                        children: Some(vec![]),
                        ..Self::default()
                    },
                );
                pos
            });
        &mut nodes[index]
    }
    fn order(&mut self, keys: &[&str]) {
        self.children_mut()
            .sort_by_key(|n| keys.iter().position(|&s| s == n.name).unwrap_or(keys.len()));
    }
    fn set(&mut self, name: &str, value: &str) {
        self.ensure(name)
            .attrs_mut()
            .insert("w:val".into(), value.to_owned());
    }
    fn toggle(&mut self, name: &str, value: &Value) {
        if let Some(b) = value.as_bool() {
            self.set(name, if b { "1" } else { "0" });
        }
    }

    fn page(&mut self, a: &Value) {
        if let (Some(w), Some(h)) = (a["paperWidthCm"].as_f64(), a["paperHeightCm"].as_f64()) {
            let attrs = self.ensure("w:pgSz").attrs_mut();
            attrs.insert("w:w".into(), units(w, TWIPS));
            attrs.insert("w:h".into(), units(h, TWIPS));
            if w > h {
                attrs.insert("w:orient".into(), "landscape".into());
            } else {
                attrs.remove("w:orient");
            }
        }
        for (key, attr) in [
            ("marginLeftCm", "w:left"),
            ("marginRightCm", "w:right"),
            ("marginTopCm", "w:top"),
            ("marginBottomCm", "w:bottom"),
            ("headerDistanceCm", "w:header"),
            ("footerDistanceCm", "w:footer"),
        ] {
            if let Some(v) = a[key].as_f64() {
                self.ensure("w:pgMar")
                    .attrs_mut()
                    .insert(attr.into(), units(v, TWIPS));
            }
        }
        self.order(&[
            "w:headerReference",
            "w:footerReference",
            "w:footnotePr",
            "w:endnotePr",
            "w:type",
            "w:pgSz",
            "w:pgMar",
        ]);
    }

    fn paragraph(&mut self, a: &Value) {
        if let Some(id) = a["numberId"].as_u64() {
            let numbering = self.ensure("w:numPr");
            numbering.set("w:ilvl", "0");
            numbering.set("w:numId", &id.to_string());
            numbering.order(&["w:ilvl", "w:numId"]);
        }
        if let Some(style) = a["namedStyleType"].as_str() {
            let id = match style {
                "TITLE" => "Title".into(),
                "SUBTITLE" => "Subtitle".into(),
                s if s.starts_with("HEADING_") => format!("Heading{}", &s[8..]),
                _ => "Normal".into(),
            };
            self.set("w:pStyle", &id);
        }
        if let Some(align) = a["alignment"].as_str() {
            let alignment = match align {
                "Left" => "left",
                "Right" => "right",
                "Center" => "center",
                "Justify" => "both",
                _ => "",
            };
            if !alignment.is_empty() {
                self.set("w:jc", alignment);
            }
        }
        for edge in ["before", "after"] {
            if let Some(v) = a[format!("{edge}Pt")].as_f64() {
                let attrs = self.ensure("w:spacing").attrs_mut();
                attrs.remove(&format!("w:{edge}Lines"));
                attrs.insert(format!("w:{edge}Autospacing"), "0".into());
                attrs.insert(format!("w:{edge}"), units(v, 20.));
            }
        }
        if let Some(v) = a["lineSpacing"].as_f64() {
            let attrs = self.ensure("w:spacing").attrs_mut();
            attrs.insert("w:line".into(), units(v, 240.));
            attrs.insert("w:lineRule".into(), "auto".into());
        }
        for (key, attr, remove) in [
            (
                "indentLeftCm",
                "w:left",
                ["w:start", "w:leftChars", "w:startChars"],
            ),
            (
                "firstLineIndentCm",
                "w:firstLine",
                ["w:hanging", "w:hangingChars", "w:firstLineChars"],
            ),
            (
                "hangingIndentCm",
                "w:hanging",
                ["w:firstLine", "w:hangingChars", "w:firstLineChars"],
            ),
        ] {
            if let Some(n) = a[key].as_f64() {
                let attrs = self.ensure("w:ind").attrs_mut();
                for k in remove {
                    attrs.remove(k);
                }
                attrs.insert(attr.into(), units(n, TWIPS));
            }
        }
        for key in ["keepNext", "keepLines", "pageBreakBefore", "widowControl"] {
            self.toggle(&format!("w:{key}"), &a[key]);
        }
        self.order(PPR_ORDER);
    }

    fn font(&mut self, a: &Value) {
        if let Some(font) = a["font"].as_str() {
            let attrs = self.ensure("w:rFonts").attrs_mut();
            for k in ["w:asciiTheme", "w:hAnsiTheme", "w:cstheme", "w:csTheme"] {
                attrs.remove(k);
            }
            for k in ["w:ascii", "w:hAnsi", "w:cs"] {
                attrs.insert(k.into(), font.into());
            }
        }
        if let Some(pt) = a["sizePt"].as_f64() {
            for k in ["w:sz", "w:szCs"] {
                self.set(k, &units(pt, 2.));
            }
        }
        for (key, tag) in [
            ("bold", "w:b"),
            ("bold", "w:bCs"),
            ("italic", "w:i"),
            ("italic", "w:iCs"),
            ("uppercase", "w:caps"),
            ("strike", "w:strike"),
        ] {
            self.toggle(tag, &a[key]);
        }
        if let Some(enabled) = a["highlight"].as_bool() {
            self.set("w:highlight", if enabled { "yellow" } else { "none" });
        }
        if let Some(underline) = a["underline"].as_bool() {
            self.set("w:u", if underline { "single" } else { "none" });
        }
        if let Some(color) = a["color"].as_str() {
            let attrs = self.ensure("w:color").attrs_mut();
            for k in ["w:themeColor", "w:themeShade", "w:themeTint"] {
                attrs.remove(k);
            }
            attrs.insert("w:val".into(), color.trim_start_matches('#').to_uppercase());
        }
        self.order(RPR_ORDER);
    }

    fn runs(&mut self, f: &mut impl FnMut(&mut Self) -> Result<(), String>) -> Result<(), String> {
        for node in self.children_mut() {
            match node.name.as_str() {
                "w:r" => f(node)?,
                "w:fldSimple" | "w:hyperlink" | "w:sdt" | "w:sdtContent" => node.runs(f)?,
                _ => (),
            }
        }
        Ok(())
    }

    // Planner offsets use UTF-16. Keep each run's
    // untouched prefix/suffix and never split a surrogate pair.
    fn replace(&mut self, a: &Value) -> Result<(), String> {
        let mut offset = 0usize;
        let mut before = String::new();
        let mut after = String::new();
        let edits = a["edits"]
            .as_array()
            .ok_or("Thiếu vùng văn bản cần thay.")?;
        self.runs(&mut |run| {
            for part in run.children_mut() {
                let control = match part.name.as_str() {
                    "w:tab" => Some('\t'),
                    "w:cr" | "w:br"
                        if part
                            .attrs
                            .as_ref()
                            .and_then(|attrs| attrs.get("w:type"))
                            .is_none_or(|v| v == "textWrapping") =>
                    {
                        Some('\n')
                    }
                    _ => None,
                };
                if let Some(c) = control {
                    before.push(c);
                    after.push(c);
                    offset += 1;
                    continue;
                }
                if !matches!(part.name.as_str(), "w:t" | "w:delText") {
                    continue;
                }
                let mut changed = false;
                for text in part
                    .children_mut()
                    .iter_mut()
                    .filter_map(|child| child.text.as_mut())
                {
                    before.push_str(text);
                    let mut data: Vec<u16> = text.encode_utf16().collect();
                    let end = offset + data.len();
                    for edit in edits {
                        let start = edit["start"].as_u64().ok_or("Thiếu vị trí đầu.")? as usize;
                        let stop = edit["end"].as_u64().ok_or("Thiếu vị trí cuối.")? as usize;
                        if start >= end || stop <= offset {
                            continue;
                        }
                        let left = start.saturating_sub(offset);
                        let right = stop.min(end) - offset;
                        if left >= right || right > data.len() {
                            return Err("Vùng văn bản không hợp lệ.".into());
                        }
                        let replacement = if start >= offset {
                            edit["text"].as_str().ok_or("Thiếu nội dung thay thế.")?
                        } else {
                            ""
                        };
                        data.splice(left..right, replacement.encode_utf16());
                        changed = true;
                    }
                    if changed {
                        *text = String::from_utf16(&data)
                            .map_err(|_| "Vùng sửa cắt đôi ký tự Unicode.")?;
                    }
                    after.push_str(text);
                    offset = end;
                }
                if changed {
                    part.attrs_mut()
                        .insert("xml:space".into(), "preserve".into());
                }
            }
            Ok(())
        })?;
        if a["find"] != before || a["replace"] != after {
            return Err("Nội dung đã thay đổi. Hãy kiểm tra lại trước khi sửa.".into());
        }
        Ok(())
    }

    fn apply(&mut self, a: &Value) -> Result<(), String> {
        match (self.name.as_str(), a["type"].as_str()) {
            ("w:sectPr", Some("updatePageLayout")) => self.page(a),
            ("w:p", Some("updateParagraphStyle")) => self.ensure("w:pPr").paragraph(a),
            ("w:p", Some("updateTextStyle")) => {
                self.runs(&mut |run| {
                    run.ensure("w:rPr").font(a);
                    Ok(())
                })?;
                let properties = self.ensure("w:pPr");
                properties.ensure("w:rPr").font(a);
                properties.order(PPR_ORDER);
            }
            ("w:p", Some("replaceText")) => self.replace(a)?,
            _ => return Err("Thao tác sửa DOCX không hợp lệ.".into()),
        }
        Ok(())
    }
}

// A batch is atomic. The editor receives edited nodes only after every
// requested operation has succeeded, and keeps one history entry per batch.
pub fn apply(input: &[u8]) -> Result<Vec<u8>, String> {
    let mut changes: Vec<Change> = serde_json::from_slice(input).map_err(|e| e.to_string())?;
    for change in &mut changes {
        for a in &change.actions {
            change.node.apply(a)?;
        }
    }
    serde_json::to_vec(&changes).map_err(|e| e.to_string())
}

const PPR_ORDER: &[&str] = &[
    "w:pStyle",
    "w:keepNext",
    "w:keepLines",
    "w:pageBreakBefore",
    "w:framePr",
    "w:widowControl",
    "w:numPr",
    "w:suppressLineNumbers",
    "w:pBdr",
    "w:shd",
    "w:tabs",
    "w:suppressAutoHyphens",
    "w:kinsoku",
    "w:wordWrap",
    "w:overflowPunct",
    "w:topLinePunct",
    "w:autoSpaceDE",
    "w:autoSpaceDN",
    "w:bidi",
    "w:adjustRightInd",
    "w:snapToGrid",
    "w:spacing",
    "w:ind",
    "w:contextualSpacing",
    "w:mirrorIndents",
    "w:suppressOverlap",
    "w:jc",
    "w:textDirection",
    "w:textAlignment",
    "w:textboxTightWrap",
    "w:outlineLvl",
    "w:divId",
    "w:cnfStyle",
    "w:rPr",
    "w:sectPr",
    "w:pPrChange",
];

const RPR_ORDER: &[&str] = &[
    "w:rStyle",
    "w:rFonts",
    "w:b",
    "w:bCs",
    "w:i",
    "w:iCs",
    "w:caps",
    "w:smallCaps",
    "w:strike",
    "w:dstrike",
    "w:outline",
    "w:shadow",
    "w:emboss",
    "w:imprint",
    "w:noProof",
    "w:snapToGrid",
    "w:vanish",
    "w:webHidden",
    "w:color",
    "w:spacing",
    "w:w",
    "w:kern",
    "w:position",
    "w:sz",
    "w:szCs",
    "w:highlight",
    "w:u",
    "w:effect",
    "w:bdr",
    "w:shd",
    "w:fitText",
    "w:vertAlign",
    "w:rtl",
    "w:cs",
    "w:em",
    "w:lang",
    "w:eastAsianLayout",
    "w:specVanish",
    "w:oMath",
    "w:rPrChange",
];

pub(crate) fn updated(node: &Value, patch: &Value) -> Result<Value, String> {
    let mut n: Node = serde_json::from_value(node.clone()).map_err(|e| e.to_string())?;
    n.apply(patch)?;
    serde_json::to_value(n).map_err(|e| e.to_string())
}
