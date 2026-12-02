/**
 * Google Docs REST API v1 Adapter:
 * - Converts documents.get JSON response into unified DocumentModel
 * - Compiles FixAction[] into documents.batchUpdate requests
 */

const PT_PER_CM = 28.3464567;

const GDOCS_ALIGN_MAP = {
  START: "Left",
  CENTER: "Center",
  END: "Right",
  JUSTIFIED: "Justify"
};

const ALIGN_TO_GDOCS = {
  Left: "START",
  Center: "CENTER",
  Right: "END",
  Justify: "JUSTIFIED"
};

function ptToCm(pt) {
  if (typeof pt !== "number" || !Number.isFinite(pt)) return 0;
  return Math.round((pt / PT_PER_CM) * 100) / 100;
}

function cmToPt(cm) {
  return Math.round(cm * PT_PER_CM * 100) / 100;
}

function rgbColorToHex(colorObj) {
  const rgb = colorObj?.color?.rgbColor;
  if (!rgb) return "#000000";
  const r = Math.round((rgb.red || 0) * 255).toString(16).padStart(2, "0");
  const g = Math.round((rgb.green || 0) * 255).toString(16).padStart(2, "0");
  const b = Math.round((rgb.blue || 0) * 255).toString(16).padStart(2, "0");
  return `#${r}${g}${b}`.toUpperCase();
}

function buildNamedStylesMap(docJson) {
  const map = new Map();
  const list = docJson.namedStyles?.styles || [];
  for (const st of list) {
    map.set(st.namedStyleType, st);
  }
  return map;
}

function resolveListType(bullet, lists) {
  if (!bullet?.listId) return null;
  const level = bullet.nestingLevel || 0;
  const listDef = lists?.[bullet.listId];
  const glyphType = listDef?.listProperties?.nestingLevels?.[level]?.glyphType;
  if (!glyphType || glyphType === "GLYPH_TYPE_UNSPECIFIED") {
    const glyphSym = listDef?.listProperties?.nestingLevels?.[level]?.glyphSymbol;
    return glyphSym ? "bullet" : "bullet";
  }
  return "numbered";
}

function parseParagraphElement(paraContainer, index, namedStylesMap, lists, extra = {}) {
  const p = paraContainer.paragraph;
  const pStyle = p.paragraphStyle || {};
  const namedStyleType = pStyle.namedStyleType || "NORMAL_TEXT";
  const baseStyle = namedStylesMap.get(namedStyleType) || {};
  const basePStyle = baseStyle.paragraphStyle || {};
  const baseTStyle = baseStyle.textStyle || {};
  const normalStyle = namedStylesMap.get("NORMAL_TEXT") || {};

  const effAlignment =
    GDOCS_ALIGN_MAP[pStyle.alignment || basePStyle.alignment] || "Left";
  const rawLineSpacing = pStyle.lineSpacing ?? basePStyle.lineSpacing ?? 115;
  const lineSpacing = Math.round((rawLineSpacing / 100) * 100) / 100;
  const beforePt = pStyle.spaceAbove?.magnitude ?? basePStyle.spaceAbove?.magnitude ?? 0;
  const afterPt = pStyle.spaceBelow?.magnitude ?? basePStyle.spaceBelow?.magnitude ?? 0;
  const indentLeftCm = ptToCm(pStyle.indentStart?.magnitude ?? basePStyle.indentStart?.magnitude ?? 0);
  const firstLineRawPt = pStyle.indentFirstLine?.magnitude ?? basePStyle.indentFirstLine?.magnitude ?? 0;
  const firstLineIndentCm = firstLineRawPt > 0 ? ptToCm(firstLineRawPt) : 0;
  const hangingIndentCm = firstLineRawPt < 0 ? ptToCm(Math.abs(firstLineRawPt)) : 0;

  let hasImage = false;
  let hasEquation = false;
  let hasHyperlink = false;
  let hasManualBreak = false;
  let hasPageBreak = false;
  const runs = [];
  let fullText = "";

  for (const elem of p.elements || []) {
    if (elem.inlineObjectElement) {
      hasImage = true;
    } else if (elem.equation) {
      hasEquation = true;
    } else if (elem.pageBreak) {
      hasPageBreak = true;
    } else if (elem.textRun) {
      const content = elem.textRun.content || "";
      const cleanContent = content.endsWith("\n") && elem === p.elements[p.elements.length - 1]
        ? content.slice(0, -1)
        : content;
      if (cleanContent.includes("\n") || cleanContent.includes("\u000b")) {
        hasManualBreak = true;
      }
      const ts = elem.textRun.textStyle || {};
      const isLink = Boolean(ts.link);
      if (isLink) hasHyperlink = true;

      const font =
        ts.weightedFontFamily?.fontFamily ||
        baseTStyle.weightedFontFamily?.fontFamily ||
        normalStyle.textStyle?.weightedFontFamily?.fontFamily ||
        "Arial";
      const sizePt =
        ts.fontSize?.magnitude ??
        baseTStyle.fontSize?.magnitude ??
        normalStyle.textStyle?.fontSize?.magnitude ??
        11;
      const bold = ts.bold ?? baseTStyle.bold ?? false;
      const italic = ts.italic ?? baseTStyle.italic ?? false;
      const underline = ts.underline ?? baseTStyle.underline ?? false;
      const color = ts.foregroundColor
        ? rgbColorToHex(ts.foregroundColor)
        : baseTStyle.foregroundColor
        ? rgbColorToHex(baseTStyle.foregroundColor)
        : "#000000";

      fullText += cleanContent;
      runs.push({
        text: cleanContent,
        startIndex: elem.startIndex,
        endIndex: elem.endIndex,
        isHyperlink: isLink,
        font,
        sizePt,
        bold,
        italic,
        uppercase: false,
        underline,
        color
      });
    }
  }

  const nonEmptyRuns = runs.filter((r) => r.text.trim().length > 0);
  const sample = nonEmptyRuns[0] || runs[0] || {
    font: baseTStyle.weightedFontFamily?.fontFamily || "Arial",
    sizePt: baseTStyle.fontSize?.magnitude ?? 11,
    bold: baseTStyle.bold ?? false,
    italic: baseTStyle.italic ?? false,
    underline: baseTStyle.underline ?? false,
    color: "#000000"
  };

  return {
    id: `p_${index}`,
    index,
    startIndex: paraContainer.startIndex,
    endIndex: paraContainer.endIndex,
    text: fullText,
    styleId: namedStyleType,
    styleName: namedStyleType,
    namedStyleType,
    hasImage,
    hasEquation,
    hasManualBreak,
    hasPageBreak,
    hasHyperlink,
    pageNumber: extra.pageNumber ?? 1,
    listType: resolveListType(p.bullet, lists),
    listLevel: p.bullet?.nestingLevel ?? null,
    font: sample.font,
    sizePt: sample.sizePt,
    bold: sample.bold,
    italic: sample.italic,
    uppercase: false,
    underline: sample.underline,
    color: sample.color,
    alignment: effAlignment,
    lineSpacing,
    beforePt,
    afterPt,
    indentLeftCm,
    firstLineIndentCm,
    hangingIndentCm,
    keepNext: Boolean(pStyle.keepWithNext),
    keepLines: Boolean(pStyle.keepLinesTogether),
    pageBreakBefore: Boolean(pStyle.pageBreakBefore),
    widowControl: !(pStyle.avoidWidowAndOrphan === false),
    inTable: Boolean(extra.inTable),
    tableIndex: extra.tableIndex ?? null,
    tableRowIndex: extra.tableRowIndex ?? null,
    tableColIndex: extra.tableColIndex ?? null,
    isTableHeader: Boolean(extra.isTableHeader),
    inToc: Boolean(extra.inToc),
    runs
  };
}

export function parseGoogleDocJson(docJson) {
  const namedStylesMap = buildNamedStylesMap(docJson);
  const lists = docJson.lists || {};
  const bodyContent = docJson.body?.content || [];

  const paragraphs = [];
  const tables = [];
  let pIndex = 0;
  let tableCount = 0;
  let currentPage = 1;

  function walkContent(elements, inToc = false) {
    for (const el of elements) {
      if (el.sectionBreak && pIndex > 0) {
        currentPage++;
      } else if (el.paragraph) {
        if (el.paragraph.paragraphStyle?.pageBreakBefore && pIndex > 0) {
          currentPage++;
        }
        const model = parseParagraphElement(el, pIndex++, namedStylesMap, lists, {
          inToc,
          pageNumber: currentPage
        });
        paragraphs.push(model);
        if (model.hasPageBreak) {
          currentPage++;
        }
      } else if (el.table) {
        const tIdx = tableCount++;
        const startParaIdx = pIndex;
        const rows = el.table.tableRows || [];
        rows.forEach((row, rIdx) => {
          const isHeaderRow = rIdx === 0 || Boolean(row.tableRowStyle?.tableHeader);
          (row.tableCells || []).forEach((cell, cIdx) => {
            for (const cEl of cell.content || []) {
              if (cEl.paragraph) {
                paragraphs.push(
                  parseParagraphElement(cEl, pIndex++, namedStylesMap, lists, {
                    inTable: true,
                    tableIndex: tIdx,
                    tableRowIndex: rIdx,
                    tableColIndex: cIdx,
                    isTableHeader: isHeaderRow,
                    inToc,
                    pageNumber: currentPage
                  })
                );
              }
            }
          });
        });
        tables.push({
          tableIndex: tIdx,
          rowCount: rows.length,
          hasRepeatHeader: rows.some((r) => Boolean(r.tableRowStyle?.tableHeader)),
          startParagraphIndex: startParaIdx,
          endParagraphIndex: pIndex - 1
        });
      } else if (el.tableOfContents) {
        walkContent(el.tableOfContents.content || [], true);
      }
    }
  }

  walkContent(bodyContent, false);

  const docStyle = docJson.documentStyle || {};
  const pgSz = docStyle.pageSize || {};
  const layout = {
    pageWidthCm: pgSz.width?.magnitude ? ptToCm(pgSz.width.magnitude) : null,
    pageHeightCm: pgSz.height?.magnitude ? ptToCm(pgSz.height.magnitude) : null,
    orientation:
      pgSz.width?.magnitude && pgSz.height?.magnitude && pgSz.width.magnitude > pgSz.height.magnitude
        ? "Landscape"
        : "Portrait",
    marginTopCm: docStyle.marginTop?.magnitude ? ptToCm(docStyle.marginTop.magnitude) : null,
    marginBottomCm: docStyle.marginBottom?.magnitude ? ptToCm(docStyle.marginBottom.magnitude) : null,
    marginLeftCm: docStyle.marginLeft?.magnitude ? ptToCm(docStyle.marginLeft.magnitude) : null,
    marginRightCm: docStyle.marginRight?.magnitude ? ptToCm(docStyle.marginRight.magnitude) : null,
    headerDistanceCm: docStyle.marginHeader?.magnitude ? ptToCm(docStyle.marginHeader.magnitude) : null,
    footerDistanceCm: docStyle.marginFooter?.magnitude ? ptToCm(docStyle.marginFooter.magnitude) : null,
    pageBackground: docStyle.background?.color ? rgbColorToHex(docStyle.background) : "#FFFFFF"
  };

  return {
    sourceType: "gdocs_api",
    docId: docJson.documentId,
    revisionId: docJson.revisionId,
    title: docJson.title || "Untitled Document",
    paragraphs,
    tables,
    layout,
    settings: {}
  };
}

/**
 * Compiles FixAction[] into Google Docs API documents.batchUpdate requests.
 * Style requests are emitted first, followed by text edits sorted by descending startIndex
 * so index shifts never invalidate subsequent requests.
 */
export function compileBatchUpdateRequests(docModel, fixActions) {
  const paraByIndex = new Map(docModel.paragraphs.map((p) => [p.index, p]));
  const styleRequests = [];
  const textEdits = [];

  for (const action of fixActions) {
    if (action.type === "updatePageLayout") {
      const documentStyle = {};
      const fields = [];
      if (action.paperWidthCm && action.paperHeightCm) {
        documentStyle.pageSize = {
          width: { magnitude: cmToPt(action.paperWidthCm), unit: "PT" },
          height: { magnitude: cmToPt(action.paperHeightCm), unit: "PT" }
        };
        fields.push("pageSize");
      }
      const marginMap = [
        ["marginTopCm", "marginTop"],
        ["marginBottomCm", "marginBottom"],
        ["marginLeftCm", "marginLeft"],
        ["marginRightCm", "marginRight"],
        ["headerDistanceCm", "marginHeader"],
        ["footerDistanceCm", "marginFooter"]
      ];
      for (const [src, dst] of marginMap) {
        if (action[src] !== undefined) {
          documentStyle[dst] = { magnitude: cmToPt(action[src]), unit: "PT" };
          fields.push(dst);
        }
      }
      if (fields.length > 0) {
        styleRequests.push({
          updateDocumentStyle: {
            documentStyle,
            fields: fields.join(",")
          }
        });
      }
      continue;
    }

    const para = paraByIndex.get(action.paragraphIndex);
    if (!para || para.startIndex === undefined || para.endIndex === undefined) continue;

    // Google Docs API disallows empty range for textStyle if paragraph has only trailing \n
    const textStart = para.startIndex;
    const textEnd = Math.max(para.startIndex, para.endIndex - 1);

    if (action.type === "updateParagraphStyle") {
      const paragraphStyle = {};
      const fields = [];
      if (action.namedStyleType) {
        paragraphStyle.namedStyleType = action.namedStyleType;
        fields.push("namedStyleType");
      }
      if (action.alignment && ALIGN_TO_GDOCS[action.alignment]) {
        paragraphStyle.alignment = ALIGN_TO_GDOCS[action.alignment];
        fields.push("alignment");
      }
      if (action.lineSpacing !== undefined) {
        paragraphStyle.lineSpacing = Math.round(action.lineSpacing * 100);
        fields.push("lineSpacing");
      }
      if (action.beforePt !== undefined) {
        paragraphStyle.spaceAbove = { magnitude: action.beforePt, unit: "PT" };
        fields.push("spaceAbove");
      }
      if (action.afterPt !== undefined) {
        paragraphStyle.spaceBelow = { magnitude: action.afterPt, unit: "PT" };
        fields.push("spaceBelow");
      }
      if (action.indentLeftCm !== undefined) {
        paragraphStyle.indentStart = { magnitude: cmToPt(action.indentLeftCm), unit: "PT" };
        fields.push("indentStart");
      }
      if (action.firstLineIndentCm !== undefined) {
        paragraphStyle.indentFirstLine = { magnitude: cmToPt(action.firstLineIndentCm), unit: "PT" };
        fields.push("indentFirstLine");
      }
      if (action.hangingIndentCm !== undefined) {
        paragraphStyle.indentFirstLine = { magnitude: -cmToPt(action.hangingIndentCm), unit: "PT" };
        fields.push("indentFirstLine");
      }
      if (action.keepNext !== undefined) {
        paragraphStyle.keepWithNext = action.keepNext;
        fields.push("keepWithNext");
      }
      if (action.keepLines !== undefined) {
        paragraphStyle.keepLinesTogether = action.keepLines;
        fields.push("keepLinesTogether");
      }
      if (action.pageBreakBefore !== undefined) {
        paragraphStyle.pageBreakBefore = action.pageBreakBefore;
        fields.push("pageBreakBefore");
      }
      if (fields.length > 0) {
        styleRequests.push({
          updateParagraphStyle: {
            range: { startIndex: para.startIndex, endIndex: para.endIndex },
            paragraphStyle,
            fields: fields.join(",")
          }
        });
      }
    } else if (action.type === "updateTextStyle" && textEnd > textStart) {
      const textStyle = {};
      const fields = [];
      if (action.font) {
        textStyle.weightedFontFamily = { fontFamily: action.font };
        fields.push("weightedFontFamily");
      }
      if (action.sizePt !== undefined) {
        textStyle.fontSize = { magnitude: action.sizePt, unit: "PT" };
        fields.push("fontSize");
      }
      if (action.bold !== undefined) {
        textStyle.bold = action.bold;
        fields.push("bold");
      }
      if (action.italic !== undefined) {
        textStyle.italic = action.italic;
        fields.push("italic");
      }
      if (action.underline !== undefined) {
        textStyle.underline = action.underline;
        fields.push("underline");
      }
      if (action.color) {
        const hex = action.color.replace("#", "");
        const r = parseInt(hex.slice(0, 2), 16) / 255;
        const g = parseInt(hex.slice(2, 4), 16) / 255;
        const b = parseInt(hex.slice(4, 6), 16) / 255;
        textStyle.foregroundColor = { color: { rgbColor: { red: r, green: g, blue: b } } };
        fields.push("foregroundColor");
      }
      if (fields.length > 0) {
        styleRequests.push({
          updateTextStyle: {
            range: { startIndex: textStart, endIndex: textEnd },
            textStyle,
            fields: fields.join(",")
          }
        });
      }
    } else if (action.type === "replaceText" && textEnd > textStart) {
      const currentText = para.text || "";
      let nextText = currentText;
      if (action.find !== undefined && action.replace !== undefined) {
        nextText = nextText.split(action.find).join(action.replace);
      }
      if (action.uppercaseText) {
        nextText = nextText.toUpperCase();
      }
      if (nextText !== currentText) {
        textEdits.push({
          startIndex: textStart,
          endIndex: textEnd,
          newText: nextText
        });
      }
    }
  }

  // Sort text edits descending by startIndex to avoid index drift
  textEdits.sort((a, b) => b.startIndex - a.startIndex);
  const textRequests = [];
  for (const edit of textEdits) {
    textRequests.push({
      deleteContentRange: {
        range: { startIndex: edit.startIndex, endIndex: edit.endIndex }
      }
    });
    textRequests.push({
      insertText: {
        location: { index: edit.startIndex },
        text: edit.newText
      }
    });
  }

  return [...styleRequests, ...textRequests];
}
