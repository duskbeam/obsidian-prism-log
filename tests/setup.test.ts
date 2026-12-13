import assert from "node:assert/strict";
import { test } from "node:test";

import { defaultSetupLanguage, shouldShowFirstRunSetup } from "../src/setup.ts";

// ---------- First-run setup decisions (pure) ----------
// ---------- 首启初始化判定（纯函数） ----------

test("fresh install: no data files and no completion flag -> offer setup", () => {
  assert.equal(shouldShowFirstRunSetup(false, { ledger: false, config: false }), true);
});

test("completion flag set: never offer again, even when both files are missing", () => {
  assert.equal(shouldShowFirstRunSetup(true, { ledger: false, config: false }), false);
});

test("existing data surface: any one data file suppresses the prompt (no re-prompt, no conversion)", () => {
  // Ledger only (e.g. config creation failed earlier)
  // 只有台账（例如之前配置创建失败）
  assert.equal(shouldShowFirstRunSetup(false, { ledger: true, config: false }), false);
  // Config only (e.g. an old version auto-created Config.md on a new machine)
  // 只有配置（例如旧版在新机器上自动建过 Config.md）
  assert.equal(shouldShowFirstRunSetup(false, { ledger: false, config: true }), false);
  // Both present
  // 两者都在
  assert.equal(shouldShowFirstRunSetup(false, { ledger: true, config: true }), false);
});

test("default data file language follows the resolved UI language", () => {
  assert.equal(defaultSetupLanguage("zh"), "zh");
  assert.equal(defaultSetupLanguage("en"), "en");
});
