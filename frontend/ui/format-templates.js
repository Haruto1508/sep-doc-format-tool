import { getGeneralConfig } from "../core/rules.js";

const key = "docformat.offline.docformatRuleTemplates";

// Each template is a snapshot. The cover page count belongs to the current
// document, and a template must not include an uploaded file or its history.
export function formatTemplate(rules) {
  const { general, components, spacing, layout, checks } = rules;
  const copy = structuredClone({ general: general || {}, components, spacing, layout, checks });
  delete copy.general.skipFirstPagesCount;
  return Object.fromEntries(Object.entries(copy).filter(([, value]) => value !== undefined));
}

export function loadFormatTemplate(template, current) {
  const next = formatTemplate(template);
  next.general.skipFirstPagesCount = getGeneralConfig(current).skipFirstPagesCount;
  return next;
}

export function mountTemplates(root, getDraft, load) {
  const read = () => JSON.parse(localStorage.getItem(key) ?? "[]");
  const $ = id => root.querySelector("#" + id);
  const picker = $("templatePicker"), remove = $("deleteTemplate");
  const form = $("templateForm"), field = $("templateName"), status = $("templateStatus");
  let templates = [];

  function show(items, selected = picker.value) {
    templates = items;
    picker.replaceChildren(new Option(items.length ? "Chọn mẫu đã lưu…" : "Chưa có mẫu đã lưu", ""));
    for (const item of items) picker.add(new Option(item.name, item.name));
    picker.disabled = !items.length;
    picker.value = items.some(item => item.name === selected) ? selected : "";
    remove.hidden = !picker.value;
  }
  function fail() {
    status.textContent = "Không truy cập được kho mẫu trên máy.";
  }
  function refresh() {
    try { show(read()); } catch { fail(); }
  }
  refresh();
  window.addEventListener("storage", event => { if (event.key === key) refresh(); });
  picker.onchange = () => {
    const item = templates.find(item => item.name === picker.value);
    if (item && !load(item.rules)) picker.value = "";
    remove.hidden = !picker.value;
    status.textContent = picker.value ? "Bấm Lưu và áp dụng để dùng mẫu này." : "";
    form.hidden = true;
  };
  $("newTemplate").onclick = () => {
    if (!getDraft()) return;
    field.value = picker.value;
    status.textContent = "";
    form.hidden = false;
    field.focus();
    field.select();
  };
  const closeNameField = () => {
    form.hidden = true;
    $("newTemplate").focus({ preventScroll: true });
  };
  $("cancelTemplate").onclick = closeNameField;
  form.onsubmit = event => {
    event.preventDefault();
    const draft = getDraft();
    const name = field.value.trim().normalize();
    if (!draft || !name) return;
    try {
      const items = read();
      const rest = items.filter(item => item.name !== name);
      if (rest.length !== items.length && !confirm("Thay thế mẫu “" + name + "” đã lưu?")) return;
      const next = [{ name, rules: formatTemplate(draft) }, ...rest];
      localStorage.setItem(key, JSON.stringify(next));
      show(next, name);
      closeNameField();
      status.textContent = "Đã lưu mẫu. Bấm Lưu và áp dụng để kiểm tra theo mẫu này.";
    } catch { fail(); }
  };
  remove.onclick = () => {
    const name = picker.value;
    if (!name || !confirm("Xóa mẫu “" + name + "”? Cấu hình đang dùng vẫn được giữ.")) return;
    try {
      const next = (read()).filter(item => item.name !== name);
      localStorage.setItem(key, JSON.stringify(next));
      show(next, "");
      status.textContent = "Đã xóa mẫu.";
    } catch { fail(); }
  };
  return () => {
    picker.value = "";
    remove.hidden = form.hidden = true;
    status.textContent = "";
  };
}
