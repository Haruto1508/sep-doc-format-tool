const $ = id => document.getElementById(id);
const preferenceKey = "docformat.editor.v1";

export function mountLibrary({ state, desktop, onFile, openTab, showBanner }) {
  let group = "recent", entries = { remember: true, recent: [], saved: [] };
  const dialog = $("fileDialog"), settings = $("preferenceDialog");
  let prefs = { mode: "edit", marks: true, panel: true };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(preferenceKey))); } catch { /* use defaults */ }

  function open(path = null, dropped = false) {
    if (state.busy) return;
    dialog.close();
    return onFile(() => desktop.chooseFile(path, dropped), { native: true });
  }

  function render(container, key, limit = 20) {
    container.replaceChildren();
    const paths = entries[key].slice(0, limit);
    if (!paths.length) {
      const hint = document.createElement("p");
      hint.className = "empty-files";
      hint.textContent = !entries.remember ? "Bạn đã tắt lịch sử tệp trong Cài đặt." :
        key === "saved" ? "Các bản DOCX bạn lưu từ ứng dụng sẽ xuất hiện ở đây." :
          "Chưa có tài liệu gần đây. Mở tệp Word hoặc tạo tài liệu trống để bắt đầu.";
      container.append(hint);
    }
    for (const path of paths) {
      const row = document.createElement("div");
      row.className = "history-row";
      const button = document.createElement("button");
      const label = document.createElement("strong");
      const location = document.createElement("small");
      const icon = document.createElement("span");
      icon.textContent = "W";
      label.textContent = path.split(/[\\/]/).pop();
      location.textContent = path;
      button.append(icon, label, location);
      button.title = path;
      button.onclick = () => open(path);
      const remove = document.createElement("button");
      remove.textContent = "×";
      remove.title = "Gỡ khỏi lịch sử, giữ tệp trên máy";
      remove.setAttribute("aria-label", "Gỡ " + label.textContent + " khỏi lịch sử");
      remove.onclick = async () => {
        try { update(await desktop.documents("forget", path)); }
        catch (e) { dialog.close(); showBanner(e.message, "err"); }
      };
      row.append(button, remove);
      container.append(row);
    }
  }

  function update(data) {
    entries = data;
    for (const button of dialog.querySelectorAll("[data-history]")) {
      button.setAttribute("aria-pressed", String(button.dataset.history === group));
    }
    $("clearHistory").disabled = !data.recent.length && !data.saved.length;
    render($("historyList"), group);
    render($("landingFiles"), "recent", 6);
  }

  for (const button of dialog.querySelectorAll("[data-history]")) {
    button.onclick = () => {
      group = button.dataset.history;
      update(entries);
    };
  }
  $("clearHistory").onclick = async () => {
    if (!confirm("Xóa cả hai danh sách lịch sử? Các tệp trên máy vẫn được giữ nguyên.")) return;
    try { update(await desktop.documents("clear")); }
    catch (e) { dialog.close(); showBanner(e.message, "err"); }
  };

  async function refresh() {
    try { update(await desktop.documents()); }
    catch (e) { update(entries); showBanner(e.message, "err"); }
  }

  function setView(edit, marks, panel) {
    const toggle = $("editMode");
    if ((toggle.getAttribute("aria-pressed") === "true") !== edit) toggle.click();
    $("showMarks").checked = marks;
    $("showMarks").dispatchEvent(new Event("change"));
    if (document.body.classList.contains("reading") === panel) $("readingMode").click();
  }

  $("preferences").onsubmit = async event => {
    event.preventDefault();
    const remember = $("keepHistory").checked;
    if (!remember && entries.remember && !confirm("Tắt và xóa lịch sử tệp? Tài liệu trên ổ đĩa vẫn được giữ nguyên.")) return;
    try {
      if (remember !== entries.remember) update(await desktop.documents(remember ? "enable" : "disable"));
      prefs = { mode: $("openMode").value, marks: $("startMarks").checked, panel: $("startPanel").checked };
      localStorage.setItem(preferenceKey, JSON.stringify(prefs));
      settings.close();
      if (state.file) setView(prefs.mode === "edit", prefs.marks, prefs.panel);
      showBanner("Đã lưu cài đặt.");
    } catch (e) { settings.close(); showBanner(e.message, "err"); }
  };

  return {
    open,
    async init() {
      await refresh();
      await desktop.listenForDrop(() => {
        if (state.busy || document.querySelector("dialog[open]")) return;
        open(null, true);
      });
    },
    onOpen(blank) { setView(blank || prefs.mode === "edit", prefs.marks, prefs.panel); },
    async command(id) {
      if (dialog.open) dialog.close();
      if (settings.open) settings.close();
      switch (id) {
        case "new": return onFile(() => desktop.blank(), { blank: true });
        case "open": return open();
        case "save": return $("btnDownloadFixedDocx").click();
        case "close": return $("btnCloseFile").click();
        case "file":
          group = "recent";
          await refresh();
          for (const b of dialog.querySelectorAll("[data-needs-file]")) b.disabled = !state.file;
          dialog.showModal();
          return;
        case "settings":
          await refresh();
          $("openMode").value = prefs.mode;
          $("startMarks").checked = prefs.marks;
          $("startPanel").checked = prefs.panel;
          $("keepHistory").checked = entries.remember;
          settings.showModal();
          return;
        case "rules": return openTab("rules");
        case "guide": return openTab("guide");
      }
    }
  };
}
