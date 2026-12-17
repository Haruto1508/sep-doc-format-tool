import { createElement, findChild } from "./xml.js";

const markers = new Set(["w:bookmarkStart", "w:bookmarkEnd", "w:commentRangeStart", "w:commentRangeEnd", "w:proofErr"]);
const unavailable = "Đoạn này có trường tự động hoặc nội dung đặc biệt. Hãy sửa phần đó trong Word.";
const invalid = "Vị trí chữ đã thay đổi. Hãy chọn lại đoạn cần sửa.";

function runText(node) {
  if (node.name === "w:t") return node.children.map(c => c.text || "").join("");
  if (node.name === "w:tab") return "\t";
  if (node.name === "w:cr" || (node.name === "w:br" && (!node.attrs["w:type"] || node.attrs["w:type"] === "textWrapping"))) return "\n";
  if (node.name === "w:br" || node.name === "w:lastRenderedPageBreak") return "";
  if (node.name === "w:drawing" && !findChild(node, "wp:anchor")) return "";
  return null;
}

// Use the same UTF-16 positions as paragraph.text, including tabs and soft
// line breaks. Numbering, drawings and bookmarks occupy no text positions.
function segments(para) {
  if (!para || para.inToc) return null;
  const items = [];
  let offset = 0;
  function visit(parent, link) {
    for (const child of parent.children) {
      if (child.type === "text" && !child.text.trim()) continue;
      if (child.name === "w:pPr" && !link) continue;
      if (child.name === "w:hyperlink" && !link) {
        if (!visit(child, child)) return false;
      } else if (markers.has(child.name)) {
        items.push({ node: child, link, start: offset, end: offset });
      } else if (child.name === "w:r") {
        for (const node of child.children) {
          if (node.name === "w:rPr" || (node.type === "text" && !node.text.trim())) continue;
          const text = runText(node);
          if (text == null || para.text.slice(offset, offset + text.length) !== text) return false;
          items.push({ node, link, run: child, start: offset, end: offset + text.length, text });
          offset += text.length;
        }
      } else return false;
    }
    return true;
  }
  return visit(para._pNode) && offset === para.text.length ? items : null;
}

export function supportsTyping(para) {
  const items = segments(para);
  return !!items && !items.some(i => !i.text && i.run && i.start > 0 && i.start < para.text.length &&
    (i.node.name === "w:lastRenderedPageBreak" || i.node.attrs["w:type"] === "page"));
}

const fragment = (node, children) => ({ ...node, attrs: { ...node.attrs }, children });
const word = text => createElement("w:t", { "xml:space": "preserve" }, [{ type: "text", text }]);

function split(para, from, to) {
  const items = segments(para);
  if (!items) throw new Error(unavailable);
  for (const offset of [from, to]) {
    if (!Number.isInteger(offset) || offset < 0 || offset > para.text.length ||
        /[\uDC00-\uDFFF]/.test(para.text.charAt(offset))) throw new Error(invalid);
  }
  if (from > to) throw new Error(invalid);
  const left = [], right = [];
  for (const item of items) {
    const { start, end, text, node } = item;
    if (!text) {
      // Retain markers exactly once, including when replacing the whole line.
      const closing = node.name.endsWith("End") || (start === para.text.length && start > 0 && item.run);
      (start < from || (start <= to && !closing) ? left : right).push(item);
    } else if (end <= from) left.push(item);
    else if (start >= to) right.push(item);
    else {
      if (start < from) left.push({ ...item, node: word(text.slice(0, from - start)) });
      if (end > to) right.push({ ...item, node: word(text.slice(to - start)) });
    }
  }
  const anchor = items.find(i => i.text && i.start <= from && (from === to ? i.end >= from : i.end > from))
    || items.find(i => i.text && i.end === from) || items.find(i => i.run && i.node.name === "w:t");
  return { left, right, anchor };
}

function materialize(source, items, continuation) {
  const result = fragment(source, []);
  if (continuation) {
    delete result.attrs["w14:paraId"];
    delete result.attrs["w14:textId"];
  }
  const pr = findChild(source, "w:pPr");
  if (pr) result.children.push(continuation ? structuredClone(fragment(pr, pr.children.filter(n => n.name !== "w:pageBreakBefore"))) : pr);
  let link, run, parent = result, out;
  for (const part of items) {
    if (link !== part.link) {
      link = part.link;
      parent = result;
      if (link) {
        parent = fragment(link, []);
        result.children.push(parent);
      }
      run = null;
    }
    if (!part.run) {
      parent.children.push(part.node);
      run = null;
      continue;
    }
    if (run !== part.run) {
      run = part.run;
      const style = findChild(run, "w:rPr");
      out = fragment(run, style ? [structuredClone(style)] : []);
      parent.children.push(out);
    }
    const prev = out.children.at(-1);
    if (prev?.name === "w:t" && part.node.name === "w:t") {
      out.children[out.children.length - 1] = word(runText(prev) + runText(part.node));
    } else out.children.push(part.node);
  }
  return result;
}

function containerOf(parent, sought) {
  if (parent.children.includes(sought)) return parent;
  for (const node of parent.children) {
    if (!["w:tbl", "w:tr", "w:tc", "w:sdt", "w:sdtContent"].includes(node.name)) continue;
    const found = containerOf(node, sought);
    if (found) return found;
  }
}

// Build a replacement before mutating any XML. Never join across two cells,
// remove an intervening table, or duplicate an explicit section boundary.
export function replaceTextRange(model, edit, formatRun) {
  const { paragraphIndex, start, end, lines, style } = edit;
  const last = edit.endParagraphIndex ?? paragraphIndex;
  const a = model.paragraphs[paragraphIndex], b = model.paragraphs[last];
  if (!a || !b || last < paragraphIndex || !Array.isArray(lines) || !lines.length ||
      lines.some(s => typeof s !== "string" || /[\u0000-\u0008\u000B-\u001F\uFFFE\uFFFF]|[\uD800-\uDFFF]/u.test(s))) {
    throw new Error(invalid);
  }
  const first = split(a, start, a === b ? end : a.text.length);
  const tail = a === b ? first : split(b, 0, end);
  const structural = a !== b || lines.length > 1;
  let container, begin, count;
  if (structural) {
    container = containerOf(model._docxContext.bodyEl, a._pNode);
    begin = container?.children.indexOf(a._pNode);
    const finish = container?.children.indexOf(b._pNode);
    if (!container || finish < begin || container.children.slice(begin, finish + 1).some(n =>
      n.name !== "w:p" && !(n.type === "text" && !n.text.trim()))) {
      throw new Error("Chỉ nối các đoạn liền nhau trong cùng một ô bảng hoặc phần văn bản.");
    }
    count = finish - begin + 1;
    for (let i = paragraphIndex; i <= last; i++) {
      const para = model.paragraphs[i];
      if (findChild(findChild(para._pNode, "w:pPr"), "w:sectPr") ||
          (a !== b && (para.hasImage || para.hasLeadingPageBreak || para.hasTrailingPageBreak ||
          (i > paragraphIndex && para.pageBreakBefore) || segments(para)?.some(item => !item.run) !== false))) {
        throw new Error("Hãy sửa riêng từng đoạn để giữ hình, dấu trang và ngắt trang.");
      }
    }
  }
  let run = first.anchor?.run || findChild(a._pNode, "w:r") || createElement("w:r");
  if (style) {
    const pr = findChild(run, "w:rPr");
    run = fragment(run, pr ? [structuredClone(pr)] : []);
    formatRun(run, style);
  }
  const nodes = lines.map((line, index) => {
    const items = index ? [] : first.left.slice();
    for (const value of line.split(/([\n\t])/)) {
      if (!value) continue;
      const node = value === "\n" ? createElement("w:br") : value === "\t" ? createElement("w:tab") : word(value);
      items.push({ node, run, link: first.anchor?.link });
    }
    if (index === lines.length - 1) items.push(...tail.right);
    if (!items.some(i => i.run)) items.push({ run, node: word("") });
    return materialize(a._pNode, items, index > 0);
  });
  if (structural) container.children.splice(begin, count, ...nodes);
  else a._pNode.children = nodes[0].children;
  return structural;
}
