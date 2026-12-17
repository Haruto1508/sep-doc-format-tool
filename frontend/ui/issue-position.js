// The audit regenerates issue IDs. Keep the location and row under the pointer
// even if the selected finding or its entire group disappears.
export function rememberIssuePosition(button, inspector) {
  const document = button.ownerDocument;
  const group = button.closest(".issue");
  const line = button.closest(".issue-line");
  const rowIndex = [...group.querySelectorAll(".issue-line")].indexOf(line);
  const nextId = group.nextElementSibling?.id;
  const y = inspector.scrollTop;
  const top = (line || button).getBoundingClientRect().top;
  const panelTop = inspector.getBoundingClientRect().top + 8;
  const groupTop = group.getBoundingClientRect().top;
  return () => {
    if (document.getElementById("tab-audit").hidden || group.isConnected) return;
    const current = document.getElementById(group.id);
    const row = current?.querySelectorAll(".issue-line")[rowIndex];
    // A long operation may finish after the user has scrolled elsewhere.
    const atBottom = inspector.scrollTop + inspector.clientHeight >= inspector.scrollHeight - 1;
    if (Math.abs(inspector.scrollTop - y) > 2 && !atBottom) return;
    if (row) inspector.scrollBy(0, row.getBoundingClientRect().top - top);
    else if (current) {
      const delta = current.getBoundingClientRect().top - groupTop;
      const bottom = current.getBoundingClientRect().bottom;
      inspector.scrollBy(0, Math.min(delta, bottom - top - 40));
    } else if (nextId && document.getElementById(nextId)) {
      const next = document.getElementById(nextId);
      inspector.scrollBy(0, next.getBoundingClientRect().top - Math.max(panelTop, groupTop));
    }
  };
}
