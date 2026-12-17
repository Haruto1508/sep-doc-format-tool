use super::*;
use docformat_engine::document::Snapshot;
use std::{
    collections::{HashMap, HashSet},
    ops::Range,
    time::{Duration, Instant},
};

struct Checkpoint {
    snapshot: Snapshot,
    rev: u64,
    index: usize,
    range: Range<usize>,
}
pub struct Editor {
    pub doc: Document,
    pub name: String,
    pub source: Option<PathBuf>,
    pub index: usize,
    pub range: Range<usize>,
    pub jump: bool,
    pub audit: V,
    pub first: usize,
    pub marks: HashSet<usize>,
    pub images: HashMap<String, Option<egui::TextureHandle>>,
    pub words: usize,
    pub page: usize,
    pub pages: usize,
    pub layout: Option<paper::LayoutCache>,
    rev: u64,
    next: u64,
    saved: u64,
    undo: Vec<Checkpoint>,
    redo: Vec<Checkpoint>,
    typed: Option<(usize, Instant)>,
    pending: bool,
}
impl Editor {
    pub fn new(doc: Document, source: Option<PathBuf>) -> Self {
        let name = source
            .as_ref()
            .map(|v| name(v))
            .unwrap_or_else(|| "Tài liệu mới.docx".to_owned());
        Self {
            doc,
            name,
            source,
            index: 0,
            range: 0..0,
            jump: false,
            audit: V::Null,
            first: 0,
            marks: HashSet::new(),
            images: HashMap::new(),
            words: 0,
            page: 1,
            pages: 1,
            layout: None,
            rev: 0,
            next: 0,
            saved: 0,
            undo: vec![],
            redo: vec![],
            typed: None,
            pending: true,
        }
    }
    pub fn dirty(&self) -> bool {
        self.rev != self.saved
    }
    pub fn saved(&mut self) {
        self.saved = self.rev;
        self.typed = None
    }
    pub fn can_undo(&self) -> bool {
        !self.undo.is_empty()
    }
    pub fn can_redo(&self) -> bool {
        !self.redo.is_empty()
    }
    fn checkpoint(&self) -> Checkpoint {
        Checkpoint {
            snapshot: self.doc.snapshot(),
            rev: self.rev,
            index: self.index,
            range: self.range.clone(),
        }
    }
    pub fn goto(&mut self, index: usize, range: Range<usize>) {
        self.index = index.min(self.doc.paragraphs.len().saturating_sub(1));
        self.range = range;
        self.jump = true;
        self.typed = None
    }
    pub fn undo(&mut self, redo: bool) -> Result<(), String> {
        let Some(state) = (if redo { &mut self.redo } else { &mut self.undo }).pop() else {
            return Ok(());
        };
        let current = self.checkpoint();
        self.doc = Document::restore(state.snapshot)?;
        (if redo { &mut self.undo } else { &mut self.redo }).push(current);
        self.images.clear();
        self.rev = state.rev;
        self.layout = None;
        self.pending = true;
        self.goto(state.index, state.range);
        Ok(())
    }
    fn mutate<T>(
        &mut self,
        typing: bool,
        op: impl FnOnce(&mut Document) -> Result<T, String>,
    ) -> Result<T, String> {
        let group = typing
            && self
                .typed
                .is_some_and(|(i, t)| self.index == i && t.elapsed() < Duration::from_millis(850));
        let before = (!group).then(|| self.checkpoint());
        let result = op(&mut self.doc)?;
        if let Some(checkpoint) = before {
            if self.undo.len() >= 30 {
                self.undo.remove(0);
            }
            self.undo.push(checkpoint)
        }
        self.redo.clear();
        self.next += 1;
        self.rev = self.next;
        self.layout = None;
        self.pending = true;
        self.typed = typing.then(|| (self.index, Instant::now()));
        Ok(result)
    }
    pub fn change<T>(
        &mut self,
        op: impl FnOnce(&mut Document) -> Result<T, String>,
    ) -> Result<T, String> {
        self.mutate(false, op)
    }
    pub fn type_text(&mut self, i: usize, s: &str) -> Result<(), String> {
        self.mutate(true, |d| d.type_text(i, s, &V::Null))
    }
    pub fn format(&mut self, patch: V) -> Result<(), String> {
        let (i, r) = (self.index, self.range.clone());
        self.change(|d| d.format(i, r, &patch))?;
        self.jump = true;
        Ok(())
    }
    pub fn paragraph(&mut self, mut patch: V) -> Result<(), String> {
        patch["type"] = json!("updateParagraphStyle");
        patch["paragraphIndex"] = json!(self.index);
        self.change(|d| d.apply(&[patch]))
    }
    pub fn split(&mut self, new_page: bool) -> Result<(), String> {
        let (i, r) = (self.index, self.range.clone());
        let next = self.change(|d| d.split(i, r, new_page))?;
        self.goto(next, 0..0);
        Ok(())
    }
    pub fn insert(
        &mut self,
        op: impl FnOnce(&mut Document, usize, usize) -> Result<usize, String>,
    ) -> Result<(), String> {
        let (i, at) = (self.index, self.range.start);
        let next = self.change(|d| op(d, i, at))?;
        self.goto(next, 0..0);
        Ok(())
    }
    pub fn style(&self) -> V {
        let Some(p) = self.doc.paragraphs.get(self.index) else {
            return V::Null;
        };
        let mut pos = 0;
        let mut style = p.style.clone();
        let end = p.text.chars().count();
        for run in &p.runs {
            pos += s(&run["text"]).chars().count();
            if pos > self.range.start || pos == end {
                if let (Some(dst), Some(src)) = (style.as_object_mut(), run.as_object()) {
                    dst.extend(src.clone())
                }
                break;
            }
        }
        style
    }
    pub fn issues(&self) -> &[V] {
        self.audit["issues"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default()
    }
    pub fn scan(&mut self, ctx: &egui::Context, cfg: &V, force: bool) -> Result<(), String> {
        if !force {
            if !self.pending {
                return Ok(());
            }
            if self
                .typed
                .is_some_and(|(_, t)| t.elapsed() < Duration::from_millis(350))
            {
                ctx.request_repaint_after(Duration::from_millis(355));
                return Ok(());
            }
        }
        self.pending = false;
        self.words = self
            .doc
            .paragraphs
            .iter()
            .map(|p| p.text.split_whitespace().count())
            .sum();
        self.audit = self.doc.scan(cfg, self.first)?;
        self.marks = self
            .issues()
            .iter()
            .filter_map(|v| v["paragraphIndex"].as_u64().map(|i| i as usize))
            .collect();
        ctx.request_repaint();
        Ok(())
    }
    pub fn find(&mut self, needle: &str) -> Result<(), String> {
        if needle.is_empty() {
            return Ok(());
        }
        let n = self.doc.paragraphs.len();
        if n == 0 {
            return Ok(());
        }
        for k in 0..=n {
            let i = (self.index + k) % n;
            let text = &self.doc.paragraphs[i].text;
            let start = if k == 0 { self.range.end } else { 0 };
            let offset = text
                .char_indices()
                .nth(start)
                .map_or(text.len(), |(p, _)| p);
            if let Some(at) = text[offset..].find(needle) {
                let a = start + text[offset..offset + at].chars().count();
                self.goto(i, a..a + needle.chars().count());
                return Ok(());
            }
        }
        Err("Không tìm thấy nội dung.".into())
    }
}
