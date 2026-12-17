use super::*;
use std::collections::HashMap;
fn flags(dst: &mut V, pr: &V, pairs: &[(&str, &str)]) {
    for (k, t) in pairs {
        if !child(pr, t).is_null() {
            dst[k] = json!(!matches!(val(pr, t), "false" | "none" | "off" | "0"))
        }
    }
}
fn num(n: &V, k: &str, default: f64) -> f64 {
    attr(n, k)
        .parse::<f64>()
        .ok()
        .filter(|n| n.is_finite())
        .unwrap_or(default)
}
fn set_num(dst: &mut V, k: &str, n: &V, a: &str, scale: f64) {
    if !attr(n, a).is_empty() {
        dst[k] = json!((100. * num(n, a, 0.) / scale).round() / 100.)
    }
}
pub fn layout(body: &V) -> V {
    let sect = kids(body)
        .iter()
        .rev()
        .find(|v| tag(v) == "w:sectPr")
        .unwrap_or(&V::Null);
    let page = child(sect, "w:pgSz");
    let margin = child(sect, "w:pgMar");
    let mut l = json!({"pageWidthCm":21,"pageHeightCm":29.7,"marginTopCm":2,"marginLeftCm":3,"marginBottomCm":2,"marginRightCm":2,"orientation":if attr(page,"w:orient")=="landscape"{"Landscape"}else{"Portrait"}});
    for (key, name) in [("pageWidthCm", "w:w"), ("pageHeightCm", "w:h")] {
        set_num(&mut l, key, page, name, 567.0)
    }
    for (key, name) in [
        ("marginLeftCm", "w:left"),
        ("marginRightCm", "w:right"),
        ("marginTopCm", "w:top"),
        ("marginBottomCm", "w:bottom"),
        ("headerDistanceCm", "w:header"),
        ("footerDistanceCm", "w:footer"),
    ] {
        set_num(&mut l, key, margin, name, 567.0)
    }
    l
}
fn font(dst: &mut V, pr: &V) {
    let fonts = child(pr, "w:rFonts");
    for k in ["w:ascii", "w:hAnsi", "w:cs"] {
        let family = attr(fonts, k);
        if !family.is_empty() {
            dst["font"] = json!(family);
            break;
        }
    }
    set_num(dst, "sizePt", child(pr, "w:sz"), "w:val", 2.);
    flags(
        dst,
        pr,
        &[
            ("bold", "w:b"),
            ("italic", "w:i"),
            ("underline", "w:u"),
            ("uppercase", "w:caps"),
            ("strike", "w:strike"),
        ],
    );
    let color = val(pr, "w:color");
    if !color.is_empty() {
        dst["color"] = json!(if color == "auto" {
            "#000000".into()
        } else {
            format!("#{}", color.to_uppercase())
        })
    }
    if !val(pr, "w:highlight").is_empty() {
        dst["highlight"] = json!(val(pr, "w:highlight") != "none")
    }
}
fn para_props(dst: &mut V, pr: &V) {
    let line = child(pr, "w:spacing");
    set_num(dst, "lineSpacing", line, "w:line", 240.);
    for (key, name) in [("beforePt", "w:before"), ("afterPt", "w:after")] {
        set_num(dst, key, line, name, 20.)
    }
    for (key, name) in [
        ("indentLeftCm", "w:left"),
        ("indentLeftCm", "w:start"),
        ("firstLineIndentCm", "w:firstLine"),
        ("hangingIndentCm", "w:hanging"),
    ] {
        set_num(dst, key, child(pr, "w:ind"), name, 567.)
    }
    flags(
        dst,
        pr,
        &[
            ("keepNext", "w:keepNext"),
            ("keepLines", "w:keepLines"),
            ("pageBreakBefore", "w:pageBreakBefore"),
            ("widowControl", "w:widowControl"),
        ],
    );
    let align = val(pr, "w:jc");
    if !align.is_empty() {
        dst["alignment"] = json!(match align {
            "center" => "Center",
            "right" | "end" => "Right",
            "both" | "distribute" => "Justify",
            _ => "Left",
        })
    }
    let numbering = child(pr, "w:numPr");
    if !numbering.is_null() {
        dst["numId"] = json!(val(numbering, "w:numId"));
        dst["listLevel"] = json!(num(child(numbering, "w:ilvl"), "w:val", 0.) as u32)
    }
}
pub struct Styles {
    defaults: V,
    map: HashMap<String, V>,
    lists: HashMap<String, String>,
    links: HashMap<String, String>,
    pub footer: V,
    pub settings: V,
}
fn xml_part(files: &Files, k: &str) -> Result<V, String> {
    files.get(k).map_or(Ok(V::Null), |v| xml::tree(v))
}
impl Styles {
    pub fn read(files: &Files) -> Result<Self, String> {
        let styles = xml_part(files, "word/styles.xml")?;
        let defaults_node = find(&styles, "w:docDefaults").unwrap_or(&V::Null);
        let mut defaults = json!({"font":"Times New Roman","sizePt":13,"bold":false,"italic":false,"underline":false,"uppercase":false,"color":"#000000","alignment":"Left","lineSpacing":1.0,"beforePt":0,"afterPt":0,"indentLeftCm":0,"firstLineIndentCm":0,"hangingIndentCm":0,"widowControl":true});
        font(
            &mut defaults,
            find(defaults_node, "w:rPr").unwrap_or(&V::Null),
        );
        para_props(
            &mut defaults,
            find(defaults_node, "w:pPr").unwrap_or(&V::Null),
        );
        let raw: HashMap<_, _> = kids(child(&styles, "w:styles"))
            .iter()
            .filter(|n| tag(n) == "w:style")
            .map(|n| (attr(n, "w:styleId"), n))
            .collect();
        let mut map = HashMap::new();
        for (&id, style) in &raw {
            let mut chain = vec![];
            let mut cur = Some(*style);
            while let Some(n) = cur {
                if chain.len() >= 32 {
                    break;
                }
                chain.push(n);
                cur = raw.get(val(n, "w:basedOn")).copied()
            }
            let mut fmt = json!({});
            for n in chain.into_iter().rev() {
                para_props(&mut fmt, child(n, "w:pPr"));
                font(&mut fmt, child(n, "w:rPr"))
            }
            fmt["styleName"] = json!(val(style, "w:name"));
            map.insert(id.to_string(), fmt);
        }
        let nums = xml_part(files, "word/numbering.xml")?;
        let defs = kids(child(&nums, "w:numbering"));
        let mut lists = HashMap::new();
        for n in defs.iter().filter(|n| tag(n) == "w:num") {
            let abs = val(n, "w:abstractNumId");
            if let Some(def) = defs.iter().find(|v| attr(v, "w:abstractNumId") == abs) {
                for level in kids(def).iter().filter(|n| tag(n) == "w:lvl") {
                    let key = format!("{}:{}", attr(n, "w:numId"), attr(level, "w:ilvl"));
                    lists.insert(key, val(level, "w:numFmt").to_string());
                }
            }
        }
        let rels = xml_part(files, "word/_rels/document.xml.rels")?;
        let links = kids(child(&rels, "Relationships"))
            .iter()
            .filter(|n| tag(n) == "Relationship" && attr(n, "TargetMode") != "External")
            .map(|rel| {
                let path = attr(rel, "Target").trim_start_matches("./");
                (
                    attr(rel, "Id").to_string(),
                    if let Some(absolute) = path.strip_prefix('/') {
                        absolute.to_string()
                    } else {
                        format!("word/{path}")
                    },
                )
            })
            .collect();
        let mut footer = json!({"hasPageNumber":false});
        for (k, bytes) in files {
            if k.starts_with("word/footer") && k.ends_with(".xml") {
                let raw = String::from_utf8_lossy(bytes);
                if raw
                    .split(|c: char| !c.is_alphanumeric())
                    .any(|w| w == "PAGE")
                {
                    let tree = xml::tree(bytes)?;
                    footer = defaults.clone();
                    footer["hasPageNumber"] = json!(true);
                    para_props(&mut footer, find(&tree, "w:pPr").unwrap_or(&V::Null));
                    font(&mut footer, find(&tree, "w:rPr").unwrap_or(&V::Null));
                    break;
                }
            }
        }
        let mut settings = json!({});
        para_settings(&mut settings, &xml_part(files, "word/settings.xml")?);
        Ok(Self {
            defaults,
            map,
            lists,
            links,
            footer,
            settings,
        })
    }
}
fn para_settings(settings: &mut V, xml: &V) {
    flags(
        settings,
        child(xml, "w:settings"),
        &[("autoHyphenation", "w:autoHyphenation")],
    );
}
fn style_type(id: &str, name: &str) -> String {
    for item in [id, name] {
        let s = item.to_ascii_lowercase().replace([' ', '_'], "");
        if s == "title" || s == "subtitle" {
            return s.to_uppercase();
        }
        if let Some(level) = s
            .strip_prefix("heading")
            .filter(|n| matches!(*n, "1" | "2" | "3" | "4" | "5" | "6"))
        {
            return format!("HEADING_{level}");
        }
    }
    "NORMAL_TEXT".into()
}
pub fn run_text(n: &V) -> String {
    let mut out = String::new();
    for c in kids(n) {
        match tag(c) {
            "w:t" => out.push_str(&text(c)),
            "w:tab" => out.push('\t'),
            "w:cr" => out.push('\n'),
            "w:br" if matches!(attr(c, "w:type"), "" | "textWrapping") => out.push('\n'),
            _ => (),
        }
    }
    out
}
fn read_runs(n: &V, base: &V, styles: &Styles, p: &mut Paragraph, link: bool) {
    for run in kids(n) {
        match tag(run) {
            "w:r" => {
                let pr = child(run, "w:rPr");
                let mut fmt = base.clone();
                if let Some(style) = styles.map.get(val(pr, "w:rStyle")) {
                    merge(&mut fmt, style)
                }
                font(&mut fmt, pr);
                let s = run_text(run);
                if !s.is_empty() {
                    p.text.push_str(&s);
                    fmt["text"] = json!(s);
                    fmt["isHyperlink"] = json!(link);
                    p.runs.push(fmt);
                }
                for c in kids(run) {
                    match tag(c) {
                        "w:drawing" | "w:pict" | "w:object" => {
                            p.writable = false;
                            let id = find(c, "a:blip")
                                .map(|v| attr(v, "r:embed"))
                                .or_else(|| find(c, "v:imagedata").map(|v| attr(v, "r:id")))
                                .unwrap_or_default();
                            let extent = find(c, "wp:extent").unwrap_or(&V::Null);
                            p.images.push(Picture {
                                path: styles.links.get(id).cloned().unwrap_or_default(),
                                width_cm: (num(extent, "cx", 0.) / 360000.) as f32,
                            });
                        }
                        "w:br" if attr(c, "w:type") == "page" => {
                            p.writable = false;
                            p.break_after = true
                        }
                        "w:rPr" | "w:t" | "w:cr" | "w:tab" | "w:br" | "" => (),
                        _ => p.writable = false,
                    }
                }
            }
            "w:pPr" | "" => (),
            "w:del" | "w:moveFrom" => p.writable = false,
            _ => {
                p.writable = false;
                read_runs(run, base, styles, p, link || tag(run) == "w:hyperlink")
            }
        }
    }
}
pub fn paragraph(
    node: &V,
    path: Vec<usize>,
    index: usize,
    styles: &Styles,
    cell: Option<(usize, usize, usize)>,
) -> Paragraph {
    let pr = child(node, "w:pPr");
    let mut base = styles.defaults.clone();
    let mut id = val(pr, "w:pStyle");
    if id.is_empty() {
        id = "Normal"
    }
    if let Some(st) = styles.map.get(id) {
        merge(&mut base, st)
    }
    para_props(&mut base, pr);
    font(&mut base, child(pr, "w:rPr"));
    let mut p = Paragraph {
        text: String::new(),
        runs: vec![],
        style: V::Null,
        path,
        images: vec![],
        writable: true,
        break_after: false,
        label: String::new(),
        border: has(pr, "w:bottom"),
        cell,
    };
    read_runs(node, &base, styles, &mut p, false);
    let mut props = base.clone();
    if let Some(first) = p
        .runs
        .iter()
        .find(|r| !r["text"].as_str().unwrap_or_default().trim().is_empty())
        .or(p.runs.first())
    {
        merge(&mut props, first)
    }
    let name = base["styleName"].as_str().unwrap_or(id);
    let num_id = base["numId"].as_str().unwrap_or("");
    let kind = (!num_id.is_empty() && num_id != "0").then(|| {
        let key = format!(
            "{}:{}",
            num_id,
            base["listLevel"].as_u64().unwrap_or_default()
        );
        if styles.lists.get(&key).is_some_and(|s| s != "bullet") {
            "numbered"
        } else {
            "bullet"
        }
    });
    let equation = has(node, "m:oMath") || has(node, "m:oMathPara");
    let section = child(pr, "w:sectPr");
    let section_break =
        !section.is_null() && !matches!(val(section, "w:type"), "continuous" | "nextColumn");
    p.break_after |= section_break;
    merge(
        &mut props,
        &json!({"index":index,"styleId":id,"styleName":name,"namedStyleType":style_type(id,name),
 "hasImage":!p.images.is_empty(),"imageCount":p.images.len(),"hasEquation":equation,
 "hasHyperlink":has(node,"w:hyperlink"),"hasManualBreak":p.text.contains('\n'),"hasSectionBreak":section_break,
 "inTable":cell.is_some(),"tableIndex":cell.map(|v|v.0),"tableRowIndex":cell.map(|v|v.1),"tableColIndex":cell.map(|v|v.2),
 "isTableHeader":cell.is_some_and(|v|v.1==0),"inToc":id.to_ascii_lowercase().starts_with("toc"),
 "listType":kind,"protectedNumber":!p.writable,"inScope":true}),
    );
    if props["inToc"] == true || equation {
        p.writable = false
    }
    props.as_object_mut().unwrap().remove("text");
    p.style = props;
    p
}
