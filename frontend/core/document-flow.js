import { wordWidth } from "./table-layout.js";
import { readPart as xml, findChild, findChildren, findDescendants } from "./xml.js";
import { paragraphFormat, parseRPr, textOffsets } from "./docx-adapter.js";

const value = (node, name) => findChild(node, name)?.attrs["w:val"];
const text = node => node.children.map(c => c.text || "").join("");

// Read the document's visible XML, not the set of paragraphs the audit can edit.
// Unwrap content controls and accepted revisions without duplicating the fallback
// representation of a drawing.
function* visible(node) {
  for (const child of node?.children || []) {
    if (child.type !== "element") continue;
    switch (child.name) {
      case "w:del": case "w:moveFrom": case "w:sdtPr": case "w:sdtEndPr": break;
      case "w:sdt": yield* visible(findChild(child, "w:sdtContent")); break;
      case "mc:AlternateContent":
        yield* visible(findChild(child, "mc:Choice") || findChild(child, "mc:Fallback"));
        break;
      case "w:ins": case "w:moveTo": case "w:customXml": case "w:smartTag":
      case "w:dir": case "w:bdo": yield* visible(child); break;
      default: yield child;
    }
  }
}

function numberLabel(n, format) {
  let label = "";
  if (/^(upper|lower)Letter$/.test(format)) {
    while (Number.isFinite(n) && n > 0) {
      label = String.fromCharCode(65 + (n - 1) % 26) + label;
      n = Math.floor((n - 1) / 26);
    }
  } else if (/^(upper|lower)Roman$/.test(format) && n <= 3999) {
    for (const [k, v] of [[1000,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],
      [50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]]) {
      while (n >= k) { label += v; n -= k; }
    }
  } else return String(n);
  return format.startsWith("lower") ? label.toLowerCase() : label;
}

function listLabels(root) {
  const definitions = new Map();
  const sequences = new Map();
  for (const abs of findDescendants(root, "w:abstractNum")) {
    const levels = new Map();
    for (const level of findChildren(abs, "w:lvl")) {
      levels.set(Number(level.attrs["w:ilvl"]), {
        format: value(level, "w:numFmt"), template: value(level, "w:lvlText"),
        start: Number(value(level, "w:start") ?? 1)
      });
    }
    definitions.set(abs.attrs["w:abstractNumId"], levels);
  }
  for (const num of findDescendants(root, "w:num")) {
    const levels = new Map(definitions.get(value(num, "w:abstractNumId")));
    for (const override of findChildren(num, "w:lvlOverride")) {
      const i = Number(override.attrs["w:ilvl"]);
      const start = value(override, "w:startOverride");
      if (start != null) levels.set(i, { ...levels.get(i), start: Number(start) });
    }
    sequences.set(num.attrs["w:numId"], { levels, counters: [] });
  }
  return info => {
    if (!info) return "";
    const seq = sequences.get(info.numId);
    const i = info.level;
    if (!seq || !Number.isInteger(i) || i < 0 || i > 8) return "•";
    const { levels, counters } = seq;
    const level = levels.get(i);
    if (level?.format === "none") return "";
    if (!level || level.format === "bullet") return "•";
    counters.length = i + 1;
    counters[i] = (counters[i] ?? (level.start - 1)) + 1;
    return (level.template || ("%" + (i + 1) + ".")).replace(/%([1-9])/g, (_, k) =>
      numberLabel(counters[k-1] ?? levels.get(k-1)?.start ?? 1, levels.get(k-1)?.format || "decimal"));
  };
}

function partRelationships(files, name) {
  const paths = new Map();
  const rels = xml(files.get("word/_rels/" + name + ".rels"));
  for (const { attrs } of findDescendants(rels, "Relationship")) {
    if (attrs.TargetMode === "External") continue;
    const path = (attrs.Target || "").replace(/^\/word\//, "").replace(/^\.\//, "");
    if (!path.includes("..") && files.has("word/" + path)) paths.set(attrs.Id, path);
  }
  return paths;
}

function pageField(instruction) {
  return instruction?.trim().match(/^(PAGE|NUMPAGES)\b/i)?.[1].toUpperCase();
}

function* inlineContent(node, format, context, field = {}) {
  for (const child of visible(node)) {
    switch (child.name) {
      case "w:r": {
        const pr = findChild(child, "w:rPr");
        const style = context.stylesById.get(value(pr, "w:rStyle"));
        const strike = findChild(pr, "w:strike"), highlight = value(pr, "w:highlight");
        const run = { ...format, ...style?.rPr, ...parseRPr(pr),
          vertical: value(pr, "w:vertAlign"), highlight: highlight === "none" ? undefined : highlight,
          strike: !!strike && !["0", "false", "off"].includes(strike.attrs["w:val"]) };
        yield* inlineContent(child, run, context, field);
        break;
      }
      case "w:hyperlink": yield* inlineContent(child, { ...format, isHyperlink: true, underline: true }, context, field); break;
      case "w:fldSimple": {
        const kind = pageField(child.attrs["w:instr"]);
        if (kind) yield { text: "1", format, field: kind };
        else yield* inlineContent(child, format, context, field);
        break;
      }
      case "w:fldChar": {
        const marker = child.attrs["w:fldCharType"];
        if (marker === "begin") field.instruction = "";
        if (marker === "separate") field.kind = pageField(field.instruction);
        if (marker === "end") {
          if (field.kind && !field.shown) yield { text: "1", format, field: field.kind };
          field.kind = null;
          field.shown = false;
        }
        break;
      }
      case "w:instrText": field.instruction = (field.instruction || "") + text(child); break;
      case "w:t":
        if (!field.kind) yield { text: text(child), format, offset: field.offsets?.get(child) };
        else if (!field.shown) {
          yield { text: text(child), format, field: field.kind };
          field.shown = true;
        }
        break;
      case "w:tab": case "w:ptab": yield { text: "\t", format }; break;
      case "w:br": case "w:cr":
        if (child.attrs["w:type"] === "page") yield { pageBreak: true };
        else yield { text: "\n", format };
        break;
      case "w:lastRenderedPageBreak": yield { pageBreak: true }; break;
      case "w:noBreakHyphen": yield { text: "‑", format }; break;
      case "w:softHyphen": yield { text: "\u00ad", format }; break;
      case "w:drawing": case "w:pict": case "w:object": {
        const boxes = findDescendants(child, "w:txbxContent");
        if (boxes.length) {
          for (const box of boxes) yield { box };
        } else yield { drawing: child };
        break;
      }
      case "m:oMath": case "m:oMathPara":
        yield { text: findDescendants(child, "m:t").map(text).join("") || "⟨Công thức⟩", format };
        break;
      case "w:footnoteReference": case "w:endnoteReference":
        yield { text: child.attrs["w:id"], format: { ...format, vertical: "superscript" } };
        break;
    }
  }
}

function cellMargins(node, defaults) {
  if (!node) return defaults;
  return ["top", "right", "bottom", "left"].map((side, index) => {
    const logical = side === "left" ? "start" : side === "right" ? "end" : side;
    const margin = findChild(node, "w:" + logical) || findChild(node, "w:" + side);
    return wordWidth(margin)?.pt ?? defaults[index];
  });
}

export function paragraphParts(node, baseRPr, styleContext, indexed, links, blocks) {
  const parts = [];
  const offsets = indexed ? textOffsets(node) : null;
  for (const item of inlineContent(node, baseRPr, styleContext, { offsets })) {
    if (item.box) parts.push({ blocks: blocks(item.box) });
    else if (item.drawing) {
      const id = findDescendants(item.drawing, "a:blip")[0]?.attrs["r:embed"] ||
        findDescendants(item.drawing, "v:imagedata")[0]?.attrs["r:id"];
      parts.push({ ...item, path: links.get(id) });
    } else parts.push(item);
  }
  return parts;
}

export function documentFlow(model) {
  const { bodyEl, styleContext, files, numberingRoot, settingsRoot } = model._docxContext;
  const indices = new Map(model.paragraphs.map(p => [p._pNode, p.index]));
  const bodyLinks = partRelationships(files, "document.xml");

  function story(container, links) {
    const label = listLabels(numberingRoot);
    function blocks(parent) {
      const result = [];
      for (const node of visible(parent)) {
        if (node.name === "w:p") {
          const { effectivePPr: style, baseRPr } = paragraphFormat(node, styleContext);
          const section = findChild(findChild(node, "w:pPr"), "w:sectPr");
          const parts = paragraphParts(node, baseRPr, styleContext, indices.has(node), links, blocks);
          result.push({ kind: "paragraph", index: indices.get(node), style, baseRPr, parts,
            bottomBorder: !!findChild(findChild(findChild(node, "w:pPr"), "w:pBdr"), "w:bottom"),
            label: label(style.listInfo), section,
            breakAfter: !!section && !["continuous","nextColumn"].includes(value(section, "w:type")) });
        } else if (node.name === "w:tbl") {
          const props = findChild(node, "w:tblPr");
          const width = wordWidth(findChild(props, "w:tblW"));
          const alignment = value(props, "w:jc");
          const margins = cellMargins(findChild(props, "w:tblCellMar"), [0, 5.4, 0, 5.4]);
          const widths = findChildren(findChild(node, "w:tblGrid"), "w:gridCol").map(col => Number(col.attrs["w:w"]));
          const rows = [];
          for (const tr of visible(node)) {
            if (tr.name !== "w:tr") continue;
            const cells = [];
            for (const tc of visible(tr)) {
              if (tc.name !== "w:tc") continue;
              const pr = findChild(tc, "w:tcPr");
              const merge = findChild(pr, "w:vMerge");
              cells.push({ content: blocks(tc), span: Math.max(1, Math.min(1000, Math.trunc(Number(value(pr, "w:gridSpan"))) || 1)),
                width: wordWidth(findChild(pr, "w:tcW")),
                padding: cellMargins(findChild(pr, "w:tcMar"), margins),
                vertical: value(pr, "w:vAlign"),
                shade: findChild(pr, "w:shd")?.attrs["w:fill"],
                merge: merge ? merge.attrs["w:val"] || "continue" : null });
            }
            rows.push(cells);
          }
          result.push({ kind: "table", rows, widths, width, alignment });
        }
      }
      return result;
    }
    return blocks(container);
  }

  const blocks = story(bodyEl, bodyLinks);
  const evenOdd = !!findDescendants(settingsRoot, "w:evenAndOddHeaders").length;
  const running = new Map();
  const sections = [];
  for (const section of [...blocks.map(b => b.section).filter(Boolean), findChild(bodyEl, "w:sectPr")]) {
    const page = { ...sections.at(-1), first: !!findChild(section, "w:titlePg"), evenOdd };
    for (const area of ["header", "footer"]) {
      for (const ref of findChildren(section, "w:" + area + "Reference")) {
        const file = bodyLinks.get(ref.attrs["r:id"]);
        if (!file) continue;
        if (!running.has(file)) {
          const source = xml(files.get("word/" + file));
          const root = findDescendants(source, area === "footer" ? "w:ftr" : "w:hdr")[0];
          running.set(file, story(root, partRelationships(files, file)));
        }
        page[area + (ref.attrs["w:type"] || "default")] = running.get(file);
      }
    }
    sections.push(page);
  }
  const notes = [];
  for (const type of ["footnote", "endnote"]) {
    const file = type + "s.xml";
    const source = xml(files.get("word/" + file));
    const links = partRelationships(files, file);
    for (const note of findDescendants(source, "w:" + type)) {
      if (note.attrs["w:type"] && note.attrs["w:type"] !== "normal") continue;
      notes.push({ id: note.attrs["w:id"], content: story(note, links) });
    }
  }
  return { blocks, sections, notes, bodyLinks };
}
