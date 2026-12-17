import { desktop } from "../desktop.js";

export async function collectFixActionsForIssues(issues) {
  const actions = issues.flatMap(issue => issue.fixable ? issue.fixActions || [] : []);
  return actions.length ? desktop.processJson("plan", actions) : [];
}

// A fresh audit renumbers findings. Compare the original check at its paragraph,
// including the component so a caption and its number are counted separately.
export function issueKey(issue) {
  return JSON.stringify([
    issue.paragraphIndex, issue.componentId, issue.category, issue.id.replace(/_\d+$/, "")
  ]);
}

export function countRemainingFixes(targets, current) {
  const remaining = new Set(current.map(issueKey));
  return targets.filter(issue => remaining.has(issueKey(issue))).length;
}

// Assigning a paragraph style can change inherited font, color, spacing or
// alignment. Only the unfiltered bulk command may address newly exposed
// formatting on paragraphs it was already allowed to edit.
export async function fixAndCheck(file, targets, scan, { bulk = false, ignored = () => false } = {}) {
  const selected = targets.filter(issue => issue.fixable && !ignored(issue));
  const actions = await collectFixActionsForIssues(selected);
  if (!actions.length) return null;
  const initialCount = selected.length;
  const touched = new Set(selected.map(i => i.paragraphIndex).filter(i => i != null));
  const attempted = new Set(selected.map(issueKey));
  let audit;
  await file.apply(actions, async (draft, pass) => {
    audit = await scan(draft);
    if (!bulk || pass >= 3) return [];
    const next = audit.issues.filter(issue =>
      issue.fixable && touched.has(issue.paragraphIndex) && !ignored(issue) && !attempted.has(issueKey(issue)) &&
      issue.fixActions.every(a => a.type === "updateTextStyle" || a.type === "updateParagraphStyle")
    );
    for (const issue of next) {
      attempted.add(issueKey(issue));
      selected.push(issue);
    }
    return collectFixActionsForIssues(next);
  });
  const remaining = countRemainingFixes(selected, audit.issues);
  const extra = selected.slice(initialCount);
  const extraResolved = extra.length - countRemainingFixes(extra, audit.issues);
  return { audit, resolved: selected.length - remaining, extraResolved, remaining };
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

const SEVERITY_RANK = { error: 3, warning: 2, info: 1 };

/**
 * Groups multiple issues at the same paragraph/location into a single card group.
 */
export function groupIssuesByLocation(issues) {
  const groups = [];
  const byKey = new Map();

  for (const iss of issues) {
    const hasPara = iss.paragraphIndex !== null && iss.paragraphIndex !== undefined;
    const key = hasPara ? `para:${iss.paragraphIndex}` : `doc:${iss.componentId || iss.id}`;

    let grp = byKey.get(key);
    if (!grp) {
      grp = {
        groupId: key.replace(":", "_"),
        paragraphIndex: hasPara ? iss.paragraphIndex : null,
        componentId: iss.componentId || "general",
        severity: iss.severity || "info",
        snippet: iss.snippet || "",
        issues: [],
        fixableCount: 0
      };
      byKey.set(key, grp);
      groups.push(grp);
    }

    grp.issues.push(iss);
    if (iss.fixable) grp.fixableCount++;
    if ((SEVERITY_RANK[iss.severity] || 0) > (SEVERITY_RANK[grp.severity] || 0)) {
      grp.severity = iss.severity;
    }
    if (!grp.snippet && iss.snippet) grp.snippet = iss.snippet;
  }

  return groups;
}
