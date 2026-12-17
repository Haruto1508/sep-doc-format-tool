import { desktop } from "../desktop.js";
import {
  ACTIVE_FILE, DEFAULT_FILE, defaultRules, encodeRules, readConfigFile, ruleSnapshot
} from "../core/config-files.js";

// Read the files on demand so edits in other windows are detected before saving.
export const readRules = async () => readConfigFile(await desktop.readConfig(ACTIVE_FILE));
export const readDefaults = async () => readConfigFile(await desktop.readConfig(DEFAULT_FILE));

export async function loadRules(notify) {
  const [active, defaults] = await Promise.allSettled([readRules(), readDefaults()]);
  for (const result of [active, defaults]) {
    if (result.status === "rejected") notify(result.reason.message, "err");
  }
  return active.value ?? defaults.value ?? defaultRules();
}

export async function saveRules(draft) {
  const rules = ruleSnapshot(draft);
  await desktop.saveConfig(encodeRules(rules));
  return rules;
}
