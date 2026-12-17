use quick_xml::{events::Event, Reader};
use serde_json::{json, Value};

fn error(e: impl std::fmt::Display) -> String {
    format!("Dữ liệu XML trong DOCX không hợp lệ. {e}")
}

fn append(parent: &mut Value, child: Value) {
    let children = parent["children"].as_array_mut().unwrap();
    if child["type"] == "text" {
        if let Some(Value::String(last)) = children.last_mut().and_then(|c| c.get_mut("text")) {
            last.push_str(child["text"].as_str().unwrap());
            return;
        }
    }
    children.push(child);
}

// Preserve comments, CDATA, processing instructions and namespace prefixes
// because the caller must be able to round-trip Word-specific extensions.
pub fn parse(input: &[u8]) -> Result<Vec<u8>, String> {
    serde_json::to_vec(&tree(input)?).map_err(error)
}

pub fn tree(input: &[u8]) -> Result<Value, String> {
    let source = std::str::from_utf8(input)
        .map_err(error)?
        .trim_start_matches('\u{feff}');
    let mut reader = Reader::from_str(source);
    reader.config_mut().expand_empty_elements = true;
    let mut stack = vec![json!({"type":"root", "declaration":"", "children":[]})];
    let mut count = 0;
    loop {
        let start = reader.buffer_position() as usize;
        let event = reader.read_event().map_err(error)?;
        let raw = &source[start..reader.buffer_position() as usize];
        let parent = stack.last_mut().ok_or("XML thiếu phần tử gốc.")?;
        match event {
            Event::Start(e) => {
                count += 1;
                if count > 1_000_000 || stack.len() >= 128 {
                    return Err("Cấu trúc XML quá lớn hoặc quá sâu.".into());
                }
                let mut attrs = serde_json::Map::new();
                for attr in e.attributes() {
                    let attr = attr.map_err(error)?;
                    let key = attr.key.as_ref();
                    let val = attr
                        .normalized_value(quick_xml::XmlVersion::Implicit1_0)
                        .map_err(error)?;
                    attrs.insert(key.to_owned(), Value::String(val.into_owned()));
                }
                let name = e.name();
                let name = name.as_ref();
                stack.push(json!({"type":"element","name":name,"attrs":attrs,"children":[]}));
            }
            Event::End(_) => {
                let node = stack.pop().unwrap();
                append(stack.last_mut().ok_or("Thẻ đóng XML không hợp lệ.")?, node);
            }
            Event::Decl(_) => parent["declaration"] = json!(raw),
            Event::DocType(_) => return Err("Không hỗ trợ DTD trong DOCX.".into()),
            Event::Text(_) => append(parent, json!({"type":"text","text":raw})),
            Event::GeneralRef(_) => {
                let text = quick_xml::escape::unescape(raw).map_err(error)?;
                append(parent, json!({"type":"text","text":text}));
            }
            Event::Eof => break,
            _ => append(parent, json!({"type":"raw","raw":raw})),
        }
    }
    if stack.len() != 1 {
        return Err("XML thiếu thẻ đóng.".into());
    }
    Ok(stack.remove(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_entities_extensions_and_raw_nodes() {
        let data = parse(br#"<w:t id="&gt;">a&amp;b&#33;<!--ok--><x:e/></w:t>"#).unwrap();
        let root: Value = serde_json::from_slice(&data).unwrap();
        let node = &root["children"][0];
        assert_eq!(node["attrs"]["id"], ">");
        assert_eq!(node["children"][0]["text"], "a&b!");
        assert_eq!(node["children"][1]["raw"], "<!--ok-->");
        assert_eq!(node["children"][2]["name"], "x:e");
    }

    #[test]
    fn rejects_unclosed_elements_and_dtd() {
        assert!(parse(b"<w:p>").is_err());
        assert!(parse(b"<!DOCTYPE x><x/>").is_err());
    }
}
