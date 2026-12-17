import assert from "node:assert/strict";
import test from "node:test";
import { pagePlan } from "../frontend/core/pagination.js";
import { auditDocument } from "../frontend/core/checker.js";
import { openDocx } from "../frontend/core/docx-adapter.js";
import { collectFixActionsForIssues } from "../frontend/core/fixer.js";
import { zip } from "../frontend/core/zip.js";

const paragraphs = texts => texts.map((text, index) => ({ index, text, namedStyleType: "NORMAL_TEXT", styleId: "Normal" }));
const hasFooterIssue = audit => audit.issues.some(i => i.componentId === "page_number");

test("Preview pages override misleading break estimates, skipped captions do not advance numbering", async () => {
  const paras = paragraphs(["Figure 1. Trang bìa", "Tiêu đề phụ", "Figure 1. Kiến trúc"]);
  const previewLayout = { paragraphPages: new Map(paras.map(p => [p.index, p.index + 1])), pageCount: 3 };
  const doc = { paragraphs: paras };
  const scan = await auditDocument(doc, { previewLayout, skipFirstPagesCount: 2 });
  assert.equal(scan.firstCheckedIndex, 2);
  assert.equal(scan.pageMethod, "preview");
  assert.equal(scan.checkedParagraphCount, 1);
  assert.ok(scan.issues.every(i => i.paragraphIndex === 2 && i.pageHint === 3 && i.category !== "figure_numbering"));
  assert.equal(scan.outline[0].skipped, true);
  assert.equal((await auditDocument(doc, { previewLayout, skipFirstPagesCount: 3 })).issues.length, 0);
});

test("No page metadata never silently drops the whole document", async () => {
  const doc = { paragraphs: paragraphs(["Tên báo cáo", "Đoạn tiếp theo"]) };
  assert.equal(pagePlan(doc, 1).method, "unknown");
  assert.equal((await auditDocument(doc, { skipFirstPagesCount: 1 })).checkedParagraphCount, 2);
  doc.paragraphs[1].text = "CHƯƠNG 1: TỔNG QUAN";
  const scan = await auditDocument(doc, { skipFirstPagesCount: 1 });
  assert.equal(scan.pageMethod, "heading");
  assert.equal(scan.firstCheckedIndex, 1);
});

async function makeDocx(body, footer = "") {
  const files = new Map([["word/document.xml", "<w:document><w:body>" + body + "</w:body></w:document>"]]);
  if (footer) files.set("word/footer1.xml", "<w:ftr>" + footer + "</w:ftr>");
  return openDocx(await zip(files));
}

test("DOCX page markers, continuous sections, page number switch and Fix All respect the original indices", async () => {
  const file = await makeDocx(
    '<w:p><w:r><w:t>Bìa—giữ nguyên</w:t><w:br w:type="page"/></w:r></w:p>' +
    '<w:p><w:pPr><w:sectPr><w:type w:val="continuous"/></w:sectPr></w:pPr><w:r><w:lastRenderedPageBreak/><w:t>Trang—hai</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>Vẫn là trang—hai</w:t></w:r></w:p>' +
    '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' +
    '<w:p><w:r><w:t>Trang—ba</w:t></w:r></w:p>'
  );
  assert.deepEqual(file.model.paragraphs.map(p => p.pageNumber), [1, 2, 2, 2, 3]);
  const normal = await auditDocument(file.model, { skipFirstPagesCount: 2 });
  assert.ok(hasFooterIssue(normal));
  const scan = await auditDocument(file.model, { skipFirstPagesCount: 2, checkPageNumber: false });
  assert.ok(!hasFooterIssue(scan));
  assert.equal(scan.checkedParagraphCount, 1);
  assert.equal(scan.firstCheckedIndex, 4);
  await file.apply(await collectFixActionsForIssues(scan.issues));
  const { model: fixed } = await openDocx(await file.exportBytes());
  assert.deepEqual(fixed.paragraphs.map(p => p.text), ["Bìa—giữ nguyên", "Trang—hai", "Vẫn là trang—hai", "", "Trang - ba"]);
});

test("DOCX reads the PAGE field style independently of its label", async () => {
  const file = await makeDocx('<w:p><w:r><w:t>Nội dung</w:t></w:r></w:p>',
    '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:sz w:val="20"/></w:rPr><w:t>Trang </w:t></w:r>' +
    '<w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:rPr><w:sz w:val="24"/></w:rPr><w:t>8</w:t></w:r></w:p>');
  assert.equal(file.model.footerInfo.sizePt, 12);
  assert.ok(!hasFooterIssue(await auditDocument(file.model)));
});
