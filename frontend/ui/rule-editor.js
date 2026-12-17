import { desktop } from "../desktop.js";
import { readDefaults, readRules, saveRules } from "./config-store.js";
import { ACTIVE_FILE, DEFAULT_FILE, encodeRules, readConfigFile, ruleSnapshot } from "../core/config-files.js";
import { mountTemplates, loadFormatTemplate } from "./format-templates.js";
import {
  COMPONENT_STYLES, SPACING_RULES, NUMBERING_POSITION_RULES, WORD_SETUP_RULES,
  RULE_CATEGORY_LABELS, RULE_CATEGORIES, checkEnabled, getGeneralConfig, getPageLayoutRules,
  getComponentRule, getSpacingRule, DEFAULT_GENERAL_CONFIG, PAGE_LAYOUT_RULES
} from "../core/rules.js";

export function escapeHtml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

const sections = {
  general: "Cấu hình chung", checks: "Bật / tắt kiểm tra", components: "Kiểu chữ và căn lề",
  spacing: "Giãn dòng và đoạn", layout: "Trang và thụt lề", figures: "Hình, bảng và số trang", reference: "Tra cứu quy chuẩn"
};
const alignments = { Left: "Trái", Center: "Giữa", Right: "Phải", Justify: "Đều hai bên", Inherit: "Theo đoạn" };
const legacy = {
  [RULE_CATEGORIES.IMAGE_IN_HEADING]: "disallowImageInHeading",
  [RULE_CATEGORIES.IMAGE_MISSING_CAPTION]: "requireFigureCaption"
};
const opts = (entries, current) => Object.entries(entries).map(([key, label]) =>
  `<option value="${key}" ${key === current ? "selected" : ""}>${escapeHtml(label)}</option>`).join("");
const picker = (id, label, entries, value) =>
  `<label>${label}<select id="${id}">${opts(entries, value)}</select></label>`;
const fields = (...inputs) => `<div class="rule-fields">${inputs.join("")}</div>`;
const heading = label => `<h3>${label}</h3>`;
const control = (key, label, value, attr = "", full = false) =>
  `<label class="${full ? "full" : ""}">${label}<input required data-key="${key}" ${attr} value="${escapeHtml(value)}"></label>`;
const numeric = (key, label, value, min = 0, max = 500, step = 0.5) =>
  control(key, label, value, `type="number" min="${min}" max="${max}" step="${step}"`);
const size = (key, label, value) => numeric(key, label, value, 1, 400);
const fontGroups = {
  "Thường dùng": ["Times New Roman", "Arial", "Roboto", "Calibri", "Cambria", "Georgia", "Verdana", "Tahoma"],
  "Không chân": ["Be Vietnam Pro", "Inter", "Lato", "Montserrat", "Noto Sans", "Open Sans", "Oswald", "Raleway", "Trebuchet MS", "Ubuntu"],
  "Có chân": ["EB Garamond", "Garamond", "Lora", "Merriweather", "Noto Serif", "Roboto Slab", "Spectral"],
  "Mã và công thức": ["Consolas", "Courier New", "Roboto Mono", "Source Code Pro", "Cambria Math"]
};
function font(key, label, value) {
  const custom = !Object.values(fontGroups).flat().includes(value);
  const groups = Object.entries(fontGroups).map(([group, names]) =>
    `<optgroup label="${group}">${names.map(name =>
      `<option ${name === value ? "selected" : ""}>${name}</option>`).join("")}</optgroup>`).join("");
  return `<div class="font-field full">
    <label>${label}<select data-key="${key}" data-font>
      ${groups}<option value="" ${custom ? "selected" : ""}>Phông khác…</option>
    </select></label>
    <label ${custom ? "" : "hidden"}>Tên phông chữ
      <input data-key="${key}" type="text" maxlength="100" pattern=".*\\S.*" required
        ${custom ? "" : "disabled"} value="${custom ? escapeHtml(value) : ""}">
    </label>
  </div>`;
}
const check = (key, label, value, row = false) =>
  `<label class="check ${row ? "check-row" : ""}">${row ? label : ""}<input type="checkbox" data-key="${key}" ${value ? "checked" : ""}>${row ? "" : label}</label>`;
const select = (key, label, choices, value) =>
  `<label>${label}<select data-key="${key}">${opts(choices, value)}</select></label>`;
const styleNames = {
  body_text: "Nội dung", report_title: "Tên báo cáo", subtitle: "Tiêu đề phụ", chapter_title: "Tên chương"
};
const colorField = (key, label, value, hexId) => `<div class="color-input">
  <input type="color" aria-label="${label}" data-key="${key}" value="${escapeHtml(value)}">
  <input type="text" aria-label="Mã màu · ${label}" data-key="${key}" id="${hexId}" value="${escapeHtml(value)}"
    required pattern="#[a-fA-F0-9]{6}" maxlength="7" title="Ví dụ #123456" spellcheck="false">
</div>`;
const defaultColor = (key, label, value, hexId) =>
  `<div><label for="${hexId}">${label}</label>${colorField(key, label, value, hexId)}</div>`;
const resetColor = (id, label, draft) =>
  `<button type="button" class="quiet small reset-color" data-reset-color="${id}" ${draft.components?.[id]?.color ? "" : "hidden"}
    aria-label="Dùng màu mặc định cho ${label}" title="Dùng màu mặc định cho ${label}">↶</button>`;

function styleRows(draft, general) {
  const ids = ["body_text", ...Object.keys(DEFAULT_GENERAL_CONFIG.headingSizes)];
  return `<div class="style-list">
    <div class="style-row style-labels"><span>Kiểu</span><span>Cỡ (pt)</span><span>Màu chữ</span></div>
    ${ids.map(id => {
      const c = getComponentRule(id, draft);
      const name = styleNames[id] || c.name;
      const body = id === "body_text";
      const sizeKey = body ? "defaultBodySizePt" : "headingSizes." + id;
      const sizeValue = body ? general.defaultBodySizePt : general.headingSizes[id];
      return `<div class="style-row" data-style="${id}">
        <span>${name}</span>
        <input required data-key="${sizeKey}" aria-label="Cỡ chữ · ${name}" type="number" min="1" max="400" step="0.5" value="${escapeHtml(sizeValue)}">
        ${colorField("color." + id, "Màu " + name, c.color, id + "ColorHex")}
        ${resetColor(id, name, draft)}
      </div>`;
    }).join("")}
  </div>`;
}
const valueOf = el => el.type === "checkbox" ? el.checked : el.type === "number" ? el.valueAsNumber : el.value.trim();
// Ignore JSON key order when comparing drafts with changes saved in other windows.
function isSame(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => isSame(a[k], b[k]));
}

function exportConfig(name, rules) {
  const file = new Blob([encodeRules(rules)], { type: "application/json" });
  return desktop.save(file, name);
}

export function mountEditor(root, initial, onSaved = () => {}, onApplied = () => {}) {
  let saved = initial;
  let draft = structuredClone(saved);
  let section = "general";
  let component = "body_text";
  let spacing = "body_text";
  let conflict = false;
  let dirty = false;
  root.innerHTML = `
    <div class="template-panel">
      <div class="template-tools">
        <label for="templatePicker">Mẫu theo đề</label>
        <select id="templatePicker" disabled><option value="">Chưa có mẫu đã lưu</option></select>
        <button type="button" class="quiet small" id="deleteTemplate" hidden>Xóa mẫu</button>
        <button type="button" class="soft" id="newTemplate">Lưu thành mẫu</button>
      </div>
      <form id="templateForm" hidden>
        <input id="templateName" required maxlength="80" pattern=".*\\S.*" aria-label="Tên mẫu" placeholder="Tên mẫu, ví dụ Báo cáo đồ án">
        <button type="button" class="quiet" id="cancelTemplate">Hủy</button>
        <button type="submit" class="primary">Lưu mẫu</button>
      </form>
      <p id="templateStatus" role="status"></p>
      <details class="config-files" id="configFiles">
        <summary>Tệp cấu hình JSON</summary>
        <p id="configLocation">Hai tệp JSON được lưu trong thư mục cấu hình DocFormat trên máy.</p>
        <p>“Lưu và áp dụng” cập nhật <b>config.json</b>. “Mặc định” đọc <b>config.default.json</b>.</p>
        <div class="template-tools">
          <button type="button" class="soft small" id="chooseFolder">Mở thư mục cấu hình</button>
          <button type="button" class="small" id="importRules">Nạp JSON</button>
          <input type="file" id="configInput" accept=".json,application/json" hidden>
          <button type="button" class="small" id="exportRules">Xuất config.json</button>
          <button type="button" class="small" id="exportDefaults">Xuất config.default.json</button>
        </div>
        <p id="configStatus" role="status"></p>
      </details>
    </div>
    <div class="rule-grid">
      <nav class="rule-nav" aria-label="Nhóm quy tắc">${Object.entries(sections).map(([id, label]) =>
        `<button data-section="${id}">${label}</button>`).join("")}</nav>
      <div id="sectionPicker">${picker("editorSection", "Nhóm quy tắc", sections, section)}</div>
      <div class="rule-center">
        <form class="rule-form" id="ruleForm"></form>
        <div class="rule-actions">
          <span id="saveStatus" role="status"></span>
          <button id="btnDiscard" class="quiet small" hidden>Hủy thay đổi</button>
          <button id="btnResetDefaults" class="small">Mặc định</button>
          <button id="btnSaveRules" class="primary" form="ruleForm" type="submit">Lưu và áp dụng</button>
        </div>
      </div>
      <aside class="rule-example" aria-label="Xem trước định dạng">
        <div class="row between"><h3>Xem trước</h3><span>A4 dọc</span></div>
        <div class="example-paper" id="samplePaper">
          <div id="sampleTitle">Báo cáo đồ án</div>
          <div id="sampleHeading">1. Tổng quan</div>
          <div id="sampleHeading2">1.1. Mục tiêu</div>
          <div id="sampleBody">Nhóm thực hiện khảo sát để xác định nhu cầu của người dùng và đề xuất giải pháp phù hợp.</div>
          <div class="example-chart" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
          <div id="sampleCaption"></div>
          <div id="samplePage">1</div>
        </div>
        <div class="example-summary" id="sampleSummary"></div>
        <p>Lưu cấu hình để kiểm tra lại. Tài liệu chỉ thay đổi khi bạn chọn sửa.</p>
      </aside>
    </div>`;
  const $ = id => root.querySelector("#" + id);
  const form = $("ruleForm");
  const clearTemplate = mountTemplates(root, () => validRules() ? draft : null, rules => {
    if (dirty && !confirm("Thay các thay đổi chưa áp dụng bằng mẫu đã chọn?")) return false;
    draft = loadFormatTemplate(rules, saved);
    markDirty();
    render();
    return true;
  });

  function message(text, error = false) {
    $("saveStatus").textContent = text;
    $("saveStatus").classList.toggle("err", error);
    $("btnDiscard").hidden = !dirty && !conflict;
  }

  function fileStatus(text, error = false) {
    $("configStatus").textContent = text;
    $("configStatus").classList.toggle("err", error);
  }

  $("chooseFolder").onclick = () => desktop.openConfigFolder().catch(error => fileStatus(error.message, true));
  $("importRules").onclick = () => $("configInput").click();
  $("configInput").onchange = async event => {
    const [file] = event.target.files;
    event.target.value = "";
    if (!file || (dirty && !confirm("Thay các thay đổi chưa lưu bằng cấu hình trong tệp?"))) return;
    try {
      draft = await readConfigFile(file);
      clearTemplate();
      markDirty();
      render();
      fileStatus("Đã nạp " + file.name + ". Bấm Lưu và áp dụng để xác nhận.");
    } catch (error) { fileStatus(error.message, true); }
  };
  $("exportRules").onclick = async () => {
    try { await exportConfig(ACTIVE_FILE, await readRules()); }
    catch (error) { fileStatus(error.message, true); }
  };
  $("exportDefaults").onclick = async () => {
    try { await exportConfig(DEFAULT_FILE, await readDefaults()); }
    catch (error) { fileStatus(error.message, true); }
  };

  function renderContent() {
    const g = getGeneralConfig(draft);
    if (section === "general") {
      return heading("Văn bản mặc định") +
        fields(font("defaultFont", "Phông chữ", g.defaultFont),
          defaultColor("defaultColor", "Màu nội dung", g.defaultColor, "colorHex"),
          defaultColor("defaultHeadingColor", "Màu tiêu đề", g.defaultHeadingColor, "headingColorHex")) +
        "<hr>" + heading("Cỡ và màu từng kiểu") +
        "<p>Chọn ô màu hoặc nhập mã HEX. Bấm ↶ để dùng lại màu mặc định của từng kiểu.</p>" +
        styleRows(draft, g) +
        '<button type="button" class="soft" data-section="components">Chỉnh phông và màu các thành phần khác →</button>';
    }
    if (section === "checks") {
      return heading("Nhóm lỗi cần kiểm tra") +
        `<p>Các nhóm đã tắt sẽ không tính điểm, hiển thị lỗi hay tạo yêu cầu sửa.</p>
         <div>${Object.entries(RULE_CATEGORY_LABELS).map(([key, label]) => check(key, label, checkEnabled(key, draft), true)).join("")}</div>`;
    }
    if (section === "components") {
      const c = getComponentRule(component, draft);
      const note = ["header", "footer", "footnote", "endnote"].includes(component)
        ? "Đây là giá trị để tra cứu. Chưa quét được phần này trong nội dung chính của tệp."
        : component === "page_number"
        ? "Kiểm tra phông chữ, cỡ chữ và căn lề của số trang trong chân trang."
        : "Giá trị riêng ưu tiên hơn cấu hình chung. Quy tắc chỉ áp dụng khi nhận diện được thành phần.";
      const entries = Object.fromEntries(COMPONENT_STYLES.map(item => [item.id, item.name + (draft.components?.[item.id] ? " · riêng" : "")]));
      return picker("componentPicker", "Thành phần (" + COMPONENT_STYLES.length + ")", entries, component) +
        '<div class="preview" id="stylePreview"></div>' +
        fields(font("font", "Phông chữ", c.font), size("sizePt", "Cỡ chữ (pt)", c.sizePt),
          select("alignment", "Căn lề", alignments, c.alignment),
          `<div class="full component-color"><label for="componentColorHex">Màu chữ · ${c.name}</label>
            <div class="row">${colorField("color", "Màu " + c.name, c.color, "componentColorHex")}
              ${resetColor(component, c.name, draft)}</div></div>`,
          check("bold", "In đậm", c.bold), check("italic", "In nghiêng", c.italic),
          check("underline", "Gạch chân", c.underline), check("uppercase", "Viết hoa", c.uppercase)) +
        `<p>${note}</p>
        <button type="button" id="resetItem">Dùng lại cấu hình chung</button>`;
    }
    if (section === "spacing") {
      const sp = getSpacingRule(spacing, draft);
      const entries = Object.fromEntries(SPACING_RULES.map(item => [item.id, item.name + (draft.spacing?.[item.id] ? " · riêng" : "")]));
      const related = COMPONENT_STYLES.filter(c => getSpacingRule(c.id).id === spacing).map(c => c.name);
      return picker("spacingPicker", "Loại đoạn (" + SPACING_RULES.length + ")", entries, spacing) +
        fields(numeric("lineSpacing", "Giãn dòng", sp.lineSpacing, 0.5, 10, 0.05),
          numeric("beforePt", "Trước đoạn (pt)", sp.beforePt), numeric("afterPt", "Sau đoạn (pt)", sp.afterPt)) +
        `<p>Áp dụng cho ${related.join(", ")}.</p><button type="button" id="resetItem">Đặt lại loại đoạn này</button>`;
    }
    if (section === "layout") {
      const layout = getPageLayoutRules(draft);
      const cm = (key, label) => numeric(key, label, layout[key], 0, 29.7, 0.01);
      return heading("Lề trang A4 dọc (cm)") + fields(
        cm("marginLeftCm", "Trái"), cm("marginRightCm", "Phải"), cm("marginTopCm", "Trên"), cm("marginBottomCm", "Dưới"),
        cm("headerDistanceCm", "Đầu trang"), cm("footerDistanceCm", "Chân trang")) +
        "<hr>" + heading("Thụt lề (cm)") + fields(cm("firstLineIndentCm", "Dòng đầu nội dung"),
          cm("headingIndentCm", "Tiêu đề"), cm("bulletIndentCm", "Gạch đầu dòng"), cm("bulletHangingIndentCm", "Treo danh sách"),
          cm("referenceHangingIndentCm", "Treo tham khảo"));
    }
    if (section === "figures") {
      return heading("Nhãn và số thứ tự") +
        select("figureNumberMode", "Đánh số hình và bảng", {
          sequential: "Đếm riêng · Figure 1, Table 1",
          shared: "Đếm chung · Figure 1, Figure 2",
          by_chapter: "Theo chương · Figure 1.1, Table 1.1"
        }, g.figureNumberMode) +
        '<div id="captionExample" class="caption-example"></div>' +
        '<p>Chú thích đặt dưới ảnh và trên bảng. Sau số thứ tự là dấu chấm, một khoảng trắng rồi đến tên.</p><hr>' +
        heading("Hình ảnh") +
        select("imageAlignment", "Căn ảnh", { Center: "Giữa", Left: "Trái", Right: "Phải", Any: "Không kiểm tra" }, g.imageAlignment) +
        fields(numeric("imageBeforePt", "Trước ảnh (pt)", g.imageBeforePt), numeric("imageAfterPt", "Sau ảnh (pt)", g.imageAfterPt)) +
        '<p>Bật hoặc tắt kiểm tra ảnh trong tiêu đề và chú thích ở mục Bật / tắt kiểm tra.</p><hr>' + heading("Số trang") +
        check("checkPageNumber", "Kiểm tra số trang ở chân trang", g.checkPageNumber) +
        fields(select("pageNumberAlign", "Căn số trang", { Center: "Giữa", Left: "Trái", Right: "Phải" }, g.pageNumberAlign),
          size("pageNumberSizePt", "Cỡ chữ (pt)", g.pageNumberSizePt));
    }
    return heading("Mẫu đánh số và vị trí") +
      `<p>Trích từ bộ quy chuẩn đề xuất. Một số thiết lập Word cần đối chiếu thủ công.</p>
      <input id="ruleSearchInput" type="search" aria-label="Tra cứu" placeholder="Tìm quy chuẩn…">
      <div>${NUMBERING_POSITION_RULES.map(row => {
        const r = { ...row };
        if (r.component === "Figure Number") r.sample = g.figureNumberMode === "by_chapter" ? "Figure 1.1." : "Figure 1.";
        if (r.component === "Table Number") r.sample = g.figureNumberMode === "shared" ? "Figure 2." : g.figureNumberMode === "by_chapter" ? "Table 1.1." : "Table 1.";
        return `<div class="reference"><b>${r.component}</b> · ${r.position}<p>${r.sample}</p></div>`;
      }).join("")}</div>
      <hr><h3>Thiết lập Word</h3><div>${WORD_SETUP_RULES.map(r => `<div class="reference"><b>${r.label}</b><p>${r.expected}</p></div>`).join("")}</div>`;
  }

  function input(key) {
    return form.querySelector(`[data-key="${key}"]`);
  }

  function preview() {
    const g = getGeneralConfig(draft);
    const page = getPageLayoutRules(draft);
    const paper = $("samplePaper");
    const margins = [page.marginTopCm, page.marginRightCm, page.marginBottomCm, page.marginLeftCm];
    // This sample uses the resolved rules, including component overrides.
    paper.style.padding = margins.map(cm => Math.min(25, cm / 21 * 100) + "%").join(" ");
    paper.style.color = g.defaultColor;
    const styleSample = (target, id) => {
      const c = getComponentRule(id, draft);
      const sp = getSpacingRule(id, draft);
      Object.assign($(target).style, {
        fontFamily: c.font, color: c.color, fontSize: Math.min(28, Math.max(8, c.sizePt * .88)) + "px",
        fontWeight: c.bold ? "bold" : "normal", fontStyle: c.italic ? "italic" : "normal",
        textDecoration: c.underline ? "underline" : "none", textTransform: c.uppercase ? "uppercase" : "none",
        textAlign: ({ Left: "left", Center: "center", Right: "right", Justify: "justify" })[c.alignment] || "left",
        lineHeight: Math.min(3, sp.lineSpacing), marginBlock: [sp.beforePt, sp.afterPt].map(pt => Math.min(28, pt * .88) + "px").join(" ")
      });
    };
    styleSample("sampleTitle", "report_title");
    styleSample("sampleHeading", "heading_1");
    styleSample("sampleHeading2", "heading_2");
    styleSample("sampleBody", "body_text");
    $("sampleBody").style.textIndent = Math.min(40, page.firstLineIndentCm * 14) + "px";
    $("sampleCaption").textContent = (g.figureNumberMode === "by_chapter" ? "Figure 1.1." : "Figure 1.") + " Kết quả khảo sát";
    styleSample("sampleCaption", "figure_caption");
    styleSample("samplePage", "page_number");
    $("samplePage").hidden = !g.checkPageNumber;
    const body = getComponentRule("body_text", draft);
    const enabled = Object.keys(RULE_CATEGORY_LABELS).filter(key => checkEnabled(key, draft)).length;
    $("sampleSummary").textContent = [
      body.font + " · " + body.sizePt + " pt · Giãn dòng " + getSpacingRule("body_text", draft).lineSpacing,
      "Lề trên / phải / dưới / trái (cm)\n" + margins.join(" / "),
      enabled + " nhóm kiểm tra đang bật"
    ].join("\n");

    const example = $("captionExample");
    if (example) {
      const mode = input("figureNumberMode").value;
      const n = mode === "by_chapter" ? "1.1" : "1";
      const table = mode === "shared" ? "Figure 2" : "Table " + n;
      example.textContent = "Figure " + n + ". Sơ đồ hệ thống\n" + table + ". Kết quả khảo sát";
    }
    if (!$("stylePreview")) return;
    const el = $("stylePreview");
    el.textContent = getComponentRule(component).name + " · Báo cáo";
    Object.assign(el.style, {
      fontFamily: getComponentRule(component, draft).font,
      fontSize: Math.min(32, Math.max(8, valueOf(input("sizePt")) || 13)) + "pt",
      fontWeight: input("bold").checked ? "bold" : "normal",
      fontStyle: input("italic").checked ? "italic" : "normal",
      textDecoration: input("underline").checked ? "underline" : "none",
      textTransform: input("uppercase").checked ? "uppercase" : "none",
      color: input("color")?.value || getGeneralConfig(draft).defaultColor,
      textAlign: ({ Left: "left", Center: "center", Right: "right", Justify: "justify" })[input("alignment").value] || "left"
    });
  }

  function render() {
    $("editorSection").value = section;
    root.querySelectorAll("[data-section]").forEach(button =>
      button.setAttribute("aria-pressed", String(button.dataset.section === section)));
    form.innerHTML = renderContent();
    preview();
  }

  function refreshColor(id) {
    const key = section === "components" ? "color" : "color." + id;
    const value = getComponentRule(id, draft).color;
    const field = input(key).closest(".color-input");
    field.querySelector('[type="color"]').value = value;
    field.querySelector('[type="text"]').value = value;
    form.querySelector(`[data-reset-color="${id}"]`).hidden = !draft.components?.[id]?.color;
  }

  function updateColor(el, field) {
    const key = el.dataset.key;
    const value = el.value.toUpperCase();
    if (el.type === "color") field.querySelector('[type="text"]').value = value;
    else field.querySelector('[type="color"]').value = value;
    if (key === "defaultColor" || key === "defaultHeadingColor") {
      // Old profiles can inherit heading color from text. Keep the displayed
      // heading color stable when the user edits only the text default.
      draft.general ??= {};
      draft.general.defaultHeadingColor ??= getGeneralConfig(draft).defaultHeadingColor;
      draft.general[key] = value;
      for (const row of form.querySelectorAll("[data-style]")) {
        const id = row.dataset.style;
        if (!draft.components?.[id]?.color && (id === "body_text") === (key === "defaultColor")) refreshColor(id);
      }
    } else {
      const id = key === "color" ? component : key.slice("color.".length);
      draft.components ??= {};
      draft.components[id] ??= {};
      draft.components[id].color = value;
      form.querySelector(`[data-reset-color="${id}"]`).hidden = false;
    }
  }

  // Only write the edited field. Inherited defaults must stay linked to general settings.
  function update(el) {
    const key = el.dataset.key;
    const field = el.closest(".color-input");
    if (field) return updateColor(el, field);
    const value = valueOf(el);
    if (section === "components" || section === "spacing") {
      const id = section === "components" ? component : spacing;
      const base = section === "components" ? getComponentRule(id, { general: draft.general }) : getSpacingRule(id);
      const overrides = (draft[section] ??= {});
      const item = (overrides[id] ??= {});
      if (value === base[key]) delete item[key];
      else item[key] = value;
      if (!Object.keys(item).length) delete overrides[id];
    } else if (section === "layout") {
      draft.layout ??= {};
      if (value === PAGE_LAYOUT_RULES[key]) delete draft.layout[key];
      else draft.layout[key] = value;
    } else if (section === "checks") {
      draft.checks ??= {};
      draft.checks[key] = value;
      if (legacy[key] && draft.general) delete draft.general[legacy[key]];
    } else {
      draft.general ??= {};
      if (key.startsWith("headingSizes.")) {
        draft.general.headingSizes ??= {};
        draft.general.headingSizes[key.split(".")[1]] = value;
      } else {
        draft.general[key] = value;
      }
    }
  }

  function markDirty() {
    dirty = true;
    if (!conflict) message("Có thay đổi chưa lưu");
  }

  function validate() {
    if (section === "layout") {
      const cm = key => valueOf(input(key));
      input("marginRightCm").setCustomValidity(cm("marginLeftCm") + cm("marginRightCm") >= 21 ? "Tổng lề trái và phải phải nhỏ hơn 21 cm." : "");
      input("marginBottomCm").setCustomValidity(cm("marginTopCm") + cm("marginBottomCm") >= 29.7 ? "Tổng lề trên và dưới phải nhỏ hơn 29,7 cm." : "");
      input("bulletHangingIndentCm").setCustomValidity(cm("bulletHangingIndentCm") > cm("bulletIndentCm") ? "Thụt treo không được lớn hơn lề danh sách." : "");
    }
    return form.reportValidity();
  }

  function changeSection(next) {
    if (!validate()) {
      $("editorSection").value = section;
      return;
    }
    section = next;
    render();
    const page = root.closest("dialog");
    if (page) page.scrollTop = 0;
    else root.scrollIntoView({ block: "start" });
  }

  form.addEventListener("input", event => {
    const el = event.target;
    if (el.id === "ruleSearchInput") {
      form.querySelectorAll(".reference").forEach(row => {
        row.hidden = !row.textContent.toLowerCase().includes(el.value.toLowerCase().trim());
      });
    } else if (el.dataset.key) {
      markDirty();
      if (el.hasAttribute("data-font")) {
        const custom = el.closest(".font-field").querySelector("input");
        custom.disabled = custom.parentElement.hidden = Boolean(el.value);
        if (!el.value) {
          custom.focus();
          if (custom.validity.valid) update(custom);
          preview();
          return;
        }
      }
      if (section === "layout") form.querySelectorAll("input").forEach(field => field.setCustomValidity(""));
      if (el.validity.valid) update(el);
      preview();
    }
  });

  form.addEventListener("change", event => {
    const el = event.target;
    if (el.id !== "componentPicker" && el.id !== "spacingPicker") return;
    if (!validate()) {
      el.value = el.id === "componentPicker" ? component : spacing;
      return;
    }
    if (el.id === "componentPicker") component = el.value;
    else spacing = el.value;
    render();
    $(el.id).focus();
  });

  root.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.section) changeSection(button.dataset.section);
    if (button.dataset.resetColor) {
      const id = button.dataset.resetColor;
      const item = draft.components[id];
      delete item.color;
      if (!Object.keys(item).length) delete draft.components[id];
      refreshColor(id);
      markDirty();
      preview();
    }
    if (button.id === "resetItem") {
      delete draft[section]?.[section === "components" ? component : spacing];
      markDirty();
      render();
    }
  });
  $("editorSection").onchange = e => changeSection(e.target.value);
  $("btnDiscard").onclick = () => {
    clearTemplate();
    draft = structuredClone(saved);
    dirty = conflict = false;
    render();
    message("Đã tải lại quy tắc đã lưu.");
  };
  $("btnResetDefaults").onclick = async () => {
    if (!confirm("Khôi phục cấu hình từ config.default.json? Bấm Lưu và áp dụng để xác nhận.")) return;
    try {
      draft = await readDefaults();
      clearTemplate();
      markDirty();
      render();
      fileStatus("");
      message("Đã đặt lại. Bấm Lưu và áp dụng để xác nhận.");
    } catch (error) { message(error.message, true); }
  };

  function sync(next) {
    if (isSame(next, saved)) return;
    const compare = structuredClone(saved);
    const quickOptions = {};
    for (const key of ["skipFirstPagesCount", "checkPageNumber"]) {
      if (next.general?.[key] !== undefined && next.general[key] !== saved.general?.[key] &&
          (draft.general?.[key] === saved.general?.[key] || draft.general?.[key] === next.general[key])) {
        compare.general ??= {};
        compare.general[key] = quickOptions[key] = next.general[key];
      }
    }
    saved = next;
    if (!dirty || isSame(next, draft)) {
      clearTemplate();
      draft = structuredClone(saved);
      dirty = conflict = false;
      render();
      message("Đã cập nhật quy tắc.");
    } else if (isSame(compare, next)) {
      draft.general ??= {};
      Object.assign(draft.general, quickOptions);
      if (section === "figures" && "checkPageNumber" in quickOptions) input("checkPageNumber").checked = quickOptions.checkPageNumber;
      preview();
    } else {
      conflict = true;
      message("Quy tắc đã đổi ở cửa sổ khác. Hủy thay đổi để tải lại.", true);
    }
    return onSaved(saved);
  }

  function validRules() {
    if (!validate()) return false;
    if (!Object.keys(RULE_CATEGORY_LABELS).some(key => checkEnabled(key, draft))) {
      message("Cần bật ít nhất một nhóm kiểm tra.", true);
      return false;
    }
    return true;
  }

  // Hiding the name field after a save can briefly leave focus on <body>.
  // Capture the settings shortcuts before the document toolbar handles them.
  const dialog = root.closest("dialog");
  root.ownerDocument.addEventListener("keydown", event => {
    if (dialog && !dialog.open) return;
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    if (key === "s") {
      event.preventDefault();
      event.stopPropagation();
      const target = $("templateForm").hidden ? form : $("templateForm");
      target.requestSubmit();
    } else if (dialog && ["b", "i", "u"].includes(key)) {
      event.stopPropagation();
    }
  }, true);

  form.onsubmit = async event => {
    event.preventDefault();
    if ($("btnSaveRules").disabled || !validRules()) return;
    $("btnSaveRules").disabled = true;
    try {
      await sync(await readRules());
      if (conflict) {
        message("Quy tắc đã đổi ở cửa sổ khác. Hủy thay đổi để tải lại.", true);
        return;
      }
      draft = ruleSnapshot(draft);
      await sync(await saveRules(draft));
      dirty = conflict = false;
      fileStatus("");
      message("Đã lưu và áp dụng cấu hình.");
      onApplied();
    } catch (error) {
      message(error.message, true);
    } finally {
      $("btnSaveRules").disabled = false;
    }
  };

  render();
  return { sync };
}
