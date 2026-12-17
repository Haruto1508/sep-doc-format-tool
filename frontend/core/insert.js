import { desktop } from "../desktop.js";
import { cachePart, createElement, findChild, findDescendants, readDocument, serializeXml } from "./xml.js";
import { replaceTextRange, supportsTyping } from "./text-edit.js";

const relPath = "word/_rels/document.xml.rels";
const typesPath = "[Content_Types].xml";
const encoder = new TextEncoder();
const encode = root => encoder.encode(serializeXml(root));

async function packageInfo(files) {
  const rel = files.has(relPath) ? structuredClone(await cachePart(files.get(relPath))) :
    await readDocument(encoder.encode('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>'));
  const types = await readDocument(files.get(typesPath));
  const root = findChild(rel, "Relationships"), content = findChild(types, "Types");
  if (!root || !content) throw new Error("Tài liệu thiếu thông tin để thêm nội dung.");
  const links = new Set(findDescendants(root, "Relationship").map(n => n.attrs.Id));
  return { links, async add(Id, type, Target, ContentType) {
    root.children.push(createElement("Relationship", { Id, Target,
      Type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/" + type
    }));
    content.children.push(createElement("Override", { PartName: "/word/" + Target, ContentType }));
    files.set(relPath, encode(rel));
    await cachePart(files.get(relPath));
    files.set(typesPath, encode(types));
  } };
}

async function imageParts(model, files, picture) {
  const { bytes, width, height, extension } = picture;
  if (!["png", "jpg"].includes(extension) || !(bytes instanceof Uint8Array) ||
      !bytes.length || width <= 0 || height <= 0) throw new Error("Ảnh không hợp lệ.");
  const used = new Set(findDescendants(model._docxContext.docRoot, "wp:docPr").map(n => n.attrs.id));
  let id = 1;
  const path = () => "media/docformat" + id + "." + extension;
  const rels = await packageInfo(files);
  while (used.has(String(id)) || rels.links.has("rIdDocFormat" + id) || files.has("word/" + path())) id++;
  await rels.add("rIdDocFormat" + id, "image", path(), extension === "png" ? "image/png" : "image/jpeg");
  files.set("word/" + path(), bytes);
  const layout = model.layout;
  const available = (layout.pageWidthCm || 21) - (layout.marginLeftCm ?? 3) - (layout.marginRightCm ?? 2);
  const maxHeight = (layout.pageHeightCm || 29.7) - (layout.marginTopCm ?? 2) - (layout.marginBottomCm ?? 2) - 2;
  const scale = Math.min(9525, Math.max(1, available) * 360000 / width, Math.max(1, maxHeight) * 360000 / height);
  return { kind: "picture", id, cx: Math.max(1, Math.round(width * scale)), cy: Math.max(1, Math.round(height * scale)) };
}

// Each selection starts its own sequence. Keep existing list IDs and all
// previous revisions of the numbering definitions intact.
export async function addList(files, kind) {
  if (kind === "none") return 0;
  if (!["bullet", "numbered"].includes(kind)) throw new Error("Kiểu danh sách không hợp lệ.");
  const path = "word/numbering.xml";
  const document = files.has(path) ? structuredClone(await cachePart(files.get(path))) :
    await readDocument(encoder.encode('<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>'));
  const root = findChild(document, "w:numbering");
  if (!root) throw new Error("Không đọc được danh sách của tài liệu.");
  if (!files.has(path)) {
    const rels = await packageInfo(files);
    let id = "rIdDocFormatList";
    while (rels.links.has(id)) id += "_";
    await rels.add(id, "numbering", "numbering.xml",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml");
  }
  const available = (name, key) => {
    const used = new Set(findDescendants(root, name).map(n => n.attrs[key]));
    let id = 1;
    while (used.has(String(id))) id++;
    return id;
  };
  const abstractId = available("w:abstractNum", "w:abstractNumId");
  const numberId = available("w:num", "w:numId");
  const value = (name, val) => createElement(name, { "w:val": String(val) });
  const bullet = kind === "bullet";
  const level = createElement("w:lvl", { "w:ilvl": "0" }, [
    value("w:start", 1), value("w:numFmt", bullet ? "bullet" : "decimal"),
    value("w:lvlText", bullet ? "•" : "%1."), value("w:lvlJc", "left"),
    createElement("w:pPr", {}, [createElement("w:ind", { "w:left": "720", "w:hanging": "360" })])
  ]);
  const definition = createElement("w:abstractNum", { "w:abstractNumId": String(abstractId) }, [
    value("w:multiLevelType", "singleLevel"), level
  ]);
  const sequence = createElement("w:num", { "w:numId": String(numberId) }, [value("w:abstractNumId", abstractId)]);
  const at = root.children.findIndex(n => n.name === "w:num" || n.name === "w:numIdMacAtCleanup");
  root.children.splice(at < 0 ? root.children.length : at, 0, definition, sequence);
  files.set(path, encode(document));
  await cachePart(files.get(path));
  return numberId;
}

// Insert a real Word block between two runs of text. Leave an editable
// paragraph after a table or drawing, including at the end of a document.
export async function insertBlock(model, caret, request) {
  const { index, offset } = caret;
  const p = model.paragraphs[index];
  const body = model._docxContext.bodyEl;
  const position = body.children.indexOf(p?._pNode);
  if (position < 0 || !supportsTyping(p) || p.hasImage || p.hasEquation || p.inToc || p.inTable ||
      findChild(findChild(p._pNode, "w:pPr"), "w:sectPr")) {
    throw new Error("Đặt con trỏ trong phần văn bản thường bên ngoài bảng, hình hoặc mục lục.");
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > p.text.length) throw new Error("Hãy đặt lại con trỏ.");
  const files = new Map(model._docxContext.files);
  const page = request.kind === "page";
  const split = page || offset > 0;
  let node;
  if (!page) {
    const { pageWidthCm = 21, marginLeftCm = 3, marginRightCm = 2 } = model.layout;
    const width = Math.round(Math.max(1, pageWidthCm - marginLeftCm - marginRightCm) * 1440 / 2.54);
    const params = request.kind === "picture" ? await imageParts(model, files, request) : { ...request, width };
    const root = await desktop.processJson("block", params);
    node = root.children[0];
  }
  if (split) {
    replaceTextRange(model, { paragraphIndex: index, start: offset, end: offset, lines: ["", ""] });
  }
  const at = position + Number(split);
  if (page) {
    const next = body.children[at];
    let pr = findChild(next, "w:pPr");
    if (!pr) next.children.unshift(pr = createElement("w:pPr"));
    const before = pr.children.filter(n => ["w:pStyle", "w:keepNext", "w:keepLines"].includes(n.name)).length;
    pr.children.splice(before, 0, createElement("w:pageBreakBefore"));
  } else {
    body.children.splice(at, 0, node);
  }
  const count = page ? 0 : request.kind === "table" ? request.rows * request.columns : 1;
  const delta = Number(split) + count;
  const after = { index: index + delta, offset: 0 };
  const focus = request.kind === "table" ? { index: index + Number(split), offset: 0 } : after;
  return { files, change: { before: caret, after, delta, focus, insertedBefore: !split } };
}
