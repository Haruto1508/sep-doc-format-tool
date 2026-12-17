import test from "node:test";
import assert from "node:assert/strict";
import { openDocx } from "../frontend/core/docx-adapter.js";
import { tableLayout } from "../frontend/core/table-layout.js";
import { documentFlow } from "../frontend/core/document-flow.js";
import { zip } from "../frontend/core/zip.js";

const run = text => "<w:r><w:t>" + text + "</w:t></w:r>";
const para = text => "<w:p>" + run(text) + "</w:p>";
const table = body => "<w:tbl><w:tr><w:tc>" + body + "</w:tc></w:tr></w:tbl>";
async function open(body, extra = {}) {
  return openDocx(await zip(new Map(Object.entries({
    "word/document.xml": "<w:document><w:body>" + body + "</w:body></w:document>",
    ...extra
  }))), "preview.docx");
}

test("The preview follows document order including content outside the editable paragraphs", async () => {
  const file = await open(
    para("Bìa") + "<w:customXml>" + para("Tóm tắt") + "</w:customXml>" +
    "<w:sdt><w:sdtContent>" + table(para("Ô") + table(para("Bảng con"))) + "</w:sdtContent></w:sdt>" +
    "<w:p><w:del>" + run("deleted") + "</w:del><w:ins>" + run("Giữ") + "</w:ins>" +
    "<w:hyperlink>" + run(" liên kết") + "</w:hyperlink>" +
    "<mc:AlternateContent><mc:Choice><w:r><w:drawing><w:txbxContent>" + para("Hộp chữ") +
    "</w:txbxContent></w:drawing></w:r></mc:Choice><mc:Fallback>" + run("duplicate") +
    "</mc:Fallback></mc:AlternateContent></w:p>" + para("Bìa"));
  const { blocks } = documentFlow(file.model);
  assert.equal(blocks.length, 5);
  assert.equal(blocks[0].parts[0].text, "Bìa");
  assert.equal(blocks[1].parts[0].text, "Tóm tắt");
  const [cell, inner] = blocks[2].rows[0][0].content;
  assert.equal(cell.parts[0].text, "Ô");
  assert.equal(inner.rows[0][0].content[0].parts[0].text, "Bảng con");
  assert.deepEqual(blocks[3].parts.map(p => p.text), ["Giữ", " liên kết", undefined]);
  assert.equal(blocks[3].parts[2].blocks[0].parts[0].text, "Hộp chữ");
  const last = blocks[4].index;
  assert.notEqual(last, blocks[0].index);
  await file.apply([{ type: "updateTextStyle", font: "Arial", paragraphIndex: last }]);
  const edited = documentFlow(file.model);
  assert.equal(edited.blocks[4].parts[0].format.font, "Arial");
  assert.notEqual(edited.blocks[0].parts[0].format.font, "Arial");
  await file.undo();
  assert.deepEqual(documentFlow(file.model).blocks[4], blocks[4]);
});

test("Page furniture, local pictures, notes and list numbers are separate from the audit", async () => {
  const item = '<w:p><w:pPr><w:numPr><w:numId w:val="8"/></w:numPr></w:pPr>' + run("Mục") + "</w:p>";
  const drawing = id => '<w:r><w:drawing><a:blip r:embed="' + id + '"/></w:drawing></w:r>';
  const links = data => "<Relationships>" + data + "</Relationships>";
  const file = await open(item.repeat(2) + "<w:p>" + run("Chữ") + drawing("internet") +
    '<w:r><w:br w:type="page"/></w:r>' + run("Trang sau") + "</w:p>" +
    '<w:sectPr><w:headerReference r:id="head"/><w:footerReference r:id="foot"/></w:sectPr>', {
    "word/numbering.xml": '<w:numbering><w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0">' +
      '<w:numFmt w:val="upperRoman"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>' +
      '<w:num w:numId="8"><w:abstractNumId w:val="2"/></w:num></w:numbering>',
    "word/_rels/document.xml.rels": links('<Relationship Id="head" Target="header1.xml"/>' +
      '<Relationship Id="foot" Target="footer1.xml"/><Relationship Id="internet" Target="media/icon.png" TargetMode="External"/>'),
    "word/_rels/header1.xml.rels": links('<Relationship Id="img" Target="media/icon.png"/>'),
    "word/media/icon.png": Uint8Array.of(137, 80, 78, 71),
    "word/header1.xml": "<w:hdr><w:p>" + drawing("img") + run("Đầu trang") + "</w:p></w:hdr>",
    "word/footer1.xml": '<w:ftr><w:p><w:fldSimple w:instr=" PAGE "/>' +
      '<w:r><w:fldChar w:fldCharType="begin"/><w:instrText> NUMPAGES </w:instrText>' +
      '<w:fldChar w:fldCharType="separate"/><w:t>10</w:t><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>',
    "word/footnotes.xml": '<w:footnotes><w:footnote w:id="1">' + para("Chú thích") + "</w:footnote></w:footnotes>"
  });
  const { blocks, sections, notes } = documentFlow(file.model);
  assert.deepEqual(blocks.map(b => b.label), ["I.", "II.", ""]);
  assert.equal(blocks[2].parts[1].path, undefined);
  assert.equal(blocks[2].parts[2].pageBreak, true);
  const header = sections[0].headerdefault[0];
  assert.equal(header.parts[0].path, "media/icon.png");
  assert.equal(header.parts[1].text, "Đầu trang");
  assert.equal(header.index, undefined);
  assert.deepEqual(sections[0].footerdefault[0].parts.map(p => p.field), ["PAGE", "NUMPAGES"]);
  assert.equal(notes[0].content[0].parts[0].text, "Chú thích");
});

test("DOCX tables preserve absolute widths, merged columns and per-cell padding", async () => {
  const file = await open('<w:tbl><w:tblPr><w:tblW w:w="7200" w:type="dxa"/><w:jc w:val="center"/>' +
    '<w:tblCellMar><w:top w:w="40"/><w:start w:w="100"/></w:tblCellMar></w:tblPr>' +
    '<w:tblGrid><w:gridCol w:w="1800"/><w:gridCol w:w="5400"/></w:tblGrid>' +
    '<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:tcMar><w:left w:w="60"/></w:tcMar>' +
    '<w:vAlign w:val="center"/></w:tcPr>' + para("Gộp") + '</w:tc></w:tr>' +
    '<w:tr><w:tc>' + para("Cột đầu") + '</w:tc><w:tc>' + para("Cột sau") + '</w:tc></w:tr></w:tbl>');
  const block = documentFlow(file.model).blocks[0];
  assert.equal(block.alignment, "center");
  assert.equal(block.rows[0][0].vertical, "center");
  assert.equal(block.rows[0][0].span, 2);
  assert.deepEqual(block.rows[0][0].padding, [2, 5.4, 0, 3]);
  assert.deepEqual(block.rows[1][0].padding, [2, 5.4, 0, 5]);
  assert.deepEqual(tableLayout(block, 480), { width: 360, columns: [90, 270] });
  assert.deepEqual(tableLayout(block, 240), { width: 240, columns: [60, 180] });
});

test("Relative table width uses the text area and cell widths fill a missing grid", async () => {
  const file = await open('<w:tbl><w:tblPr><w:tblW w:type="pct" w:w="3750"/></w:tblPr>' +
    '<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:tcW w:type="pct" w:w="100%"/></w:tcPr>' +
    para("Tiêu đề") + '</w:tc></w:tr><w:tr><w:tc><w:tcPr><w:tcW w:type="pct" w:w="1250"/></w:tcPr>' +
    para("Cột đầu") + '</w:tc><w:tc>' + para("Cột sau") + '</w:tc></w:tr></w:tbl>');
  const block = documentFlow(file.model).blocks[0];
  assert.deepEqual(tableLayout(block, 400), { width: 300, columns: [75, 225] });
});

test("An auto table uses the grid or cell widths instead of stretching across the page", async () => {
  const body = '<w:tbl><w:tblPr><w:tblW w:type="auto" w:w="0"/></w:tblPr>' +
    '<w:tr><w:tc><w:tcPr><w:tcW w:type="dxa" w:w="1500"/></w:tcPr>' + para("Cột đầu") + '</w:tc>' +
    '<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="4500"/></w:tcPr>' + para("Cột sau") + '</w:tc></w:tr></w:tbl>';
  const file = await open(body + table(para("Không có kích thước")));
  const blocks = documentFlow(file.model).blocks;
  assert.deepEqual(tableLayout(blocks[0], 450), { width: 300, columns: [75, 225] });
  assert.deepEqual(tableLayout(blocks[1], 450), { width: 450, columns: [450] });
});
