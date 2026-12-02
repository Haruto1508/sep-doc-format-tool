/**
 * Side Panel Controller (sidepanel.js)
 * Connects UI -> Service Worker -> DOCX/GDocs Adapters -> Classifier/Checker/Fixer.
 */

import {
  COMPONENT_STYLES,
  SPACING_RULES,
  PAGE_LAYOUT_RULES,
  NUMBERING_POSITION_RULES,
  WORD_SETUP_RULES,
  RULE_CATEGORY_LABELS,
  DEFAULT_GENERAL_CONFIG,
  getGeneralConfig
} from "../shared/rules.js";
import { parseDocx, applyFixesToDocx } from "../shared/docx-adapter.js";
import { parseGoogleDocJson, compileBatchUpdateRequests } from "../shared/gdocs-api-adapter.js";
import { auditDocument, auditRawTextSelection } from "../shared/checker.js";
import {
  collectFixActionsForIssues,
  compileAppsScriptActions,
  buildIssueIgnoreKey,
  computeIssueSummary,
  groupIssuesByLocation
} from "../shared/fixer.js";

const state = {
  scope: "full", // full | selection | docx
  lastScanOptions: null,
  activeTabInfo: null,
  docModel: null,
  auditResult: null,
  uploadedDocxBuffer: null,
  uploadedDocxName: null,
  customRules: null,
  ignoredKeys: new Set(),
  quickFilter: "all",
  settings: {
    fixMode: "auto",
    appsScriptUrl: "",
    oauthClientId: "",
    accessToken: ""
  },
  activeRuleView: "components"
};

const $ = (id) => document.getElementById(id);

function sendBg(message) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (resp) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!resp?.ok) {
        reject(new Error(resp?.error || "Yêu cầu thất bại."));
        return;
      }
      resolve(resp);
    });
  });
}

function base64ToUint8Array(base64) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function showBanner(msg, type = "info") {
  const el = $("toastBanner");
  el.textContent = msg;
  el.className = `banner ${type === "err" ? "err" : type === "ok" ? "ok" : ""}`;
  el.classList.remove("hidden");
}

function hideBanner() {
  $("toastBanner").classList.add("hidden");
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function loadSavedState() {
  const stored = await chrome.storage.local.get([
    "docformatSettings",
    "gdocsOAuthToken",
    "docformatCustomRules",
    "docformatIgnoredKeys"
  ]);
  if (stored.docformatSettings) {
    state.settings = { ...state.settings, ...stored.docformatSettings };
  }
  if (stored.gdocsOAuthToken?.accessToken && Date.now() < (stored.gdocsOAuthToken.expiresAt || 0)) {
    state.settings.accessToken = stored.gdocsOAuthToken.accessToken;
  }
  if (stored.docformatCustomRules) {
    state.customRules = stored.docformatCustomRules;
  }
  if (Array.isArray(stored.docformatIgnoredKeys)) {
    state.ignoredKeys = new Set(stored.docformatIgnoredKeys);
  }

  $("fixModeSelect").value = state.settings.fixMode || "auto";
  $("appsScriptUrlInput").value = state.settings.appsScriptUrl || "";
  $("oauthClientIdInput").value = state.settings.oauthClientId || "";
  $("manualTokenInput").value = state.settings.accessToken || "";

  syncGeneralConfigToUI();

  try {
    const res = await sendBg({ type: "GET_OAUTH_REDIRECT_URI" });
    $("oauthRedirectInput").value = res.redirectUri || "";
  } catch {
    $("oauthRedirectInput").value = "";
  }
}

function syncGeneralConfigToUI() {
  const g = getGeneralConfig(state.customRules);
  $("skipFirstPagesInput").value = Number(g.skipFirstPagesCount || 0);
  $("cfgDefaultFont").value = g.defaultFont;
  $("cfgBodySize").value = g.defaultBodySizePt;
  $("cfgDefaultColorPicker").value = g.defaultColor;
  $("cfgDefaultColorHex").value = g.defaultColor;
  $("cfgFigMode").value = g.figureNumberMode;
  $("cfgSizeTitle").value = g.headingSizes.report_title;
  $("cfgSizeChapter").value = g.headingSizes.chapter_title;
  $("cfgSizeH1").value = g.headingSizes.heading_1;
  $("cfgSizeH2").value = g.headingSizes.heading_2;
  $("cfgSizeH3").value = g.headingSizes.heading_3;
  $("cfgSizeH4").value = g.headingSizes.heading_4;
  $("cfgSizeH5").value = g.headingSizes.heading_5;
  $("cfgSizeH6").value = g.headingSizes.heading_6;
  $("cfgImgAlign").value = g.imageAlignment;
  $("cfgImgBefore").value = g.imageBeforePt;
  $("cfgImgAfter").value = g.imageAfterPt;
  $("cfgDisallowImgHeading").checked = Boolean(g.disallowImageInHeading);
  $("cfgRequireFigCap").checked = Boolean(g.requireFigureCaption);
  $("cfgCheckPageNum").checked = Boolean(g.checkPageNumber);
  $("cfgPageNumAlign").value = g.pageNumberAlign;
  $("cfgPageNumSize").value = g.pageNumberSizePt;
}

function readGeneralConfigFromUI() {
  return {
    skipFirstPagesCount: Math.max(0, Number($("skipFirstPagesInput").value) || 0),
    defaultFont: $("cfgDefaultFont").value.trim() || DEFAULT_GENERAL_CONFIG.defaultFont,
    defaultBodySizePt: Number($("cfgBodySize").value) || DEFAULT_GENERAL_CONFIG.defaultBodySizePt,
    defaultColor: ($("cfgDefaultColorHex").value.trim() || "#000000").toUpperCase(),
    figureNumberMode: $("cfgFigMode").value,
    headingSizes: {
      report_title: Number($("cfgSizeTitle").value) || 24,
      subtitle: DEFAULT_GENERAL_CONFIG.headingSizes.subtitle,
      chapter_title: Number($("cfgSizeChapter").value) || 18,
      heading_1: Number($("cfgSizeH1").value) || 16,
      heading_2: Number($("cfgSizeH2").value) || 14,
      heading_3: Number($("cfgSizeH3").value) || 13,
      heading_4: Number($("cfgSizeH4").value) || 13,
      heading_5: Number($("cfgSizeH5").value) || 12,
      heading_6: Number($("cfgSizeH6").value) || 12
    },
    imageAlignment: $("cfgImgAlign").value,
    imageBeforePt: Number($("cfgImgBefore").value) || 0,
    imageAfterPt: Number($("cfgImgAfter").value) || 0,
    disallowImageInHeading: $("cfgDisallowImgHeading").checked,
    requireFigureCaption: $("cfgRequireFigCap").checked,
    checkPageNumber: $("cfgCheckPageNum").checked,
    pageNumberAlign: $("cfgPageNumAlign").value,
    pageNumberSizePt: Number($("cfgPageNumSize").value) || 12
  };
}

async function saveGeneralConfig() {
  const nextRules = {
    ...(state.customRules || {}),
    general: readGeneralConfigFromUI()
  };
  state.customRules = nextRules;
  await chrome.storage.local.set({ docformatCustomRules: nextRules });
}

async function saveSettings(partial) {
  state.settings = { ...state.settings, ...partial };
  await chrome.storage.local.set({ docformatSettings: state.settings });
}

async function refreshActiveTabStatus() {
  try {
    const res = await sendBg({ type: "GET_ACTIVE_GDOCS_TAB" });
    state.activeTabInfo = res.data;
    if (res.data?.isGoogleDoc) {
      $("docStatusLine").textContent = `Google Docs: ${res.data.title}`;
    } else {
      $("docStatusLine").textContent = "Chưa mở Google Docs (hỗ trợ nạp .docx / dán text)";
    }
  } catch {
    $("docStatusLine").textContent = "Chế độ kiểm tra cục bộ (.docx / văn bản)";
  }
}

async function loadDocumentModel() {
  if (state.scope === "docx") {
    if (!state.uploadedDocxBuffer) {
      throw new Error("Vui lòng chọn một tệp .docx trước khi quét.");
    }
    return parseDocx(state.uploadedDocxBuffer, {
      sourceType: "docx",
      title: state.uploadedDocxName || "Uploaded.docx"
    });
  }

  await refreshActiveTabStatus();
  const info = state.activeTabInfo;

  if (!info?.isGoogleDoc) {
    if (state.scope === "selection" && $("selectionTextInput").value.trim()) {
      return null; // Raw selection fallback
    }
    throw new Error("Hãy mở một tài liệu Google Docs (hoặc chuyển sang tab Tệp DOCX).");
  }

  // Prefer Google Docs API when accessToken is available (gives live startIndex/endIndex)
  if (state.settings.accessToken) {
    try {
      const apiRes = await sendBg({
        type: "GDOCS_API_GET",
        docId: info.docId,
        accessToken: state.settings.accessToken
      });
      return parseGoogleDocJson(apiRes.document);
    } catch {
      // Fallback gracefully to same-origin DOCX export if token expired
    }
  }

  const docxRes = await sendBg({ type: "FETCH_GDOCS_DOCX" });
  const bytes = base64ToUint8Array(docxRes.base64);
  return parseDocx(bytes, {
    sourceType: "gdocs_export",
    docId: docxRes.docId,
    title: docxRes.title
  });
}

async function runAudit(customScope = null) {
  hideBanner();
  const btn = $("btnRunAudit");
  const rescanBtn = $("btnRescan");
  btn.disabled = true;
  if (rescanBtn) rescanBtn.disabled = true;
  btn.textContent = "Đang quét...";

  try {
    const stored = await chrome.storage.local.get(["docformatCustomRules"]);
    state.customRules = stored.docformatCustomRules || null;

    state.lastScanOptions = customScope;
    const effectiveScope = customScope?.scope || state.scope;
    const docModel = await loadDocumentModel();
    state.docModel = docModel;

    let result;
    if (effectiveScope === "selection") {
      const selText = $("selectionTextInput").value.trim();
      if (!selText) {
        throw new Error("Chưa có nội dung chỉ định. Hãy bôi đen trong Docs rồi bấm 'Lấy vùng chọn Docs' hoặc dán văn bản vào ô.");
      }
      if (docModel) {
        result = auditDocument(docModel, {
          scope: "selection",
          selectionText: selText,
          customRules: state.customRules
        });
        if (result.checkedParagraphCount === 0) {
          showBanner("Không khớp đoạn nguyên văn trong Docs — chuyển sang chế độ kiểm tra văn bản thô.", "info");
          result = auditRawTextSelection(selText);
        }
      } else {
        result = auditRawTextSelection(selText);
      }
    } else if (effectiveScope === "section" && docModel) {
      result = auditDocument(docModel, {
        scope: "section",
        sectionStartIndex: customScope.startIndex,
        sectionEndIndex: customScope.endIndex,
        customRules: state.customRules
      });
    } else {
      result = auditDocument(docModel, {
        scope: "full",
        skipFirstPagesCount: Math.max(0, Number($("skipFirstPagesInput").value) || 0),
        customRules: state.customRules
      });
    }

    state.auditResult = result;
    renderAuditResult(result);
    renderOutline(result.outline);
  } catch (err) {
    showBanner(err.message || String(err), "err");
  } finally {
    btn.disabled = false;
    if (rescanBtn) rescanBtn.disabled = false;
    btn.textContent = "Quét định dạng ngay";
  }
}

function getCurrentDocKey() {
  return state.docModel?.docId || state.activeTabInfo?.docId || state.auditResult?.docTitle || "default";
}

function getActiveIssues(result = state.auditResult) {
  if (!result) return [];
  const docKey = getCurrentDocKey();
  return result.issues.filter((iss) => !state.ignoredKeys.has(buildIssueIgnoreKey(docKey, iss)));
}

async function saveIgnoredKeys() {
  await chrome.storage.local.set({ docformatIgnoredKeys: Array.from(state.ignoredKeys) });
}

function renderAuditResult(result) {
  $("summaryCard").classList.remove("hidden");
  $("filterBar").classList.remove("hidden");
  $("quickFilterPills").classList.remove("hidden");
  $("secondaryExportBar").classList.remove("hidden");

  const activeIssues = getActiveIssues(result);
  const ignoredCount = result.issues.length - activeIssues.length;
  const { score, summary } = computeIssueSummary(activeIssues, result.checkedParagraphCount);

  $("scoreValue").textContent = score;
  $("statError").textContent = summary.error;
  $("statWarn").textContent = summary.warning;
  $("statInfo").textContent = summary.info;
  $("statFixable").textContent = summary.fixable;

  $("qCountImgCap").textContent = activeIssues.filter((i) => i.category === "image_missing_caption").length;
  $("qCountImgHead").textContent = activeIssues.filter((i) => i.category === "image_in_heading").length;
  $("qCountEmDash").textContent = activeIssues.filter((i) => i.category === "ai_em_dash").length;
  $("qCountHeading").textContent = activeIssues.filter(
    (i) => i.category === "heading_hierarchy" || i.category === "missing_style"
  ).length;

  $("ignoredCountLabel").textContent = ignoredCount;
  $("ignoredBar").classList.toggle("hidden", ignoredCount === 0);

  const scopeLabel =
    result.scope === "selection"
      ? "Khối chỉ định"
      : result.scope === "section"
      ? "Mục đã chọn"
      : "Toàn tài liệu";

  $("summaryMeta").textContent = `${result.docTitle} • Phạm vi: ${scopeLabel} (${result.checkedParagraphCount}/${result.totalParagraphCount} đoạn)`;

  const fixAllBtn = $("btnFixAll");
  $("fixableCountBadge").textContent = summary.fixable;
  if (summary.fixable > 0) {
    fixAllBtn.classList.remove("hidden");
  } else {
    fixAllBtn.classList.add("hidden");
  }

  // Populate category filter
  const catSel = $("categoryFilter");
  const prevVal = catSel.value;
  const counts = new Map();
  for (const iss of activeIssues) {
    counts.set(iss.category, (counts.get(iss.category) || 0) + 1);
  }
  catSel.innerHTML = `<option value="all">Tất cả loại lỗi (${activeIssues.length})</option>`;
  for (const [cat, cnt] of counts.entries()) {
    const opt = document.createElement("option");
    opt.value = cat;
    opt.textContent = `${RULE_CATEGORY_LABELS[cat] || cat} (${cnt})`;
    catSel.appendChild(opt);
  }
  if (counts.has(prevVal)) catSel.value = prevVal;

  renderFilteredIssues();
}

function renderFilteredIssues() {
  const listEl = $("issuesList");
  const result = state.auditResult;
  if (!result) return;

  const docKey = getCurrentDocKey();
  const showIgnored = $("showIgnoredCheck")?.checked;
  const cat = $("categoryFilter").value;
  const query = $("issueSearchInput").value.trim().toLowerCase();
  const onlyFix = $("onlyFixableCheck").checked;

  const filtered = result.issues.filter((iss) => {
    const isIgnored = state.ignoredKeys.has(buildIssueIgnoreKey(docKey, iss));
    if (!showIgnored && isIgnored) return false;
    if (state.quickFilter === "heading") {
      if (iss.category !== "heading_hierarchy" && iss.category !== "missing_style") return false;
    } else if (state.quickFilter !== "all" && iss.category !== state.quickFilter) {
      return false;
    }
    if (cat !== "all" && iss.category !== cat) return false;
    if (onlyFix && !iss.fixable) return false;
    if (query) {
      const hay = `${iss.title} ${iss.description} ${iss.snippet} ${iss.componentId}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">✅</div>
        <div class="empty-title">${getActiveIssues(result).length === 0 ? "Tài liệu đạt chuẩn 100%!" : "Không có lỗi khớp bộ lọc"}</div>
        <div class="empty-desc">Không phát hiện lỗi định dạng nào trong danh sách hiện tại.</div>
      </div>`;
    return;
  }

  const groups = groupIssuesByLocation(filtered);

  listEl.innerHTML = groups
    .map((grp) => {
      const sevClass = grp.severity === "error" ? "err" : grp.severity === "warning" ? "warn" : "info";
      const sevText = grp.severity === "error" ? "LỖI" : grp.severity === "warning" ? "CẢNH BÁO" : "GỢI Ý";
      const locTag =
        grp.paragraphIndex !== null && grp.paragraphIndex !== undefined
          ? `Đoạn #${grp.paragraphIndex + 1}`
          : "Toàn trang";

      const allIgnored = grp.issues.every((iss) =>
        state.ignoredKeys.has(buildIssueIgnoreKey(docKey, iss))
      );

      // Single-issue card (compact)
      if (grp.issues.length === 1) {
        const iss = grp.issues[0];
        const isIgnored = state.ignoredKeys.has(buildIssueIgnoreKey(docKey, iss));
        return `
          <article class="issue-card ${iss.severity}" style="${isIgnored ? "opacity: 0.6;" : ""}" data-group-id="${escapeHtml(grp.groupId)}">
            <div class="issue-head">
              <div class="badges">
                <span class="badge ${sevClass}">${sevText}</span>
                <span class="badge">${escapeHtml(locTag)}</span>
                <span class="badge">${escapeHtml(iss.componentId || "general")}</span>
                ${isIgnored ? `<span class="badge">Đã bỏ qua</span>` : ""}
              </div>
            </div>
            <div class="issue-title">${escapeHtml(iss.title)}</div>
            <div class="issue-desc">${escapeHtml(iss.description)}</div>
            <div class="diff-row">
              <div class="diff-pill diff-curr"><strong>Hiện tại:</strong> ${escapeHtml(iss.currentValue)}</div>
              <div class="diff-pill diff-exp"><strong>Chuẩn:</strong> ${escapeHtml(iss.expectedValue)}</div>
            </div>
            ${iss.snippet ? `<div class="snippet">${escapeHtml(iss.snippet)}</div>` : ""}
            <div class="issue-actions">
              ${
                (iss.locateText || iss.snippet || iss.scrollRatio !== null) && state.activeTabInfo?.isGoogleDoc
                  ? `<button class="btn-xs btn-locate" data-snippet="${escapeHtml(iss.locateText || iss.snippet)}" data-scroll-ratio="${iss.scrollRatio ?? ""}" data-page-hint="${iss.pageHint ?? ""}" data-y-ratio="${iss.yRatioInPage ?? ""}" data-error-title="${escapeHtml(iss.title)}">🎯 Nhảy tới đoạn</button>`
                  : ""
              }
              <button class="btn-xs btn-toggle-ignore" data-issue-id="${escapeHtml(iss.id)}">${isIgnored ? "↩ Khôi phục" : "🙈 Bỏ qua"}</button>
              ${
                iss.fixable && !isIgnored
                  ? `<button class="btn-xs btn-fix-one" style="background: var(--success); color: #fff; border-color: transparent;" data-issue-id="${escapeHtml(iss.id)}">✨ ${escapeHtml(iss.fixLabel)}</button>`
                  : ""
              }
            </div>
          </article>`;
      }

      // Multi-issue grouped card for the same location
      const activeGroupFixables = grp.issues.filter(
        (iss) => iss.fixable && !state.ignoredKeys.has(buildIssueIgnoreKey(docKey, iss))
      );
      const groupIssueIds = grp.issues.map((i) => i.id).join(",");

      return `
        <article class="issue-card ${grp.severity}" style="${allIgnored ? "opacity: 0.6;" : ""}" data-group-id="${escapeHtml(grp.groupId)}">
          <div class="issue-head">
            <div class="badges">
              <span class="badge ${sevClass}">${sevText}</span>
              <span class="badge">${escapeHtml(locTag)}</span>
              <span class="badge">${escapeHtml(grp.componentId)}</span>
              <span class="badge ${sevClass}">${grp.issues.length} lỗi cùng vị trí</span>
            </div>
          </div>
          ${grp.snippet ? `<div class="snippet">${escapeHtml(grp.snippet)}</div>` : ""}
          <div class="sub-issues">
            ${grp.issues
              .map((iss) => {
                const isIgnored = state.ignoredKeys.has(buildIssueIgnoreKey(docKey, iss));
                const sCls = iss.severity === "error" ? "err" : iss.severity === "warning" ? "warn" : "info";
                return `
                  <div class="sub-issue-item" style="${isIgnored ? "opacity: 0.55;" : ""}">
                    <div class="sub-issue-top">
                      <div class="sub-issue-title">
                        <span class="badge ${sCls}" style="margin-right:4px;">${iss.severity === "error" ? "Lỗi" : iss.severity === "warning" ? "Cảnh báo" : "Gợi ý"}</span>
                        ${escapeHtml(iss.title)}
                      </div>
                      <div class="btn-group-xs">
                        <button class="btn-xs btn-toggle-ignore" title="${isIgnored ? "Khôi phục" : "Bỏ qua lỗi này"}" data-issue-id="${escapeHtml(iss.id)}">${isIgnored ? "↩" : "🙈"}</button>
                        ${
                          iss.fixable && !isIgnored
                            ? `<button class="btn-xs btn-fix-one" style="background: var(--success); color: #fff; border-color: transparent;" data-issue-id="${escapeHtml(iss.id)}">✨ Sửa</button>`
                            : ""
                        }
                      </div>
                    </div>
                    <div class="sub-issue-diff">
                      <span style="color: var(--err);">${escapeHtml(iss.currentValue)}</span>
                      →
                      <span style="color: var(--success);">${escapeHtml(iss.expectedValue)}</span>
                    </div>
                  </div>`;
              })
              .join("")}
          </div>
          <div class="issue-actions">
            ${
              (grp.locateText || grp.snippet || grp.scrollRatio !== null) && state.activeTabInfo?.isGoogleDoc
                ? `<button class="btn-xs btn-locate" data-snippet="${escapeHtml(grp.locateText || grp.snippet)}" data-scroll-ratio="${grp.scrollRatio ?? ""}" data-page-hint="${grp.pageHint ?? ""}" data-y-ratio="${grp.yRatioInPage ?? ""}" data-error-title="${escapeHtml(`${grp.issues.length} lỗi cùng đoạn`)}">🎯 Nhảy tới đoạn</button>`
                : ""
            }
            <button class="btn-xs btn-ignore-group" data-issue-ids="${escapeHtml(groupIssueIds)}">${allIgnored ? "↩ Khôi phục nhóm" : "🙈 Bỏ qua tất cả"}</button>
            ${
              activeGroupFixables.length > 0
                ? `<button class="btn-xs btn-fix-group" style="background: var(--success); color: #fff; border-color: transparent;" data-issue-ids="${escapeHtml(activeGroupFixables.map((i) => i.id).join(","))}">✨ Sửa hết (${activeGroupFixables.length})</button>`
                : ""
            }
          </div>
        </article>`;
    })
    .join("");
}

function renderOutline(outline = []) {
  const el = $("outlineList");
  if (!outline || outline.length === 0) {
    el.innerHTML = `<div class="empty-state"><div class="empty-desc">Không tìm thấy Chương / Heading / Figure / Table nào.</div></div>`;
    return;
  }

  el.innerHTML = outline
    .map((item, idx) => {
      const nextItem = outline[idx + 1];
      const endIdx = nextItem ? nextItem.paragraphIndex - 1 : (state.auditResult?.totalParagraphCount ?? item.paragraphIndex + 20);
      const indentPx = Math.min(4, item.level) * 14;
      return `
        <div class="outline-item ${item.hasHeadingMismatch ? "bad" : ""}" style="margin-left:${indentPx}px">
          <div class="outline-label">
            <div class="badges">
              <span class="badge">${escapeHtml(item.componentId)}</span>
              <span class="badge">${escapeHtml(item.namedStyleType)}</span>
              ${item.hasHeadingMismatch ? `<span class="badge err">Sai cấp!</span>` : ""}
            </div>
            <div class="outline-text">${escapeHtml(item.text)}</div>
          </div>
          <div class="btn-group-xs">
            ${
              (item.locateText || item.scrollRatio !== undefined) && state.activeTabInfo?.isGoogleDoc
                ? `<button class="btn-xs btn-locate-outline" data-snippet="${escapeHtml(item.locateText || "")}" data-scroll-ratio="${item.scrollRatio ?? ""}" data-page-hint="${item.pageHint ?? ""}" data-y-ratio="${item.yRatioInPage ?? ""}" data-error-title="${escapeHtml(item.componentId)}">🎯 Nhảy tới</button>`
                : ""
            }
            <button class="btn-xs btn-scan-section" data-start="${item.paragraphIndex}" data-end="${endIdx}">Quét mục</button>
          </div>
        </div>`;
    })
    .join("");
}

function renderRulesTable() {
  const view = state.activeRuleView;
  const q = $("ruleSearchInput").value.trim().toLowerCase();
  const container = $("rulesTableContainer");

  if (view === "components") {
    const rows = COMPONENT_STYLES.filter((r) =>
      `${r.name} ${r.font} ${r.styleLabel} ${r.alignment}`.toLowerCase().includes(q)
    );
    container.innerHTML = `
      <table class="rules-table">
        <thead><tr><th>#</th><th>Thành phần</th><th>Font</th><th>Size</th><th>Kiểu</th><th>Lề</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (r) => `<tr><td>${r.stt}</td><td><strong>${escapeHtml(r.name)}</strong></td><td>${escapeHtml(r.font)}</td><td>${r.sizePt}pt</td><td>${escapeHtml(r.styleLabel)}</td><td>${escapeHtml(r.alignment)}</td></tr>`
            )
            .join("")}
        </tbody>
      </table>`;
  } else if (view === "spacing") {
    const rows = SPACING_RULES.filter((r) => r.name.toLowerCase().includes(q));
    container.innerHTML = `
      <table class="rules-table">
        <thead><tr><th>Thành phần</th><th>Line</th><th>Before</th><th>After</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (r) => `<tr><td><strong>${escapeHtml(r.name)}</strong></td><td>${r.lineSpacing}</td><td>${r.beforePt} pt</td><td>${r.afterPt} pt</td></tr>`
            )
            .join("")}
        </tbody>
      </table>`;
  } else if (view === "layout") {
    const entries = [
      ["Paper Size", `${PAGE_LAYOUT_RULES.paperSize} (${PAGE_LAYOUT_RULES.paperWidthCm} × ${PAGE_LAYOUT_RULES.paperHeightCm} cm)`],
      ["Orientation", PAGE_LAYOUT_RULES.orientation],
      ["Left Margin", `${PAGE_LAYOUT_RULES.marginLeftCm} cm`],
      ["Right / Top / Bottom Margin", `${PAGE_LAYOUT_RULES.marginRightCm} / ${PAGE_LAYOUT_RULES.marginTopCm} / ${PAGE_LAYOUT_RULES.marginBottomCm} cm`],
      ["Header / Footer Distance", `${PAGE_LAYOUT_RULES.headerDistanceCm} / ${PAGE_LAYOUT_RULES.footerDistanceCm} cm`],
      ["First Line Indent", `${PAGE_LAYOUT_RULES.firstLineIndentCm} cm`],
      ["Heading Indent", `${PAGE_LAYOUT_RULES.headingIndentCm} cm`],
      ["Bullet Indent / Hanging", `${PAGE_LAYOUT_RULES.bulletIndentCm} / ${PAGE_LAYOUT_RULES.bulletHangingIndentCm} cm`],
      ["Reference Hanging Indent", `${PAGE_LAYOUT_RULES.referenceHangingIndentCm} cm`],
      ["Default Font & Size", `${PAGE_LAYOUT_RULES.defaultFont}, ${PAGE_LAYOUT_RULES.defaultFontSizePt} pt`],
      ["Default Line Spacing & Align", `${PAGE_LAYOUT_RULES.defaultLineSpacing}, ${PAGE_LAYOUT_RULES.defaultAlignment}`],
      ["Font Color / Page Background", `${PAGE_LAYOUT_RULES.fontColor} / ${PAGE_LAYOUT_RULES.pageBackground}`]
    ].filter(([k, v]) => `${k} ${v}`.toLowerCase().includes(q));

    container.innerHTML = `
      <table class="rules-table">
        <thead><tr><th>Thuộc tính</th><th>Giá trị chuẩn</th></tr></thead>
        <tbody>${entries.map(([k, v]) => `<tr><td><strong>${escapeHtml(k)}</strong></td><td>${escapeHtml(v)}</td></tr>`).join("")}</tbody>
      </table>`;
  } else if (view === "numbering") {
    const rows = NUMBERING_POSITION_RULES.filter((r) =>
      `${r.component} ${r.sample} ${r.position}`.toLowerCase().includes(q)
    );
    container.innerHTML = `
      <table class="rules-table">
        <thead><tr><th>Thành phần</th><th>Mẫu</th><th>Vị trí</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td><strong>${escapeHtml(r.component)}</strong></td><td><code>${escapeHtml(r.sample)}</code></td><td>${escapeHtml(r.position)}</td></tr>`).join("")}</tbody>
      </table>`;
  } else {
    const rows = WORD_SETUP_RULES.filter((r) => `${r.label} ${r.expected}`.toLowerCase().includes(q));
    container.innerHTML = `
      <table class="rules-table">
        <thead><tr><th>Thiết lập</th><th>Yêu cầu</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td><strong>${escapeHtml(r.label)}</strong></td><td>${escapeHtml(r.expected)}</td></tr>`).join("")}</tbody>
      </table>`;
  }
}

async function applyFixes(issuesToFix) {
  if (!state.docModel) {
    showBanner("Chế độ văn bản thô không ghi ngược được vào Docs — hãy dùng kết hợp với tài liệu Google Docs hoặc tệp .docx.", "err");
    return;
  }

  const actions = collectFixActionsForIssues(issuesToFix);
  if (actions.length === 0) {
    showBanner("Không có hành động sửa tự động nào cho các lỗi đã chọn.", "info");
    return;
  }

  const mode = state.settings.fixMode || "auto";
  const hasAppsScript = Boolean(state.settings.appsScriptUrl);
  const hasOAuth = Boolean(state.settings.accessToken);
  const isLiveGDoc = Boolean(state.activeTabInfo?.isGoogleDoc && state.docModel.docId);

  try {
    // 1. Apps Script Web App Bridge
    if (isLiveGDoc && (mode === "apps_script" || (mode === "auto" && hasAppsScript))) {
      if (!hasAppsScript) throw new Error("Chưa cấu hình Apps Script Web App URL.");
      const payloadActions = compileAppsScriptActions(state.docModel, actions);
      const res = await sendBg({
        type: "APPS_SCRIPT_BRIDGE_CALL",
        webAppUrl: state.settings.appsScriptUrl,
        payload: { docId: state.docModel.docId, actions: payloadActions }
      });
      showBanner(`Đã sửa trực tiếp ${res.data.applied || actions.length} thao tác trên Google Docs qua Apps Script! Đang quét lại...`, "ok");
      await runAudit();
      return;
    }

    // 2. Google Docs REST API (OAuth2)
    if (isLiveGDoc && (mode === "gdocs_api" || (mode === "auto" && hasOAuth))) {
      if (!hasOAuth) throw new Error("Chưa đăng nhập Google OAuth / thiếu Access Token.");
      let apiDocModel = state.docModel;
      if (apiDocModel.sourceType !== "gdocs_api") {
        const apiRes = await sendBg({
          type: "GDOCS_API_GET",
          docId: state.activeTabInfo.docId,
          accessToken: state.settings.accessToken
        });
        apiDocModel = parseGoogleDocJson(apiRes.document);
        // Re-run audit on API model so paragraph indices match startIndex/endIndex
        const freshAudit = auditDocument(apiDocModel, {
          scope: state.auditResult?.scope || "full",
          selectionText: $("selectionTextInput").value.trim(),
          customRules: state.customRules
        });
        const targetIds = new Set(issuesToFix.map((x) => `${x.category}:${x.paragraphIndex}`));
        const matchedIssues = freshAudit.issues.filter((x) => targetIds.has(`${x.category}:${x.paragraphIndex}`));
        const apiActions = collectFixActionsForIssues(matchedIssues.length ? matchedIssues : freshAudit.issues);
        const requests = compileBatchUpdateRequests(apiDocModel, apiActions);
        if (requests.length > 0) {
          await sendBg({
            type: "GDOCS_API_BATCH_UPDATE",
            docId: apiDocModel.docId,
            accessToken: state.settings.accessToken,
            requests
          });
        }
      } else {
        const requests = compileBatchUpdateRequests(apiDocModel, actions);
        if (requests.length > 0) {
          await sendBg({
            type: "GDOCS_API_BATCH_UPDATE",
            docId: apiDocModel.docId,
            accessToken: state.settings.accessToken,
            requests
          });
        }
      }
      showBanner(`Đã ghi ${actions.length} bản sửa lên Google Docs qua Docs API! Đang quét lại...`, "ok");
      await runAudit();
      return;
    }

    // 3. Patch DOCX in memory & offer download
    if (state.docModel._docxContext) {
      const patchedBytes = await applyFixesToDocx(state.docModel, actions);
      state.uploadedDocxBuffer = patchedBytes;
      const reParsed = await parseDocx(patchedBytes, {
        sourceType: state.docModel.sourceType,
        docId: state.docModel.docId,
        title: state.docModel.title
      });
      state.docModel = reParsed;
      const fresh = auditDocument(reParsed, {
        scope: state.auditResult?.scope || "full",
        selectionText: $("selectionTextInput").value.trim(),
        customRules: state.customRules
      });
      state.auditResult = fresh;
      renderAuditResult(fresh);
      renderOutline(fresh.outline);
      showBanner(
        `Đã áp dụng ${actions.length} bản sửa vào bản DOCX! Bấm "⬇ Tải DOCX đã sửa" (hoặc cấu hình Apps Script / OAuth ở tab Kết nối để sửa thẳng trên Google Docs).`,
        "ok"
      );
      return;
    }

    throw new Error("Không có phương thức ghi sửa khả dụng.");
  } catch (err) {
    showBanner(err.message || String(err), "err");
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

async function handleDownloadFixedDocx() {
  if (!state.docModel?._docxContext) {
    showBanner("Chưa có dữ liệu DOCX để tải xuống.", "err");
    return;
  }
  const fixable = getActiveIssues().filter((i) => i.fixable);
  const actions = collectFixActionsForIssues(fixable);
  const bytes = actions.length > 0
    ? await applyFixesToDocx(state.docModel, actions)
    : await applyFixesToDocx(state.docModel, []);
  const safeName = (state.docModel.title || "report").replace(/[\\/:*?"<>|]/g, "_");
  downloadBlob(
    new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    }),
    `${safeName}_fixed.docx`
  );
}

function handleExportMarkdownReport() {
  const res = state.auditResult;
  if (!res) return;
  const lines = [
    `# Báo cáo kiểm tra định dạng: ${res.docTitle}`,
    `- **Điểm tuân thủ:** ${res.score}/100`,
    `- **Phạm vi:** ${res.scope} (${res.checkedParagraphCount}/${res.totalParagraphCount} đoạn)`,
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
  downloadBlob(new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" }), `${safeName}_audit.md`);
}

function wireEvents() {
  // Tabs
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      $(`tab-${btn.dataset.tab}`).classList.add("active");
    });
  });

  // Scope Switcher
  document.querySelectorAll(".scope-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".scope-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.scope = btn.dataset.scope;
      $("selectionBox").classList.toggle("hidden", state.scope !== "selection");
      $("docxUploadBox").classList.toggle("hidden", state.scope !== "docx");
    });
  });

  $("btnRefreshTab").addEventListener("click", refreshActiveTabStatus);

  $("btnCaptureSelection").addEventListener("click", async () => {
    try {
      const res = await sendBg({ type: "GET_GDOCS_SELECTION" });
      if (res.text) {
        $("selectionTextInput").value = res.text;
        showBanner("Đã lấy nội dung vùng chọn từ Google Docs!", "ok");
      } else {
        showBanner("Google Docs không trả về vùng chọn tự động — hãy bấm Ctrl+C trên đoạn đang bôi đen rồi bấm 'Dán Clipboard'.", "info");
      }
    } catch (err) {
      showBanner(err.message, "err");
    }
  });

  $("btnPasteClipboard").addEventListener("click", async () => {
    try {
      const txt = await navigator.clipboard.readText();
      $("selectionTextInput").value = txt || "";
      if (txt) showBanner("Đã dán nội dung từ Clipboard.", "ok");
    } catch {
      showBanner("Trình duyệt chặn đọc Clipboard tự động — hãy bấm Ctrl+V vào ô nhập.", "info");
    }
  });

  $("docxFileInput").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    state.uploadedDocxName = file.name;
    state.uploadedDocxBuffer = new Uint8Array(await file.arrayBuffer());
    $("docxFileName").innerHTML = `Đã nạp: <strong>${escapeHtml(file.name)}</strong>`;
  });

  $("btnRunAudit").addEventListener("click", () => runAudit());
  $("btnRescan").addEventListener("click", () => runAudit(state.lastScanOptions));
  $("btnFixAll").addEventListener("click", () => {
    const fixable = getActiveIssues().filter((i) => i.fixable);
    applyFixes(fixable);
  });

  $("btnDownloadFixedDocx").addEventListener("click", handleDownloadFixedDocx);
  $("btnExportReportMd").addEventListener("click", handleExportMarkdownReport);

  $("categoryFilter").addEventListener("change", renderFilteredIssues);
  $("issueSearchInput").addEventListener("input", renderFilteredIssues);
  $("onlyFixableCheck").addEventListener("change", renderFilteredIssues);
  $("showIgnoredCheck").addEventListener("change", renderFilteredIssues);
  document.querySelectorAll(".quick-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".quick-pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      state.quickFilter = pill.dataset.qcat || "all";
      renderFilteredIssues();
    });
  });
  $("btnClearIgnored").addEventListener("click", async () => {
    const docKey = getCurrentDocKey();
    for (const k of Array.from(state.ignoredKeys)) {
      if (k.startsWith(`${docKey}::`)) state.ignoredKeys.delete(k);
    }
    await saveIgnoredKeys();
    if (state.auditResult) renderAuditResult(state.auditResult);
  });

  // Delegated actions on issue cards
  $("issuesList").addEventListener("click", async (e) => {
    const ignoreBtn = e.target.closest(".btn-toggle-ignore");
    if (ignoreBtn) {
      const issue = state.auditResult?.issues.find((i) => i.id === ignoreBtn.dataset.issueId);
      if (issue) {
        const key = buildIssueIgnoreKey(getCurrentDocKey(), issue);
        if (state.ignoredKeys.has(key)) {
          state.ignoredKeys.delete(key);
        } else {
          state.ignoredKeys.add(key);
        }
        await saveIgnoredKeys();
        renderAuditResult(state.auditResult);
      }
      return;
    }

    const locateBtn = e.target.closest(".btn-locate");
    if (locateBtn) {
      try {
        const rawRatio = locateBtn.dataset.scrollRatio;
        const scrollRatio = rawRatio !== "" && rawRatio !== undefined ? Number(rawRatio) : null;
        const rawPage = locateBtn.dataset.pageHint;
        const pageHint = rawPage !== "" && rawPage !== undefined ? Number(rawPage) : null;
        const rawY = locateBtn.dataset.yRatio;
        const yRatioInPage = rawY !== "" && rawY !== undefined ? Number(rawY) : null;
        const res = await sendBg({
          type: "LOCATE_IN_GDOCS",
          snippet: locateBtn.dataset.snippet,
          scrollRatio,
          pageHint,
          yRatioInPage,
          errorTitle: locateBtn.dataset.errorTitle || ""
        });
        showBanner(
          res.jumped
            ? "Đã tự động nhảy tới đoạn lỗi trong Google Docs!"
            : res.scrolled
            ? "Đã cuộn tới vùng lỗi & copy đoạn tìm kiếm (nhấn Ctrl+F → Ctrl+V để tô sáng chính xác)."
            : "Đã copy đoạn lỗi — nhấn Ctrl+F rồi Ctrl+V trong Google Docs để nhảy tới.",
          res.jumped || res.scrolled ? "ok" : "info"
        );
      } catch (err) {
        showBanner(err.message, "err");
      }
      return;
    }

    const ignoreGroupBtn = e.target.closest(".btn-ignore-group");
    if (ignoreGroupBtn) {
      const ids = new Set((ignoreGroupBtn.dataset.issueIds || "").split(",").filter(Boolean));
      const groupIssues = (state.auditResult?.issues || []).filter((i) => ids.has(i.id));
      const docKey = getCurrentDocKey();
      const allIgnored = groupIssues.every((i) => state.ignoredKeys.has(buildIssueIgnoreKey(docKey, i)));
      for (const i of groupIssues) {
        const key = buildIssueIgnoreKey(docKey, i);
        if (allIgnored) state.ignoredKeys.delete(key);
        else state.ignoredKeys.add(key);
      }
      await saveIgnoredKeys();
      renderAuditResult(state.auditResult);
      return;
    }

    const fixGroupBtn = e.target.closest(".btn-fix-group");
    if (fixGroupBtn) {
      const ids = new Set((fixGroupBtn.dataset.issueIds || "").split(",").filter(Boolean));
      const groupIssues = (state.auditResult?.issues || []).filter((i) => ids.has(i.id));
      if (groupIssues.length > 0) await applyFixes(groupIssues);
      return;
    }

    const fixBtn = e.target.closest(".btn-fix-one");
    if (fixBtn) {
      const issue = state.auditResult?.issues.find((i) => i.id === fixBtn.dataset.issueId);
      if (issue) await applyFixes([issue]);
    }
  });

  // Delegated scan-section & jump from Outline tab
  $("outlineList").addEventListener("click", async (e) => {
    const locateBtn = e.target.closest(".btn-locate-outline");
    if (locateBtn) {
      try {
        const rawRatio = locateBtn.dataset.scrollRatio;
        const scrollRatio = rawRatio !== "" && rawRatio !== undefined ? Number(rawRatio) : null;
        const rawPage = locateBtn.dataset.pageHint;
        const pageHint = rawPage !== "" && rawPage !== undefined ? Number(rawPage) : null;
        const rawY = locateBtn.dataset.yRatio;
        const yRatioInPage = rawY !== "" && rawY !== undefined ? Number(rawY) : null;
        await sendBg({
          type: "LOCATE_IN_GDOCS",
          snippet: locateBtn.dataset.snippet,
          scrollRatio,
          pageHint,
          yRatioInPage,
          errorTitle: locateBtn.dataset.errorTitle || ""
        });
      } catch (err) {
        showBanner(err.message, "err");
      }
      return;
    }

    const secBtn = e.target.closest(".btn-scan-section");
    if (!secBtn) return;
    const startIndex = Number(secBtn.dataset.start);
    const endIndex = Number(secBtn.dataset.end);
    document.querySelector('.tab[data-tab="audit"]').click();
    await runAudit({ scope: "section", startIndex, endIndex });
  });

  // Rules tabs & General Config
  $("skipFirstPagesInput").addEventListener("change", saveGeneralConfig);
  $("skipFirstPagesInput").addEventListener("input", saveGeneralConfig);
  $("cfgDefaultColorPicker").addEventListener("input", (e) => {
    $("cfgDefaultColorHex").value = e.target.value.toUpperCase();
  });
  $("cfgDefaultColorHex").addEventListener("input", (e) => {
    if (/^#[0-9a-f]{6}$/i.test(e.target.value.trim())) {
      $("cfgDefaultColorPicker").value = e.target.value.trim();
    }
  });
  $("btnSaveGeneralCfg").addEventListener("click", async () => {
    await saveGeneralConfig();
    showBanner("Đã lưu cấu hình chung! Bấm 'Quét định dạng ngay' để áp dụng.", "ok");
    document.querySelector('.tab[data-tab="audit"]').click();
  });
  $("btnResetGeneralCfg").addEventListener("click", async () => {
    const nextRules = { ...(state.customRules || {}) };
    delete nextRules.general;
    state.customRules = nextRules;
    await chrome.storage.local.set({ docformatCustomRules: nextRules });
    syncGeneralConfigToUI();
    showBanner("Đã khôi phục cấu hình chung về mặc định.", "info");
  });

  document.querySelectorAll(".rule-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".rule-pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      state.activeRuleView = pill.dataset.ruleview;
      renderRulesTable();
    });
  });
  $("ruleSearchInput").addEventListener("input", renderRulesTable);
  $("btnOpenFullRules").addEventListener("click", () => {
    sendBg({ type: "OPEN_RULES_VIEWER" }).catch(() => {});
  });

  // Settings
  $("fixModeSelect").addEventListener("change", (e) => saveSettings({ fixMode: e.target.value }));
  $("btnSaveAppsScript").addEventListener("click", async () => {
    await saveSettings({ appsScriptUrl: $("appsScriptUrlInput").value.trim() });
    showBanner("Đã lưu Apps Script Web App URL.", "ok");
    document.querySelector('.tab[data-tab="audit"]').click();
  });

  $("btnCopyAppsScript").addEventListener("click", async () => {
    try {
      const resp = await fetch(chrome.runtime.getURL("src/shared/Code.gs.txt"));
      const txt = await resp.text();
      await navigator.clipboard.writeText(txt);
      showBanner("Đã copy toàn bộ mã Apps Script Code.gs vào Clipboard!", "ok");
    } catch {
      showBanner("Không copy được tự động — hãy mở tệp apps-script/Code.gs trong thư mục tool.", "info");
    }
  });

  $("btnCopyRedirect").addEventListener("click", async () => {
    await navigator.clipboard.writeText($("oauthRedirectInput").value);
    showBanner("Đã copy Redirect URI.", "ok");
  });

  $("btnSaveOAuth").addEventListener("click", async () => {
    await saveSettings({
      oauthClientId: $("oauthClientIdInput").value.trim(),
      accessToken: $("manualTokenInput").value.trim()
    });
    showBanner("Đã lưu cấu hình Google Docs OAuth.", "ok");
  });

  $("btnOAuthLogin").addEventListener("click", async () => {
    const clientId = $("oauthClientIdInput").value.trim();
    try {
      await saveSettings({ oauthClientId: clientId });
      const res = await sendBg({ type: "OAUTH_AUTHENTICATE", clientId });
      $("manualTokenInput").value = res.tokenData.accessToken;
      await saveSettings({ accessToken: res.tokenData.accessToken });
      showBanner("Đăng nhập Google OAuth thành công!", "ok");
    } catch (err) {
      showBanner(err.message, "err");
    }
  });
}

(async function init() {
  wireEvents();
  await loadSavedState();
  await refreshActiveTabStatus();
  renderRulesTable();
})();
