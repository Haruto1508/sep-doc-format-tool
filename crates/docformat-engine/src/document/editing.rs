use super::*;

fn run(source: &V, s: &str, patch: &V) -> Result<V, String> {
    let mut r = if source.is_null() {
        elem("w:r", json!({}), vec![])
    } else {
        source.clone()
    };
    let parts = children(&mut r);
    parts.retain(|v| tag(v) == "w:rPr");
    let mut word = String::new();
    let flush = |word: &mut String, parts: &mut Vec<V>| {
        if !word.is_empty() {
            parts.push(elem(
                "w:t",
                json!({"xml:space":"preserve"}),
                vec![json!({"type":"text","text":word})],
            ));
            word.clear()
        }
    };
    for c in s.chars() {
        match c {
            '\n' | '\t' => {
                flush(&mut word, parts);
                parts.push(elem(
                    if c == '\n' { "w:br" } else { "w:tab" },
                    json!({}),
                    vec![],
                ))
            }
            '\r' => (),
            '\u{0}'..='\u{1f}' | '\u{fffe}' | '\u{ffff}' => {
                return Err("Ký tự không tương thích với XML.".into())
            }
            _ => word.push(c),
        }
    }
    flush(&mut word, parts);
    if patch.as_object().is_some_and(|o| !o.is_empty()) {
        let p = elem("w:p", json!({}), vec![r]);
        let mut change = patch.clone();
        change["type"] = json!("updateTextStyle");
        let updated = edit::updated(&p, &change)?;
        return Ok(child(&updated, "w:r").clone());
    }
    Ok(r)
}

fn fragment_of(p: &V, start: usize, end: usize, patch: &V) -> Result<Vec<V>, String> {
    let mut offset = 0;
    let mut result = Vec::new();
    for r in kids(p).iter().filter(|n| tag(n) == "w:r") {
        let s = model::run_text(r);
        let len = s.chars().count();
        let a = start.saturating_sub(offset).min(len);
        let b = end.saturating_sub(offset).min(len);
        if a < b {
            if a == 0 && b == len && patch.is_null() {
                result.push(r.clone())
            } else {
                result.push(run(
                    r,
                    &s.chars().skip(a).take(b - a).collect::<String>(),
                    patch,
                )?)
            }
        }
        offset += len
    }
    Ok(result)
}
fn source_at(p: &V, index: usize) -> &V {
    let mut offset = 0;
    for r in kids(p).iter().filter(|n| tag(n) == "w:r") {
        offset += model::run_text(r).chars().count();
        if index <= offset {
            return r;
        }
    }
    &V::Null
}
fn paragraph(source: &V, runs: Vec<V>, continuation: bool) -> V {
    let mut n = source.clone();
    if continuation {
        for k in ["w14:paraId", "w14:textId"] {
            n["attrs"].as_object_mut().unwrap().remove(k);
        }
    }
    let fields = children(&mut n);
    fields.retain(|node| tag(node) == "w:pPr");
    if continuation {
        if let Some(props) = fields.first_mut() {
            children(props).retain(|f| tag(f) != "w:pageBreakBefore")
        }
    }
    fields.extend(runs);
    n
}
impl Document {
    fn writable(&self, i: usize) -> Result<&Paragraph, String> {
        self.paragraphs
            .get(i)
            .filter(|p| p.writable)
            .ok_or_else(|| "Đoạn này chứa đối tượng hoặc trường đặc biệt, chỉ có thể xem.".into())
    }
    fn update_para(&mut self, i: usize, n: V) {
        let p = &self.paragraphs[i];
        let mut new = model::paragraph(&n, p.path.clone(), i, &self.styles, p.cell);
        new.label.clone_from(&p.label);
        *pos_mut(&mut self.root, &p.path) = n;
        self.paragraphs[i] = new;
    }
    pub fn format(&mut self, i: usize, range: Range<usize>, patch: &V) -> Result<(), String> {
        let p = self.writable(i)?;
        let n = self.node(i)?;
        let len = p.text.chars().count();
        if range.end > len || range.start > range.end {
            return Err("Vùng chọn đã thay đổi.".into());
        }
        if range.is_empty() {
            let mut a = patch.clone();
            a["type"] = json!("updateTextStyle");
            a["paragraphIndex"] = json!(i);
            return self.apply(&[a]);
        }
        let mut runs = fragment_of(n, 0, range.start, &V::Null)?;
        runs.extend(fragment_of(n, range.start, range.end, patch)?);
        runs.extend(fragment_of(n, range.end, len, &V::Null)?);
        self.update_para(i, paragraph(n, runs, false));
        Ok(())
    }
    pub fn type_text(&mut self, i: usize, text: &str, patch: &V) -> Result<(), String> {
        let old = &self.writable(i)?.text;
        if old == text {
            return Ok(());
        }
        let prefix = old
            .chars()
            .zip(text.chars())
            .take_while(|(a, b)| a == b)
            .count();
        let len = old.chars().count();
        let next = text.chars().count();
        let suffix = old
            .chars()
            .rev()
            .zip(text.chars().rev())
            .take(len.min(next) - prefix)
            .take_while(|(a, b)| a == b)
            .count();
        let n = self.node(i)?;
        let mut runs = fragment_of(n, 0, prefix, &V::Null)?;
        let insert = text
            .chars()
            .skip(prefix)
            .take(next - prefix - suffix)
            .collect::<String>();
        if !insert.is_empty() || text.is_empty() {
            runs.push(run(source_at(n, prefix), &insert, patch)?);
        }
        runs.extend(fragment_of(n, len - suffix, len, &V::Null)?);
        self.update_para(i, paragraph(n, runs, false));
        Ok(())
    }
    pub fn split(
        &mut self,
        i: usize,
        range: Range<usize>,
        new_page: bool,
    ) -> Result<usize, String> {
        let p = self.writable(i)?;
        let n = self.node(i)?;
        if has(n, "w:sectPr")
            || range.end > p.text.chars().count()
            || range.start > range.end
            || (new_page && p.cell.is_some())
        {
            return Err("Không thể tách đoạn tại vị trí này.".into());
        }
        let before = paragraph(n, fragment_of(n, 0, range.start, &V::Null)?, false);
        let mut after = paragraph(n, fragment_of(n, range.end, usize::MAX, &V::Null)?, true);
        if new_page {
            after = edit::updated(
                &after,
                &json!({"type":"updateParagraphStyle","pageBreakBefore":true}),
            )?
        }
        let (&at, parent) = self.paragraphs[i].path.split_last().unwrap();
        children(pos_mut(&mut self.root, parent)).splice(at..=at, [before, after]);
        self.rebuild();
        Ok(i + 1)
    }
    pub fn join(&mut self, i: usize) -> Result<usize, String> {
        let a = self.writable(i)?;
        let b = self.writable(i + 1)?;
        let (&ia, parent) = self.paragraphs[i].path.split_last().unwrap();
        let (&ib, other) = self.paragraphs[i + 1].path.split_last().unwrap();
        let pos = a.text.chars().count();
        let page_break = b.style["pageBreakBefore"] == true;
        let children = children(pos_mut(&mut self.root, parent));
        if parent != other
            || ib <= ia
            || children[ia + 1..ib].iter().any(|n| n["type"] != "text")
            || has(&children[ia], "w:sectPr")
            || has(&children[ib], "w:sectPr")
            || page_break
        {
            return Err("Chỉ nối được hai đoạn liền nhau trong cùng phần.".into());
        }
        let second = children.remove(ib);
        children[ia]["children"]
            .as_array_mut()
            .unwrap()
            .extend(kids(&second).iter().filter(|n| tag(n) == "w:r").cloned());
        self.rebuild();
        Ok(pos)
    }
    pub fn replace_all(
        &mut self,
        from: usize,
        needle: &str,
        replacement: &str,
    ) -> Result<usize, String> {
        if needle.is_empty() || needle == replacement {
            return Ok(0);
        }
        let mut updates = vec![];
        let mut total = 0;
        for (i, p) in self
            .paragraphs
            .iter()
            .enumerate()
            .skip(from)
            .filter(|(_, p)| p.writable && p.text.contains(needle))
        {
            let n = self.node(i)?;
            let mut runs = vec![];
            let mut offset = 0;
            let mut start = 0;
            for (at, _) in p.text.match_indices(needle) {
                let idx = offset + p.text[start..at].chars().count();
                runs.extend(fragment_of(n, offset, idx, &V::Null)?);
                if !replacement.is_empty() {
                    runs.push(run(source_at(n, idx + 1), replacement, &V::Null)?)
                }
                start = at + needle.len();
                offset = idx + needle.chars().count();
                total += 1;
            }
            runs.extend(fragment_of(n, offset, usize::MAX, &V::Null)?);
            updates.push((i, paragraph(n, runs, false)));
        }
        for (i, n) in updates {
            self.update_para(i, n)
        }
        Ok(total)
    }
}
