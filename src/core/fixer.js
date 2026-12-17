/**
 * Fix Planner & Aggregator:
 * Combines FixAction lists from one or many AuditIssues cleanly without conflicts,
 * ordering style updates and text replacements safely.
 */

export function collectFixActionsForIssues(issues) {
  const actions = [];
  const seenKey = new Set();
  const textByParagraph = new Map();

  for (const issue of issues) {
    if (!issue.fixable || !issue.fixActions?.length) continue;
    for (const act of issue.fixActions) {
      // Alignment, spacing and indents are independent updates on the same paragraph.
      const key = JSON.stringify(act);
      if (seenKey.has(key)) continue;
      seenKey.add(key);
      if (act.type === "replaceText" && act.find && act.replace === undefined) {
        const combined = textByParagraph.get(act.paragraphIndex) || {};
        textByParagraph.set(act.paragraphIndex, { ...combined, ...act });
      } else {
        actions.push(act);
      }
    }
  }

  // Compute disjoint edits once per paragraph, against the original offsets.
  for (const action of textByParagraph.values()) {
    const { find, prefix, newPrefix, normalizeDashes, normalizeSpaces, uppercaseText } = action;
    const edits = [];
    const start = prefix ? find.indexOf(prefix) : -1;
    const add = (offset, original, value) => {
      const text = uppercaseText ? value.toUpperCase() : value;
      if (text !== original) edits.push({ start: offset, end: offset + original.length, text });
    };
    let from = 0;
    if (start >= 0) {
      add(start, prefix, newPrefix);
      from = start + prefix.length;
    }
    for (const match of find.slice(from).matchAll(/ *— *| {2,}|[^ —]+/gu)) {
      const part = match[0];
      const value = normalizeDashes && part.includes("—") ? " - " :
        normalizeSpaces ? part.replace(/ {2,}/g, " ") : part;
      add(from + match.index, part, value);
    }
    if (!edits.length) continue;
    edits.reverse();
    let replace = find;
    for (const edit of edits) replace = replace.slice(0, edit.start) + edit.text + replace.slice(edit.end);
    actions.push({ type: "replaceText", paragraphIndex: action.paragraphIndex, find, replace, edits });
  }
  return actions;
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
export function fixAndCheck(file, targets, scan, { bulk = false, ignored = () => false } = {}) {
  const selected = targets.filter(issue => issue.fixable && !ignored(issue));
  const actions = collectFixActionsForIssues(selected);
  if (!actions.length) return null;
  const initialCount = selected.length;
  const touched = new Set(selected.map(i => i.paragraphIndex).filter(i => i != null));
  const attempted = new Set(selected.map(issueKey));
  let audit;
  file.apply(actions, (draft, pass) => {
    audit = scan(draft);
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
