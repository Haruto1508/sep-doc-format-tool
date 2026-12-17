use super::*;
const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const LINKS: &str = "word/_rels/document.xml.rels";
const TYPES: &str = "[Content_Types].xml";
const NUMBERS: &str = "word/numbering.xml";

fn register(files: &mut Files, id: &str, kind: &str, path: &str, mime: &str) -> Result<(), String> {
    let mut rels = if let Some(data) = files.get(LINKS) {
        xml::tree(data)?
    } else {
        xml::tree(br#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>"#)?
    };
    let mut types = xml::tree(files.get(TYPES).ok_or("Thiếu Content Types.")?)?;
    let links = children(&mut rels)
        .iter_mut()
        .find(|n| tag(n) == "Relationships")
        .ok_or("Thiếu Relationships.")?;
    let content = children(&mut types)
        .iter_mut()
        .find(|n| tag(n) == "Types")
        .ok_or("Thiếu Types.")?;
    children(links).push(elem(
        "Relationship",
        json!({"Id":id,"Type":format!("{REL}/{kind}"),"Target":path}),
        vec![],
    ));
    children(content).push(elem(
        "Override",
        json!({"PartName":format!("/word/{path}"),"ContentType":mime}),
        vec![],
    ));
    files.insert(LINKS.into(), serialize(&rels).into());
    files.insert(TYPES.into(), serialize(&types).into());
    Ok(())
}
fn unique(files: &Files, id: &str) -> bool {
    files
        .get(LINKS)
        .is_none_or(|v| !String::from_utf8_lossy(v).contains(id))
}
impl Document {
    pub fn set_list(&mut self, i: usize, kind: &str) -> Result<(), String> {
        let p = self.paragraphs.get(i).ok_or("Hãy chọn đoạn văn.")?;
        if p.style["listType"] == kind {
            return self
                .apply(&[json!({"type":"updateParagraphStyle","paragraphIndex":i,"numberId":0})]);
        }
        let mut files = self.files.clone();
        let mut nums = if let Some(b) = files.get(NUMBERS) {
            xml::tree(b)?
        } else {
            let mut id = "rIdDocFormatList".to_string();
            while !unique(&files, &id) {
                id.push('_')
            }
            register(
                &mut files,
                &id,
                "numbering",
                "numbering.xml",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml",
            )?;
            xml::tree(br#"<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>"#)?
        };
        let root = children(&mut nums)
            .iter_mut()
            .find(|n| tag(n) == "w:numbering")
            .ok_or("Định dạng danh sách không được hỗ trợ.")?;
        let seq = children(root);
        let id = seq
            .iter()
            .flat_map(|n| [attr(n, "w:numId"), attr(n, "w:abstractNumId")])
            .filter_map(|v| v.parse::<u32>().ok())
            .max()
            .unwrap_or_default()
            .checked_add(1)
            .ok_or("Quá nhiều danh sách.")?;
        let (fmt, label) = if kind == "numbered" {
            ("decimal", "%1.")
        } else {
            ("bullet", "•")
        };
        let def = fragment(&format!(
            r#"<w:abstractNum w:abstractNumId="{id}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="{fmt}"/><w:lvlText w:val="{label}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>"#
        ))?;
        let n = fragment(&format!(
            r#"<w:num w:numId="{id}"><w:abstractNumId w:val="{id}"/></w:num>"#
        ))?;
        let at = seq
            .iter()
            .position(|n| matches!(tag(n), "w:num" | "w:numIdMacAtCleanup"))
            .unwrap_or(seq.len());
        seq.splice(at..at, [def, n]);
        files.insert(NUMBERS.into(), serialize(&nums).into());
        let styles = model::Styles::read(&files)?;
        self.apply(&[json!({"type":"updateParagraphStyle","paragraphIndex":i,"numberId":id})])?;
        self.styles = styles;
        self.files = files;
        self.rebuild();
        Ok(())
    }
    fn insert_node(&mut self, i: usize, offset: usize, n: V, table: bool) -> Result<usize, String> {
        if self
            .paragraphs
            .get(i)
            .is_none_or(|p| !p.writable || p.path.len() != self.body.len() + 1)
            || has(self.node(i)?, "w:sectPr")
        {
            return Err("Đặt con trỏ ở đoạn văn bản thường ngoài bảng.".into());
        }
        let count = count_paragraphs(&n);
        let at = if offset == 0 {
            i
        } else {
            self.split(i, offset..offset, false)?
        };
        let idx = *self.paragraphs[at].path.last().unwrap();
        children(pos_mut(&mut self.root, &self.body)).insert(idx, n);
        self.rebuild();
        Ok(if table { at } else { at + count })
    }
    pub fn table_at(
        &mut self,
        i: usize,
        offset: usize,
        rows: u64,
        cols: u64,
    ) -> Result<usize, String> {
        if !(1..=50).contains(&rows) || !(1..=12).contains(&cols) {
            return Err("Bảng tối đa 50 hàng và 12 cột.".into());
        }
        let width = (self.usable_width() * 567.) as u64;
        self.insert_node(
            i,
            offset,
            fragment(&insert::table(rows, cols, width))?,
            true,
        )
    }
    pub fn line(&mut self, i: usize, offset: usize) -> Result<usize, String> {
        let n = fragment(
            r#"<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="10" w:color="536B8A" w:space="2"/></w:pBdr></w:pPr></w:p>"#,
        )?;
        self.insert_node(i, offset, n, false)
    }
    fn usable_width(&self) -> f64 {
        let l = &self.layout;
        (l["pageWidthCm"].as_f64().unwrap_or(21.)
            - l["marginLeftCm"].as_f64().unwrap_or(3.)
            - l["marginRightCm"].as_f64().unwrap_or(2.))
        .clamp(1., 55.)
    }
    pub fn picture(
        &mut self,
        i: usize,
        offset: usize,
        data: Vec<u8>,
        width: u32,
        height: u32,
    ) -> Result<usize, String> {
        if data.len() > 20 * 1024 * 1024 || width == 0 || height == 0 {
            return Err("Kích thước ảnh không hợp lệ.".into());
        }
        let (ext, mime) = if data.starts_with(b"\x89PNG\r\n\x1a\n") {
            ("png", "image/png")
        } else if data.starts_with(b"\xff\xd8\xff") {
            ("jpg", "image/jpeg")
        } else {
            return Err("Chỉ hỗ trợ PNG và JPEG.".into());
        };
        let mut files = self.files.clone();
        let mut id = 1u64;
        let source = serialize(&self.root);
        let raw = String::from_utf8_lossy(&source);
        while files.contains_key(&format!("word/media/docformat{id}.{ext}"))
            || !unique(&files, &format!("rIdDocFormat{id}"))
            || raw.contains(&format!("id=\"{id}\""))
        {
            id += 1
        }
        let target = format!("media/docformat{id}.{ext}");
        register(
            &mut files,
            &format!("rIdDocFormat{id}"),
            "image",
            &target,
            mime,
        )?;
        files.insert(format!("word/{target}"), data.into());
        let styles = model::Styles::read(&files)?;
        let scale = (self.usable_width() * 360000. / width as f64)
            .min(9525.)
            .min(7200000. / height as f64);
        let pic = fragment(&insert::drawing(
            id,
            (width as f64 * scale).max(1.) as u64,
            (height as f64 * scale).max(1.) as u64,
        ))?;
        let at = self.insert_node(i, offset, pic, false)?;
        self.styles = styles;
        self.files = files;
        self.rebuild();
        Ok(at)
    }
}
fn count_paragraphs(n: &V) -> usize {
    if tag(n) == "w:p" {
        1
    } else {
        kids(n).iter().map(count_paragraphs).sum()
    }
}
