use regex::Regex;
use serde_json::{json, Value as V};
use std::sync::LazyLock;

macro_rules! re {
    ($pattern:literal) => {{
        static PATTERN: LazyLock<Regex> = LazyLock::new(|| Regex::new($pattern).unwrap());
        &*PATTERN
    }};
}
mod captions;
mod classify;
mod page;
mod paragraph;
mod text;

fn s<'a>(v: &'a V, key: &str) -> &'a str {
    v[key].as_str().unwrap_or_default()
}
fn yes(v: &V, key: &str) -> bool {
    v[key] == true
}
fn list(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}

fn value(v: &V) -> String {
    match v {
        V::String(x) => x.clone(),
        V::Null => "—".into(),
        V::Number(x) => x.to_string().trim_end_matches(".0").to_owned(),
        _ => v.to_string(),
    }
}

fn differs(a: &V, b: &V, tolerance: f64) -> bool {
    matches!((a.as_f64(), b.as_f64()), (Some(x), Some(y)) if (x - y).abs() > tolerance)
}

fn preview(text: &str, limit: usize) -> String {
    let clean = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if clean.chars().count() > limit {
        clean.chars().take(limit - 1).chain(['…']).collect()
    } else {
        clean
    }
}

fn issue(
    p: &V,
    code: &str,
    category: &str,
    severity: &str,
    title: impl AsRef<str>,
    (current, expected): (impl AsRef<str>, impl AsRef<str>),
    description: impl AsRef<str>,
) -> V {
    json!({"id":code,"category":category,"severity":severity,"title":title.as_ref(),
        "paragraphIndex":p["index"],"componentId":p["componentId"],
        "currentValue":current.as_ref(),"expectedValue":expected.as_ref(),
        "description":description.as_ref(),"snippet":preview(s(p,"text"),90)})
}

fn fix(mut finding: V, kind: &str, mut patch: V) -> V {
    patch["type"] = json!(kind);
    if !finding["paragraphIndex"].is_null() {
        patch["paragraphIndex"] = finding["paragraphIndex"].clone();
    }
    finding["fixable"] = json!(true);
    finding["fixActions"] = json!([patch]);
    finding
}

pub fn check(input: &V) -> Result<Vec<u8>, String> {
    let mut findings = Vec::new();
    let mut headings = paragraph::HeadingState::default();
    let paragraphs = input["paragraphs"]
        .as_array()
        .ok_or("Thiếu danh sách đoạn văn.")?;
    let mut meta = classify::classify(paragraphs, &input["rules"]);
    let cover = classify::classify(list(&input["cover"]), &input["rules"]);
    let (counts, checks) = captions::inspect(
        paragraphs,
        &input["tables"],
        &mut meta,
        s(&input["general"], "figureNumberMode"),
    );
    for (i, paragraph) in paragraphs.iter().enumerate() {
        let mut p = paragraph.clone();
        p.as_object_mut()
            .ok_or("Đoạn văn không hợp lệ.")?
            .extend(meta[i].as_object().unwrap().clone());
        let p = &p;
        let start = findings.len();
        findings.extend_from_slice(&checks[i]);
        paragraph::check(p, input, &mut headings, &mut findings);
        if yes(p, "hasImage") || yes(p, "hasEquation") || yes(p, "hasHyperlink") {
            for item in &mut findings[start..] {
                if list(&item["fixActions"])
                    .iter()
                    .any(|a| a["type"] == "replaceText")
                {
                    item["fixable"] = json!(false);
                    item["fixActions"] = json!([]);
                }
            }
        }
    }
    if yes(input, "full") && !paragraphs.is_empty() {
        page::check(input, &mut findings);
    }
    serde_json::to_vec(&json!({"issues":findings,"meta":meta,"cover":cover,"counts":counts}))
        .map_err(|e| e.to_string())
}
