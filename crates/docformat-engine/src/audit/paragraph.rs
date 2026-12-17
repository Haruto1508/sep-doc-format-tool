use super::*;

static NUMBER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(?:[0-9]+\)|[-•*]\s)").unwrap());
static REFERENCE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\[[0-9]+\]\s+").unwrap());

#[derive(Default)]
pub(super) struct HeadingState {
    level: u64,
    numbers: Vec<u64>,
}

fn style(finding: V, patch: V) -> V {
    fix(finding, "updateParagraphStyle", patch)
}

impl HeadingState {
    fn visit(&mut self, p: &V, rule: &V, out: &mut Vec<V>) {
        let meta = &p["headingMeta"];
        let current = s(p, "namedStyleType");
        let expected = s(p, "expectedNamedStyle");
        let missing = yes(p, "missingStyleSignal");
        let visible = yes(p, "inScope");
        let patch = json!({"namedStyleType":expected});
        if meta.is_null() {
            if !p["chapterMeta"].is_null() {
                self.level = 1;
                self.numbers.clear();
            }
            if visible
                && !yes(p, "hasImage")
                && !yes(p, "inToc")
                && (missing || (!expected.is_empty() && !current.is_empty() && expected != current))
            {
                out.push(style(
                    issue(
                        p,
                        "style",
                        "missing_style",
                        "warning",
                        "Loại văn bản chưa phù hợp",
                        (if missing { "Chưa đặt" } else { current }, expected),
                        format!("Đặt kiểu đoạn tương ứng với {}.", s(rule, "name")),
                    ),
                    patch,
                ));
            }
            return;
        }
        let level = meta["expectedLevel"].as_u64().unwrap_or_default();
        let actual = meta["actualLevel"].as_u64().unwrap_or_default();
        let target = format!("HEADING_{level}");
        if visible {
            if missing || actual == 0 {
                let finding = issue(
                    p,
                    "miss_style",
                    "missing_style",
                    "error",
                    "Chưa gán kiểu tiêu đề",
                    (current, target),
                    format!("Đoạn này là tiêu đề cấp {level} nhưng chưa được gán style Heading {level}."),
                );
                out.push(style(finding, patch));
            } else if actual != level {
                out.push(style(
                    issue(
                        p,
                        "head_lvl",
                        "heading_hierarchy",
                        "error",
                        "Sai cấp tiêu đề",
                        (format!("HEADING_{actual}"), target),
                        format!(
                            "Mục \"{}\" thuộc cấp {level} nhưng lại gán Heading {actual}.",
                            preview(s(p, "text"), 40)
                        ),
                    ),
                    patch,
                ));
            } else if self.level > 0 && level > self.level + 1 {
                out.push(issue(
                    p,
                    "head_skip",
                    "heading_hierarchy",
                    "warning",
                    format!(
                        "Nhảy cóc cấp tiêu đề (Heading {} → Heading {level})",
                        self.level
                    ),
                    (
                        format!("Heading {level}"),
                        format!("Heading {}", self.level + 1),
                    ),
                    "Không nên bỏ qua cấp tiêu đề trung gian trong cấu trúc cây mục lục.",
                ));
            }
        }
        self.level = level;
        if let Some(parts) = meta["segments"].as_array() {
            let numbers: Vec<_> = parts.iter().filter_map(V::as_u64).collect();
            if let (Some((&curr, parent)), Some((&prev, last))) =
                (numbers.split_last(), self.numbers.split_last())
            {
                let next = prev.saturating_add(1);
                if visible && parent == last && curr != next {
                    let expected = parent
                        .iter()
                        .chain([&next])
                        .map(u64::to_string)
                        .collect::<Vec<_>>()
                        .join(".");
                    out.push(issue(
                        p,
                        "head_seq",
                        "heading_hierarchy",
                        "warning",
                        "Số thứ tự đề mục bị nhảy hoặc trùng",
                        (s(meta, "prefix"), expected),
                        format!(
                            "Sau mục kết thúc bằng .{prev} cần là .{next}, hiện tại là .{curr}."
                        ),
                    ));
                }
            }
            self.numbers = numbers;
        }
    }
}

fn image(p: &V, input: &V, out: &mut Vec<V>) {
    let general = &input["general"];
    let current = s(p, "namedStyleType");
    if yes(p, "hasImage")
        && yes(general, "disallowImageInHeading")
        && (matches!(current, "TITLE" | "SUBTITLE") || current.starts_with("HEADING_"))
    {
        let mut item = issue(
            p,
            "img_head",
            "image_in_heading",
            "error",
            "Ảnh bị gán kiểu tiêu đề",
            (current, "NORMAL_TEXT"),
            "Đoạn chứa hình ảnh đang mang kiểu tiêu đề và có thể xuất hiện trong mục lục.",
        );
        item["snippet"] = if s(p, "text").trim().is_empty() {
            json!("[Hình ảnh không có chữ]")
        } else {
            json!(format!("[Ảnh] {}", s(&item, "snippet")))
        };
        out.push(style(item, json!({"namedStyleType":"NORMAL_TEXT"})));
    }
    if p["componentId"] != "image_only" {
        return;
    }
    let align = s(general, "imageAlignment");
    if align != "Any" && !s(p, "alignment").is_empty() && p["alignment"] != align {
        let mut item = issue(
            p,
            "img_align",
            "wrong_alignment",
            "warning",
            "Sai căn lề hình ảnh",
            (s(p, "alignment"), align),
            format!("Hình ảnh cần được căn {align}."),
        );
        item["snippet"] = json!("[Hình ảnh]");
        out.push(style(item, json!({"alignment":align})));
    }
    let before = &general["imageBeforePt"];
    let after = &general["imageAfterPt"];
    if yes(input, "checkSpacing")
        && (differs(&p["beforePt"], before, 0.5) || differs(&p["afterPt"], after, 0.5))
    {
        let mut item = issue(
            p,
            "img_space",
            "wrong_spacing",
            "info",
            "Sai khoảng cách trên/dưới hình ảnh",
            (
                format!(
                    "B:{}pt, A:{}pt",
                    value(&p["beforePt"]),
                    value(&p["afterPt"])
                ),
                format!("B:{}pt, A:{}pt", value(before), value(after)),
            ),
            "Điều chỉnh khoảng cách trước và sau hình ảnh.",
        );
        item["snippet"] = json!("[Hình ảnh]");
        out.push(style(
            item,
            json!({"beforePt":before,"afterPt":after,"lineSpacing":1}),
        ));
    }
}

fn formatting(p: &V, input: &V, rule: &V, heading: bool, out: &mut Vec<V>) {
    let id = s(p, "componentId");
    let name = s(rule, "name");
    let align = s(rule, "alignment");
    if align != "Inherit" && !s(p, "alignment").is_empty() && p["alignment"] != align {
        out.push(style(
            issue(
                p,
                "align",
                "wrong_alignment",
                "warning",
                format!("Sai căn lề đoạn văn ({name})"),
                (s(p, "alignment"), align),
                format!("{name} yêu cầu căn lề {align}."),
            ),
            json!({"alignment":align}),
        ));
    }
    let spacing = &input["spacing"][id];
    if yes(input, "checkSpacing")
        && [("lineSpacing", 0.02), ("beforePt", 0.1), ("afterPt", 0.1)]
            .iter()
            .any(|&(key, tol)| differs(&p[key], &spacing[key], tol))
    {
        let label = |v: &V| {
            format!(
                "Line {}, B:{}pt, A:{}pt",
                value(&v["lineSpacing"]),
                value(&v["beforePt"]),
                value(&v["afterPt"])
            )
        };
        let item = issue(
            p,
            "space",
            "wrong_spacing",
            "warning",
            format!("Sai giãn dòng hoặc đoạn ({name})"),
            (label(p), label(spacing)),
            format!("Quy chuẩn {name} yêu cầu {}.", label(spacing)),
        );
        out.push(style(item,json!({"lineSpacing":spacing["lineSpacing"],"beforePt":spacing["beforePt"],"afterPt":spacing["afterPt"]})));
    }
    let layout = &input["layoutRules"];
    if yes(input, "checkIndents") {
        let indent = match id {
            "chapter_title" => {
                json!({"indentLeftCm":layout["headingIndentCm"],"firstLineIndentCm":0})
            }
            _ if heading => json!({"indentLeftCm":layout["headingIndentCm"],"firstLineIndentCm":0}),
            "body_text" => json!({"firstLineIndentCm":layout["firstLineIndentCm"]}),
            "bullet_list" if p["listLevel"].as_u64().unwrap_or_default() == 0 => {
                json!({"indentLeftCm":layout["bulletIndentCm"],"hangingIndentCm":layout["bulletHangingIndentCm"]})
            }
            "references" => {
                json!({"indentLeftCm":layout["referenceHangingIndentCm"],"hangingIndentCm":layout["referenceHangingIndentCm"]})
            }
            _ => V::Null,
        };
        let fields = [
            ("indentLeftCm", "Trái"),
            ("firstLineIndentCm", "Dòng đầu"),
            ("hangingIndentCm", "Treo"),
        ];
        if fields
            .iter()
            .any(|&(key, _)| differs(&p[key], &indent[key], 0.05))
        {
            let describe = |v: &V| {
                fields
                    .iter()
                    .filter(|&&(k, _)| !indent[k].is_null())
                    .map(|&(k, label)| format!("{label} {} cm", value(&v[k])))
                    .collect::<Vec<_>>()
                    .join(", ")
            };
            let item = issue(
                p,
                "indent",
                "wrong_indent",
                "warning",
                format!("Sai thụt lề · {name}"),
                (describe(p), describe(&indent)),
                "Điều chỉnh thụt lề của đoạn.",
            );
            out.push(style(item, indent));
        }
    }
    let mut labels = vec![];
    let mut patch = json!({});
    for (key, label, applies) in [
        (
            "keepNext",
            "Giữ với đoạn sau",
            heading || id == "table_caption",
        ),
        ("keepLines", "Giữ các dòng cùng trang", heading),
        (
            "pageBreakBefore",
            "Ngắt trang trước chương",
            id == "chapter_title",
        ),
        ("widowControl", "Tránh dòng lẻ đầu và cuối trang", true),
    ] {
        if applies && p[key] == false {
            labels.push(label);
            patch[key] = json!(true);
        }
    }
    if !labels.is_empty() {
        let item = issue(
            p,
            "pagination",
            "word_setup",
            "info",
            format!("Thiết lập ngắt trang · {name}"),
            ("Chưa bật", labels.join(", ")),
            "Bật trong tùy chọn phân trang của đoạn.",
        );
        out.push(if input["sourceType"] == "docx" {
            style(item, patch)
        } else {
            item
        });
    }
}

pub(super) fn check(p: &V, input: &V, headings: &mut HeadingState, out: &mut Vec<V>) {
    let id = s(p, "componentId");
    let rule = &input["rules"][id];
    let text = s(p, "text");
    let visible = yes(p, "inScope");
    if visible {
        image(p, input, out);
    }
    if matches!(id, "image_only" | "empty") {
        return;
    }
    let count = text.matches('—').count();
    if visible && count > 0 {
        let item = issue(
            p,
            "em_dash",
            "ai_em_dash",
            "warning",
            format!("Phát hiện {count} dấu gạch dài (\"—\")"),
            (format!("\"—\" ({count} lần)"), "\"-\""),
            "Dùng dấu trừ \"-\" thay cho dấu gạch dài \"—\".",
        );
        out.push(fix(
            item,
            "replaceText",
            json!({"find":text,"normalizeDashes":true}),
        ));
    }
    // Previous headings still establish numbering when checking a subsection.
    headings.visit(p, rule, out);
    if !visible {
        return;
    }
    let heading = id.starts_with("heading_");
    text::check(p, input, out);
    formatting(p, input, rule, heading, out);
    if text.contains("    ") && !matches!(id, "code_block" | "toc_content") {
        let item = issue(
            p,
            "man_space",
            "manual_formatting",
            "warning",
            "Dùng nhiều dấu cách (Manual Space) để căn chỉnh",
            ("4+ dấu cách liên tiếp", "0 khoảng trắng thừa"),
            "Dùng căn lề hoặc Tab Stop để điều chỉnh vị trí chữ.",
        );
        out.push(fix(
            item,
            "replaceText",
            json!({"find":text,"normalizeSpaces":true}),
        ));
    }
    if yes(p, "hasManualBreak") && heading {
        out.push(issue(
            p,
            "man_br",
            "manual_formatting",
            "warning",
            "Tiêu đề chứa ngắt dòng thủ công (Shift+Enter)",
            ("Có ký tự xuống dòng", "Không có ngắt dòng thủ công"),
            "Ngắt dòng trong tiêu đề có thể làm sai mục lục.",
        ));
    }
    if id == "body_text" && s(p, "listType").is_empty() && NUMBER.is_match(text.trim()) {
        out.push(issue(
            p,
            "man_num",
            "manual_formatting",
            "info",
            "Đánh số / gạch đầu dòng thủ công (Manual Numbering)",
            ("Văn bản thường", "Bullet / Numbered List"),
            "Nên dùng danh sách tự động.",
        ));
    }
    if id == "references" && !REFERENCE.is_match(text.trim()) {
        out.push(issue(
            p,
            "ref_ieee",
            "citation_format",
            "warning",
            "Tài liệu tham khảo chưa đúng chuẩn IEEE [n]",
            (preview(text, 25), "[1] Author, Title, Year."),
            "Mỗi mục trong References phải bắt đầu bằng [1], [2], ...",
        ));
    }
}
