import { mountTextEditor } from "./text-editor.js";
import { mountOffice } from "./office.js";
import { mountInspectorResize } from "./inspector-resize.js";
import { mountPreview } from "./doc-preview.js";
import { mountFormatToolbar } from "./format-toolbar.js";
import { desktop } from "../desktop.js";
import { RULE_CATEGORY_LABELS, checkEnabled, getGeneralConfig, getComponentRule } from "../core/rules.js";
import { rememberIssuePosition } from "./issue-position.js";
import { openDocx } from "../core/docx-adapter.js";
import { captionCategories, auditDocument, sectionRange } from "../core/checker.js";
import { fixAndCheck, issueKey, computeIssueSummary, groupIssuesByLocation } from "../core/fixer.js";
import { escapeHtml as html, mountEditor } from "./rule-editor.js";
import { loadRules, readRules, saveRules } from "./config-store.js";

const state = {
  file: null, source: null, scan: { scope: "full" }, rules: {}, auditResult: null,
  ignoredKeys: new Set(), busy: false, limit: 40
};
const $ = id => document.getElementById(id);
const inspector = $("inspector");
const preview = mountPreview($("docPreview"), revealIssue, showBanner, inspector);
const formatBar = mountFormatToolbar(applyFormatting, () => selectParagraph(null, false, false), patch => textEditor.setStyle(patch));
const textEditor = mountTextEditor(state, preview, formatBar, selectParagraph, auditCurrent, renderFileStatus, showBanner, changeHistory);
let selectedParagraph = null;
let office;

function selectParagraph(index, scroll = true, syncFormat = true) {
  document.querySelector(".issue.current")?.classList.remove("current");
  selectedParagraph = index;
  $("para_" + index)?.classList.add("current");
  preview.focus(index, scroll);
  if (syncFormat) formatBar.select(index);
}

function revealIssue(index, showIssue) {
  if (state.busy) return;
  if (!showIssue) return selectParagraph(index, false);
  if ($("tab-audit").hidden) openTab("audit");
  if (!$("para_" + index)) {
    const groups = groupIssuesByLocation(filteredIssues());
    const position = groups.findIndex(group => group.paragraphIndex === index);
    if (position < 0) return;
    state.limit = Math.max(state.limit, position + 1);
    renderFilteredIssues();
  }
  const group = $("para_" + index);
  group.open = true;
  selectParagraph(index, false);
  const top = inspector.getBoundingClientRect().top + 12;
  inspector.scrollBy(0, group.getBoundingClientRect().top - top);
}

const scopeNames = { full: "Toàn tài liệu", section: "Mục đã chọn" };
const severityLabels = { error: "Lỗi", warning: "Cảnh báo", info: "Gợi ý" };
let bannerTimeout;
function showBanner(text, type = "ok") {
  clearTimeout(bannerTimeout);
  const banner = $("toastBanner");
  banner.firstElementChild.textContent = text;
  banner.className = type;
  banner.hidden = !text;
  if (text && type === "ok") bannerTimeout = setTimeout(() => showBanner(""), 3500);
}

// A short tint leaves the layout, caret, scroll position and exported DOCX untouched.
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
function emphasize(element, warning = false) {
  if (!element || reducedMotion.matches) return;
  element.animate([{ backgroundColor: warning ? "#ffe3aa" : "#b9e8d9" }, {}],
    { duration: 650, easing: "ease-out" });
}

async function withBusy(work, button) {
  if (state.busy) return;
  const restore = button && rememberIssuePosition(button, inspector);
  state.busy = true;
  showBanner("");
  document.querySelector("header").inert = $("tab-audit").inert = true;
  try {
    // A scan triggered by typing may still be in Rust when a button is pressed.
    if (pendingScan) await pendingScan;
    await work();
  } catch (error) {
    showBanner(error.message || String(error), "err");
  } finally {
    document.querySelector("header").inert = $("tab-audit").inert = false;
    state.busy = false;
    restore?.();
  }
}

let auditScroll = 0;
function openTab(tab) {
  setChoosingStart(false);
  if (tab === "rules") {
    if (state.file?.pending) auditCurrent();
    $("tab-rules").showModal();
    return;
  }
  // Before import the landing page still scrolls as a normal document.
  const scroller = document.body.classList.contains("with-document") ? inspector : document.scrollingElement;
  if (!$("tab-audit").hidden) auditScroll = scroller.scrollTop;
  for (const button of document.querySelectorAll("[data-tab]")) {
    if (button.dataset.tab === "rules") continue;
    const active = button.dataset.tab === tab;
    button.setAttribute("aria-pressed", String(active));
    $("tab-" + button.dataset.tab).hidden = !active;
  }
  scroller.scrollTop = tab === "audit" ? auditScroll : 0;
}

async function applyRules(rules) {
  const previousSkip = getGeneralConfig(state.rules).skipFirstPagesCount;
  state.rules = rules;
  const general = getGeneralConfig(rules);
  $("skipFirstPagesInput").value = general.skipFirstPagesCount;
  $("skipCover").checked = general.skipFirstPagesCount > 0;
  $("skipPageNumber").checked = !general.checkPageNumber;
  const body = getComponentRule("body_text", rules);
  const enabled = Object.keys(RULE_CATEGORY_LABELS).filter(key => checkEnabled(key, rules)).length;
  $("ruleHint").textContent = `${enabled} nhóm kiểm tra đang bật. Nội dung dùng ${body.font}, ${body.sizePt} pt.`;
  if (state.auditResult) {
    if (general.skipFirstPagesCount !== previousSkip) {
      if ($("docPages").contains(window.getSelection().anchorNode)) window.getSelection().removeAllRanges();
      textEditor.reset();
      selectParagraph(null, false);
      state.scan = { scope: "full" };
      resetFilters();
    }
    await auditCurrent();
    if (!$("tab-audit").hidden) showBanner("Đã kiểm tra lại với quy tắc vừa lưu.");
  }
}

function auditOptions() {
  return {
    ...state.scan, customRules: state.rules,
    skipFirstPagesCount: $("skipFirstPagesInput").valueAsNumber || 0,
    checkPageNumber: !$("skipPageNumber").checked
  };
}

function setChoosingStart(enabled, redraw = false) {
  const changed = enabled === $("chooseStartHint").hidden;
  $("btnChooseStart").setAttribute("aria-pressed", String(enabled));
  $("btnChooseStart").textContent = enabled ? "Hủy chọn đoạn" : "Chọn đoạn bắt đầu";
  $("chooseStartHint").hidden = !enabled;
  preview.chooseStart(enabled ? startFromParagraph : null);
  if (changed && !redraw && state.auditResult) textEditor.sync();
}

function startFromParagraph(index) {
  const p = state.file.model.paragraphs[index];
  if (!p || !(p.text.trim() || p.hasImage || p.hasEquation)) {
    showBanner("Chọn một đoạn có chữ, hình ảnh hoặc công thức.", "info");
    return;
  }
  withBusy(async () => {
    state.scan = { scope: "full", startParagraphIndex: index };
    resetFilters();
    await auditCurrent();
    selectParagraph(index, false);
  });
}

function syncEditor(paragraphs, reset = false) {
  textEditor.sync(paragraphs);
  formatBar.sync(state.file.model, paragraphs, reset);
}

function scanModel(model, newFile = false, force = false, onParagraphs) {
  const previewLayout = preview.render(model, newFile, force);
  return auditDocument(model, { ...auditOptions(), previewLayout, onParagraphs });
}

function displayAudit(result) {
  state.auditResult = result;
  renderAuditResult();
  renderOutline();
}

let pendingScan = null;
async function auditCurrent(newFile = false, force = false) {
  setChoosingStart(false, true);
  state.file.commit();
  if (newFile) textEditor.reset();
  const file = state.file;
  const reportErrors = !state.busy;
  const request = scanModel(file.model, newFile, force, paragraphs => syncEditor(paragraphs, newFile || force));
  pendingScan = request;
  try {
    const result = await request;
    if (pendingScan === request && state.file === file && !file.pending) {
      displayAudit(result);
    }
  } catch (error) {
    if (pendingScan !== request) return;
    if (!reportErrors) throw error;
    showBanner(error.message, "err");
  } finally {
    if (pendingScan === request) pendingScan = null;
  }
}

function resetFilters() {
  $("categoryFilter").value = "all";
  $("issueSearchInput").value = "";
  $("onlyFixableCheck").checked = $("showIgnoredCheck").checked = false;
  state.limit = 40;
}

function ignored(issue) {
  return state.ignoredKeys.has(issueKey(issue));
}

// A session history entry belongs to this tab and survives F5. Store the
// original archive once and let the adapter reuse blobs for unchanged revisions.
let saveTimer;
function rememberDocument() {
  clearTimeout(saveTimer);
  if (!state.file) return;
  try {
    const view = {
      blank: state.blank, skipPages: $("skipFirstPagesInput").valueAsNumber,
      scan: state.scan, ignored: [...state.ignoredKeys], limit: state.limit,
      filter: $("categoryFilter").value, query: $("issueSearchInput").value,
      fixable: $("onlyFixableCheck").checked, showIgnored: $("showIgnoredCheck").checked,
      expanded: Array.from($("issuesList").querySelectorAll("details[open]"), el => el.id),
      tab: document.querySelector('[data-tab][aria-pressed="true"]').dataset.tab,
      scroll: inspector.scrollTop, auditScroll, options: $("scanBox").open,
      editing: $("editMode").getAttribute("aria-pressed") === "true", selectedParagraph,
      range: textEditor.snapshot(), preview: preview.snapshotView()
    };
    history.replaceState({ docFormatDraft: {
      version: 1, source: state.source, title: state.file.model.title,
      checkpoint: state.file.snapshot(), view
    } }, "");
    $("recoveryWarning").hidden = true;
  } catch {
    $("recoveryWarning").hidden = false;
  }
}

function renderFileStatus() {
  // Typing is batched in the editor. Also flush synchronously in beforeunload.
  clearTimeout(saveTimer);
  if (!state.file.pending) saveTimer = setTimeout(rememberDocument, 250);
  const { dirty, canUndo } = state.file;
  $("btnUndo").disabled = !canUndo;
  $("btnRedo").disabled = !state.file.canRedo;
  desktop.setDirty(dirty);
  $("fileStatus").textContent = dirty ? "Chưa lưu" : "";
  const status = dirty ? "Có thay đổi chưa lưu" : "Đang làm việc trên bản sao";
  $("switchFile").title = state.file.model.title + " · " + status + " · Đổi tệp (Ctrl+O)";
  $("summaryCard").setAttribute("aria-busy", String(state.file.pending));
  if (!state.file.pending) office?.status();
}

function getActiveIssues() {
  return state.auditResult.issues.filter(issue => !ignored(issue));
}

const captionFilter = "all_captions";
const isCaptionIssue = issue => captionCategories.includes(issue.category);
const categoryLabel = key => key === captionFilter ? "Nhãn hình và bảng" : RULE_CATEGORY_LABELS[key];

function renderCaptionStatus(result, active) {
  const { figure, table } = result.captionCounts;
  const errors = active.filter(isCaptionIssue).length;
  const enabled = captionCategories.filter(key => checkEnabled(key, state.rules));
  $("captionSummary").hidden = !enabled.length || !(figure + table || errors);
  const label = errors + " lỗi nhãn";
  $("captionStats").textContent = figure + " ảnh · " + table + " bảng · " + label;
  $("captionSummary").title = "Kiểm tra nhãn, tên, vị trí và thứ tự theo quy tắc đang bật";
}

function renderAuditResult() {
  const result = state.auditResult;
  renderFileStatus();
  const active = getActiveIssues();
  const { score, summary } = computeIssueSummary(active, result.checkedParagraphCount);
  document.querySelector("#summaryCard .stats").hidden = result.checkedParagraphCount === 0;
  $("scoreValue").textContent = result.checkedParagraphCount ? score : "—";
  $("statError").textContent = summary.error;
  $("statWarn").textContent = summary.warning;
  $("statInfo").textContent = summary.info;
  const manual = summary.total - summary.fixable;
  const status = $("repairSummary");
  status.classList.toggle("manual-only", manual > 0 && !summary.fixable);
  status.textContent = !result.checkedParagraphCount || !summary.total ? "" :
    summary.fixable ? summary.fixable + " mục có thể sửa tự động" + (manual ? " · " + manual + " mục thủ công" : "") :
    "Còn " + manual + " mục cần xử lý thủ công. Không còn lỗi có thể sửa tự động.";
  renderCaptionStatus(result, active);
  const ignoredCount = result.issues.length - active.length;
  $("ignoredCountLabel").textContent = ignoredCount;
  $("ignoredBar").hidden = $("btnClearIgnored").hidden = !ignoredCount;
  if (!ignoredCount) $("showIgnoredCheck").checked = false;
  const scopeLabel = result.pageMethod === "manual" ? "Từ đoạn đã chọn" : scopeNames[result.scope];
  $("summaryMeta").textContent = scopeLabel + " · " +
    result.checkedParagraphCount + "/" + result.totalParagraphCount + " đoạn";
  $("btnRescan").textContent = result.scope === "section" ? "Quét toàn bộ" : "Quét lại";
  renderPageSummary(result);
  $("filterBar").hidden = !result.issues.length;
  const select = $("categoryFilter");
  const previous = select.value || "all";
  const counts = new Map();
  const visible = $("showIgnoredCheck").checked ? result.issues : active;
  const captionErrors = visible.filter(isCaptionIssue).length;
  if (captionErrors) counts.set(captionFilter, captionErrors);
  for (const issue of visible) counts.set(issue.category, (counts.get(issue.category) || 0) + 1);
  select.replaceChildren(new Option("Tất cả loại lỗi", "all"));
  if (previous !== "all" && !counts.has(previous) && result.issues.length) counts.set(previous, 0);
  for (const [key, count] of counts) select.add(new Option(categoryLabel(key) + " (" + count + ")", key));
  if (result.issues.length) select.value = previous;
  renderFilteredIssues();
  $("results").hidden = false;
}

function filteredIssues() {
  const category = $("categoryFilter").value;
  const query = $("issueSearchInput").value.trim().toLowerCase();
  return state.auditResult.issues.filter(issue => {
    if (ignored(issue) && !$("showIgnoredCheck").checked) return false;
    if ($("onlyFixableCheck").checked && !issue.fixable) return false;
    if (category === captionFilter ? !isCaptionIssue(issue) : category !== "all" && issue.category !== category) return false;
    return !query || [issue.title, issue.description, issue.snippet, issue.componentId, issue.categoryLabel,
      issue.currentValue, issue.expectedValue].join(" ").toLowerCase().includes(query);
  });
}

function displayValue(value) {
  const label = { NORMAL_TEXT: "Văn bản thường", TITLE: "Tiêu đề", SUBTITLE: "Tiêu đề phụ",
    Center: "Giữa", Left: "Trái", Right: "Phải", Justify: "Đều hai bên" };
  return html(Object.hasOwn(label, value) ? label[value] : String(value ?? "").replace(/^HEADING_([1-6])$/, "Heading $1"));
}

function renderFilteredIssues() {
  const captionsOnly = $("categoryFilter").value === captionFilter;
  $("filterCaptions").setAttribute("aria-pressed", String(captionsOnly));
  $("filterCaptions").textContent = captionsOnly ? "Xem tất cả" : "Xem lỗi nhãn";
  $("filterCaptions").hidden = !captionsOnly && !$("categoryFilter").querySelector('option[value="all_captions"]');
  const issues = filteredIssues();
  const groups = groupIssuesByLocation(issues);
  preview.mark(issues.filter(issue => !ignored(issue)));
  const total = issues.filter(issue => !ignored(issue)).length;
  const count = issues.filter(issue => issue.fixable && !ignored(issue)).length;
  $("resultCount").textContent = total ? `${total} vấn đề` :
    state.auditResult.checkedParagraphCount ? "Kết quả" : "Chưa kiểm tra được đoạn nào";
  $("btnFixAll").hidden = !count;
  $("btnFixAll").textContent = (hasIssueFilter() ? "Sửa đã lọc" : "Sửa tự động") + " (" + count + ")";
  $("btnFixAll").title = hasIssueFilter() ? "Chỉ sửa các mục khớp bộ lọc" : "Sửa tất cả các mục có thể sửa tự động";
  const list = $("issuesList");
  // Group sizes change when narrowing to captions. Open the individual
  // differences immediately, even when the original paragraph was collapsed.
  const sameFilter = list.dataset.category === $("categoryFilter").value;
  list.dataset.category = $("categoryFilter").value;
  const expanded = new Map(sameFilter ? Array.from(list.querySelectorAll("details"), el => [el.id, el.open]) : []);
  if (!issues.length) {
    const emptyText = captionsOnly && !getActiveIssues().some(isCaptionIssue) ? "Không còn lỗi nhãn hình hoặc bảng cần xử lý." :
      !state.auditResult.checkedParagraphCount ? "Phạm vi hiện tại không có nội dung để quét."
      : getActiveIssues().length ? "Không tìm thấy lỗi khớp bộ lọc." : "Không còn vấn đề cần xử lý trong phạm vi kiểm tra.";
    const clear = getActiveIssues().length ? '<button id="resetFilters" class="quiet small">Xóa bộ lọc</button>' : "";
    list.innerHTML = `<div class="panel">${emptyText} ${clear}</div>`;
    return;
  }
  list.innerHTML = groups.slice(0, state.limit).map((group, index) => {
    const ids = group.issues.map(i => i.id).join(",");
    const fixCount = group.issues.filter(i => i.fixable && !ignored(i)).length;
    const allIgnored = group.issues.every(ignored);
    const loc = group.paragraphIndex == null ? "Tài liệu" : "Đoạn " + (group.paragraphIndex + 1);
    const many = group.issues.length > 1;
    const canFixParagraph = group.paragraphIndex != null && fixCount > 0;
    const fixLabel = "Sửa hết " + fixCount + (hasIssueFilter() ? " lỗi khớp bộ lọc" : " lỗi có thể sửa tự động") + " ở " + loc;
    const open = expanded.get(group.groupId) ?? (!many || (!expanded.size && index === 0));
    const active = group.paragraphIndex != null && group.paragraphIndex === selectedParagraph;
    return `<details class="issue${active ? " current" : ""}" id="${group.groupId}" data-index="${group.paragraphIndex ?? ""}" ${open ? "open" : ""}>
      <summary><div class="issue-head">
        <div class="row issue-title">
          <span>${loc}</span>
          <span class="issue-count ${group.severity}">${allIgnored ? "Đã bỏ qua" : many ? group.issues.length + " vấn đề" : severityLabels[group.severity]}</span>
          ${canFixParagraph ? `<button type="button" class="small soft" data-fix-paragraph="${group.paragraphIndex}"
            aria-label="${fixLabel}" title="${fixLabel}">Sửa hết (${fixCount})</button>` : ""}
        </div>
        ${group.snippet ? `<div class="snippet">${html(group.snippet)}</div>` : ""}
      </div></summary>
      ${group.issues.map(issue => `<div data-issue="${issue.id}" class="issue-line ${ignored(issue) ? "ignored" : ""}">
        <strong class="${issue.severity}">${html(issue.title)}</strong>
        ${ignored(issue) ? '<span class="issue-tag">Đã bỏ qua</span>' : !issue.fixable ? '<span class="issue-tag">Thủ công</span>' : ""}
        <p class="diff">${displayValue(issue.currentValue)} → <b>${displayValue(issue.expectedValue)}</b></p>
        ${!issue.fixable ? `<p>${html(issue.description)}</p>` : ""}
        <div class="row">
          ${issue.paragraphIndex == null ? "" : `<button class="small" data-show-para="${issue.paragraphIndex}">Đến đoạn</button>`}
          ${issue.fixable && !ignored(issue) ? `<button class="soft small" data-fix="${issue.id}">Sửa</button>` : ""}
          <button class="quiet small" data-ignore="${issue.id}">${ignored(issue) ? "Khôi phục" : "Bỏ qua"}</button>
        </div>
      </div>`).join("")}
      ${many ? `<div class="row issue-foot">
        ${group.paragraphIndex == null && fixCount ? `<button class="small" data-fix="${ids}">Sửa nhóm (${fixCount})</button>` : ""}
        <button class="small quiet" data-ignore="${ids}">${allIgnored ? "Khôi phục nhóm" : "Bỏ qua nhóm"}</button>
      </div>` : ""}
    </details>`;
  }).join("") + (groups.length > state.limit ? '<button id="moreIssues">Xem thêm kết quả</button>' : "");
}

function renderOutline() {
  const { outline } = state.auditResult;
  $("outlineList").innerHTML = outline.map((item, index) => {
    return `<div class="outline-item" style="margin-left:${Math.min(5, item.level) * 9}px">
      <p>${html(getComponentRule(item.componentId, state.rules).name)} ${item.skipped ? "· Đã bỏ qua" : ""} ${item.hasHeadingMismatch ? '<b class="error">· Sai cấp</b>' : ""}</p>
      ${html(item.text)}
      <div class="row">
        <button class="small" data-section-index="${index}">Quét mục</button>
      </div></div>`;
  }).join("") || '<div class="panel">Không tìm thấy tiêu đề, hình hoặc bảng.</div>';
}

function renderPageSummary(result) {
  const summary = $("pageSummary");
  const count = result.skipFirstPagesCount;
  const parts = [];
  const manual = result.pageMethod === "manual";
  if (manual) {
    const first = state.file.model.paragraphs[result.firstCheckedIndex];
    if (first) {
      parts.push("Kiểm tra từ đoạn " + (first.index + 1) + " đến hết tệp. Đã bỏ qua " + result.skippedParagraphCount + " đoạn.");
      parts.push(first.text.trim().slice(0, 64) || "Hình ảnh hoặc công thức");
    }
  } else if (count) {
    const source = { preview: "bản xem trước", print: "bản in", break: "ngắt trang", estimate: "ước lượng", heading: "tiêu đề đầu tiên" };
    if (result.pageMethod === "unknown") {
      parts.push("Chưa nhận diện được trang bìa. Hãy chọn đoạn bắt đầu trong tài liệu.");
    } else if (result.pageMethod === "preview" && count >= result.pageCount) {
      parts.push("Bản xem trước có " + result.pageCount + " trang. Bạn đã bỏ qua toàn bộ tài liệu.");
      parts.push("Chọn đoạn bắt đầu sau bìa hoặc giảm số trang bỏ qua trong Tùy chọn kiểm tra.");
    } else {
      parts.push(`Bỏ qua ${count} trang đầu theo ${source[result.pageMethod]} (${result.skippedParagraphCount} đoạn).`);
      if (result.pageMethod === "estimate" || result.pageMethod === "break") {
        parts.push("Phân trang có thể khác bản xem trước. Hãy đối chiếu đoạn bắt đầu trước khi sửa.");
      }
      const first = state.file.model.paragraphs[result.firstCheckedIndex];
      if (first) parts.push(`Bắt đầu từ trang ${result.firstCheckedPage} · đoạn ${first.index + 1} · ${first.text.trim().slice(0, 64) || "Hình ảnh"}`);
      else parts.push("Các trang còn lại không có đoạn nào để kiểm tra. Hãy giảm số trang bỏ qua.");
    }
  }
  if (result.scope === "full" && $("skipPageNumber").checked) parts.push("Đã tắt kiểm tra số trang.");
  $("startActions").hidden = !count && !manual;
  $("btnUsePages").hidden = !manual;
  $("btnFirstChecked").hidden = !count || manual || result.firstCheckedIndex == null || result.pageMethod === "unknown";
  summary.hidden = !parts.length;
  summary.textContent = parts.join("\n");
  summary.classList.toggle("warning", Boolean(count && !manual && (result.pageMethod !== "preview" || result.firstCheckedIndex == null)));
}

function applyFormatting(actions) {
  if (!state.file || state.busy || !$("chooseStartHint").hidden) return;
  const range = textEditor.snapshot();
  withBusy(async () => {
    const top = inspector.scrollTop;
    await state.file.apply(actions);
    await auditCurrent();
    inspector.scrollTop = top;
    emphasize(actions.length === 1 ? preview.nodeAt(actions[0].paragraphIndex) : $("formatBar"));
  }).then(() => textEditor.restore(range, false));
}

function hasIssueFilter() {
  return $("categoryFilter").value !== "all" || !!$("issueSearchInput").value.trim();
}

async function applyFixes({ selection, paragraphIndex, listCommand = false }) {
  // A typing pause may not have triggered the rescan yet. Resolve paragraph
  // commands against the fresh audit, never against renumbered issue IDs.
  if (state.file.pending) await auditCurrent();
  let issues;
  if (listCommand) {
    issues = filteredIssues();
  } else if (paragraphIndex != null) {
    issues = filteredIssues().filter(issue => issue.paragraphIndex === paragraphIndex);
  } else {
    const requested = new Set(selection.map(issueKey));
    issues = filteredIssues().filter(issue => requested.has(issueKey(issue)));
  }
  setChoosingStart(false);
  const bulk = (listCommand || paragraphIndex != null) && !hasIssueFilter();
  let result;
  try {
    result = await fixAndCheck(state.file, issues, scanModel, { bulk, ignored });
  } catch (error) {
    // Restore the preview as well as the XML if a follow-up scan fails.
    await auditCurrent(false, true);
    throw error;
  }
  if (!result) return emphasize($("resultCount"), true);
  syncEditor(result.audit.classifiedParagraphs);
  displayAudit(result.audit);
  const index = listCommand ? null : issues.find(i => i.fixable && !ignored(i) && i.paragraphIndex != null)?.paragraphIndex;
  if (index != null) {
    selectParagraph(index);
    emphasize(preview.nodeAt(index), result.remaining > 0);
  } else {
    emphasize($("scoreValue").parentElement, result.remaining > 0);
    emphasize($("resultCount"), result.remaining > 0);
  }
  if (result.remaining) {
    const status = $("repairSummary");
    status.classList.add("manual-only");
    status.textContent = result.remaining + " mục chưa sửa được. " + status.textContent;
  }
}

function changeHistory(redo) {
  if (!state.file || !(redo ? state.file.canRedo : state.file.canUndo)) return;
  let selection;
  withBusy(async () => {
    const range = textEditor.snapshot();
    const change = await (redo ? state.file.redo() : state.file.undo());
    const caret = redo ? change?.focus || change?.after : change?.before;
    textEditor.adjust(change, !redo);
    textEditor.reset();
    if (change) formatBar.select(null);
    await auditCurrent();
    if (caret) {
      selectParagraph(caret.index, false);
      selection = { start: caret, end: caret };
    } else if (range) {
      selection = range;
    } else if (selectedParagraph != null && !$("docPreview").classList.contains("folded")) {
      selectParagraph(selectedParagraph);
    }
    emphasize(redo ? $("btnRedo") : $("btnUndo"));
    if (caret) emphasize(preview.nodeAt(caret.index));
  }).then(() => textEditor.restore(selection));
}

async function saveDocxCopy() {
  if (state.file.pending) await auditCurrent();
  showBanner("Đang tạo tệp DOCX…", "info");
  const file = state.file;
  const saved = await saveDocxBytes(await file.exportBytes(), file.model.title, state.blank ? "" : "_fixed");
  if (saved === false) return showBanner("Đã hủy lưu bản sao.");
  file.markDownloaded();
  renderFileStatus();
  if (saved?.historyWarning) return showBanner("Đã lưu DOCX nhưng không cập nhật được lịch sử. " + saved.historyWarning, "info");
  showBanner("Đã lưu bản sao DOCX.");
}

function saveDocxBytes(bytes, title, suffix = "_fixed") {
  const name = title.replace(/\.docx$/i, "").replace(/[\\/:*?"<>|]/g, "_");
  return desktop.save(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), name + suffix + ".docx");
}

function onFile(source, { native = false, blank = false } = {}) {
  if (!source) return;
  return withBusy(async () => {
    const file = typeof source === "function" ? await source() : source;
    if (!file) return;
    if (!/\.docx$/i.test(file.name)) throw new Error("Hãy chọn tệp Word đuôi .docx. Với tệp .doc, hãy lưu lại dưới dạng .docx trước.");
    if (!$("skipFirstPagesInput").validity.valid) {
      $("scanBox").open = true;
      throw new Error("Nhập số trang đầu cần bỏ qua từ 0 đến 9999.");
    }
    if (state.file?.dirty && !confirm("Bản sửa hiện tại chưa được lưu. Vẫn đổi tệp và bỏ bản sửa này?")) return;
    showBanner("Đang đọc tệp và kiểm tra định dạng…", "info");
    let next, buffer;
    try {
      buffer = await file.arrayBuffer();
      next = await openDocx(buffer, file.name);
    } catch {
      throw new Error("Không đọc được tệp. Hãy mở bằng Word và lưu lại thành tệp .docx không đặt mật khẩu.");
    }
    // Only retire the previous draft after the replacement parsed successfully.
    if (state.file) history.replaceState(null, "");
    state.blank = blank;
    if (blank || state.blankSkip) {
      $("skipFirstPagesInput").value = blank ? 0 : getGeneralConfig(state.rules).skipFirstPagesCount;
      $("skipCover").checked = $("skipFirstPagesInput").valueAsNumber > 0;
    }
    state.blankSkip = blank;
    await showDocument(next, new Blob([buffer]));
    office.onOpen(blank);
    rememberDocument();
    showBanner("");
    if (native) {
      try { await desktop.rememberOpen(); }
      catch (error) { showBanner(error.message, "err"); }
    }
    inspector.scrollTop = 0;
  });
}

function showDocument(next, source, view) {
  state.file = next;
  state.source = source;
  selectedParagraph = null;
  if ($("tab-audit").hidden) openTab("audit");
  state.scan = view?.scan ?? { scope: "full" };
  state.ignoredKeys = new Set(view?.ignored);
  resetFilters();
  if (view) {
    state.limit = view.limit;
    $("issueSearchInput").value = view.query;
    $("onlyFixableCheck").checked = view.fixable;
    $("showIgnoredCheck").checked = view.showIgnored;
    // renderAuditResult rebuilds the filter options around the previous value.
    $("categoryFilter").add(new Option("", view.filter, true, true));
  }
  $("issuesList").replaceChildren();
  $("docxFileName").textContent = next.model.title;
  $("fileInfo").hidden = $("fileActions").hidden = false;
  $("scanBox").open = view?.options ?? false;
  return auditCurrent(true);
}

async function restoreDocument() {
  const draft = history.state?.docFormatDraft;
  if (!draft) return;
  const { source, title, checkpoint, view } = draft;
  await withBusy(async () => {
    showBanner("Đang mở lại bản đang sửa…", "info");
    let next;
    try {
      if (draft.version !== 1) throw new Error();
      next = await openDocx(await source.arrayBuffer(), title, checkpoint);
    } catch {
      history.replaceState(null, "");
      throw new Error("Không mở được bản tạm trong cửa sổ này. Hãy chọn lại tệp DOCX đã lưu gần nhất.");
    }
    state.blank = state.blankSkip = !!view.blank;
    if (view.skipPages != null) {
      $("skipFirstPagesInput").value = view.skipPages;
      $("skipCover").checked = view.skipPages > 0;
    }
    await showDocument(next, source, view);
    const expanded = new Set(view.expanded);
    for (const group of $("issuesList").querySelectorAll("details")) group.open = expanded.has(group.id);
    if (view.tab !== "audit") openTab(view.tab);
    auditScroll = view.auditScroll;
    showBanner("Đã mở lại " + title + ".");
  });
  if (!state.file) return;
  // Focus and scrolling must follow the layout pass and removal of inert.
  if (!view.editing) $("editMode").click();
  if (view.selectedParagraph != null) selectParagraph(view.selectedParagraph, false);
  textEditor.restore(view.range, false);
  preview.restoreView(view.preview);
  inspector.scrollTop = view.scroll;
}

function wireEvents() {
  window.addEventListener("beforeunload", event => {
    rememberDocument();
    if (state.file?.dirty || !$("recoveryWarning").hidden) {
      event.preventDefault();
      event.returnValue = true;
    }
  });
  $("btnCloseFile").onclick = () => {
    if (state.file.dirty && !confirm("Bản sửa chưa được lưu. Đóng tệp và bỏ các thay đổi này?")) return;
    desktop.setDirty(false);
    history.replaceState(null, "");
    clearTimeout(saveTimer);
    state.file = state.source = null;
    $("recoveryWarning").hidden = true;
    location.reload();
  };
  $("toastClose").onclick = () => showBanner("");
  document.querySelectorAll("[data-tab]").forEach(button => button.onclick = () => {
    showBanner("");
    openTab(button.dataset.tab);
  });
  $("editRules").onclick = () => openTab("rules");
  $("backFromFormat").onclick = () => $("tab-rules").close();
  $("backToAudit").onclick = () => openTab("audit");
  $("btnUndo").onclick = () => changeHistory(false);
  $("btnRedo").onclick = () => changeHistory(true);
  $("btnChooseStart").onclick = async () => {
    if (state.file.pending) await auditCurrent();
    setChoosingStart($("chooseStartHint").hidden);
  };
  $("btnUsePages").onclick = () => withBusy(async () => {
    state.scan = { scope: "full" };
    resetFilters();
    await auditCurrent();
  });
  document.addEventListener("keydown", event => {
    if (document.querySelector("dialog[open]")) return;
    if (event.key === "Escape" && !$("chooseStartHint").hidden) setChoosingStart(false);
    if (state.file && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey &&
        event.key.toLowerCase() === "s" && !event.target.closest("input, textarea, select")) {
      event.preventDefault();
      const range = textEditor.snapshot();
      withBusy(saveDocxCopy).then(() => textEditor.restore(range, false));
    }
  });
  $("readingMode").addEventListener("click", () => setChoosingStart(false));
  $("btnFirstChecked").onclick = () => selectParagraph(state.auditResult.firstCheckedIndex);
  $("btnRescan").onclick = () => withBusy(async () => {
    if (state.scan.scope === "section") state.scan = { scope: "full" };
    resetFilters();
    await auditCurrent();
  });
  $("btnFixAll").onclick = () => withBusy(() => applyFixes({ listCommand: true }));
  $("btnDownloadFixedDocx").onclick = () => withBusy(saveDocxCopy);
  $("btnExportReportMd").onclick = () => withBusy(handleExportMarkdownReport);
  $("docxFileInput").onchange = event => {
    onFile(event.target.files[0]);
    event.target.value = "";
  };
  // Prevent a missed drop from navigating away and discarding unsaved edits.
  for (const type of ["dragover", "drop"]) {
    document.addEventListener(type, event => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    });
  }
  const drop = $("dropZone");
  drop.onclick = event => {
    event.preventDefault();
    office.open();
  };
  drop.onkeydown = event => {
    if (["Enter", " "].includes(event.key)) {
      event.preventDefault();
      office.open();
    }
  };
  drop.ondragover = event => {
    event.preventDefault();
    drop.classList.add("dragging");
  };
  drop.ondragleave = () => drop.classList.remove("dragging");
  drop.ondrop = event => {
    event.preventDefault();
    drop.classList.remove("dragging");
    const files = event.dataTransfer.files;
    if (files.length > 1) return showBanner("Hãy thả từng tệp DOCX một.", "err");
    onFile(files[0]);
  };
  for (const id of ["categoryFilter", "issueSearchInput", "onlyFixableCheck", "showIgnoredCheck"]) {
    $(id).oninput = () => {
      state.limit = 40;
      if (id === "showIgnoredCheck") renderAuditResult();
      else renderFilteredIssues();
    };
  }
  $("filterCaptions").onclick = () => {
    const clear = $("categoryFilter").value === captionFilter;
    resetFilters();
    if (!clear) $("categoryFilter").value = captionFilter;
    renderFilteredIssues();
  };
  $("btnClearIgnored").onclick = () => {
    state.ignoredKeys.clear();
    renderAuditResult();
  };
  let hoverTimer;
  // A stationary pointer also fires pointerover as rows scroll underneath it.
  // Follow deliberate hover only, so scrolling the list never pans the paper.
  inspector.addEventListener("scroll", () => clearTimeout(hoverTimer), { passive: true });
  $("issuesList").onpointermove = event => {
    if (!$("showMarks").checked || formatBar.hasRange || event.buttons) return;
    const group = event.target.closest(".issue");
    clearTimeout(hoverTimer);
    if (!group?.dataset.index || event.pointerType !== "mouse") return;
    hoverTimer = setTimeout(() => {
      if (group.isConnected && group.matches(":hover") && !state.busy && !$("docPreview").classList.contains("folded")) {
        selectParagraph(Number(group.dataset.index));
      }
    }, 240);
  };
  $("issuesList").onclick = event => {
    clearTimeout(hoverTimer);
    const group = event.target.closest(".issue");
    const button = event.target.closest("button");
    if (!button || button.dataset.showPara != null) {
      if (group?.dataset.index) selectParagraph(Number(group.dataset.index));
      return;
    }
    if (button.id === "resetFilters") {
      resetFilters();
      renderFilteredIssues();
      return;
    }
    if (button.id === "moreIssues") {
      state.limit += 40;
      renderFilteredIssues();
      return;
    }
    if (button.dataset.fixParagraph != null) {
      event.preventDefault(); // Do not toggle the enclosing summary.
      const paragraphIndex = Number(button.dataset.fixParagraph);
      return withBusy(() => applyFixes({ paragraphIndex }), button);
    }
    const { fix, ignore } = button.dataset;
    const ids = new Set((fix || ignore).split(","));
    const issues = state.auditResult.issues.filter(issue => ids.has(issue.id));
    if (fix) return withBusy(() => applyFixes({ selection: issues }), button);
    const restore = issues.every(ignored);
    for (const issue of issues) {
      const key = issueKey(issue);
      if (restore) state.ignoredKeys.delete(key);
      else state.ignoredKeys.add(key);
    }
    withBusy(renderAuditResult, button);
  };
  $("outlineList").onclick = async event => {
    const button = event.target.closest("button");
    if (!button) return;
    const { outline, totalParagraphCount } = state.auditResult;
    const { sectionIndex } = button.dataset;
    state.scan = sectionRange(outline, Number(sectionIndex), totalParagraphCount);
    resetFilters();
    await auditCurrent();
    $("scanBox").open = false;
    openTab("audit");
    selectParagraph(outline[Number(sectionIndex)].paragraphIndex);
    inspector.scrollTop = 0;
  };
}

async function handleExportMarkdownReport() {
  if (state.file?.pending) await auditCurrent();
  if (!state.auditResult) return;
  const issues = getActiveIssues();
  const res = { ...state.auditResult, issues, ...computeIssueSummary(issues, state.auditResult.checkedParagraphCount) };
  const lines = [
    `# Báo cáo kiểm tra định dạng: ${res.docTitle}`,
    res.checkedParagraphCount ? `- **Điểm tuân thủ:** ${res.score}/100` : "- Chưa kiểm tra được đoạn nào.",
    `- **Phạm vi:** ${res.pageMethod === "manual" ? "Từ đoạn " + (res.firstCheckedIndex + 1) : scopeNames[res.scope]} (${res.checkedParagraphCount}/${res.totalParagraphCount} đoạn)`,
    `- **Tổng vấn đề:** ${res.summary.total} (Lỗi: ${res.summary.error}, Cảnh báo: ${res.summary.warning}, Gợi ý: ${res.summary.info})`,
    "",
    "## Danh sách chi tiết",
    ""
  ];
  res.issues.forEach((iss, i) => {
    lines.push(`### ${i + 1}. [${iss.severity.toUpperCase()}] ${iss.title}`);
    lines.push(`- **Thành phần:** ${iss.componentId} | **Vị trí:** ${iss.paragraphIndex !== null ? `Đoạn #${iss.paragraphIndex + 1}` : "Toàn trang"}`);
    lines.push(`- **Hiện tại:** \`${iss.currentValue}\` → **Quy chuẩn:** \`${iss.expectedValue}\``);
    if (iss.snippet) lines.push(`- **Trích đoạn:** ${iss.snippet}`);
    lines.push(`- **Chi tiết:** ${iss.description}`);
    lines.push("");
  });
  const safeName = (res.docTitle || "report").replace(/[\\/:*?"<>|]/g, "_");
  return desktop.save(new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" }), `${safeName}_audit.md`);
}

async function init() {
  history.scrollRestoration = "manual";
  const { version, launchName } = await desktop.appInfo();
  document.querySelectorAll(".app-version").forEach(label => label.textContent = "v" + version);
  mountInspectorResize($("inspectorDivider"), showBanner);
  const rules = await loadRules(showBanner);
  await applyRules(rules);
  const editor = mountEditor($("rulesEditor"), rules, applyRules, () => {
    $("tab-rules").close();
    showBanner(state.file ? "Đã lưu cấu hình và kiểm tra lại tài liệu." : "Đã lưu cấu hình cho lần kiểm tra tiếp theo.");
  });
  const pages = $("skipFirstPagesInput");
  let saving = Promise.resolve();
  function savePageOptions() {
    if (!pages.reportValidity()) return;
    const skipFirstPagesCount = pages.valueAsNumber;
    const checkPageNumber = !$("skipPageNumber").checked;
    $("skipCover").checked = skipFirstPagesCount > 0;
    saving = saving.then(async () => {
      const next = await readRules();
      next.general = { ...next.general, skipFirstPagesCount, checkPageNumber };
      await editor.sync(await saveRules(next));
    }).catch(error => showBanner(error.message, "err"));
  }
  pages.oninput = () => { $("skipCover").checked = pages.valueAsNumber > 0; };
  pages.onchange = savePageOptions;
  $("skipCover").onchange = event => {
    pages.value = event.target.checked ? Math.max(1, pages.valueAsNumber || 0) : 0;
    savePageOptions();
  };
  $("skipPageNumber").onchange = savePageOptions;
  wireEvents();
  office = mountOffice({ state, desktop, textEditor, preview, onFile, openTab, showBanner, withBusy,
    auditCurrent, applyFormatting, selectParagraph, currentIndex: () => selectedParagraph });
  await office.init();
  await restoreDocument();
  if (!state.file && launchName) onFile(() => desktop.launchFile(launchName), { native: true });
}

init().catch(error => showBanner(error.message, "err"));
