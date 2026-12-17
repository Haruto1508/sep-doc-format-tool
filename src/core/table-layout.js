// Word stores lengths in twentieths of a point (dxa) or 1/50 percent.
// Resolve relative table widths against the page's text area, never the
// browser viewport. A nested table uses the available width of its own cell.
export function wordWidth(node) {
  const raw = node?.attrs["w:w"];
  const type = node?.attrs["w:type"] || "dxa";
  if (type === "pct") {
    const fraction = raw?.endsWith("%") ? Number(raw.slice(0, -1)) / 100 : Number(raw) / 5000;
    if (Number.isFinite(fraction) && fraction > 0) return { fraction };
  }
  if (type === "dxa" && Number.isFinite(Number(raw)) && Number(raw) >= 0) return { pt: Number(raw) / 20 };
  return null;
}

export function tableLayout(block, availablePt) {
  const requested = block.width?.pt || block.width?.fraction * availablePt;
  let count = block.widths.length;
  for (const cells of block.rows) {
    count = Math.max(count, cells.reduce((n, c) => n + c.span, 0));
  }
  const grid = Array.from({ length: count }, (_, i) => block.widths[i] > 0 ? block.widths[i] / 20 : 0);
  // Some exports omit the grid. Prefer single-cell widths over a guess
  // from a merged heading. A merged width covers all the columns it spans.
  const hints = [];
  if (grid.includes(0)) {
    for (const cells of block.rows) {
      let column = 0;
      for (const cell of cells) {
        const pt = cell.width?.pt || cell.width?.fraction * (requested || availablePt);
        if (pt > 0 && cell.merge !== "continue") {
          if (cell.span === 1) grid[column] ||= pt;
          else hints.push({ column, span: cell.span, pt });
        }
        column += cell.span;
      }
    }
  }
  for (const { column, span, pt } of hints) {
    const cols = grid.slice(column, column + span);
    const missing = cols.filter(w => !w).length;
    const remaining = pt - cols.reduce((sum, w) => sum + w, 0);
    if (missing && remaining > 0) {
      for (let i = column; i < column + span; i++) grid[i] ||= remaining / missing;
    }
  }
  const known = grid.reduce((sum, w) => sum + w, 0);
  const missing = grid.filter(w => !w).length;
  const width = Math.min(availablePt, requested || (!missing && known) || availablePt);
  const fallback = missing && width > known ? (width - known) / missing : width / (count || 1);
  const total = known + missing * fallback;
  return { width, columns: grid.map(w => width * (w || fallback) / total) };
}
