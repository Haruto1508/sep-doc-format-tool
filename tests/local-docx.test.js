import test from "node:test";
import assert from "node:assert/strict";
import { openDocx } from "../frontend/core/docx-adapter.js";
import { auditDocument } from "../frontend/core/checker.js";
import { getComponentRule } from "../frontend/core/rules.js";
import { formatTemplate, loadFormatTemplate } from "../frontend/ui/format-templates.js";
import { collectFixActionsForIssues, fixAndCheck, groupIssuesByLocation, issueKey } from "../frontend/core/fixer.js";
import { serializeXml } from "../frontend/core/xml.js";
import { zip, unzip } from "../frontend/core/zip.js";

const text = "Báo cáo tiến độ dự án.";
const paragraph = '<w:p><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>' +
  '<w:color w:val="C00000"/></w:rPr><w:t>' + text + '</w:t></w:r></w:p>';
const media = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const sample = () => zip(new Map([
  ["word/document.xml", "<w:document><w:body>" + paragraph.repeat(2) + "</w:body></w:document>"],
  ["word/media/image.png", media],
  ["word/_rels/document.xml.rels", "<Relationships/>"]
]));
const change = font => ({ type: "updateTextStyle", font, paragraphIndex: 0 });

test("Saved templates preserve separate fonts and colors through DOCX export", async () => {
  const legacy = { general: { defaultColor: "#1144aa" } };
  assert.equal(getComponentRule("heading_2", legacy).color, "#1144AA");
  const template = formatTemplate({
    general: { defaultFont: "Roboto", defaultColor: "#111111", defaultHeadingColor: "#005577" },
    components: {
      heading_1: { font: "Georgia", color: "#205bae" },
      heading_2: { color: "#BA0010" },
      body_text: { color: "#112233" }
    }
  });
  const customRules = loadFormatTemplate(template, legacy);
  const rows = [
    ["Heading1", "1. Tổng quan"], ["Heading2", "1.1. Mục tiêu"],
    ["Heading3", "1.1.1. Phạm vi"], ["Normal", text]
  ];
  const body = rows.map(([style, value]) =>
    '<w:p><w:pPr><w:pStyle w:val="' + style + '"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Arial"/>' +
    '<w:color w:val="000000" w:themeColor="text1"/></w:rPr><w:t>' + value + '</w:t></w:r></w:p>').join("");
  const doc = await openDocx(await zip(new Map([["word/document.xml",
    "<w:document><w:body>" + body + "</w:body></w:document>"]])), "Colors.docx");
  const typography = async model => (await auditDocument(model, { customRules })).issues.filter(issue =>
    ["wrong_font_family", "wrong_font_color"].includes(issue.category));
  const issues = await typography(doc.model);
  assert.equal(issues.length, 8);
  await doc.apply(await collectFixActionsForIssues(issues));
  const { model: reopened } = await openDocx(await doc.exportBytes());
  assert.deepEqual(reopened.paragraphs.map(p => [p.font, p.color]), [
    ["Georgia", "#205BAE"], ["Roboto", "#BA0010"], ["Roboto", "#005577"], ["Roboto", "#112233"]
  ]);
  assert.deepEqual(await typography(reopened), []);
});

test("Local corrections survive a DOCX export and preserve ignored duplicates and other parts", async () => {
  const input = await sample();
  const doc = await openDocx(input, "Báo cáo.docx");
  assert.equal(doc.model.title, "Báo cáo.docx");
  assert.equal(doc.dirty, false);
  assert.equal(doc.canUndo, false);
  const fontErrors = async () => (await auditDocument(doc.model)).issues.filter(i => i.category === "wrong_font_family");
  const errors = await fontErrors();
  assert.equal(errors.length, 2);
  const ignored = issueKey(errors[1]);
  const image = doc.model._docxContext.files.get("word/media/image.png");
  await doc.apply(await collectFixActionsForIssues(errors.filter(i => issueKey(i) !== ignored)));
  assert.deepEqual((await fontErrors()).map(issueKey), [ignored]);
  assert.equal(doc.dirty, true);
  assert.equal(doc.canUndo, true);
  assert.equal(doc.model._docxContext.files.get("word/media/image.png"), image);
  const bytes = await doc.exportBytes();
  const files = await unzip(bytes);
  assert.deepEqual(files.get("word/media/image.png"), media);
  assert.deepEqual(files.get("word/_rels/document.xml.rels"), (await unzip(input)).get("word/_rels/document.xml.rels"));
  const { model: result } = await openDocx(bytes);
  assert.deepEqual(result.paragraphs.map(p => p.font), ["Times New Roman", "Calibri"]);
  assert.deepEqual(result.paragraphs.map(p => p.text), [text, text]);
  assert.equal(result.paragraphs[0].color, "#C00000");
  assert.equal((await openDocx(input)).model.paragraphs[0].font, "Calibri");
  doc.markDownloaded();
  assert.equal(doc.dirty, false);
  await doc.apply(await collectFixActionsForIssues(await fontErrors()));
  assert.equal((await fontErrors()).length, 0);
  await doc.undo();
  assert.equal(doc.dirty, false);
  assert.equal((await fontErrors()).length, 1);
  await doc.undo();
  assert.equal(doc.dirty, true);
  assert.equal(doc.canUndo, false);
  assert.deepEqual(await unzip(await doc.exportBytes()), await unzip(input));
});

test("Reload captures pending input without committing it, even if the navigation is canceled", async () => {
  const source = await sample();
  const doc = await openDocx(source, "Văn bản.docx");
  const input = { paragraphIndex: 0, start: 0, end: 0, lines: ["Mới & "] };
  doc.type(input);
  const checkpoint = structuredClone(doc.snapshot());
  assert.equal(doc.pending, true);
  doc.type({ ...input, lines: ["Tiếp "] });
  const restored = await openDocx(source, doc.model.title, checkpoint);
  assert.equal(restored.model.paragraphs[0].text, "Mới & " + text);
  assert.equal(restored.dirty, true);
  assert.equal(restored.pending, false);
  assert.equal(restored.canUndo, true);
  assert.deepEqual((await restored.undo()).before, { index: 0, offset: 0 });
  assert.equal(restored.dirty, false);
  assert.deepEqual(await unzip(await restored.exportBytes()), await unzip(source));
  await doc.undo();
  assert.equal(doc.canUndo, false);
  assert.equal(doc.model.paragraphs[0].text, text);
});

test("Repeated reloads retain formatting, redo order, download state, embedded media and the undo limit", async () => {
  const source = await sample();
  let doc = await openDocx(source, "Tệp.docx");
  const reload = () => openDocx(source, doc.model.title, structuredClone(doc.snapshot()));
  doc = await reload();
  assert.equal(doc.dirty, false);
  assert.equal(doc.canUndo, false);
  for (let n = 1; n <= 12; n++) await doc.apply([change("Font" + n)]);
  doc.markDownloaded();
  await doc.undo();
  await doc.undo();
  doc = await reload();
  assert.equal(doc.dirty, true);
  assert.equal(doc.model.paragraphs[0].font, "Font10");
  await doc.redo();
  assert.equal(doc.model.paragraphs[0].font, "Font11");
  doc = await reload();
  await doc.redo();
  assert.equal(doc.dirty, false);
  assert.equal(doc.canRedo, false);
  const exported = await doc.exportBytes();
  assert.equal((await openDocx(exported)).model.paragraphs[0].font, "Font12");
  assert.deepEqual((await unzip(exported)).get("word/media/image.png"), media);
  doc.type({ paragraphIndex: 0, start: 0, end: 0, lines: ["Sửa "] });
  doc = await reload();
  assert.equal(doc.model.paragraphs[0].text, "Sửa " + text);
  for (let n = 0; n < 10; n++) await doc.undo();
  assert.equal(doc.canUndo, false);
  assert.equal(doc.model.paragraphs[0].font, "Font3");
  doc.type({ paragraphIndex: 0, start: 0, end: 0, lines: ["Thay "] });
  doc = await reload();
  assert.equal(doc.canRedo, false);
  assert.equal(doc.dirty, true);
  await assert.rejects(openDocx(source, "Tệp.docx", { frames: [], index: 0 }), /Lịch sử/);
});

test("Undo rolls back a whole group and tracks only the ten most recent edits", async () => {
  const doc = await openDocx(await sample());
  await doc.apply([change("Arial"), { ...change("Arial"), paragraphIndex: 1 }]);
  assert.deepEqual(doc.model.paragraphs.map(p => p.font), ["Arial", "Arial"]);
  await doc.undo();
  assert.deepEqual(doc.model.paragraphs.map(p => p.font), ["Calibri", "Calibri"]);
  assert.equal(doc.dirty, false);
  await doc.apply([]);
  assert.equal(doc.canUndo, false);
  for (let i = 0; i < 12; i++) await doc.apply([change("Test " + i)]);
  for (let i = 0; i < 11; i++) await doc.undo();
  assert.equal(doc.model.paragraphs[0].font, "Test 1");
  assert.equal(doc.canUndo, false);
  assert.equal(doc.dirty, true);
});

test("An invalid upload or interrupted group cannot damage the last successful edit", async () => {
  const doc = await openDocx(await sample());
  await doc.apply([change("Arial")]);
  await assert.rejects(openDocx(new Uint8Array(1)));
  await assert.rejects(openDocx(await zip(new Map([["other.xml", "x"]]))), /word\/document.xml/);
  await assert.rejects(() => doc.apply([change("Verdana"), null]));
  assert.equal(doc.model.paragraphs[0].font, "Arial");
  await doc.apply([{ type: "updateTextStyle", paragraphIndex: 0, color: "#000000" }]);
  const { model: result } = await openDocx(await doc.exportBytes());
  assert.equal(result.paragraphs[0].font, "Arial");
  assert.equal(result.paragraphs[0].color, "#000000");
});

test("Three skipped pages follow the preview even if the only DOCX breaks are on the cover pages", async () => {
  const cover = paragraph.replace("</w:r>", '<w:br w:type="page"/></w:r>');
  const body = cover.repeat(2) + paragraph.repeat(5);
  const bytes = await zip(new Map([["word/document.xml", "<w:document><w:body>" + body + "</w:body></w:document>"]]));
  const file = await openDocx(bytes, "partial.docx");
  assert.deepEqual(file.model.paragraphs.map(p => p.pageNumber), [1, 2, 3, 3, 3, 3, 3]);

  const previewLayout = {
    paragraphPages: new Map([1, 2, 3, 3, 4, 4, 5].map((page, index) => [index, page])),
    pageCount: 5
  };
  const options = { skipFirstPagesCount: 3, previewLayout, checkPageNumber: false };
  const scan = await auditDocument(file.model, options);
  assert.equal(scan.pageMethod, "preview");
  assert.equal(scan.skippedParagraphCount, 4);
  assert.equal(scan.firstCheckedIndex, 4);
  assert.equal(scan.firstCheckedPage, 4);
  assert.equal(scan.checkedParagraphCount, 3);
  const fonts = scan.issues.filter(i => i.category === "wrong_font_family");
  assert.deepEqual(fonts.map(i => [i.paragraphIndex, i.pageHint]), [[4, 4], [5, 4], [6, 5]]);
  assert.equal((await auditDocument(file.model, { ...options, checkPageNumber: true })).firstCheckedIndex, 4);
  await file.apply(await collectFixActionsForIssues(fonts));
  assert.deepEqual(file.model.paragraphs.map(p => p.font),
    [...Array(4).fill("Calibri"), ...Array(3).fill("Times New Roman")]);
  await file.undo();
  const excluded = await auditDocument(file.model, { ...options, skipFirstPagesCount: 5 });
  assert.equal(excluded.pageCount, 5);
  assert.equal(excluded.checkedParagraphCount, 0);
  assert.equal(excluded.firstCheckedPage, null);
  assert.equal(excluded.issues.length, 0);
});

test("Missing page-break paragraphs and reflow do not shift the original paragraph indices", async () => {
  const body = paragraph + '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' + paragraph.repeat(3);
  const bytes = await zip(new Map([["word/document.xml", "<w:document><w:body>" + body + "</w:body></w:document>"]]));
  const { model: doc } = await openDocx(bytes);
  const scan = pages => auditDocument(doc, {
    skipFirstPagesCount: 2,
    previewLayout: { paragraphPages: new Map(pages), pageCount: 3 }
  });
  assert.equal((await scan([[0, 1], [2, 2], [3, 2], [4, 3]])).firstCheckedIndex, 4);
  assert.equal((await scan([[0, 1], [2, 2], [3, 3], [4, 3]])).firstCheckedIndex, 3);
});

test("A partial set of manual breaks cannot hide all 786 paragraphs without a preview", async () => {
  const cover = paragraph.replace("</w:r>", '<w:br w:type="page"/></w:r>');
  const body = cover.repeat(2) + paragraph.repeat(784);
  const { model: doc } = await openDocx(await zip(new Map([
    ["word/document.xml", "<w:document><w:body>" + body + "</w:body></w:document>"]
  ])));
  assert.equal(doc.paragraphs.at(-1).pageNumber, 3);
  const scan = await auditDocument(doc, { skipFirstPagesCount: 3, checkPageNumber: false });
  assert.equal(scan.pageMethod, "estimate");
  assert.equal(scan.firstCheckedPage, 4);
  assert.ok(scan.checkedParagraphCount > 0);
  assert.equal(scan.firstCheckedIndex, doc.paragraphs.findIndex(p => p.estimatedPageNumber > 3));
});

test("An incomplete preview that collapses the body onto the cover falls back to DOCX pagination", async () => {
  const { model: doc } = await openDocx(await sample());
  const options = { skipFirstPagesCount: 1, previewLayout: { paragraphPages: new Map([[0, 1], [1, 1]]), pageCount: 1 } };
  const short = await auditDocument(doc, options);
  assert.equal(short.checkedParagraphCount, 0);
  assert.equal(short.issues.length, 0);
  doc.paragraphs[1].estimatedPageNumber = 2;
  // A valid single page still takes precedence over a rough height estimate.
  assert.equal((await auditDocument(doc, options)).checkedParagraphCount, 0);
  options.previewLayout.overflow = true;
  const overflow = await auditDocument(doc, options);
  assert.equal(overflow.pageMethod, "estimate");
  assert.equal(overflow.firstCheckedIndex, 1);
  assert.ok(overflow.issues.some(i => i.paragraphIndex === 1));
  options.previewLayout.overflow = false;
  options.previewLayout.paragraphPages.delete(1);
  assert.equal((await auditDocument(doc, options)).firstCheckedIndex, 1);
  doc.paragraphs[1].pageNumber = 2;
  assert.equal((await auditDocument(doc, options)).pageMethod, "break");
});

test("A chosen starting paragraph overrides the saved cover count only for this scan", async () => {
  const doc = await openDocx(await sample());
  const options = { skipFirstPagesCount: 3, previewLayout: { paragraphPages: new Map([[0, 1], [1, 1]]), pageCount: 1 } };
  const manual = await auditDocument(doc.model, { ...options, startParagraphIndex: 1 });
  assert.equal(manual.pageMethod, "manual");
  assert.equal(manual.checkedParagraphCount, 1);
  assert.equal(manual.firstCheckedIndex, 1);
  assert.equal(manual.skippedParagraphCount, 1);
  assert.ok(manual.issues.every(i => i.paragraphIndex == null || i.paragraphIndex === 1));
  await doc.apply(await collectFixActionsForIssues(manual.issues.filter(i => i.category === "wrong_font_family")));
  assert.deepEqual(doc.model.paragraphs.map(p => p.font), ["Calibri", "Times New Roman"]);
  assert.equal((await auditDocument(doc.model, options)).checkedParagraphCount, 0);
});

test("When two table columns span pages, every cell starting on the cover is protected", async () => {
  const body = "<w:tbl><w:tr><w:tc>" + paragraph.repeat(2) + "</w:tc><w:tc>" + paragraph.repeat(2) + "</w:tc></w:tr></w:tbl>";
  const doc = await openDocx(await zip(new Map([["word/document.xml", "<w:document><w:body>" + body + "</w:body></w:document>"]])));
  const result = await auditDocument(doc.model, {
    skipFirstPagesCount: 1,
    previewLayout: { paragraphPages: new Map([[0, 1], [1, 2], [2, 1], [3, 2]]), pageCount: 2 }
  });
  assert.deepEqual(result.classifiedParagraphs.map(p => p.index), [1, 3]);
  assert.equal(result.skippedParagraphCount, 2);
  const actions = await collectFixActionsForIssues(result.issues.filter(i => i.category === "wrong_font_family"));
  await doc.apply(actions);
  assert.deepEqual(doc.model.paragraphs.map(p => p.font), ["Calibri", "Times New Roman", "Calibri", "Times New Roman"]);
});

async function headingWithInheritedFormatting() {
  const heading = '<w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>1. Introduction</w:t></w:r></w:p>';
  const styles = '<w:styles><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/>' +
    '<w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial"/><w:color w:val="FF0000"/></w:rPr></w:style></w:styles>';
  return openDocx(await zip(new Map([
    ["word/document.xml", "<w:document><w:body>" + heading + paragraph + "</w:body></w:document>"],
    ["word/styles.xml", styles], ["word/_rels/document.xml.rels", "<Relationships/>"]
  ])), "heading.docx");
}

test("Bulk corrections recheck inherited style changes and keep manual issues and one undo step", async () => {
  const file = await headingWithInheritedFormatting();
  const original = await auditDocument(file.model);
  const scans = [];
  const result = await fixAndCheck(file, original.issues, async model => {
    const scan = await auditDocument(model);
    scans.push(scan);
    return scan;
  }, { bulk: true });
  assert.equal(scans.length, 2);
  assert.equal(scans[0].summary.fixable, 3);
  assert.equal(result.remaining, 0);
  assert.equal(result.resolved, original.summary.fixable + 3);
  assert.equal(result.extraResolved, 3);
  assert.equal(result.audit.summary.fixable, 0);
  assert.deepEqual(result.audit.issues.map(i => i.componentId), ["page_number"]);
  const { model: reopened } = await openDocx(await file.exportBytes());
  assert.deepEqual((await auditDocument(reopened)).issues.map(issueKey), result.audit.issues.map(issueKey));
  assert.equal(reopened.paragraphs[0].font, "Times New Roman");
  assert.equal(reopened.paragraphs[0].alignment, "Left");
  assert.equal(reopened.paragraphs[0].color, "#000000");
  await file.undo();
  assert.equal(file.canUndo, false);
  assert.equal(file.dirty, false);
  assert.deepEqual((await auditDocument(file.model)).issues.map(issueKey), original.issues.map(issueKey));
  await file.redo();
  assert.equal((await auditDocument(file.model)).summary.fixable, 0);
});

test("Fixing paragraph 103 leaves all other paragraphs intact on export and takes one undo step", async () => {
  const input = await zip(new Map([
    ["word/document.xml", "<w:document><w:body>" + paragraph.repeat(104) + "</w:body></w:document>"]
  ]));
  const file = await openDocx(input, "Báo cáo.docx");
  const xml = model => model.paragraphs.map(p => serializeXml(p._pNode));
  const before = xml(file.model);
  const original = await auditDocument(file.model);
  const target = groupIssuesByLocation(original.issues).find(group => group.groupId === "para_102");
  assert.equal(target.paragraphIndex, 102);
  assert.ok(target.fixableCount > 1);
  const result = await fixAndCheck(file, target.issues, auditDocument, { bulk: true });
  assert.equal(result.remaining, 0);
  const { model: reopened } = await openDocx(await file.exportBytes());
  const after = xml(reopened);
  assert.notEqual(after[102], before[102]);
  assert.deepEqual(after.filter((_, i) => i !== 102), before.filter((_, i) => i !== 102));
  const remaining = (await auditDocument(reopened)).issues;
  assert.ok(!remaining.some(i => i.paragraphIndex === 102 && i.fixable));
  assert.deepEqual(remaining.map(issueKey), original.issues.filter(i => i.paragraphIndex !== 102 || !i.fixable).map(issueKey));
  await file.undo();
  assert.equal(file.canUndo, false);
  assert.deepEqual(xml(file.model), before);
});

test("Filtered commands do not expand the selection, and bulk rechecks respect ignored or excluded paragraphs", async () => {
  const file = await headingWithInheritedFormatting();
  const issues = (await auditDocument(file.model)).issues;
  const filtered = issues.filter(i => i.id.startsWith("miss_style_"));
  const single = await fixAndCheck(file, filtered, auditDocument);
  assert.equal(single.remaining, 0);
  assert.equal(file.model.paragraphs[0].font, "Arial");
  assert.equal(file.model.paragraphs[1].font, "Calibri");
  await file.undo();
  const ignored = i => i.id.startsWith("color_");
  const result = await fixAndCheck(file, issues.filter(i => i.paragraphIndex === 0), auditDocument, { bulk: true, ignored });
  assert.equal(file.model.paragraphs[0].color, "#FF0000");
  assert.equal(file.model.paragraphs[0].font, "Times New Roman");
  assert.equal(file.model.paragraphs[1].font, "Calibri");
  assert.ok(result.audit.issues.some(i => i.paragraphIndex === 0 && ignored(i)));
});

test("A failed follow-up rolls back the whole fix and unchanged findings are reported, never retried", async () => {
  const file = await headingWithInheritedFormatting();
  const first = await auditDocument(file.model);
  let calls = 0;
  await assert.rejects(() => fixAndCheck(file, first.issues, model => {
    if (++calls === 2) throw new Error("recheck failed");
    return auditDocument(model);
  }, { bulk: true }), /recheck failed/);
  assert.equal(file.dirty, false);
  assert.equal(file.canUndo, false);
  assert.deepEqual((await auditDocument(file.model)).issues.map(issueKey), first.issues.map(issueKey));
  calls = 0;
  const result = await fixAndCheck(file, first.issues, () => { calls++; return first; }, { bulk: true });
  assert.equal(calls, 1);
  assert.equal(result.remaining, first.summary.fixable);
  assert.equal(result.resolved, 0);
});
