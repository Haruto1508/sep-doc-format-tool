import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { desktop } from "../frontend/desktop.js";

const binary = resolve(process.env.CARGO_TARGET_DIR || "target",
  "release/examples", process.platform === "win32" ? "bridge.exe" : "bridge");

desktop.processDocx = async (job, input) => {
  const result = spawnSync(binary, [job], { input, maxBuffer: 128 * 1024 * 1024, windowsHide: true });
  if (result.error) throw result.error;
  if (result.status) throw new Error(result.stderr.toString().trim());
  return new Uint8Array(result.stdout);
};
