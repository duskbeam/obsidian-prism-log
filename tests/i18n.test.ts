import assert from "node:assert/strict";
import { test } from "node:test";

import {
  FRAGMENTS,
  getLocale,
  interpolate,
  listJoin,
  modelErrorText,
  monthLabel,
  setLocale,
  t,
  type TranslationKey,
} from "../src/i18n.ts";
import { ModelError } from "../src/model.ts";

// ---------- i18n infrastructure (key alignment / fallback chain / interpolation) ----------
// ---------- i18n 基建（键对齐 / 兜底链 / 插值） ----------

// Walks the FRAGMENTS tables themselves; asserts key-set alignment and non-empty values, without asserting any runtime strings.
// 遍历 FRAGMENTS 词典片本体；断言键集对齐与值非空，不断言任何运行期字符串。
test("key alignment: every fragment's en/zh key sets are equal and no value is an empty string (walks FRAGMENTS, new fragments covered automatically)", () => {
  FRAGMENTS.forEach((fragment, index) => {
    const enKeys = Object.keys(fragment.en).sort();
    const zhKeys = Object.keys(fragment.zh).sort();
    // Runtime backstop assertion beyond the compile-time Record<keyof typeof en>
    // 编译期 Record<keyof typeof en> 之外的运行期兜底断言
    assert.deepEqual(zhKeys, enKeys, `片 #${index} en/zh 键集合不相等`);
    const enDict = fragment.en as Record<string, string>;
    const zhDict = fragment.zh as Record<string, string>;
    for (const key of enKeys) {
      assert.notEqual(enDict[key], "", `片 #${index} en[${key}] 不得为空串`);
      assert.notEqual(zhDict[key], "", `片 #${index} zh[${key}] 不得为空串`);
    }
  });
});

// Namespace check across fragments, per language side; generic logic, new fragments covered automatically.
// 跨片命名空间检查（按语言侧分别进行）；通用逻辑，未来加片自动覆盖。
test("no cross-fragment duplicate keys: a key must not appear in two fragments (generic logic, future fragments covered automatically)", () => {
  // en/zh sharing key names within one fragment is by design (zh mirrors en in full); "duplicate" only applies across fragments, hence namespaces per side
  // en/zh 在同一片内共享键名是设计本意（zh 全量对照 en）；「重复」只对跨片成立，故按侧分命名空间
  for (const side of ["en", "zh"] as const) {
    // Key → first-seen fragment
    // 键 → 首见片
    const seen = new Map<string, string>();
    FRAGMENTS.forEach((fragment, index) => {
      for (const key of Object.keys(fragment[side])) {
        const owner = seen.get(key);
        assert.ok(owner === undefined, `${side} 键 ${key} 重复：片 ${owner} 与片 #${index}`);
        seen.set(key, `#${index}`);
      }
    });
  }
});

test("default locale en returns English; setLocale('zh') returns Chinese; unknown keys return the key itself", () => {
  const original = getLocale();
  try {
    // A fresh process defaults to en (before main.ts calls setLocale)
    // 新进程默认 en（main.ts 调用 setLocale 之前）
    assert.equal(getLocale(), "en");
    assert.equal(t("app.openSettings"), "Open Prism Log settings");
    assert.equal(t("filter.all"), "All");
    setLocale("zh");
    assert.equal(t("app.openSettings"), "打开 Prism Log 设置");
    assert.equal(t("filter.all"), "全部");
    setLocale("en");
    // The fullwidth ＋ is preserved
    // 全角＋保留
    assert.equal(t("action.newWorkItem"), "＋ New work item");
    // Fallback returns the key itself
    // 兜底返回键本身
    assert.equal(t("no.such.key" as TranslationKey), "no.such.key");
  } finally {
    // Restore the original locale to avoid cross-test bleed
    // 恢复原 locale，避免串扰
    setLocale(original);
  }
});

// Locale get/set round-trip with restore in finally; no translation content asserted.
// locale 取设往返，finally 恢复；不断言任何翻译内容。
test("setLocale/getLocale round-trip; the original locale is restored after the test", () => {
  const original = getLocale();
  try {
    setLocale("en");
    assert.equal(getLocale(), "en");
    setLocale("zh");
    assert.equal(getLocale(), "zh");
    setLocale(original);
    assert.equal(getLocale(), original);
  } finally {
    setLocale(original);
  }
});

// Placeholder interpolation with zh templates as fixture language; asserts the substitution mechanics, not zh wording.
// 以中文模板为夹具语言的占位符插值；断言替换机制本身，不涉中文措辞。
test("interpolate replaces {name}, handles multiple placeholders, passes through without params, keeps unknown placeholders", () => {
  // Value converted via String
  // 值转 String
  assert.equal(interpolate("共 {n} 项", { n: 3 }), "共 3 项");
  // Multiple placeholders
  // 多占位
  assert.equal(interpolate("工作项 {a} · 日志 {b}", { a: "X", b: 2 }), "工作项 X · 日志 2");
  // No params → returned as-is
  // 无 params 原样返回
  assert.equal(interpolate("纯模板 {name}"), "纯模板 {name}");
  // Unknown placeholders keep the original text
  // 未知占位符保留原文
  assert.equal(interpolate("缺 {gone}", { here: 1 }), "缺 {gone}");
});

test("month boundaries 1/12, both languages, out-of-range and non-integer months return an empty string", () => {
  const original = getLocale();
  try {
    setLocale("zh");
    assert.equal(monthLabel(1), "1月");
    assert.equal(monthLabel(6), "6月");
    assert.equal(monthLabel(12), "12月");
    setLocale("en");
    assert.equal(monthLabel(1), "January");
    assert.equal(monthLabel(6), "June");
    assert.equal(monthLabel(12), "December");
    // Out of range
    // 越界
    assert.equal(monthLabel(0), "");
    // Out of range
    // 越界
    assert.equal(monthLabel(13), "");
    // Non-integer month
    // 非整数月
    assert.equal(monthLabel(2.5), "");
  } finally {
    setLocale(original);
  }
});

// ---------- listJoin: locale-related enumeration join for display strings (the only place locale-dependent separators live — pure symbol strings never enter the dictionary) ----------
// ---------- listJoin：locale 相关列举拼接显示词（locale 相关分隔符唯一的所在——纯符号串不入词典） ----------

// Separator behavior asserted with neutral fixture strings; no dictionary wording involved.
// 分隔符行为以中性夹具串断言；不涉及任何词典措辞。
test("zh joins with 「、」 and en with a half-width comma + space; the locale is switched in-test and restored", () => {
  const original = getLocale();
  try {
    setLocale("zh");
    assert.equal(listJoin(["W46", "W47"]), "W46、W47");
    setLocale("en");
    assert.equal(listJoin(["W46", "W47"]), "W46, W47");
  } finally {
    // Restore the original locale to avoid cross-test bleed
    // 恢复原 locale，避免串扰
    setLocale(original);
  }
});

// Single element / empty array involve no separator, so the result is locale-independent (asserted without switching).
// 单元素/空数组不涉及分隔符，结果与 locale 无关（不切 locale 直接断言）。
test("a single element gets no separator; an empty array returns an empty string", () => {
  assert.equal(listJoin(["W46"]), "W46");
  assert.equal(listJoin([]), "");
});

// Items pass through verbatim, in either language (joining never translates items - pure symbols out of the dictionary).
// 条目逐字透传，两语言相同（拼接不翻译条目——纯符号串不入词典）。
test("items pass through verbatim without dictionary translation, identical under both locales", () => {
  const original = getLocale();
  try {
    setLocale("zh");
    assert.equal(listJoin(["未分类", "W47"]), "未分类、W47");
    setLocale("en");
    assert.equal(listJoin(["未分类", "W47"]), "未分类, W47");
  } finally {
    setLocale(original);
  }
});

// ---------- Error code dataFileIndexLag (data file name language: data.ts's guard against duplicate file creation is handled through the error-code pattern) ----------
// ---------- 错误码 dataFileIndexLag（数据文件名语言：data.ts 防另建保险按错误码模式处理） ----------

test("non-empty in en/zh with only a {name} placeholder; modelErrorText renders localized copy under zh/en (never the key; name extracted from the 「」 segment)", () => {
  const key = "error.dataFileIndexLag";
  const fragment = FRAGMENTS.find((f) => Object.prototype.hasOwnProperty.call(f.en, key));
  assert.ok(fragment, `${key} 应存在于某词典片`);
  // Non-empty in both languages + contains the {name} placeholder + placeholder sets match on both sides (only {name})
  // 两语言非空 + 含 {name} 占位 + 两侧占位符集合一致（都只有 {name}）
  for (const side of ["en", "zh"] as const) {
    const text = fragment[side][key];
    assert.ok(text.trim().length > 0, `${side}[${key}] 不得为空`);
    assert.ok(text.includes("{name}"), `${side}[${key}] 应含 {name} 占位`);
    assert.ok(!/\{(?!name\})[^{}]+\}/.test(text), `${side}[${key}] 除 {name} 外不得有其他占位符`);
  }
  // modelErrorText: instanceof ModelError → look up by code, {name} extracted from the first 「」 segment of the canonical message
  // modelErrorText：instanceof ModelError → 按 code 取词，{name} 从规范 message 的首个「」段提取
  const err = new ModelError(
    "dataFileIndexLag",
    "数据文件「X」已在磁盘上但 vault 文件清单 1 秒内未收录，已中止新建以防另建第二份，请稍后重试",
  );
  const original = getLocale();
  try {
    setLocale("zh");
    const zhText = modelErrorText(err);
    assert.notEqual(zhText, key, "zh 不得返回键名本身");
    assert.equal(zhText, err.message, "zh 值 = 规范 message 逐字（取词渲染后与 message 一致）");
    setLocale("en");
    const enText = modelErrorText(err);
    assert.notEqual(enText, key, "en 不得返回键名本身");
    assert.notEqual(enText, err.message, "en 应取到英文文案（仅词典缺键时才回落 message）");
    assert.ok(enText.includes("X"), "en 文案应带上从「」提取的 name");
    assert.ok(!enText.includes("{name}"), "en 文案占位符应已替换");
    // Real shape with both candidate names present (data.ts found = paths joined by " / "): extraction handles a segment containing "/" as a whole
    // 两候选名并存的真实形态（data.ts found = 路径以 " / " 连接）：提取段内含 "/" 也能整段取出
    const both = new ModelError("dataFileIndexLag", `数据文件「Prism Log/Ledger.md / Prism Log/台账.md」已在磁盘上但 vault 文件清单 1 秒内未收录，已中止新建以防另建第二份，请稍后重试`);
    assert.ok(modelErrorText(both).includes("Prism Log/Ledger.md / Prism Log/台账.md"), "两候选名整段作为 name");
  } finally {
    setLocale(original);
  }
});
