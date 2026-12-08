/**
 * i18n facade module - string-table architecture.
 * Pure module: no obsidian import, zero third-party dependencies; imports only local dictionary
 * fragments and model.ts via .ts extensions (pure data constants / pure functions, also testable
 * in native Node).
 * Language resolution: main.ts injects the real value via setLocale() at startup; until then
 * the default is en.
 *
 * i18n 门面模块 —— 词条表架构。
 * 纯模块：不 import obsidian、零第三方依赖，仅以 .ts 扩展名 import 本地词典片与
 * model.ts（纯数据常量/纯函数，同可进 Node 原生测试）。
 * 语言判定：main.ts 启动时经 setLocale() 注入真实值，此前默认 en。
 */

// Dictionary fragment imports: listed fragment by fragment (when adding a fragment, extend the rows
// here / FRAGMENTS / TranslationKey together)
// 词典片 import：显式逐片列出（新增片时在此/FRAGMENTS/TranslationKey 三处同步扩行）
import { strings as common } from "./locales/common.ts";
import { strings as views } from "./locales/views.ts";
import { strings as core } from "./locales/core.ts";
import { strings as editor } from "./locales/editor.ts";
// Data-spec constants / normalization (single source of the display mapping): statusLabel
// picks keys by STATUS_LIST order, typeLabel normalizes via typeKeyOf; modelErrorText consumes
// ModelError error codes. model.ts has zero imports, so no cycle (data -> i18n + model; i18n -> model one-way).
// 数据规范常量/归一化（显示映射的单源）：statusLabel 按 STATUS_LIST 序取键、
// typeLabel 经 typeKeyOf 归一化；modelErrorText 消费 ModelError 错误码。model.ts 零 import，
// 不构成环（data → i18n + model；i18n → model 单向）。
import { STATUS_LIST, ModelError, typeKeyOf, type TypeKey } from "./model.ts";
import type { LedgerIssue } from "./model.ts";

/**
 * Dictionary fragment shape: en is the authoritative key set (English main line), zh the full mirror
 *
 * 词典片形状：en 为权威键集（英文主线），zh 为全量对照
 */
export type Fragment = {
  en: Record<string, string>;
  zh: Record<string, string>;
};

/**
 * Dictionary fragment registry: the sole runtime source for building the merged dictionary and cross-fragment checks
 *
 * 词典片注册表：合并总词典与跨片检测的唯一运行期来源
 */
export const FRAGMENTS: readonly Fragment[] = [common, views, core, editor];

// Merged dictionaries are built from FRAGMENTS: en is the authoritative key set, zh the full mirror
// 合并总词典自 FRAGMENTS 构建：en 为权威键集，zh 为全量对照
const enDict: Record<string, string> = {};
const zhDict: Record<string, string> = {};
for (const fragment of FRAGMENTS) {
  Object.assign(enDict, fragment.en);
  Object.assign(zhDict, fragment.zh);
}

/**
 * TranslationKey = union of the merged en dictionary's keys (derived at compile time from each
 * fragment's literals; a mistyped key fails compilation). Same list as FRAGMENTS - extend the rows
 * in both places when adding a fragment.
 *
 * TranslationKey = 合并后 en 词典的键联合（编译期从各片字面量派生，拼错键编译期报错）；
 *  与 FRAGMENTS 同一清单，新增片时两处同步扩行 */
export type TranslationKey =
  | keyof typeof common.en
  | keyof typeof views.en
  | keyof typeof core.en
  | keyof typeof editor.en;

/**
 * locale: en = English main line, zh = Chinese mirror
 *
 * locale：en = 英文主线，zh = 中文对照
 */
export type Locale = "en" | "zh";
// Default en (the public release default); the real value is injected by main.ts at startup
// 默认 en（公开版默认语言）；真实值由 main.ts 启动时注入
let currentLocale: Locale = "en";

export function setLocale(locale: Locale): void {
  currentLocale = locale;
}

export function getLocale(): Locale {
  return currentLocale;
}

/**
 * Three-level lookup fallback: current-locale dictionary -> en dictionary -> return the key itself; never throws, never returns blank
 *
 * 取词兜底三级链：当前 locale 词典 → en 词典 → 返回 key 本身；绝不抛错、绝不返回空白
 */
export function t(key: TranslationKey, params?: Record<string, string | number>): string {
  // Step 1 of the chain = the current-locale dictionary (en is itself the authoritative dictionary, so its fallback is still enDict)
  // 三级链第一步 = 当前 locale 词典（en 本身即权威词典，回落仍是 enDict）
  const primary = currentLocale === "zh" ? zhDict : enDict;
  const raw = lookup(primary, key) ?? lookup(enDict, key);
  return raw === undefined ? key : interpolate(raw, params);
}

/**
 * Parameterized template: replaces {name} placeholders (values stringified); pure function, returns the template as-is without params; unknown placeholders stay verbatim
 *
 * 参数化模板：{name} 占位替换（值转 String）；纯函数，无 params 原样返回；未知占位符保留原文
 */
export function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{([^{}]+)\}/g, (match: string, name: string) => {
    const value = lookup(params, name);
    return value === undefined ? match : String(value);
  });
}

/**
 * Month display name: returns an empty string for m outside 1~12; reads cal.month.{m} of the current locale
 *
 * 月份显示名：m 1~12 越界返回空串；读当前 locale 的 cal.month.{m}
 */
export function monthLabel(m: number): string {
  if (!Number.isInteger(m) || m < 1 || m > 12) return "";
  // The key is constructed under this function's control (1~12), so the assertion is safe
  // 键由本函数受控构造（1~12），断言安全
  return t(`cal.month.${m}` as TranslationKey);
}

// ---------- display-mapping helpers (value/label separation): data values -> display strings in the current language ----------
// ---------- 显示映射助手（值/标签分离）：数据词 → 当前语言显示词 ----------

/**
 * Status display-string keys (order = STATUS_LIST order, 1:1 with the common fragment's status.* keys)
 *
 * 状态显示词键（序 = STATUS_LIST 序，与 common 片 status.* 键一一对应）
 */
const STATUS_DISPLAY_KEYS = [
  "status.notStarted",
  "status.inProgress",
  "status.blocked",
  "status.completed",
] as const;

/**
 * Status display strings: canonical status values (STATUS_LIST) -> looked up via status.* keys; unknown values return as-is (callers need no pre-check).
 * zh lookup = the canonical value verbatim (the common fragment's zh values are pinned to the canonical ones); the comparison surface never goes through this function - it only swaps the display string.
 *
 * 状态显示词：规范状态值（STATUS_LIST）→ status.* 键取词；未知值原样返回（调用方无需预判）。
 * zh 取词 = 规范值逐字（common 片 zh 值钉死为规范值），比较面不经过本函数——只换显示串。
 */
export function statusLabel(status: string): string {
  const i = (STATUS_LIST as readonly string[]).indexOf(status);
  return i >= 0 ? t(STATUS_DISPLAY_KEYS[i]) : status;
}

/**
 * Type display strings: type values normalized via typeKeyOf (requirement type/"Requirement" -> requirement,
 * initiative type/"Initiative" -> initiative, en case-insensitive) -> looked up via type.* keys; unknown values
 * return as-is (the type column has no parse whitelist; normalization only touches the display surface, so unknown
 * values always pass through).
 *
 * 类型显示词：类型值经 typeKeyOf 归一化（需求型/Requirement → requirement、专项型/
 * Initiative → initiative，en 不区分大小写）→ type.* 键取词；未知值原样返回
 * （类型列无解析白名单，归一化只在显示面，未知值一律原样透传）。
 */
export function typeLabel(value: string): string {
  const key: TypeKey | undefined = typeKeyOf(value);
  if (key === "requirement") return t("type.requirement");
  if (key === "initiative") return t("type.initiative");
  return value;
}

/**
 * Locale-aware list join for display strings: the sole implementation point of locale-related
 * enumeration joining. Separators are pure symbol strings and never become dictionary entries (no
 * status/type/project key is added for a separator). Branches on getLocale(): zh joins with 「、」;
 * en joins with ", " (half-width comma + space). Pure function over the input array (no mutation,
 * no dictionary lookup; items pass through verbatim).
 *
 * locale 相关列举拼接显示词：locale 相关列举拼接的唯一实现点。分隔符是纯符号串，不入词典
 * （不为分隔符给词典加任何状态/类型/项目键）。按 getLocale() 分支：zh 以「、」连接；
 * en 以 ", "（半角逗号+空格）连接。对输入数组的纯函数（不变异、不查词典，条目逐字透传）。
 */
export function listJoin(items: readonly string[]): string {
  return items.join(getLocale() === "zh" ? "、" : ", ");
}

/**
 * Model error -> localized copy (error-code pattern): instanceof ModelError ->
 * t("error."+code); for codes carrying a role name (roleDuplicate/roleMissing etc.), {name} is
 * extracted from the canonical message's 「」 segment (the message is canonical output pinned by test
 * regexes; the brackets always appear in pairs, so extraction is reliable); a missing dictionary key
 * falls back to the model's canonical message (same defense as the lookup fallback chain). Non-
 * ModelError values pass through verbatim (non-model errors are not translated): Error yields its
 * message, anything else is String()-ed - compatible with callers' existing `(err as Error)?.message ?? err` convention.
 *
 * 模型错误 → 本地化文案（错误码模式）：instanceof ModelError →
 * t("error."+code)；roleDuplicate/roleMissing 等带角色名的 code，{name} 从规范 message
 * 的「」段提取（message 是测试正则钉死的规范输出，「」成对出现，可靠）；词典缺键回落
 * model 规范 message（兜底链同款防御）。非 ModelError 原样透传（非模型错误不翻译）：
 * Error 取 message，其余 String() 化——与调用方既有 `(err as Error)?.message ?? err` 口径兼容。
 */
export function modelErrorText(err: unknown): string {
  if (!(err instanceof ModelError)) {
    return err instanceof Error ? err.message : String(err);
  }
  // The key is constructed under ModelError code's control, so the assertion is safe
  // 键由 ModelError code 受控构造，断言安全
  const key = `error.${err.code}` as TranslationKey;
  const m = /「([^」]+)」/.exec(err.message);
  const text = t(key, m ? { name: m[1] } : undefined);
  return text === key ? err.message : text;
}

/**
 * Localized ledger-format issue text. Issue line numbers are 0-based; display uses 1-based.
 *
 * 台账格式问题的本地化文案。问题行号是 0 基；显示用 1 基。
 */
export function ledgerIssueText(issue: LedgerIssue): string {
  const line = issue.line === undefined ? "" : issue.line + 1;
  switch (issue.code) {
    case "outlineMissingColumn":
      return t("ledger.issue.outlineMissingColumn");
    case "outlineMissing":
      return t("ledger.issue.outlineMissing", { line });
    case "outlineInvalid":
      return t("ledger.issue.outlineInvalid", { line, outline: issue.outline ?? "" });
    case "outlineDuplicate":
      return t("ledger.issue.outlineDuplicate", { line, outline: issue.outline ?? "" });
    case "outlineParentMissing":
      return t("ledger.issue.outlineParentMissing", {
        line,
        outline: issue.outline ?? "",
        parent: issue.parentOutline ?? "",
      });
    case "outlineStale":
      return t("ledger.issue.outlineStale", {
        line,
        outline: issue.outline ?? "",
        expected: issue.expected ?? "",
      });
    case "outlineOrder":
      return t("ledger.issue.outlineOrder", { line });
    case "titleDuplicate":
      return t("ledger.issue.titleDuplicate", { line, title: issue.title ?? "" });
    case "outlineReparent":
      return t("ledger.issue.outlineReparent", {
        title: issue.title ?? "",
        oldPath: (issue.oldParentPath ?? []).join(" / "),
        newPath: (issue.newParentPath ?? []).join(" / "),
      });
  }
}

/**
 * Dictionary lookup: own properties only (guards against prototype-chain keys like toString matching by mistake); returns undefined on a miss
 *
 * 词典查找：仅认自有属性（防 toString 等原型链键误命中），未命中返回 undefined
 */
function lookup<T>(dict: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : undefined;
}
