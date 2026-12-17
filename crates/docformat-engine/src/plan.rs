use regex::Regex;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    sync::LazyLock,
};

static PARTS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r" *— *| {2,}|[^ —]+").unwrap());
static SPACES: LazyLock<Regex> = LazyLock::new(|| Regex::new(" {2,}").unwrap());

// Combine all requested replacements against the original text. Compute
// UTF-16 offsets before applying any edit, including case expansions.
fn replacement(action: &Value) -> Option<Value> {
    let original = action["find"].as_str()?;
    let mut edits = Vec::new();
    let mut cursor = 0;
    let mut offset = 0;
    let mut result = String::new();
    let mut add = |start: usize, part: &str, changed: &str| {
        let gap = &original[cursor..start];
        result.push_str(gap);
        offset += gap.encode_utf16().count();
        let end = offset + part.encode_utf16().count();
        let text = if action["uppercaseText"] == true {
            changed.to_uppercase()
        } else {
            changed.to_owned()
        };
        if text != part {
            edits.push(json!({"start":offset,"end":end,"text":text}));
        }
        result.push_str(&text);
        offset = end;
        cursor = start + part.len();
    };
    let mut from = 0;
    if let (Some(prefix), Some(new)) = (action["prefix"].as_str(), action["newPrefix"].as_str()) {
        if let Some(pos) = original.find(prefix).filter(|_| !prefix.is_empty()) {
            add(pos, prefix, new);
            from = pos + prefix.len();
        }
    }
    for hit in PARTS.find_iter(&original[from..]) {
        let part = hit.as_str();
        let start = hit.start() + from;
        if action["normalizeDashes"] == true && part.contains('—') {
            add(start, part, " - ");
        } else if action["normalizeSpaces"] == true {
            add(start, part, &SPACES.replace_all(part, " "));
        } else {
            add(start, part, part);
        }
    }
    if edits.is_empty() {
        return None;
    }
    result.push_str(&original[cursor..]);
    edits.reverse();
    Some(
        json!({"type":"replaceText","paragraphIndex":action["paragraphIndex"],"find":original,"replace":result,"edits":edits}),
    )
}

pub fn plan(bytes: &[u8]) -> Result<Vec<u8>, String> {
    let actions: Vec<Value> = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    let mut seen = HashSet::new();
    let mut positions = HashMap::new();
    let mut changes = Vec::<Value>::new();
    let mut result = vec![];
    for action in actions {
        if !seen.insert(action.clone()) {
            continue;
        }
        if action["type"] == "replaceText" && action["replace"].is_null() {
            let index = action["paragraphIndex"]
                .as_u64()
                .ok_or("Thiếu vị trí đoạn văn.")?;
            let pos = *positions.entry(index).or_insert_with(|| {
                changes.push(json!({}));
                changes.len() - 1
            });
            changes[pos]
                .as_object_mut()
                .unwrap()
                .extend(action.as_object().unwrap().clone());
        } else {
            result.push(action);
        }
    }
    result.extend(changes.iter().filter_map(replacement));
    serde_json::to_vec(&result).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unicode_edits_keep_original_offsets() {
        let output=replacement(&json!({"paragraphIndex":7,"find":"🙂ß—thử    tiếp","normalizeSpaces":true,"normalizeDashes":true,"uppercaseText":true})).unwrap();
        assert_eq!(output["replace"], "🙂SS - THỬ TIẾP");
        assert_eq!(output["edits"][3]["start"], 3);
        assert_eq!(output["edits"][4]["end"], 3);
    }
}
