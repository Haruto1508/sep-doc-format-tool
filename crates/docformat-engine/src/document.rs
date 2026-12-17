use crate::{
    archive::{self, Files},
    audit, edit, insert, plan, rules,
    tree::*,
    xml,
};
use serde_json::{json, Value as V};
use std::{collections::HashMap, ops::Range};
mod editing;
mod model;
mod objects;

pub struct Picture {
    pub path: String,
    pub width_cm: f32,
}
pub struct Paragraph {
    pub text: String,
    pub runs: Vec<V>,
    pub style: V,
    pub writable: bool,
    pub label: String,
    pub images: Vec<Picture>,
    pub break_after: bool,
    pub border: bool,
    pub cell: Option<(usize, usize, usize)>,
    path: Vec<usize>,
}
pub enum Block {
    Text(usize),
    Row {
        cells: Vec<Vec<usize>>,
        header: bool,
    },
}
impl Block {
    pub fn indices(&self) -> Vec<usize> {
        match self {
            Self::Text(i) => vec![*i],
            Self::Row { cells, .. } => cells.iter().flatten().copied().collect(),
        }
    }
}
pub struct Snapshot {
    xml: Vec<u8>,
    files: Files,
}
pub struct Document {
    root: V,
    body: Vec<usize>,
    files: Files,
    styles: model::Styles,
    pub paragraphs: Vec<Paragraph>,
    pub blocks: Vec<Block>,
    tables: Vec<V>,
    pub layout: V,
}
impl Document {
    pub fn blank() -> Result<Self, String> {
        Self::open(&insert::blank()?)
    }
    pub fn open(input: &[u8]) -> Result<Self, String> {
        let mut files = archive::read(input)?;
        let xml = files
            .remove("word/document.xml")
            .ok_or("Không tìm thấy word/document.xml.")?;
        if !files.contains_key("[Content_Types].xml") {
            return Err("Tệp thiếu thông tin DOCX.".into());
        }
        Self::load(files, &xml)
    }
    pub fn snapshot(&self) -> Snapshot {
        Snapshot {
            xml: serialize(&self.root),
            files: self.files.clone(),
        }
    }
    pub fn restore(s: Snapshot) -> Result<Self, String> {
        Self::load(s.files, &s.xml)
    }
    fn load(files: Files, input: &[u8]) -> Result<Self, String> {
        let root = xml::tree(input)?;
        let doc = kids(&root)
            .iter()
            .position(|v| tag(v) == "w:document")
            .ok_or("Không đọc được tài liệu Word.")?;
        let body = kids(&kids(&root)[doc])
            .iter()
            .position(|v| tag(v) == "w:body")
            .ok_or("Không có nội dung DOCX.")?;
        let mut new = Self {
            root,
            body: vec![doc, body],
            styles: model::Styles::read(&files)?,
            files,
            paragraphs: vec![],
            blocks: vec![],
            tables: vec![],
            layout: V::Null,
        };
        new.rebuild();
        Ok(new)
    }
    pub fn save(&self) -> Result<Vec<u8>, String> {
        let mut files = self.files.clone();
        files.insert("word/document.xml".into(), serialize(&self.root).into());
        archive::write(&files)
    }
    pub fn media(&self, path: &str) -> Option<&[u8]> {
        self.files.get(path).map(|b| b.as_ref())
    }
    fn rebuild(&mut self) {
        self.paragraphs.clear();
        self.blocks.clear();
        self.tables.clear();
        self.layout = model::layout(pos(&self.root, &self.body));
        self.walk(self.body.clone(), None);
        let mut counters: HashMap<String, usize> = HashMap::new();
        for p in &mut self.paragraphs {
            if p.style["listType"] == "bullet" {
                p.label = "•".into()
            } else if p.style["listType"] == "numbered" {
                let id = format!("{}:{}", p.style["numId"], p.style["listLevel"]);
                let n = counters.entry(id).or_default();
                *n += 1;
                p.label = format!("{n}.");
            }
        }
    }
    fn walk(&mut self, path: Vec<usize>, cell: Option<(usize, usize, usize)>) {
        for i in 0..kids(pos(&self.root, &path)).len() {
            let mut at = path.clone();
            at.push(i);
            let node = pos(&self.root, &at);
            match tag(node) {
                "w:p" => {
                    let index = self.paragraphs.len();
                    let p = model::paragraph(node, at, index, &self.styles, cell);
                    self.paragraphs.push(p);
                    if cell.is_none() {
                        self.blocks.push(Block::Text(index))
                    }
                }
                "w:tbl" if cell.is_none() => self.table(at),
                "w:sdt" | "w:sdtContent" | "w:customXml" | "w:ins" | "w:tbl" | "w:tr" | "w:tc" => {
                    self.walk(at, cell)
                }
                _ => (),
            }
        }
    }
    fn table(&mut self, path: Vec<usize>) {
        let ti = self.tables.len();
        let start = self.paragraphs.len();
        let mut rows = 0;
        let mut repeat = false;
        for i in 0..kids(pos(&self.root, &path)).len() {
            let mut at = path.clone();
            at.push(i);
            let row = pos(&self.root, &at);
            if tag(row) != "w:tr" {
                continue;
            }
            let mut cells = vec![];
            let head = has(child(row, "w:trPr"), "w:tblHeader");
            repeat |= head;
            for j in 0..kids(row).len() {
                let mut tc = at.clone();
                tc.push(j);
                if tag(pos(&self.root, &tc)) != "w:tc" {
                    continue;
                }
                let first = self.paragraphs.len();
                self.walk(tc, Some((ti, rows, cells.len())));
                cells.push((first..self.paragraphs.len()).collect());
            }
            if !cells.is_empty() {
                self.blocks.push(Block::Row {
                    cells,
                    header: head || rows == 0,
                })
            }
            rows += 1;
        }
        self.tables.push(json!({"tableIndex":ti,"startParagraphIndex":start,"endParagraphIndex":self.paragraphs.len().saturating_sub(1),"rowCount":rows,"hasRepeatHeader":repeat}));
    }
    pub fn scan(&self, config: &V, first: usize) -> Result<V, String> {
        let mut request = rules::effective(config);
        let mut ps = vec![];
        let mut cover = vec![];
        for (i, p) in self.paragraphs.iter().enumerate() {
            let mut item = p.style.clone();
            item["text"] = json!(p.text);
            item["runs"] = json!(p.runs);
            if i < first {
                cover.push(item)
            } else {
                ps.push(item)
            }
        }
        let mut tables = self.tables.clone();
        for t in &mut tables {
            t["excluded"] =
                json!(t["startParagraphIndex"].as_u64().unwrap_or_default() < (first as u64))
        }
        request["paragraphs"] = V::Array(ps);
        request["cover"] = V::Array(cover);
        request["layout"] = self.layout.clone();
        request["tables"] = V::Array(tables);
        request["settings"] = self.styles.settings.clone();
        if request["general"]["checkPageNumber"] != false {
            request["footerInfo"] = self.styles.footer.clone()
        }
        let mut result: V =
            serde_json::from_slice(&audit::check(&request)?).map_err(|e| e.to_string())?;
        if let Some(issues) = result["issues"].as_array_mut() {
            issues.retain(|it| {
                request["checks"][it["category"].as_str().unwrap_or("")] != false
                    && it["paragraphIndex"]
                        .as_u64()
                        .is_none_or(|i| i >= first as u64)
            });
        }
        Ok(result)
    }
    pub fn apply(&mut self, actions: &[V]) -> Result<(), String> {
        let bytes = plan::plan(&serde_json::to_vec(actions).map_err(|e| e.to_string())?)?;
        let planned: Vec<V> = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        let mut updated = HashMap::new();
        let mut page = None;
        for a in planned {
            if a["type"] == "updatePageLayout" {
                let old = child(pos(&self.root, &self.body), "w:sectPr");
                let source = page.unwrap_or_else(|| {
                    if old.is_null() {
                        elem("w:sectPr", json!({}), vec![])
                    } else {
                        old.clone()
                    }
                });
                page = Some(edit::updated(&source, &a)?);
            } else {
                let i = a["paragraphIndex"].as_u64().ok_or("Thiếu vị trí đoạn.")? as usize;
                let source = self.node(i)?;
                let n = updated.entry(i).or_insert_with(|| source.clone());
                *n = edit::updated(n, &a)?;
            }
        }
        for (i, n) in updated {
            *pos_mut(&mut self.root, &self.paragraphs[i].path) = n;
        }
        if let Some(n) = page {
            let body = children(pos_mut(&mut self.root, &self.body));
            if let Some(old) = body.iter_mut().find(|v| tag(v) == "w:sectPr") {
                *old = n
            } else {
                body.push(n)
            }
        }
        self.rebuild();
        Ok(())
    }
    fn node(&self, i: usize) -> Result<&V, String> {
        let p = self.paragraphs.get(i).ok_or("Đoạn không tồn tại.")?;
        Ok(pos(&self.root, &p.path))
    }
}
