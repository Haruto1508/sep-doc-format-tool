import { replaceTextRange } from "./text-edit.js";
/**
 * DOCX (OOXML) Adapter:
 * - Parses .docx archives into a unified DocumentModel
 * - Applies auto-fixes cleanly back to OOXML and exports a patched .docx buffer
 */

import { unzip, zip } from "./zip.js";
import {
  parseXml,
  serializeXml,
  findChild,
  findChildren,
  findDescendants,
  ensureChild,
  createElement
} from "./xml.js";

const TWIPS_PER_CM = 566.929133858;
const TWIPS_PER_PT = 20;

const textDecoder = new TextDecoder("utf-8");

const ALIGN_MAP = {
  left: "Left",
  start: "Left",
  center: "Center",
  right: "Right",
  end: "Right",
  both: "Justify",
  justify: "Justify"
};

const ALIGN_TO_OOXML = {
  Left: "left",
  Center: "center",
  Right: "right",
  Justify: "both"
};

const STYLE_ID_TO_NAMED = {
  Title: "TITLE",
  Subtitle: "SUBTITLE",
  Heading1: "HEADING_1",
  Heading2: "HEADING_2",
  Heading3: "HEADING_3",
  Heading4: "HEADING_4",
  Heading5: "HEADING_5",
  Heading6: "HEADING_6",
  Normal: "NORMAL_TEXT"
};

const NAMED_TO_STYLE_ID = {
  TITLE: "Title",
  SUBTITLE: "Subtitle",
  HEADING_1: "Heading1",
  HEADING_2: "Heading2",
  HEADING_3: "Heading3",
  HEADING_4: "Heading4",
  HEADING_5: "Heading5",
  HEADING_6: "Heading6",
  NORMAL_TEXT: "Normal"
};

function twipsToCm(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round((n / TWIPS_PER_CM) * 100) / 100 : null;
}

function cmToTwips(cm) {
  return Math.round(cm * TWIPS_PER_CM);
}

function twipsToPt(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round((n / TWIPS_PER_PT) * 100) / 100 : null;
}

function halfPtToPt(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n / 2 : null;
}

function readBoolVal(node) {
  if (!node) return null;
  const val = node.attrs?.["w:val"];
  if (val === undefined) return true;
  return val !== "0" && val !== "false" && val !== "off";
}

export function parseRPr(rPrNode) {
  if (!rPrNode) return {};
  const out = {};
  const rFonts = findChild(rPrNode, "w:rFonts");
  if (rFonts) {
    out.font =
      rFonts.attrs?.["w:ascii"] ||
      rFonts.attrs?.["w:hAnsi"] ||
      rFonts.attrs?.["w:cs"] ||
      null;
  }
  const sz = findChild(rPrNode, "w:sz") || findChild(rPrNode, "w:szCs");
  if (sz?.attrs?.["w:val"] !== undefined) {
    out.sizePt = halfPtToPt(sz.attrs["w:val"]);
  }
  const b = findChild(rPrNode, "w:b");
  if (b) out.bold = readBoolVal(b);
  const i = findChild(rPrNode, "w:i");
  if (i) out.italic = readBoolVal(i);
  const caps = findChild(rPrNode, "w:caps");
  if (caps) out.uppercase = readBoolVal(caps);
  const u = findChild(rPrNode, "w:u");
  if (u) {
    const uVal = u.attrs?.["w:val"];
    out.underline = uVal !== "none" && uVal !== "0" && uVal !== "false";
  }
  const color = findChild(rPrNode, "w:color");
  if (color?.attrs?.["w:val"]) {
    const c = color.attrs["w:val"].toUpperCase();
    out.color = c === "AUTO" ? "#000000" : `#${c}`;
  }
  return out;
}

function parsePPr(pPrNode) {
  if (!pPrNode) return {};
  const out = {};
  const pStyle = findChild(pPrNode, "w:pStyle");
  if (pStyle?.attrs?.["w:val"]) {
    out.styleId = pStyle.attrs["w:val"];
  }
  const jc = findChild(pPrNode, "w:jc");
  if (jc?.attrs?.["w:val"]) {
    out.alignment = ALIGN_MAP[jc.attrs["w:val"].toLowerCase()] || null;
  }
  const spacing = findChild(pPrNode, "w:spacing");
  if (spacing?.attrs) {
    if (spacing.attrs["w:before"] !== undefined) {
      out.beforePt = twipsToPt(spacing.attrs["w:before"]);
    }
    if (spacing.attrs["w:after"] !== undefined) {
      out.afterPt = twipsToPt(spacing.attrs["w:after"]);
    }
    if (spacing.attrs["w:line"] !== undefined) {
      const rule = spacing.attrs["w:lineRule"] || "auto";
      const lineNum = Number(spacing.attrs["w:line"]);
      if (Number.isFinite(lineNum) && rule === "auto") {
        out.lineSpacing = Math.round((lineNum / 240) * 100) / 100;
      }
    }
  }
  const ind = findChild(pPrNode, "w:ind");
  if (ind?.attrs) {
    if (ind.attrs["w:left"] !== undefined) out.indentLeftCm = twipsToCm(ind.attrs["w:left"]);
    if (ind.attrs["w:start"] !== undefined) out.indentLeftCm = twipsToCm(ind.attrs["w:start"]);
    if (ind.attrs["w:firstLine"] !== undefined) out.firstLineIndentCm = twipsToCm(ind.attrs["w:firstLine"]);
    if (ind.attrs["w:hanging"] !== undefined) out.hangingIndentCm = twipsToCm(ind.attrs["w:hanging"]);
  }
  const numPr = findChild(pPrNode, "w:numPr");
  if (numPr) {
    const numId = findChild(numPr, "w:numId")?.attrs?.["w:val"];
    const ilvl = Number(findChild(numPr, "w:ilvl")?.attrs?.["w:val"] ?? 0);
    if (numId && numId !== "0") {
      out.listInfo = { numId, level: ilvl };
    }
  }
  for (const [tag, key] of [["w:keepNext", "keepNext"], ["w:keepLines", "keepLines"], ["w:pageBreakBefore", "pageBreakBefore"]]) {
    const flag = findChild(pPrNode, tag);
    if (flag) out[key] = readBoolVal(flag);
  }
  const widow = findChild(pPrNode, "w:widowControl");
  if (widow) out.widowControl = readBoolVal(widow);

  return out;
}

function parseStylesXml(stylesRoot) {
  const stylesById = new Map();
  let docDefaultRPr = {};
  let docDefaultPPr = {};

  if (!stylesRoot) return { stylesById, docDefaultRPr, docDefaultPPr };
  const stylesEl = findChild(stylesRoot, "w:styles");
  if (!stylesEl) return { stylesById, docDefaultRPr, docDefaultPPr };

  const docDefaults = findChild(stylesEl, "w:docDefaults");
  if (docDefaults) {
    const rPrDef = findChild(findChild(docDefaults, "w:rPrDefault"), "w:rPr");
    const pPrDef = findChild(findChild(docDefaults, "w:pPrDefault"), "w:pPr");
    docDefaultRPr = parseRPr(rPrDef);
    docDefaultPPr = parsePPr(pPrDef);
  }

  for (const st of findChildren(stylesEl, "w:style")) {
    const id = st.attrs?.["w:styleId"];
    if (!id) continue;
    const type = st.attrs?.["w:type"];
    const name = findChild(st, "w:name")?.attrs?.["w:val"] || id;
    const basedOn = findChild(st, "w:basedOn")?.attrs?.["w:val"] || null;
    const pPr = parsePPr(findChild(st, "w:pPr"));
    const rPr = parseRPr(findChild(st, "w:rPr"));
    stylesById.set(id, { id, type, name, basedOn, pPr, rPr });
  }

  function resolveStyle(styleId, visited = new Set()) {
    if (!styleId || visited.has(styleId)) {
      return { pPr: { ...docDefaultPPr }, rPr: { ...docDefaultRPr } };
    }
    visited.add(styleId);
    const st = stylesById.get(styleId);
    if (!st) {
      return { pPr: { ...docDefaultPPr }, rPr: { ...docDefaultRPr } };
    }
    const base = st.basedOn
      ? resolveStyle(st.basedOn, visited)
      : { pPr: { ...docDefaultPPr }, rPr: { ...docDefaultRPr } };
    return {
      name: st.name,
      pPr: { ...base.pPr, ...st.pPr },
      rPr: { ...base.rPr, ...st.rPr }
    };
  }

  const resolvedMap = new Map();
  for (const id of stylesById.keys()) {
    resolvedMap.set(id, resolveStyle(id));
  }

  return { stylesById: resolvedMap, docDefaultRPr, docDefaultPPr, rawStylesRoot: stylesRoot };
}

function parseNumberingXml(numberingRoot) {
  const numFormats = new Map();
  if (!numberingRoot) return numFormats;
  const numberingEl = findChild(numberingRoot, "w:numbering");
  if (!numberingEl) return numFormats;

  const abstractMap = new Map();
  for (const abs of findChildren(numberingEl, "w:abstractNum")) {
    const absId = abs.attrs?.["w:abstractNumId"];
    const levels = new Map();
    for (const lvl of findChildren(abs, "w:lvl")) {
      const ilvl = Number(lvl.attrs?.["w:ilvl"] ?? 0);
      const numFmt = findChild(lvl, "w:numFmt")?.attrs?.["w:val"] || "bullet";
      levels.set(ilvl, numFmt);
    }
    abstractMap.set(absId, levels);
  }

  for (const num of findChildren(numberingEl, "w:num")) {
    const numId = num.attrs?.["w:numId"];
    const absId = findChild(num, "w:abstractNumId")?.attrs?.["w:val"];
    if (numId && absId && abstractMap.has(absId)) {
      numFormats.set(numId, abstractMap.get(absId));
    }
  }
  return numFormats;
}

function extractParagraphTextFromRuns(pNode) {
  const runs = [];
  let hasImage = false;
  let imageCount = 0;
  let hasEquation = false;
  let hasManualBreak = false;
  let hasLeadingPageBreak = false;
  let hasTrailingPageBreak = false;
  let seenContentBeforeBreak = false;
  let hasHyperlink = false;

  function walkRun(rNode, inHyperlink = false) {
    const rPr = parseRPr(findChild(rNode, "w:rPr"));
    let text = "";
    const textNodes = [];
    for (const child of rNode.children || []) {
      if (child.type !== "element") continue;
      if (child.name === "w:t" || child.name === "w:delText") {
        const t = (child.children || [])
          .filter((c) => c.type === "text")
          .map((c) => c.text)
          .join("");
        if (t.length > 0) seenContentBeforeBreak = true;
        text += t;
        textNodes.push(child);
      } else if (child.name === "w:tab") {
        text += "\t";
      } else if (child.name === "w:lastRenderedPageBreak") {
        if (seenContentBeforeBreak) hasTrailingPageBreak = true;
        else hasLeadingPageBreak = true;
      } else if (child.name === "w:br" || child.name === "w:cr") {
        const brType = child.attrs?.["w:type"];
        if (brType === "page") {
          if (seenContentBeforeBreak) hasTrailingPageBreak = true;
          else hasLeadingPageBreak = true;
        } else if (!brType || brType === "textWrapping") {
          hasManualBreak = true;
          text += "\n";
        }
      } else if (child.name === "w:drawing" || child.name === "w:pict" || child.name === "w:object") {
        seenContentBeforeBreak = true;
        hasImage = true;
        imageCount++;
      }
    }
    if (text || Object.keys(rPr).length > 0) {
      runs.push({
        text,
        rPr,
        isHyperlink: inHyperlink,
        _rNode: rNode,
        _textNodes: textNodes
      });
    }
  }

  for (const child of pNode.children || []) {
    if (child.type !== "element") continue;
    if (child.name === "w:r") {
      walkRun(child, false);
    } else if (child.name === "w:fldSimple") {
      // Read the cached number of a Word caption field; never replace it.
      for (const run of findChildren(child, "w:r")) walkRun(run);
    } else if (child.name === "w:hyperlink") {
      hasHyperlink = true;
      for (const hChild of child.children || []) {
        if (hChild.type === "element" && hChild.name === "w:r") {
          walkRun(hChild, true);
        }
      }
    } else if (child.name === "m:oMath" || child.name === "m:oMathPara") {
      hasEquation = true;
    } else if (child.name === "w:sdt") {
      const sdtContent = findChild(child, "w:sdtContent");
      for (const sChild of sdtContent?.children || []) {
        if (sChild.type === "element" && sChild.name === "w:r") {
          walkRun(sChild, false);
        }
      }
    }
  }

  if (findDescendants(pNode, "w:drawing").length > 0 || findDescendants(pNode, "w:pict").length > 0) {
    hasImage = true;
  }
  if (findDescendants(pNode, "m:oMath").length > 0 || findDescendants(pNode, "m:oMathPara").length > 0) {
    hasEquation = true;
  }

  const fullText = runs.map((r) => r.text).join("");
  return {
    runs,
    fullText,
    hasImage,
    imageCount: imageCount || Number(hasImage),
    hasEquation,
    hasManualBreak,
    hasLeadingPageBreak,
    hasTrailingPageBreak,
    hasHyperlink
  };
}

function mapStyleIdToNamed(styleId, styleName = "") {
  if (!styleId && !styleName) return "NORMAL_TEXT";
  if (STYLE_ID_TO_NAMED[styleId]) return STYLE_ID_TO_NAMED[styleId];
  const norm = (styleName || styleId || "").toLowerCase().replace(/\s+/g, "");
  if (norm === "title") return "TITLE";
  if (norm === "subtitle") return "SUBTITLE";
  const hMatch = norm.match(/^heading([1-6])$/);
  if (hMatch) return `HEADING_${hMatch[1]}`;
  return "NORMAL_TEXT";
}

export function paragraphFormat(pNode, context) {
  const { stylesById, docDefaultRPr, docDefaultPPr } = context;
  const pPrNode = findChild(pNode, "w:pPr");
  const directPPr = parsePPr(pPrNode);
  const styleId = directPPr.styleId || "Normal";
  const resolvedStyle = stylesById.get(styleId) || { pPr: docDefaultPPr, rPr: docDefaultRPr, name: styleId };

  const effectivePPr = {
    alignment: "Left",
    lineSpacing: 1.0,
    beforePt: 0,
    afterPt: 0,
    indentLeftCm: 0,
    firstLineIndentCm: 0,
    hangingIndentCm: 0,
    ...docDefaultPPr,
    ...resolvedStyle.pPr,
    ...directPPr
  };

  const pMarkRPr = parseRPr(findChild(pPrNode, "w:rPr"));
  const baseRPr = {
    font: "Times New Roman",
    sizePt: 13,
    bold: false,
    italic: false,
    uppercase: false,
    underline: false,
    color: "#000000",
    ...docDefaultRPr,
    ...resolvedStyle.rPr,
    ...pMarkRPr
  };

  return { effectivePPr, baseRPr, styleId, resolvedStyle };
}

function buildParagraphModel(pNode, index, context, extra = {}) {
  const { numFormats } = context;
  const pPrNode = findChild(pNode, "w:pPr");
  const { effectivePPr, baseRPr, styleId, resolvedStyle } = paragraphFormat(pNode, context);
  const extracted = extractParagraphTextFromRuns(pNode);
  const runs = extracted.runs.map((r) => ({
    text: r.text,
    isHyperlink: r.isHyperlink,
    font: r.rPr.font ?? baseRPr.font,
    sizePt: r.rPr.sizePt ?? baseRPr.sizePt,
    bold: r.rPr.bold ?? baseRPr.bold,
    italic: r.rPr.italic ?? baseRPr.italic,
    uppercase: r.rPr.uppercase ?? baseRPr.uppercase,
    underline: r.rPr.underline ?? baseRPr.underline,
    color: r.rPr.color ?? baseRPr.color,
    _rNode: r._rNode,
    _textNodes: r._textNodes
  }));

  // Determine dominant formatting from non-empty text runs
  const nonEmptyRuns = runs.filter((r) => r.text.trim().length > 0);
  const sampleRun = nonEmptyRuns[0] || runs[0] || baseRPr;

  let listType = null;
  if (effectivePPr.listInfo) {
    const lvlMap = numFormats.get(effectivePPr.listInfo.numId);
    const fmt = lvlMap?.get(effectivePPr.listInfo.level) || "bullet";
    listType = fmt === "bullet" ? "bullet" : "numbered";
  }

  return {
    id: `p_${index}`,
    index,
    text: extracted.fullText,
    styleId,
    styleName: resolvedStyle.name || styleId,
    namedStyleType: mapStyleIdToNamed(styleId, resolvedStyle.name),
    hasImage: extracted.hasImage,
    imageCount: extracted.imageCount,
    hasEquation: extracted.hasEquation,
    hasManualBreak: extracted.hasManualBreak,
    hasLeadingPageBreak: extracted.hasLeadingPageBreak,
    hasTrailingPageBreak: extracted.hasTrailingPageBreak,
    hasSectionBreak: Boolean(findChild(pPrNode, "w:sectPr")) &&
      !["continuous", "nextColumn"].includes(findChild(findChild(pPrNode, "w:sectPr"), "w:type")?.attrs?.["w:val"]),
    hasHyperlink: extracted.hasHyperlink,
    pageNumber: extra.pageNumber ?? 1,
    listType,
    listLevel: effectivePPr.listInfo?.level ?? null,
    font: sampleRun.font,
    sizePt: sampleRun.sizePt,
    bold: sampleRun.bold,
    italic: sampleRun.italic,
    uppercase: sampleRun.uppercase,
    underline: sampleRun.underline,
    color: sampleRun.color,
    alignment: effectivePPr.alignment,
    lineSpacing: effectivePPr.lineSpacing,
    beforePt: effectivePPr.beforePt,
    afterPt: effectivePPr.afterPt,
    indentLeftCm: effectivePPr.indentLeftCm,
    firstLineIndentCm: effectivePPr.firstLineIndentCm,
    hangingIndentCm: effectivePPr.hangingIndentCm,
    keepNext: Boolean(effectivePPr.keepNext),
    keepLines: Boolean(effectivePPr.keepLines),
    pageBreakBefore: Boolean(effectivePPr.pageBreakBefore),
    widowControl: effectivePPr.widowControl ?? true,
    inTable: Boolean(extra.inTable),
    tableIndex: extra.tableIndex ?? null,
    tableRowIndex: extra.tableRowIndex ?? null,
    tableColIndex: extra.tableColIndex ?? null,
    isTableHeader: Boolean(extra.isTableHeader),
    inToc: Boolean(extra.inToc),
    runs,
    _pNode: pNode
  };
}

export async function parseDocx(buffer, meta = {}) {
  return parseDocxParts(await unzip(buffer), meta);
}

function parseDocxParts(files, meta, editedRoot) {
  const docBytes = files.get("word/document.xml");
  if (!docBytes) {
    throw new Error("Không tìm thấy word/document.xml trong tệp DOCX.");
  }

  const docRoot = editedRoot ?? parseXml(textDecoder.decode(docBytes));
  const stylesRoot = files.has("word/styles.xml")
    ? parseXml(textDecoder.decode(files.get("word/styles.xml")))
    : null;
  const numberingRoot = files.has("word/numbering.xml")
    ? parseXml(textDecoder.decode(files.get("word/numbering.xml")))
    : null;
  const settingsRoot = files.has("word/settings.xml")
    ? parseXml(textDecoder.decode(files.get("word/settings.xml")))
    : null;

  const styleCtx = parseStylesXml(stylesRoot);
  const numFormats = parseNumberingXml(numberingRoot);
  const ctx = { ...styleCtx, numFormats };

  const documentEl = findChild(docRoot, "w:document");
  const bodyEl = findChild(documentEl, "w:body");
  if (!bodyEl) {
    throw new Error("Tệp DOCX không có thẻ w:body hợp lệ.");
  }

  const paragraphs = [];
  const tables = [];
  let pIndex = 0;
  let tableCount = 0;
  let currentPage = 1;
  let justBroke = false;
  let estPage = 1;
  let estHeightPt = 0;
  const PAGE_CONTENT_HEIGHT_PT = 700;

  function advanceEstimatedHeight(paraModel) {
    const before = paraModel.beforePt || 0;
    const after = paraModel.afterPt || 0;
    const sz = paraModel.sizePt || 13;
    const ls = paraModel.lineSpacing || 1.5;
    let h = before + after;
    if (paraModel.hasImage) {
      h += 220;
    } else if (!paraModel.text || paraModel.text.trim().length === 0) {
      h += sz * ls;
    } else {
      const lines = Math.max(1, Math.ceil(paraModel.text.length / 72));
      h += lines * sz * ls;
    }
    estHeightPt += h;
    if (estHeightPt >= PAGE_CONTENT_HEIGHT_PT) {
      estPage++;
      estHeightPt = 0;
    }
  }

  function processContainer(container, inToc = false) {
    for (const child of container.children || []) {
      if (child.type !== "element") continue;
      if (child.name === "w:p") {
        const model = buildParagraphModel(child, pIndex++, ctx, { inToc, pageNumber: currentPage });
        const blankBreak = !model.text.trim() && !model.hasImage && model.hasLeadingPageBreak;
        if ((model.pageBreakBefore || model.hasLeadingPageBreak) && !blankBreak && !justBroke && model.index > 0) {
          currentPage++;
          model.pageNumber = currentPage;
          estPage = Math.max(estPage + 1, currentPage);
          estHeightPt = 0;
        }
        model.estimatedPageNumber = estPage;
        paragraphs.push(model);
        advanceEstimatedHeight(model);
        justBroke = blankBreak || model.hasTrailingPageBreak || model.hasSectionBreak;
        if (justBroke) {
          currentPage++;
          estPage = Math.max(estPage + 1, currentPage);
          estHeightPt = 0;
        }
      } else if (child.name === "w:tbl") {
        justBroke = false;
        const tIdx = tableCount++;
        const rows = findChildren(child, "w:tr");
        const startParaIdx = pIndex;
        let hasTblHeader = false;

        rows.forEach((tr, rIdx) => {
          const trPr = findChild(tr, "w:trPr");
          const isHeaderRow = rIdx === 0 || Boolean(findChild(trPr, "w:tblHeader"));
          if (findChild(trPr, "w:tblHeader")) hasTblHeader = true;
          const cells = findChildren(tr, "w:tc");
          cells.forEach((tc, cIdx) => {
            for (const cellChild of tc.children || []) {
              if (cellChild.type === "element" && cellChild.name === "w:p") {
                const cellModel = buildParagraphModel(cellChild, pIndex++, ctx, {
                  inTable: true,
                  tableIndex: tIdx,
                  tableRowIndex: rIdx,
                  tableColIndex: cIdx,
                  isTableHeader: isHeaderRow,
                  inToc,
                  pageNumber: currentPage
                });
                cellModel.estimatedPageNumber = estPage;
                paragraphs.push(cellModel);
              }
            }
          });
          estHeightPt += 24;
          if (estHeightPt >= PAGE_CONTENT_HEIGHT_PT) {
            estPage++;
            estHeightPt = 0;
          }
        });

        tables.push({
          tableIndex: tIdx,
          rowCount: rows.length,
          hasRepeatHeader: hasTblHeader,
          startParagraphIndex: startParaIdx,
          endParagraphIndex: pIndex - 1
        });
      } else if (child.name === "w:sdt") {
        const sdtPr = findChild(child, "w:sdtPr");
        const docPartObj = findChild(sdtPr, "w:docPartObj");
        const gallery = findChild(docPartObj, "w:docPartGallery")?.attrs?.["w:val"] || "";
        const isTocSdt = gallery.toLowerCase().includes("table of contents") || inToc;
        const sdtContent = findChild(child, "w:sdtContent");
        if (sdtContent) processContainer(sdtContent, isTocSdt);
      }
    }
  }

  processContainer(bodyEl, false);

  // Page layout from final sectPr
  const sectPr = findChild(bodyEl, "w:sectPr") || findDescendants(bodyEl, "w:sectPr").slice(-1)[0] || null;
  const layout = {};
  if (sectPr) {
    const pgSz = findChild(sectPr, "w:pgSz");
    if (pgSz?.attrs) {
      layout.pageWidthCm = twipsToCm(pgSz.attrs["w:w"]);
      layout.pageHeightCm = twipsToCm(pgSz.attrs["w:h"]);
      layout.orientation = pgSz.attrs["w:orient"] === "landscape" ? "Landscape" : "Portrait";
    }
    const pgMar = findChild(sectPr, "w:pgMar");
    if (pgMar?.attrs) {
      layout.marginTopCm = twipsToCm(pgMar.attrs["w:top"]);
      layout.marginBottomCm = twipsToCm(pgMar.attrs["w:bottom"]);
      layout.marginLeftCm = twipsToCm(pgMar.attrs["w:left"]);
      layout.marginRightCm = twipsToCm(pgMar.attrs["w:right"]);
      layout.headerDistanceCm = twipsToCm(pgMar.attrs["w:header"]);
      layout.footerDistanceCm = twipsToCm(pgMar.attrs["w:footer"]);
    }
  }

  const bgNode = findChild(documentEl, "w:background");
  if (bgNode?.attrs?.["w:color"]) {
    layout.pageBackground = `#${bgNode.attrs["w:color"].toUpperCase()}`;
  } else {
    layout.pageBackground = "#FFFFFF";
  }

  // Word settings check
  const settings = {
    autoHyphenation: false,
    updateFields: false
  };
  if (settingsRoot) {
    const settingsEl = findChild(settingsRoot, "w:settings");
    if (settingsEl) {
      const hyp = findChild(settingsEl, "w:autoHyphenation");
      settings.autoHyphenation = hyp ? readBoolVal(hyp) : false;
      const upd = findChild(settingsEl, "w:updateFields");
      settings.updateFields = upd ? readBoolVal(upd) : false;
    }
  }

  // Parse footer*.xml for Page Number verification
  const footerInfo = { hasFooter: false, hasPageNumber: false, alignment: null, font: null, sizePt: null };
  for (const [fName, fBytes] of files.entries()) {
    if (/^word\/footer\d*\.xml$/i.test(fName)) {
      footerInfo.hasFooter = true;
      const fRoot = parseXml(textDecoder.decode(fBytes));
      const fParas = findDescendants(fRoot, "w:p");
      for (const fp of fParas) {
        const instrs = findDescendants(fp, "w:instrText")
          .map((n) => (n.children || []).map((c) => c.text || "").join(""))
          .join(" ");
        const fldSimples = findDescendants(fp, "w:fldSimple")
          .map((n) => n.attrs?.["w:instr"] || "")
          .join(" ");
        const sdtGallery = findDescendants(fp, "w:docPartGallery")
          .map((n) => n.attrs?.["w:val"] || "")
          .join(" ");
        if (/\bPAGE\b/i.test(instrs) || /\bPAGE\b/i.test(fldSimples) || /Page Numbers/i.test(sdtGallery)) {
          footerInfo.hasPageNumber = true;
          const m = buildParagraphModel(fp, 0, ctx, {});
          footerInfo.alignment = m.alignment;
          // "Page " and the PAGE field often have different text styles.
          const runs = findDescendants(fp, "w:r");
          const field = runs.findIndex(run => findDescendants(run, "w:instrText").some(node =>
            /\bPAGE\b/i.test(node.children.map(c => c.text || "").join(""))));
          const result = field >= 0 ? runs.slice(field + 1).find(run => findChild(run, "w:t")) :
            findDescendants(fp, "w:fldSimple").filter(node => /\bPAGE\b/i.test(node.attrs?.["w:instr"] || ""))
              .flatMap(node => findDescendants(node, "w:r"))[0];
          const style = parseRPr(findChild(result || runs[field], "w:rPr"));
          footerInfo.font = style.font || m.font;
          footerInfo.sizePt = style.sizePt || m.sizePt;
          break;
        }
      }
    }
  }

  return {
    sourceType: "docx",
    title: meta.title || "Document.docx",
    paragraphs,
    tables,
    layout,
    settings,
    footerInfo,
    _docxContext: {
      files,
      styleContext: ctx,
      numberingRoot,
      docRoot,
      stylesRoot,
      settingsRoot,
      bodyEl,
      sectPr
    }
  };
}

const PPR_ORDER = [
  "w:pStyle",
  "w:keepNext",
  "w:keepLines",
  "w:pageBreakBefore",
  "w:framePr",
  "w:widowControl",
  "w:numPr",
  "w:suppressLineNumbers",
  "w:pBdr",
  "w:shd",
  "w:tabs",
  "w:suppressAutoHyphens",
  "w:kinsoku",
  "w:wordWrap",
  "w:overflowPunct",
  "w:topLinePunct",
  "w:autoSpaceDE",
  "w:autoSpaceDN",
  "w:bidi",
  "w:adjustRightInd",
  "w:snapToGrid",
  "w:spacing",
  "w:ind",
  "w:contextualSpacing",
  "w:mirrorIndents",
  "w:suppressOverlap",
  "w:jc",
  "w:textDirection",
  "w:textAlignment",
  "w:textboxTightWrap",
  "w:outlineLvl",
  "w:divId",
  "w:cnfStyle",
  "w:rPr",
  "w:sectPr",
  "w:pPrChange"
];

const RPR_ORDER = [
  "w:rStyle",
  "w:rFonts",
  "w:b",
  "w:bCs",
  "w:i",
  "w:iCs",
  "w:caps",
  "w:smallCaps",
  "w:strike",
  "w:dstrike",
  "w:outline",
  "w:shadow",
  "w:emboss",
  "w:imprint",
  "w:noProof",
  "w:snapToGrid",
  "w:vanish",
  "w:webHidden",
  "w:color",
  "w:spacing",
  "w:w",
  "w:kern",
  "w:position",
  "w:sz",
  "w:szCs",
  "w:highlight",
  "w:u",
  "w:effect",
  "w:bdr",
  "w:shd",
  "w:fitText",
  "w:vertAlign",
  "w:rtl",
  "w:cs",
  "w:em",
  "w:lang",
  "w:eastAsianLayout",
  "w:specVanish",
  "w:oMath",
  "w:rPrChange"
];

function sortChildrenBySchema(node, orderList) {
  const rank = new Map(orderList.map((name, i) => [name, i]));
  node.children.sort((a, b) => {
    const ra = rank.has(a.name) ? rank.get(a.name) : 999;
    const rb = rank.has(b.name) ? rank.get(b.name) : 999;
    return ra - rb;
  });
}

function setBoolElement(parent, tagName, value) {
  let el = findChild(parent, tagName);
  if (!el) {
    el = createElement(tagName, {});
    parent.children.push(el);
  }
  el.attrs["w:val"] = value ? "1" : "0";
}

function applyRunFormatting(rNode, patch) {
  let rPr = findChild(rNode, "w:rPr");
  if (!rPr) {
    rPr = createElement("w:rPr");
    rNode.children.unshift(rPr);
  }
  if (patch.font) {
    const rFonts = ensureChild(rPr, "w:rFonts");
    // An explicit local font/color must also override the previous theme.
    for (const key of ["w:asciiTheme", "w:hAnsiTheme", "w:cstheme", "w:csTheme"]) delete rFonts.attrs[key];
    rFonts.attrs["w:ascii"] = patch.font;
    rFonts.attrs["w:hAnsi"] = patch.font;
    rFonts.attrs["w:cs"] = patch.font;
  }
  if (patch.sizePt !== undefined) {
    const halfPts = String(Math.round(patch.sizePt * 2));
    ensureChild(rPr, "w:sz").attrs["w:val"] = halfPts;
    ensureChild(rPr, "w:szCs").attrs["w:val"] = halfPts;
  }
  if (patch.bold !== undefined) {
    setBoolElement(rPr, "w:b", patch.bold);
    setBoolElement(rPr, "w:bCs", patch.bold);
  }
  if (patch.italic !== undefined) {
    setBoolElement(rPr, "w:i", patch.italic);
    setBoolElement(rPr, "w:iCs", patch.italic);
  }
  if (patch.uppercase !== undefined) {
    setBoolElement(rPr, "w:caps", patch.uppercase);
  }
  if (patch.underline !== undefined) {
    ensureChild(rPr, "w:u").attrs["w:val"] = patch.underline ? "single" : "none";
  }
  if (patch.color) {
    const hex = patch.color.replace("#", "").toUpperCase();
    const color = ensureChild(rPr, "w:color");
    for (const key of ["w:themeColor", "w:themeShade", "w:themeTint"]) delete color.attrs[key];
    color.attrs["w:val"] = hex;
  }
  sortChildrenBySchema(rPr, RPR_ORDER);
}

// Offsets count UTF-16 code units of the original w:t nodes. The preview
// attaches these offsets to visible text, never to generated labels or fields.
// Hidden revisions and nested boxes can leave gaps in a selection.
export function textOffsets(paragraph) {
  const offsets = new Map();
  let offset = 0;
  for (const node of findDescendants(paragraph, "w:t")) {
    offsets.set(node, offset);
    for (const part of node.children) offset += part.text?.length || 0;
  }
  return offsets;
}

function formatRanges(paragraph, action) {
  const offsets = textOffsets(paragraph);
  const ranges = action.ranges;
  let expected = 0, formatted = 0, last = 0;
  for (const { start, end } of ranges) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < last || end <= start) {
      throw new Error("Vùng chữ không hợp lệ. Hãy chọn lại nội dung.");
    }
    expected += end - start;
    last = end;
  }

  // Divide only affected runs. Copy formatting into each fragment, but keep
  // every tab, break, reference and drawing exactly once in its original order.
  function split(run) {
    const properties = findChild(run, "w:rPr");
    const parts = [];
    function append(child, selected) {
      if (parts.at(-1)?.selected !== selected) parts.push({ selected, children: [] });
      parts.at(-1).children.push(child);
    }
    for (const child of run.children) {
      if (child === properties || (child.type === "text" && !child.text.trim())) continue;
      if (child.name !== "w:t") {
        append(child, false);
        continue;
      }
      const offset = offsets.get(child);
      const text = child.children.map(c => c.text || "").join("");
      let cursor = 0;
      function fragment(start, end, selected) {
        if (start >= end) return;
        if (selected) formatted += end - start;
        const value = text.slice(start, end);
        if (/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(value)) {
          throw new Error("Hãy chọn trọn ký tự cần định dạng.");
        }
        append({ ...child, attrs: { ...child.attrs, "xml:space": "preserve" },
          children: [{ type: "text", text: value }] }, selected);
      }
      for (const range of ranges) {
        if (range.start >= offset + text.length) break;
        if (range.end <= offset) continue;
        const start = Math.max(0, range.start - offset);
        const end = Math.min(text.length, range.end - offset);
        fragment(cursor, start, false);
        fragment(start, end, true);
        cursor = end;
      }
      if (!cursor) append(child, false);
      else fragment(cursor, text.length, false);
    }
    if (!parts.some(p => p.selected)) return [run];
    return parts.map(part => {
      const children = part.children;
      if (properties) children.unshift(structuredClone(properties));
      const result = { ...run, attrs: { ...run.attrs }, children };
      if (part.selected) applyRunFormatting(result, action);
      return result;
    });
  }
  function visit(parent) {
    const children = [];
    for (const child of parent.children) {
      if (child.name === "w:r") {
        for (const fragment of split(child)) children.push(fragment);
      } else {
        if (child.type === "element" && !["w:p", "w:pPr", "w:del", "w:moveFrom"].includes(child.name)) visit(child);
        children.push(child);
      }
    }
    parent.children = children;
  }
  visit(paragraph);
  if (!expected || formatted !== expected) throw new Error("Vùng chữ đã thay đổi. Hãy bôi đen lại.");
}

// Apply replacements from right to left without moving the caption body, link or
// adjoining words into the text run that holds the first character of the edit.
function editTextRuns(pNode, edits) {
  let offset = 0;
  const spans = [];
  for (const run of extractParagraphTextFromRuns(pNode).runs) {
    for (const child of run._rNode.children) {
      if (child.name === "w:tab" || child.name === "w:cr" || (child.name === "w:br" && child.attrs?.["w:type"] !== "page")) offset++;
      if (child.name !== "w:t" && child.name !== "w:delText") continue;
      for (const node of child.children.filter(c => c.type === "text")) {
        const end = offset + node.text.length;
        spans.push({ node, child, start: offset, end });
        offset = end;
      }
    }
  }
  for (const edit of edits) {
    for (const span of spans) {
      if (span.end <= edit.start || span.start >= edit.end) continue;
      const left = Math.max(0, edit.start - span.start);
      const replacement = span.start <= edit.start ? edit.text : "";
      span.node.text = span.node.text.slice(0, left) + replacement + span.node.text.slice(edit.end - span.start);
      span.child.attrs["xml:space"] = "preserve";
    }
  }
}

function replaceTextInParagraphNode(pNode, replacerFn) {
  const runs = findDescendants(pNode, "w:r");
  for (const rNode of runs) {
    for (const child of rNode.children || []) {
      if (child.type === "element" && child.name === "w:t") {
        for (const tChild of child.children || []) {
          if (tChild.type === "text") {
            const next = replacerFn(tChild.text);
            if (next !== tChild.text) {
              tChild.text = next;
              if (/^\s|\s$/.test(next)) {
                child.attrs["xml:space"] = "preserve";
              }
            }
          }
        }
      }
    }
  }
}

/**
 * Applies a list of FixAction objects to a parsed DOCX model and returns a new Uint8Array.
 */
export async function applyFixesToDocx(docModel, fixActions) {
  return zip(editParts(docModel, fixActions));
}

function editParts(docModel, fixActions) {
  const ctx = docModel._docxContext;
  if (!ctx) {
    throw new Error("Tài liệu này không có ngữ cảnh DOCX để xuất tệp.");
  }

  const paraByIndex = new Map(docModel.paragraphs.map((p) => [p.index, p]));

  for (const action of fixActions) {
    if (action.type === "updatePageLayout") {
      let sectPr = ctx.sectPr;
      if (!sectPr) {
        sectPr = createElement("w:sectPr");
        ctx.bodyEl.children.push(sectPr);
        ctx.sectPr = sectPr;
      }
      if (action.paperWidthCm && action.paperHeightCm) {
        const pgSz = ensureChild(sectPr, "w:pgSz");
        pgSz.attrs["w:w"] = String(cmToTwips(action.paperWidthCm));
        pgSz.attrs["w:h"] = String(cmToTwips(action.paperHeightCm));
        delete pgSz.attrs["w:orient"];
      }
      const pgMar = ensureChild(sectPr, "w:pgMar");
      if (action.marginTopCm !== undefined) pgMar.attrs["w:top"] = String(cmToTwips(action.marginTopCm));
      if (action.marginBottomCm !== undefined) pgMar.attrs["w:bottom"] = String(cmToTwips(action.marginBottomCm));
      if (action.marginLeftCm !== undefined) pgMar.attrs["w:left"] = String(cmToTwips(action.marginLeftCm));
      if (action.marginRightCm !== undefined) pgMar.attrs["w:right"] = String(cmToTwips(action.marginRightCm));
      if (action.headerDistanceCm !== undefined) pgMar.attrs["w:header"] = String(cmToTwips(action.headerDistanceCm));
      if (action.footerDistanceCm !== undefined) pgMar.attrs["w:footer"] = String(cmToTwips(action.footerDistanceCm));
      continue;
    }

    const para = paraByIndex.get(action.paragraphIndex);
    if (!para?._pNode) continue;
    const pNode = para._pNode;
    if (action.type === "formatTextRanges") {
      formatRanges(pNode, action);
      continue;
    }
    let pPr = findChild(pNode, "w:pPr");
    if (!pPr) {
      pPr = createElement("w:pPr");
      pNode.children.unshift(pPr);
    }

    if (action.type === "replaceText") {
      if (action.edits) {
        editTextRuns(pNode, action.edits);
        continue;
      }
      if (action.find !== undefined && action.replace !== undefined) {
        // First try per-run replacement; if pattern spans runs, consolidate into first run
        const beforeText = extractParagraphTextFromRuns(pNode).fullText;
        replaceTextInParagraphNode(pNode, (t) => t.split(action.find).join(action.replace));
        const afterText = extractParagraphTextFromRuns(pNode).fullText;
        if (beforeText === afterText && beforeText.includes(action.find)) {
          const updated = beforeText.split(action.find).join(action.replace);
          const allRuns = findDescendants(pNode, "w:r");
          if (allRuns.length > 0) {
            const firstT = findChild(allRuns[0], "w:t");
            if (firstT) {
              firstT.children = [{ type: "text", text: updated }];
              firstT.attrs["xml:space"] = "preserve";
            }
            for (let i = 1; i < allRuns.length; i++) {
              for (const tc of findChildren(allRuns[i], "w:t")) {
                tc.children = [{ type: "text", text: "" }];
              }
            }
          }
        }
      }
      if (action.uppercaseText) {
        replaceTextInParagraphNode(pNode, (t) => t.toUpperCase());
      }
    } else if (action.type === "updateParagraphStyle") {
      if (action.namedStyleType) {
        const styleId = NAMED_TO_STYLE_ID[action.namedStyleType] || "Normal";
        ensureChild(pPr, "w:pStyle").attrs["w:val"] = styleId;
      }
      if (action.alignment && ALIGN_TO_OOXML[action.alignment]) {
        ensureChild(pPr, "w:jc").attrs["w:val"] = ALIGN_TO_OOXML[action.alignment];
      }
      if (
        action.lineSpacing !== undefined ||
        action.beforePt !== undefined ||
        action.afterPt !== undefined
      ) {
        const sp = ensureChild(pPr, "w:spacing");
        for (const edge of ["before", "after"]) {
          const value = action[edge + "Pt"];
          if (value === undefined) continue;
          delete sp.attrs["w:" + edge + "Lines"];
          sp.attrs["w:" + edge + "Autospacing"] = "0";
          sp.attrs["w:" + edge] = String(Math.round(value * 20));
        }
        if (action.lineSpacing !== undefined) {
          sp.attrs["w:line"] = String(Math.round(action.lineSpacing * 240));
          sp.attrs["w:lineRule"] = "auto";
        }
      }
      if (
        action.firstLineIndentCm !== undefined ||
        action.indentLeftCm !== undefined ||
        action.hangingIndentCm !== undefined
      ) {
        const ind = ensureChild(pPr, "w:ind");
        if (action.indentLeftCm !== undefined) {
          delete ind.attrs["w:start"];
          delete ind.attrs["w:leftChars"];
          delete ind.attrs["w:startChars"];
          ind.attrs["w:left"] = String(cmToTwips(action.indentLeftCm));
        }
        if (action.firstLineIndentCm !== undefined || action.hangingIndentCm !== undefined) {
          delete ind.attrs["w:firstLineChars"];
          delete ind.attrs["w:hangingChars"];
        }
        if (action.firstLineIndentCm !== undefined) {
          delete ind.attrs["w:hanging"];
          ind.attrs["w:firstLine"] = String(cmToTwips(action.firstLineIndentCm));
        }
        if (action.hangingIndentCm !== undefined) {
          delete ind.attrs["w:firstLine"];
          ind.attrs["w:hanging"] = String(cmToTwips(action.hangingIndentCm));
        }
      }
      for (const field of ["keepNext", "keepLines", "pageBreakBefore", "widowControl"]) {
        if (action[field] !== undefined) setBoolElement(pPr, "w:" + field, action[field]);
      }
      sortChildrenBySchema(pPr, PPR_ORDER);
    } else if (action.type === "updateTextStyle") {
      const runs = findDescendants(pNode, "w:r");
      for (const rNode of runs) {
        applyRunFormatting(rNode, action);
      }
      const pMarkRPr = ensureChild(pPr, "w:rPr");
      applyRunFormatting({ children: [pMarkRPr] }, action);
      sortChildrenBySchema(pPr, PPR_ORDER);
    }
  }

  const nextFiles = new Map(ctx.files);
  nextFiles.set("word/document.xml", new TextEncoder().encode(serializeXml(ctx.docRoot)));
  return nextFiles;
}

// A session owns its mutable XML tree. Reuse the unmodified ZIP entries (including
// images) and keep just the previous document XML for each undo step.
export async function openDocx(buffer, title, checkpoint = null) {
  const meta = { title };
  const mainPart = "word/document.xml";
  const files = await unzip(buffer);
  const original = files.get(mainPart);
  const blobs = new WeakMap();
  let history = [], future = [], downloaded = original;

  // The unchanged archive (including images) is stored once. Each revision
  // carries only document.xml. A null part refers back to the original XML.
  if (checkpoint) {
    const { frames, index, saved } = checkpoint;
    if (!Array.isArray(frames) || frames.length > 11 || !Number.isInteger(index) || !frames[index]) {
      throw new Error("Lịch sử chỉnh sửa không hợp lệ.");
    }
    const revisions = await Promise.all(frames.map(async ({ part, change }) => {
      if (part === null) return { bytes: original, change };
      const bytes = new Uint8Array(await part.arrayBuffer());
      blobs.set(bytes, part);
      return { bytes, change };
    }));
    history = revisions.slice(0, index);
    future = revisions.slice(index + 1);
    downloaded = revisions[saved]?.bytes;
    files.set(mainPart, revisions[index].bytes);
  }

  let model = parseDocxParts(files, meta);
  let pending = null;
  const currentPart = () => model._docxContext.files.get(mainPart);

  function snapshot() {
    // F5 can arrive before the typing debounce. Snapshot the live XML without
    // committing a new undo step if the user cancels the browser prompt.
    const past = pending ? [...history, { bytes: currentPart(), change: pending }].slice(-10) : history;
    const bytes = pending ? editParts(model, []).get(mainPart) : currentPart();
    const revisions = [...past, { bytes }, ...(pending ? [] : future)];
    const frames = revisions.map(({ bytes, change }) => {
      if (bytes === original) return { part: null, change };
      if (!blobs.has(bytes)) blobs.set(bytes, new Blob([bytes]));
      return { part: blobs.get(bytes), change };
    });
    return { frames, index: past.length, saved: revisions.findIndex(r => r.bytes === downloaded) };
  }

  function updated(source, actions) {
    return parseDocxParts(editParts(source, actions), meta, source._docxContext.docRoot);
  }

  function save(next, change) {
    history.push({ bytes: currentPart(), change });
    model = next;
    if (history.length > 10) history.shift();
    future.length = 0;
    pending = null;
  }

  // Keep typing cheap even in long reports. The current paragraph and its XML
  // are live. Encode the whole document only at a pause or before a command.
  function commit() {
    if (pending) save(updated(model, []), pending);
  }

  function restore(from, to) {
    commit();
    if (!from.length) return;
    const { bytes, change } = from.at(-1);
    const files = new Map(model._docxContext.files);
    files.set(mainPart, bytes);
    const restored = parseDocxParts(files, meta);
    to.push({ bytes: currentPart(), change });
    model = restored;
    from.pop();
    return change;
  }

  return {
    get model() { return model; },
    get canUndo() { return pending !== null || history.length > 0; },
    get canRedo() { return !pending && future.length > 0; },
    get dirty() { return pending !== null || currentPart() !== downloaded; },
    get pending() { return pending !== null; },
    snapshot,
    commit,
    type(edit) {
      const { paragraphIndex, start, lines, endParagraphIndex = paragraphIndex } = edit;
      const before = { index: paragraphIndex, offset: start };
      const after = { index: paragraphIndex + lines.length - 1, offset: (lines.length > 1 ? 0 : start) + lines.at(-1).length };
      if (pending && (lines.length > 1 || endParagraphIndex !== paragraphIndex || pending.after.index !== paragraphIndex)) commit();
      const structural = replaceTextRange(model, edit, applyRunFormatting);
      pending = { before: pending?.before ?? before, after, delta: after.index - endParagraphIndex };
      const change = pending;
      if (structural) commit();
      else {
        const p = model.paragraphs[paragraphIndex];
        model.paragraphs[paragraphIndex] = { ...p, ...buildParagraphModel(p._pNode, paragraphIndex, model._docxContext.styleContext, p) };
      }
      return { ...change, structural };
    },
    apply(actions, review) {
      if (!actions.length) return;
      commit();
      const { files } = model._docxContext;
      try {
        // A recheck may reveal inherited formatting. Save one undo entry
        // for the whole command, and roll back every pass if a recheck fails.
        let draft = updated(model, actions);
        if (review) {
          for (let pass = 1; ; pass++) {
            const more = review(draft, pass);
            if (!more.length) break;
            draft = updated(draft, more);
          }
        }
        save(draft);
      } catch (error) {
        // editParts may have changed individual XML nodes before failing.
        model = parseDocxParts(files, meta);
        throw error;
      }
    },
    undo() { return restore(history, future); },
    redo() { return restore(future, history); },
    exportBytes() { commit(); return zip(model._docxContext.files); },
    markDownloaded() { commit(); downloaded = currentPart(); }
  };
}
