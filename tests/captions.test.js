import test from "node:test";
import assert from "node:assert/strict";
import { zip } from "../frontend/core/zip.js";
import { openDocx } from "../frontend/core/docx-adapter.js";
import { captionCategories, auditDocument } from "../frontend/core/checker.js";
import { fixAndCheck } from "../frontend/core/fixer.js";

const paragraph = text => "<w:p><w:r><w:t>" + text + "</w:t></w:r></w:p>";
const image = "<w:p><w:r><w:drawing><wp:inline/></w:drawing></w:r></w:p>";
const cell = content => "<w:tc>" + content + "</w:tc>";
const table = "<w:tbl><w:tr>" + cell(paragraph("A")) + cell(paragraph("B")) +
  "</w:tr><w:tr>" + cell(paragraph("C")) + cell(paragraph("D")) + "</w:tr></w:tbl>";
const open = async body => openDocx(await zip(new Map([
  ["word/document.xml", "<w:document><w:body>" + body + "</w:body></w:document>"],
  ["word/_rels/document.xml.rels", "<Relationships/>"]
])), "captions.docx");
const audit = (model, mode = "sequential") => auditDocument(model, { customRules: { general: { figureNumberMode: mode } } });
const labels = report => report.issues.filter(issue => captionCategories.includes(issue.category));
const onlyCaptions = async (doc, mode) => fixAndCheck(doc, labels(await audit(doc.model, mode)), m => audit(m, mode));

test("Figure and Table each start at 1 and continue across chapters. Ignore empty paragraphs, lists and references", async () => {
  const doc = await open(paragraph("LIST OF FIGURES") + paragraph("Figure 9. Obsolete ..... 8") +
    paragraph("Chapter 1") + image + "<w:p/>" + paragraph("Figure 1. Sơ đồ") +
    paragraph("Table 1. Số liệu") + "<w:p/>" + table + paragraph("Figure 1 shows our results.") +
    paragraph("Chapter 2") + paragraph("Table 2. Phụ lục") + table + image + paragraph("Figure 2. Kết quả"));
  const scan = await auditDocument(doc.model);
  assert.deepEqual(scan.captionCounts, { figure: 2, table: 2 });
  assert.deepEqual(labels(scan), []);
  assert.equal(scan.outline.filter(i => /_caption$/.test(i.componentId)).length, 4);
});

test("Missing captions reserve their sequence numbers and a table counts once regardless of its rows and cells", async () => {
  const doc = await open(image + paragraph("A paragraph of ordinary text.") + table + paragraph("Khác.") +
    image + paragraph("Figure 2. Mô hình") + paragraph("Table 2. Kết quả") + table);
  const issues = labels(await audit(doc.model));
  assert.deepEqual(issues.map(i => [i.paragraphIndex, i.expectedValue]), [[0, "Figure 1. Tên ảnh"], [2, "Table 1. Tên bảng"]]);
  assert.ok(issues.every(i => !i.fixable));
  assert.equal(await onlyCaptions(doc), null);
  assert.equal(doc.dirty, false);
});

test("Correct duplicate, skipped, swapped or malformed prefixes without changing title runs. One undo restores them", async () => {
  const cap = '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Figure </w:t></w:r><w:r><w:t>1:</w:t></w:r>' +
    '<w:r><w:rPr><w:i/></w:rPr><w:t> Phân tích &amp; đánh giá</w:t></w:r></w:p>';
  const doc = await open(image + paragraph("Figure 1. Lần đầu") + image + cap +
    paragraph("table 8.Báo cáo") + table + paragraph("Chuyển đoạn.") +
    image + paragraph("Table 9.  Ảnh số ba") + paragraph("Dòng cuối.") + paragraph("Bảng 4: Kết quả") + table);
  const issues = labels(await audit(doc.model));
  assert.equal(issues.length, 4);
  assert.ok(issues.some(i => i.title.includes("Trùng")));
  assert.ok(issues.every(i => i.fixable));
  const outcome = await onlyCaptions(doc);
  assert.equal(outcome.remaining, 0);
  const { model: reopened } = await openDocx(await doc.exportBytes());
  assert.deepEqual(labels(await audit(reopened)), []);
  assert.deepEqual(reopened.paragraphs.filter(p => /^(Figure|Table)/.test(p.text)).map(p => p.text), [
    "Figure 1. Lần đầu", "Figure 2. Phân tích & đánh giá", "Table 1. Báo cáo", "Figure 3. Ảnh số ba", "Table 2. Kết quả"
  ]);
  assert.ok(reopened.paragraphs[3].runs[0].bold);
  assert.ok(reopened.paragraphs[3].runs.at(-1).italic);
  await doc.undo();
  assert.equal(doc.dirty, false);
  assert.equal(labels(await audit(doc.model)).length, 4);
});

test("Wrong placement, missing names and automatic Word fields remain manual", async () => {
  const field = '<w:p><w:r><w:t>Figure </w:t><w:fldChar w:fldCharType="begin"/><w:instrText>SEQ Figure</w:instrText>' +
    '<w:fldChar w:fldCharType="separate"/><w:t>99</w:t><w:fldChar w:fldCharType="end"/><w:t>. Diagram</w:t></w:r></w:p>';
  const doc = await open(paragraph("Figure 1.") + image + paragraph("Text.") + table + paragraph("Table 1.") +
    paragraph("Other text.") + image + field);
  const issues = labels(await audit(doc.model));
  assert.equal(issues.filter(i => i.id.includes("_pos_")).length, 2);
  assert.equal(issues.filter(i => i.id.includes("_noname_")).length, 2);
  assert.equal(issues.filter(i => i.id.includes("_num_")).length, 1);
  assert.equal(issues.length, 5);
  assert.ok(issues.every(i => !i.fixable));
});

test("Shared Figure numbers follow object order. By-chapter mode restarts both sequences", async () => {
  const doc = await open(paragraph("CHƯƠNG 1") + image + paragraph("Figure 1. Flow") +
    paragraph("Figure 2. Data") + table + paragraph("CHƯƠNG 2") + paragraph("Figure 3. Score") + table +
    image + paragraph("Figure 4. Model"));
  assert.deepEqual(labels(await audit(doc.model,"shared")), []);
  await onlyCaptions(doc, "by_chapter");
  assert.deepEqual(labels(await audit(doc.model, "by_chapter")), []);
  assert.deepEqual(doc.model.paragraphs.filter(p => /^(Figure|Table)/.test(p.text)).map(p => p.text), [
    "Figure 1.1. Flow", "Table 1.1. Data", "Table 2.1. Score", "Figure 2.1. Model"
  ]);
});

test("Excluded pages do not advance the counts. Section scans include prior objects and cannot change unrelated labels", async () => {
  const doc = await open(image + paragraph("Figure 1. Cover") + image + paragraph("Figure 1. A") +
    image + paragraph("Figure 9. B"));
  const skip = await auditDocument(doc.model, { startParagraphIndex: 2 });
  assert.equal(skip.captionCounts.figure, 2);
  assert.deepEqual(labels(skip).map(i => i.expectedValue), ["Figure 2. B"]);
  const part = await auditDocument(doc.model, { scope: "section", sectionStartIndex: 4, sectionEndIndex: 5 });
  assert.deepEqual(labels(part).map(i => i.expectedValue), ["Figure 3. B"]);
  const checks = Object.fromEntries(captionCategories.map(key => [key, false]));
  assert.deepEqual(labels(await auditDocument(doc.model, { customRules: { checks } })), []);
});

test("Each drawing advances the count, including images with a caption in a table cell", async () => {
  const two = "<w:p><w:r><w:drawing/><w:drawing/></w:r></w:p>";
  const doc = await open(paragraph("Table 1. Model") +
    "<w:tbl><w:tr>" + cell(image + paragraph("Figure 1. Logo")) + cell(paragraph("Text")) + "</w:tr></w:tbl>" +
    two + paragraph("Figure 3. Second") + image + paragraph("Figure 4. Last"));
  const report = await audit(doc.model);
  assert.deepEqual(report.captionCounts, { figure: 4, table: 1 });
  assert.deepEqual(labels(report).map(i => i.expectedValue), ["Figure 2. Tên ảnh"]);
});

test("A field result is read without converting the Word field into ordinary text", async () => {
  const cap = '<w:p><w:r><w:t>Figure </w:t></w:r><w:fldSimple w:instr="SEQ Figure"><w:r><w:t>1</w:t></w:r>' +
    '</w:fldSimple><w:r><w:t>. Architecture</w:t></w:r></w:p>';
  const doc = await open(image + cap);
  assert.deepEqual(labels(await audit(doc.model)), []);
  const bad = await open(image + cap.replace(">1<", ">3<"));
  assert.deepEqual(labels(await audit(bad.model)).map(i => i.fixable), [false]);
});

test("Label without a number, missing punctuation and missing spaces are corrected, with names intact", async () => {
  const doc = await open(image + paragraph("Figure Sơ đồ") + image + paragraph("Figure 2 Kết quả") +
    paragraph("Table 1.Kết quả") + table + paragraph("Figure. 5.2.3. Số liệu") + table);
  assert.equal(labels(await audit(doc.model)).length, 4);
  await onlyCaptions(doc);
  assert.deepEqual(labels(await audit(doc.model)), []);
  assert.deepEqual(doc.model.paragraphs.filter(p => /^(Figure|Table)/.test(p.text)).map(p => p.text), [
    "Figure 1. Sơ đồ", "Figure 2. Kết quả", "Table 1. Kết quả", "Table 2. Số liệu"
  ]);
});
