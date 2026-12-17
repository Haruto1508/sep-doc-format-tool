// The model stores the page on which each paragraph starts, not the number
// printed in its footer (which may restart at a section boundary).
export function pagePlan(doc, count, previewLayout, startIndex) {
  const paragraphs = doc.paragraphs;
  const pages = new Map();
  let method = "estimate";
  if (previewLayout?.paragraphPages.size) method = "preview";
  else if (paragraphs.some(p => p.pageNumber > 1) &&
           !paragraphs.some(p => p.estimatedPageNumber > (p.pageNumber || 1))) method = "break";

  let preceding = 1;
  for (const p of paragraphs) {
    // A long DOCX may store only a few manual breaks. The adapter's running
    // estimate includes hard breaks as well as pages filled by text.
    if (method === "preview") preceding = previewLayout.paragraphPages.get(p.index) || preceding;
    else preceding = Math.max(preceding, p.pageNumber || 1, p.estimatedPageNumber || 1);
    pages.set(p.index, preceding);
  }
  let pageCount = method === "preview" ? previewLayout.pageCount : preceding;
  const excluded = new Set();
  if (Number.isInteger(startIndex) && pages.has(startIndex)) {
    for (const p of paragraphs) if (p.index < startIndex) excluded.add(p.index);
    return { pages, method: "manual", pageCount, skip: excluded.size, excluded };
  }
  if (!count) return { pages, method, pageCount, skip: 0, excluded };

  // A clipped preview or a partial DOM map can put every paragraph on the
  // cover. Only fall back when the DOCX also contains evidence of later text.
  if (method === "preview") {
    const hasContent = p => p.text?.trim() || p.hasImage || p.hasEquation;
    const remaining = paragraphs.some(p => hasContent(p) && pages.get(p.index) > count);
    if (!remaining && paragraphs.some(p => hasContent(p) && (
      p.pageNumber > count ||
      (p.estimatedPageNumber > count && (previewLayout.overflow || !previewLayout.paragraphPages.has(p.index)))
    ))) {
      return pagePlan(doc, count);
    }
  }

  if (method === "estimate" && preceding === 1) {
    // No physical pagination in this export. Prefer a clear content boundary
    // to discarding the entire document as if it were a single cover page.
    const boundary = paragraphs.findIndex((p, index) => index > 0 && !p.inTable && !p.inToc &&
      (/^(?:(?:chương|chapter)\s+(?:\d+|[ivxlcdm]+)\b|mục lục$|table of contents$|abstract$|tóm tắt$|lời cảm ơn$|lời mở đầu$|1\.\s+\S)/i.test(p.text.trim()) ||
       (p.namedStyleType === "HEADING_1" && p.text.trim())));
    if (boundary > 0 && count === 1) {
      for (const p of paragraphs.slice(boundary)) pages.set(p.index, 2);
      method = "heading";
      pageCount = 2;
    } else {
      return { pages, method: "unknown", skip: 0, excluded };
    }
  }
  // Columns in a row that spans sheets can start on different pages. An
  // index cutoff alone would include some cells from excluded pages.
  for (const p of paragraphs) if (pages.get(p.index) <= count) excluded.add(p.index);
  return { pages, method, pageCount, skip: excluded.size, excluded };
}
