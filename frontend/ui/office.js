import { mountLibrary } from "./library.js";
import { supportsTyping } from "../core/text-edit.js";

const $ = id => document.getElementById(id);
const icons = {
  page:["Ngắt trang","M4 9V3h16v6M4 15v6h16v-6M2 12h3m3 0h3m3 0h3m3 0h2"],
  table:["Bảng","M3 4h18v16H3zM3 9h18M3 14h18M9 9v11m6-11v11"],
  picture:["Hình ảnh","M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8a1.5 1.5 0 1 0 0 .1"],
  line:["Đường kẻ","M3 6h16M3 9h11M3 14h18M3 19h16"],
  date:["Ngày tháng","M3 5h18v16H3zM3 10h18M8 3v4m8-4v4M8 15h2m4 0h2"],
  time:["Giờ","M12 2a10 10 0 1 1-.1 0M12 6v6l4 2"],
  symbols:["Ký hiệu","M3 17v3h6v-3a7.5 7.5 0 1 1 6 0v3h6v-3"],
  margins:["Lề trang","M4 2h16v20H4zM8 6h8v12H8z"],
  portrait:["Trang dọc","M5 2h14v20H5zM8 7h8M8 11h8M8 15h4"],
  landscape:["Trang ngang","M2 5h20v14H2zM6 9h12M6 13h7"],
  a4:["A4","M5 2h14v20H5zM8 15l2-6 2 6m-3-2h2m5 2V9l-3 4h4"],
  letter:["Letter","M4 3h16v18H4zM8 8h8M8 12h8M8 16h4"],
  spacing:["Giãn đoạn","M5 3v18M2 6l3-3 3 3M2 18l3 3 3-3M12 5h10M12 12h10M12 19h10"],
  scan:["Kiểm tra","M3 5h12M3 10h9M3 15h5m2 1 4 4 8-10"],
  repair:["Sửa tự động","M4 21 17 8l-3-3L1 18zM5 14l3 3M19 13v6m-3-3h6M5 2v6M2 5h6"],
  marks:["Dấu lỗi","M4 20V3m0 2q4-3 8 0t8 0v10q-4 3-8 0t-8 0"],
  rules:["Cấu hình đề","M3 6h5m4 0h9M3 18h11m4 0h3M8 4h4v4H8zM14 16h4v4h-4z"],
  outline:["Cấu trúc","M4 4h6v5H4zM7 9v10h6m-6-6h6M13 11h8v4h-8zM13 17h8v4h-8z"],
  report:["Xuất báo cáo","M13 2H4v20h16V9M13 2v7h7zM8 18v-4m4 4v-6m4 6v-2"],
  toggleEdit:["Xem / Sửa","M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4"],
  inspector:["Bảng kiểm tra","M2 4h20v16H2zM14 4v16M17 8h2m-2 4h2"],
  out:["Thu nhỏ","M10 3a7 7 0 1 0 .1 0M15 15l6 6M7 10h6"],
  in:["Phóng to","M10 3a7 7 0 1 0 .1 0M15 15l6 6M7 10h6M10 7v6"],
  fit:["Vừa trang","M4 4v16M20 4v16M7 12h10m-3-3 3 3-3 3m-4-6-3 3 3 3"],
  previous:["Trang trước","M12 21V3m-7 7 7-7 7 7"],
  next:["Trang sau","M12 3v18m-7-7 7 7 7-7"],
  find:["Tìm kiếm","M10 3a7 7 0 1 0 .1 0M15 15l6 6"],
  replace:["Thay thế","M3 7h16l-4-4m6 14H5l4 4M6 13l2-5 2 5M14 11h2a2 2 0 0 1 0 4h-2z"]
};

function buildTools() {
  for (const section of document.querySelectorAll("[data-tools]")) {
    for (const id of section.dataset.tools.split(" ")) {
      const [label, path] = icons[id];
      const button = document.createElement("button");
      button.dataset.command = id;
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
      button.append(label);
      section.append(button);
    }
  }
  const measure = () => {
    document.body.style.setProperty("--mast", $("officeHead").offsetHeight + "px");
  };
  new ResizeObserver(measure).observe($("officeHead"));
  measure();
}

function tab(name) {
  for (const item of document.querySelectorAll("[data-ribbon]")) {
    item.setAttribute("aria-pressed", String(item.dataset.ribbon === name));
  }
  for (const pane of document.querySelectorAll("[data-pane]")) pane.hidden = pane.dataset.pane !== name;
  $("officeRibbon").scrollLeft = 0;
}

function input(name, label, value, min, max, step = 1) {
  const el = document.createElement("label");
  const field = document.createElement("input");
  field.name = name;
  if (min != null) Object.assign(field, { type: "number", required: true, min, max, step });
  field.value = value;
  el.append(label, field);
  $("toolFields").append(el);
  return field;
}

function promptTool(id, fields, apply, hint = "") {
  const dialog = $("toolDialog");
  $("toolTitle").textContent = icons[id][0];
  $("toolApply").textContent = ["table", "symbols"].includes(id) ? "Chèn" : id === "replace" ? "Thay tất cả" : "Áp dụng";
  $("toolFields").replaceChildren();
  $("toolFields").dataset.tool = id;
  $("toolMessage").textContent = hint;
  fields();
  $("toolForm").onsubmit = event => {
    event.preventDefault();
    try {
      const data = Object.fromEntries(new FormData(event.target));
      const execute = apply(data);
      dialog.close();
      execute();
    } catch (err) {
      $("toolMessage").textContent = err.message;
    }
  };
  dialog.showModal();
  dialog.querySelector("input")?.select();
}

// Replace literal matches against original UTF-16 offsets. Skip fields,
// protected objects, links and text outside the current scan.
export function replacements(audit, find, replacement, scope = {}) {
  if (!find || find === replacement) return [];
  const actions = [];
  for (const p of audit.classifiedParagraphs) {
    if (scope.scope === "section" && (p.index < scope.sectionStartIndex || p.index > scope.sectionEndIndex)) continue;
    if (!p.text.includes(find) || p.hasImage || p.hasEquation || p.hasHyperlink || !supportsTyping(p)) continue;
    const edits = [];
    for (let start = p.text.indexOf(find); start !== -1; start = p.text.indexOf(find, start + find.length)) {
      edits.push({ start, end: start + find.length, text: replacement });
    }
    actions.push({ type: "replaceText", paragraphIndex: p.index, find: p.text,
      replace: p.text.split(find).join(replacement), edits: edits.reverse() });
  }
  return actions;
}

async function readPicture(file) {
  if (!file || file.size > 20 * 1024 * 1024) throw new Error("Hãy chọn ảnh PNG hoặc JPEG đến 20 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const png = [137,80,78,71,13,10,26,10].every((n,i) => n === bytes[i]);
  if (!png && !(bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)) throw new Error("Chỉ hỗ trợ ảnh PNG hoặc JPEG.");
  const image = await createImageBitmap(file);
  const { width, height } = image;
  image.close();
  return { kind: "picture", bytes, width, height, extension: png ? "png" : "jpg" };
}

export function mountOffice(context) {
  const { state, textEditor, preview, openTab, showBanner, withBusy, auditCurrent,
    applyFormatting, selectParagraph, currentIndex } = context;
  const library = mountLibrary(context);
  const click = id => $(id).click();
  const editing = () => $("editMode").getAttribute("aria-pressed") === "true";
  const isReading = () => document.body.classList.contains("reading");
  const clicked = {
    toggleEdit: "editMode", inspector: "readingMode", out: "zoomOut", in: "zoomIn", fit: "zoomFit",
    previous: "prevPage", next: "nextPage", marks: "showMarks", report: "btnExportReportMd"
  };

  function location() {
    if (!editing()) click("editMode");
    if (!$("chooseStartHint").hidden) click("btnChooseStart");
    const range = textEditor.snapshot();
    if (range && preview.nodeAt(range.start.index)?.hasAttribute("data-write")) return range;
    const index = currentIndex() ?? state.auditResult.firstCheckedIndex ??
      state.auditResult.classifiedParagraphs[0]?.index;
    if (index == null || !preview.nodeAt(index)?.hasAttribute("data-write")) {
      throw new Error("Hãy đặt con trỏ trong đoạn có thể chỉnh sửa.");
    }
    const caret = { index, offset: state.file.model.paragraphs[index].text.length };
    return { start: caret, end: caret };
  }

  async function block(range, options) {
    let focus;
    await withBusy(async () => {
      const change = await state.file.insert(range.start, options);
      textEditor.adjust(change);
      textEditor.reset();
      await auditCurrent(false, true);
      focus = change.focus;
    });
    if (focus) {
      selectParagraph(focus.index);
      textEditor.restore({ start: focus, end: focus });
    }
  }

  function showInspector(name) {
    if (isReading()) click("readingMode");
    openTab(name);
  }

  function layout(id) {
    const page = state.file.model.layout;
    const landscape = page.orientation === "Landscape";
    const apply = patch => applyFormatting([{ type: "updatePageLayout", ...patch }]);
    if (id === "margins") {
      return promptTool(id, () => {
        input("marginTopCm", "Trên (cm)", page.marginTopCm ?? 2, 0, 20, 0.01);
        input("marginBottomCm", "Dưới (cm)", page.marginBottomCm ?? 2, 0, 20, 0.01);
        input("marginLeftCm", "Trái (cm)", page.marginLeftCm ?? 3, 0, 20, 0.01);
        input("marginRightCm", "Phải (cm)", page.marginRightCm ?? 2, 0, 20, 0.01);
      }, data => {
        const values = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, Number(value)]));
        if (values.marginLeftCm + values.marginRightCm >= (page.pageWidthCm || 21) ||
            values.marginTopCm + values.marginBottomCm >= (page.pageHeightCm || 29.7)) throw new Error("Tổng lề vượt quá khổ giấy.");
        return () => apply(values);
      }, "Thay đổi lề của phần cuối tài liệu.");
    }
    let width = page.pageWidthCm || 21, height = page.pageHeightCm || 29.7;
    if (id === "a4") [width, height] = [21, 29.7];
    if (id === "letter") [width, height] = [21.59, 27.94];
    const horizontal = id === "landscape" || (id !== "portrait" && landscape);
    if ((width > height) !== horizontal) [width, height] = [height, width];
    apply({ paperWidthCm: width, paperHeightCm: height });
  }

  async function command(id) {
    if (state.busy) return;
    if (["new","open","file","save","close","settings","rules","guide"].includes(id)) return library.command(id);
    if (!state.file) return;
    if (clicked[id]) return click(clicked[id]);
    if (id === "find") { $("docFind").focus(); $("docFind").select(); return; }
    if (id === "outline") return showInspector("outline");
    if (id === "scan" || id === "repair") {
      showInspector("audit");
      if (id === "repair" && $("btnFixAll").hidden && !state.file.pending) {
        return showBanner("Không có lỗi nào có thể tự sửa trong bộ lọc hiện tại.", "info");
      }
      return click(id === "scan" ? "btnRescan" : "btnFixAll");
    }
    if (!editing()) click("editMode");
    if (["margins", "portrait", "landscape", "a4", "letter"].includes(id)) return layout(id);
    if (id === "replace") {
      if (state.file.pending) await auditCurrent();
      return promptTool(id, () => {
        input("find", "Tìm nội dung", $("docFind").value).required = true;
        input("replace", "Thay bằng", "");
      }, data => {
        const actions = replacements(state.auditResult, data.find, data.replace, state.scan);
        if (!actions.length) throw new Error("Không có nội dung phù hợp để thay.");
        return () => applyFormatting(actions);
      }, "Phân biệt chữ hoa và thường. Bỏ qua đoạn chỉ đọc, liên kết, hình và công thức. Ctrl+Z để hoàn tác.");
    }
    const range = location();
    const insert = value => textEditor.insert(range, [value]);
    if (id === "date") return insert(new Date().toLocaleDateString("vi-VN"));
    if (id === "time") return insert(new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }));
    if (id === "symbols") {
      return promptTool(id, () => {
        const field = input("value", "Ký hiệu cần chèn", "✓");
        field.required = true;
        const choices = document.createElement("div");
        choices.className = "symbol-grid";
        for (const sign of "✓✗•→←↑↓±×÷≠≤≥∞≈°π∑√ΩαβΔ©®™²³") {
          const button = document.createElement("button");
          button.type = "button";
          button.textContent = sign;
          button.onclick = () => { field.value = sign; };
          choices.append(button);
        }
        $("toolFields").append(choices);
      }, data => () => insert(data.value));
    }
    if (id === "spacing") {
      const p = state.file.model.paragraphs[range.start.index];
      return promptTool(id, () => {
        input("before", "Trước đoạn (pt)", p.beforePt ?? 0, 0, 500, 0.05);
        input("after", "Sau đoạn (pt)", p.afterPt ?? 0, 0, 500, 0.05);
      }, values => () => {
        const actions = [];
        for (let index = range.start.index; index <= range.end.index; index++) {
          if (preview.nodeAt(index)?.hasAttribute("data-write")) actions.push({ type:"updateParagraphStyle",
            paragraphIndex: index, beforePt:Number(values.before), afterPt:Number(values.after) });
        }
        if (actions.length) applyFormatting(actions);
      });
    }
    if (id === "table") {
      return promptTool(id, () => {
        input("columns", "Số cột", 3, 1, 12);
        input("rows", "Số hàng", 3, 1, 50);
      }, values => () => block(range, { kind: "table", rows: Number(values.rows), columns: Number(values.columns) }),
      "Hàng đầu là tiêu đề. Dùng Tab để chuyển sang ô tiếp theo.");
    }
    if (id === "picture") {
      const picker = $("pictureFile");
      picker.value = "";
      const file = state.file;
      picker.onchange = async () => {
        if (!picker.files.length) return;
        try {
          const picture = await readPicture(picker.files[0]);
          if (state.file === file) await block(range, picture);
        } catch (e) { showBanner(e.message, "err"); }
      };
      picker.click();
      return;
    }
    if (id === "page" || id === "line") return block(range, { kind: id });
  }

  function run(id) {
    command(id).catch(e => showBanner(e.message, "err"));
  }

  function status() {
    const count = state.file.model.paragraphs.reduce((n, p) => n + (p.text.match(/\S+/g)?.length || 0), 0);
    $("wordCount").textContent = count.toLocaleString("vi-VN") + " từ";
  }

  buildTools();
  for (const button of document.querySelectorAll("[data-command]")) button.onclick = () => run(button.dataset.command);
  for (const button of document.querySelectorAll("[data-ribbon]")) {
    button.onclick = () => {
      if (!state.file) return openTab("audit");
      const name = button.dataset.ribbon;
      if (["home","insert","layout"].includes(name) && !editing()) click("editMode");
      tab(name);
    };
  }
  for (const button of document.querySelectorAll("[data-close]")) button.onclick = () => button.closest("dialog").close();
  $("editMode").addEventListener("click", () => tab(editing() ? "home" : "view"));
  document.addEventListener("keydown", event => {
    if (event.isComposing || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey) ||
        document.querySelector("dialog[open]")) return;
    const id = { n:"new", o:"open", h:"replace", enter:"page", f:"find" }[event.key.toLowerCase()];
    if (!id || (!state.file && !["open","new"].includes(id))) return;
    event.preventDefault();
    run(id);
  });
  return {
    init: library.init, open: library.open, status,
    onOpen(blank) {
      library.onOpen(blank);
      tab(editing() ? "home" : "view");
      if (blank) requestAnimationFrame(() => {
        const position = { index: 0, offset: 0 };
        textEditor.restore({ start: position, end: position });
      });
    }
  };
}
