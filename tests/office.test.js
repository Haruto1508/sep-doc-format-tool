import test from "node:test";
import assert from "node:assert/strict";
import { desktop } from "../frontend/desktop.js";
import { openDocx } from "../frontend/core/docx-adapter.js";
import { documentFlow } from "../frontend/core/document-flow.js";
import { unzip } from "../frontend/core/zip.js";
import { replacements } from "../frontend/ui/office.js";

const fresh = () => desktop.processDocx("new", new Uint8Array([0]));
const type = (doc, paragraphIndex, ...lines) => doc.type({ paragraphIndex, start: 0, end: 0, lines });
const texts = doc => doc.model.paragraphs.map(p => p.text);

test("A new A4 document accepts tables at the caret and editable cells", async () => {
  const doc = await openDocx(await fresh(), "test.docx");
  assert.deepEqual(texts(doc), [""]);
  assert.ok(Math.abs(doc.model.layout.pageWidthCm - 21) < .01);
  type(doc, 0, "TrướcSau");
  const { focus } = await doc.insert({ index: 0, offset: 5 }, { kind: "table", columns: 3, rows: 2 });
  assert.deepEqual(focus, { index: 1, offset: 0 });
  assert.equal(documentFlow(doc.model).blocks[1].kind, "table");
  assert.deepEqual(texts(doc), ["Trước", "", "", "", "", "", "", "Sau"]);
  await doc.undo();
  assert.deepEqual(texts(doc), ["TrướcSau"]);
  await doc.redo();
  type(doc, 1, "Họ tên");
  const reopened = await openDocx(await doc.exportBytes());
  assert.equal(reopened.model.paragraphs[1].text, "Họ tên");
  assert.ok(reopened.model.paragraphs[1].inTable);
  await assert.rejects(reopened.insert(focus, { kind: "page" }));
});

test("Picture, relationship and content type travel together through reload, undo and export", async () => {
  const original = await fresh();
  const doc = await openDocx(original);
  const bytes = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"));
  const picture = { kind: "picture", bytes, width: 1, height: 1, extension: "png" };
  const { after } = await doc.insert({ index: 0, offset: 0 }, picture);
  await doc.insert(after, picture);
  const reload = await openDocx(original, "test.docx", structuredClone(doc.snapshot()));
  await reload.undo();
  const single = await unzip(await reload.exportBytes());
  assert.ok(!single.has("word/media/docformat2.png"));
  assert.deepEqual(single.get("word/media/docformat1.png"), bytes);
  assert.doesNotMatch(new TextDecoder().decode(single.get("[Content_Types].xml")), /docformat2/);
  await reload.undo();
  assert.deepEqual(await unzip(await reload.exportBytes()), await unzip(original));
  await reload.redo();
  await reload.redo();
  const reopened = await openDocx(await reload.exportBytes());
  assert.deepEqual(documentFlow(reopened.model).blocks.slice(0, 2).map(b => b.parts[0].path),
    ["media/docformat1.png", "media/docformat2.png"]);
});

test("Line, page break, orientation and literal replacements survive saving", async () => {
  const doc = await openDocx(await fresh());
  type(doc, 0, "abc abc", "abc");
  const actions = replacements({ classifiedParagraphs: doc.model.paragraphs }, "abc", "Mới &",
    { scope: "section", sectionStartIndex: 0, sectionEndIndex: 0 });
  await doc.apply(actions);
  assert.deepEqual(texts(doc), ["Mới & Mới &", "abc"]);
  await doc.insert({ index: 1, offset: 0 }, { kind: "line" });
  await doc.insert({ index: 2, offset: 1 }, { kind: "page" });
  await doc.apply([{ type: "updatePageLayout", paperWidthCm: 29.7, paperHeightCm: 21 }]);
  const packed = await doc.exportBytes();
  const reopened = await openDocx(packed);
  assert.deepEqual(texts(reopened), ["Mới & Mới &", "", "a", "bc"]);
  assert.equal(documentFlow(reopened.model).blocks[1].bottomBorder, true);
  assert.equal(reopened.model.layout.orientation, "Landscape");
  assert.match(new TextDecoder().decode((await unzip(packed)).get("word/document.xml")), /<w:pageBreakBefore/);
});

test("Word numbering and run effects are editable, reversible and independent of literal text", async () => {
  const doc = await openDocx(await fresh());
  const list = (kind, ...indices) => doc.apply(indices.map(paragraphIndex =>
    ({ type: "updateParagraphStyle", paragraphIndex, listKind: kind })));
  const labels = file => documentFlow(file.model).blocks.map(b => b.label);
  type(doc, 0, "Một", "Hai", "Ba");
  await list("numbered", 0, 1);
  assert.deepEqual(labels(doc), ["1.", "2.", ""]);
  await doc.undo();
  assert.equal((await unzip(await doc.exportBytes())).has("word/numbering.xml"), false);
  await doc.redo();
  await list("bullet", 2);
  await doc.apply([{ type: "formatTextRanges", paragraphIndex: 0, ranges: [{ start: 0, end: 3 }],
    highlight: true, strike: true }]);
  const bytes = await doc.exportBytes();
  const reopened = await openDocx(bytes);
  assert.deepEqual(labels(reopened), ["1.", "2.", "•"]);
  assert.deepEqual(texts(reopened), ["Một", "Hai", "Ba"]);
  const run = documentFlow(reopened.model).blocks[0].parts[0].format;
  assert.equal(run.strike, true);
  assert.equal(run.highlight, "yellow");
  const parts = await unzip(bytes);
  assert.match(new TextDecoder().decode(parts.get("word/_rels/document.xml.rels")), /Target="numbering.xml"/);
  await list("none", 1);
  assert.deepEqual(labels(doc), ["1.", "", "•"]);
});
