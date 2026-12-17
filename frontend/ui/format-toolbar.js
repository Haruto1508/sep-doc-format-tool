// Bind visible text to the source w:t positions, not to generated labels,
// page numbers, or repeated header/footer content.
const formats = new WeakMap();
export function bindFormat(span, part) {
  if (part.offset == null || !part.text) return;
  span.dataset.offset = part.offset;
  formats.set(span, part.format);
}

const defaultFonts = ["Times New Roman", "Arial", "Calibri", "Aptos", "Cambria", "Georgia", "Verdana",
  "Tahoma", "Segoe UI", "Roboto", "Courier New", "Consolas", "Cambria Math"];
const $ = id => document.getElementById(id);
const shared = (items, key) => items.every(item => item[key] === items[0]?.[key]) ? items[0]?.[key] : null;

export function mountFormatToolbar(apply, clearParagraph, setTypingStyle) {
  const bar = $("formatBar"), paper = $("docPages");
  const font = $("fmtFont"), size = $("fmtSize"), color = $("fmtColor"), spacing = $("fmtSpacing");
  const toggles = bar.querySelectorAll("[data-format]");
  const alignment = bar.querySelectorAll("[data-align]");
  const lists = bar.querySelectorAll("[data-list]");
  const spans = new Map();
  let model, allowed, target = new Map(), textSelection = false;
  let currentSize, currentFormat = [], selectedNodes = [], caret = null;

  function indexText() {
    spans.clear();
    const fonts = new Set(defaultFonts);
    for (const span of paper.querySelectorAll("span[data-offset]")) {
      const paragraph = span.closest(".doc-paragraph");
      if (paragraph?.dataset.para == null || span.closest("td[hidden]")) continue;
      const index = Number(paragraph.dataset.para);
      if (!spans.has(index)) spans.set(index, []);
      spans.get(index).push(span);
      const name = formats.get(span).font;
      if (name) fonts.add(name);
    }
    font.replaceChildren(new Option("Phông chữ", ""));
    for (const name of fonts) font.add(new Option(name, name));
  }

  function render() {
    const indices = [...target.keys()];
    const paragraphs = indices.map(index => model.paragraphs[index]);
    const skipped = indices.some(index => !allowed.has(index));
    const disabled = !indices.length || skipped;
    currentFormat = [];
    for (const node of selectedNodes) node.classList.remove("format-target");
    selectedNodes = [];
    const highlight = globalThis.Highlight && new Highlight();
    for (const [index, ranges] of target) {
      for (const span of spans.get(index) || []) {
        const base = Number(span.dataset.offset);
        const length = span.textContent.length;
        if (!ranges) {
          currentFormat.push(formats.get(span));
          const node = span.closest(".doc-paragraph");
          if (selectedNodes.at(-1) !== node) selectedNodes.push(node);
          continue;
        }
        for (const range of ranges) {
          const start = Math.max(range.start - base, 0);
          const end = Math.min(range.end - base, length);
          if (end <= start) continue;
          currentFormat.push(formats.get(span));
          if (highlight) {
            const region = new Range();
            region.setStart(span.firstChild, start);
            region.setEnd(span.firstChild, end);
            highlight.add(region);
          }
        }
      }
    }
    if (caret && !textSelection) {
      selectedNodes = [];
      const span = caret.span;
      currentFormat = [{ ...(formats.get(span) || paragraphs[0]), ...caret.style }];
    }
    for (const node of selectedNodes) node.classList.add("format-target");
    if (highlight) CSS.highlights.set("docformat-text", highlight);

    const noText = disabled || !currentFormat.length;
    const selection = indices.length ? (textSelection ? "Đang chọn chữ" : "Đoạn " + (indices[0] + 1)) : "";
    const message = skipped ? "Đoạn thuộc phần đã bỏ qua" :
      textSelection ? "Đã chọn chữ trong " + indices.length + " đoạn" :
      caret ? "Gõ để sửa · Enter để thêm đoạn" :
      selection ? "Định dạng cả đoạn" : "Bấm vào văn bản để sửa hoặc bôi đen để định dạng";
    $("formatHint").textContent = bar.inert ? "Bật Chỉnh sửa để nhập và định dạng chữ" : message;
    bar.title = message;
    $("previewPosition").textContent = skipped ? "Đã bỏ qua" : textSelection ? "Vùng chọn" : selection || "Chọn đoạn";
    const displayParagraphs = indices.length ? paragraphs : [model.paragraphs.find(p => p.text?.trim()) || {}];
    const values = indices.length ? currentFormat : displayParagraphs;
    const family = shared(values, "font");
    font.options[0].textContent = currentFormat.length && !family ? "Nhiều phông" : "Phông chữ";
    font.value = family || "";
    currentSize = shared(values, "sizePt");
    size.value = currentSize ?? "";
    const hex = shared(values, "color");
    color.value = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#000000";
    $("fmtColorButton").style.setProperty("--ink-color", hex || "linear-gradient(90deg,#da4646,#429365,#3473cb)");
    $("fmtColorButton").title = hex ? "Màu chữ " + hex : "Chọn màu chữ";
    for (const button of toggles) {
      const value = shared(values, button.dataset.format);
      button.setAttribute("aria-pressed", value === null ? "mixed" : String(!!value));
      button.disabled = noText;
    }
    font.disabled = size.disabled = color.disabled = noText;
    $("fmtSmaller").disabled = noText || !currentSize || currentSize <= 1;
    $("fmtLarger").disabled = noText || !currentSize || currentSize >= 144;
    const align = shared(displayParagraphs, "alignment");
    const list = shared(displayParagraphs, "listType");
    for (const button of lists) {
      button.disabled = disabled;
      button.setAttribute("aria-pressed", String(list === button.dataset.list));
    }
    for (const button of alignment) {
      button.disabled = disabled;
      button.setAttribute("aria-pressed", String(align === button.dataset.align));
    }
    const line = shared(displayParagraphs, "lineSpacing");
    const lines = new Set([1, 1.15, 1.25, 1.5, 2, 2.5, 3]);
    if (line) lines.add(line);
    spacing.replaceChildren(new Option("—", ""));
    for (const value of [...lines].sort((a, b) => a - b)) spacing.add(new Option(value, value));
    spacing.value = line ?? "";
    spacing.disabled = disabled;
    const paragraphStyle = shared(displayParagraphs, "namedStyleType");
    $("fmtStyle").value = paragraphStyle || "";
    $("fmtStyle").disabled = disabled;
    for (const button of bar.querySelectorAll("[data-style]")) {
      button.disabled = disabled;
      button.setAttribute("aria-pressed", String(paragraphStyle === button.dataset.style));
    }
    $("lessIndent").disabled = $("moreIndent").disabled = disabled;
  }

  function change(patch, paragraphStyle = false) {
    if (bar.inert || !target.size || [...target.keys()].some(index => !allowed.has(index))) return;
    if (caret && !paragraphStyle) return setTypingStyle(patch);
    const actions = [];
    for (const [paragraphIndex, ranges] of target) {
      if (paragraphStyle) {
        actions.push({ type: "updateParagraphStyle", paragraphIndex, ...patch });
        continue;
      }
      const pieces = ranges || (spans.get(paragraphIndex) || []).map(span => {
        const start = Number(span.dataset.offset);
        return { start, end: start + span.textContent.length };
      });
      // A paragraph can have thousands of adjacent runs. Combine contiguous
      // ranges but never include a hidden or generated part between them.
      const merged = [];
      for (const { start, end } of pieces) {
        if (merged.at(-1)?.end === start) merged.at(-1).end = end;
        else merged.push({ start, end });
      }
      if (merged.length) actions.push({ type: "formatTextRanges", paragraphIndex, ranges: merged, ...patch });
    }
    if (actions.length) apply(actions);
  }

  function selectText() {
    if (!model || $("docPreview").classList.contains("choosing-start")) return;
    const selection = window.getSelection();
    if (!selection.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    const container = range.commonAncestorContainer;
    if (!paper.contains(container)) return;
    const selected = new Map();
    const paragraph = (container.nodeType === Node.TEXT_NODE ? container.parentElement : container)
      .closest(".doc-paragraph[data-para]");
    const location = Number(paragraph?.dataset.para);
    const candidates = spans.has(location) ? [[location, spans.get(location)]] : spans;
    for (const [index, nodes] of candidates) {
      for (const span of nodes) {
        const node = span.firstChild;
        if (node?.nodeType !== Node.TEXT_NODE || !range.intersectsNode(node)) continue;
        const offset = Number(span.dataset.offset);
        const start = offset + (node === range.startContainer ? range.startOffset : 0);
        const end = offset + (node === range.endContainer ? range.endOffset : node.length);
        if (start >= end) continue;
        if (!selected.has(index)) selected.set(index, []);
        selected.get(index).push({ start, end });
      }
    }
    clearParagraph();
    caret = null;
    target = selected;
    textSelection = !!target.size;
    render();
  }
  document.addEventListener("selectionchange", selectText);
  for (const button of toggles) button.onclick = () => {
    change({ [button.dataset.format]: button.getAttribute("aria-pressed") !== "true" });
  };
  for (const button of alignment) button.onclick = () => change({ alignment: button.dataset.align }, true);
  for (const button of lists) button.onclick = () => {
    change({ listKind: button.getAttribute("aria-pressed") === "true" ? "none" : button.dataset.list }, true);
  };
  font.onchange = () => font.value ? change({ font: font.value }) : render();
  size.onchange = () => {
    if (!size.value || !size.reportValidity()) { size.value = currentSize ?? ""; return; }
    change({ sizePt: size.valueAsNumber });
  };
  size.onkeydown = event => {
    if (event.key === "Escape") size.value = currentSize ?? "";
    if (event.key === "Escape" || event.key === "Enter") size.blur();
  };
  $("fmtSmaller").onclick = () => change({ sizePt: Math.max(1, currentSize - 1) });
  $("fmtLarger").onclick = () => change({ sizePt: Math.min(144, currentSize + 1) });
  color.oninput = () => $("fmtColorButton").style.setProperty("--ink-color", color.value);
  color.onchange = () => change({ color: color.value.toUpperCase() });
  spacing.onchange = () => spacing.value ? change({ lineSpacing: Number(spacing.value) }, true) : render();
  for (const button of bar.querySelectorAll("[data-style]")) {
    button.onclick = () => change({ namedStyleType: button.dataset.style }, true);
  }
  $("fmtStyle").onchange = event => {
    if (event.target.value) change({ namedStyleType: event.target.value }, true);
  };
  for (const [id, step] of [["lessIndent", -0.5], ["moreIndent", 0.5]]) {
    $(id).onclick = () => {
      if (bar.inert || !target.size || [...target.keys()].some(index => !allowed.has(index))) return;
      apply([...target.keys()].map(paragraphIndex => ({
        type: "updateParagraphStyle", paragraphIndex,
        indentLeftCm: Math.min(12, Math.max(0, (model.paragraphs[paragraphIndex].indentLeftCm || 0) + step))
      })));
    };
  }
  document.addEventListener("keydown", event => {
    if (bar.inert || !target.size || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey ||
        event.target.closest("input, select, textarea")) return;
    const key = { b: "bold", i: "italic", u: "underline" }[event.key.toLowerCase()];
    if (!key) return;
    const button = bar.querySelector('[data-format="' + key + '"]');
    if (!button.disabled) { event.preventDefault(); button.click(); }
  });

  return {
    sync(next, paragraphs, reset) {
      if (reset || [...target.keys()].some(index => !next.paragraphs[index]) || (textSelection && [...target.keys()].some(index =>
        model.paragraphs[index]?.text !== next.paragraphs[index]?.text))) {
        caret = null;
        target.clear();
        textSelection = false;
      }
      if (model !== next || reset) {
        model = next;
        indexText();
      }
      allowed = new Set(paragraphs.map(p => p.index));
      render();
    },
    refresh(index, paragraph) {
      spans.set(index, Array.from(paragraph.querySelectorAll("span[data-offset]")));
    },
    select(index, position = null) {
      caret = position;
      textSelection = false;
      target = index == null ? new Map() : new Map([[index, null]]);
      if (model) render();
    },
    get hasRange() { return textSelection; }
  };
}
