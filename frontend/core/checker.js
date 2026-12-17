import { desktop } from "../desktop.js";
import {
  COMPONENT_STYLES,
  RULE_CATEGORIES,
  RULE_CATEGORY_LABELS,
  getComponentRule,
  getSpacingRule,
  getPageLayoutRules,
  checkEnabled,
  getGeneralConfig
} from "./rules.js";
import { computeIssueSummary } from "./fixer.js";
import { pagePlan } from "./pagination.js";
import { findDescendants } from "./xml.js";

export const captionCategories = [RULE_CATEGORIES.FIGURE_NUMBERING, RULE_CATEGORIES.TABLE_NUMBERING, RULE_CATEGORIES.IMAGE_MISSING_CAPTION];

function previewText(text, max = 90) {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function createIssue({
  id,
  category,
  severity = "error", // error | warning | info
  paragraphIndex = null,
  componentId = null,
  title,
  description,
  currentValue,
  expectedValue,
  snippet,
  pageHint = null,
  fixable = false,
  fixLabel = "Sửa lỗi này",
  fixActions = []
}) {
  return {
    id,
    category,
    categoryLabel: RULE_CATEGORY_LABELS[category] || category,
    severity,
    paragraphIndex,
    componentId,
    title,
    description,
    currentValue: String(currentValue ?? "—"),
    expectedValue: String(expectedValue ?? "—"),
    snippet: snippet ?? "",
    pageHint,
    fixable: fixable && fixActions.length > 0,
    fixLabel,
    fixActions
  };
}

/**
 * Builds a structural outline (Chapters, Headings 1-6, Figures, Tables)
 * for UI navigation and section-based scanning.
 */
function buildDocumentOutline(classifiedParagraphs) {
  const items = [];
  for (const p of classifiedParagraphs) {
    if (
      p.componentId === "report_title" ||
      p.componentId === "chapter_title" ||
      p.componentId === "appendix_title" ||
      p.componentId === "toc_title" ||
      p.componentId === "abstract_title" ||
      /^heading_[1-6]$/.test(p.componentId) ||
      p.componentId === "figure_caption" ||
      p.componentId === "table_caption"
    ) {
      items.push({
        paragraphIndex: p.index,
        componentId: p.componentId,
        text: previewText(p.text, 75),
        namedStyleType: p.namedStyleType,
        level:
          p.componentId === "chapter_title" || p.componentId === "appendix_title"
            ? 0
            : p.headingMeta?.expectedLevel ?? 1,
        hasHeadingMismatch:
          Boolean(p.headingMeta?.expectedLevel) &&
          p.headingMeta?.actualLevel !== p.headingMeta?.expectedLevel
      });
    }
  }
  return items;
}

export function sectionRange(outline, index, totalParagraphs) {
  const item = outline[index];
  const caption = entry => ["figure_caption", "table_caption"].includes(entry.componentId);
  const next = outline.slice(index + 1).find(entry =>
    caption(item) || (!caption(entry) && entry.level <= item.level));
  return {
    scope: "section",
    sectionStartIndex: item.paragraphIndex,
    sectionEndIndex: (next?.paragraphIndex ?? totalParagraphs) - 1
  };
}

/**
 * Main Audit Function
 * @param {object} docModel
 * @param {object} options
 *   - scope: 'full' | 'section'
 *   - sectionStartIndex: number (for scope === 'section')
 *   - sectionEndIndex: number (for scope === 'section')
 *   - customRules: optional overrides
 *   - checkIndents: boolean (default true)
 *   - checkSpacing: boolean (default true)
 */
export async function auditDocument(docModel, options = {}) {
  const scope = options.scope || "full";
  const customRules = options.customRules || null;
  const general = getGeneralConfig(customRules);
  const rawSkipCount =
    options.skipFirstPagesCount !== undefined
      ? Number(options.skipFirstPagesCount)
      : options.skipFirstPage
      ? 1
      : Number(general.skipFirstPagesCount || 0);
  const skipFirstPagesCount = Math.max(0, Number.isFinite(rawSkipCount) ? rawSkipCount : 0);
  const checkSpacing = options.checkSpacing !== false;
  const checkIndents = options.checkIndents !== false;

  const plan = pagePlan(docModel, scope === "full" ? skipFirstPagesCount : 0, options.previewLayout,
    scope === "full" ? options.startParagraphIndex : undefined);
  // Keep original paragraph indices for all edits. Skip the cover before
  // classification, so its headings/captions cannot seed the body counters.
  const paragraphs = [], skipped = [];
  for (const p of docModel.paragraphs) {
    if (plan.excluded.has(p.index)) skipped.push(p);
    else paragraphs.push(p);
  }
  // Editing can resume as soon as the covered paragraphs are known, before the native scan finishes.
  options.onParagraphs?.(paragraphs);
  const start = options.sectionStartIndex ?? 0;
  const end = options.sectionEndIndex ?? Infinity;
  const inScope = p => scope !== "section" || (p.index >= start && p.index <= end);
  // The preview owns mutable nodes. Send only text, effective properties and
  // the original paragraph indices to the native checker.
  const rules = {}, spacing = {};
  for (const { id } of COMPONENT_STYLES) {
    rules[id] = getComponentRule(id, customRules);
    spacing[id] = getSpacingRule(id, customRules);
  }
  const { sourceType, layout, settings, tables, footerInfo } = docModel;
  function prepare({ _pNode, runs, ...p }) {
    const protectedNumber = p.hasImage || p.hasHyperlink || p.hasEquation ||
      ["w:fldSimple", "w:fldChar", "w:instrText", "w:del", "w:ins"].some(name => findDescendants(_pNode, name).length);
    return { ...p, protectedNumber, inScope: inScope(p),
      runs: runs?.map(({ _rNode, _textNodes, ...run }) => run) };
  }
  const results = await desktop.processJson("audit", {
    paragraphs: paragraphs.map(prepare), cover: skipped.map(prepare),
    rules, spacing, general, layoutRules: getPageLayoutRules(customRules),
    checkSpacing, checkIndents, sourceType, full: scope === "full",
    layout, settings, tables: tables?.map(t => ({ ...t, excluded: plan.excluded.has(t.startParagraphIndex) })),
    footerInfo: (options.checkPageNumber ?? general.checkPageNumber) ? footerInfo : null
  });
  const classified = paragraphs.map((p, i) => ({ ...p, ...results.meta[i] }));
  const cover = skipped.map((p, i) => ({ ...p, ...results.cover[i] }));
  const outline = [
    ...buildDocumentOutline(cover).map(item => ({ ...item, skipped: true, hasHeadingMismatch: false })),
    ...buildDocumentOutline(classified)
  ].sort((a, b) => a.paragraphIndex - b.paragraphIndex);
  for (const item of outline) {
    const category = item.namedStyleType?.startsWith("HEADING_") ? RULE_CATEGORIES.HEADING_HIERARCHY : RULE_CATEGORIES.STYLE_MISSING;
    if (!checkEnabled(category, customRules)) item.hasHeadingMismatch = false;
  }

  const findings = results.issues.map((item, i) => createIssue({
    ...item, id: item.id + "_" + (i + 1), pageHint: plan.pages.get(item.paragraphIndex)
  }));
  for (const item of outline) item.pageHint = plan.pages.get(item.paragraphIndex);

  const checkedCount = classified.filter(p => p.componentId !== "empty" && inScope(p)).length;

  const issues = findings.filter(issue => checkEnabled(issue.category, customRules));
  const firstChecked = classified.find(p => p.componentId !== "empty" && inScope(p));
  return {
    docTitle: docModel.title,
    sourceType: docModel.sourceType,
    scope,
    checkedParagraphCount: checkedCount,
    totalParagraphCount: docModel.paragraphs.length,
    skippedParagraphCount: plan.skip,
    pageMethod: plan.method,
    skipFirstPagesCount: scope === "full" ? skipFirstPagesCount : 0,
    pageCount: plan.pageCount,
    firstCheckedIndex: firstChecked?.index ?? null,
    firstCheckedPage: firstChecked ? plan.pages.get(firstChecked.index) : null,
    ...computeIssueSummary(issues, checkedCount),
    issues,
    outline,
    captionCounts: results.counts,
    classifiedParagraphs: classified
  };
}
