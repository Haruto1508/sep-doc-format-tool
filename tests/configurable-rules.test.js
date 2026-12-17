import test from "node:test";
import assert from "node:assert/strict";
import { auditDocument, sectionRange } from "../frontend/core/checker.js";
import { getComponentRule, getSpacingRule, checkEnabled, RULE_CATEGORY_LABELS } from "../frontend/core/rules.js";
import { collectFixActionsForIssues } from "../frontend/core/fixer.js";
import { openDocx } from "../frontend/core/docx-adapter.js";
import { zip } from "../frontend/core/zip.js";

const paragraph = (index, text, style = {}) => ({
  index, text, namedStyleType: "NORMAL_TEXT", styleId: "Normal", font: "Times New Roman",
  sizePt: 13, alignment: "Justify", beforePt: 0, afterPt: 6, lineSpacing: 1.5,
  firstLineIndentCm: 1.27, ...style
});

async function makeDocx(body) {
  const bytes = await zip(new Map([["word/document.xml", "<w:document><w:body>" + body + "</w:body></w:document>"]]));
  return openDocx(bytes);
}

test("Stored general settings, specific overrides and shared spacing groups work together", async () => {
  const custom = {
    general: { defaultFont: "Arial", headingSizes: { heading_2: 15 }, defaultBodySizePt: 12 },
    components: { heading_2: { italic: true, underline: true }, body_text: { sizePt: 11 } },
    spacing: { note: { lineSpacing: 1.25 }, body_text: { afterPt: 0 } }
  };
  const heading = getComponentRule("heading_2", custom);
  assert.equal(heading.font, "Arial");
  assert.equal(heading.sizePt, 15);
  assert.equal(heading.styleLabel, "Đậm, Nghiêng, Gạch chân");
  assert.equal(getComponentRule("body_text", custom).sizePt, 11);
  assert.equal(getComponentRule("bullet_list", custom).sizePt, 12);
  assert.equal(getComponentRule("equation", custom).font, "Cambria Math");
  assert.equal(getSpacingRule("figure_note", custom).lineSpacing, 1.25);
  assert.equal(getSpacingRule("table_note", custom).lineSpacing, 1.25);
  assert.equal(getSpacingRule("body_text", custom).afterPt, 0);
  assert.equal(getComponentRule("heading_2").sizePt, 14);
});

test("Disabled checks are absent from scoring, outline and fix actions, even when assigning a heading", async () => {
  const doc = { paragraphs: [paragraph(0, "1. overview—demo", { font: "Arial", sizePt: 22 })] };
  const checks = Object.fromEntries(Object.keys(RULE_CATEGORY_LABELS).map(k => [k, false]));
  const off = await auditDocument(doc, { customRules: { checks } });
  assert.equal(off.summary.total, 0);
  assert.equal(off.score, 100);
  assert.equal(off.outline[0].hasHeadingMismatch, false);
  checks.missing_style = true;
  const selective = await auditDocument(doc, { customRules: { checks } });
  assert.equal(selective.summary.total, 1);
  assert.deepEqual(await collectFixActionsForIssues(selective.issues), [
    { type: "updateParagraphStyle", paragraphIndex: 0, namedStyleType: "HEADING_1" }
  ]);
  assert.equal(checkEnabled("image_in_heading", { general: { disallowImageInHeading: false } }), false);
});

test("Custom fonts, sizes, styles, spacing, color, indent and alignment survive a DOCX round trip", async () => {
  const file = await makeDocx('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>1.1. Kiến trúc</w:t></w:r></w:p>');
  const customRules = {
    general: { defaultFont: "Arial", defaultColor: "#123456" },
    components: { heading_2: { sizePt: 15.5, italic: true, underline: true, alignment: "Center" } },
    spacing: { heading_2: { beforePt: 8, afterPt: 3.5, lineSpacing: 1.25 } },
    layout: { headingIndentCm: 0.75 }
  };
  const audit = await auditDocument(file.model, { customRules });
  await file.apply(await collectFixActionsForIssues(audit.issues));
  const { model: updated } = await openDocx(await file.exportBytes());
  const p = updated.paragraphs[0];
  assert.equal(p.namedStyleType, "HEADING_2");
  assert.equal(p.font, "Arial");
  assert.equal(p.sizePt, 15.5);
  assert.equal(p.color, "#123456");
  assert.ok(p.bold && p.italic && p.underline && p.keepNext && p.keepLines);
  assert.equal(p.alignment, "Center");
  assert.equal(p.lineSpacing, 1.25);
  assert.equal(p.afterPt, 3.5);
  assert.equal(p.indentLeftCm, 0.75);
  assert.deepEqual((await auditDocument(updated, { customRules })).issues.filter(i => i.paragraphIndex === 0), []);
});

test("Chapter context survives numbered subsections, figure corrections preserve Vietnamese and mixed formatting", async () => {
  const file = await makeDocx(
    '<w:p><w:r><w:t>CHƯƠNG 3: THIẾT KẾ</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>1. Tổng quan</w:t></w:r></w:p>' +
    '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Hình 3.8</w:t></w:r><w:r><w:t> Mô hình—dữ liệu    mẫu</w:t></w:r></w:p>'
  );
  const audit = await auditDocument(file.model, {
    scope: "section", sectionStartIndex: 2, sectionEndIndex: 2,
    customRules: { general: { figureNumberMode: "by_chapter" } }
  });
  const actions = await collectFixActionsForIssues(audit.issues.filter(i => i.fixActions[0]?.type === "replaceText"));
  assert.equal(actions.length, 1);
  await file.apply(actions);
  const { model: fixed } = await openDocx(await file.exportBytes());
  const caption = fixed.paragraphs[2];
  assert.equal(caption.text, "Figure 3.1. Mô hình - dữ liệu mẫu");
  assert.equal(caption.runs[0].bold, true);
  assert.equal(caption.runs[1].bold, false);
  assert.equal(caption.runs[1].text, " Mô hình - dữ liệu mẫu");
});

test("Mixed number and caption styles are checked independently without replacing the entire caption", async () => {
  const p = paragraph(0, "Figure 1.1. Example", { runs: [
    { text: "Figure 1.1.", bold: true, font: "Arial", sizePt: 12, color: "#000000" },
    { text: " Example", bold: false, font: "Times New Roman", sizePt: 12, color: "#000000" }
  ] });
  const customRules = { components: { figure_number: { font: "Arial", sizePt: 14, color: "#005599" } } };
  const issues = (await auditDocument({ paragraphs: [p] }, { customRules })).issues;
  assert.ok(!issues.some(i => i.category === "wrong_font_family"));
  const size = issues.find(i => i.category === "wrong_font_size");
  assert.equal(size.componentId, "figure_number");
  assert.equal(size.fixable, false);
  const color = issues.find(i => i.category === "wrong_font_color");
  assert.equal(color.componentId, "figure_number");
  assert.equal(color.fixable, false);
  assert.deepEqual(color.fixActions, []);
});

test("Section includes nested headings and captions but excludes sibling sections and skipped pages", async () => {
  const doc = { paragraphs: [
    paragraph(0, "1. First", { pageNumber: 1 }), paragraph(1, "1.1. Child", { pageNumber: 2 }),
    paragraph(2, "Table 1.7. Sample", { pageNumber: 2 }), paragraph(3, "Body—text", { pageNumber: 2 }),
    paragraph(4, "2. Next", { pageNumber: 3 })
  ] };
  const all = await auditDocument(doc, { skipFirstPagesCount: 1 });
  assert.ok(all.issues.every(i => i.paragraphIndex !== 0));
  const range = sectionRange(all.outline, 0, doc.paragraphs.length);
  const result = await auditDocument(doc, range);
  assert.equal(result.checkedParagraphCount, 4);
  assert.ok(result.issues.some(i => i.paragraphIndex === 3));
  assert.ok(result.issues.every(i => i.paragraphIndex !== 4));
});

test("Custom body typography does not cause a body paragraph to be reclassified as code or a heading", async () => {
  const customRules = { components: { body_text: { font: "Consolas", sizePt: 15, bold: true } } };
  const p = paragraph(0, "Example paragraph", { font: "Consolas", sizePt: 15, bold: true });
  const report = await auditDocument({ paragraphs: [p] }, { customRules });
  assert.equal(report.classifiedParagraphs[0].componentId, "body_text");
  assert.deepEqual(report.issues, []);
});

test("Text and heading colors can be configured globally and per component", async () => {
  const customRules = {
    general: { defaultColor: "#111111", defaultHeadingColor: "#0B5394" },
    components: { heading_2: { color: "#990000" } }
  };
  assert.equal(getComponentRule("body_text", customRules).color, "#111111");
  assert.equal(getComponentRule("heading_1", customRules).color, "#0B5394");
  assert.equal(getComponentRule("heading_2", customRules).color, "#990000");

  const doc = {
    paragraphs: [
      paragraph(0, "1. Overview", { namedStyleType: "HEADING_1", sizePt: 16, bold: true, alignment: "Left", beforePt: 12, afterPt: 6, firstLineIndentCm: 0, color: "#000000" }),
      paragraph(1, "1.1. Scope", { namedStyleType: "HEADING_2", sizePt: 14, bold: true, alignment: "Left", beforePt: 10, afterPt: 4, firstLineIndentCm: 0, color: "#000000" }),
      paragraph(2, "Body text here.", { color: "#000000" })
    ]
  };
  const report = await auditDocument(doc, { customRules });
  const colorIssues = report.issues.filter(i => i.category === "wrong_font_color");
  assert.equal(colorIssues.length, 3);
  assert.deepEqual(colorIssues.map(i => i.expectedValue), ["#0B5394", "#990000", "#111111"]);
  assert.deepEqual(await collectFixActionsForIssues(colorIssues), [
    { type: "updateTextStyle", paragraphIndex: 0, color: "#0B5394" },
    { type: "updateTextStyle", paragraphIndex: 1, color: "#990000" },
    { type: "updateTextStyle", paragraphIndex: 2, color: "#111111" }
  ]);
});
