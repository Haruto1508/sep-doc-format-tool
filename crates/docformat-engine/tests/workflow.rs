use docformat_engine::process;
use serde_json::{json, Value};

fn run(job: &str, data: &Value) -> Value {
    let bytes = process(job, &serde_json::to_vec(data).unwrap()).unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

#[test]
fn heading_and_body_keep_separate_colors_after_a_cover() {
    let report = run(
        "audit",
        &json!({
            "rules":{
                "heading_1":{"id":"heading_1","font":"Arial","color":"#005599"},
                "body_text":{"id":"body_text","font":"Arial","color":"#111111"}
            },
            "cover":[{"index":0,"text":"CHƯƠNG IX"}],
            "paragraphs":[
                {"index":1,"inScope":true,"text":"1. Giới thiệu","font":"Arial","color":"#000000"},
                {"index":2,"inScope":true,"text":"Nội dung","font":"Arial","color":"#000000"}
            ]
        }),
    );
    assert_eq!(report["cover"][0]["currentChapter"], 9);
    assert_eq!(report["meta"][1]["currentChapter"], 1);
    let fixes: Vec<_> = report["issues"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["category"] == "wrong_font_color")
        .map(|item| &item["fixActions"][0])
        .collect();
    assert_eq!(fixes.len(), 2);
    assert_eq!(fixes[0]["paragraphIndex"], 1);
    assert_eq!(fixes[0]["color"], "#005599");
    assert_eq!(fixes[1]["color"], "#111111");
}

#[test]
fn an_outdated_text_replacement_rejects_the_batch() {
    let original = b"<w:p><w:r><w:t>Different</w:t></w:r></w:p>";
    let tree: Value = serde_json::from_slice(&process("xml", original).unwrap()).unwrap();
    let actions = run(
        "plan",
        &json!([
            {"type":"updateTextStyle","paragraphIndex":0,"bold":true},
            {"type":"replaceText","paragraphIndex":0,"find":"A—B","normalizeDashes":true}
        ]),
    );
    let batch = json!([{"node":tree["children"][0],"actions":actions}]);
    let result = process("edit", &serde_json::to_vec(&batch).unwrap());
    assert!(result.unwrap_err().contains("Nội dung đã thay đổi"));
}
