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
