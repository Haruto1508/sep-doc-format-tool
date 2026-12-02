import test from "node:test";
import assert from "node:assert/strict";
import { auditDocument, auditRawTextSelection } from "../extension/src/shared/checker.js";
import { buildIssueIgnoreKey, computeIssueSummary, groupIssuesByLocation } from "../extension/src/shared/fixer.js";
import { RULE_CATEGORIES } from "../extension/src/shared/rules.js";

test("Selection scope ('quét khối check theo nội dung chỉ định') only audits selected paragraphs while keeping chapter context", () => {
  const docModel = {
    sourceType: "docx",
    title: "Selection Test",
    paragraphs: [
      {
        index: 0,
        text: "CHAPTER 1: INTRO",
        styleId: "Heading1",
        namedStyleType: "HEADING_1",
        font: "Arial", // error outside selection
        sizePt: 18,
        bold: true,
        italic: false,
        uppercase: true,
        color: "#000000",
        alignment: "Center",
        lineSpacing: 1.5,
        beforePt: 18,
        afterPt: 12,
        runs: [{ text: "CHAPTER 1: INTRO", font: "Arial", sizePt: 18, bold: true, italic: false, color: "#000000" }]
      },
      {
        index: 1,
        text: "CHAPTER 2: DESIGN",
        styleId: "Heading1",
        namedStyleType: "HEADING_1",
        font: "Times New Roman",
        sizePt: 18,
        bold: true,
        italic: false,
        uppercase: true,
        color: "#000000",
        alignment: "Center",
        lineSpacing: 1.5,
        beforePt: 18,
        afterPt: 12,
        runs: [{ text: "CHAPTER 2: DESIGN", font: "Times New Roman", sizePt: 18, bold: true, italic: false, color: "#000000" }]
      },
      {
        index: 2,
        text: "This selected block has an AI em-dash—right here.",
        styleId: "Normal",
        namedStyleType: "NORMAL_TEXT",
        font: "Calibri",
        sizePt: 11,
        bold: false,
        italic: false,
        color: "#000000",
        alignment: "Left",
        lineSpacing: 1.5,
        beforePt: 0,
        afterPt: 6,
        runs: [{ text: "This selected block has an AI em-dash—right here.", font: "Calibri", sizePt: 11, bold: false, italic: false, color: "#000000" }]
      },
      {
        index: 3,
        text: "Figure 1.1. Architecture inside Chapter 2",
        styleId: "Normal",
        namedStyleType: "NORMAL_TEXT",
        font: "Times New Roman",
        sizePt: 12,
        bold: true,
        italic: false,
        color: "#000000",
        alignment: "Center",
        lineSpacing: 1.0,
        beforePt: 6,
        afterPt: 6,
        runs: [{ text: "Figure 1.1.", font: "Times New Roman", sizePt: 12, bold: true, italic: false, color: "#000000" }]
      }
    ],
    tables: [],
    layout: null,
    settings: {}
  };

  const result = auditDocument(docModel, {
    scope: "selection",
    selectionText: "This selected block has an AI em-dash—right here.\nFigure 1.1. Architecture inside Chapter 2"
  });

  assert.equal(result.checkedParagraphCount, 2);
  // Paragraph 0 (Chapter 1 Arial) must NOT appear in issues
  assert.ok(result.issues.every((i) => i.paragraphIndex === 2 || i.paragraphIndex === 3));
  // Paragraph 3 inside Chapter 2 must expect Figure 2.1.
  const figErr = result.issues.find((i) => i.category === RULE_CATEGORIES.FIGURE_NUMBERING);
  assert.ok(figErr, "Should detect wrong chapter figure number inside selected block");
  assert.equal(figErr.expectedValue, "Figure 2.1.");
});

test("Raw text selection audit detects em-dash and heading numbering issues without an open doc", () => {
  const raw = "1.1. Missing style heading\nSome AI text—with em dash.";
  const res = auditRawTextSelection(raw);
  const cats = new Set(res.issues.map((i) => i.category));
  assert.ok(cats.has(RULE_CATEGORIES.STYLE_MISSING));
  assert.ok(cats.has(RULE_CATEGORIES.AI_EM_DASH));
});

test("Ignore key stays stable across paragraph index shifts and updates summary score", () => {
  const issueA = {
    category: RULE_CATEGORIES.FONT_FAMILY,
    componentId: "body_text",
    paragraphIndex: 4,
    severity: "error",
    fixable: true,
    locateText: "Special code snippet kept in Consolas"
  };
  const issueB = { ...issueA, paragraphIndex: 9 };
  assert.equal(
    buildIssueIgnoreKey("doc_xyz", issueA),
    buildIssueIgnoreKey("doc_xyz", issueB)
  );

  const fullSummary = computeIssueSummary([issueA], 10);
  const afterIgnore = computeIssueSummary([], 10);
  assert.equal(fullSummary.summary.total, 1);
  assert.equal(afterIgnore.summary.total, 0);
  assert.equal(afterIgnore.score, 100);
});

test("groupIssuesByLocation merges multiple issues on the same paragraph into one card group", () => {
  const issues = [
    { id: "1", paragraphIndex: 3, componentId: "body_text", severity: "warning", fixable: true, snippet: "Hello" },
    { id: "2", paragraphIndex: 3, componentId: "body_text", severity: "error", fixable: true, snippet: "Hello" },
    { id: "3", paragraphIndex: 7, componentId: "heading_1", severity: "info", fixable: false, snippet: "1. Intro" }
  ];
  const groups = groupIssuesByLocation(issues);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].paragraphIndex, 3);
  assert.equal(groups[0].issues.length, 2);
  assert.equal(groups[0].severity, "error");
  assert.equal(groups[0].fixableCount, 2);
  assert.equal(groups[1].paragraphIndex, 7);
  assert.equal(groups[1].issues.length, 1);
});
