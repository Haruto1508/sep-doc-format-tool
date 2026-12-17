use super::captions::parse;
use super::*;

fn roman(text: &str) -> i64 {
    let (mut n, mut prev) = (0, 0);
    for ch in text.to_uppercase().chars().rev() {
        let v = match ch {
            'I' => 1,
            'V' => 5,
            'X' => 10,
            'L' => 50,
            'C' => 100,
            'D' => 500,
            'M' => 1000,
            _ => 0,
        };
        n += if v < prev { -v } else { v };
        prev = v;
    }
    n.max(1)
}

fn numbered(text: &str) -> Option<V> {
    let mat = re!(r"^([0-9]+(?:\.[0-9]+){0,5})\.?\s+(.+)$").captures(text)?;
    let prefix = &mat[1];
    let title = mat[2].trim();
    let parts = prefix
        .split('.')
        .map(str::parse::<u64>)
        .collect::<Result<Vec<_>, _>>()
        .ok()?;
    if title.is_empty()
        || (parts.len() == 1
            && (parts[0] > 30
                || text.encode_utf16().count() > 110
                || (title.starts_with(|c: char| c.is_ascii_lowercase())
                    && !text[prefix.len()..].starts_with('.'))))
        || (parts.len() == 2 && !text.contains(' ') && parts[1] > 50)
    {
        return None;
    }
    Some(json!({"prefix":prefix,"segments":parts,"expectedLevel":parts.len(),"title":title}))
}

struct State {
    chapter: V,
    appendix: bool,
    mode: &'static str,
    visual: &'static str,
    explicit: bool,
}

fn adjacent<'a>(iter: impl Iterator<Item = &'a V>) -> bool {
    for q in iter {
        if yes(q, "hasImage") || yes(q, "inTable") {
            return true;
        }
        if !s(q, "text").trim().is_empty() || yes(q, "hasEquation") {
            break;
        }
    }
    false
}

fn metadata(id: &str, style: &str) -> V {
    json!({"componentId":id,"expectedNamedStyle":style})
}
fn normal(id: &str) -> V {
    metadata(id, "NORMAL_TEXT")
}

impl State {
    fn classify(&mut self, paragraphs: &[V], i: usize, rules: &V) -> V {
        let p = &paragraphs[i];
        let text = s(p, "text").trim();
        let named = s(p, "namedStyleType");
        let body = &rules["body_text"];
        let font = s(p, "font");
        let size = p["sizePt"].as_f64().unwrap_or_default();
        let appearance = font == s(body, "font")
            && p["sizePt"].as_f64() == body["sizePt"].as_f64()
            && yes(p, "bold") == yes(body, "bold")
            && yes(p, "italic") == yes(body, "italic");
        if text.is_empty() && yes(p, "hasImage") {
            self.visual = "figure";
            return normal("image_only");
        }
        if text.is_empty() && !yes(p, "hasEquation") {
            return metadata("empty", named);
        }
        if yes(p, "inTable") {
            self.visual = "table";
            return normal(if yes(p, "isTableHeader") {
                "table_header"
            } else {
                "table_content"
            });
        }
        let caption = parse(text);
        if yes(p, "inToc")
            || (re!(r"^.{2,}?\s+\.{2,}\s*[0-9]+$|^.{2,}?\t+[0-9]+$").is_match(text)
                && (caption.is_some() || matches!(self.mode, "toc" | "lof" | "lot")))
        {
            return normal(match self.mode {
                "lof" => "list_of_figures",
                "lot" => "list_of_tables",
                _ => "toc_content",
            });
        }
        let upper = text.to_uppercase();
        let section = match upper.as_str() {
            "TABLE OF CONTENTS" | "MỤC LỤC" | "CONTENTS" => Some(("toc", "toc_title")),
            "LIST OF FIGURES" | "DANH MỤC HÌNH" | "DANH MỤC HÌNH ẢNH" | "DANH MỤC HÌNH VẼ" => {
                Some(("lof", "heading_1"))
            }
            "LIST OF TABLES" | "DANH MỤC BẢNG" | "DANH MỤC BẢNG BIỂU" => {
                Some(("lot", "heading_1"))
            }
            "LIST OF ABBREVIATIONS" | "DANH MỤC TỪ VIẾT TẮT" => Some(("loa", "heading_1")),
            "ABSTRACT" | "TÓM TẮT" => Some(("abstract", "abstract_title")),
            "REFERENCES" | "TÀI LIỆU THAM KHẢO" | "BIBLIOGRAPHY" => {
                Some(("references", "heading_1"))
            }
            _ => None,
        };
        if let Some((mode, id)) = section {
            self.mode = mode;
            return metadata(id, "HEADING_1");
        }
        for (appendix, pattern) in [
            (
                false,
                re!(r"(?i)^(?:CHAPTER|CHƯƠNG)\s+([0-9]+|[IVXLCDM]+)\b(?:\s*[:.\-–—]\s*.*)?$"),
            ),
            (
                true,
                re!(r"(?i)^(?:APPENDIX|PHỤ\s+LỤC)\s+([A-Z]|[0-9]+)\b(?:\s*[:.\-–—]\s*.*)?$"),
            ),
        ] {
            if let Some(mat) = pattern.captures(text) {
                let raw = &mat[1];
                self.appendix = appendix;
                self.mode = if appendix { "appendix" } else { "body" };
                self.explicit |= !appendix;
                self.chapter = if appendix {
                    json!(raw.to_uppercase())
                } else {
                    json!(raw.parse::<i64>().unwrap_or_else(|_| roman(raw)))
                };
                let mut m = metadata(
                    if appendix {
                        "appendix_title"
                    } else {
                        "chapter_title"
                    },
                    "HEADING_1",
                );
                m["chapterMeta"] = json!({"chapterId":self.chapter,"rawLabel":raw});
                return m;
            }
        }
        let prefix = numbered(text);
        let actual = named
            .strip_prefix("HEADING_")
            .and_then(|v| v.parse::<u64>().ok())
            .filter(|n| (1..=6).contains(n));
        if matches!(self.mode, "lof" | "lot" | "loa" | "abstract")
            && (actual.is_some() || prefix.is_some())
        {
            self.mode = "body";
        }
        let list_type = s(p, "listType");
        if named == "TITLE"
            || (self.mode == "front"
                && i <= 2
                && named == "NORMAL_TEXT"
                && !appearance
                && size >= 20.
                && list_type.is_empty()
                && prefix.is_none()
                && caption.is_none())
        {
            return metadata("report_title", "TITLE");
        }
        if named == "SUBTITLE" {
            return metadata("subtitle", "SUBTITLE");
        }
        match self.mode {
            "lof" => return normal("list_of_figures"),
            "lot" => return normal("list_of_tables"),
            "loa" => return normal("list_of_abbreviations"),
            _ => (),
        }
        if re!(r"(?i)^(?:Keywords?|Từ khóa)\s*:").is_match(text) {
            self.mode = "body";
            return normal("keywords_content");
        }
        if self.mode == "abstract" {
            return normal("abstract_content");
        }
        if let Some(meta) = caption {
            if !s(&meta, "number").is_empty()
                || yes(p, "hasImage")
                || s(p, "styleId").eq_ignore_ascii_case("caption")
                || adjacent(paragraphs[..i].iter().rev())
                || adjacent(paragraphs[i + 1..].iter())
            {
                self.visual = if meta["kind"] == "figure" {
                    "figure"
                } else {
                    "table"
                };
                let mut m = normal(&format!("{}_caption", self.visual));
                m[format!("{}Meta", self.visual)] = meta;
                return m;
            }
        }
        if re!(r"(?i)^(?:Source|Nguồn)\s*:\s*.+$").is_match(text) {
            return normal(if self.visual == "table" {
                "table_source"
            } else {
                "figure_source"
            });
        }
        if re!(r"(?i)^(?:Note|Ghi\s*chú)\s*:\s*.+$").is_match(text) {
            return normal(match self.visual {
                "table" => "table_note",
                "figure" => "figure_note",
                _ => "note_content",
            });
        }
        if self.mode == "references" || re!(r"^\[[0-9]+\]\s+.+").is_match(text) {
            return normal("references");
        }
        let length = text.encode_utf16().count();
        let numbered = prefix.filter(|_| list_type.is_empty());
        let guess = list_type.is_empty()
            && named == "NORMAL_TEXT"
            && yes(p, "bold")
            && !appearance
            && (4..=80).contains(&length)
            && !text.ends_with(['.', ',', ':', ';', '!', '?'])
            && size >= 13.5;
        if actual.is_some() || numbered.is_some() || guess {
            let mut heading =
                numbered.unwrap_or_else(|| json!({"segments":null,"prefix":null,"title":text}));
            let level = heading["expectedLevel"]
                .as_u64()
                .or(actual)
                .unwrap_or(if size >= 16. {
                    1
                } else if size >= 14. {
                    2
                } else {
                    3
                });
            if actual.is_some() || !heading["segments"].is_null() {
                self.mode = if self.appendix { "appendix" } else { "body" };
            }
            if level == 1 && !self.appendix && !self.explicit && !heading["segments"].is_null() {
                self.chapter = heading["segments"][0].clone();
            }
            heading["actualLevel"] = json!(actual);
            heading["expectedLevel"] = json!(level);
            let mut m = metadata(&format!("heading_{level}"), &format!("HEADING_{level}"));
            m["headingMeta"] = heading;
            m["missingStyleSignal"] = json!(actual.is_none());
            return m;
        }
        if yes(p, "hasEquation")
            || (font != s(body, "font")
                && (font == "Cambria Math" || font == s(&rules["equation"], "font")))
        {
            return normal("equation");
        }
        if length < 120
            && p["alignment"] == "Right"
            && re!(r"\(([0-9]+\.[A-Z0-9]+|[A-Z]\.[0-9]+)\)\s*$").is_match(text)
        {
            return normal("equation_number");
        }
        if font != s(body, "font")
            && (matches!(font, "Consolas" | "Courier New")
                || font == s(&rules["code_block"], "font"))
            && list(&p["runs"])
                .iter()
                .all(|r| s(r, "text").trim().is_empty() || r["font"] == font)
        {
            return normal("code_block");
        }
        if list_type == "bullet" {
            return normal("bullet_list");
        }
        if list_type == "numbered" {
            return normal("numbered_list");
        }
        if p["indentLeftCm"].as_f64().unwrap_or_default() >= 1.
            && p["firstLineIndentCm"].as_f64() == Some(0.)
            && length > 30
        {
            return normal("block_quote");
        }
        self.visual = "";
        let mut m = normal("body_text");
        m["missingStyleSignal"] = json!(s(p, "styleId").is_empty());
        m
    }
}

pub(super) fn classify(paragraphs: &[V], rules: &V) -> Vec<V> {
    let mut state = State {
        chapter: V::Null,
        mode: "front",
        visual: "",
        appendix: false,
        explicit: false,
    };
    (0..paragraphs.len())
        .map(|i| {
            let mut m = state.classify(paragraphs, i, rules);
            m["currentChapter"] = state.chapter.clone();
            m["inAppendix"] = json!(state.appendix);
            m["sectionMode"] = json!(state.mode);
            m
        })
        .collect()
}
