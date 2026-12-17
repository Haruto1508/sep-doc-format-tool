use super::*;

static CITATION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\[[0-9]+\]$").unwrap());

fn style_label(style: &V) -> String {
    let labels: Vec<_> = [
        ("bold", "Đậm"),
        ("italic", "Nghiêng"),
        ("underline", "Gạch chân"),
        ("uppercase", "Viết hoa"),
    ]
    .into_iter()
    .filter(|(key, _)| yes(style, key))
    .map(|(_, label)| label)
    .collect();
    if labels.is_empty() {
        "Thường".into()
    } else {
        labels.join(", ")
    }
}

fn boundary(p: &V) -> (&str, usize) {
    let text = s(p, "text");
    for (meta, id) in [
        ("figureMeta", "figure_number"),
        ("tableMeta", "table_number"),
    ] {
        let prefix = s(&p[meta], "prefixText");
        if !prefix.is_empty() {
            if let Some(pos) = text.find(prefix) {
                return (id, pos + prefix.len());
            }
        }
    }
    let component = s(p, "componentId");
    if matches!(
        component,
        "keywords_content" | "figure_note" | "table_note" | "note_content"
    ) {
        if let Some(pos) = text.find(':').filter(|pos| *pos > 0) {
            return (
                if component == "keywords_content" {
                    "keywords_label"
                } else {
                    "note_label"
                },
                pos + 1,
            );
        }
    }
    ("", 0)
}

// Each distinct target style is checked once. A label may end in the middle
// of a run. Offsets here and the run text lengths are both UTF-8 byte counts.
struct Group<'a> {
    rule: &'a V,
    runs: Vec<(&'a V, &'a str)>,
}

fn groups<'a>(p: &'a V, rules: &'a V) -> Vec<Group<'a>> {
    let (label, mut remaining) = boundary(p);
    let component = s(p, "componentId");
    let mut result: Vec<Group> = Vec::new();
    let mut push = |id: &str, run: &'a V, part: &'a str| {
        if part.trim().is_empty() {
            return;
        }
        if let Some(group) = result.iter_mut().find(|g| g.rule["id"] == id) {
            group.runs.push((run, part));
        } else {
            result.push(Group {
                rule: &rules[id],
                runs: vec![(run, part)],
            });
        }
    };
    let mut runs = list(&p["runs"]);
    if runs.is_empty() {
        runs = std::slice::from_ref(p);
    }
    for run in runs {
        let text = s(run, "text");
        let pos = remaining.min(text.len());
        let (prefix, body) = text.split_at_checked(pos).unwrap_or(("", text));
        remaining -= pos;
        push(label, run, prefix);
        let id = if yes(run, "isHyperlink") {
            "hyperlink"
        } else if component == "body_text" && CITATION.is_match(body.trim()) {
            "citation"
        } else if component == "body_text"
            && run["font"] != rules[component]["font"]
            && matches!(s(run, "font"), "Consolas" | "Courier New")
        {
            "inline_code"
        } else {
            component
        };
        push(id, run, body);
    }
    result
}

pub(super) fn check(p: &V, input: &V, out: &mut Vec<V>) {
    let groups = groups(p, &input["rules"]);
    for Group { rule: r, runs } in &groups {
        let shared = |key: &str| groups.iter().all(|g| g.rule[key] == r[key]);
        let name = s(r, "name");
        let mut add = |code: &str,
                       category: &str,
                       title: &str,
                       current: String,
                       expected: String,
                       patch: V,
                       safe: bool| {
            let description = if safe {
                "Áp dụng định dạng đã chọn cho đoạn.".to_owned()
            } else {
                format!("Đoạn có nhiều kiểu chữ. Hãy chỉnh riêng phần {name}.")
            };
            let severity = if matches!(code, "font" | "size") {
                "error"
            } else {
                "warning"
            };
            let mut finding = issue(
                p,
                code,
                category,
                severity,
                format!("{title} · {name}"),
                (current, expected),
                description,
            );
            finding["componentId"] = r["id"].clone();
            if safe {
                finding = fix(finding, "updateTextStyle", patch);
                if code == "style" && yes(r, "uppercase") {
                    finding["fixActions"].as_array_mut().unwrap().push(json!({"type":"replaceText","find":p["text"],"uppercaseText":true,"paragraphIndex":p["index"]}));
                }
            }
            out.push(finding);
        };
        if let Some((run, _)) = runs
            .iter()
            .find(|(v, _)| s(v, "font").trim().to_lowercase() != s(r, "font").trim().to_lowercase())
        {
            let font = s(run, "font");
            add(
                "font",
                "wrong_font_family",
                "Sai phông chữ",
                if font.is_empty() { "Không rõ" } else { font }.into(),
                value(&r["font"]),
                json!({"font":r["font"]}),
                shared("font"),
            );
        }
        if let Some((run, _)) = runs
            .iter()
            .find(|(v, _)| differs(&v["sizePt"], &r["sizePt"], 0.1))
        {
            add(
                "size",
                "wrong_font_size",
                "Sai cỡ chữ",
                format!("{} pt", value(&run["sizePt"])),
                format!("{} pt", value(&r["sizePt"])),
                json!({"sizePt":r["sizePt"]}),
                shared("sizePt"),
            );
        }
        if let Some((run, _)) = runs.iter().find(|(v, text)| {
            ["bold", "italic", "underline"]
                .iter()
                .any(|key| yes(v, key) != yes(r, key))
                || (yes(r, "uppercase") && !yes(v, "uppercase") && text.to_uppercase() != *text)
        }) {
            add(
                "style",
                "wrong_font_style",
                "Sai kiểu chữ",
                style_label(run),
                value(&r["styleLabel"]),
                json!({"bold":r["bold"],"italic":r["italic"],"underline":r["underline"]}),
                groups.len() == 1 && !yes(p, "hasHyperlink"),
            );
        }
        if r["id"] == "hyperlink" {
            continue;
        }
        let color = r["color"]
            .as_str()
            .unwrap_or(s(&input["general"], "defaultColor"))
            .to_uppercase();
        if let Some((run, _)) = runs
            .iter()
            .find(|(v, _)| !s(v, "color").is_empty() && s(v, "color").to_uppercase() != color)
        {
            add(
                "color",
                "wrong_font_color",
                "Sai màu chữ",
                value(&run["color"]),
                color.clone(),
                json!({"color":color}),
                !yes(p, "hasHyperlink") && shared("color"),
            );
        }
    }
}
