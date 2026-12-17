use super::*;
use std::collections::{HashMap, HashSet};

pub(super) fn parse(text: &str) -> Option<V> {
    let text = text.trim();
    let label = re!(r"(?i)^(Figure|Fig\.?|Image|Hình|Ảnh|Table|Bảng)")
        .find(text)?
        .as_str();
    let tail = &text[label.len()..];
    if tail.starts_with(|c: char| c.is_alphabetic() || c == '_')
        || re!(r"(?i)^Table\s+of\s+|(?:\.{3,}|\t)\s*[0-9]+$").is_match(text)
    {
        return None;
    }
    let rest = re!(r"^\s*[.:#]?\s*").replace(tail, "");
    let number = re!(r"(?i)^(?:[A-Z]|[0-9]+)(?:\.[0-9]+)+|^[0-9]+")
        .find(&rest)
        .map(|m| m.as_str())
        .unwrap_or_default();
    let tail = &rest[number.len()..];
    let sep = re!(r"^\s*[.:)\-–—]+\s*|^\s*").find(tail)?.as_str();
    let name = &tail[sep.len()..];
    if !sep.contains('.') && re!(r"(?i)^(?:shows?|illustrates?|describes?|presents?|depicts?|summari[sz]es?|lists?|is|are|below|above|cho thấy|thể hiện|mô tả|trình bày|bên dưới|bên trên)(?:\s|$)").is_match(name){return None;}
    let start = &text[..text.len() - name.len()];
    let prefix = start.trim_end();
    let kind = if matches!(label.to_lowercase().as_str(), "table" | "bảng") {
        "table"
    } else {
        "figure"
    };
    Some(
        json!({"kind":kind,"label":label,"number":number,"captionText":name,"prefixText":prefix,"gap":&start[prefix.len()..]}),
    )
}

#[derive(Default)]
struct Entry {
    index: usize,
    kind: &'static str,
    ordinal: u64,
    meta: V,
    caption: Option<usize>,
    claimed: bool,
    misplaced: bool,
}

fn info(meta: &V) -> &V {
    if meta["figureMeta"].is_null() {
        &meta["tableMeta"]
    } else {
        &meta["figureMeta"]
    }
}

// Pair by conventional position and matching label. A candidate between
// a table and a drawing can only be claimed by one of them.
fn pair(stream: &mut [Entry], meta: &mut [V], shared: bool) {
    let mut pairs = Vec::new();
    for i in 0..stream.len() {
        let kind = stream[i].kind;
        if kind.is_empty() {
            continue;
        }
        let index = stream[i].index;
        if kind == "figure" && stream[i].ordinal == 0 && !info(&meta[index]).is_null() {
            stream[i].caption = Some(index);
            continue;
        }
        let direction = if kind == "table" { -1 } else { 1 };
        for side in [direction, -direction] {
            let Some(j) = i.checked_add_signed(side).filter(|&j| j < stream.len()) else {
                continue;
            };
            let candidate = &stream[j].meta;
            if candidate.is_null() {
                continue;
            }
            let matches = candidate["kind"] == kind || (shared && candidate["label"] == "Figure");
            pairs.push(((!matches, side != direction), i, j));
        }
    }
    pairs.sort_by_key(|p| p.0);
    for ((_, misplaced), i, j) in pairs {
        if stream[i].caption.is_some() || stream[j].claimed {
            continue;
        }
        let idx = stream[j].index;
        let kind = stream[i].kind;
        stream[i].caption = Some(idx);
        stream[i].misplaced = misplaced;
        stream[j].claimed = true;
        meta[idx]["componentId"] = json!(format!("{kind}_caption"));
        meta[idx]["figureMeta"] = V::Null;
        meta[idx]["tableMeta"] = V::Null;
        meta[idx][format!("{kind}Meta")] = stream[j].meta.clone();
    }
}

fn flow(paras: &[V], tables: &V, meta: &mut [V], shared: bool) -> Vec<Entry> {
    let mut main = vec![];
    let mut cells = std::collections::BTreeMap::<_, Vec<Entry>>::new();
    let starts: HashMap<_, _> = list(tables)
        .iter()
        .map(|t| (t["tableIndex"].as_u64(), &t["startParagraphIndex"]))
        .collect();
    let mut previous = &V::Null;
    for (index, p) in paras.iter().enumerate() {
        if yes(p, "inToc") {
            continue;
        }
        let table = yes(p, "inTable");
        let stream =
            if table {
                let id = p["tableIndex"].as_u64();
                if starts.get(&id).map(|&n| *n == p["index"]).unwrap_or(
                    !yes(previous, "inTable") || previous["tableIndex"] != p["tableIndex"],
                ) {
                    main.push(Entry {
                        index,
                        kind: "table",
                        ..Entry::default()
                    });
                }
                cells
                    .entry((id, p["tableRowIndex"].as_u64(), p["tableColIndex"].as_u64()))
                    .or_default()
            } else {
                &mut main
            };
        if yes(p, "hasImage") {
            for ordinal in 0..p["imageCount"].as_u64().unwrap_or(1).max(1) {
                stream.push(Entry {
                    index,
                    ordinal,
                    kind: "figure",
                    ..Entry::default()
                });
            }
        } else if meta[index]["componentId"] != "empty" {
            let data = if table {
                parse(s(p, "text")).unwrap_or_default()
            } else {
                info(&meta[index]).clone()
            };
            stream.push(Entry {
                index,
                meta: data,
                ..Entry::default()
            });
        }
        previous = p;
    }
    pair(&mut main, meta, shared);
    for mut cell in cells.into_values() {
        if cell.iter().any(|e| !e.kind.is_empty()) {
            pair(&mut cell, meta, shared);
            main.extend(cell.into_iter().filter(|e| !e.kind.is_empty()));
        }
    }
    main.sort_by_key(|e| e.index);
    main
}

pub(super) fn inspect(paras: &[V], tables: &V, meta: &mut [V], mode: &str) -> (V, Vec<Vec<V>>) {
    let shared = mode == "shared";
    let flow = flow(paras, tables, meta, shared);
    let has_objects = flow.iter().any(|e| !e.kind.is_empty());
    let mut counts = json!({"figure":0,"table":0});
    let mut checks = vec![Vec::new(); paras.len()];
    let mut counters: HashMap<String, (usize, HashSet<String>)> = HashMap::new();
    for entry in flow {
        let i = entry.index;
        let p = &paras[i];
        let object = !entry.kind.is_empty();
        if entry.claimed || (!object && entry.meta.is_null()) {
            continue;
        }
        let kind = if object {
            entry.kind
        } else {
            s(&entry.meta, "kind")
        };
        let table = kind == "table";
        let (name, tag, category, missing, place) = if table {
            (
                "bảng",
                "tbl",
                "table_numbering",
                "table_numbering",
                "trên bảng",
            )
        } else {
            (
                "ảnh",
                "fig",
                "figure_numbering",
                "image_missing_caption",
                "dưới ảnh",
            )
        };
        let label = if table && !shared { "Table" } else { "Figure" };
        let mut add = |idx: usize,
                       code: &str,
                       cat: &str,
                       title: String,
                       current: &str,
                       expected: &str,
                       description: &str,
                       patch: Option<V>| {
            let p = &paras[idx];
            if !yes(p, "inScope") {
                return;
            }
            let mut item = issue(
                p,
                &format!("{tag}_{code}"),
                cat,
                if patch.is_some() { "error" } else { "warning" },
                title,
                (current, expected),
                description,
            );
            item["componentId"] = meta[idx]["componentId"].clone();
            if s(p, "text").trim().is_empty() {
                item["snippet"] = json!(if yes(p, "inTable") {
                    "Bảng"
                } else {
                    "Hình ảnh"
                });
            }
            if let Some(patch) = patch {
                item = fix(item, "replaceText", patch);
            }
            checks[idx].push(item);
        };
        if !object && has_objects {
            if !s(&entry.meta, "number").is_empty() {
                add(
                    i,
                    "orphan",
                    category,
                    format!("Chú thích chưa ghép được với {name}"),
                    s(&entry.meta, "prefixText"),
                    &format!("Đặt ngay {place}"),
                    &format!("Kiểm tra chú thích bị lặp hoặc nằm cách xa {name}."),
                    None,
                );
            }
            continue;
        }
        let caption = if object { entry.caption } else { Some(i) };
        if object && (yes(p, "inScope") || caption.is_some_and(|idx| yes(&paras[idx], "inScope"))) {
            counts[kind] = json!(counts[kind].as_u64().unwrap_or_default() + 1);
        }
        let chapter = if mode == "by_chapter" {
            if meta[i]["currentChapter"].is_null() {
                "1".into()
            } else {
                value(&meta[i]["currentChapter"])
            }
        } else {
            String::new()
        };
        let (counter, seen) = counters.entry(format!("{label}{chapter}")).or_default();
        *counter += 1;
        let number = if chapter.is_empty() {
            counter.to_string()
        } else {
            format!("{chapter}.{counter}")
        };
        let expected = format!("{label} {number}.");
        let example = format!("{expected} Tên {name}");
        let Some(idx) = caption else {
            let id = if entry.ordinal == 0 {
                "nocap".into()
            } else {
                format!("nocap{}", entry.ordinal)
            };
            add(
                i,
                &id,
                missing,
                format!("Thiếu chú thích {name}"),
                &format!("Không có nhãn {place}"),
                &example,
                &format!("Thêm một dòng ngay {place} và nhập tên mô tả nội dung."),
                None,
            );
            continue;
        };
        let c = info(&meta[idx]);
        let prefix = s(c, "prefixText");
        let body = s(c, "captionText");
        if entry.misplaced {
            add(
                idx,
                "pos",
                category,
                format!("Sai vị trí chú thích {name}"),
                if table {
                    "Dưới bảng"
                } else {
                    "Trên ảnh"
                },
                if table {
                    "Trên bảng"
                } else {
                    "Dưới ảnh"
                },
                &format!("Di chuyển chú thích ngay {place}."),
                None,
            );
        }
        if !re!(r"[\p{L}\p{N}\p{S}]").is_match(body) {
            add(
                idx,
                "noname",
                missing,
                format!("Thiếu tên {name}"),
                prefix,
                &example,
                "Nhập tên mô tả sau số thứ tự và dấu chấm.",
                None,
            );
        }
        let gap = if body.is_empty() { "" } else { " " };
        let old_gap = s(c, "gap");
        let old_number = s(c, "number");
        if prefix != expected || old_gap != gap {
            let reason = if c["label"] != label {
                "Sai nhãn"
            } else if old_number.is_empty() {
                "Thiếu số thứ tự"
            } else if old_number != number {
                if seen.contains(old_number) {
                    "Trùng số thứ tự"
                } else {
                    "Sai số thứ tự"
                }
            } else {
                "Sai dấu chấm hoặc khoảng trắng"
            };
            let (from, to) = if old_gap == gap {
                (prefix.to_string(), expected.clone())
            } else {
                (format!("{prefix}{old_gap}"), format!("{expected}{gap}"))
            };
            let safe = !yes(&paras[idx], "protectedNumber") && !from.contains(['\t', '\r', '\n']);
            let patch =
                safe.then(|| json!({"find":paras[idx]["text"],"prefix":from,"newPrefix":to}));
            add(
                idx,
                "num",
                category,
                format!("{reason} {name}"),
                &format!("{prefix}{old_gap}{body}")
                    .chars()
                    .take(90)
                    .collect::<String>(),
                &format!("{expected}{gap}{body}")
                    .chars()
                    .take(90)
                    .collect::<String>(),
                if safe {
                    "Giữ nguyên tên và sửa phần nhãn, số thứ tự."
                } else {
                    "Kiểm tra nhãn hoặc cập nhật trường đánh số trong Word."
                },
                patch,
            );
        }
        if !old_number.is_empty() {
            seen.insert(old_number.into());
        }
    }
    (counts, checks)
}
