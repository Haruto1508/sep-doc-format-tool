use crate::xml;
use serde_json::Value;
use std::io::{Cursor, Write};
use zip::{write::SimpleFileOptions, ZipWriter};

const WORD: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE: &str = "http://schemas.openxmlformats.org/package/2006/relationships";

pub fn blank() -> Result<Vec<u8>, String> {
    let mut styles = format!(
        r#"<w:styles xmlns:w="{WORD}">
        <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="26"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault></w:docDefaults>
        <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr></w:style>"#
    );
    for (id, size) in [
        ("Title", 48),
        ("Subtitle", 36),
        ("Heading1", 32),
        ("Heading2", 28),
        ("Heading3", 26),
        ("Heading4", 26),
        ("Heading5", 24),
        ("Heading6", 24),
    ] {
        let level = id
            .strip_prefix("Heading")
            .and_then(|s| s.parse::<u32>().ok());
        let outline = level
            .map(|n| format!(r#"<w:outlineLvl w:val="{}"/>"#, n - 1))
            .unwrap_or_default();
        let align = if level.is_some() { "left" } else { "center" };
        let name = level
            .map(|n| format!("heading {n}"))
            .unwrap_or_else(|| id.to_owned());
        styles.push_str(&format!(r#"<w:style w:type="paragraph" w:styleId="{id}"><w:name w:val="{name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:jc w:val="{align}"/>{outline}</w:pPr><w:rPr><w:b/><w:sz w:val="{size}"/></w:rPr></w:style>"#));
    }
    styles.push_str("</w:styles>");
    let parts = [
        ("[Content_Types].xml",r#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>"#.to_string()),
        ("_rels/.rels",format!(r#"<Relationships xmlns="{PACKAGE}"><Relationship Id="rId1" Type="{REL}/officeDocument" Target="word/document.xml"/></Relationships>"#)),
        ("word/document.xml",format!(r#"<w:document xmlns:w="{WORD}"><w:body><w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1701" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>"#)),
        ("word/_rels/document.xml.rels",format!(r#"<Relationships xmlns="{PACKAGE}"><Relationship Id="rId1" Type="{REL}/styles" Target="styles.xml"/></Relationships>"#)),
        ("word/styles.xml",styles)
    ];
    let mut package = ZipWriter::new(Cursor::new(Vec::new()));
    for (path, part) in parts {
        package
            .start_file(path, SimpleFileOptions::default())
            .map_err(|e| e.to_string())?;
        package
            .write_all(part.as_bytes())
            .map_err(|e| e.to_string())?;
    }
    Ok(package.finish().map_err(|e| e.to_string())?.into_inner())
}

pub(crate) fn table(rows: u64, columns: u64, width: u64) -> String {
    let cell_width = width / columns;
    let borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
        .map(|side| format!(r#"<w:{side} w:val="single" w:sz="6" w:color="8697B1"/>"#))
        .join("");
    let grid = format!(r#"<w:gridCol w:w="{cell_width}"/>"#).repeat(columns as usize);
    let mut result = format!(
        r#"<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>{borders}</w:tblBorders></w:tblPr><w:tblGrid>{grid}</w:tblGrid>"#
    );
    for i in 0..rows {
        let head = if i == 0 {
            "<w:trPr><w:tblHeader/></w:trPr>"
        } else {
            ""
        };
        let shade = if i == 0 {
            r#"<w:shd w:fill="E1EBFA"/>"#
        } else {
            ""
        };
        let cell = format!(
            r#"<w:tc><w:tcPr><w:tcW w:w="{cell_width}" w:type="dxa"/>{shade}</w:tcPr><w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr></w:p></w:tc>"#
        );
        result.push_str(&format!(
            "<w:tr>{head}{}</w:tr>",
            cell.repeat(columns as usize)
        ));
    }
    result.push_str("</w:tbl>");
    result
}

pub(crate) fn drawing(id: u64, cx: u64, cy: u64) -> String {
    format!(
        r#"<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing
        xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
        xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
        xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="{REL}">
        <wp:inline><wp:extent cx="{cx}" cy="{cy}"/><wp:docPr id="{id}" name="Picture {id}"/>
        <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
        <pic:pic><pic:nvPicPr><pic:cNvPr id="{id}" name="Picture {id}"/><pic:cNvPicPr/></pic:nvPicPr>
        <pic:blipFill><a:blip r:embed="rIdDocFormat{id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
        <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>
        <a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>
        </a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>"#
    )
}

pub fn block(input: &[u8]) -> Result<Vec<u8>, String> {
    let args: Value = serde_json::from_slice(input).map_err(|e| e.to_string())?;
    let number = |key: &str, max: u64| {
        args[key]
            .as_u64()
            .filter(|v| (1..=max).contains(v))
            .ok_or("Kích thước không hợp lệ.")
    };
    let element = match args["kind"].as_str() {
        Some("table") => table(
            number("rows", 50)?,
            number("columns", 12)?,
            number("width", 32000)?,
        ),
        Some("picture") => drawing(
            number("id", u32::MAX as u64)?,
            number("cx", 30000000)?,
            number("cy", 30000000)?,
        ),
        Some("line") => concat!(
            "<w:p><w:pPr><w:pBdr>",
            r#"<w:bottom w:val="single" w:sz="10" w:color="536B8A" w:space="2"/>"#,
            "</w:pBdr></w:pPr></w:p>"
        )
        .to_owned(),
        _ => return Err("Nội dung chèn chưa được hỗ trợ.".into()),
    };
    xml::parse(element.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn new_word_package_contains_valid_xml() {
        let mut archive = zip::ZipArchive::new(Cursor::new(blank().unwrap())).unwrap();
        for path in [
            "[Content_Types].xml",
            "_rels/.rels",
            "word/document.xml",
            "word/styles.xml",
            "word/_rels/document.xml.rels",
        ] {
            let mut entry = archive.by_name(path).unwrap();
            let mut bytes = vec![];
            std::io::Read::read_to_end(&mut entry, &mut bytes).unwrap();
            xml::parse(&bytes).unwrap();
        }
    }
    #[test]
    fn table_limits_and_dimensions() {
        assert!(block(br#"{"kind":"table","rows":0,"columns":4,"width":8000}"#).is_err());
        assert!(block(br#"{"kind":"table","rows":100000,"columns":2,"width":8000}"#).is_err());
        let result = table(2, 3, 9000);
        assert_eq!(result.matches("<w:tc>").count(), 6);
        assert_eq!(result.matches(r#"<w:gridCol w:w="3000"/>"#).count(), 3);
    }
}
