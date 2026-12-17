// Keep the native command names and binary IPC at the application boundary.
async function invoke(command, args, options) {
  try {
    return await window.__TAURI__.core.invoke(command, args, options);
  } catch (error) {
    throw new Error(String(error));
  }
}

export const desktop = {
  appInfo: () => invoke("app_info"),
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
