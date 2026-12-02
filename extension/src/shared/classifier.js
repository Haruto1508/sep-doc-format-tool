/**
 * Semantic Component Classifier:
 * Assigns each paragraph in a DocumentModel a componentId from rules.js,
 * plus structural metadata (chapter context, numbered heading level, figure/table info).
 */

const CHAPTER_REGEX = /^(?:CH(?:APTER|ƯƠNG))\s+(\d+|[IVXLCDM]+)\b(?:\s*[:.\-–—]\s*(.*))?$/i;
const APPENDIX_REGEX = /^(?:APPENDIX|PHỤ\s+LỤC)\s+([A-Z]|\d+)\b(?:\s*[:.\-–—]\s*(.*))?$/i;
const NUMBERED_HEADING_REGEX = /^(\d+(?:\.\d+){0,5})\.?\s+(.+)$/;
const FIGURE_CAPTION_REGEX = /^(?:Figure|Hình)\s+(?:([A-Z]|\d+)\.(\d+)|(\d+))([.:]?)\s*(.*)$/i;
const TABLE_CAPTION_REGEX = /^(?:Table|Bảng)\s+(?:([A-Z]|\d+)\.(\d+)|(\d+))([.:]?)\s*(.*)$/i;
const SOURCE_REGEX = /^(?:Source|Nguồn)\s*:\s*(.+)$/i;
const NOTE_REGEX = /^(?:Note|Ghi\s*chú)\s*:\s*(.+)$/i;
const EQUATION_NUM_REGEX = /\((\d+\.[A-Z0-9]+|[A-Z]\.\d+)\)\s*$/;
const REFERENCE_ITEM_REGEX = /^\[\d+\]\s+.+/;
const TOC_ENTRY_REGEX = /^.{2,}?\s+\.{2,}\s*\d+$|^.{2,}?\t+\d+$/;

function romanToInt(str) {
  const map = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  let prev = 0;
  const upper = str.toUpperCase();
  for (let i = upper.length - 1; i >= 0; i--) {
    const val = map[upper[i]] || 0;
    total += val < prev ? -val : val;
    prev = val;
  }
  return total || 1;
}

export function parseHeadingNumberPrefix(text) {
  const trimmed = (text || "").trim();
  const m = trimmed.match(NUMBERED_HEADING_REGEX);
  if (!m) return null;
  const rawNum = m[1];
  const segments = rawNum.split(".").map(Number);
  // Avoid false positives on years or sentences like "2026 is..." or "100 students..."
  if (segments.length === 1 && (segments[0] > 30 || trimmed.length > 110)) {
    return null;
  }
  // Avoid matching "1.5 million..." or decimal numbers in prose
  if (segments.length === 2 && !trimmed.includes(" ") && segments[1] > 50) {
    return null;
  }
  const titleText = m[2].trim();
  if (!titleText || /^[a-z]/.test(titleText)) {
    // Numbered headings usually start with uppercase or digit unless inside a list
    if (segments.length === 1) return null;
  }
  return {
    prefix: rawNum,
    level: Math.min(6, segments.length),
    segments,
    title: titleText
  };
}

export function classifyDocument(docModel) {
  const paragraphs = docModel.paragraphs || [];
  let currentChapter = null; // number or 'A', 'B'...
  let inAppendix = false;
  let sectionMode = "front"; // front | toc | lof | lot | loa | abstract | body | references | appendix
  let lastVisualContext = null; // 'figure' | 'table' | null
  let seenChapterOrH1 = false;

  const classified = paragraphs.map((p, idx) => {
    const rawText = (p.text || "").trim();
    const prevP = idx > 0 ? paragraphs[idx - 1] : null;
    const nextP = idx + 1 < paragraphs.length ? paragraphs[idx + 1] : null;

    let componentId = "body_text";
    let expectedNamedStyle = "NORMAL_TEXT";
    let headingMeta = null;
    let figureMeta = null;
    let tableMeta = null;
    let chapterMeta = null;
    let missingStyleSignal = false;

    // 1. Image-only paragraph
    if (p.hasImage && rawText.length === 0) {
      componentId = "image_only";
      lastVisualContext = "figure";
      return attachMeta(p, {
        componentId,
        expectedNamedStyle: "NORMAL_TEXT",
        currentChapter,
        inAppendix,
        sectionMode
      });
    }

    // 2. Empty spacer paragraph
    if (rawText.length === 0 && !p.hasEquation) {
      return attachMeta(p, {
        componentId: "empty",
        expectedNamedStyle: p.namedStyleType,
        currentChapter,
        inAppendix,
        sectionMode
      });
    }

    // 3. Inside Table
    if (p.inTable) {
      componentId = p.isTableHeader ? "table_header" : "table_content";
      lastVisualContext = "table";
      return attachMeta(p, {
        componentId,
        expectedNamedStyle: "NORMAL_TEXT",
        currentChapter,
        inAppendix,
        sectionMode
      });
    }

    // 4. TOC / LOF / LOT / LOA / Abstract / References Section Headers
    if (/^(TABLE OF CONTENTS|MỤC LỤC|CONTENTS)$/i.test(rawText)) {
      sectionMode = "toc";
      componentId = "toc_title";
      expectedNamedStyle = "HEADING_1";
      return attachMeta(p, { componentId, expectedNamedStyle, currentChapter, inAppendix, sectionMode });
    }
    if (/^(LIST OF FIGURES|DANH MỤC HÌNH(?:\s+ẢNH|\s+VẼ)?)$/i.test(rawText)) {
      sectionMode = "lof";
      componentId = "heading_1";
      expectedNamedStyle = "HEADING_1";
      return attachMeta(p, { componentId, expectedNamedStyle, currentChapter, inAppendix, sectionMode });
    }
    if (/^(LIST OF TABLES|DANH MỤC BẢNG(?:\s+BIỂU)?)$/i.test(rawText)) {
      sectionMode = "lot";
      componentId = "heading_1";
      expectedNamedStyle = "HEADING_1";
      return attachMeta(p, { componentId, expectedNamedStyle, currentChapter, inAppendix, sectionMode });
    }
    if (/^(LIST OF ABBREVIATIONS|DANH MỤC TỪ VIẾT TẮT)$/i.test(rawText)) {
      sectionMode = "loa";
      componentId = "heading_1";
      expectedNamedStyle = "HEADING_1";
      return attachMeta(p, { componentId, expectedNamedStyle, currentChapter, inAppendix, sectionMode });
    }
    if (/^(ABSTRACT|TÓM TẮT)$/i.test(rawText)) {
      sectionMode = "abstract";
      componentId = "abstract_title";
      expectedNamedStyle = "HEADING_1";
      return attachMeta(p, { componentId, expectedNamedStyle, currentChapter, inAppendix, sectionMode });
    }
    if (/^(REFERENCES|TÀI LIỆU THAM KHẢO|BIBLIOGRAPHY)$/i.test(rawText)) {
      sectionMode = "references";
      componentId = "heading_1";
      expectedNamedStyle = "HEADING_1";
      return attachMeta(p, { componentId, expectedNamedStyle, currentChapter, inAppendix, sectionMode });
    }

    // 5. Chapter Title / Appendix Title
    const chapMatch = rawText.match(CHAPTER_REGEX);
    if (chapMatch) {
      inAppendix = false;
      sectionMode = "body";
      seenChapterOrH1 = true;
      const chapRaw = chapMatch[1];
      currentChapter = /^\d+$/.test(chapRaw) ? Number(chapRaw) : romanToInt(chapRaw);
      componentId = "chapter_title";
      expectedNamedStyle = "HEADING_1";
      chapterMeta = { chapterId: currentChapter, rawLabel: chapRaw };
      return attachMeta(p, {
        componentId,
        expectedNamedStyle,
        chapterMeta,
        currentChapter,
        inAppendix,
        sectionMode
      });
    }

    const appMatch = rawText.match(APPENDIX_REGEX);
    if (appMatch) {
      inAppendix = true;
      sectionMode = "appendix";
      seenChapterOrH1 = true;
      currentChapter = appMatch[1].toUpperCase();
      componentId = "appendix_title";
      expectedNamedStyle = "HEADING_1";
      chapterMeta = { chapterId: currentChapter, rawLabel: appMatch[1] };
      return attachMeta(p, {
        componentId,
        expectedNamedStyle,
        chapterMeta,
        currentChapter,
        inAppendix,
        sectionMode
      });
    }

    // 6. Front matter Report Title / Subtitle
    if (p.namedStyleType === "TITLE" || (!seenChapterOrH1 && sectionMode === "front" && idx <= 2 && p.sizePt >= 20)) {
      componentId = "report_title";
      expectedNamedStyle = "TITLE";
      return attachMeta(p, { componentId, expectedNamedStyle, currentChapter, inAppendix, sectionMode });
    }
    if (p.namedStyleType === "SUBTITLE") {
      componentId = "subtitle";
      expectedNamedStyle = "SUBTITLE";
      return attachMeta(p, { componentId, expectedNamedStyle, currentChapter, inAppendix, sectionMode });
    }

    // 7. TOC / LOF / LOT / LOA entries
    if (p.inToc || (sectionMode === "toc" && TOC_ENTRY_REGEX.test(rawText))) {
      componentId = "toc_content";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }
    if (sectionMode === "lof" && !p.namedStyleType.startsWith("HEADING_")) {
      componentId = "list_of_figures";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }
    if (sectionMode === "lot" && !p.namedStyleType.startsWith("HEADING_")) {
      componentId = "list_of_tables";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }
    if (sectionMode === "loa" && !p.namedStyleType.startsWith("HEADING_")) {
      componentId = "list_of_abbreviations";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }

    // 8. Keywords & Abstract content
    if (/^(?:Keywords?|Từ khóa)\s*:/i.test(rawText)) {
      componentId = "keywords_content";
      sectionMode = "body";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }
    if (sectionMode === "abstract") {
      componentId = "abstract_content";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }

    // 9. Figure & Table Captions, Sources, Notes
    const figMatch = rawText.match(FIGURE_CAPTION_REGEX);
    if (figMatch) {
      lastVisualContext = "figure";
      componentId = "figure_caption";
      const isSingleNum = Boolean(figMatch[3]);
      const captionBody = figMatch[5] || "";
      figureMeta = {
        isSingleNum,
        chapterToken: isSingleNum ? null : figMatch[1].toUpperCase(),
        seqNumber: Number(isSingleNum ? figMatch[3] : figMatch[2]),
        punctuation: figMatch[4] || "",
        captionText: captionBody,
        prefixText: rawText.slice(0, rawText.length - captionBody.length).trim(),
        hasImageAbove: Boolean(prevP?.hasImage),
        hasImageBelow: Boolean(nextP?.hasImage)
      };
      return attachMeta(p, {
        componentId,
        expectedNamedStyle: "NORMAL_TEXT",
        figureMeta,
        currentChapter,
        inAppendix,
        sectionMode
      });
    }

    const tblMatch = rawText.match(TABLE_CAPTION_REGEX);
    if (tblMatch) {
      lastVisualContext = "table";
      componentId = "table_caption";
      const isSingleNum = Boolean(tblMatch[3]);
      const captionBody = tblMatch[5] || "";
      tableMeta = {
        isSingleNum,
        chapterToken: isSingleNum ? null : tblMatch[1].toUpperCase(),
        seqNumber: Number(isSingleNum ? tblMatch[3] : tblMatch[2]),
        punctuation: tblMatch[4] || "",
        captionText: captionBody,
        prefixText: rawText.slice(0, rawText.length - captionBody.length).trim(),
        hasTableAbove: Boolean(prevP?.inTable),
        hasTableBelow: Boolean(nextP?.inTable)
      };
      return attachMeta(p, {
        componentId,
        expectedNamedStyle: "NORMAL_TEXT",
        tableMeta,
        currentChapter,
        inAppendix,
        sectionMode
      });
    }

    if (SOURCE_REGEX.test(rawText)) {
      componentId = lastVisualContext === "table" ? "table_source" : "figure_source";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }

    if (NOTE_REGEX.test(rawText)) {
      componentId = lastVisualContext === "table"
        ? "table_note"
        : lastVisualContext === "figure"
        ? "figure_note"
        : "note_content";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }

    // 10. References
    if (sectionMode === "references" || REFERENCE_ITEM_REGEX.test(rawText)) {
      componentId = "references";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }

    // 11. Numbered Headings (1., 1.1., 1.1.1., ...) OR Styled Headings
    const numHeading = !p.listType ? parseHeadingNumberPrefix(rawText) : null;
    const styledHeadingMatch = p.namedStyleType?.match(/^HEADING_([1-6])$/);
    const styledHeadingLevel = styledHeadingMatch ? Number(styledHeadingMatch[1]) : null;

    if (numHeading) {
      sectionMode = inAppendix ? "appendix" : "body";
      seenChapterOrH1 = true;
      if (numHeading.level === 1 && !inAppendix) {
        currentChapter = numHeading.segments[0];
      }
      componentId = `heading_${numHeading.level}`;
      expectedNamedStyle = `HEADING_${numHeading.level}`;
      if (!styledHeadingLevel) {
        // Heuristic: short line with heading-like formatting or numbered section still using Normal style
        missingStyleSignal = true;
      }
      headingMeta = {
        expectedLevel: numHeading.level,
        actualLevel: styledHeadingLevel,
        segments: numHeading.segments,
        prefix: numHeading.prefix,
        title: numHeading.title
      };
      return attachMeta(p, {
        componentId,
        expectedNamedStyle,
        headingMeta,
        missingStyleSignal,
        currentChapter,
        inAppendix,
        sectionMode
      });
    }

    if (styledHeadingLevel) {
      sectionMode = inAppendix ? "appendix" : "body";
      seenChapterOrH1 = true;
      componentId = `heading_${styledHeadingLevel}`;
      expectedNamedStyle = `HEADING_${styledHeadingLevel}`;
      headingMeta = {
        expectedLevel: styledHeadingLevel,
        actualLevel: styledHeadingLevel,
        segments: null,
        prefix: null,
        title: rawText
      };
      return attachMeta(p, {
        componentId,
        expectedNamedStyle,
        headingMeta,
        currentChapter,
        inAppendix,
        sectionMode
      });
    }

    // Unstyled heading heuristic: short bold standalone line with large size (>= 13pt) & no ending period
    if (
      !p.listType &&
      p.namedStyleType === "NORMAL_TEXT" &&
      p.bold &&
      rawText.length > 3 &&
      rawText.length <= 80 &&
      !/[.,:;!?]$/.test(rawText) &&
      p.sizePt >= 13.5
    ) {
      const guessedLevel = p.sizePt >= 16 ? 1 : p.sizePt >= 14 ? 2 : 3;
      componentId = `heading_${guessedLevel}`;
      expectedNamedStyle = `HEADING_${guessedLevel}`;
      missingStyleSignal = true;
      headingMeta = {
        expectedLevel: guessedLevel,
        actualLevel: null,
        segments: null,
        prefix: null,
        title: rawText
      };
      return attachMeta(p, {
        componentId,
        expectedNamedStyle,
        headingMeta,
        missingStyleSignal,
        currentChapter,
        inAppendix,
        sectionMode
      });
    }

    // 12. Equations
    if (p.hasEquation || (p.font === "Cambria Math" && rawText.length > 0)) {
      componentId = "equation";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }
    if (EQUATION_NUM_REGEX.test(rawText) && rawText.length < 120 && p.alignment === "Right") {
      componentId = "equation_number";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }

    // 13. Code Block
    if (p.font === "Consolas" || p.font === "Courier New") {
      componentId = "code_block";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }

    // 14. Lists
    if (p.listType === "bullet") {
      componentId = "bullet_list";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }
    if (p.listType === "numbered") {
      componentId = "numbered_list";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }

    // 15. Block Quote (left indent >= 1cm without firstLine or italic quote block)
    if (p.indentLeftCm >= 1.0 && p.firstLineIndentCm === 0 && rawText.length > 30) {
      componentId = "block_quote";
      return attachMeta(p, { componentId, expectedNamedStyle: "NORMAL_TEXT", currentChapter, inAppendix, sectionMode });
    }

    // Default: Body Text
    lastVisualContext = null;
    if (!p.styleId || p.styleId === "") {
      missingStyleSignal = true;
    }
    return attachMeta(p, {
      componentId: "body_text",
      expectedNamedStyle: "NORMAL_TEXT",
      missingStyleSignal,
      currentChapter,
      inAppendix,
      sectionMode
    });
  });

  return classified;
}

function attachMeta(paragraph, meta) {
  return {
    ...paragraph,
    ...meta
  };
}
