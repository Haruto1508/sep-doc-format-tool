use super::*;

fn layout(input: &V, out: &mut Vec<V>) {
    let page = &input["layout"];
    let rules = &input["layoutRules"];
    let mut diff = Vec::new();
    let mut patch = json!({});
    for (key, target, label, tolerance) in [
        ("pageWidthCm", "paperWidthCm", "Rộng", 0.2),
        ("pageHeightCm", "paperHeightCm", "Cao", 0.2),
        ("marginLeftCm", "marginLeftCm", "Lề trái", 0.15),
        ("marginRightCm", "marginRightCm", "Lề phải", 0.15),
        ("marginTopCm", "marginTopCm", "Lề trên", 0.15),
        ("marginBottomCm", "marginBottomCm", "Lề dưới", 0.15),
        ("headerDistanceCm", "headerDistanceCm", "Đầu trang", 0.05),
        ("footerDistanceCm", "footerDistanceCm", "Chân trang", 0.05),
    ] {
        patch[target] = rules[target].clone();
        if differs(&page[key], &rules[target], tolerance) {
            diff.push(format!(
                "{label} {} cm ≠ {} cm",
                value(&page[key]),
                value(&rules[target])
            ));
        }
    }
    if !s(page, "orientation").is_empty() && page["orientation"] != rules["orientation"] {
        diff.push(format!(
            "Hướng {} ≠ {}",
            s(page, "orientation"),
            s(rules, "orientation")
        ));
    }
    if diff.is_empty() {
        return;
    }
    let target = format!(
        "A4 (21×29.7cm), L:{} R:{} T:{} B:{} cm",
        value(&rules["marginLeftCm"]),
        value(&rules["marginRightCm"]),
        value(&rules["marginTopCm"]),
        value(&rules["marginBottomCm"])
    );
    let context = json!({"componentId":"page_layout","text":"Thiết lập trang (Page Setup)"});
    let mut finding = issue(
        &context,
        "layout",
        "page_layout",
        "error",
        "Sai quy chuẩn khổ giấy A4 hoặc lề trang",
        (diff.join(", "), target),
        diff.join(" | "),
    );
    finding["fixLabel"] = json!("Đặt khổ A4 & lề chuẩn");
    out.push(fix(finding, "updatePageLayout", patch));
}

pub(super) fn check(input: &V, out: &mut Vec<V>) {
    if !input["layout"].is_null() {
        layout(input, out);
        if yes(&input["settings"], "autoHyphenation") {
            let context = json!({"componentId":"word_setup","text":"Cài đặt tài liệu"});
            out.push(issue(
                &context,
                "hyphen",
                "word_setup",
                "info",
                "Đang bật Automatic Hyphenation",
                ("Bật", "Tắt"),
                "Quy chuẩn yêu cầu tắt tự động nối gạch từ (Automatic Hyphenation).",
            ));
        }
        for table in list(&input["tables"]) {
            let rows = table["rowCount"].as_u64().unwrap_or_default();
            if !yes(table, "excluded") && rows >= 4 && !yes(table, "hasRepeatHeader") {
                let label = format!(
                    "Bảng #{}",
                    table["tableIndex"].as_u64().unwrap_or_default() + 1
                );
                let context = json!({"index":table["startParagraphIndex"],"componentId":"table_header","text":label});
                out.push(issue(
                    &context,
                    "tbl_hdr",
                    "word_setup",
                    "info",
                    format!("{label} ({rows} dòng) chưa bật Repeat Header Rows"),
                    ("Tắt", "Bật cho bảng nhiều trang"),
                    "Các bảng dài nhiều dòng nên bật Repeat Header Rows để lặp lại tiêu đề khi sang trang.",
                ));
            }
        }
    }
    let footer = &input["footerInfo"];
    if footer.is_null() {
        return;
    }
    let r = &input["rules"]["page_number"];
    let p = json!({"componentId":"page_number","text":"Footer / Số trang"});
    let align = s(r, "alignment");
    let size = value(&r["sizePt"]);
    if !yes(footer, "hasPageNumber") {
        out.push(issue(
            &p,
            "pgnum_miss",
            "page_layout",
            "warning",
            "Tài liệu chưa đánh số trang (Page Number) ở Footer",
            ("Không có số trang", format!("{align}, {size} pt")),
            format!("Quy chuẩn yêu cầu đánh số trang ở Footer ({align}, {size} pt)."),
        ));
        return;
    }
    let font = s(footer, "font");
    if !font.is_empty() && font.trim().to_lowercase() != s(r, "font").trim().to_lowercase() {
        out.push(issue(
            &p,
            "pgnum_font",
            "wrong_font_family",
            "warning",
            "Sai phông chữ số trang",
            (font, s(r, "font")),
            "Chỉnh phông số trang ở chân trang.",
        ));
    }
    if align != "Inherit" && !s(footer, "alignment").is_empty() && footer["alignment"] != align {
        out.push(issue(
            &p,
            "pgnum_align",
            "wrong_alignment",
            "warning",
            "Sai căn lề số trang (Page Number)",
            (s(footer, "alignment"), align),
            format!("Số trang trong Footer cần căn {align}."),
        ));
    }
    if differs(&footer["sizePt"], &r["sizePt"], 0.25) {
        out.push(issue(
            &p,
            "pgnum_size",
            "wrong_font_size",
            "warning",
            "Sai cỡ chữ số trang (Page Number)",
            (
                format!("{} pt", value(&footer["sizePt"])),
                format!("{size} pt"),
            ),
            format!("Số trang trong Footer cần cỡ {size} pt."),
        ));
    }
}
