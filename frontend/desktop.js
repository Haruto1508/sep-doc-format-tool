// Keep the native command names and binary IPC at the application boundary.
async function invoke(command, args, options) {
  try {
    return await window.__TAURI__.core.invoke(command, args, options);
  } catch (error) {
    throw new Error(String(error));
  }
}

export const desktop = {
  async processDocx(job, bytes) {
    const result = await invoke("process_docx", bytes, { headers: { "X-DocFormat-Job": job } });
    return new Uint8Array(result);
  },
  async processJson(job, payload) {
    const data = await this.processDocx(job, new TextEncoder().encode(JSON.stringify(payload)));
    return JSON.parse(new TextDecoder().decode(data));
  },
  appInfo: () => invoke("app_info"),
  documents: (action = "list", path = null) => invoke("documents", { action, path }),
  async chooseFile(path = null, dropped = false) {
    const name = await invoke("select_document", { path, dropped });
    return this.launchFile(name);
  },
  rememberOpen: () => invoke("remember_open"),
  listenForDrop: callback => window.__TAURI__.event.listen("document-drop", callback),
  async blank() {
    const bytes = await this.processDocx("new", new Uint8Array([0]));
    return new File([bytes], "Tài liệu mới.docx");
  },
  async readConfig(name) {
    const data = await invoke("read_rules", { name });
    return new File([data], name, { type: "application/json" });
  },
  saveConfig: data => invoke("save_rules", { data }),
  openConfigFolder: () => invoke("open_config_folder"),
  setDirty: dirty => invoke("document_changed", { dirty }),
  async launchFile(name) {
    if (!name) return null;
    return new File([await invoke("take_document")], name);
  },
  async save(blob, name) {
    return invoke("save_copy", await blob.arrayBuffer(), {
      headers: { "X-DocFormat-Name": encodeURIComponent(name) }
    });
  }
};
