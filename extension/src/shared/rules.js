/**
 * Complete Academic & Project Report Formatting Specification
 * Derived directly from checkdocreport.md (Tables 1–5 + Priority Bug Rules).
 */

export const COMPONENT_STYLES = [
  { stt: 1, id: "report_title", name: "Report Title", font: "Times New Roman", sizePt: 24, bold: true, italic: false, uppercase: false, underline: false, alignment: "Center", styleLabel: "Bold" },
  { stt: 2, id: "subtitle", name: "Subtitle", font: "Times New Roman", sizePt: 18, bold: false, italic: false, uppercase: false, underline: false, alignment: "Center", styleLabel: "Regular" },
  { stt: 3, id: "chapter_title", name: "Chapter Title", font: "Times New Roman", sizePt: 18, bold: true, italic: false, uppercase: true, underline: false, alignment: "Center", styleLabel: "Bold, Uppercase" },
  { stt: 4, id: "heading_1", name: "Heading 1", font: "Times New Roman", sizePt: 16, bold: true, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Bold" },
  { stt: 5, id: "heading_2", name: "Heading 2", font: "Times New Roman", sizePt: 14, bold: true, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Bold" },
  { stt: 6, id: "heading_3", name: "Heading 3", font: "Times New Roman", sizePt: 13, bold: true, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Bold" },
  { stt: 7, id: "heading_4", name: "Heading 4", font: "Times New Roman", sizePt: 13, bold: true, italic: true, uppercase: false, underline: false, alignment: "Left", styleLabel: "Bold, Italic" },
  { stt: 8, id: "heading_5", name: "Heading 5", font: "Times New Roman", sizePt: 12, bold: true, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Bold" },
  { stt: 9, id: "heading_6", name: "Heading 6", font: "Times New Roman", sizePt: 12, bold: true, italic: true, uppercase: false, underline: false, alignment: "Left", styleLabel: "Bold, Italic" },
  { stt: 10, id: "body_text", name: "Body Text", font: "Times New Roman", sizePt: 13, bold: false, italic: false, uppercase: false, underline: false, alignment: "Justify", styleLabel: "Regular" },
  { stt: 11, id: "bullet_list", name: "Bullet List", font: "Times New Roman", sizePt: 13, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 12, id: "numbered_list", name: "Numbered List", font: "Times New Roman", sizePt: 13, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 13, id: "figure_number", name: "Figure Number", font: "Times New Roman", sizePt: 12, bold: true, italic: false, uppercase: false, underline: false, alignment: "Center", styleLabel: "Bold" },
  { stt: 14, id: "figure_caption", name: "Figure Caption", font: "Times New Roman", sizePt: 12, bold: false, italic: false, uppercase: false, underline: false, alignment: "Center", styleLabel: "Regular" },
  { stt: 15, id: "figure_note", name: "Figure Note", font: "Times New Roman", sizePt: 11, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 16, id: "figure_source", name: "Figure Source", font: "Times New Roman", sizePt: 11, bold: false, italic: true, uppercase: false, underline: false, alignment: "Center", styleLabel: "Italic" },
  { stt: 17, id: "table_number", name: "Table Number", font: "Times New Roman", sizePt: 12, bold: true, italic: false, uppercase: false, underline: false, alignment: "Center", styleLabel: "Bold" },
  { stt: 18, id: "table_caption", name: "Table Caption", font: "Times New Roman", sizePt: 12, bold: false, italic: false, uppercase: false, underline: false, alignment: "Center", styleLabel: "Regular" },
  { stt: 19, id: "table_header", name: "Table Header", font: "Times New Roman", sizePt: 12, bold: true, italic: false, uppercase: false, underline: false, alignment: "Center", styleLabel: "Bold" },
  { stt: 20, id: "table_content", name: "Table Content", font: "Times New Roman", sizePt: 12, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 21, id: "table_note", name: "Table Note", font: "Times New Roman", sizePt: 11, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 22, id: "table_source", name: "Table Source", font: "Times New Roman", sizePt: 11, bold: false, italic: true, uppercase: false, underline: false, alignment: "Left", styleLabel: "Italic" },
  { stt: 23, id: "note_label", name: "Note Label", font: "Times New Roman", sizePt: 11, bold: false, italic: true, uppercase: false, underline: false, alignment: "Left", styleLabel: "Italic" },
  { stt: 24, id: "note_content", name: "Note Content", font: "Times New Roman", sizePt: 11, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 25, id: "footnote", name: "Footnote", font: "Times New Roman", sizePt: 10, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 26, id: "endnote", name: "Endnote", font: "Times New Roman", sizePt: 10, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 27, id: "header", name: "Header", font: "Times New Roman", sizePt: 10, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 28, id: "footer", name: "Footer", font: "Times New Roman", sizePt: 10, bold: false, italic: false, uppercase: false, underline: false, alignment: "Center", styleLabel: "Regular" },
  { stt: 29, id: "page_number", name: "Page Number", font: "Times New Roman", sizePt: 12, bold: false, italic: false, uppercase: false, underline: false, alignment: "Center", styleLabel: "Regular" },
  { stt: 30, id: "equation", name: "Equation", font: "Cambria Math", sizePt: 13, bold: false, italic: false, uppercase: false, underline: false, alignment: "Center", styleLabel: "Regular" },
  { stt: 31, id: "equation_number", name: "Equation Number", font: "Times New Roman", sizePt: 12, bold: false, italic: false, uppercase: false, underline: false, alignment: "Right", styleLabel: "Regular" },
  { stt: 32, id: "inline_code", name: "Inline Code", font: "Consolas", sizePt: 11, bold: false, italic: false, uppercase: false, underline: false, alignment: "Inherit", styleLabel: "Regular" },
  { stt: 33, id: "code_block", name: "Code Block", font: "Consolas", sizePt: 10, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 34, id: "block_quote", name: "Block Quote", font: "Times New Roman", sizePt: 12, bold: false, italic: false, uppercase: false, underline: false, alignment: "Justify", styleLabel: "Regular" },
  { stt: 35, id: "citation", name: "Citation", font: "Times New Roman", sizePt: 13, bold: false, italic: false, uppercase: false, underline: false, alignment: "Inherit", styleLabel: "Regular" },
  { stt: 36, id: "references", name: "References", font: "Times New Roman", sizePt: 12, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 37, id: "appendix_title", name: "Appendix Title", font: "Times New Roman", sizePt: 16, bold: true, italic: false, uppercase: false, underline: false, alignment: "Center", styleLabel: "Bold" },
  { stt: 38, id: "toc_title", name: "Table of Contents Title", font: "Times New Roman", sizePt: 16, bold: true, italic: false, uppercase: true, underline: false, alignment: "Center", styleLabel: "Bold, Uppercase" },
  { stt: 39, id: "toc_content", name: "Table of Contents Content", font: "Times New Roman", sizePt: 13, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 40, id: "list_of_figures", name: "List of Figures", font: "Times New Roman", sizePt: 13, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 41, id: "list_of_tables", name: "List of Tables", font: "Times New Roman", sizePt: 13, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 42, id: "list_of_abbreviations", name: "List of Abbreviations", font: "Times New Roman", sizePt: 13, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 43, id: "abstract_title", name: "Abstract Title", font: "Times New Roman", sizePt: 16, bold: true, italic: false, uppercase: true, underline: false, alignment: "Center", styleLabel: "Bold, Uppercase" },
  { stt: 44, id: "abstract_content", name: "Abstract Content", font: "Times New Roman", sizePt: 13, bold: false, italic: false, uppercase: false, underline: false, alignment: "Justify", styleLabel: "Regular" },
  { stt: 45, id: "keywords_label", name: "Keywords Label", font: "Times New Roman", sizePt: 13, bold: true, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Bold" },
  { stt: 46, id: "keywords_content", name: "Keywords Content", font: "Times New Roman", sizePt: 13, bold: false, italic: false, uppercase: false, underline: false, alignment: "Left", styleLabel: "Regular" },
  { stt: 47, id: "hyperlink", name: "Hyperlink", font: "Times New Roman", sizePt: 13, bold: false, italic: false, uppercase: false, underline: true, alignment: "Inherit", styleLabel: "Underline" }
];

export const SPACING_RULES = [
  { id: "report_title", name: "Report Title", lineSpacing: 1.0, beforePt: 0, afterPt: 12 },
  { id: "subtitle", name: "Subtitle", lineSpacing: 1.0, beforePt: 0, afterPt: 12 },
  { id: "chapter_title", name: "Chapter Title", lineSpacing: 1.5, beforePt: 18, afterPt: 12 },
  { id: "heading_1", name: "Heading 1", lineSpacing: 1.5, beforePt: 12, afterPt: 6 },
  { id: "heading_2", name: "Heading 2", lineSpacing: 1.5, beforePt: 12, afterPt: 6 },
  { id: "heading_3", name: "Heading 3", lineSpacing: 1.5, beforePt: 6, afterPt: 6 },
  { id: "heading_4", name: "Heading 4", lineSpacing: 1.5, beforePt: 6, afterPt: 3 },
  { id: "heading_5", name: "Heading 5", lineSpacing: 1.5, beforePt: 6, afterPt: 3 },
  { id: "heading_6", name: "Heading 6", lineSpacing: 1.5, beforePt: 6, afterPt: 3 },
  { id: "body_text", name: "Body Text", lineSpacing: 1.5, beforePt: 0, afterPt: 6 },
  { id: "bullet_list", name: "Bullet List", lineSpacing: 1.5, beforePt: 0, afterPt: 3 },
  { id: "numbered_list", name: "Numbered List", lineSpacing: 1.5, beforePt: 0, afterPt: 3 },
  { id: "figure_caption", name: "Figure Caption", lineSpacing: 1.0, beforePt: 6, afterPt: 6 },
  { id: "table_caption", name: "Table Caption", lineSpacing: 1.0, beforePt: 6, afterPt: 6 },
  { id: "table_header", name: "Table Header", lineSpacing: 1.0, beforePt: 0, afterPt: 3 },
  { id: "table_content", name: "Table Content", lineSpacing: 1.0, beforePt: 0, afterPt: 3 },
  { id: "note", name: "Note", lineSpacing: 1.0, beforePt: 3, afterPt: 6 },
  { id: "source", name: "Source", lineSpacing: 1.0, beforePt: 3, afterPt: 6 },
  { id: "footnote", name: "Footnote", lineSpacing: 1.0, beforePt: 0, afterPt: 3 },
  { id: "equation", name: "Equation", lineSpacing: 1.0, beforePt: 6, afterPt: 6 },
  { id: "code_block", name: "Code Block", lineSpacing: 1.0, beforePt: 6, afterPt: 6 },
  { id: "block_quote", name: "Block Quote", lineSpacing: 1.15, beforePt: 6, afterPt: 6 },
  { id: "references", name: "References", lineSpacing: 1.15, beforePt: 0, afterPt: 6 },
  { id: "abstract", name: "Abstract", lineSpacing: 1.5, beforePt: 0, afterPt: 6 },
  { id: "toc", name: "Table of Contents", lineSpacing: 1.5, beforePt: 0, afterPt: 3 }
];

export const PAGE_LAYOUT_RULES = {
  paperSize: "A4",
  paperWidthCm: 21.0,
  paperHeightCm: 29.7,
  orientation: "Portrait",
  marginLeftCm: 3.0,
  marginRightCm: 2.0,
  marginTopCm: 2.0,
  marginBottomCm: 2.0,
  headerDistanceCm: 1.25,
  footerDistanceCm: 1.25,
  firstLineIndentCm: 1.27,
  headingIndentCm: 0.0,
  bulletIndentCm: 0.63,
  bulletHangingIndentCm: 0.63,
  referenceHangingIndentCm: 1.27,
  defaultFont: "Times New Roman",
  defaultFontSizePt: 13,
  defaultLineSpacing: 1.5,
  defaultAlignment: "Justify",
  fontColor: "#000000",
  pageBackground: "#FFFFFF"
};

export const NUMBERING_POSITION_RULES = [
  { component: "Chapter", sample: "CHAPTER 1: INTRODUCTION", position: "Đầu chương" },
  { component: "Heading 1", sample: "1. System Overview", position: "Trên nội dung" },
  { component: "Heading 2", sample: "1.1. System Architecture", position: "Trên nội dung" },
  { component: "Heading 3", sample: "1.1.1. Backend Architecture", position: "Trên nội dung" },
  { component: "Heading 4", sample: "1.1.1.1. Authentication", position: "Trên nội dung" },
  { component: "Heading 5", sample: "1.1.1.1.1. Token Management", position: "Trên nội dung" },
  { component: "Heading 6", sample: "1.1.1.1.1.1. Token Validation", position: "Trên nội dung" },
  { component: "Figure Number", sample: "Figure 1.1.", position: "Dưới hình" },
  { component: "Figure Caption", sample: "System Architecture", position: "Sau Figure Number" },
  { component: "Figure Source", sample: "Source: Project Team, 2026", position: "Dưới Figure Caption" },
  { component: "Figure Note", sample: "Note: Description", position: "Dưới Figure Caption" },
  { component: "Table Number", sample: "Table 1.1.", position: "Trên bảng" },
  { component: "Table Caption", sample: "Functional Requirements", position: "Sau Table Number" },
  { component: "Table Source", sample: "Source: Project Team, 2026", position: "Dưới bảng" },
  { component: "Table Note", sample: "Note: Description", position: "Dưới bảng" },
  { component: "Equation Number", sample: "(1.1)", position: "Bên phải công thức" },
  { component: "Footnote Number", sample: "¹, ², ³", position: "Cuối trang" },
  { component: "Citation (IEEE)", sample: "[1], [2], [3]", position: "Trong nội dung" },
  { component: "Reference (IEEE)", sample: "[1] Author, Title, Year.", position: "Cuối báo cáo" },
  { component: "Appendix", sample: "Appendix A", position: "Đầu phụ lục" },
  { component: "Appendix Figure", sample: "Figure A.1.", position: "Dưới hình" },
  { component: "Appendix Table", sample: "Table A.1.", position: "Trên bảng" },
  { component: "Preliminary Page Number", sample: "i, ii, iii, iv", position: "Footer" },
  { component: "Main Page Number", sample: "1, 2, 3, 4", position: "Footer" }
];

export const WORD_SETUP_RULES = [
  { key: "headingStyles", label: "Heading Styles", expected: "Heading 1 đến Heading 6" },
  { key: "headingNumbering", label: "Heading Numbering", expected: "Multilevel List" },
  { key: "figureNumbering", label: "Figure Numbering", expected: "Insert Caption" },
  { key: "tableNumbering", label: "Table Numbering", expected: "Insert Caption" },
  { key: "crossReference", label: "Cross-reference", expected: "Automatic" },
  { key: "toc", label: "Table of Contents", expected: "Automatic" },
  { key: "lof", label: "List of Figures", expected: "Automatic" },
  { key: "lot", label: "List of Tables", expected: "Automatic" },
  { key: "keepNext", label: "Keep with next", expected: "Bật cho Heading và Table Caption" },
  { key: "keepLines", label: "Keep lines together", expected: "Bật cho Heading" },
  { key: "widowControl", label: "Widow/Orphan Control", expected: "Bật" },
  { key: "repeatHeader", label: "Repeat Header Rows", expected: "Bật cho bảng nhiều trang" },
  { key: "allowRowBreak", label: "Allow row to break across pages", expected: "Tắt mặc định" },
  { key: "pageBreakBefore", label: "Page Break Before", expected: "Bật cho Chapter Title" },
  { key: "manualLineBreak", label: "Manual Line Break", expected: "Hạn chế" },
  { key: "manualNumbering", label: "Manual Numbering", expected: "Không" },
  { key: "manualSpaceAlign", label: "Manual Space Alignment", expected: "Không" },
  { key: "autoHyphenation", label: "Automatic Hyphenation", expected: "Tắt" },
  { key: "updateFields", label: "Update Fields Before Printing", expected: "Bật" }
];

export const RULE_CATEGORIES = {
  STYLE_MISSING: "missing_style",
  AI_EM_DASH: "ai_em_dash",
  IMAGE_IN_HEADING: "image_in_heading",
  IMAGE_MISSING_CAPTION: "image_missing_caption",
  FIGURE_NUMBERING: "figure_numbering",
  TABLE_NUMBERING: "table_numbering",
  HEADING_HIERARCHY: "heading_hierarchy",
  FONT_FAMILY: "wrong_font_family",
  FONT_SIZE: "wrong_font_size",
  FONT_STYLE: "wrong_font_style",
  FONT_COLOR: "wrong_font_color",
  ALIGNMENT: "wrong_alignment",
  SPACING: "wrong_spacing",
  INDENT: "wrong_indent",
  PAGE_LAYOUT: "page_layout",
  MANUAL_FORMATTING: "manual_formatting",
  WORD_SETUP: "word_setup",
  CITATION_FORMAT: "citation_format"
};

export const RULE_CATEGORY_LABELS = {
  [RULE_CATEGORIES.STYLE_MISSING]: "1. Thiếu / Sai loại Style văn bản",
  [RULE_CATEGORIES.AI_EM_DASH]: "2. Lỗi gạch dài AI (—)",
  [RULE_CATEGORIES.IMAGE_IN_HEADING]: "3. Ảnh bị format thành Tiêu đề",
  [RULE_CATEGORIES.IMAGE_MISSING_CAPTION]: "4c. Ảnh thiếu số & tên ảnh (Figure)",
  [RULE_CATEGORIES.FIGURE_NUMBERING]: "4a. Đánh số & vị trí Figure",
  [RULE_CATEGORIES.TABLE_NUMBERING]: "4b. Đánh số & vị trí Table",
  [RULE_CATEGORIES.HEADING_HIERARCHY]: "5. Sai cấp độ Tiêu đề (Heading)",
  [RULE_CATEGORIES.FONT_FAMILY]: "6. Sai Font chữ",
  [RULE_CATEGORIES.FONT_SIZE]: "7. Sai cỡ chữ (Size pt)",
  [RULE_CATEGORIES.FONT_STYLE]: "Kiểu chữ (Bold/Italic/Caps)",
  [RULE_CATEGORIES.FONT_COLOR]: "Màu chữ",
  [RULE_CATEGORIES.ALIGNMENT]: "Căn lề đoạn văn",
  [RULE_CATEGORIES.SPACING]: "Giãn dòng & Before/After",
  [RULE_CATEGORIES.INDENT]: "Thụt lề (Indent)",
  [RULE_CATEGORIES.PAGE_LAYOUT]: "Bố cục trang (A4 & Lề)",
  [RULE_CATEGORIES.MANUAL_FORMATTING]: "Lỗi căn chỉnh thủ công",
  [RULE_CATEGORIES.WORD_SETUP]: "Thiết lập Word / Docs",
  [RULE_CATEGORIES.CITATION_FORMAT]: "Trích dẫn & Tài liệu tham khảo"
};

const COMPONENT_BY_ID = new Map(COMPONENT_STYLES.map((c) => [c.id, c]));
const SPACING_BY_ID = new Map(SPACING_RULES.map((s) => [s.id, s]));

const SPACING_ALIAS = {
  figure_number: "figure_caption",
  table_number: "table_caption",
  figure_note: "note",
  table_note: "note",
  note_label: "note",
  note_content: "note",
  figure_source: "source",
  table_source: "source",
  endnote: "footnote",
  toc_title: "toc",
  toc_content: "toc",
  list_of_figures: "toc",
  list_of_tables: "toc",
  list_of_abbreviations: "toc",
  abstract_title: "abstract",
  abstract_content: "abstract",
  keywords_label: "abstract",
  keywords_content: "abstract",
  appendix_title: "heading_1",
  equation_number: "equation"
};

export const DEFAULT_GENERAL_CONFIG = {
  skipFirstPagesCount: 0,
  defaultFont: "Times New Roman",
  defaultBodySizePt: 13,
  defaultColor: "#000000",
  headingSizes: {
    report_title: 24,
    subtitle: 18,
    chapter_title: 18,
    heading_1: 16,
    heading_2: 14,
    heading_3: 13,
    heading_4: 13,
    heading_5: 12,
    heading_6: 12
  },
  figureNumberMode: "by_chapter", // "by_chapter" | "sequential"
  imageAlignment: "Center", // "Center" | "Left" | "Right" | "Any"
  imageBeforePt: 6,
  imageAfterPt: 6,
  disallowImageInHeading: true,
  requireFigureCaption: true,
  checkPageNumber: true,
  pageNumberAlign: "Center",
  pageNumberSizePt: 12
};

export function getGeneralConfig(customRules = null) {
  const g = customRules?.general || {};
  return {
    ...DEFAULT_GENERAL_CONFIG,
    ...g,
    headingSizes: {
      ...DEFAULT_GENERAL_CONFIG.headingSizes,
      ...(g.headingSizes || {})
    }
  };
}

export function getComponentRule(componentId, customRules = null) {
  const base = COMPONENT_BY_ID.get(componentId) || COMPONENT_BY_ID.get("body_text");
  const general = getGeneralConfig(customRules);
  const derived = { ...base };

  // Apply general default font (except specialized Equation / Code fonts)
  if (general.defaultFont && componentId !== "equation" && componentId !== "inline_code" && componentId !== "code_block") {
    derived.font = general.defaultFont;
  }

  // Apply general heading sizes
  if (general.headingSizes?.[componentId] !== undefined) {
    derived.sizePt = Number(general.headingSizes[componentId]);
  } else if (
    general.defaultBodySizePt &&
    ["body_text", "bullet_list", "numbered_list", "abstract_content", "toc_content", "list_of_figures", "list_of_tables", "list_of_abbreviations", "keywords_label", "keywords_content", "citation", "hyperlink"].includes(componentId)
  ) {
    derived.sizePt = Number(general.defaultBodySizePt);
  }

  if (componentId === "page_number") {
    derived.alignment = general.pageNumberAlign || base.alignment;
    derived.sizePt = Number(general.pageNumberSizePt || base.sizePt);
  }

  const override = customRules?.components?.[componentId];
  return override ? { ...derived, ...override } : derived;
}

export function getSpacingRule(componentId, customRules = null) {
  const mappedId = SPACING_ALIAS[componentId] || componentId;
  const base = SPACING_BY_ID.get(mappedId) || SPACING_BY_ID.get("body_text");
  const override = customRules?.spacing?.[mappedId];
  return override ? { ...base, ...override } : base;
}

export function getPageLayoutRules(customRules = null) {
  return customRules?.layout
    ? { ...PAGE_LAYOUT_RULES, ...customRules.layout }
    : { ...PAGE_LAYOUT_RULES };
}

export const NAMED_STYLE_TO_COMPONENT = {
  TITLE: "report_title",
  SUBTITLE: "subtitle",
  HEADING_1: "heading_1",
  HEADING_2: "heading_2",
  HEADING_3: "heading_3",
  HEADING_4: "heading_4",
  HEADING_5: "heading_5",
  HEADING_6: "heading_6",
  NORMAL_TEXT: "body_text"
};

export const COMPONENT_TO_NAMED_STYLE = {
  report_title: "TITLE",
  subtitle: "SUBTITLE",
  chapter_title: "HEADING_1",
  heading_1: "HEADING_1",
  heading_2: "HEADING_2",
  heading_3: "HEADING_3",
  heading_4: "HEADING_4",
  heading_5: "HEADING_5",
  heading_6: "HEADING_6",
  appendix_title: "HEADING_1",
  toc_title: "HEADING_1",
  abstract_title: "HEADING_1",
  body_text: "NORMAL_TEXT",
  figure_number: "NORMAL_TEXT",
  figure_caption: "NORMAL_TEXT",
  figure_source: "NORMAL_TEXT",
  figure_note: "NORMAL_TEXT",
  table_number: "NORMAL_TEXT",
  table_caption: "NORMAL_TEXT",
  table_source: "NORMAL_TEXT",
  table_note: "NORMAL_TEXT"
};
