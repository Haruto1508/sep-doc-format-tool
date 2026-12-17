import test from "node:test";
import assert from "node:assert/strict";
import { openDocx } from "../frontend/core/docx-adapter.js";
import { documentFlow } from "../frontend/core/document-flow.js";
import { zip, unzip } from "../frontend/core/zip.js";

async function open(body) {
  const input = "<w:document><w:body>" + body + "</w:body></w:document>";
  return openDocx(await zip(new Map([
    ["word/document.xml", input], ["word/_rels/document.xml.rels", "<Relationships/>"]
  ])), "format.docx");
}
const range = (start, end, patch, paragraphIndex = 0) => ({
  type: "formatTextRanges", paragraphIndex, ranges: [{ start, end }], ...patch
});
const spans = model => documentFlow(model).blocks[0].parts.filter(part => part.offset != null);

test("Formatting selected words across runs survives export, preserves links and does not alter adjacent words", async () => {
  const doc = await open('<w:p><w:r><w:rPr><w:b/><w:color w:val="111122"/></w:rPr><w:t>A màu </w:t></w:r>' +
    '<w:hyperlink r:id="link"><w:r><w:rPr><w:i/></w:rPr><w:t>xanh Z</w:t></w:r></w:hyperlink></w:p>');
  const original = doc.model.paragraphs[0].text;
  await doc.apply([range(2, 10, { font: "Arial", color: "#1058AD", sizePt: 14.5, underline: true })]);
  const bytes = await doc.exportBytes();
  const { model } = await openDocx(bytes);
  const pieces = spans(model);
  assert.equal(model.paragraphs[0].text, original);
  assert.deepEqual(pieces.map(p => [p.offset, p.text]), [[0,"A "],[2,"màu "],[6,"xanh"],[10," Z"]]);
  assert.equal(pieces[0].format.color, "#111122");
  assert.equal(pieces[1].format.bold, true);
  assert.equal(pieces[2].format.italic, true);
  assert.equal(pieces[3].format.italic, true);
  assert.notEqual(pieces[3].format.color, "#1058AD");
  for (const part of pieces.slice(1, 3)) {
    assert.equal(part.format.font, "Arial");
    assert.equal(part.format.sizePt, 14.5);
    assert.equal(part.format.color, "#1058AD");
    assert.equal(part.format.underline, true);
  }
  const xml = new TextDecoder().decode((await unzip(bytes)).get("word/document.xml"));
  assert.equal(xml.match(/<w:hyperlink r:id="link">/g).length, 1);
  assert.match(xml, /xml:space="preserve">màu /);
  await doc.undo();
  assert.equal(spans(doc.model).length, 2);
  assert.equal(doc.dirty, false);
});

test("Formatting ranges keeps breaks, drawings, hidden revisions and original paragraph indices", async () => {
  const file = await open('<w:p><w:del><w:r><w:t>old</w:t></w:r></w:del><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t>' +
    '<w:drawing><a:blip r:embed="r1"/></w:drawing><w:br w:type="page"/><w:t>C</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>Thứ hai</w:t></w:r></w:p>');
  assert.deepEqual(spans(file.model).map(s => s.offset), [3, 4, 5]);
  await file.apply([range(3, 6, { bold: true }), range(0, 3, { italic: true }, 1),
    { type: "updateParagraphStyle", paragraphIndex: 1, alignment: "Right", lineSpacing: 2 }]);
  await file.apply([range(4, 5, { bold: false })]);
  const bytes = await file.exportBytes();
  const { model } = await openDocx(bytes);
  assert.deepEqual(spans(model).map(s => s.format.bold), [true, false, true]);
  const second = model.paragraphs[1];
  assert.equal(second.lineSpacing, 2);
  assert.equal(second.alignment, "Right");
  assert.equal(second.runs[0].text, "Thứ");
  assert.equal(second.runs[0].italic, true);
  const xml = new TextDecoder().decode((await unzip(bytes)).get("word/document.xml"));
  for (const tag of ["w:drawing", "w:br", "w:tab"]) assert.equal(xml.split("<" + tag).length, 2);
  assert.match(xml, /<w:del><w:r><w:t>old<\/w:t><\/w:r><\/w:del>/);
  await file.undo();
  assert.deepEqual(spans(file.model).map(s => s.format.bold), [true, true, true]);
  await file.undo();
  assert.equal(file.dirty, false);
});

test("A stale or partial Unicode selection leaves the DOCX unchanged", async () => {
  const file = await open("<w:p><w:r><w:t>A🙂B</w:t></w:r></w:p>");
  await assert.rejects(() => file.apply([range(1, 2, { bold: true })]));
  await assert.rejects(() => file.apply([range(0, 8, { bold: true })]));
  assert.equal(file.canUndo, false);
  assert.equal(file.dirty, false);
  await file.apply([range(1, 3, { underline: true })]);
  assert.deepEqual(spans(file.model).map(s => s.text), ["A", "🙂", "B"]);
});
