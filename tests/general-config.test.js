import test from "node:test";
import assert from "node:assert/strict";
import { auditDocument } from "../frontend/core/checker.js";
import { RULE_CATEGORIES } from "../frontend/core/rules.js";

test("skipFirstPage ignores cover page errors while still auditing page 2+", async () => {
  const doc = {
    sourceType: "docx",
    title: "Cover Skip Test",
    paragraphs: [
      {
        index: 0,
        pageNumber: 1,
        text: "TRANG BÌA ĐỒ ÁN",
        styleId: "Normal",
        namedStyleType: "NORMAL_TEXT",
        font: "Comic Sans MS",
        sizePt: 28,
        bold: true,
        color: "#FF0000",
        alignment: "Center",
        lineSpacing: 1.0,
        beforePt: 0,
        afterPt: 0,
        runs: [{ text: "TRANG BÌA ĐỒ ÁN", font: "Comic Sans MS", sizePt: 28, bold: true, color: "#FF0000" }]
      },
      {
        index: 1,
        pageNumber: 2,
        text: "1. Introduction",
        styleId: "Heading1",
        namedStyleType: "HEADING_1",
        font: "Arial", // should still be caught on page 2
        sizePt: 16,
        bold: true,
        color: "#000000",
        alignment: "Left",
        lineSpacing: 1.5,
        beforePt: 12,
        afterPt: 6,
        runs: [{ text: "1. Introduction", font: "Arial", sizePt: 16, bold: true, color: "#000000" }]
      }
    ],
    tables: [],
    layout: null,
    settings: {}
  };

  const withFirstPage = await auditDocument(doc, { scope: "full", skipFirstPage: false });
  assert.ok(withFirstPage.issues.some((i) => i.paragraphIndex === 0));

  const withoutFirstPage = await auditDocument(doc, { scope: "full", skipFirstPagesCount: 1 });
  assert.ok(withoutFirstPage.issues.every((i) => i.paragraphIndex !== 0));
  assert.ok(withoutFirstPage.issues.some((i) => i.paragraphIndex === 1 && i.category === RULE_CATEGORIES.FONT_FAMILY));

  // Fallback when cover page has no explicit page break before Chapter 1 (including bold cover lines)
  const noBreakDoc = {
    sourceType: "docx",
    title: "No Break Cover Test",
    paragraphs: [
      { ...doc.paragraphs[0], pageNumber: 1, estimatedPageNumber: 1 },
      {
        index: 1,
        pageNumber: 1,
        estimatedPageNumber: 2,
        text: "CHAPTER 1: INTRODUCTION",
        styleId: "Heading1",
        namedStyleType: "HEADING_1",
        font: "Arial",
        sizePt: 18,
        bold: true,
        uppercase: true,
        color: "#000000",
        alignment: "Center",
        lineSpacing: 1.5,
        beforePt: 18,
        afterPt: 12,
        runs: [{ text: "CHAPTER 1: INTRODUCTION", font: "Arial", sizePt: 18, bold: true, color: "#000000" }]
      }
    ],
    tables: [],
    layout: null,
    settings: {}
  };
  const skippedNoBreak = await auditDocument(noBreakDoc, { scope: "full", skipFirstPagesCount: 1 });
  assert.ok(skippedNoBreak.issues.every((i) => i.paragraphIndex !== 0));
  assert.ok(skippedNoBreak.issues.some((i) => i.paragraphIndex === 1));
});

test("Sequential figureNumberMode enforces strictly increasing figure numbers top-to-bottom & image formatting", async () => {
  const doc = {
    sourceType: "docx",
    title: "Config Test",
    paragraphs: [
      {
        index: 0,
        pageNumber: 2,
        text: "CHAPTER 1: INTRO",
        styleId: "Heading1",
        namedStyleType: "HEADING_1",
        font: "Arial",
        sizePt: 18,
        bold: true,
        uppercase: true,
        color: "#112233",
        alignment: "Center",
        lineSpacing: 1.5,
        beforePt: 18,
        afterPt: 12,
        runs: [{ text: "CHAPTER 1: INTRO", font: "Arial", sizePt: 18, bold: true, color: "#112233" }]
      },
      {
        index: 1,
        pageNumber: 2,
        text: "",
        hasImage: true,
        styleId: "Normal",
        namedStyleType: "NORMAL_TEXT",
        alignment: "Left", // mismatch against imageAlignment: Center
        lineSpacing: 1.0,
        beforePt: 6,
        afterPt: 6,
        runs: []
      },
      {
        index: 2,
        pageNumber: 2,
        text: "Figure 1. First diagram",
        styleId: "Normal",
        namedStyleType: "NORMAL_TEXT",
        font: "Arial",
        sizePt: 12,
        bold: true,
        color: "#112233",
        alignment: "Center",
        lineSpacing: 1.0,
        beforePt: 6,
        afterPt: 6,
        runs: [{ text: "Figure 1.", font: "Arial", sizePt: 12, bold: true, color: "#112233" }]
      },
      {
        index: 3,
        pageNumber: 2,
        text: "CHAPTER 2: DESIGN",
        styleId: "Heading1",
        namedStyleType: "HEADING_1",
        font: "Arial",
        sizePt: 18,
        bold: true,
        uppercase: true,
        color: "#112233",
        alignment: "Center",
        lineSpacing: 1.5,
        beforePt: 18,
        afterPt: 12,
        runs: [{ text: "CHAPTER 2: DESIGN", font: "Arial", sizePt: 18, bold: true, color: "#112233" }]
      },
      {
        index: 4,
        pageNumber: 2, text: "", hasImage: true, styleId: "Normal",
        namedStyleType: "NORMAL_TEXT", alignment: "Center", runs: []
      },
      {
        index: 5,
        pageNumber: 2,
        text: "Figure 1. Reset by mistake instead of 2",
        styleId: "Normal",
        namedStyleType: "NORMAL_TEXT",
        font: "Arial",
        sizePt: 12,
        bold: true,
        color: "#112233",
        alignment: "Center",
        lineSpacing: 1.0,
        beforePt: 6,
        afterPt: 6,
        runs: [{ text: "Figure 1.", font: "Arial", sizePt: 12, bold: true, color: "#112233" }]
      }
    ],
    tables: [],
    layout: null,
    footerInfo: { hasFooter: true, hasPageNumber: false },
    settings: {}
  };

  const customRules = {
    general: {
      defaultFont: "Arial",
      defaultColor: "#112233",
      figureNumberMode: "sequential",
      imageAlignment: "Center",
      checkPageNumber: true
    }
  };

  const report = await auditDocument(doc, { scope: "full", customRules });
  // Should NOT complain about Arial or #112233
  assert.ok(!report.issues.some((i) => i.category === RULE_CATEGORIES.FONT_FAMILY));
  assert.ok(!report.issues.some((i) => i.category === RULE_CATEGORIES.FONT_COLOR));
  // Should catch Left-aligned image, Figure 1 instead of Figure 2., and missing Page Number
  assert.ok(report.issues.some((i) => i.paragraphIndex === 1 && i.category === RULE_CATEGORIES.ALIGNMENT));
  const figErr = report.issues.find((i) => i.paragraphIndex === 5 && i.category === RULE_CATEGORIES.FIGURE_NUMBERING);
  assert.ok(figErr);
  assert.equal(figErr.expectedValue, "Figure 2. Reset by mistake instead of 2");
  assert.ok(report.issues.some((i) => i.componentId === "page_number"));
});

test("The missing caption finding targets the image paragraph", async () => {
  const doc = {
    sourceType: "docx",
    title: "Image Caption Test",
    paragraphs: [
      {
        index: 0,
        text: "Some context before image.",
        styleId: "Normal",
        namedStyleType: "NORMAL_TEXT",
        font: "Times New Roman",
        sizePt: 13,
        color: "#000000",
        alignment: "Justify",
        lineSpacing: 1.5,
        beforePt: 0,
        afterPt: 6,
        runs: [{ text: "Some context before image.", font: "Times New Roman", sizePt: 13, color: "#000000" }]
      },
      {
        index: 1,
        text: "",
        hasImage: true,
        styleId: "Normal",
        namedStyleType: "NORMAL_TEXT",
        alignment: "Center",
        lineSpacing: 1.0,
        beforePt: 6,
        afterPt: 6,
        runs: []
      },
      {
        index: 2,
        text: "Regular body text instead of Figure caption.",
        styleId: "Normal",
        namedStyleType: "NORMAL_TEXT",
        font: "Times New Roman",
        sizePt: 13,
        color: "#000000",
        alignment: "Justify",
        lineSpacing: 1.5,
        beforePt: 0,
        afterPt: 6,
        runs: [{ text: "Regular body text instead of Figure caption.", font: "Times New Roman", sizePt: 13, color: "#000000" }]
      }
    ],
    tables: [],
    layout: null,
    settings: {}
  };

  const report = await auditDocument(doc, { scope: "full" });
  const missingCap = report.issues.find((i) => i.category === RULE_CATEGORIES.IMAGE_MISSING_CAPTION);
  assert.ok(missingCap, "Should detect missing Figure Number & Caption below image");
  assert.equal(missingCap.paragraphIndex, 1);
});
