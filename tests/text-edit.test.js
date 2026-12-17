import test from "node:test";
import assert from "node:assert/strict";
import { openDocx } from "../frontend/core/docx-adapter.js";
import { supportsTyping } from "../frontend/core/text-edit.js";
import { zip, unzip } from "../frontend/core/zip.js";
import { documentFlow } from "../frontend/core/document-flow.js";

const run = (text, fmt = "") => "<w:r>" + (fmt ? "<w:rPr>" + fmt + "</w:rPr>" : "") + "<w:t>" + text + "</w:t></w:r>";
const p = text => "<w:p>" + run(text) + "</w:p>";
const open = async body => openDocx(await zip(new Map([
  ["word/document.xml", "<w:document><w:body>" + body + "</w:body></w:document>"],
  ["word/_rels/document.xml.rels", "<Relationships/>"]
])), "Bao cao.docx");
const texts = model => model.paragraphs.map(p => p.text);
const xml = async file => new TextDecoder().decode((await unzip(await file.exportBytes())).get("word/document.xml"));
const insert = (paragraphIndex, start, text, end = start) => ({ paragraphIndex, start, end, lines: [text] });

test("Typing replaces a selection across styles, preserving adjacent words, links and bookmarks", async () => {
  const doc = await open('<w:p><w:bookmarkStart w:id="1" w:name="A"/>' +
    run("Một từ", "<w:b/>") + run(" khác.", "<w:i/>") +
    '<w:hyperlink r:id="r5">' + run(" Xem") + '</w:hyperlink><w:bookmarkEnd w:id="1"/></w:p>');
  doc.type(insert(0, 4, "chữ & ", 7));
  assert.equal(doc.pending, true);
  assert.equal(doc.dirty, true);
  assert.equal(doc.canUndo, true);
  assert.equal(doc.model.paragraphs[0].text, "Một chữ & khác. Xem");
  doc.type(insert(0, 17, "thêm "));
  const { model: result } = await openDocx(await doc.exportBytes());
  assert.equal(result.paragraphs[0].text, "Một chữ & khác. Xthêm em");
  const [left, right, link] = result.paragraphs[0].runs;
  assert.equal(left.bold, true);
  assert.equal(right.italic, true);
  assert.equal(link.isHyperlink, true);
  assert.equal(doc.pending, false);
  const output = await xml(doc);
  assert.match(output, /xml:space="preserve">Một chữ &amp; /);
  assert.equal(output.match(/<w:bookmark/g).length, 2);
  assert.equal(output.match(/<w:hyperlink r:id="r5"/g).length, 1);
  await doc.undo();
  assert.equal(doc.dirty, false);
  assert.equal(doc.canUndo, false);
  await doc.redo();
  assert.deepEqual(texts(doc.model), texts(result));
  doc.markDownloaded();
  await doc.undo();
  assert.equal(doc.dirty, true);
  doc.type(insert(0, 0, "A "));
  assert.equal(doc.canRedo, false);
});

test("Enter, multiline paste, soft breaks and joining paragraphs round-trip in a table cell", async () => {
  const doc = await open('<w:tbl><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="4000"/></w:tblGrid>' +
    '<w:tr><w:tc><w:p w14:paraId="1234"><w:pPr><w:jc w:val="center"/></w:pPr>' + run("AB", "<w:b/>") +
    "</w:p></w:tc><w:tc>" + p("C") + "</w:tc></w:tr></w:tbl>");
  const split = doc.type({ paragraphIndex: 0, start: 1, end: 1, lines: ["", "", "🙂\n\t"] });
  assert.deepEqual(split.after, { index: 2, offset: 4 });
  doc.type(insert(1, 0, "Bảng"));
  const { model: result } = await openDocx(await doc.exportBytes());
  assert.deepEqual(texts(result), ["A", "Bảng", "🙂\n\tB", "C"]);
  assert.deepEqual(result.paragraphs.map(p => p.tableColIndex), [0, 0, 0, 1]);
  assert.ok(result.paragraphs.slice(0, 3).every(p => p.alignment === "Center" && p.bold));
  assert.equal((await xml(doc)).match(/w14:paraId/g).length, 1);
  assert.deepEqual(documentFlow(result).blocks[0].widths, [2000,4000]);
  doc.type({ ...insert(0, 1, "", 4), endParagraphIndex: 2 });
  assert.deepEqual(texts(doc.model), ["AB", "C"]);
  assert.throws(() => doc.type({ ...insert(0, 2, "", 0), endParagraphIndex: 1 }), /cùng một ô/);
  await doc.undo();
  assert.deepEqual(texts(doc.model), texts(result));
  await doc.redo();
  assert.deepEqual(texts(doc.model), ["AB", "C"]);
});

test("A style at an insertion point affects only new text, including after deleting a whole line", async () => {
  const doc = await open(p("AC") + "<w:p/>");
  doc.type({ ...insert(0, 1, "B"), style: { font: "Arial", color: "#137988", bold: true } });
  doc.type(insert(0, 2, "🙂"));
  doc.type(insert(1, 0, "Gõ chữ"));
  doc.type(insert(1, 0, "", 6));
  doc.type(insert(1, 0, "Mới"));
  const { model: result } = await openDocx(await doc.exportBytes());
  assert.deepEqual(texts(result), ["AB🙂C", "Mới"]);
  const runs = result.paragraphs[0].runs;
  assert.deepEqual(runs.map(r => r.text), ["A", "B🙂", "C"]);
  assert.deepEqual(runs.map(r => !!r.bold), [false, true, false]);
  assert.equal(runs[1].color, "#137988");
  assert.equal(runs[1].font, "Arial");
  await doc.apply([{ type: "updateParagraphStyle", paragraphIndex: 1, alignment: "Right" }]);
  await doc.undo();
  assert.deepEqual(texts(doc.model), texts(result));
  await doc.undo();
  assert.deepEqual(texts(doc.model), ["AB🙂C", ""]);
});

test("Unsupported controls, illegal XML, stale offsets and partial Unicode leave the document intact", async () => {
  const doc = await open(p("🙂") + '<w:p><w:r><w:fldChar w:fldCharType="begin"/><w:t>1</w:t></w:r></w:p>' +
    '<w:p><w:sdt><w:sdtContent>' + run("locked") + "</w:sdtContent></w:sdt></w:p>");
  const original = await xml(doc);
  assert.deepEqual(doc.model.paragraphs.map(supportsTyping), [true, false, false]);
  for (const edit of [insert(0, 1, "A"), insert(0, 2, "\0"), insert(0, 3, ""), insert(1, 0, "xx"), insert(2, 0, "yy")]) {
    assert.throws(() => doc.type(edit));
  }
  assert.equal(doc.dirty, false);
  assert.equal(doc.canUndo, false);
  assert.equal(await xml(doc), original);
});

test("Typing preserves drawings and explicit page breaks exactly once and never removes a section", async () => {
  const doc = await open('<w:p><w:pPr><w:sectPr/></w:pPr><w:r><w:br w:type="page"/><w:t>Văn bản</w:t>' +
    '<w:drawing><wp:inline/></w:drawing></w:r></w:p>' + p("Sau"));
  doc.type(insert(0, 0, "Nội dung", 7));
  assert.throws(() => doc.type({ ...insert(0, 0, ""), lines: ["", ""] }), /ngắt trang/);
  const output = await xml(doc);
  for (const tag of ["w:br", "w:drawing", "w:sectPr"]) assert.equal(output.split("<" + tag).length, 2);
  assert.deepEqual(texts((await openDocx(await doc.exportBytes())).model), ["Nội dung", "Sau"]);
});
