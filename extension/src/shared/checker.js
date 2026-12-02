/**
 * Document Formatting Audit Engine
 * Audits a DocumentModel (from DOCX, Google Docs API, or raw selection)
 * against all rules in rules.js + the 7 explicit bugs in checkdocreport.md.
 */

import {
  RULE_CATEGORIES,
  RULE_CATEGORY_LABELS,
  getComponentRule,
  getSpacingRule,
  getPageLayoutRules,
  getGeneralConfig
} from "./rules.js";
import { classifyDocument } from "./classifier.js";

function approxEqual(a, b, tol = 0.2) {
  if (a === null || a === undefined || b === null || b === undefined) return true;
  return Math.abs(Number(a) - Number(b)) <= tol;
}

function normalizeForMatch(str) {
  return (str || "").replace(/\s+/g, " ").trim().toLowerCase();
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
  locateText = "",
  scrollRatio = null,
  pageHint = null,
  yRatioInPage = null,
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
    locateText: locateText || (snippet ?? "").replace(/…$/, "").trim(),
    scrollRatio,
    pageHint,
    yRatioInPage,
    fixable: fixable && fixActions.length > 0,
    fixLabel,
    fixActions
  };
}

/**
 * Matches a user-selected block of text ("quét khối check theo nội dung chỉ định")
 * to the corresponding paragraphs in the classified document.
 */
export function resolveSelectionIndices(classifiedParagraphs, selectionText) {
  const lines = (selectionText || "")
    .split(/\r?\n/)
    .map((l) => normalizeForMatch(l))
    .filter((l) => l.length > 0);

  if (lines.length === 0) return new Set();

  const fullSelNorm = normalizeForMatch(selectionText);
  const matched = new Set();

  for (const p of classifiedParagraphs) {
    const pNorm = normalizeForMatch(p.text);
    if (!pNorm) continue;

    const exactLineMatch = lines.some(
      (line) => pNorm === line || (line.length >= 6 && pNorm.includes(line)) || (pNorm.length >= 6 && line.includes(pNorm))
    );
    if (exactLineMatch || (fullSelNorm.length >= 8 && pNorm.includes(fullSelNorm))) {
      matched.add(p.index);
    }
  }
  return matched;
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
        locateText: (p.text || "").replace(/\s+/g, " ").trim().slice(0, 55),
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

/**
 * Main Audit Function
 * @param {object} docModel
 * @param {object} options
 *   - scope: 'full' | 'selection' | 'section'
 *   - selectionText: string (for scope === 'selection')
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

  const classified = classifyDocument(docModel);
  const outline = buildDocumentOutline(classified);

  let targetIndices = null;
  if (scope === "selection") {
    targetIndices = resolveSelectionIndices(classified, options.selectionText || "");
  } else if (scope === "section") {
    targetIndices = new Set();
    const start = options.sectionStartIndex ?? 0;
    const end = options.sectionEndIndex ?? classified.length - 1;
    for (const p of classified) {
      if (p.index >= start && p.index <= end) targetIndices.add(p.index);
    }
  }

  // Determine skipped front/cover pages when skipFirstPagesCount > 0
  const maxPageNumber = classified.reduce((mx, p) => Math.max(mx, p.pageNumber || 1), 1);
  const maxEstPageNumber = classified.reduce(
    (mx, p) => Math.max(mx, p.estimatedPageNumber || p.pageNumber || 1),
    1
  );
  const firstBodyBoundaryIdx = classified.findIndex((p) =>
    ["chapter_title", "toc_title", "abstract_title", "appendix_title"].includes(p.componentId) ||
    (p.componentId === "heading_1" && !p.missingStyleSignal)
  );

  const isOnSkippedFirstPage = (p) => {
    if (skipFirstPagesCount <= 0 || scope !== "full") return false;
    if (maxPageNumber > skipFirstPagesCount) {
      return (p.pageNumber || 1) <= skipFirstPagesCount;
    }
    if (maxEstPageNumber > skipFirstPagesCount) {
      return (p.estimatedPageNumber || p.pageNumber || 1) <= skipFirstPagesCount;
    }
    if (firstBodyBoundaryIdx > 0) {
      return p.index < firstBodyBoundaryIdx;
    }
    return false;
  };

  const inScope = (pIndex, pObj = null) => {
    if (pObj && isOnSkippedFirstPage(pObj)) return false;
    return !targetIndices || targetIndices.has(pIndex);
  };
  const issues = [];
  let issueSeq = 1;
  const nextId = (prefix) => `${prefix}_${issueSeq++}`;

  // Track global sequence states across the full doc so selection checks still know true expected numbers
  let prevHeadingLevel = 0;
  const figCounterByChapter = new Map();
  let globalFigSeq = 0;
  const tblCounterByChapter = new Map();
  let lastNumSegments = null;

  for (let i = 0; i < classified.length; i++) {
    const p = classified[i];
    const trimmed = (p.text || "").trim();

    // --- BUG 3 & Image Formatting Rules ---
    if (p.hasImage && general.disallowImageInHeading && /^(TITLE|SUBTITLE|HEADING_[1-6])$/.test(p.namedStyleType)) {
      if (inScope(p.index, p)) {
        const imgAlign = general.imageAlignment !== "Any" ? general.imageAlignment : "Center";
        issues.push(
          createIssue({
            id: nextId("img_head"),
            category: RULE_CATEGORIES.IMAGE_IN_HEADING,
            severity: "error",
            paragraphIndex: p.index,
            componentId: p.componentId,
            title: "Ảnh bị gán nhầm Style Tiêu đề",
            description:
              "Đoạn chứa hình ảnh đang mang style Heading/Title (sẽ bị nhảy vào Mục lục và sai giãn dòng).",
            currentValue: p.namedStyleType,
            expectedValue: `NORMAL_TEXT (${imgAlign})`,
            snippet: trimmed ? `[Ảnh] ${previewText(trimmed)}` : "[Hình ảnh không có chữ]",
            fixable: true,
            fixLabel: "Chuyển ảnh về Normal",
            fixActions: [
              {
                type: "updateParagraphStyle",
                paragraphIndex: p.index,
                namedStyleType: "NORMAL_TEXT",
                alignment: imgAlign,
                beforePt: general.imageBeforePt ?? 6,
                afterPt: general.imageAfterPt ?? 6,
                lineSpacing: 1.0
              }
            ]
          })
        );
      }
      if (p.componentId === "image_only") continue;
    }

    if (p.componentId === "image_only") {
      if (inScope(p.index, p)) {
        if (general.imageAlignment !== "Any" && p.alignment && p.alignment !== general.imageAlignment) {
          issues.push(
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
          issues.push(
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

        if (general.requireFigureCaption) {
          let nextNonEmpty = null;
          for (let j = i + 1; j < classified.length; j++) {
            if (classified[j].componentId !== "empty") {
              nextNonEmpty = classified[j];
              break;
            }
          }
          if (!nextNonEmpty || nextNonEmpty.componentId !== "figure_caption") {
            // Find nearby text context to help locate the image in Google Docs
            let contextText = "";
            for (let k = i - 1; k >= 0; k--) {
              if ((classified[k].text || "").trim().length > 4) {
                contextText = classified[k].text.trim().slice(0, 45);
                break;
              }
            }
            issues.push(
              createIssue({
                id: nextId("img_nocap"),
                category: RULE_CATEGORIES.IMAGE_MISSING_CAPTION,
                severity: "warning",
                paragraphIndex: p.index,
                componentId: "image_only",
                title: "Ảnh thiếu phần đánh dấu số ảnh và tên ảnh (Figure)",
                description: "Dưới hình ảnh phải có dòng đánh số và tên ảnh (ví dụ: Figure 1.1. Tên hình ảnh).",
                currentValue: "Không có Figure Number & Caption",
                expectedValue: "Figure X.Y. Tên ảnh",
                snippet: contextText ? `[Hình ảnh sau: "${contextText}…"]` : "[Hình ảnh]",
                locateText: contextText,
                fixable: false
              })
            );
          }
        }
      }
      continue;
    }

    if (p.componentId === "empty") continue;

    // --- BUG 2: AI Em-dash "—" ---
    if (p.text && p.text.includes("—")) {
      const count = (p.text.match(/—/g) || []).length;
      if (inScope(p.index, p)) {
        const replaced = p.text.replace(/\s*—\s*/g, " - ");
        issues.push(
          createIssue({
            id: nextId("em_dash"),
            category: RULE_CATEGORIES.AI_EM_DASH,
            severity: "warning",
            paragraphIndex: p.index,
            componentId: p.componentId,
            title: `Phát hiện ${count} dấu gạch dài AI ("—")`,
            description:
              'Văn bản chứa dấu gạch dài "—" thường do AI sinh ra; quy chuẩn yêu cầu thay bằng dấu trừ "-".',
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
                replace: replaced
              }
            ]
          })
        );
      }
    }

    // --- BUG 4a: Figure Numbering & Position ---
    if (p.componentId === "figure_caption" && p.figureMeta) {
      globalFigSeq++;
      const isSeqMode = general.figureNumberMode === "sequential";
      const chapKey = String(p.currentChapter ?? p.figureMeta.chapterToken ?? 1);
      const nextChapSeq = (figCounterByChapter.get(chapKey) || 0) + 1;
      figCounterByChapter.set(chapKey, nextChapSeq);

      const expectedPrefix = isSeqMode
        ? (p.figureMeta.isSingleNum ? `Figure ${globalFigSeq}.` : `Figure ${chapKey}.${globalFigSeq}.`)
        : `Figure ${chapKey}.${nextChapSeq}.`;
      const actualPrefix = p.figureMeta.prefixText;

      const numMismatch = isSeqMode
        ? (p.figureMeta.seqNumber !== globalFigSeq || p.figureMeta.punctuation !== ".")
        : (p.figureMeta.chapterToken !== chapKey ||
          p.figureMeta.seqNumber !== nextChapSeq ||
          p.figureMeta.punctuation !== ".");

      if (numMismatch && inScope(p.index, p)) {
        const fixedText = `${expectedPrefix}${p.figureMeta.captionText ? " " + p.figureMeta.captionText : ""}`;
        issues.push(
          createIssue({
            id: nextId("fig_num"),
            category: RULE_CATEGORIES.FIGURE_NUMBERING,
            severity: "error",
            paragraphIndex: p.index,
            componentId: "figure_caption",
            title: "Sai số thứ tự hoặc định dạng Figure Number",
            description: isSeqMode
              ? `Số thứ tự ảnh phải tăng dần liên tục từ trên xuống (${expectedPrefix}).`
              : `Đánh số hình phải liên tục theo chương (${expectedPrefix}) và đặt dấu chấm sau số.`,
            currentValue: actualPrefix,
            expectedValue: expectedPrefix,
            snippet: previewText(p.text),
            fixable: true,
            fixLabel: `Sửa thành ${expectedPrefix}`,
            fixActions: [
              {
                type: "replaceText",
                paragraphIndex: p.index,
                find: p.text,
                replace: fixedText
              }
            ]
          })
        );
      }

      if (!p.figureMeta.hasImageAbove && p.figureMeta.hasImageBelow && inScope(p.index, p)) {
        issues.push(
          createIssue({
            id: nextId("fig_pos"),
            category: RULE_CATEGORIES.FIGURE_NUMBERING,
            severity: "warning",
            paragraphIndex: p.index,
            componentId: "figure_caption",
            title: "Vị trí Figure Caption đặt sai (đang nằm trên ảnh)",
            description: "Theo quy chuẩn, Figure Number & Caption phải nằm DƯỚI hình ảnh.",
            currentValue: "Trên hình",
            expectedValue: "Dưới hình",
            snippet: previewText(p.text),
            fixable: false
          })
        );
      }

      if (general.requireFigureCaption && !(p.figureMeta.captionText || "").trim() && inScope(p.index, p)) {
        issues.push(
          createIssue({
            id: nextId("fig_noname"),
            category: RULE_CATEGORIES.IMAGE_MISSING_CAPTION,
            severity: "warning",
            paragraphIndex: p.index,
            componentId: "figure_caption",
            title: "Đã đánh số ảnh nhưng thiếu tên ảnh (Figure Caption)",
            description: `Sau "${actualPrefix}" cần ghi tên mô tả nội dung hình ảnh.`,
            currentValue: actualPrefix,
            expectedValue: `${expectedPrefix} Tên hình ảnh`,
            snippet: previewText(p.text),
            fixable: false
          })
        );
      }
    }

    // --- BUG 4b: Table Numbering & Position ---
    if (p.componentId === "table_caption" && p.tableMeta) {
      const chapKey = String(p.currentChapter ?? p.tableMeta.chapterToken ?? 1);
      const nextSeq = (tblCounterByChapter.get(chapKey) || 0) + 1;
      tblCounterByChapter.set(chapKey, nextSeq);

      const expectedPrefix = `Table ${chapKey}.${nextSeq}.`;
      const actualPrefix = p.tableMeta.prefixText;
      const numMismatch =
        p.tableMeta.chapterToken !== chapKey ||
        p.tableMeta.seqNumber !== nextSeq ||
        p.tableMeta.punctuation !== ".";

      if (numMismatch && inScope(p.index)) {
        const fixedText = `${expectedPrefix}${p.tableMeta.captionText ? " " + p.tableMeta.captionText : ""}`;
        issues.push(
          createIssue({
            id: nextId("tbl_num"),
            category: RULE_CATEGORIES.TABLE_NUMBERING,
            severity: "error",
            paragraphIndex: p.index,
            componentId: "table_caption",
            title: "Sai số thứ tự hoặc định dạng Table Number",
            description: `Đánh số bảng phải liên tục theo chương (${expectedPrefix}) và có dấu chấm sau số.`,
            currentValue: actualPrefix,
            expectedValue: expectedPrefix,
            snippet: previewText(p.text),
            fixable: true,
            fixLabel: `Sửa thành ${expectedPrefix}`,
            fixActions: [
              {
                type: "replaceText",
                paragraphIndex: p.index,
                find: p.text,
                replace: fixedText
              }
            ]
          })
        );
      }

      if (p.tableMeta.hasTableAbove && !p.tableMeta.hasTableBelow && inScope(p.index)) {
        issues.push(
          createIssue({
            id: nextId("tbl_pos"),
            category: RULE_CATEGORIES.TABLE_NUMBERING,
            severity: "warning",
            paragraphIndex: p.index,
            componentId: "table_caption",
            title: "Vị trí Table Caption đặt sai (đang nằm dưới bảng)",
            description: "Theo quy chuẩn, Table Number & Caption phải nằm TRÊN bảng.",
            currentValue: "Dưới bảng",
            expectedValue: "Trên bảng",
            snippet: previewText(p.text),
            fixable: false
          })
        );
      }
    }

    // --- BUG 1 & BUG 5: Missing Style & Heading Hierarchy Errors ---
    if (p.headingMeta) {
      const { expectedLevel, actualLevel, segments } = p.headingMeta;
      const targetRule = getComponentRule(`heading_${expectedLevel}`, customRules);
      const targetSpace = getSpacingRule(`heading_${expectedLevel}`, customRules);

      if (p.missingStyleSignal || !actualLevel) {
        if (inScope(p.index)) {
          issues.push(
            createIssue({
              id: nextId("miss_style"),
              category: RULE_CATEGORIES.STYLE_MISSING,
              severity: "error",
              paragraphIndex: p.index,
              componentId: p.componentId,
              title: `Thiếu format loại văn bản (đang là ${p.namedStyleType})`,
              description: `Đoạn này là tiêu đề cấp ${expectedLevel} nhưng chưa được gán style Heading ${expectedLevel}.`,
              currentValue: p.namedStyleType,
              expectedValue: `HEADING_${expectedLevel}`,
              snippet: previewText(p.text),
              fixable: true,
              fixLabel: `Gán Heading ${expectedLevel}`,
              fixActions: buildComponentFixActions(p.index, `heading_${expectedLevel}`, targetRule, targetSpace)
            })
          );
        }
      } else if (actualLevel !== expectedLevel) {
        if (inScope(p.index)) {
          issues.push(
            createIssue({
              id: nextId("head_lvl"),
              category: RULE_CATEGORIES.HEADING_HIERARCHY,
              severity: "error",
              paragraphIndex: p.index,
              componentId: p.componentId,
              title: `Sai loại tiêu đề: đang dùng Heading ${actualLevel} thay vì Heading ${expectedLevel}`,
              description: `Mục "${previewText(p.text, 40)}" thuộc cấp ${expectedLevel} nhưng lại gán Heading ${actualLevel}.`,
              currentValue: `HEADING_${actualLevel}`,
              expectedValue: `HEADING_${expectedLevel}`,
              snippet: previewText(p.text),
              fixable: true,
              fixLabel: `Đổi sang Heading ${expectedLevel}`,
              fixActions: buildComponentFixActions(p.index, `heading_${expectedLevel}`, targetRule, targetSpace)
            })
          );
        }
      } else if (prevHeadingLevel > 0 && expectedLevel > prevHeadingLevel + 1) {
        if (inScope(p.index)) {
          issues.push(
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
        if (sameParent && currLeaf !== prevLeaf + 1 && inScope(p.index)) {
          issues.push(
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
    } else if (p.componentId === "chapter_title") {
      prevHeadingLevel = 1;
      lastNumSegments = null;
      if (p.namedStyleType === "NORMAL_TEXT" && inScope(p.index)) {
        const r = getComponentRule("chapter_title", customRules);
        const s = getSpacingRule("chapter_title", customRules);
        issues.push(
          createIssue({
            id: nextId("chap_style"),
            category: RULE_CATEGORIES.STYLE_MISSING,
            severity: "warning",
            paragraphIndex: p.index,
            componentId: "chapter_title",
            title: "Chapter Title chưa được gán Heading style",
            description: "Tên chương nên dùng style Heading 1 (hoặc Title) để tự động vào Mục lục.",
            currentValue: p.namedStyleType,
            expectedValue: "HEADING_1",
            snippet: previewText(p.text),
            fixable: true,
            fixLabel: "Chuẩn hóa Chapter Title",
            fixActions: buildComponentFixActions(p.index, "chapter_title", r, s)
          })
        );
      }
    } else if (p.componentId === "body_text" && p.missingStyleSignal && inScope(p.index)) {
      const r = getComponentRule("body_text", customRules);
      const s = getSpacingRule("body_text", customRules);
      issues.push(
        createIssue({
          id: nextId("body_style"),
          category: RULE_CATEGORIES.STYLE_MISSING,
          severity: "warning",
          paragraphIndex: p.index,
          componentId: "body_text",
          title: "Đoạn văn thiếu định dạng Style chuẩn",
          description: "Đoạn văn chưa có styleId xác định (cần gán Normal / Body Text).",
          currentValue: p.styleId || "(Trống)",
          expectedValue: "Normal",
          snippet: previewText(p.text),
          fixable: true,
          fixLabel: "Gán Body Text chuẩn",
          fixActions: buildComponentFixActions(p.index, "body_text", r, s)
        })
      );
    }

    // --- Component Style Rules (Tables 1 & 2) ---
    if (!inScope(p.index, p)) continue;

    const rule = getComponentRule(p.componentId, customRules);
    const spacingRule = getSpacingRule(p.componentId, customRules);

    // --- BUG 6: Font Family ---
    const nonEmptyRuns = (p.runs || []).filter((r) => r.text.trim().length > 0 && !r.isHyperlink);
    const badFontRun = nonEmptyRuns.find(
      (r) => normalizeFontName(r.font) !== normalizeFontName(rule.font)
    );
    const effectiveFont = badFontRun ? badFontRun.font : p.font;

    if (normalizeFontName(effectiveFont) !== normalizeFontName(rule.font)) {
      issues.push(
        createIssue({
          id: nextId("font"),
          category: RULE_CATEGORIES.FONT_FAMILY,
          severity: "error",
          paragraphIndex: p.index,
          componentId: p.componentId,
          title: `Sai Font chữ cho ${rule.name}`,
          description: `${rule.name} yêu cầu font "${rule.font}".`,
          currentValue: effectiveFont || "(Không rõ)",
          expectedValue: rule.font,
          snippet: previewText(p.text),
          fixable: true,
          fixLabel: `Đổi font → ${rule.font}`,
          fixActions: [
            {
              type: "updateTextStyle",
              paragraphIndex: p.index,
              font: rule.font
            }
          ]
        })
      );
    }

    // --- BUG 7: Font Size ---
    const badSizeRun = nonEmptyRuns.find((r) => !approxEqual(r.sizePt, rule.sizePt, 0.25));
    const effectiveSize = badSizeRun ? badSizeRun.sizePt : p.sizePt;

    if (!approxEqual(effectiveSize, rule.sizePt, 0.25)) {
      issues.push(
        createIssue({
          id: nextId("size"),
          category: RULE_CATEGORIES.FONT_SIZE,
          severity: "error",
          paragraphIndex: p.index,
          componentId: p.componentId,
          title: `Sai cỡ chữ cho ${rule.name}`,
          description: `${rule.name} yêu cầu size ${rule.sizePt} pt.`,
          currentValue: `${effectiveSize} pt`,
          expectedValue: `${rule.sizePt} pt`,
          snippet: previewText(p.text),
          fixable: true,
          fixLabel: `Đổi size → ${rule.sizePt} pt`,
          fixActions: [
            {
              type: "updateTextStyle",
              paragraphIndex: p.index,
              sizePt: rule.sizePt
            }
          ]
        })
      );
    }

    // --- Font Style (Bold / Italic / Uppercase) ---
    // Note: For Figure/Table captions, prefix (Figure 1.1.) is Bold and caption text is Regular, so handle specially!
    if (p.componentId === "figure_caption" || p.componentId === "table_caption") {
      // Check mixed prefix bold vs caption regular if runs allow
      const firstRun = nonEmptyRuns[0];
      if (firstRun && !firstRun.bold) {
        issues.push(
          createIssue({
            id: nextId("cap_bold"),
            category: RULE_CATEGORIES.FONT_STYLE,
            severity: "warning",
            paragraphIndex: p.index,
            componentId: p.componentId,
            title: `${p.componentId === "figure_caption" ? "Figure" : "Table"} Number chưa in đậm (Bold)`,
            description: 'Phần "Figure X.Y." / "Table X.Y." phải in đậm (Bold), phần mô tả Regular.',
            currentValue: "Regular",
            expectedValue: "Bold (số thứ tự)",
            snippet: previewText(p.text),
            fixable: false
          })
        );
      }
    } else {
      const styleMismatches = [];
      if (Boolean(p.bold) !== Boolean(rule.bold)) {
        styleMismatches.push(`Bold: ${p.bold ? "Có" : "Không"} → ${rule.bold ? "Bật" : "Tắt"}`);
      }
      if (Boolean(p.italic) !== Boolean(rule.italic)) {
        styleMismatches.push(`Italic: ${p.italic ? "Có" : "Không"} → ${rule.italic ? "Bật" : "Tắt"}`);
      }
      const isEffectivelyUpper = Boolean(p.uppercase) || (trimmed.length > 0 && trimmed === trimmed.toUpperCase() && /[A-ZÀ-Ỹ]/.test(trimmed));
      if (rule.uppercase && !isEffectivelyUpper) {
        styleMismatches.push("Uppercase: Cần VIẾT HOA toàn bộ");
      }

      if (styleMismatches.length > 0) {
        const actions = [
          {
            type: "updateTextStyle",
            paragraphIndex: p.index,
            bold: rule.bold,
            italic: rule.italic,
            ...(rule.uppercase ? { uppercase: true } : {})
          }
        ];
        if (rule.uppercase) {
          actions.push({
            type: "replaceText",
            paragraphIndex: p.index,
            uppercaseText: true
          });
        }
        issues.push(
          createIssue({
            id: nextId("fstyle"),
            category: RULE_CATEGORIES.FONT_STYLE,
            severity: "warning",
            paragraphIndex: p.index,
            componentId: p.componentId,
            title: `Sai kiểu chữ (Font Style) cho ${rule.name}`,
            description: styleMismatches.join("; "),
            currentValue: formatStyleFlags(p),
            expectedValue: rule.styleLabel,
            snippet: previewText(p.text),
            fixable: true,
            fixLabel: `Đặt ${rule.styleLabel}`,
            fixActions: actions
          })
        );
      }
    }

    // --- Font Color ---
    const expectedColor = (general.defaultColor || "#000000").toUpperCase();
    const badColorRun = nonEmptyRuns.find(
      (r) => r.color && r.color.toUpperCase() !== expectedColor
    );
    if (badColorRun) {
      issues.push(
        createIssue({
          id: nextId("color"),
          category: RULE_CATEGORIES.FONT_COLOR,
          severity: "warning",
          paragraphIndex: p.index,
          componentId: p.componentId,
          title: "Sai màu chữ (Font Color)",
          description: `Nội dung văn bản phải dùng màu chuẩn (${expectedColor}).`,
          currentValue: badColorRun.color,
          expectedValue: expectedColor,
          snippet: previewText(p.text),
          fixable: true,
          fixLabel: `Đổi màu → ${expectedColor}`,
          fixActions: [
            {
              type: "updateTextStyle",
              paragraphIndex: p.index,
              color: expectedColor
            }
          ]
        })
      );
    }

    // --- Alignment ---
    if (rule.alignment !== "Inherit" && p.alignment && p.alignment !== rule.alignment) {
      issues.push(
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
      const lsDiff = !approxEqual(p.lineSpacing, spacingRule.lineSpacing, 0.08);
      const befDiff = !approxEqual(p.beforePt, spacingRule.beforePt, 0.5);
      const aftDiff = !approxEqual(p.afterPt, spacingRule.afterPt, 0.5);

      if (lsDiff || befDiff || aftDiff) {
        issues.push(
          createIssue({
            id: nextId("space"),
            category: RULE_CATEGORIES.SPACING,
            severity: "warning",
            paragraphIndex: p.index,
            componentId: p.componentId,
            title: `Sai khoảng cách dòng / đoạn (${rule.name})`,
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
      if (/^(heading_[1-6]|chapter_title)$/.test(p.componentId)) {
        if ((p.indentLeftCm || 0) > 0.1 || (p.firstLineIndentCm || 0) > 0.1) {
          issues.push(
            createIssue({
              id: nextId("hind"),
              category: RULE_CATEGORIES.INDENT,
              severity: "warning",
              paragraphIndex: p.index,
              componentId: p.componentId,
              title: "Tiêu đề bị thụt lề (Heading Indent khác 0 cm)",
              description: "Heading phải có lề trái và First Line Indent bằng 0 cm.",
              currentValue: `Left ${p.indentLeftCm}cm, First ${p.firstLineIndentCm}cm`,
              expectedValue: `${layoutRules.headingIndentCm} cm`,
              snippet: previewText(p.text),
              fixable: true,
              fixLabel: "Đưa lề về 0 cm",
              fixActions: [
                {
                  type: "updateParagraphStyle",
                  paragraphIndex: p.index,
                  indentLeftCm: 0,
                  firstLineIndentCm: 0
                }
              ]
            })
          );
        }
      } else if (p.componentId === "references" && !approxEqual(p.hangingIndentCm, layoutRules.referenceHangingIndentCm, 0.2)) {
        issues.push(
          createIssue({
            id: nextId("rind"),
            category: RULE_CATEGORIES.INDENT,
            severity: "info",
            paragraphIndex: p.index,
            componentId: "references",
            title: "Tài liệu tham khảo thiếu Reference Hanging Indent",
            description: `Mỗi mục Reference nên đặt Hanging Indent ${layoutRules.referenceHangingIndentCm} cm.`,
            currentValue: `${p.hangingIndentCm || 0} cm`,
            expectedValue: `${layoutRules.referenceHangingIndentCm} cm`,
            snippet: previewText(p.text),
            fixable: true,
            fixLabel: `Đặt Hanging ${layoutRules.referenceHangingIndentCm}cm`,
            fixActions: [
              {
                type: "updateParagraphStyle",
                paragraphIndex: p.index,
                indentLeftCm: layoutRules.referenceHangingIndentCm,
                hangingIndentCm: layoutRules.referenceHangingIndentCm
              }
            ]
          })
        );
      }
    }

    // --- Manual Formatting & Word Setup Hygiene (Tables 4 & 5) ---
    if (/\s{4,}/.test(p.text) && p.componentId !== "code_block" && p.componentId !== "toc_content") {
      issues.push(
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
              replace: p.text.replace(/ {2,}/g, " ").trim()
            }
          ]
        })
      );
    }

    if (p.hasManualBreak && /^heading_[1-6]$/.test(p.componentId)) {
      issues.push(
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
      issues.push(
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
      issues.push(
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
  if (scope === "full" && docModel.layout) {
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

    if (layoutDiffs.length > 0) {
      issues.push(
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
      issues.push(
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
      if (tbl.rowCount >= 4 && !tbl.hasRepeatHeader) {
        issues.push(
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
  if (scope === "full" && general.checkPageNumber && docModel.footerInfo) {
    const fi = docModel.footerInfo;
    if (!fi.hasPageNumber) {
      issues.push(
        createIssue({
          id: nextId("pgnum_miss"),
          category: RULE_CATEGORIES.PAGE_LAYOUT,
          severity: "warning",
          paragraphIndex: null,
          componentId: "page_number",
          title: "Tài liệu chưa đánh số trang (Page Number) ở Footer",
          description: `Quy chuẩn yêu cầu đánh số trang ở Footer (${general.pageNumberAlign}, ${general.pageNumberSizePt} pt).`,
          currentValue: "Không có số trang",
          expectedValue: `${general.pageNumberAlign}, ${general.pageNumberSizePt} pt`,
          snippet: "Footer / Số trang",
          fixable: false
        })
      );
    } else {
      if (general.pageNumberAlign && fi.alignment && fi.alignment !== general.pageNumberAlign) {
        issues.push(
          createIssue({
            id: nextId("pgnum_align"),
            category: RULE_CATEGORIES.ALIGNMENT,
            severity: "warning",
            paragraphIndex: null,
            componentId: "page_number",
            title: "Sai căn lề số trang (Page Number)",
            description: `Số trang trong Footer cần căn ${general.pageNumberAlign}.`,
            currentValue: fi.alignment,
            expectedValue: general.pageNumberAlign,
            snippet: "Footer / Số trang",
            fixable: false
          })
        );
      }
      if (fi.sizePt && !approxEqual(fi.sizePt, Number(general.pageNumberSizePt), 0.25)) {
        issues.push(
          createIssue({
            id: nextId("pgnum_size"),
            category: RULE_CATEGORIES.FONT_SIZE,
            severity: "warning",
            paragraphIndex: null,
            componentId: "page_number",
            title: "Sai cỡ chữ số trang (Page Number)",
            description: `Số trang trong Footer cần size ${general.pageNumberSizePt} pt.`,
            currentValue: `${fi.sizePt} pt`,
            expectedValue: `${general.pageNumberSizePt} pt`,
            snippet: "Footer / Số trang",
            fixable: false
          })
        );
      }
    }
  }

  const totalParas = Math.max(1, classified.length - 1);
  const paraByIdx = new Map(classified.map((p) => [p.index, p]));
  for (const iss of issues) {
    if (iss.paragraphIndex !== null && iss.paragraphIndex !== undefined) {
      if (iss.scrollRatio === null) {
        iss.scrollRatio = Math.max(0, Math.min(1, iss.paragraphIndex / totalParas));
      }
      const p = paraByIdx.get(iss.paragraphIndex);
      if (p) {
        if (iss.pageHint === null) {
          iss.pageHint = maxPageNumber > 1 ? (p.pageNumber || 1) : (p.estimatedPageNumber || p.pageNumber || 1);
        }
        if (iss.yRatioInPage === null) {
          iss.yRatioInPage = p.yRatioInPage ?? 0.2;
        }
      }
    }
  }
  for (const item of outline) {
    item.scrollRatio = Math.max(0, Math.min(1, item.paragraphIndex / totalParas));
    const p = paraByIdx.get(item.paragraphIndex);
    if (p) {
      item.pageHint = maxPageNumber > 1 ? (p.pageNumber || 1) : (p.estimatedPageNumber || p.pageNumber || 1);
      item.yRatioInPage = p.yRatioInPage ?? 0.2;
    }
  }

  const checkedCount = targetIndices
    ? targetIndices.size
    : classified.filter((p) => p.componentId !== "empty" && !isOnSkippedFirstPage(p)).length;

  const errorCount = issues.filter((x) => x.severity === "error").length;
  const warningCount = issues.filter((x) => x.severity === "warning").length;
  const infoCount = issues.filter((x) => x.severity === "info").length;
  const fixableCount = issues.filter((x) => x.fixable).length;

  // Score out of 100
  const penalty = errorCount * 5 + warningCount * 2 + infoCount * 0.5;
  const denom = Math.max(10, checkedCount * 2);
  const score = Math.max(0, Math.min(100, Math.round(100 - (penalty / denom) * 100)));

  return {
    docTitle: docModel.title,
    sourceType: docModel.sourceType,
    scope,
    checkedParagraphCount: checkedCount,
    totalParagraphCount: classified.length,
    score,
    summary: {
      total: issues.length,
      error: errorCount,
      warning: warningCount,
      info: infoCount,
      fixable: fixableCount
    },
    issues,
    outline,
    classifiedParagraphs: classified
  };
}

/**
 * Fallback audit when only raw selected text is pasted (without live Doc/DOCX metadata).
 */
export function auditRawTextSelection(rawText) {
  const lines = (rawText || "").split(/\r?\n/);
  const fakeDoc = {
    sourceType: "raw_selection",
    title: "Khối văn bản chỉ định",
    paragraphs: lines.map((line, i) => ({
      id: `raw_${i}`,
      index: i,
      text: line,
      styleId: "Normal",
      styleName: "Normal",
      namedStyleType: "NORMAL_TEXT",
      hasImage: false,
      hasEquation: false,
      hasManualBreak: false,
      hasHyperlink: false,
      listType: null,
      font: "Times New Roman",
      sizePt: 13,
      bold: false,
      italic: false,
      uppercase: false,
      underline: false,
      color: "#000000",
      alignment: "Justify",
      lineSpacing: 1.5,
      beforePt: 0,
      afterPt: 6,
      indentLeftCm: 0,
      firstLineIndentCm: 0,
      hangingIndentCm: 0,
      runs: [{ text: line, font: "Times New Roman", sizePt: 13, bold: false, italic: false, color: "#000000" }]
    })),
    tables: [],
    layout: null,
    settings: {}
  };
  return auditDocument(fakeDoc, { scope: "full", checkSpacing: false, checkIndents: false });
}

function buildComponentFixActions(paragraphIndex, componentId, rule, spacingRule) {
  const actions = [];
  const namedMap = {
    report_title: "TITLE",
    subtitle: "SUBTITLE",
    chapter_title: "HEADING_1",
    appendix_title: "HEADING_1",
    toc_title: "HEADING_1",
    abstract_title: "HEADING_1",
    heading_1: "HEADING_1",
    heading_2: "HEADING_2",
    heading_3: "HEADING_3",
    heading_4: "HEADING_4",
    heading_5: "HEADING_5",
    heading_6: "HEADING_6",
    body_text: "NORMAL_TEXT"
  };

  actions.push({
    type: "updateParagraphStyle",
    paragraphIndex,
    namedStyleType: namedMap[componentId] || "NORMAL_TEXT",
    ...(rule.alignment !== "Inherit" ? { alignment: rule.alignment } : {}),
    ...(spacingRule
      ? {
          lineSpacing: spacingRule.lineSpacing,
          beforePt: spacingRule.beforePt,
          afterPt: spacingRule.afterPt
        }
      : {}),
    ...(componentId.startsWith("heading_") || componentId === "chapter_title"
      ? { indentLeftCm: 0, firstLineIndentCm: 0, keepNext: true, keepLines: true }
      : {})
  });

  actions.push({
    type: "updateTextStyle",
    paragraphIndex,
    font: rule.font,
    sizePt: rule.sizePt,
    bold: rule.bold,
    italic: rule.italic,
    color: "#000000"
  });

  if (rule.uppercase) {
    actions.push({
      type: "replaceText",
      paragraphIndex,
      uppercaseText: true
    });
  }

  return actions;
}

function formatStyleFlags(p) {
  const parts = [];
  if (p.bold) parts.push("Bold");
  if (p.italic) parts.push("Italic");
  if (p.uppercase) parts.push("Uppercase");
  return parts.length ? parts.join(", ") : "Regular";
}
