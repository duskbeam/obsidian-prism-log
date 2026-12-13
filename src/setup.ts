/**
 * First-run setup decisions (pure functions, no Obsidian imports) - kept separate from
 * setupModal.ts so the branches stay unit-testable in native Node.
 *
 * 首启初始化判定（纯函数、不依赖 Obsidian）——与 setupModal.ts 分开，
 * 分支逻辑可进 Node 原生单测。
 */

import type { DataFileLanguage } from "./model.ts";

/**
 * Presence of the two data files under the scope directory (either language's name counts;
 * the caller checks both candidate names).
 *
 * 作用域目录下两个数据文件的存在性（两种语言的文件名都算；调用方检查两个候选名）。
 */
export interface DataFilePresence {
  ledger: boolean;
  config: boolean;
}

/**
 * Whether the welcome/setup dialog should be offered:
 * only when setup has not been completed and neither data file exists. Any existing data file
 * means the user already has a data surface - never re-prompt, and never rename/convert it.
 *
 * 是否应弹欢迎/初始化向导：仅在尚未完成初始化、且台账与配置都不存在时。
 * 任一数据文件已存在 = 用户已有数据面——不再打扰，也绝不改名/转换。
 */
export function shouldShowFirstRunSetup(
  setupCompleted: boolean,
  present: DataFilePresence,
): boolean {
  return !setupCompleted && !present.ledger && !present.config;
}

/**
 * Default data file language for the first-run dialog: follow the resolved UI language.
 * The user can override it in the dialog; this default only covers the common case and the
 * dismiss path.
 *
 * 首启弹窗的默认数据文件语言：跟随解析后的界面语言。
 * 用户可在弹窗里改；默认值只覆盖常见情形与直接关闭的分支。
 */
export function defaultSetupLanguage(uiLocale: "en" | "zh"): DataFileLanguage {
  return uiLocale;
}
