import {
  COMPONENT_STYLES,
  SPACING_RULES,
  PAGE_LAYOUT_RULES,
  NUMBERING_POSITION_RULES,
  WORD_SETUP_RULES
} from "../shared/rules.js";

let customRules = { components: {}, spacing: {}, layout: {} };

async function init() {
  const stored = await chrome.storage.local.get(["docformatCustomRules"]);
  if (stored.docformatCustomRules) {
    customRules = {
      components: stored.docformatCustomRules.components || {},
      spacing: stored.docformatCustomRules.spacing || {},
      layout: stored.docformatCustomRules.layout || {}
    };
  }
  renderTables();
}

function renderTables() {
  const compBody = document.querySelector("#tblComponents tbody");
  compBody.innerHTML = COMPONENT_STYLES.map((c) => {
    const ov = customRules.components?.[c.id] || {};
    const font = ov.font ?? c.font;
    const size = ov.sizePt ?? c.sizePt;
    const align = ov.alignment ?? c.alignment;
    return `
      <tr>
        <td>${c.stt}</td>
        <td><strong>${c.name}</strong></td>
        <td><input type="text" data-comp="${c.id}" data-field="font" value="${font}" style="width:140px" /></td>
        <td><input type="number" step="0.5" data-comp="${c.id}" data-field="sizePt" value="${size}" style="width:65px" /></td>
        <td>${c.styleLabel}</td>
        <td>
          <select data-comp="${c.id}" data-field="alignment">
            ${["Left", "Center", "Right", "Justify", "Inherit"]
              .map((a) => `<option value="${a}" ${align === a ? "selected" : ""}>${a}</option>`)
              .join("")}
          </select>
        </td>
      </tr>`;
  }).join("");

  const spBody = document.querySelector("#tblSpacing tbody");
  spBody.innerHTML = SPACING_RULES.map((s) => {
    const ov = customRules.spacing?.[s.id] || {};
    return `
      <tr>
        <td><strong>${s.name}</strong></td>
        <td><input type="number" step="0.05" data-sp="${s.id}" data-field="lineSpacing" value="${ov.lineSpacing ?? s.lineSpacing}" style="width:70px" /></td>
        <td><input type="number" step="1" data-sp="${s.id}" data-field="beforePt" value="${ov.beforePt ?? s.beforePt}" style="width:70px" /></td>
        <td><input type="number" step="1" data-sp="${s.id}" data-field="afterPt" value="${ov.afterPt ?? s.afterPt}" style="width:70px" /></td>
      </tr>`;
  }).join("");

  const l = { ...PAGE_LAYOUT_RULES, ...(customRules.layout || {}) };
  const layoutEntries = [
    ["Paper Size", `${l.paperSize} (${l.paperWidthCm} × ${l.paperHeightCm} cm)`],
    ["Orientation", l.orientation],
    ["Left Margin (cm)", `<input type="number" step="0.1" data-layout="marginLeftCm" value="${l.marginLeftCm}" style="width:75px" />`],
    ["Right Margin (cm)", `<input type="number" step="0.1" data-layout="marginRightCm" value="${l.marginRightCm}" style="width:75px" />`],
    ["Top Margin (cm)", `<input type="number" step="0.1" data-layout="marginTopCm" value="${l.marginTopCm}" style="width:75px" />`],
    ["Bottom Margin (cm)", `<input type="number" step="0.1" data-layout="marginBottomCm" value="${l.marginBottomCm}" style="width:75px" />`],
    ["Header / Footer Distance", `${l.headerDistanceCm} cm / ${l.footerDistanceCm} cm`],
    ["First Line Indent", `${l.firstLineIndentCm} cm`],
    ["Heading Indent", `${l.headingIndentCm} cm`],
    ["Bullet Indent / Hanging", `${l.bulletIndentCm} cm / ${l.bulletHangingIndentCm} cm`],
    ["Reference Hanging Indent", `${l.referenceHangingIndentCm} cm`],
    ["Default Font / Size / Line Spacing", `${l.defaultFont} / ${l.defaultFontSizePt} pt / ${l.defaultLineSpacing}`],
    ["Font Color / Background", `${l.fontColor} / ${l.pageBackground}`]
  ];
  document.querySelector("#tblLayout tbody").innerHTML = layoutEntries
    .map(([k, v]) => `<tr><td><strong>${k}</strong></td><td>${v}</td></tr>`)
    .join("");

  document.querySelector("#tblNumbering tbody").innerHTML = NUMBERING_POSITION_RULES.map(
    (n) => `<tr><td><strong>${n.component}</strong></td><td><code>${n.sample}</code></td><td>${n.position}</td></tr>`
  ).join("");

  document.querySelector("#tblWordSetup tbody").innerHTML = WORD_SETUP_RULES.map(
    (w) => `<tr><td><strong>${w.label}</strong></td><td>${w.expected}</td></tr>`
  ).join("");
}

document.getElementById("btnSaveRules").addEventListener("click", async () => {
  const next = { components: {}, spacing: {}, layout: {} };

  document.querySelectorAll("[data-comp]").forEach((el) => {
    const id = el.dataset.comp;
    const field = el.dataset.field;
    const base = COMPONENT_STYLES.find((c) => c.id === id);
    const val = field === "sizePt" ? Number(el.value) : el.value.trim();
    if (base && val !== base[field]) {
      next.components[id] = next.components[id] || {};
      next.components[id][field] = val;
    }
  });

  document.querySelectorAll("[data-sp]").forEach((el) => {
    const id = el.dataset.sp;
    const field = el.dataset.field;
    const base = SPACING_RULES.find((s) => s.id === id);
    const val = Number(el.value);
    if (base && val !== base[field]) {
      next.spacing[id] = next.spacing[id] || {};
      next.spacing[id][field] = val;
    }
  });

  document.querySelectorAll("[data-layout]").forEach((el) => {
    const key = el.dataset.layout;
    const val = Number(el.value);
    if (val !== PAGE_LAYOUT_RULES[key]) {
      next.layout[key] = val;
    }
  });

  await chrome.storage.local.set({ docformatCustomRules: next });
  document.getElementById("saveStatus").textContent = "Đã lưu tùy chỉnh!";
  setTimeout(() => {
    document.getElementById("saveStatus").textContent = "";
  }, 2500);
});

document.getElementById("btnResetDefaults").addEventListener("click", async () => {
  customRules = { components: {}, spacing: {}, layout: {} };
  await chrome.storage.local.remove(["docformatCustomRules"]);
  renderTables();
  document.getElementById("saveStatus").textContent = "Đã khôi phục quy chuẩn mặc định.";
});

init();
