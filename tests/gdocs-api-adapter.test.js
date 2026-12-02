import test from "node:test";
import assert from "node:assert/strict";
import { parseGoogleDocJson, compileBatchUpdateRequests } from "../extension/src/shared/gdocs-api-adapter.js";
import { auditDocument } from "../extension/src/shared/checker.js";
import { collectFixActionsForIssues } from "../extension/src/shared/fixer.js";
import { RULE_CATEGORIES } from "../extension/src/shared/rules.js";

test("Google Docs API adapter parses JSON and compiles safe batchUpdate requests", () => {
  const sampleApiDoc = {
    documentId: "doc_123",
    title: "Thesis Report",
    namedStyles: {
      styles: [
        {
          namedStyleType: "NORMAL_TEXT",
          paragraphStyle: { alignment: "START", lineSpacing: 115 },
          textStyle: { weightedFontFamily: { fontFamily: "Arial" }, fontSize: { magnitude: 11, unit: "PT" } }
        },
        {
          namedStyleType: "HEADING_1",
          paragraphStyle: { alignment: "START", lineSpacing: 150 },
          textStyle: { bold: true, weightedFontFamily: { fontFamily: "Times New Roman" }, fontSize: { magnitude: 16, unit: "PT" } }
        }
      ]
    },
    documentStyle: {
      pageSize: {
        width: { magnitude: 612, unit: "PT" },
        height: { magnitude: 792, unit: "PT" }
      },
      marginLeft: { magnitude: 72, unit: "PT" },
      marginRight: { magnitude: 72, unit: "PT" },
      marginTop: { magnitude: 72, unit: "PT" },
      marginBottom: { magnitude: 72, unit: "PT" }
    },
    body: {
      content: [
        {
          startIndex: 1,
          endIndex: 25,
          paragraph: {
            paragraphStyle: { namedStyleType: "HEADING_1", alignment: "START", lineSpacing: 150 },
            elements: [
              {
                startIndex: 1,
                endIndex: 25,
                textRun: {
                  content: "1.1. Wrong Level Heading\n",
                  textStyle: { bold: true, weightedFontFamily: { fontFamily: "Times New Roman" }, fontSize: { magnitude: 16, unit: "PT" } }
                }
              }
            ]
          }
        },
        {
          startIndex: 25,
          endIndex: 55,
          paragraph: {
            paragraphStyle: { namedStyleType: "NORMAL_TEXT", alignment: "START", lineSpacing: 115 },
            elements: [
              {
                startIndex: 25,
                endIndex: 55,
                textRun: {
                  content: "Text with AI em-dash—included.\n",
                  textStyle: { weightedFontFamily: { fontFamily: "Arial" }, fontSize: { magnitude: 11, unit: "PT" } }
                }
              }
            ]
          }
        },
        {
          startIndex: 55,
          endIndex: 57,
          paragraph: {
            paragraphStyle: { namedStyleType: "HEADING_2" },
            elements: [
              {
                startIndex: 55,
                endIndex: 56,
                inlineObjectElement: { inlineObjectId: "img1" }
              },
              {
                startIndex: 56,
                endIndex: 57,
                textRun: { content: "\n" }
              }
            ]
          }
        }
      ]
    }
  };

  const docModel = parseGoogleDocJson(sampleApiDoc);
  assert.equal(docModel.paragraphs.length, 3);
  assert.equal(docModel.paragraphs[2].hasImage, true);

  const report = auditDocument(docModel, { scope: "full" });
  const cats = new Set(report.issues.map((i) => i.category));
  assert.ok(cats.has(RULE_CATEGORIES.HEADING_HIERARCHY));
  assert.ok(cats.has(RULE_CATEGORIES.AI_EM_DASH));
  assert.ok(cats.has(RULE_CATEGORIES.IMAGE_IN_HEADING));
  assert.ok(cats.has(RULE_CATEGORIES.FONT_FAMILY));
  assert.ok(cats.has(RULE_CATEGORIES.FONT_SIZE));

  const actions = collectFixActionsForIssues(report.issues);
  const requests = compileBatchUpdateRequests(docModel, actions);

  assert.ok(requests.some((r) => r.updateParagraphStyle?.paragraphStyle?.namedStyleType === "HEADING_2"));
  assert.ok(requests.some((r) => r.updateTextStyle?.textStyle?.weightedFontFamily?.fontFamily === "Times New Roman"));
  assert.ok(requests.some((r) => r.insertText?.text?.includes(" - ")));
  assert.ok(requests.some((r) => r.updateDocumentStyle?.documentStyle?.pageSize));
});
