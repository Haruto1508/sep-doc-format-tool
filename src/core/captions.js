import { RULE_CATEGORIES } from "./rules.js";
import { findDescendants } from "./xml.js";

const labelPattern = /^(Figure|Fig\.?|Image|Hình|Ảnh|Table|Bảng)(?![\p{L}_])/iu;
const numberPattern = /^(?:[A-Z]|\d+)(?:\.\d+)+|^\d+/i;
const reference = /^(?:shows?|illustrates?|describes?|presents?|depicts?|summari[sz]es?|lists?|is|are|below|above|cho thấy|thể hiện|mô tả|trình bày|bên dưới|bên trên)(?:\s|$)/iu;
const { FIGURE_NUMBERING, TABLE_NUMBERING, IMAGE_MISSING_CAPTION } = RULE_CATEGORIES;
export const captionCategories = [FIGURE_NUMBERING, TABLE_NUMBERING, IMAGE_MISSING_CAPTION];

export function parseCaption(text) {
  const value = text.trim();
  const label = value.match(labelPattern)?.[0];
  if (!label || /^Table\s+of\s+/i.test(value) || /(?:\.{3,}|\t)\s*\d+$/.test(value)) return null;
  const rest = value.slice(label.length).replace(/^\s*[.:#]?\s*/, "");
  const number = rest.match(numberPattern)?.[0] || "";
  const tail = rest.slice(number.length);
  const separator = tail.match(/^\s*[.:)\-–—]+\s*|^\s*/)[0];
  const captionText = tail.slice(separator.length);
  // A sentence that refers to a figure is not itself a caption.
  if (!separator.includes(".") && reference.test(captionText)) return null;
  const prefixText = value.slice(0, value.length - captionText.length).trimEnd();
  const kind = /^(table|bảng)$/i.test(label) ? "table" : "figure";
  return { kind, label, number, captionText, prefixText, gap: value.slice(prefixText.length, value.length - captionText.length) };
}

function captionInfo(p) {
  return p.figureMeta || p.tableMeta;
}

function annotate(p, kind, meta) {
  p.componentId = kind + "_caption";
  p.figureMeta = kind === "figure" ? meta : null;
  p.tableMeta = kind === "table" ? meta : null;
}

// Collapse a whole table to one entry. A continuation on a checked page must
// not turn a table that started on a skipped page into a second table.
function flowOf(paragraphs, tables, shared) {
  const starts = new Map((tables || []).map(t => [t.tableIndex, t.startParagraphIndex]));
  const flow = [], cells = new Map();
  let previous;
  for (const p of paragraphs) {
    if (p.inToc) continue;
    let stream = flow;
    if (p.inTable) {
      const first = starts.get(p.tableIndex);
      if (first != null ? first === p.index : !previous?.inTable || p.tableIndex !== previous.tableIndex) {
        flow.push({ p, kind: "table" });
      }
      // An image in a cell can have its own caption inside that cell.
      // A label in a neighbouring cell belongs to the data, not the image.
      const key = [p.tableIndex, p.tableRowIndex, p.tableColIndex].join("/");
      if (!cells.has(key)) cells.set(key, []);
      stream = cells.get(key);
    }
    if (p.hasImage) {
      for (let i = 0; i < (p.imageCount || 1); i++) stream.push({ p, kind: "figure", ordinal: i });
    } else if (p.componentId !== "empty") {
      stream.push({ p, meta: p.inTable ? parseCaption(p.text) : captionInfo(p) });
    }
    previous = p;
  }
  pairCaptions(flow, shared);
  for (const cell of cells.values()) {
    if (!cell.some(entry => entry.kind)) continue;
    pairCaptions(cell, shared);
    for (const entry of cell) if (entry.kind) flow.push(entry);
  }
  return flow.sort((a, b) => a.p.index - b.p.index);
}

function pairCaptions(flow, shared) {
  const pairs = [];
  for (const [index, item] of flow.entries()) {
    if (!item.kind) continue;
    if (item.kind === "figure" && !item.ordinal && captionInfo(item.p)) {
      item.caption = item.p;
      continue;
    }
    const direction = item.kind === "table" ? -1 : 1;
    for (const side of [direction, -direction]) {
      const candidate = flow[index + side];
      if (!candidate?.meta) continue;
      // Prefer a matching label in its conventional position. For a caption
      // between a figure and a table, use the label to break the tie.
      const matches = candidate.meta.kind === item.kind || (shared && candidate.meta.label === "Figure");
      pairs.push({ item, candidate, misplaced: side !== direction,
        score: (matches ? 2 : 0) + (side === direction ? 1 : 0) });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  for (const { item, candidate, misplaced } of pairs) {
    if (item.caption || candidate.claimed) continue;
    item.caption = candidate.p;
    item.misplaced = misplaced;
    candidate.claimed = true;
    annotate(candidate.p, item.kind, candidate.meta);
  }
}

function protectedNumber(p) {
  return p.hasImage || p.hasHyperlink || p.hasEquation ||
    ["w:fldSimple", "w:fldChar", "w:instrText", "w:del", "w:ins"].some(name => findDescendants(p._pNode, name).length);
}

// Allocate numbers from the objects in the document, even when a caption is
// missing. A section scan still knows the numbers used earlier in the file.
export function inspectCaptions(paragraphs, tables, mode, inScope) {
  const shared = mode === "shared";
  const flow = flowOf(paragraphs, tables, shared);
  const counters = new Map(), checks = new Map();
  const counts = { figure: 0, table: 0 };
  const hasObjects = flow.some(item => item.kind);

  function add(p, id, category, title, currentValue, expectedValue, description, action) {
    if (!inScope(p)) return;
    if (!checks.has(p.index)) checks.set(p.index, []);
    checks.get(p.index).push({ id, category, title, currentValue, expectedValue, description,
      paragraphIndex: p.index, severity: action ? "error" : "warning", componentId: p.componentId,
      snippet: p.text.trim().slice(0, 90) || (p.inTable ? "Bảng" : "Hình ảnh"),
      fixable: !!action, fixActions: action ? [action] : [] });
  }

  for (const item of flow) {
    if (item.claimed || (!item.kind && !item.meta)) continue;
    const kind = item.kind || item.meta.kind;
    const table = kind === "table";
    const name = table ? "bảng" : "ảnh";
    const tag = table ? "tbl" : "fig";
    const label = table && !shared ? "Table" : "Figure";
    const category = table ? TABLE_NUMBERING : FIGURE_NUMBERING;
    const missing = table ? TABLE_NUMBERING : IMAGE_MISSING_CAPTION;
    const where = table ? "trên bảng" : "dưới ảnh";
    const p = item.p;
    if (!item.kind && hasObjects) {
      if (item.meta.number) add(p, tag + "_orphan", category, "Chú thích chưa ghép được với " + name,
        item.meta.prefixText, "Đặt ngay " + where, "Kiểm tra chú thích bị lặp hoặc nằm cách xa " + name + ".");
      continue;
    }
    const caption = item.kind ? item.caption : p;
    if (item.kind && (inScope(p) || (caption && inScope(caption)))) counts[kind]++;
    const chapter = mode === "by_chapter" ? String(p.currentChapter ?? 1) : "";
    const key = label + chapter;
    if (!counters.has(key)) counters.set(key, { next: 1, seen: new Set() });
    const counter = counters.get(key);
    const number = (chapter ? chapter + "." : "") + counter.next++;
    const expected = label + " " + number + ".";
    const example = expected + " Tên " + name;
    if (!caption) {
      add(p, tag + "_nocap" + (item.ordinal || ""), missing, "Thiếu chú thích " + name, "Không có nhãn " + where,
        example, "Thêm một dòng ngay " + where + " và nhập tên mô tả nội dung.");
      continue;
    }

    const meta = captionInfo(caption);
    if (item.misplaced) add(caption, tag + "_pos", category, "Sai vị trí chú thích " + name,
      table ? "Dưới bảng" : "Trên ảnh", table ? "Trên bảng" : "Dưới ảnh", "Di chuyển chú thích ngay " + where + ".");
    const hasName = /[\p{L}\p{N}\p{S}]/u.test(meta.captionText);
    if (!hasName) add(caption, tag + "_noname", missing, "Thiếu tên " + name,
      meta.prefixText, example, "Nhập tên mô tả sau số thứ tự và dấu chấm.");
    const gap = meta.captionText ? " " : "";
    if (meta.prefixText !== expected || meta.gap !== gap) {
      const reason = meta.label !== label ? "Sai nhãn" : !meta.number ? "Thiếu số thứ tự" :
        meta.number !== number ? (counter.seen.has(meta.number) ? "Trùng số thứ tự" : "Sai số thứ tự") :
        "Sai dấu chấm hoặc khoảng trắng";
      const prefix = meta.prefixText + (meta.gap === gap ? "" : meta.gap);
      const newPrefix = expected + (meta.gap === gap ? "" : gap);
      const safe = !protectedNumber(caption) && !/[\t\r\n]/.test(prefix);
      const action = safe ? { type: "replaceText", paragraphIndex: caption.index, find: caption.text, prefix, newPrefix } : null;
      add(caption, tag + "_num", category, reason + " " + name,
        meta.captionText ? (meta.prefixText + meta.gap + meta.captionText).slice(0, 90) : meta.prefixText,
        meta.captionText ? (expected + " " + meta.captionText).slice(0, 90) : expected,
        safe ? "Giữ nguyên tên và sửa phần nhãn, số thứ tự." : "Kiểm tra nhãn hoặc cập nhật trường đánh số trong Word.", action);
    }
    if (meta.number) counter.seen.add(meta.number);
  }
  return { checks, counts };
}
