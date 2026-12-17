use crate::tree::{list, merge};
use serde_json::{json, Value as V};
use std::sync::LazyLock;
pub const DEFAULTS: &str = include_str!("../resources/config.default.json");
pub static SPEC: LazyLock<V> =
    LazyLock::new(|| serde_json::from_str(include_str!("../resources/styles.json")).unwrap());
pub fn defaults() -> V {
    serde_json::from_str(DEFAULTS).unwrap()
}
pub fn parse(data: &str) -> Result<V, String> {
    let mut obj: V = serde_json::from_str(data).map_err(|e| e.to_string())?;
    if data.len() > 1024 * 1024 || obj["format"] != "DocFormat/1" || !obj["general"].is_object() {
        return Err("Cấu hình không hợp lệ.".into());
    }
    for k in ["components", "layout", "general", "checks", "spacing"] {
        if !obj[k].is_null() && !obj[k].is_object() {
            return Err(format!("Mục {k} không hợp lệ."));
        }
        if obj[k].is_null() {
            obj[k] = json!({})
        }
    }
    for k in ["components", "spacing"] {
        if obj[k].as_object().unwrap().values().any(|v| !v.is_object()) {
            return Err(format!("Kiểu trong {k} không hợp lệ."));
        }
    }
    if obj["general"]["defaultHeadingColor"].is_null() && obj["general"]["defaultColor"].is_string()
    {
        obj["general"]["defaultHeadingColor"] = obj["general"]["defaultColor"].clone()
    }
    let mut v = defaults();
    merge(&mut v, &obj);
    Ok(v)
}
pub fn effective(config: &V) -> V {
    let mut all = defaults();
    merge(&mut all, config);
    let g = &all["general"];
    let mut layout = SPEC["layout"].clone();
    merge(&mut layout, &all["layout"]);
    let mut rules = json!({});
    let mut spacing = json!({});
    for base in list(&SPEC["styles"]) {
        let id = base["id"].as_str().unwrap();
        let mut style = base.clone();
        if !matches!(id, "equation" | "inline_code" | "code_block") {
            style["font"] = g["defaultFont"].clone()
        }
        let heading = &g["headingSizes"][id];
        style["color"] = g[if heading.is_number() {
            "defaultHeadingColor"
        } else {
            "defaultColor"
        }]
        .clone();
        if heading.is_number() {
            style["sizePt"] = heading.clone()
        } else if matches!(
            id,
            "body_text"
                | "bullet_list"
                | "numbered_list"
                | "abstract_content"
                | "toc_content"
                | "list_of_figures"
                | "list_of_tables"
                | "list_of_abbreviations"
                | "keywords_label"
                | "keywords_content"
                | "citation"
                | "hyperlink"
        ) {
            style["sizePt"] = g["defaultBodySizePt"].clone()
        }
        if id == "page_number" {
            style["alignment"] = g["pageNumberAlign"].clone();
            style["sizePt"] = g["pageNumberSizePt"].clone();
        }
        merge(&mut style, &all["components"][id]);
        let sid = base["spacingId"].as_str().unwrap();
        let mut space = list(&SPEC["spacing"])
            .iter()
            .find(|p| p["id"] == sid)
            .unwrap()
            .clone();
        merge(&mut space, &all["spacing"][sid]);
        rules[id] = style;
        spacing[id] = space;
    }
    let mut checks = all["checks"].clone();
    if g["disallowImageInHeading"] == false {
        checks["image_in_heading"] = json!(false)
    }
    if g["requireFigureCaption"] == false {
        checks["image_missing_caption"] = json!(false)
    }
    json!({"general":g,"rules":rules,"spacing":spacing,"layoutRules":layout,"checks":checks,"checkSpacing":true,"checkIndents":true,"full":true,"sourceType":"docx"})
}
