import test from "node:test";
import assert from "node:assert/strict";
import { auditDocument } from "../frontend/core/checker.js";
import { openDocx } from "../frontend/core/docx-adapter.js";
import { collectFixActionsForIssues, countRemainingFixes } from "../frontend/core/fixer.js";
import { zip, unzip } from "../frontend/core/zip.js";
import { rememberIssuePosition } from "../frontend/ui/issue-position.js";

function panel() {
  const view = { scrollY: 4500, innerHeight: 780, scrollBy(x, dy) { this.scrollY += dy; } };
  const box = (top, bottom) => ({ getBoundingClientRect: () => ({ top, bottom }) });
  const line = box(310, 410);
  const group = { ...box(145, 600), id: "para_46", nextElementSibling: { id: "para_47" },
    querySelectorAll: () => [line] };
  const nodes = { "tab-audit": { hidden: false } };
  const document = { defaultView: view, querySelector: () => box(0, 102),
    getElementById: id => nodes[id], documentElement: { scrollHeight: 9000 } };
  const button = { ownerDocument: document, closest: selector => selector === ".issue" ? group : line };
  return { nodes, view, box, button };
}

test("Desktop anchors fixes inside the inspector without moving the outer page or undoing a user scroll", async () => {
  const { nodes, view, box, button } = panel();
  const inspector = { ...box(440, 880), scrollTop: 870, clientHeight: 440, scrollHeight: 2300,
    scrollBy(x, dy) { this.scrollTop += dy; } };
  const restore = rememberIssuePosition(button, inspector);
  nodes.para_46 = { ...box(155, 560), querySelectorAll: () => [box(320, 420)] };
  restore();
  assert.equal(inspector.scrollTop, 880);
  inspector.scrollTop = 950;
  restore();
  assert.equal(inspector.scrollTop, 950);
  const next = rememberIssuePosition(button, inspector);
  delete nodes.para_46;
  nodes.para_47 = box(460, 560);
  next();
  assert.equal(inspector.scrollTop, 962);
  assert.equal(view.scrollY, 4500);
});

test("A fresh scan verifies the chosen checks across renumbered results and duplicate text", async () => {
  const issue = (id, paragraphIndex) => ({ id, paragraphIndex, category: "wrong_font_size", componentId: "body_text" });
  const targets = [issue("size_14", 2), issue("size_21", 5)];
  assert.equal(countRemainingFixes(targets, [issue("size_14", 5), issue("size_21", 7)]), 1);
  assert.equal(countRemainingFixes(targets, [issue("size_1", 2), issue("size_2", 5)]), 2);
  assert.equal(countRemainingFixes(targets, [issue("size_21", 7)]), 0);
});

test("A Word document applies only the selected font fix to paragraph 99", async () => {
  const xml = "<w:document><w:body>" + "<w:p/>".repeat(98) +
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>' +
    '<w:color w:val="C00000"/></w:rPr><w:t>II. Example heading</w:t></w:r></w:p></w:body></w:document>';
  const original = await zip(new Map([["word/document.xml", xml]]));
  const file = await openDocx(original, "Báo cáo.docx");
  const issue = (await auditDocument(file.model)).issues.find(i => i.paragraphIndex === 98 && i.currentValue === "Calibri");
  assert.ok(issue?.fixable);
  await file.apply(await collectFixActionsForIssues([issue]));
  const output = await file.exportBytes();
  const result = (await openDocx(output)).model.paragraphs[98];
  assert.equal(result.font, "Times New Roman");
  assert.equal(result.color, "#C00000");
  assert.equal(result.text, "II. Example heading");
  assert.equal((await openDocx(original)).model.paragraphs[98].font, "Calibri");
});

test("DOCX edits override competing theme, spacing and character indent settings", async () => {
  const xml = '<w:document><w:body><w:p><w:pPr><w:spacing w:afterLines="100" w:afterAutospacing="1"/>' +
    '<w:ind w:firstLineChars="400"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial" w:asciiTheme="minorHAnsi"/>' +
    '<w:color w:val="B34D5C" w:themeColor="accent1" w:themeTint="70"/></w:rPr><w:t>Nội dung.</w:t></w:r></w:p></w:body></w:document>';
  const file = await openDocx(await zip(new Map([["word/document.xml", xml]])));
  await file.apply([
    { type: "updateTextStyle", paragraphIndex: 0, font: "Times New Roman", color: "#000000" },
    { type: "updateParagraphStyle", paragraphIndex: 0, afterPt: 6, firstLineIndentCm: 1 }
  ]);
  const bytes = await file.exportBytes();
  const output = new TextDecoder().decode((await unzip(bytes)).get("word/document.xml"));
  assert.doesNotMatch(output, /asciiTheme|themeColor|themeTint|afterLines|firstLineChars/);
  assert.match(output, /w:afterAutospacing="0"/);
  const [paragraph] = (await openDocx(bytes)).model.paragraphs;
  assert.equal(paragraph.font, "Times New Roman");
  assert.equal(paragraph.color, "#000000");
  assert.equal(paragraph.afterPt, 6);
  assert.equal(paragraph.firstLineIndentCm, 1);
});
