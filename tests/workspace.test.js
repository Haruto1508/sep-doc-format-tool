import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { inspectorSize } from "../frontend/ui/inspector-resize.js";
import { formatTemplate, loadFormatTemplate } from "../frontend/ui/format-templates.js";
import { getComponentRule, getPageLayoutRules, getSpacingRule, checkEnabled } from "../frontend/core/rules.js";

test("Tauri embeds a complete local UI without unused JavaScript modules", async () => {
  const manifest = new URL("../tauri.conf.json", import.meta.url);
  const { build } = JSON.parse(await readFile(manifest, "utf8"));
  const root = new URL(build.frontendDist + "/", manifest);
  const visited = new Set();
  async function visit(file) {
    assert.ok(file.href.startsWith(root.href), file.href);
    if (visited.has(file.href)) return;
    visited.add(file.href);
    const text = await readFile(file, "utf8");
    if (file.pathname.endsWith(".js")) {
      for (const [, path] of text.matchAll(/\bfrom\s+["']([^"']+)["']/g)) {
        await visit(new URL(path, file));
      }
    }
  }
  const page = await readFile(new URL("index.html", root), "utf8");
  for (const [, path] of page.matchAll(/(?:href|src)="([^"]+)"/g)) {
    await visit(new URL(path, root));
  }
  for (const path of await readdir(root, { recursive: true })) {
    if (path.endsWith(".js")) assert.ok(visited.has(new URL(path, root).href), path);
  }
});

test("The inspector fits both columns and returns to its saved width when space allows", () => {
  assert.equal(inspectorSize(1320, null).width, 409);
  assert.equal(inspectorSize(1920, undefined).width, 440);
  assert.equal(inspectorSize(831, NaN).width, 365);
  assert.equal(inspectorSize(1320, 160).width, 300);
  assert.equal(inspectorSize(1920, 1200).width, 680);
  const preferred = 565;
  for (const viewport of [1320, 1000, 831, 984, 1440]) {
    const { min, width, max } = inspectorSize(viewport, preferred);
    assert.ok(width >= min && width <= max);
    assert.ok(viewport - width - 12 >= 420);
    assert.equal(width, Math.min(viewport - 432, preferred));
  }
});

test("Assignment templates snapshot the format only and keep the current document's cover selection", () => {
  const original = {
    general: { skipFirstPagesCount: 3, defaultFont: "Arial", headingSizes: { heading_1: 18 }, checkPageNumber: false },
    components: { body_text: { sizePt: 14 } }, layout: { marginLeftCm: 2.5 },
    spacing: { body_text: { lineSpacing: 1.35 } }, checks: { wrong_font_family: false },
    file: { title: "Private.docx" }, ignoredKeys: ["irrelevant"]
  };
  const template = formatTemplate(original);
  assert.equal(original.general.skipFirstPagesCount, 3);
  assert.equal(template.general.skipFirstPagesCount, undefined);
  assert.ok(!("file" in template) && !("ignoredKeys" in template));
  original.general.headingSizes.heading_1 = 20;
  const rules = loadFormatTemplate(template, { general: { skipFirstPagesCount: 1 } });
  assert.equal(rules.general.skipFirstPagesCount, 1);
  assert.equal(rules.general.checkPageNumber, false);
  assert.equal(getComponentRule("heading_1", rules).sizePt, 18);
  assert.equal(getComponentRule("body_text", rules).sizePt, 14);
  assert.equal(getSpacingRule("body_text", rules).lineSpacing, 1.35);
  assert.equal(getPageLayoutRules(rules).marginLeftCm, 2.5);
  assert.equal(checkEnabled("wrong_font_family", rules), false);
  rules.components.body_text.sizePt = 12;
  assert.equal(template.components.body_text.sizePt, 14);
  assert.equal(loadFormatTemplate({}, {}).general.skipFirstPagesCount, 0);
});
