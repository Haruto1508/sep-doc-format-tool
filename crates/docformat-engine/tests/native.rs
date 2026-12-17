use docformat_engine::{
    document::{Block, Document},
    rules,
};
use serde_json::{json, Value};

fn sample() -> Document {
    let mut d = Document::blank().unwrap();
    d.type_text(0, "Báo cáo thử nghiệm", &Value::Null).unwrap();
    d
}
fn roundtrip(d: &Document) -> Document {
    Document::open(&d.save().unwrap()).unwrap()
}

#[test]
fn unicode_selection_preserves_styles_and_undo_snapshot() {
    let mut d = sample();
    let state = d.snapshot();
    d.format(
        0,
        4..7,
        &json!({"bold":true,"font":"Arial","color":"#123ABC"}),
    )
    .unwrap();
    d.type_text(0, "Báo cáo 🦀 thử nghiệm", &Value::Null)
        .unwrap();
    let p = &roundtrip(&d).paragraphs[0];
    assert_eq!(p.text, "Báo cáo 🦀 thử nghiệm");
    assert_eq!(p.runs[1]["text"], "cáo");
    assert_eq!(p.runs[1]["font"], "Arial");
    assert_eq!(p.runs[1]["color"], "#123ABC");
    assert_eq!(p.runs[1]["bold"], true);
    assert_ne!(p.runs[0]["bold"], true);
    assert_eq!(
        Document::restore(state).unwrap().paragraphs[0].text,
        "Báo cáo thử nghiệm"
    );
}
#[test]
fn split_join_replace_and_page_break() {
    let mut d = sample();
    d.split(0, 7..8, false).unwrap();
    assert_eq!(d.paragraphs[1].text, "thử nghiệm");
    assert_eq!(d.join(0).unwrap(), 7);
    assert_eq!(d.replace_all(0, "cáothử", "cáo chính").unwrap(), 1);
    d.split(0, 7..8, true).unwrap();
    let d = roundtrip(&d);
    assert_eq!(d.paragraphs[1].style["pageBreakBefore"], true);
    assert_eq!(d.paragraphs[1].text, "chính nghiệm");
}
#[test]
fn table_image_list_and_line_survive_export() {
    let mut d = sample();
    d.set_list(0, "numbered").unwrap();
    assert_eq!(d.paragraphs[0].style["listType"], "numbered");
    d.table_at(0, 0, 2, 3).unwrap();
    d.type_text(0, "Ô đầu", &Value::Null).unwrap();
    assert!(d.join(0).is_err());
    d.line(6, 0).unwrap();
    let png = vec![
        137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6,
        0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 8, 215, 99, 248, 207, 192, 240, 31,
        0, 5, 0, 1, 255, 114, 156, 82, 103, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
    ];
    d.picture(7, 0, png.clone(), 1, 1).unwrap();
    let mut d = roundtrip(&d);
    assert!(matches!(d.blocks[0], Block::Row { header: true, .. }));
    assert_eq!(d.paragraphs[0].text, "Ô đầu");
    assert!(d.paragraphs[6].border);
    assert_eq!(
        d.media(&d.paragraphs[7].images[0].path),
        Some(png.as_slice())
    );
    assert!(d.type_text(7, "X", &Value::Null).is_err());
    assert_eq!(d.paragraphs[8].label, "1.");
}
#[test]
fn layout_and_styles_use_separate_rules() {
    let mut d = sample();
    d.apply(&[json!({"type":"updatePageLayout","marginLeftCm":3.5,"paperWidthCm":29.7,"paperHeightCm":21}),json!({"type":"updateParagraphStyle","paragraphIndex":0,"namedStyleType":"HEADING_1","alignment":"Right"})]).unwrap();
    let d = roundtrip(&d);
    assert_eq!(d.layout["orientation"], "Landscape");
    assert_eq!(d.paragraphs[0].style["namedStyleType"], "HEADING_1");
    assert_eq!(d.paragraphs[0].style["alignment"], "Right");
    let mut config = rules::defaults();
    config["components"]["heading_1"] = json!({"color":"#457890"});
    let effective = rules::effective(&config);
    assert_eq!(effective["rules"]["heading_1"]["color"], "#457890");
    assert_eq!(effective["rules"]["body_text"]["color"], "#000000");
    assert_eq!(effective["rules"].as_object().unwrap().len(), 47);
}
#[test]
fn scan_fix_rescan_and_skip_cover() {
    let mut d = sample();
    let cfg = rules::defaults();
    d.split(0, 0..0, true).unwrap();
    d.format(
        1,
        0..0,
        &json!({"font":"Arial","sizePt":29,"color":"#DADADA"}),
    )
    .unwrap();
    let scan = d.scan(&cfg, 1).unwrap();
    let issues = scan["issues"].as_array().unwrap();
    assert!(issues.iter().all(|e| e["paragraphIndex"] != 0));
    let actions: Vec<_> = issues
        .iter()
        .filter_map(|e| e["fixActions"].as_array())
        .flatten()
        .cloned()
        .collect();
    assert!(!actions.is_empty());
    d.apply(&actions).unwrap();
    let next = roundtrip(&d).scan(&cfg, 1).unwrap();
    assert!(next["issues"].as_array().unwrap().len() < issues.len());
}
#[test]
fn invalid_changes_are_atomic() {
    let mut d = sample();
    let was = d.paragraphs[0].style.clone();
    assert!(d
        .apply(&[
            json!({"type":"updateTextStyle","paragraphIndex":0,"bold":true}),
            json!({"type":"updateTextStyle","paragraphIndex":888,"bold":true})
        ])
        .is_err());
    assert_eq!(was, d.paragraphs[0].style);
    assert!(Document::open(b"not a zip").is_err());
    assert!(
        rules::parse(r#"{"format":"DocFormat/1","general":{},"components":{"a":false}}"#).is_err()
    );
}
