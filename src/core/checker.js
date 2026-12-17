/**
 * Document Formatting Audit Engine
 * Audits a DOCX document
 * against all rules in rules.js + the 7 explicit bugs in docs/formatting-rules.md.
 */

import {
  RULE_CATEGORIES,
  RULE_CATEGORY_LABELS,
  getComponentRule,
  getSpacingRule,
  getPageLayoutRules,
  checkEnabled,
  styleLabel,
  getGeneralConfig
} from "./rules.js";
import { computeIssueSummary } from "./fixer.js";
import { pagePlan } from "./pagination.js";
import { classifyDocument } from "./classifier.js";
import { inspectCaptions } from "./captions.js";

function approxEqual(a, b, tol = 0.2) {
  if (a === null || a === undefined || b === null || b === undefined) return true;
  return Math.abs(Number(a) - Number(b)) <= tol;
}

function previewText(text, max = 90) {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function normalizeFontName(font) {
  return (font || "").trim().toLowerCase();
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
export function buildDocumentOutline(classifiedParagraphs) {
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

// Numbers, labels and links embedded in one paragraph can follow different
// rules. A paragraph-wide edit is safe only for a shared target value.
function checkTextFormatting(p, rule, customRules, general, nextId, findings) {
  const prefix = p.figureMeta?.prefixText || p.tableMeta?.prefixText ||
    (/^(keywords_content|figure_note|table_note|note_content)$/.test(p.componentId) && p.text.match(/^\s*[^:]+:/)?.[0]);
  const prefixId = p.figureMeta ? "figure_number" : p.tableMeta ? "table_number" :
    p.componentId === "keywords_content" ? "keywords_label" : "note_label";
  const boundary = prefix ? p.text.indexOf(prefix) + prefix.length : 0;
  const groups = new Map();
  const add = (id, run, text) => {
    if (!text.trim()) return;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push({ ...run, text });
  };
  let offset = 0;
  for (const run of p.runs?.length ? p.runs : [p]) {
    const split = Math.max(0, boundary - offset);
    if (split) add(prefixId, run, run.text.slice(0, split));
    const body = run.text.slice(split);
    let id = p.componentId;
    if (run.isHyperlink) id = "hyperlink";
    else if (id === "body_text" && /^\s*\[\d+\]\s*$/.test(body)) id = "citation";
    else if (id === "body_text" && rule.font !== run.font && ["Consolas", "Courier New"].includes(run.font)) id = "inline_code";
    add(id, run, body);
    offset += run.text.length;
  }
  const rules = [...groups.keys()].map(id => id === p.componentId ? rule : getComponentRule(id, customRules));
  const sameValue = field => rules.every(r => r[field] === rules[0][field]);
  for (const expected of rules) {
    const runs = groups.get(expected.id);
    const addIssue = (code, category, title, currentValue, expectedValue, patch, safe, uppercase = false) => {
      const actions = [{ type: "updateTextStyle", paragraphIndex: p.index, ...patch }];
      if (uppercase) actions.push({ type: "replaceText", paragraphIndex: p.index, find: p.text, uppercaseText: true });
      findings.push(createIssue({
        id: nextId(code), category, severity: code === "font" || code === "size" ? "error" : "warning",
        paragraphIndex: p.index, componentId: expected.id, title: title + " · " + expected.name,
        description: safe ? "Áp dụng định dạng đã chọn cho đoạn." : "Đoạn có nhiều kiểu chữ. Hãy chỉnh riêng phần " + expected.name + ".",
        currentValue, expectedValue, snippet: previewText(p.text), fixable: safe, fixActions: safe ? actions : []
      }));
    };
    const font = runs.find(r => normalizeFontName(r.font) !== normalizeFontName(expected.font));
    if (font) addIssue("font", RULE_CATEGORIES.FONT_FAMILY, "Sai phông chữ", font.font || "Không rõ", expected.font,
      { font: expected.font }, sameValue("font"));
    const size = runs.find(r => !approxEqual(r.sizePt, expected.sizePt, 0.1));
    if (size) addIssue("size", RULE_CATEGORIES.FONT_SIZE, "Sai cỡ chữ", size.sizePt + " pt", expected.sizePt + " pt",
      { sizePt: expected.sizePt }, sameValue("sizePt"));

    const flags = ["bold", "italic", "underline"];
    const style = runs.find(r => flags.some(key => Boolean(r[key]) !== expected[key]) ||
      (expected.uppercase && !r.uppercase && r.text !== r.text.toUpperCase()));
    if (style) addIssue("style", RULE_CATEGORIES.FONT_STYLE, "Sai kiểu chữ", styleLabel(style), expected.styleLabel,
      { bold: expected.bold, italic: expected.italic, underline: expected.underline },
      rules.length === 1 && !p.hasHyperlink, expected.uppercase);

    const color = (expected.color || general.defaultColor).toUpperCase();
    const wrongColor = runs.find(r => r.color && r.color.toUpperCase() !== color);
    if (wrongColor && expected.id !== "hyperlink") addIssue("color", RULE_CATEGORIES.FONT_COLOR, "Sai màu chữ",
      wrongColor.color, color, { color }, !p.hasHyperlink && sameValue("color"));
  }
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
export function auditDocument(docModel, options = {}) {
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
  const classified = classifyDocument({ paragraphs }, customRules);
  const cover = skipped.length ? classifyDocument({ paragraphs: skipped }, customRules) : [];
  const start = options.sectionStartIndex ?? 0;
  const end = options.sectionEndIndex ?? Infinity;
  const inScope = p => scope !== "section" || (p.index >= start && p.index <= end);
  const captions = inspectCaptions(classified, docModel.tables, general.figureNumberMode, inScope);
  const outline = [
    ...buildDocumentOutline(cover).map(item => ({ ...item, skipped: true, hasHeadingMismatch: false })),
    ...buildDocumentOutline(classified)
  ].sort((a, b) => a.paragraphIndex - b.paragraphIndex);
  for (const item of outline) {
    const category = item.namedStyleType?.startsWith("HEADING_") ? RULE_CATEGORIES.HEADING_HIERARCHY : RULE_CATEGORIES.STYLE_MISSING;
    if (!checkEnabled(category, customRules)) item.hasHeadingMismatch = false;
  }

  const findings = [];
  let issueSeq = 1;
  const nextId = (prefix) => `${prefix}_${issueSeq++}`;

  // Track global sequence states across the full doc so section checks still know true expected numbers
  let prevHeadingLevel = 0;
  let lastNumSegments = null;

  for (let i = 0; i < classified.length; i++) {
    const p = classified[i];
    const trimmed = (p.text || "").trim();

    for (const check of captions.checks.get(p.index) || []) {
      findings.push(createIssue({ ...check, id: nextId(check.id) }));
    }

    // --- BUG 3 & Image Formatting Rules ---
    if (p.hasImage && general.disallowImageInHeading && /^(TITLE|SUBTITLE|HEADING_[1-6])$/.test(p.namedStyleType)) {
      if (inScope(p)) {
        findings.push(
          createIssue({
            id: nextId("img_head"),
            category: RULE_CATEGORIES.IMAGE_IN_HEADING,
            severity: "error",
            paragraphIndex: p.index,
            componentId: p.componentId,
            title: "Ảnh bị gán kiểu tiêu đề",
            description:
              "Đoạn chứa hình ảnh đang mang style Heading/Title (sẽ bị nhảy vào Mục lục và sai giãn dòng).",
            currentValue: p.namedStyleType,
            expectedValue: "NORMAL_TEXT",
            snippet: trimmed ? `[Ảnh] ${previewText(trimmed)}` : "[Hình ảnh không có chữ]",
            fixable: true,
            fixLabel: "Chuyển ảnh về Normal",
            fixActions: [
              {
                type: "updateParagraphStyle",
                paragraphIndex: p.index,
                namedStyleType: "NORMAL_TEXT"
              }
            ]
          })
        );
      }
    }

    if (p.componentId === "image_only") {
      if (inScope(p)) {
        if (general.imageAlignment !== "Any" && p.alignment && p.alignment !== general.imageAlignment) {
          findings.push(
            createIssue({
              id: nextId("img_align"),
              category: RULE_CATEGORIES.ALIGNMENT,
              severity: "warning",
              paragraphIndex: p.index,
              componentId: "image_only",
              title: "Sai căn lề hình ảnh",
              description: `Hình ảnh cần được căn ${general.imageAlignment}.`,
              currentValue: p.alignment,
              expectedValue: general.imageAlignment,
              snippet: "[Hình ảnh]",
              fixable: true,
              fixLabel: `Căn ${general.imageAlignment} ảnh`,
              fixActions: [
                {
                  type: "updateParagraphStyle",
                  paragraphIndex: p.index,
                  alignment: general.imageAlignment
                }
              ]
            })
          );
        }

        const befImgDiff = !approxEqual(p.beforePt, general.imageBeforePt ?? 6, 0.5);
        const aftImgDiff = !approxEqual(p.afterPt, general.imageAfterPt ?? 6, 0.5);
        if (checkSpacing && (befImgDiff || aftImgDiff)) {
          findings.push(
            createIssue({
              id: nextId("img_space"),
              category: RULE_CATEGORIES.SPACING,
              severity: "info",
              paragraphIndex: p.index,
              componentId: "image_only",
              title: "Sai khoảng cách trên/dưới hình ảnh",
              description: `Khoảng cách chuẩn quanh hình ảnh: Before ${general.imageBeforePt}pt, After ${general.imageAfterPt}pt.`,
              currentValue: `B:${p.beforePt}pt, A:${p.afterPt}pt`,
              expectedValue: `B:${general.imageBeforePt}pt, A:${general.imageAfterPt}pt`,
              snippet: "[Hình ảnh]",
              fixable: true,
              fixLabel: "Chuẩn hóa khoảng cách ảnh",
              fixActions: [
                {
                  type: "updateParagraphStyle",
                  paragraphIndex: p.index,
                  beforePt: general.imageBeforePt ?? 6,
                  afterPt: general.imageAfterPt ?? 6,
                  lineSpacing: 1.0
                }
              ]
            })
          );
        }

      }
      continue;
    }

    if (p.componentId === "empty") continue;

    // --- BUG 2: AI Em-dash "—" ---
    if (p.text && p.text.includes("—")) {
      const count = (p.text.match(/—/g) || []).length;
      if (inScope(p)) {
        findings.push(
          createIssue({
            id: nextId("em_dash"),
            category: RULE_CATEGORIES.AI_EM_DASH,
            severity: "warning",
            paragraphIndex: p.index,
            componentId: p.componentId,
            title: `Phát hiện ${count} dấu gạch dài ("—")`,
            description:
              'Dùng dấu trừ "-" thay cho dấu gạch dài "—".',
            currentValue: `"—" (${count} lần)`,
            expectedValue: '"-"',
            snippet: previewText(p.text),
            fixable: true,
            fixLabel: 'Đổi "—" thành "-"',
            fixActions: [
              {
                type: "replaceText",
                paragraphIndex: p.index,
                find: p.text,
                normalizeDashes: true
              }
            ]
          })
        );
      }
    }

    // --- BUG 1 & BUG 5: Missing Style & Heading Hierarchy Errors ---
    if (p.headingMeta) {
      const { expectedLevel, actualLevel, segments } = p.headingMeta;

      if (p.missingStyleSignal || !actualLevel) {
        if (inScope(p)) {
          findings.push(
            createIssue({
              id: nextId("miss_style"),
              category: RULE_CATEGORIES.STYLE_MISSING,
              severity: "error",
              paragraphIndex: p.index,
              componentId: p.componentId,
              title: "Chưa gán kiểu tiêu đề",
              description: `Đoạn này là tiêu đề cấp ${expectedLevel} nhưng chưa được gán style Heading ${expectedLevel}.`,
              currentValue: p.namedStyleType,
              expectedValue: `HEADING_${expectedLevel}`,
              snippet: previewText(p.text),
              fixable: true,
              fixLabel: `Gán Heading ${expectedLevel}`,
              fixActions: [{ type: "updateParagraphStyle", paragraphIndex: p.index, namedStyleType: p.expectedNamedStyle }]
            })
          );
        }
      } else if (actualLevel !== expectedLevel) {
        if (inScope(p)) {
          findings.push(
            createIssue({
              id: nextId("head_lvl"),
              category: RULE_CATEGORIES.HEADING_HIERARCHY,
              severity: "error",
              paragraphIndex: p.index,
              componentId: p.componentId,
              title: "Sai cấp tiêu đề",
              description: `Mục "${previewText(p.text, 40)}" thuộc cấp ${expectedLevel} nhưng lại gán Heading ${actualLevel}.`,
              currentValue: `HEADING_${actualLevel}`,
              expectedValue: `HEADING_${expectedLevel}`,
              snippet: previewText(p.text),
              fixable: true,
              fixLabel: `Đổi sang Heading ${expectedLevel}`,
              fixActions: [{ type: "updateParagraphStyle", paragraphIndex: p.index, namedStyleType: p.expectedNamedStyle }]
            })
          );
        }
      } else if (prevHeadingLevel > 0 && expectedLevel > prevHeadingLevel + 1) {
        if (inScope(p)) {
          findings.push(
            createIssue({
              id: nextId("head_skip"),
              category: RULE_CATEGORIES.HEADING_HIERARCHY,
              severity: "warning",
              paragraphIndex: p.index,
              componentId: p.componentId,
              title: `Nhảy cóc cấp tiêu đề (Heading ${prevHeadingLevel} → Heading ${expectedLevel})`,
              description: "Không nên bỏ qua cấp tiêu đề trung gian trong cấu trúc cây mục lục.",
              currentValue: `Heading ${expectedLevel}`,
              expectedValue: `Heading ${prevHeadingLevel + 1}`,
              snippet: previewText(p.text),
              fixable: false
            })
          );
        }
      }

      // Check numbered heading sub-sequence continuity
      if (segments && lastNumSegments && segments.length === lastNumSegments.length) {
        const sameParent = segments.slice(0, -1).every((v, idx2) => v === lastNumSegments[idx2]);
        const prevLeaf = lastNumSegments[lastNumSegments.length - 1];
        const currLeaf = segments[segments.length - 1];
        if (sameParent && currLeaf !== prevLeaf + 1 && inScope(p)) {
          findings.push(
            createIssue({
              id: nextId("head_seq"),
              category: RULE_CATEGORIES.HEADING_HIERARCHY,
              severity: "warning",
              paragraphIndex: p.index,
              componentId: p.componentId,
              title: "Số thứ tự đề mục bị nhảy hoặc trùng",
              description: `Sau mục kết thúc bằng .${prevLeaf} cần là .${prevLeaf + 1}, hiện tại là .${currLeaf}.`,
              currentValue: p.headingMeta.prefix,
              expectedValue: [...segments.slice(0, -1), prevLeaf + 1].join("."),
              snippet: previewText(p.text),
              fixable: false
            })
          );
        }
      }

      prevHeadingLevel = expectedLevel;
      if (segments) lastNumSegments = segments;
    } else {
      if (p.chapterMeta) {
        prevHeadingLevel = 1;
        lastNumSegments = null;
      }
      if (inScope(p) && !p.hasImage && !p.inToc && (p.missingStyleSignal ||
          (p.expectedNamedStyle && p.namedStyleType && p.expectedNamedStyle !== p.namedStyleType))) {
        findings.push(createIssue({
          id: nextId("style"),
          category: RULE_CATEGORIES.STYLE_MISSING,
          severity: "warning",
          paragraphIndex: p.index,
          componentId: p.componentId,
          title: "Loại văn bản chưa phù hợp",
          description: "Đặt kiểu đoạn tương ứng với " + getComponentRule(p.componentId, customRules).name + ".",
          currentValue: p.missingStyleSignal ? "Chưa đặt" : p.namedStyleType,
          expectedValue: p.expectedNamedStyle,
          snippet: previewText(p.text),
          fixable: true,
          fixActions: [{ type: "updateParagraphStyle", paragraphIndex: p.index, namedStyleType: p.expectedNamedStyle }]
        }));
      }
    }

    // --- Component Style Rules (Tables 1 & 2) ---
    if (!inScope(p)) continue;

    const rule = getComponentRule(p.componentId, customRules);
    const spacingRule = getSpacingRule(p.componentId, customRules);

    checkTextFormatting(p, rule, customRules, general, nextId, findings);

    // --- Alignment ---
    if (rule.alignment !== "Inherit" && p.alignment && p.alignment !== rule.alignment) {
      findings.push(
        createIssue({
          id: nextId("align"),
          category: RULE_CATEGORIES.ALIGNMENT,
          severity: "warning",
          paragraphIndex: p.index,
          componentId: p.componentId,
          title: `Sai căn lề đoạn văn (${rule.name})`,
          description: `${rule.name} yêu cầu căn lề ${rule.alignment}.`,
          currentValue: p.alignment,
          expectedValue: rule.alignment,
          snippet: previewText(p.text),
          fixable: true,
          fixLabel: `Căn ${rule.alignment}`,
          fixActions: [
            {
              type: "updateParagraphStyle",
              paragraphIndex: p.index,
              alignment: rule.alignment
            }
          ]
        })
      );
    }

    // --- Line Spacing & Before/After Spacing (Table 2) ---
    if (checkSpacing && spacingRule) {
      const lsDiff = !approxEqual(p.lineSpacing, spacingRule.lineSpacing, 0.02);
      const befDiff = !approxEqual(p.beforePt, spacingRule.beforePt, 0.1);
      const aftDiff = !approxEqual(p.afterPt, spacingRule.afterPt, 0.1);

      if (lsDiff || befDiff || aftDiff) {
        findings.push(
          createIssue({
            id: nextId("space"),
            category: RULE_CATEGORIES.SPACING,
            severity: "warning",
            paragraphIndex: p.index,
            componentId: p.componentId,
            title: `Sai giãn dòng hoặc đoạn (${rule.name})`,
            description: `Quy chuẩn ${rule.name}: Line ${spacingRule.lineSpacing}, Before ${spacingRule.beforePt} pt, After ${spacingRule.afterPt} pt.`,
            currentValue: `Line ${p.lineSpacing}, B:${p.beforePt}pt, A:${p.afterPt}pt`,
            expectedValue: `Line ${spacingRule.lineSpacing}, B:${spacingRule.beforePt}pt, A:${spacingRule.afterPt}pt`,
            snippet: previewText(p.text),
            fixable: true,
            fixLabel: "Chuẩn hóa Spacing",
            fixActions: [
              {
                type: "updateParagraphStyle",
                paragraphIndex: p.index,
                lineSpacing: spacingRule.lineSpacing,
                beforePt: spacingRule.beforePt,
                afterPt: spacingRule.afterPt
              }
            ]
          })
        );
      }
    }

    // --- Indents (Table 3) ---
    if (checkIndents) {
      const layoutRules = getPageLayoutRules(customRules);
      let indent;
      if (/^(heading_[1-6]|chapter_title)$/.test(p.componentId)) {
        indent = { indentLeftCm: layoutRules.headingIndentCm, firstLineIndentCm: 0 };
      } else if (p.componentId === "body_text") {
        indent = { firstLineIndentCm: layoutRules.firstLineIndentCm };
      } else if (p.componentId === "bullet_list" && !p.listLevel) {
        indent = { indentLeftCm: layoutRules.bulletIndentCm, hangingIndentCm: layoutRules.bulletHangingIndentCm };
      } else if (p.componentId === "references") {
        indent = { indentLeftCm: layoutRules.referenceHangingIndentCm, hangingIndentCm: layoutRules.referenceHangingIndentCm };
      }
      const fields = Object.keys(indent || {});
      if (fields.some(key => !approxEqual(p[key], indent[key], 0.05))) {
        const labels = { indentLeftCm: "Trái", firstLineIndentCm: "Dòng đầu", hangingIndentCm: "Treo" };
        const describe = obj => fields.map(key => labels[key] + " " + (obj[key] ?? 0) + " cm").join(", ");
        findings.push(createIssue({
          id: nextId("indent"), category: RULE_CATEGORIES.INDENT, severity: "warning",
          paragraphIndex: p.index, componentId: p.componentId,
          title: "Sai thụt lề · " + rule.name, description: "Điều chỉnh thụt lề của đoạn.",
          currentValue: describe(p), expectedValue: describe(indent), snippet: previewText(p.text),
          fixable: true, fixActions: [{ type: "updateParagraphStyle", paragraphIndex: p.index, ...indent }]
        }));
      }
    }

    // Check pagination flags only when the document adapter exposes them.
    const heading = /^heading_[1-6]$/.test(p.componentId);
    const required = [
      ["keepNext", "Giữ với đoạn sau", heading || p.componentId === "table_caption"],
      ["keepLines", "Giữ các dòng cùng trang", heading],
      ["pageBreakBefore", "Ngắt trang trước chương", p.componentId === "chapter_title"],
      ["widowControl", "Tránh dòng lẻ đầu và cuối trang", true]
    ].filter(([field, , applies]) => applies && p[field] === false);
    if (required.length) {
      const canFix = docModel.sourceType === "docx";
      findings.push(createIssue({
        id: nextId("pagination"), category: RULE_CATEGORIES.WORD_SETUP, severity: "info",
        paragraphIndex: p.index, componentId: p.componentId,
        title: "Thiết lập ngắt trang · " + rule.name, description: "Bật trong tùy chọn phân trang của đoạn.",
        currentValue: "Chưa bật", expectedValue: required.map(([, label]) => label).join(", "),
        snippet: previewText(p.text), fixable: canFix,
        fixActions: canFix ? [{ type: "updateParagraphStyle", paragraphIndex: p.index,
          ...Object.fromEntries(required.map(([field]) => [field, true])) }] : []
      }));
    }

    // --- Manual Formatting & Word Setup Hygiene (Tables 4 & 5) ---
    if (/ {4,}/.test(p.text) && p.componentId !== "code_block" && p.componentId !== "toc_content") {
      findings.push(
        createIssue({
          id: nextId("man_space"),
          category: RULE_CATEGORIES.MANUAL_FORMATTING,
          severity: "warning",
          paragraphIndex: p.index,
          componentId: p.componentId,
          title: "Dùng nhiều dấu cách (Manual Space) để căn chỉnh",
          description: "Không căn lề bằng nhiều khoảng trắng liên tiếp; hãy dùng Alignment hoặc Tab Stop.",
          currentValue: "4+ dấu cách liên tiếp",
          expectedValue: "0 khoảng trắng thừa",
          snippet: previewText(p.text),
          fixable: true,
          fixLabel: "Xóa khoảng trắng thừa",
          fixActions: [
            {
              type: "replaceText",
              paragraphIndex: p.index,
              find: p.text,
              normalizeSpaces: true
            }
          ]
        })
      );
    }

    if (p.hasManualBreak && /^heading_[1-6]$/.test(p.componentId)) {
      findings.push(
        createIssue({
          id: nextId("man_br"),
          category: RULE_CATEGORIES.MANUAL_FORMATTING,
          severity: "warning",
          paragraphIndex: p.index,
          componentId: p.componentId,
          title: "Tiêu đề chứa ngắt dòng thủ công (Shift+Enter)",
          description: "Hạn chế Manual Line Break trong Heading vì sẽ làm hỏng hiển thị Mục lục.",
          currentValue: "Có ký tự xuống dòng",
          expectedValue: "Không có ngắt dòng thủ công",
          snippet: previewText(p.text),
          fixable: false
        })
      );
    }

    if (p.componentId === "body_text" && !p.listType && /^(?:\d+\)|[-•*]\s)/.test(trimmed)) {
      findings.push(
        createIssue({
          id: nextId("man_num"),
          category: RULE_CATEGORIES.MANUAL_FORMATTING,
          severity: "info",
          paragraphIndex: p.index,
          componentId: p.componentId,
          title: "Đánh số / gạch đầu dòng thủ công (Manual Numbering)",
          description: "Nên dùng Bullet List hoặc Numbered List tự động thay vì gõ tay.",
          currentValue: "Văn bản thường",
          expectedValue: "Bullet / Numbered List",
          snippet: previewText(p.text),
          fixable: false
        })
      );
    }

    if (p.componentId === "references" && !/^\[\d+\]\s+/.test(trimmed)) {
      findings.push(
        createIssue({
          id: nextId("ref_ieee"),
          category: RULE_CATEGORIES.CITATION_FORMAT,
          severity: "warning",
          paragraphIndex: p.index,
          componentId: "references",
          title: "Tài liệu tham khảo chưa đúng chuẩn IEEE [n]",
          description: "Mỗi mục trong References phải bắt đầu bằng [1], [2], ...",
          currentValue: previewText(trimmed, 25),
          expectedValue: "[1] Author, Title, Year.",
          snippet: previewText(p.text),
          fixable: false
        })
      );
    }
  }

  // --- Page Layout Checks (Full Document Scope, Table 3) ---
  if (scope === "full" && paragraphs.length && docModel.layout) {
    const layoutRules = getPageLayoutRules(customRules);
    const l = docModel.layout;
    const layoutDiffs = [];
    if (l.pageWidthCm && !approxEqual(l.pageWidthCm, layoutRules.paperWidthCm, 0.2)) {
      layoutDiffs.push(`Rộng ${l.pageWidthCm}cm ≠ ${layoutRules.paperWidthCm}cm`);
    }
    if (l.pageHeightCm && !approxEqual(l.pageHeightCm, layoutRules.paperHeightCm, 0.2)) {
      layoutDiffs.push(`Cao ${l.pageHeightCm}cm ≠ ${layoutRules.paperHeightCm}cm`);
    }
    if (l.orientation && l.orientation !== layoutRules.orientation) {
      layoutDiffs.push(`Hướng ${l.orientation} ≠ ${layoutRules.orientation}`);
    }
    if (l.marginLeftCm !== null && l.marginLeftCm !== undefined && !approxEqual(l.marginLeftCm, layoutRules.marginLeftCm, 0.15)) {
      layoutDiffs.push(`Lề trái ${l.marginLeftCm}cm ≠ ${layoutRules.marginLeftCm}cm`);
    }
    if (l.marginRightCm !== null && l.marginRightCm !== undefined && !approxEqual(l.marginRightCm, layoutRules.marginRightCm, 0.15)) {
      layoutDiffs.push(`Lề phải ${l.marginRightCm}cm ≠ ${layoutRules.marginRightCm}cm`);
    }
    if (l.marginTopCm !== null && l.marginTopCm !== undefined && !approxEqual(l.marginTopCm, layoutRules.marginTopCm, 0.15)) {
      layoutDiffs.push(`Lề trên ${l.marginTopCm}cm ≠ ${layoutRules.marginTopCm}cm`);
    }
    if (l.marginBottomCm !== null && l.marginBottomCm !== undefined && !approxEqual(l.marginBottomCm, layoutRules.marginBottomCm, 0.15)) {
      layoutDiffs.push(`Lề dưới ${l.marginBottomCm}cm ≠ ${layoutRules.marginBottomCm}cm`);
    }

    for (const [key, label] of [["headerDistanceCm", "Đầu trang"], ["footerDistanceCm", "Chân trang"]]) {
      if (l[key] != null && !approxEqual(l[key], layoutRules[key], 0.05)) layoutDiffs.push(label + " " + l[key] + " cm ≠ " + layoutRules[key] + " cm");
    }
    if (layoutDiffs.length > 0) {
      findings.push(
        createIssue({
          id: nextId("layout"),
          category: RULE_CATEGORIES.PAGE_LAYOUT,
          severity: "error",
          paragraphIndex: null,
          componentId: "page_layout",
          title: "Sai quy chuẩn khổ giấy A4 hoặc lề trang",
          description: layoutDiffs.join(" | "),
          currentValue: layoutDiffs.join(", "),
          expectedValue: `A4 (21×29.7cm), L:${layoutRules.marginLeftCm} R:${layoutRules.marginRightCm} T:${layoutRules.marginTopCm} B:${layoutRules.marginBottomCm} cm`,
          snippet: "Thiết lập trang (Page Setup)",
          fixable: true,
          fixLabel: "Đặt khổ A4 & lề chuẩn",
          fixActions: [
            {
              type: "updatePageLayout",
              paperWidthCm: layoutRules.paperWidthCm,
              paperHeightCm: layoutRules.paperHeightCm,
              marginLeftCm: layoutRules.marginLeftCm,
              marginRightCm: layoutRules.marginRightCm,
              marginTopCm: layoutRules.marginTopCm,
              marginBottomCm: layoutRules.marginBottomCm,
              headerDistanceCm: layoutRules.headerDistanceCm,
              footerDistanceCm: layoutRules.footerDistanceCm
            }
          ]
        })
      );
    }

    if (docModel.settings?.autoHyphenation) {
      findings.push(
        createIssue({
          id: nextId("hyphen"),
          category: RULE_CATEGORIES.WORD_SETUP,
          severity: "info",
          paragraphIndex: null,
          componentId: "word_setup",
          title: "Đang bật Automatic Hyphenation",
          description: "Quy chuẩn yêu cầu tắt tự động nối gạch từ (Automatic Hyphenation).",
          currentValue: "Bật",
          expectedValue: "Tắt",
          snippet: "Cài đặt tài liệu",
          fixable: false
        })
      );
    }

    for (const tbl of docModel.tables || []) {
      if (tbl.rowCount >= 4 && !tbl.hasRepeatHeader && !plan.excluded.has(tbl.startParagraphIndex)) {
        findings.push(
          createIssue({
            id: nextId("tbl_hdr"),
            category: RULE_CATEGORIES.WORD_SETUP,
            severity: "info",
            paragraphIndex: tbl.startParagraphIndex,
            componentId: "table_header",
            title: `Bảng #${tbl.tableIndex + 1} (${tbl.rowCount} dòng) chưa bật Repeat Header Rows`,
            description: "Các bảng dài nhiều dòng nên bật Repeat Header Rows để lặp lại tiêu đề khi sang trang.",
            currentValue: "Tắt",
            expectedValue: "Bật cho bảng nhiều trang",
            snippet: `Bảng #${tbl.tableIndex + 1}`,
            fixable: false
          })
        );
      }
    }
  }

  // --- Page Number Checks (Footer) ---
  if (scope === "full" && paragraphs.length && (options.checkPageNumber ?? general.checkPageNumber) && docModel.footerInfo) {
    const pageNumber = getComponentRule("page_number", customRules);
    const fi = docModel.footerInfo;
    if (!fi.hasPageNumber) {
      findings.push(
        createIssue({
          id: nextId("pgnum_miss"),
          category: RULE_CATEGORIES.PAGE_LAYOUT,
          severity: "warning",
          paragraphIndex: null,
          componentId: "page_number",
          title: "Tài liệu chưa đánh số trang (Page Number) ở Footer",
          description: `Quy chuẩn yêu cầu đánh số trang ở Footer (${pageNumber.alignment}, ${pageNumber.sizePt} pt).`,
          currentValue: "Không có số trang",
          expectedValue: `${pageNumber.alignment}, ${pageNumber.sizePt} pt`,
          snippet: "Footer / Số trang",
          fixable: false
        })
      );
    } else {
      if (fi.font && normalizeFontName(fi.font) !== normalizeFontName(pageNumber.font)) {
        findings.push(createIssue({
          id: nextId("pgnum_font"), category: RULE_CATEGORIES.FONT_FAMILY, severity: "warning",
          componentId: "page_number", title: "Sai phông chữ số trang", description: "Chỉnh phông số trang ở chân trang.",
          currentValue: fi.font, expectedValue: pageNumber.font, snippet: "Số trang"
        }));
      }
      if (pageNumber.alignment !== "Inherit" && fi.alignment && fi.alignment !== pageNumber.alignment) {
        findings.push(
          createIssue({
            id: nextId("pgnum_align"),
            category: RULE_CATEGORIES.ALIGNMENT,
            severity: "warning",
            paragraphIndex: null,
            componentId: "page_number",
            title: "Sai căn lề số trang (Page Number)",
            description: `Số trang trong Footer cần căn ${pageNumber.alignment}.`,
            currentValue: fi.alignment,
            expectedValue: pageNumber.alignment,
            snippet: "Footer / Số trang",
            fixable: false
          })
        );
      }
      if (fi.sizePt && !approxEqual(fi.sizePt, Number(pageNumber.sizePt), 0.25)) {
        findings.push(
          createIssue({
            id: nextId("pgnum_size"),
            category: RULE_CATEGORIES.FONT_SIZE,
            severity: "warning",
            paragraphIndex: null,
            componentId: "page_number",
            title: "Sai cỡ chữ số trang (Page Number)",
            description: `Số trang trong Footer cần size ${pageNumber.sizePt} pt.`,
            currentValue: `${fi.sizePt} pt`,
            expectedValue: `${pageNumber.sizePt} pt`,
            snippet: "Footer / Số trang",
            fixable: false
          })
        );
      }
    }
  }

  const paraByIndex = new Map(docModel.paragraphs.map(p => [p.index, p]));
  for (const issue of findings) {
    const p = paraByIndex.get(issue.paragraphIndex);
    if (!p) continue;
    // Plain text offsets cannot identify embedded objects or links reliably.
    if ((p.hasImage || p.hasEquation || p.hasHyperlink) && issue.fixActions.some(a => a.type === "replaceText")) {
      issue.fixable = false;
      issue.fixActions = [];
    }
    issue.pageHint ??= plan.pages.get(p.index);
  }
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
    captionCounts: captions.counts,
    classifiedParagraphs: classified
  };
}
