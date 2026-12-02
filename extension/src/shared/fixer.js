/**
 * Fix Planner & Aggregator:
 * Combines FixAction lists from one or many AuditIssues cleanly without conflicts,
 * ordering style updates and text replacements safely.
 */

export function collectFixActionsForIssues(issues) {
  const actions = [];
  const seenKey = new Set();

  for (const issue of issues) {
    if (!issue.fixable || !issue.fixActions?.length) continue;
    for (const act of issue.fixActions) {
      const key = `${act.type}:${act.paragraphIndex ?? "doc"}:${act.namedStyleType ?? ""}:${act.font ?? ""}:${act.sizePt ?? ""}:${act.find ?? ""}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      actions.push(act);
    }
  }

  return actions;
}

/**
 * Converts FixAction[] into a portable payload accepted by the Google Apps Script Bridge (Code.gs).
 */
export function compileAppsScriptActions(docModel, fixActions) {
  const paraByIndex = new Map(docModel.paragraphs.map((p) => [p.index, p]));
  return fixActions.map((act) => {
    const p = act.paragraphIndex !== undefined && act.paragraphIndex !== null
      ? paraByIndex.get(act.paragraphIndex)
      : null;
    return {
      ...act,
      matchText: p ? p.text : null
    };
  });
}

/**
 * Generates a stable signature for an issue so ignored special cases persist across re-scans
 * even if paragraph indices shift after other fixes.
 */
export function buildIssueIgnoreKey(docKey, issue) {
  const anchor = (issue.locateText || issue.snippet || issue.title || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return `${docKey || "default"}::${issue.category}::${issue.componentId || ""}::${anchor}`;
}

export function computeIssueSummary(issues, checkedParagraphCount = 10) {
  const error = issues.filter((x) => x.severity === "error").length;
  const warning = issues.filter((x) => x.severity === "warning").length;
  const info = issues.filter((x) => x.severity === "info").length;
  const fixable = issues.filter((x) => x.fixable).length;
  const penalty = error * 5 + warning * 2 + info * 0.5;
  const denom = Math.max(10, (checkedParagraphCount || 10) * 2);
  const score = Math.max(0, Math.min(100, Math.round(100 - (penalty / denom) * 100)));
  return {
    score,
    summary: {
      total: issues.length,
      error,
      warning,
      info,
      fixable
    }
  };
}
