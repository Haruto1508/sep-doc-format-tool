import { findDescendants } from "../core/xml.js";
import { documentFlow, paragraphParts } from "../core/document-flow.js";
import { tableLayout } from "../core/table-layout.js";
import { bindFormat } from "./format-toolbar.js";

const pixelsPerCm = 96 / 2.54;
const bound = (value, fallback, min, max) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

function element(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

// Only raster images embedded in this file. No requests to linked resources.
function imageLoader(files, embed = false) {
  const urls = new Map();
  return {
    release() { for (const url of urls.values()) URL.revokeObjectURL(url); },
    append(container, { drawing, path }) {
      const match = path?.match(/^media\/[^/\\]+[.](png|jpe?g|gif|bmp|webp)$/i);
      const description = findDescendants(drawing, "wp:docPr")[0]?.attrs.descr;
      if (!match) {
        container.append("⟨" + (description || "Hình ảnh") + "⟩");
        return;
      }
      if (!urls.has(path)) {
        const type = "image/" + match[1].toLowerCase().replace(/^jpg$/, "jpeg");
        const bytes = files.get("word/" + path);
        if (embed) {
          let raw = "";
          for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
          urls.set(path, "data:" + type + ";base64," + btoa(raw));
        } else urls.set(path, URL.createObjectURL(new Blob([bytes], { type })));
      }
      const img = element("img");
      img.alt = description || "Hình trong tài liệu";
      img.loading = "lazy";
      const extent = findDescendants(drawing, "wp:extent")[0]?.attrs;
      if (Number(extent?.cx) > 0 && Number(extent?.cy) > 0) {
        img.width = Math.max(1, Math.round(extent.cx / 9525));
        img.height = Math.max(1, Math.round(extent.cy / 9525));
      }
      img.src = urls.get(path);
      container.append(img);
    }
  };
}

function fontStyle(node, style) {
  const css = node.style;
  if (style.font) css.fontFamily = '"' + style.font.replace(/["\\\n\r]/g, "") + '", serif';
  if (style.sizePt) css.fontSize = bound(style.sizePt, 12, 5, 144) + "pt";
  if (/^#[0-9a-f]{6}$/i.test(style.color)) css.color = style.color;
  css.fontWeight = style.bold ? "bold" : "normal";
  css.fontStyle = style.italic ? "italic" : "normal";
  css.textTransform = style.uppercase ? "uppercase" : "none";
  const decorations = [];
  if (style.underline) decorations.push("underline");
  if (style.strike) decorations.push("line-through");
  css.textDecoration = decorations.join(" ");
  if (style.highlight) css.backgroundColor = style.highlight;
  if (style.vertical === "superscript" || style.vertical === "subscript") {
    css.verticalAlign = style.vertical === "superscript" ? "super" : "sub";
    css.fontSize = ".75em";
  }
}

// A preview page contains just one fragment of a table. Keep its source
// block so copying a table from any page includes the original rows once.
const tableSources = new WeakMap();
const paragraphSources = new WeakMap();
function setWidth(node, widthPt, tablePt) {
  // Absolute width hints for importers, proportional columns for narrower pages.
  node.setAttribute("width", String(Math.max(1, Math.round(widthPt * 96 / 72))));
  node.style.width = tablePt ? (100 * widthPt / tablePt) + "%" : widthPt + "pt";
}

function renderBlock(block, loader, paragraphs, availablePt) {
  const draw = child => renderBlock(child, loader, paragraphs, availablePt);
  if (block.kind === "table") {
    const table = element("table");
    tableSources.set(table, { block, availablePt });
    const { width, columns } = tableLayout(block, availablePt);
    setWidth(table, width);
    Object.assign(table.style, { tableLayout: "fixed", maxWidth: "100%", borderCollapse: "collapse",
      borderSpacing: "0", boxSizing: "border-box", margin: "0" });
    if (["right", "end", "center"].includes(block.alignment)) table.style.marginLeft = "auto";
    if (block.alignment === "center") table.style.marginRight = "auto";
    const group = element("colgroup");
    for (const column of columns) {
      const col = element("col");
      setWidth(col, column, width);
      group.append(col);
    }
    table.append(group);
    const merged = new Map();
    for (const cells of block.rows) {
      const row = table.insertRow();
      let column = 0;
      for (const cell of cells) {
        const td = row.insertCell();
        const cellPt = columns.slice(column, column + cell.span).reduce((sum, w) => sum + w, 0);
        setWidth(td, cellPt, width);
        td.colSpan = cell.span;
        const padding = cell.padding.map((pt, edge) => edge % 2 ? Math.min(pt, cellPt / 3) : pt);
        Object.assign(td.style, {
          boxSizing: "border-box", padding: padding.map(pt => pt + "pt").join(" "),
          verticalAlign: cell.vertical === "center" ? "middle" : cell.vertical === "bottom" ? "bottom" : "top",
          border: "1px solid #9eabb4", overflowWrap: "anywhere", whiteSpace: "normal"
        });
        if (cell.merge === "continue" && merged.has(column)) {
          const start = merged.get(column);
          start.rowSpan++;
          td.hidden = true;
          td.style.backgroundColor = start.style.backgroundColor;
        } else {
          if (cell.merge === "restart") merged.set(column, td);
          else merged.delete(column);
          if (/^[0-9a-f]{6}$/i.test(cell.shade)) td.style.backgroundColor = "#" + cell.shade;
        }
        const innerPt = Math.max(1, cellPt - padding[1] - padding[3] - 1.5);
        for (const child of cell.content) td.append(renderBlock(child, loader, paragraphs, innerPt));
        column += cell.span;
      }
    }
    return table;
  }
  const node = element("div", "doc-paragraph");
  if (block.bottomBorder) node.style.borderBottom = "1pt solid #536b8a";
  if (block.index != null) {
    paragraphSources.set(node, block);
    node.dataset.para = block.index;
    (paragraphs[block.index] ??= []).push(node);
  }
  const p = block.style;
  const css = node.style;
  // Underline belongs to the run. CSS decorations on an ancestor cannot be unset by a child.
  fontStyle(node, { ...block.baseRPr, underline: false });
  css.lineHeight = bound(p.lineSpacing, 1.15, .65, 6);
  css.textAlign = { Center: "center", Justify: "justify", Right: "right" }[p.alignment] || "left";
  css.paddingTop = bound(p.beforePt, 0, 0, 144) + "pt";
  css.paddingBottom = bound(p.afterPt, 0, 0, 144) + "pt";
  css.marginLeft = bound(p.indentLeftCm, 0, 0, 12) + "cm";
  css.textIndent = (bound(p.firstLineIndentCm, 0, -5, 10) - bound(p.hangingIndentCm, 0, 0, 5)) + "cm";
  if (block.label) {
    const label = element("span", "doc-label");
    label.textContent = block.label + "  ";
    node.append(label);
  }
  for (const part of block.parts) {
    if (part.drawing) loader.append(node, part);
    else if (part.blocks) {
      const box = element("div", "doc-box");
      for (const child of part.blocks) box.append(draw(child));
      node.append(box);
    } else if (part.text || part.field) {
      const span = element("span");
      fontStyle(span, part.format);
      span.textContent = part.text;
      if (block.index != null) bindFormat(span, part);
      if (part.field) span.dataset.field = part.field;
      node.append(span);
    }
  }
  if (!node.hasChildNodes() || node.lastChild.classList?.contains("doc-label") || block.parts.at(-1)?.text === "\n") {
    node.append(element("br"));
  }
  return node;
}

// A single merged cell must not force an entire table onto one sheet.
// Keep rows connected by vertical merges together if they fit on a page.
function measureRows(table, limit) {
  const groups = [];
  let end = -1;
  for (const [index, row] of Array.from(table.rows).entries()) {
    if (index > end) groups.push({ rows: [], height: 0 });
    const group = groups.at(-1);
    group.rows.push(row);
    group.height += row.offsetHeight;
    end = Math.max(end, index);
    for (const cell of row.cells) end = Math.max(end, index + cell.rowSpan - 1);
  }
  for (const group of groups) {
    if (group.height <= limit || group.rows.length === 1) continue;
    // A merged region taller than a sheet needs its continuation cells on
    // later sheets. The underlying DOCX retains the original merged cells.
    for (const row of group.rows) {
      for (const cell of row.cells) {
        cell.hidden = false;
        cell.rowSpan = 1;
      }
    }
  }
  return groups;
}

function splitRowGroup(group, limit) {
  if (group.height <= limit) return [group];
  const slices = [];
  for (const row of group.rows) {
    if (row.offsetHeight <= limit) {
      slices.push({ rows: [row], height: row.offsetHeight });
      continue;
    }
    // Pack each column independently. Preserve the original nodes and their
    // paragraph indices for highlighting, even in a one-row, full-page table.
    const cells = Array.from(row.cells);
    const pieces = [];
    for (const [column, cell] of cells.entries()) {
      let part = 0, height = 0;
      const children = Array.from(cell.children);
      // A neighbouring column can stretch this cell far beyond its text.
      const style = getComputedStyle(cell);
      const overhead = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) +
        parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      for (const child of children) {
        const h = child.offsetHeight;
        if (height && height + h + overhead > limit) {
          part++;
          height = 0;
        }
        if (!pieces[part]) {
          const copy = row.cloneNode(false);
          for (const td of cells) copy.append(td.cloneNode(false));
          pieces.push({ rows: [copy], height: 0, moves: [] });
        }
        const piece = pieces[part];
        piece.moves.push([piece.rows[0].cells[column], child]);
        height += h;
        piece.height = Math.max(piece.height, height + overhead);
      }
    }
    for (const piece of pieces) {
      for (const [cell, child] of piece.moves) cell.append(child);
      slices.push({ rows: piece.rows, height: piece.height });
    }
    if (!pieces.length) slices.push({ rows: [row], height: row.offsetHeight });
  }
  return slices;
}

// A paragraph can span two pages. Both fragments refer back to the same audit
// index, while text outside the audit stays visible without an index.
function* pageBlocks(blocks) {
  let section = 0, startPage = false;
  for (const block of blocks) {
    if (block.kind === "table") {
      yield { block, section, startPage };
      startPage = false;
      continue;
    }
    startPage ||= block.style.pageBreakBefore;
    let parts = [], label = block.label;
    for (const item of block.parts) {
      if (!item.pageBreak) {
        parts.push(item);
        continue;
      }
      if (parts.length) yield { block: { ...block, parts, label }, section, startPage };
      parts = [];
      label = "";
      startPage = true;
    }
    if (parts.length || !block.parts.length) {
      yield { block: { ...block, parts, label }, section, startPage };
      startPage = false;
    }
    if (block.section) section++;
    startPage ||= block.breakAfter;
  }
}

// Measure at the DOCX paper width before moving nodes into sheets. Zoom and
// inspector filters therefore have no effect on the document's page breaks.
function paginate(paper, model, loader, paragraphs, usableHeight, availablePt) {
  const { blocks, sections, notes, bodyLinks } = documentFlow(model);
  const draw = block => renderBlock(block, loader, paragraphs, availablePt);
  const measure = element("div", "doc-sheet measuring");
  const entries = Array.from(pageBlocks(blocks));
  for (const entry of entries) {
    entry.node = draw(entry.block);
    measure.append(entry.node);
  }
  for (const note of notes) {
    const node = element("div", "doc-note");
    const id = element("sup");
    id.textContent = note.id;
    const content = element("div");
    for (const child of note.content) content.append(draw(child));
    node.append(id, content);
    measure.append(node);
    entries.push({ node, section: sections.length - 1 });
  }
  paper.replaceChildren(measure);
  for (const entry of entries) {
    entry.height = entry.node.offsetHeight;
    if (entry.block?.kind === "table" && entry.height > usableHeight) {
      entry.rows = measureRows(entry.node, usableHeight);
    }
  }
  // Only long tables need a second measurement. Keep ordinary rowspans on
  // one page, and split oversized cells at paragraph boundaries.
  for (const entry of entries) {
    if (entry.rows) entry.rows = entry.rows.flatMap(group => splitRowGroup(group, usableHeight));
  }
  const measured = entries.some(entry => entry.height > 0);
  measure.remove();
  const content = document.createDocumentFragment();
  const pages = [];
  let page, used = 0, lastSection;
  function addPage(section) {
    const settings = sections[section] || {};
    const number = pages.length + 1;
    const variant = lastSection !== section && settings.first ? "first" :
      settings.evenOdd && number % 2 === 0 ? "even" : "default";
    lastSection = section;
    page = element("article", "doc-sheet");
    page.setAttribute("aria-label", "Trang " + number);
    for (const area of ["header", "footer"]) {
      const running = element("div", "doc-" + area);
      for (const block of settings[area + variant] || []) running.append(draw(block));
      page.append(running);
    }
    pages.push(page);
    content.append(page);
    used = 0;
  }
  entries.forEach(({ node, section, height, startPage, block, rows }, i) => {
    const next = entries[i + 1];
    const keep = block?.style?.keepNext && next && !next.startPage ? next.height : 0;
    const needed = height + keep <= usableHeight ? height + keep : height;
    if (!page || startPage || (used && used + needed > usableHeight && height <= usableHeight)) addPage(section);
    if (rows?.length && height > usableHeight) {
      let table;
      for (const item of rows) {
        if (used && used + item.height > usableHeight) {
          addPage(section);
          table = null;
        }
        if (!table) {
          table = node.cloneNode(false);
          tableSources.set(table, tableSources.get(node));
          const cols = node.querySelector(":scope > colgroup");
          if (cols) table.append(cols.cloneNode(true));
          table.append(element("tbody"));
          page.lastElementChild.before(table);
        }
        table.lastElementChild.append(...item.rows);
        used += item.height;
      }
    } else {
      page.lastElementChild.before(node);
      used += height;
    }
  });
  if (!page) addPage(0);
  // Map after splitting tables. Use the first fragment so a paragraph that
  // starts on an excluded page stays protected even if it spans two sheets.
  const paragraphPages = new Map();
  pages.forEach((sheet, i) => {
    for (const node of sheet.querySelectorAll("[data-para]")) {
      if (node.closest("td[hidden]")) continue;
      const index = Number(node.dataset.para);
      if (!paragraphPages.has(index)) paragraphPages.set(index, i + 1);
    }
    for (const field of sheet.querySelectorAll("[data-field]")) {
      field.textContent = field.dataset.field === "PAGE" ? i + 1 : pages.length;
    }
  });
  paper.append(content);
  return { pages, bodyLinks, layout: measured ? { pageCount: pages.length, paragraphPages } : null };
}

function tableClipboardData(source, files) {
  // Render the source table again, without page splits, selection colors,
  // hidden merge placeholders or a dependency on the preview stylesheet.
  const table = renderBlock(source.block, imageLoader(files, true), [], source.availablePt);
  for (const node of table.querySelectorAll("td[hidden]")) node.remove();
  for (const p of table.querySelectorAll(".doc-paragraph")) {
    p.style.whiteSpace = "pre-wrap";
    p.style.overflowWrap = "anywhere";
    p.style.marginTop = p.style.marginBottom = "0";
    p.style.marginRight = "0";
  }
  for (const img of table.querySelectorAll("img")) {
    img.removeAttribute("loading");
    img.style.maxWidth = "100%";
    img.style.height = "auto";
  }
  for (const node of table.querySelectorAll("[data-para],[data-offset],[data-field],[class]")) {
    for (const key of ["data-para", "data-offset", "data-field", "class"]) node.removeAttribute(key);
  }
  const text = Array.from(table.rows, row => Array.from(row.cells, td =>
    Array.from(td.children, p => p.textContent).join(" ").trim()).join("\t")).join("\n");
  return { "text/html": table.outerHTML, "text/plain": text };
}

async function copyTable(source, files) {
  const data = tableClipboardData(source, files);
  if (navigator.clipboard?.write && globalThis.ClipboardItem) {
    const item = {};
    for (const [type, content] of Object.entries(data)) item[type] = new Blob([content], { type });
    await navigator.clipboard.write([new ClipboardItem(item)]);
    return;
  }
  // Older browsers expose rich copy only through a user-initiated copy event.
  let copied = false;
  function write(event) {
    if (!event.clipboardData) return;
    event.preventDefault();
    for (const [type, value] of Object.entries(data)) event.clipboardData.setData(type, value);
    copied = true;
  }
  document.addEventListener("copy", write, { once: true });
  try {
    if (!document.execCommand("copy") || !copied) throw new Error("Copy unavailable");
  } finally {
    document.removeEventListener("copy", write);
  }
}

export function mountPreview(root, onPick, notify, inspector) {
  const get = id => root.querySelector("#" + id);
  const viewport = get("docViewport");
  const paper = get("docPages");
  const pageInput = get("previewPage");
  let doc, loader, selected = null, pageWidth;
  let zoom = 0;
  let pages = [], previewLayout, bodyLinks;
  let paragraphs = [];
  let marked = new Set();
  const copyButton = get("btnCopyTable");
  let activeTable;
  function showTableButton(node) {
    const table = node?.closest("table");
    activeTable = table && tableSources.get(table);
    copyButton.hidden = !activeTable;
  }
  copyButton.onclick = async () => {
    if (!activeTable) return;
    copyButton.disabled = true;
    try {
      await copyTable(activeTable, doc._docxContext.files);
      notify("Đã sao chép toàn bộ bảng. Nhấn Ctrl+V để dán vào tài liệu khác.");
    } catch {
      notify("Không thể sao chép bảng. Kiểm tra quyền ghi vào bộ nhớ tạm hoặc chọn Tải DOCX.", "err");
    } finally {
      copyButton.disabled = false;
    }
  };

  function draw(model) {
    const reset = !doc || doc.title !== model.title;
    const rels = "word/_rels/document.xml.rels";
    const assetsChanged = doc?._docxContext.files.get(rels) !== model._docxContext.files.get(rels);
    doc = model;
    if (reset || assetsChanged) {
      loader?.release();
      loader = imageLoader(doc._docxContext.files);
    }
    const layout = doc.layout;
    pageWidth = bound(layout.pageWidthCm, 21, 10, 60);
    paper.style.setProperty("--page-width", pageWidth + "cm");
    const height = bound(layout.pageHeightCm, 29.7, 10, 80);
    paper.style.setProperty("--page-height", height + "cm");
    const [top, right, bottom, left] = ["Top", "Right", "Bottom", "Left"].map(side =>
      bound(layout["margin" + side + "Cm"], 2, 0, Math.min(pageWidth, height) / 3));
    const header = bound(layout.headerDistanceCm, top / 2, 0, top);
    const footer = bound(layout.footerDistanceCm, bottom / 2, 0, bottom);
    paper.style.setProperty("--margins", [header, right, footer, left].map(v => v + "cm").join(" "));
    paper.style.setProperty("--header-height", (top - header) + "cm");
    paper.style.setProperty("--footer-height", (bottom - footer) + "cm");
    const previousTop = viewport.scrollTop;
    const previousLeft = viewport.scrollLeft;
    paragraphs = [];
    // A collapsed pane reports zero height for every paragraph. Measure it
    // during this synchronous draw, then restore the pane before the next paint.
    const folded = root.classList.contains("folded");
    if (folded) root.classList.remove("folded");
    // CSS zoom rounds cell borders and line boxes. Measure at the same
    // scale on every redraw so zooming or undoing cannot move the cutoff.
    const previousZoom = paper.style.zoom;
    paper.style.zoom = "1";
    try {
      const result = paginate(paper, model, loader, paragraphs, (height - top - bottom) * pixelsPerCm,
        (pageWidth - left - right) * 72 / 2.54);
      pages = result.pages;
      bodyLinks = result.bodyLinks;
      previewLayout = result.layout;
      if (previewLayout) {
        previewLayout.overflow = pages.some(page => page.offsetHeight > Math.ceil(height * pixelsPerCm) + 1);
      }
    } finally {
      paper.style.zoom = previousZoom;
      if (folded) root.classList.add("folded");
    }
    pageInput.max = pages.length;
    get("previewPages").textContent = pages.length;
    resize();
    viewport.scrollTo(reset ? 0 : previousLeft, reset ? 0 : previousTop);
    if (reset) search.value = "";
    find(0, false);
    updatePage();
  }

  function resize() {
    if (!doc || !viewport.clientWidth) return;
    const fit = Math.min(1.2, (viewport.clientWidth - 32) / (pageWidth * pixelsPerCm));
    const scale = zoom || fit;
    const previous = Number(paper.style.zoom) || 1;
    const top = viewport.scrollTop;
    paper.style.zoom = scale;
    if (previous !== scale) viewport.scrollTop = top * scale / previous;
    get("zoomFit").textContent = Math.round(scale * 100) + "%";
    get("zoomOut").disabled = scale <= .25;
    get("zoomIn").disabled = scale >= 2;
    updatePage();
  }

  function updatePage() {
    if (!pages.length || document.activeElement === pageInput) return;
    const reference = viewport.getBoundingClientRect().top + viewport.clientHeight * .35;
    let low = 0, high = pages.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (pages[mid].getBoundingClientRect().top < reference) low = mid + 1;
      else high = mid;
    }
    pageInput.value = Math.max(1, low);
    get("prevPage").disabled = low <= 1;
    get("nextPage").disabled = low >= pages.length;
  }

  function reveal(node, center) {
    const view = viewport.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    const visible = box.top >= view.top + 10 && box.bottom <= view.bottom - 10;
    if (!visible || center) {
      const offset = Math.max(12, (viewport.clientHeight - box.height) * .36);
      viewport.scrollTop += box.top - view.top - offset;
    }
    if (box.left < view.left || box.left > view.right) viewport.scrollLeft += box.left - view.left - 24;
    updatePage();
  }

  function focus(index, scroll = true) {
    for (const node of paragraphs[selected] || []) node.classList.remove("selected");
    selected = index;
    const selectedNode = paragraphs[index]?.[0];
    showTableButton(selectedNode);
    for (const node of paragraphs[index] || []) node.classList.add("selected");
    get("previewPosition").textContent = selectedNode ? "Đoạn " + (index + 1) : "Tài liệu";
    if (scroll && selectedNode) {
      root.classList.remove("folded");
      get("togglePreview").setAttribute("aria-expanded", "true");
      resize();
      reveal(selectedNode, false);
    }
  }

  function mark(issues) {
    const indices = new Set(issues.map(i => i.paragraphIndex).filter(i => i != null));
    for (const index of marked) if (!indices.has(index)) {
      for (const node of paragraphs[index] || []) {
        node.classList.remove("flagged");
        node.removeAttribute("tabindex");
        node.removeAttribute("role");
      }
    }
    for (const index of indices) if (!marked.has(index)) {
      for (const node of paragraphs[index] || []) {
        node.classList.add("flagged");
        if (!paper.isContentEditable || onStart) {
          node.tabIndex = 0;
          node.setAttribute("role", "button");
        }
      }
    }
    marked = indices;
  }

  let onStart = null;
  function chooseStart(handler) {
    if (handler === onStart) return;
    onStart = handler;
    root.classList.toggle("choosing-start", !!handler);
    if (handler) {
      root.classList.remove("folded");
      syncTools();
      resize();
    }
    for (const node of paper.querySelectorAll(".doc-paragraph[data-para]")) {
      if (handler) {
        node.tabIndex = 0;
        node.setAttribute("role", "button");
      } else if (!node.classList.contains("flagged")) {
        node.removeAttribute("tabindex");
        node.removeAttribute("role");
      }
    }
  }

  function pick(event) {
    const selection = window.getSelection();
    if (!selection.isCollapsed) {
      if (!onStart && selection.containsNode(event.target, true)) return;
      selection.removeAllRanges();
    }
    const node = event.target.closest(".doc-paragraph");
    if (node?.dataset.para == null) {
      if (!onStart) {
        onPick(null, false);
        showTableButton(event.target);
      }
      return;
    }
    const index = Number(node.dataset.para);
    if (onStart) return onStart(index);
    onPick(index, node.classList.contains("flagged") && !document.body.classList.contains("reading"));
  }

  const search = get("docFind");
  const readingButton = document.getElementById("readingMode");
  let results = [], current = -1, auditScroll = 0;
  function find(step = 0, scroll = true) {
    results[current]?.classList.remove("found");
    if (step === 0) {
      const term = search.value.trim().toLocaleLowerCase("vi").normalize();
      // Group inline runs so a word interrupted by a style change still matches.
      results = term ? Array.from(paper.querySelectorAll(".doc-paragraph")).filter(node => {
        const source = Array.from(node.childNodes, child =>
          child.nodeType === Node.TEXT_NODE || child.tagName === "SPAN" ? child.textContent : "").join("");
        return source.toLocaleLowerCase("vi").normalize().includes(term);
      }) : [];
      current = 0;
    } else if (results.length) current = (current + step + results.length) % results.length;
    const hit = results[current];
    get("docFindCount").textContent = hit ? (current + 1) + "/" + results.length : search.value.trim() ? "0" : "";
    get("docFindPrev").disabled = get("docFindNext").disabled = results.length < 2;
    if (hit) {
      hit.classList.add("found");
      if (scroll) reveal(hit, true);
    }
  }
  search.oninput = () => find();
  search.onkeydown = event => {
    if (event.key === "Enter") find(event.shiftKey ? -1 : 1);
    if (event.key === "Escape") { search.value = ""; find(); }
  };
  get("docFindPrev").onclick = () => find(-1);
  get("docFindNext").onclick = () => find(1);
  get("showMarks").onchange = event => root.classList.toggle("show-marks", event.target.checked);
  readingButton.onclick = () => {
    if (!document.body.classList.contains("reading")) auditScroll = inspector.scrollTop;
    const reading = document.body.classList.toggle("reading");
    readingButton.setAttribute("aria-pressed", String(reading));
    readingButton.title = reading ? "Hiện bảng kiểm tra" : "Chỉ tài liệu";
    readingButton.querySelector("span").textContent = reading ? "Hiện kiểm tra" : "Chỉ tài liệu";
    root.classList.remove("folded");
    syncTools();
    resize();
    if (!reading) inspector.scrollTop = auditScroll;
  };

  function adjustZoom(amount) {
    const previous = Number(paper.style.zoom) || 1;
    const y = viewport.scrollTop + viewport.clientHeight / 2;
    zoom = amount ? Math.min(2, Math.max(.25, previous + amount)) : 0;
    resize();
    viewport.scrollTop = y * (Number(paper.style.zoom) / previous) - viewport.clientHeight / 2;
  }

  get("zoomFit").onclick = () => adjustZoom(0);
  get("zoomOut").onclick = () => adjustZoom(-.1);
  get("zoomIn").onclick = () => adjustZoom(.1);
  const compact = matchMedia("(max-width: 830px)");
  const syncTools = () => {
    get("togglePreview").disabled = !compact.matches || document.body.classList.contains("reading");
    get("togglePreview").title = compact.matches ? "Ẩn hoặc hiện bản xem trước" : "Vị trí trong tài liệu";
    if (!compact.matches) root.classList.remove("folded");
    get("togglePreview").setAttribute("aria-expanded", String(!root.classList.contains("folded")));
  };
  compact.addEventListener("change", syncTools);
  syncTools();
  get("togglePreview").onclick = () => {
    const folded = root.classList.toggle("folded");
    get("togglePreview").setAttribute("aria-expanded", String(!folded));
    if (!folded) resize();
  };
  function goToPage(requested) {
    const number = Math.min(pages.length, Math.max(1, Math.trunc(requested || 1)));
    pageInput.value = number;
    const top = pages[number - 1].getBoundingClientRect().top;
    viewport.scrollTop += top - viewport.getBoundingClientRect().top - 10;
    get("prevPage").disabled = number <= 1;
    get("nextPage").disabled = number >= pages.length;
  }
  get("prevPage").onclick = () => goToPage(pageInput.valueAsNumber - 1);
  get("nextPage").onclick = () => goToPage(pageInput.valueAsNumber + 1);
  pageInput.onchange = () => goToPage(pageInput.valueAsNumber);
  pageInput.onkeydown = event => { if (event.key === "Enter") pageInput.blur(); };
  viewport.addEventListener("scroll", updatePage, { passive: true });
  paper.onclick = pick;
  document.addEventListener("selectionchange", () => {
    const selection = window.getSelection();
    if (!selection.rangeCount || selection.isCollapsed) return;
    const node = selection.getRangeAt(0).commonAncestorContainer;
    if (paper.contains(node)) {
      // The formatting controls clear their paragraph selection on this event.
      queueMicrotask(() => showTableButton(node.nodeType === Node.TEXT_NODE ? node.parentElement : node));
    }
  });
  paper.onkeydown = event => {
    if (paper.isContentEditable && !onStart) return;
    if ((event.key === "Enter" || event.key === " ") && !document.body.classList.contains("reading")) {
      event.preventDefault();
      pick(event);
    }
  };
  new ResizeObserver(resize).observe(viewport);

  function refreshParagraph(index) {
    const node = paragraphs[index]?.[0];
    const block = paragraphSources.get(node);
    if (!block) return;
    const p = doc.paragraphs[index];
    const parts = paragraphParts(p._pNode, block.baseRPr, doc._docxContext.styleContext, true, bodyLinks);
    // The same block backs the table clipboard, including on split sheets.
    block.parts = parts.filter(part => !part.pageBreak);
    const updated = renderBlock(block, loader, [], pageWidth * 72 / 2.54);
    node.replaceChildren(...updated.childNodes);
    return node;
  }

  return {
    focus,
    mark,
    refreshParagraph,
    snapshotView() {
      return {
        top: viewport.scrollTop, left: viewport.scrollLeft, zoom, search: search.value, current,
        marks: get("showMarks").checked, folded: root.classList.contains("folded"),
        reading: document.body.classList.contains("reading"), auditScroll
      };
    },
    restoreView(view) {
      zoom = view.zoom;
      get("showMarks").checked = view.marks;
      root.classList.toggle("show-marks", view.marks);
      if (view.reading) {
        readingButton.click();
        auditScroll = view.auditScroll;
      }
      search.value = view.search;
      find(0, false);
      if (view.current > 0) find(view.current, false);
      resize();
      viewport.scrollTo(view.left, view.top);
      updatePage();
      if (view.folded && compact.matches) get("togglePreview").click();
    },
    nodeAt(index) { return paragraphs[index]?.[0]; },
    chooseStart,
    render(model, reset = false, force = false) {
      if (reset) {
        selected = null;
        zoom = 0;
        doc = null;
        root.hidden = false;
        root.classList.remove("folded");
        syncTools();
        document.body.classList.add("with-document");
      }
      if (force || model !== doc) {
        draw(model);
        marked = new Set();
        focus(selected, false);
      }
      return previewLayout;
    }
  };
}
