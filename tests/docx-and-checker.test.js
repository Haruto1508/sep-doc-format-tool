import test from "node:test";
import assert from "node:assert/strict";
import { zip } from "../extension/src/shared/zip.js";
import { parseDocx, applyFixesToDocx } from "../extension/src/shared/docx-adapter.js";
import { auditDocument } from "../extension/src/shared/checker.js";
import { collectFixActionsForIssues } from "../extension/src/shared/fixer.js";
import { RULE_CATEGORIES } from "../extension/src/shared/rules.js";

async function buildBrokenReportDocx() {
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/></w:style>
</w:styles>`;

  // Contains all 7 bugs from checkdocreport.md + wrong page margins
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <!-- Bug 1 + 6 + 7: Chapter title styled as Normal, Arial, 14pt, lowercase -->
    <w:p>
      <w:pPr><w:pStyle w:val="Normal"/><w:jc w:val="left"/></w:pPr>
      <w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:b/><w:sz w:val="28"/></w:rPr><w:t>Chapter 1: Introduction</w:t></w:r>
    </w:p>
    <!-- Valid Heading 1 -->
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="left"/><w:spacing w:before="240" w:after="120" w:line="360" w:lineRule="auto"/></w:pPr>
      <w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:b/><w:sz w:val="32"/></w:rPr><w:t>1. System Overview</w:t></w:r>
    </w:p>
    <!-- Bug 5 + 7: 1.1 formatted as Heading1 (wrong heading level) with size 16pt instead of 14pt -->
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/><w:jc w:val="left"/><w:spacing w:before="240" w:after="120" w:line="360" w:lineRule="auto"/></w:pPr>
      <w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:b/><w:sz w:val="32"/></w:rPr><w:t>1.1. System Architecture</w:t></w:r>
    </w:p>
    <!-- Bug 1: 1.1.1 left as Normal style -->
    <w:p>
      <w:pPr><w:pStyle w:val="Normal"/><w:jc w:val="left"/></w:pPr>
      <w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:b/><w:sz w:val="26"/></w:rPr><w:t>1.1.1. Backend Architecture</w:t></w:r>
    </w:p>
    <!-- Bug 2 + 6 + 7: Body text with AI em-dash "—", wrong font Calibri, wrong size 11pt -->
    <w:p>
      <w:pPr><w:pStyle w:val="Normal"/><w:jc w:val="left"/></w:pPr>
      <w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr><w:t>Our system uses microservices—designed for scale—to serve users.</w:t></w:r>
    </w:p>
    <!-- Bug 3: Image accidentally formatted as Heading2 -->
    <w:p>
      <w:pPr><w:pStyle w:val="Heading2"/></w:pPr>
      <w:r><w:drawing/></w:r>
    </w:p>
    <!-- Bug 4: Figure numbering jumps straight to Figure 1.3 instead of Figure 1.1. -->
    <w:p>
      <w:pPr><w:pStyle w:val="Normal"/><w:jc w:val="center"/><w:spacing w:before="120" w:after="120" w:line="240" w:lineRule="auto"/></w:pPr>
      <w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:b/><w:sz w:val="24"/></w:rPr><w:t>Figure 1.3</w:t></w:r>
      <w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="24"/></w:rPr><w:t> High-level Architecture</w:t></w:r>
    </w:p>
    <!-- Wrong Letter paper size & margins -->
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  return zip(
    new Map([
      ["word/styles.xml", stylesXml],
      ["word/document.xml", docXml]
    ])
  );
}

test("Detects all 7 priority bugs & page layout issues in DOCX and auto-fixes them", async () => {
  const docxBytes = await buildBrokenReportDocx();
  const docModel = await parseDocx(docxBytes, { title: "BrokenReport.docx" });
  const report = auditDocument(docModel, { scope: "full" });

  const categories = new Set(report.issues.map((i) => i.category));
  assert.ok(categories.has(RULE_CATEGORIES.STYLE_MISSING), "Should detect missing style");
  assert.ok(categories.has(RULE_CATEGORIES.AI_EM_DASH), "Should detect AI em-dash —");
  assert.ok(categories.has(RULE_CATEGORIES.IMAGE_IN_HEADING), "Should detect image in heading");
  assert.ok(categories.has(RULE_CATEGORIES.FIGURE_NUMBERING), "Should detect wrong Figure numbering");
  assert.ok(categories.has(RULE_CATEGORIES.HEADING_HIERARCHY), "Should detect 1.1 assigned Heading1 instead of Heading2");
  assert.ok(categories.has(RULE_CATEGORIES.FONT_FAMILY), "Should detect wrong font Calibri/Arial");
  assert.ok(categories.has(RULE_CATEGORIES.FONT_SIZE), "Should detect wrong font size");
  assert.ok(categories.has(RULE_CATEGORIES.PAGE_LAYOUT), "Should detect Letter paper & margins");

  // Apply Fix All to DOCX
  const actions = collectFixActionsForIssues(report.issues);
  assert.ok(actions.length >= 8);
  const fixedBytes = await applyFixesToDocx(docModel, actions);

  const reParsed = await parseDocx(fixedBytes, { title: "FixedReport.docx" });
  const postReport = auditDocument(reParsed, { scope: "full" });

  assert.equal(postReport.summary.error, 0, `Expected 0 errors after fix, got: ${JSON.stringify(postReport.issues)}`);
  assert.ok(postReport.score > report.score, "Compliance score should improve significantly");
  assert.ok(
    !postReport.issues.some((i) => i.category === RULE_CATEGORIES.AI_EM_DASH),
    "Em-dash should be gone after fix"
  );
  assert.ok(
    !postReport.issues.some((i) => i.category === RULE_CATEGORIES.IMAGE_IN_HEADING),
    "Image in heading should be resolved"
  );
  assert.ok(
    !postReport.issues.some((i) => i.category === RULE_CATEGORIES.FIGURE_NUMBERING),
    "Figure 1.3 should be renumbered to Figure 1.1."
  );
});
