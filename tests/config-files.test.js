import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  ACTIVE_FILE, DEFAULT_FILE, defaultRules, encodeRules, readConfigFile
} from "../frontend/core/config-files.js";
import { getComponentRule, RULE_CATEGORY_LABELS } from "../frontend/core/rules.js";
import { loadRules, readDefaults, readRules, saveRules } from "../frontend/ui/config-store.js";
import { desktop } from "../frontend/desktop.js";

function setup(t, files = {}) {
  const data = { [ACTIVE_FILE]: encodeRules({}), [DEFAULT_FILE]: encodeRules({}), ...files };
  t.mock.method(desktop, "readConfig", async name => new File([data[name]], name));
  t.mock.method(desktop, "saveConfig", async text => { data[ACTIVE_FILE] = text; });
  return data;
}

test("Saving a configuration includes all rule groups and keeps defaults and document data separate", async t => {
  const files = setup(t);
  const initial = {
    general: { defaultFont: "Arial", defaultColor: "#ac1122", skipFirstPagesCount: 3 },
    components: { heading_1: { color: "#123456", font: "Georgia" } },
    spacing: { body_text: { lineSpacing: 1.15 } },
    layout: { marginLeftCm: 2.75 },
    checks: { wrong_spacing: false },
    document: "private", token: "secret"
  };
  const saved = await saveRules(initial);
  assert.doesNotMatch(files[ACTIVE_FILE], /private|secret/);
  assert.equal(getComponentRule("heading_1", saved).color, "#123456");
  assert.equal(getComponentRule("heading_2", saved).color, "#AC1122");
  assert.deepEqual(await readRules(), saved);
  for (const key of ["components", "spacing", "layout", "checks"]) assert.deepEqual(saved[key], initial[key]);
  const bundled = JSON.parse(await readFile(new URL("../frontend/config.default.json", import.meta.url)));
  assert.deepEqual(JSON.parse(files[DEFAULT_FILE]), bundled);
  assert.equal((await readDefaults()).general.skipFirstPagesCount, 0);
});

test("An existing reset file survives edits and supplies a fresh draft on each reset", async t => {
  const original = "\uFEFF" + encodeRules({ general: { defaultFont: "Verdana" } });
  const files = setup(t, { [DEFAULT_FILE]: original });
  const active = await saveRules({ general: { defaultFont: "Arial" } });
  const draft = await readDefaults();
  draft.components.body_text = { color: "#FFAA00" };
  assert.deepEqual(await readRules(), active);
  await saveRules(draft);
  assert.deepEqual(await readRules(), draft);
  const reset = await readDefaults();
  await saveRules(reset);
  assert.equal(reset.general.defaultFont, "Verdana");
  assert.deepEqual(reset.components, {});
  assert.deepEqual(await readRules(), reset);
  assert.equal(files[DEFAULT_FILE], original);
  assert.equal(defaultRules().general.defaultFont, "Times New Roman");
});

test("Unreadable JSON falls back for viewing without overwriting either file", async t => {
  const files = setup(t);
  for (const name of [ACTIVE_FILE, DEFAULT_FILE]) {
    for (const invalid of ["{", "null", '{"general":{}}', '{"format":"DocFormat/2","general":{}}']) {
      const original = files[name];
      files[name] = invalid;
      const before = { ...files };
      const errors = [];
      const rules = await loadRules(text => errors.push(text));
      assert.deepEqual(rules, defaultRules());
      assert.match(errors[0], /JSON|DocFormat/);
      await assert.rejects(name === ACTIVE_FILE ? readRules() : readDefaults());
      assert.deepEqual(files, before);
      files[name] = original;
    }
  }
});

test("The desktop bridge reports a failed save and leaves the stored configuration intact", async t => {
  const files = setup(t);
  const before = { ...files };
  desktop.saveConfig.mock.mockImplementation(async () => { throw new Error("Read only"); });
  await assert.rejects(saveRules({ general: { defaultFont: "Arial" } }), /Read only/);
  assert.deepEqual(files, before);
});

test("JSON validation rejects invalid settings and keeps the last saved rules", async t => {
  const files = setup(t);
  const saved = files[ACTIVE_FILE];
  for (const change of [
    { general: { checkPageNumber: "false" } },
    { general: { headingSizes: { heading_2: -1 } } },
    { components: { heading_1: { color: "#ffff" } } },
    { components: { unknown: {} } },
    { layout: { marginLeftCm: 15, marginRightCm: 10 } },
    { spacing: { body_text: { lineSpacing: 0 } } },
    { checks: Object.fromEntries(Object.keys(RULE_CATEGORY_LABELS).map(key => [key, false])) }
  ]) {
    const file = new File([JSON.stringify({ ...JSON.parse(saved), ...change })], ACTIVE_FILE);
    await assert.rejects(readConfigFile(file));
    await assert.rejects(saveRules(change));
    assert.equal(files[ACTIVE_FILE], saved);
  }
  await assert.rejects(readConfigFile(new File([" ".repeat(1024 * 1024 + 1)], ACTIVE_FILE)), /1 MB/);
});
