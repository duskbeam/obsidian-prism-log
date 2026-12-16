import {
  App,
  DropdownComponent,
  Editor,
  getLanguage,
  Notice,
  Plugin,
  PluginSettingTab,
  requireApiVersion,
  Setting,
  type SettingDefinitionItem,
  TAbstractFile,
  TFile,
  TextComponent,
  WorkspaceLeaf,
} from "obsidian";
import type { Extension } from "@codemirror/state";
import {
  appendDayEntryLine,
  cleanupJournalShells,
  configPath,
  dataFileLanguage,
  ensureConfigFile,
  ensureLedgerFile,
  ensurePrismLogDir,
  isLedgerPath,
  isScopedWeekNotePath,
  ledgerCorrectNumbers,
  ledgerPath,
  openAtLine,
  openTodaySection,
  readWorld,
  runJournalMaintenance,
  scopeDir,
  setDataFileLanguage,
  setJournalMaintenanceOptions,
  setScopeDir,
} from "./data";
import {
  createEditorExtensions,
  flashSchemeLabel,
  FLASH_SCHEMES,
  flashLine,
  getLedgerSnapshot,
  refreshLedgerSnapshot,
  weekNoteStem,
} from "./editorDecor";
import { StatusSuggest, TitleSuggest } from "./editorSuggest";
import { WorkItemModal, type ParentOption } from "./createModal";
import { defaultSetupLanguage, shouldShowFirstRunSetup } from "./setup";
import { openSetupModal, type SetupModalResult } from "./setupModal";
import { renderRoleVocabSection } from "./roleVocab";
import { RemindEngine } from "./remind";
import {
  clampDailyWorkHours,
  DEFAULT_DAILY_WORK_HOURS,
  GANTT_SCHEMES,
  ganttSchemeLabel,
  GanttView,
  VIEW_TYPE_GANTT,
} from "./ganttView";
import { LogView, VIEW_TYPE_LOG } from "./logView";
import { ReportView, VIEW_TYPE_REPORT } from "./reportView";
import {
  DATA_FILE_NAMES,
  DEFAULT_REMIND_LEAD_DAYS,
  DEFAULT_SCOPE_DIR,
  LEDGER_MAX_LEVEL,
  REMIND_PRESETS,
  dayToString,
  headingParentContext,
  isPathInScope,
  movedOutOfScope,
  normalizeDataFileLanguage,
  normalizeScopeDir,
  parseDay,
  parseLedgerDetailed,
  parseRemindLeadDays,
  parseWeekFileName,
  pathKey,
  todayString,
  weekStartDay,
  scanJournalHeads,
  scopeAfterRename,
  type DataFileLanguage,
  type GanttRow,
  type LedgerIssue,
  type LedgerItem,
  type RemindState,
} from "./model";
import { uiScaleRatio } from "./uiScale";
import {
  getLocale,
  ledgerIssueText,
  modelErrorText,
  setLocale,
  t,
  type Locale,
  type TranslationKey,
} from "./i18n";

/**
 * Plugin settings (presentation-layer preferences, reminder state and the scope directory; journal/ledger data itself never goes into settings)
 *
 * 插件设置（展示层偏好、提醒状态与作用域目录；日志/台账数据本身不进设置）
 */
export interface PrismLogSettings {
  /**
   * Gantt planned/actual display scheme (id from GANTT_SCHEMES)
   *
   * 甘特图计划/实际显示方案（GANTT_SCHEMES 的 id）
   */
  ganttScheme: string;
  /**
   * Daily work-hour target for the Gantt work-hour heatmap: a day's hours ÷ target drives the
   * cell intensity (4 steps, capped at the target); 1–24, default 8, normalized on load.
   *
   * 甘特工时热力方案的每日工作时长目标：当日工时 ÷ 目标 → 格子深浅（4 档，达到目标封顶）；
   * 1–24，默认 8，onload 规整。
   */
  dailyWorkHours: number;
  /**
   * UI scale percentage for the three views (100 = the same size as the md body --font-text-size)
   *
   * 三视图字号缩放百分比（100 = 与 md 正文 --font-text-size 同大）
   */
  uiScale: number;
  /**
   * Gantt work-item column width in px (dragged from the header edge; clamped to 140–480)
   *
   * 甘特图工作项列宽（px；拖动表头右缘调整，夹紧在 140–480）
   */
  ganttLabelWidth: number;
  /**
   * Ledger-existence decoration toggle (weekly-note editing: work-item titles not registered in the ledger get an amber wavy underline; on by default)
   *
   * 台账存在性装饰开关（周记编辑态：未登记台账的工作项标题画琥珀波浪线；默认开）
   */
  orphanDecor: boolean;
  /**
   * Weekly-note editing font-size flattening toggle (#~###### headings are flattened back to body font size/line height in both editing forms; on by default)
   *
   * 周记编辑态字号压平开关（#~###### 标题在两种编辑形态压回正文字号/行距；默认开）
   */
  journalFlatHeadings: boolean;
  /**
   * Jump-landing flash scheme id (id from FLASH_SCHEMES; default pulse double-pulse, unknown ids fall back)
   *
   * 跳转落点闪烁方案 id（FLASH_SCHEMES 的 id；默认 pulse 双脉冲，未知 id 回落）
   */
  flashScheme: string;
  /**
   * Weekly-note maintenance master switch: off = opening/jumping in runs no maintenance pass (the explicit cleanup command is unaffected)
   *
   * 周记维护总开关：关闭 = 打开/跳入不跑维护 pass（显式清理命令不受影响）
   */
  journalMaintenance: boolean;
  /**
   * Shell-cleanup sub-switch: bare heading shell cleanup (past days only, current day exempt; on by default)
   *
   * 清壳子开关：裸标题壳清理（只清既往日，当日豁免；默认开）
   */
  journalShellCleanup: boolean;
  /**
   * Sort sub-switch: on open, order day sections chronologically and reorder work-item blocks by ledger order (on by default)
   *
   * 排序子开关：打开时按日期重排日小节、按台账序重排工作项块（默认开）
   */
  journalSortOnOpen: boolean;
  /**
   * Scope directory (ledger/weekly notes/config all live under it; default Prism Log, normalizeScopeDir canonical form)
   *
   * 作用域目录（台账/周记/配置都在其下；默认 Prism Log，normalizeScopeDir 规范形）
   */
  scopeDir: string;
  /**
   * Data file name language: governs the **file names** of the ledger and config files under the scope
   * directory, and the template language the plugin uses when creating them. Existing files with either name
   * are recognized automatically (data.ts per-file legacy fallback, upgrades need no migration); this setting
   * never renames existing files; when both names coexist, the one matching this setting wins. Hand-edited
   * unknown values fall back to en (normalizeDataFileLanguage, normalized at onload).
   * "en" (default) = Ledger.md / Config.md, "zh" = 台账.md / 配置.md.
   *
   * 数据文件名语言：作用域目录下台账与配置两文件的**文件名**，以及插件新建它们时使用的模板语言。
   * 两种文件名的既有文件都自动识别（data.ts 逐文件 legacy 回落，升级无需迁移）；本设置不给既有文件改名；
   * 两名并存时以本设置对应的为准；手改未知值回落 en（normalizeDataFileLanguage，onload 规整）。
   * "en"（缺省）= Ledger.md / Config.md，"zh" = 台账.md / 配置.md。
   */
  dataFileLanguage: DataFileLanguage;
  /**
   * First-run setup finished flag: false = the welcome/setup dialog may still be offered (only
   * when no data file exists); true = never offer it again automatically. Existing users whose
   * data files already exist are marked true silently on the first launch of this version.
   *
   * 首启初始化完成标记：false = 仍可弹欢迎/初始化向导（仅当没有任何数据文件时）；
   * true = 不再自动弹出。已有数据文件的老用户在升级后首次启动时静默置 true。
   */
  setupCompleted: boolean;
  /**
   * Gantt "hide completed" filter: completed rows (and completed-only subtrees) disappear while
   * ancestors of active rows stay; off by default (no rows hidden without an explicit opt-in).
   *
   * 甘特「隐藏已完成」过滤：已完成行（及其纯已完成子树）隐藏，活跃行的祖先保留；
   * 默认关闭（不主动隐藏任何行）。
   */
  hideCompleted: boolean;
  /**
   * UI language: auto = follow the Obsidian host (getLanguage feature detection), en/zh = manual override; hand-edited unknown values fall back to auto
   *
   * 界面语言：auto=跟随 Obsidian 宿主（getLanguage 特性检测），en/zh=手动覆盖；手改未知值回落 auto
   */
  interfaceLanguage: "auto" | "en" | "zh";
  /**
   * Due-date reminder toggle
   *
   * 到期提醒开关
   */
  remindEnabled: boolean;
  /**
   * Lead-time presets (days, descending dedup, parseRemindLeadDays canonical form; empty = due today + overdue only)
   *
   * 提前量预案（天，降序去重，parseRemindLeadDays 规范形；空 = 仅当天+逾期）
   */
  remindLeadDays: number[];
  /**
   * Anti-nagging: work-item key -> last reminded day (YYYY-MM-DD); each item is reminded at most once per day
   *
   * 防骚扰：工作项键 → 最后提醒日（YYYY-MM-DD），同一条一天最多提醒一次
   */
  remindLast: RemindState;
}

const DEFAULT_SETTINGS: PrismLogSettings = {
  ganttScheme: "diamond",
  dailyWorkHours: DEFAULT_DAILY_WORK_HOURS,
  uiScale: 100,
  ganttLabelWidth: 220,
  orphanDecor: true,
  journalFlatHeadings: true,
  flashScheme: "pulse",
  journalMaintenance: true,
  journalShellCleanup: true,
  journalSortOnOpen: true,
  scopeDir: DEFAULT_SCOPE_DIR,
  dataFileLanguage: "en",
  setupCompleted: false,
  hideCompleted: false,
  interfaceLanguage: "auto",
  remindEnabled: true,
  remindLeadDays: [...DEFAULT_REMIND_LEAD_DAYS],
  remindLast: {},
};

/**
 * Font-size scale options (%); dropdown steps, avoiding the validation burden of free-form input
 *
 * 字号缩放可选项（%）；下拉档位，避免自由输入的校验负担
 */
const UI_SCALE_OPTIONS = [80, 90, 100, 110, 125, 150];

/**
 * All command ids (command IDs are permanently stable - the nine items such as `create-work-item`;
 * only display names change); registerCommands removes by
 * this list when re-registering idempotently.
 *
 * 全部命令 id（命令 ID 永久稳定——`create-work-item` 等九项，
 * 变的只是显示名）；registerCommands 幂等重注册时按此清单 removeCommand。
 */
const COMMAND_IDS = [
  "create-work-item",
  "open-gantt-view",
  "open-log-view",
  "open-report-view",
  "jump-to-today-section",
  "register-heading-to-ledger",
  "cleanup-current-journal",
  "correct-ledger-numbers",
  "open-setup-guide",
] as const;

/**
 * Debounce (ms) for the maintenance pass after opening/jumping into a weekly note - under rapid switching, only the last target runs
 *
 * 打开/跳入周记后维护 pass 的防抖（毫秒）——连续切换只跑最后一个目标
 */
const JOURNAL_MAINTENANCE_DEBOUNCE_MS = 800;

/**
 * Debounce for ledger outline-number validation (editor-change/modify events are frequent)
 *
 * 台账层级编号校验防抖（editor-change/modify 事件很频繁）
 */
const LEDGER_VALIDATION_DEBOUNCE_MS = 500;

/**
 * Settings-load defense: data.json is user-hand-editable, so own keys like `{"__proto__": {...}}`
 * fed straight into an Object.assign merge would go through [[Set]] and trigger prototype pollution
 * (Object.prototype rewritten). Only own enumerable keys of plain objects are collected, skipping the
 * dangerous key names `__proto__`/`constructor`/`prototype`; non-object input (hand-broken JSON,
 * arrays, null) is treated as an empty config and left to the defaults as the fallback.
 *
 * 设置载入防御：data.json 是用户可手改的文件，`{"__proto__": {...}}` 这类自有键
 * 若直接进 Object.assign 合并会走 [[Set]] 触发原型污染（Object.prototype 被改写）。
 * 只收普通对象的自有可枚举键、跳过 `__proto__`/`constructor`/`prototype` 危险键名；
 * 非对象输入（手改坏掉的 JSON、数组、null）按空配置处理，交给默认值兜底。
 */
function sanitizeLoadedSettings(raw: unknown): Record<string, unknown> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    out[key] = value;
  }
  return out;
}

/**
 * UI language resolution:
 * manual overrides (en/zh) take effect directly; auto = follow the Obsidian host language.
 * getLanguage is a module-level exported function of obsidian (@since 1.8.7); on hosts <1.8.7 this binding
 * is undefined (calling it directly would crash), so feature-detect `typeof getLanguage === "function"` before
 * calling; a host language (e.g. zh-CN) starting with zh (case-insensitive) resolves to zh, otherwise en. If
 * detection is unavailable (very old hosts) fall back to en - the plugin's default language;
 * minAppVersion is 1.8.7, so getLanguage's @since 1.8.7 is covered.
 *
 * 界面语言解析：
 * 手动覆盖（en/zh）直接生效；auto = 跟随 Obsidian 宿主语言。
 * getLanguage 是 obsidian 模块级导出函数（@since 1.8.7）；宿主语言
 * （如 zh-CN）以 zh 开头（不分大小写）判为 zh，否则 en。检测不可用（远古宿主）回落
 * en——插件默认语言；
 * minAppVersion 为 1.8.7，覆盖 getLanguage 的 @since 1.8.7。
 */
function resolveUiLocale(preference: PrismLogSettings["interfaceLanguage"]): Locale {
  if (preference === "en" || preference === "zh") return preference;
  if (typeof getLanguage === "function") {
    return getLanguage().toLowerCase().startsWith("zh") ? "zh" : "en";
  }
  return "en";
}

/**
 * Prism Log: three views (Gantt / work log / weekly report) sharing the md data sources under the scope
 * directory (the directory is configurable, default Prism Log/).
 * Data model: the ledger hierarchy governs fields (inheritance + overrides), weekly notes are pure logs,
 * status derives automatically; all write-backs go through vault.process.
 *
 * Prism Log：三视图（甘特图 / 工作日志 / 周报）共享作用域目录下的 md 数据源
 * （目录可配，默认 Prism Log/）。
 * 数据模型：台账层级管字段（继承+覆写），周记是纯日志，状态自动推导；
 * 写回一律通过 vault.process。
 */
export default class PrismLogPlugin extends Plugin {
  private refreshTimer: number | null = null;
  /**
   * Weekly-note maintenance debounce timer (cleared at onunload; the target is re-evaluated on every active-leaf change)
   *
   * 周记维护防抖计时器（onunload 清理；每次活动叶变化重估目标）
   */
  private maintenanceTimer: number | null = null;
  /**
   * Ledger-validation debounce timer + last notice signature (dedupes repeated issues)
   *
   * 台账校验防抖计时器 + 上次提示签名（同一批问题不重复弹）
   */
  private ledgerValidationTimer: number | null = null;
  private ledgerIssueSignature = "";
  private pendingLedgerValidation:
    | { path: string; text?: string; prevItems: LedgerItem[] }
    | null = null;
  /**
   * Intentional parent changes awaiting their one-shot `outlineReparent` warning suppression
   * (fromKey/toKey are path keys; entries expire after a short window)
   *
   * 等待一次性抑制 `outlineReparent` 警告的有意改父级记录
   * （fromKey/toKey 为路径键；短窗口后过期）
   */
  private expectedReparents: Array<{ fromKey: string; toKey: string; at: number }> = [];
  private remind: RemindEngine | null = null;
  settings: PrismLogSettings = { ...DEFAULT_SETTINGS };
  /**
   * Editor extensions (orphan decoration + indent + flash).
   * Stored as a member for toggle reconfiguration: registerEditorExtension receives this "mutable
   * array"; after its contents change, calling workspace.updateOptions() reconfigures all open editors
   * (official Obsidian mechanism, see that method's typings docs) - the toggle goes
   * through reconfigureEditorExtensions.
   *
   * 编辑器扩展（孤儿装饰 + 缩进 + 闪烁）。
   * 存为成员供开关重配：registerEditorExtension 传入的是这个"可变数组"，数组内容变更后
   * 调 workspace.updateOptions() 即可对全部已开编辑器重配置（Obsidian 官方机制，
   * 见 typings 该方法文档）——开关翻转走 reconfigureEditorExtensions。
   */
  private editorExtensions: Extension[] | null = null;
  /**
   * Ribbon icon element reference: the aria-label/title tooltip is synced on language switch
   *
   * Ribbon 图标元素引用：语言切换时同步 aria-label/title tooltip
   */
  private ribbonIconEl: HTMLElement | null = null;
  /**
   * Settings-tab instance reference: display() is rebuilt after a language switch (the same instance given to addSettingTab)
   *
   * 设置页实例引用：语言切换后重建 display()（与 addSettingTab 同一实例）
   */
  private settingTab: PrismLogSettingTab | null = null;
  /**
   * First-run wizard open guard: commands fired while the dialog is already up do not stack a
   * second modal (the later call just aborts, exactly like a cancelled dialog).
   *
   * 首启向导打开守卫：弹窗已开时重复触发的命令不再叠第二个弹窗
   * （后到的调用与「取消」同效，直接中止）。
   */
  private setupWizardOpen = false;

  async onload(): Promise<void> {
    // loadData's result is filtered through sanitizeLoadedSettings before merging - the own "__proto__" key
    // never reaches Object.assign's [[Set]], and non-object JSON falls back to the defaults as an empty config
    // loadData 结果先经 sanitizeLoadedSettings 过滤再合并：自有 "__proto__" 键不进
    // Object.assign 的 [[Set]]，非对象 JSON 按空配置回落默认值
    this.settings = Object.assign(
      {},
      DEFAULT_SETTINGS,
      sanitizeLoadedSettings(await this.loadData()),
    );
    if (!UI_SCALE_OPTIONS.includes(this.settings.uiScale)) this.settings.uiScale = 100;
    // Flash scheme normalization: unknown ids hand-edited into data.json fall back to the default double pulse (same convention as flashSchemeOf)
    // 闪烁方案规整：手改 data.json 的未知 id 回落默认双脉冲（与 flashSchemeOf 同一约定）
    if (!FLASH_SCHEMES.some((s) => s.id === this.settings.flashScheme)) {
      this.settings.flashScheme = "pulse";
    }
    // Lead-time normalization: bad values/duplicates/out-of-order all go through the same parseRemindLeadDays convention (hand-edited data.json cannot crash this)
    // 提前量规范化：坏值/重复/乱序都走 parseRemindLeadDays 同一约定（手改 data.json 也不炸）
    this.settings.remindLeadDays = Array.isArray(this.settings.remindLeadDays)
      ? parseRemindLeadDays(this.settings.remindLeadDays.join(","))
      : [...DEFAULT_REMIND_LEAD_DAYS];
    if (typeof this.settings.remindLast !== "object" || this.settings.remindLast === null) {
      this.settings.remindLast = {};
    }
    // Maintenance three switches + flattening toggle normalization: non-boolean values hand-edited into data.json -> default true
    // (same fallback as remindLast; missing keys fall back to on via DEFAULT_SETTINGS)
    // 维护三开关 + 压平开关规整：data.json 手改非布尔 → 默认 true
    // （与 remindLast 的回落一致；缺键由 DEFAULT_SETTINGS 兜底回落默认开）
    for (
      const key of ["journalMaintenance", "journalShellCleanup", "journalSortOnOpen", "journalFlatHeadings"] as const
    ) {
      if (typeof this.settings[key] !== "boolean") this.settings[key] = true;
    }
    // First-run flag: hand-edited non-boolean values fall back to false (the file-presence check
    // in runStartupSetup still protects existing data - a vault with any data file is marked done
    // silently and never sees the dialog)
    // 首启标记：data.json 手改的非布尔值回落 false（runStartupSetup 的文件存在性检查仍保护
    // 既有数据——只要有任何数据文件就静默标记完成，不会弹窗）
    if (typeof this.settings.setupCompleted !== "boolean") this.settings.setupCompleted = false;
    // Gantt hide-completed filter: hand-edited non-boolean values fall back to off (same convention)
    // 甘特隐藏已完成过滤：data.json 手改非布尔值回落关闭（同款约定）
    if (typeof this.settings.hideCompleted !== "boolean") this.settings.hideCompleted = false;
    // Daily work-hour target: clamp invalid/hand-edited values (same normalization the Gantt uses)
    // 每日工作时长：非法/手改值夹紧（与甘特同款规整）
    this.settings.dailyWorkHours = clampDailyWorkHours(this.settings.dailyWorkHours);
    // Normalize the scope directory and sync the data layer's single entry point (must precede ensurePrismLogDir - directory creation follows the scope)
    // 作用域目录规整并同步数据层统一入口（必须早于 ensurePrismLogDir——目录确保跟随作用域）
    this.settings.scopeDir = normalizeScopeDir(
      typeof this.settings.scopeDir === "string" ? this.settings.scopeDir : DEFAULT_SCOPE_DIR,
    );
    setScopeDir(this.settings.scopeDir);
    // Data file name language: normalize and sync the data layer's single entry point (same pattern as the scope
    // directory: before every read/write path) -
    // must precede the refreshLedgerSnapshot below and onLayoutReady's ensureConfigFile: both resolve paths via
    // ledgerPath/configPath using this setting; syncing late would put the first startup read on the wrong file name
    // 数据文件名语言规整并同步数据层统一入口（与作用域目录同款：先于一切读写路径）——
    // 必须早于下方 refreshLedgerSnapshot 与 onLayoutReady 的 ensureConfigFile：两者都经
    // ledgerPath/configPath 按本设置解析路径，晚同步会让启动首读落在错误的文件名上
    this.settings.dataFileLanguage = normalizeDataFileLanguage(this.settings.dataFileLanguage);
    setDataFileLanguage(this.settings.dataFileLanguage);
    // Sync the maintenance three switches into the data layer's single entry point (the maintenance channels read these values; must precede
    // trigger wiring and any jump entry - the maintenance embedded in openAtLine also uses the switches synced here)
    // 维护三开关同步数据层统一入口（维护通道读这组值；必须早于
    // 触发接线与任何跳转入口——openAtLine 内嵌维护也走这里同步的开关）
    setJournalMaintenanceOptions({
      master: this.settings.journalMaintenance,
      shellCleanup: this.settings.journalShellCleanup,
      sortOnOpen: this.settings.journalSortOnOpen,
    });
    // UI language normalization: unknown values hand-edited into data.json fall back to auto (following the hand-edit fallback convention, e.g. flashScheme/uiScale).
    // Onload ordering: setLocale completes after settings load and before command registration/ribbon
    // creation - so the first-registered command names and ribbon tooltip are already in the right language.
    // 界面语言规整：手改 data.json 的未知值回落 auto（沿用手改回落约定，如 flashScheme/uiScale）。
    // onload 时序：settings 加载后、命令注册/ribbon 创建之前完成 setLocale——
    // 保证首次注册的命令名与 ribbon tooltip 就是正确语言。
    if (
      this.settings.interfaceLanguage !== "auto" &&
      this.settings.interfaceLanguage !== "en" &&
      this.settings.interfaceLanguage !== "zh"
    ) {
      this.settings.interfaceLanguage = "auto";
    }
    setLocale(resolveUiLocale(this.settings.interfaceLanguage));
    this.settingTab = new PrismLogSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
    this.registerView(VIEW_TYPE_GANTT, (leaf) => new GanttView(leaf, this));
    this.registerView(VIEW_TYPE_LOG, (leaf) => new LogView(leaf, this));
    this.registerView(VIEW_TYPE_REPORT, (leaf) => new ReportView(leaf, this));

    this.ribbonIconEl = this.addRibbonIcon("calendar-range", t("main.ribbon.gantt"), () =>
      void this.activateView(VIEW_TYPE_GANTT),
    );

    this.registerCommands();

    // Protocol entry: obsidian://prism-log?view=gantt|log|report (for automation and quick navigation)
    // 协议入口：obsidian://prism-log?view=gantt|log|report（便于自动化与快速跳转）
    this.registerObsidianProtocolHandler("prism-log", (params) => {
      const view = params.view;
      if (view === "log") return void this.activateView(VIEW_TYPE_LOG);
      if (view === "report") return void this.activateView(VIEW_TYPE_REPORT);
      return void this.activateView(VIEW_TYPE_GANTT);
    });

    // CM6 editor extensions (orphan decoration + indent rendering + landing flash).
    // A mutable array is passed in (member editorExtensions): after a toggle flips, rebuilding the array contents
    // in place and calling workspace.updateOptions() reconfigures all open editors instantly
    // (official mechanism, see reconfigureEditorExtensions)
    // CM6 编辑器扩展（孤儿装饰 + 缩进渲染 + 落点闪烁）。
    // 传入可变数组（成员 editorExtensions）：开关翻转后原位重建数组内容再调
    // workspace.updateOptions() 即可即时重配全部已开编辑器（官方机制，见 reconfigureEditorExtensions）
    this.editorExtensions = createEditorExtensions(this);
    this.registerEditorExtension(this.editorExtensions);
    // Editors may already be open at enable time: registerEditorExtension does not reconfigure existing editors
    // automatically, so reconfigure once explicitly via the official channel - without this step the extensions
    // have no effect on surviving editors
    // enable 时可能有已开编辑器：registerEditorExtension 不会自动重配既有编辑器，
    // 故走官方通道显式重配一次；
    // 缺这一步，扩展对存活编辑器不生效
    this.app.workspace.updateOptions();
    // Dual editor-suggest instances - title completion guards against splits (parent-chain
    // aware), status completion lowers the barrier (vocabulary and derivation share one source). Scope/weekly-note
    // gates live in the suggest logic; non-weekly-note files act as if the suggesters do not exist
    // 编辑器补全双实例——标题补全防分裂（父链感知）、状态词补全降门槛
    // （词表与推导同源）。作用域/周记的守卫条件写在 suggest 逻辑里，非周记文件等于不存在
    this.registerEditorSuggest(new TitleSuggest(this.app));
    this.registerEditorSuggest(new StatusSuggest(this.app));
    // Reading-mode heading-level indent: rendered h3~h6 of in-scope weekly notes get indent classes (@since 0.9.7).
    // 1em per level compensates the visual gap of the hidden ### prefix (baseline h3 = pl-rind-0 zero indent, so the
    // visual stepping is consistent on both sides). The gate lives in the logic: out of scope / non-weekly-note
    // file name -> return directly, as if the processor did not exist
    // 阅读态标题层级缩进：作用域内周记渲染结果 h3~h6 加缩进类（@since 0.9.7）。
    // 每级 1em 补偿 ### 前缀不显示的视觉差（基准 h3 = pl-rind-0 零缩进，两侧视觉步进自洽）。
    // 守卫条件写在逻辑里：
    // 作用域外 / 非周记文件名 → 直接返回，处理器等于不存在
    this.registerMarkdownPostProcessor((el, ctx) => {
      if (!isPathInScope(ctx.sourcePath, scopeDir())) return;
      if (!parseWeekFileName(weekNoteStem(ctx.sourcePath))) return;
      el.querySelectorAll<HTMLHeadingElement>("h3,h4,h5,h6").forEach((h) => {
        // Heading level digit "3"-"6" (parsed from the tag name's second character)
        // 标题级别数字 "3"-"6"（取自标签名的第二个字符）
        const level = parseInt(h.tagName[1], 10);
        h.addClass(`pl-rind-${level - 3}`);
      });
    });

    await ensurePrismLogDir(this.app);
    // Startup data-file self-check / first-run setup. The vault's in-memory file index is built
    // only after ALL plugins have finished onload, so it cannot be queried during onload; the
    // check runs in onLayoutReady instead (by then the index exists, so what it returns is the
    // truth). Failure does not block loading - the later vocabulary write-back
    // (processConfig -> ensureConfigFile) retries and notifies.
    // 启动数据文件自检 / 首启初始化。vault 内存文件清单在全部插件 onload 完成之后才建立，
    // 加载阶段查不到；故检查放在 onLayoutReady（界面就绪时清单必已建立，查得即真相）。
    // 失败不阻断加载——后续词表写回（processConfig → ensureConfigFile）会再次尝试并提示。
    this.app.workspace.onLayoutReady(() => {
      void this.runStartupSetup();
    });

    // Rebuild the ledger cache at startup (shared by multiple features; missing file = empty ledger, no throw; incremental refresh afterwards via vault events)
    // 启动重建台账缓存（多处共用，缺文件=空台账不抛错；之后 vault 事件增量刷新）
    void refreshLedgerSnapshot(this.app);
    // Startup safety net: external edits made while Obsidian was closed are checked once the workspace is ready
    // 启动兜底：Obsidian 关闭期间的外部修改在界面就绪后检查一次
    this.app.workspace.onLayoutReady(() => {
      this.scheduleLedgerValidation(ledgerPath(this.app));
    });

    // vault events -> 300ms throttled refresh; only changes inside the scope matter (the scope is configurable)
    // vault 事件 → 300ms 节流刷新；只关心作用域内的变化（作用域可配）
    const onChange = (file: TAbstractFile | string) => {
      const path = typeof file === "string" ? file : file.path;
      // Ledger change -> generation-based ledger cache rebuild (orphan decoration recomputes automatically; millisecond-scale, not throttled)
      // 台账变化 → 台账缓存代际重建（孤儿装饰自动重算；毫秒级、不经节流）
      if (isLedgerPath(path)) {
        const prevItems = getLedgerSnapshot().items;
        void refreshLedgerSnapshot(this.app);
        this.scheduleLedgerValidation(path, undefined, prevItems);
      }
      if (!isPathInScope(path, scopeDir())) return;
      this.scheduleRefresh();
    };
    this.registerEvent(this.app.vault.on("modify", onChange));
    this.registerEvent(this.app.vault.on("create", onChange));
    this.registerEvent(this.app.vault.on("delete", onChange));
    // In-editor validation: check the ledger content as it is typed (debounced; save cannot be intercepted)
    // 编辑器内校验：台账内容一改就检查（防抖；Obsidian 没有保存前钩子，拦不住保存）
    this.registerEvent(
      this.app.workspace.on("editor-change", (editor, info) => {
        const path = info.file?.path;
        if (path && isLedgerPath(path)) {
          this.scheduleLedgerValidation(path, editor.getValue());
        }
      }),
    );
    // Rename linkage: directory rename/move up/move down -> the scope setting follows automatically and persists;
    // a data file moved out of scope -> explicit warning (making "silent loss" explicit)
    // rename 联动：目录改名/上提/下沉 → 作用域配置自动跟随并落盘；
    // 数据文件被移出作用域 → 显式告警（把"静默丢失"显式化）
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      const before = scopeDir();
      const next = scopeAfterRename(oldPath, file.path, before);
      if (next) this.applyScopeDir(next, t("main.notice.scopeFollowRenamed", { next }));
      // After a rename, either path may be the ledger (rename/move into scope -> new path; move out ->
      // the old cache should be dropped),
      // so a hit on either rebuilds the cache (applyScopeDir already refreshes once internally on scope change; this
      // covers the pure file-rename case)
      // rename 后新旧路径都可能是台账（改名/移入作用域→新路径；移出→旧缓存应作废），
      // 任一命中即重建缓存（applyScopeDir 内部对作用域变化已刷一次，此处补纯文件改名情形）
      if (isLedgerPath(file.path) || isLedgerPath(oldPath)) {
        void refreshLedgerSnapshot(this.app);
      }
      // The check uses the post-rename current scope: moving the whole tree (data included) does not count as moved out, so no false alarm
      // 判定用换算后的当前作用域：整体搬家（连同数据）不算移出，不误报
      if (movedOutOfScope(oldPath, file.path, scopeDir())) {
        new Notice(
          t("main.notice.movedOutOfScope", { oldPath, scopeDir: scopeDir() }),
          0,
        );
      }
      if (isPathInScope(file.path, scopeDir()) || isPathInScope(oldPath, before)) {
        this.scheduleRefresh();
      }
    }));

    // Trigger wiring: opening/jumping into an in-scope weekly note -> run the
    // maintenance pass (runJournalMaintenance) after an 800ms debounce. Every active-leaf change re-evaluates the
    // target (switching again during the debounce re-evaluates the target file - under rapid switching only the last
    // target runs); after startup onLayoutReady checks once (if the restored session's active file is a weekly note,
    // one maintenance pass is added too). With the master switch off, the whole wiring short-circuits (inside
    // scheduleJournalMaintenance); the gate (scope + weekly-note file name) is re-checked inside the channel; repeated
    // activation of the same file relies on the "no change, zero write-back" idempotence fallback, no extra cooldown.
    // 触发接线：打开/跳入作用域内周记 → 800ms 防抖后跑维护
    // pass（runJournalMaintenance）。每次活动叶变化都重估目标（去抖期间再次切换则重估
    // 目标文件——连续切换只跑最后一个目标）；启动后 onLayoutReady 首查一次（恢复会话的
    // 活动文件若是周记也补一次维护）。总开关关闭整个接线短路（scheduleJournalMaintenance
    // 内）；守卫条件（作用域+周记文件名）在通道内再校；同一文件重复激活靠"无变化零写回"
    // 幂等兜底，不加额外冷却。
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        this.scheduleJournalMaintenance(this.fileOfLeaf(leaf));
      }),
    );
    this.app.workspace.onLayoutReady(() => {
      this.scheduleJournalMaintenance(this.app.workspace.getActiveFile());
    });

    // Due-date reminders: one scan at startup (after onLayoutReady) + hourly re-check (registerInterval, auto-cleared on unload)
    // 到期提醒：启动扫描一次（onLayoutReady 后）+ 每小时复查（registerInterval，卸载自动清理）
    this.remind = new RemindEngine(this);
    this.remind.start();
  }

  /**
   * Registers all 8 commands (re-entrant, idempotent): first removeCommand by COMMAND_IDS to clear old
   * registrations, then re-attach via addCommand. Language switching takes effect instantly =
   * command names take effect instantly - just re-run this method after setLocale; command IDs never change,
   * only display names do (hotkeys bind by id and are thus preserved).
   * removeCommand (an Obsidian API available since 1.7.2); minAppVersion is 1.8.7 because getLanguage
   * requires that version; on a never-registered id removeCommand is a harmless no-op (the first onload is
   * exactly that case).
   *
   * 注册全部 8 条命令（可重入、幂等）：先按 COMMAND_IDS removeCommand 清掉旧注册，
   * 再 addCommand 重挂。语言切换即时生效 = 命令名即时生效——setLocale 后重跑
   * 本方法即可；命令 ID 不变，变的只是显示名（热键按 id 绑定，随之保留）。
   * removeCommand（Obsidian 1.7.2 起提供）；minAppVersion 为 1.8.7——getLanguage 需要该版本；
   * 对未注册过的 id 调用是无害空操作（首次 onload 即此情形）。
   */
  private registerCommands(): void {
    for (const id of COMMAND_IDS) this.removeCommand(id);
    this.addCommand({
      id: "create-work-item",
      name: t("main.cmd.createWorkItem"),
      callback: () => {
        void (async () => {
          if (!(await this.ensureSetupForActiveUse())) return;
          await this.openCreateModal();
        })();
      },
    });
    this.addCommand({
      id: "open-gantt-view",
      name: t("main.cmd.openGanttView"),
      callback: () => void this.activateView(VIEW_TYPE_GANTT),
    });
    this.addCommand({
      id: "open-log-view",
      name: t("main.cmd.openLogView"),
      callback: () => void this.activateView(VIEW_TYPE_LOG),
    });
    this.addCommand({
      id: "open-report-view",
      name: t("main.cmd.openReportView"),
      callback: () => void this.activateView(VIEW_TYPE_REPORT),
    });

    // "Jump to today's section": ensure this week's weekly note and today's day heading exist (created if missing,
    // headings only); cursor = end of the day heading line (the degenerate case of rule 1). No content rows are
    // pre-inserted and no Enter is pressed on the user's behalf (a pre-inserted `- ` would have to be deleted
    // when unused, and an abandoned entry would leave an empty `- ` behind).
    // Available from the command palette; no default hotkey (users can bind one in Obsidian's hotkey settings).
    // 跳到今天小节：确保本周周记与今日日标题存在（缺则建，只补标题），
    // 光标 = 日标题行末（规则①的退化情形）。
    // 不预插内容行、不代按回车
    // （预插的 `- ` 不用还得删；临时不写则会残留一个空 `- `）。
    // 通过命令面板调用，不设默认热键（用户可在 Obsidian 热键设置里自行绑定）。
    this.addCommand({
      id: "jump-to-today-section",
      name: t("main.cmd.jumpToTodaySection"),
      callback: () => {
        void (async () => {
          if (!(await this.ensureSetupForActiveUse())) return;
          const ref = await openTodaySection(this.app);
          await openAtLine(this.app, ref.path, ref.line, ref.ch);
          // Landing flash: after the jump completes, the target line highlights and fades over 1 second
          // 落点闪烁：跳转完成后目标行高亮 1 秒淡出
          flashLine(this.app, ref.path, ref.line);
        })();
      },
    });

    // "Register heading to ledger": available when the cursor sits on a ###~###### work-item
    // heading line (the gate lights the command with the same logic as checking: the editor's file is in scope +
    // is a weekly-note file name + the cursor line matches a heading).
    // Confirmation-based - reviewed in a dialog before committing; after registration the weekly-note line is
    // untouched (the ledger is the registration target; weekly notes are pure logs).
    // 登记标题到台账：光标停在 ###~###### 工作项标题行时可用
    // （gate 与 checking 用同一判定逻辑判亮灯：编辑器文件在作用域内 + 是周记文件名 + 光标行命中标题）。
    // 确认制——弹窗过目再落账；登记后周记那行一字不动（台账才是登记目标，周记是纯日志）。
    this.addCommand({
      id: "register-heading-to-ledger",
      name: t("main.cmd.registerHeadingToLedger"),
      editorCheckCallback: (checking, editor, ctx) => {
        // Both MarkdownView | MarkdownFileInfo have a file field; in TS MarkdownFileInfo.file is nullable, hence the null check
        // MarkdownView | MarkdownFileInfo 都有 file 字段；TS 上 MarkdownFileInfo.file 可空，判空
        const file = ctx.file;
        if (!file) return false;
        if (!isPathInScope(file.path, scopeDir())) return false;
        if (!parseWeekFileName(weekNoteStem(file.path))) return false;
        const line = editor.getLine(editor.getCursor("head").line);
        // Heading text must be non-empty (bare hashes with nothing after `### ` do not count)
        // 标题文本非空（`### ` 后无字的裸井号不算）
        if (!/^(#{3,6})\s+(.+)$/.test(line)) return false;
        if (checking) return true;
        void (async () => {
          if (!(await this.ensureSetupForActiveUse())) return;
          await this.registerHeadingFromEditor(editor, file);
        })();
      },
    });

    // Explicit cleanup: the command-palette "clean up empty heading shells in the current
    // weekly note". Exemption rules are exactly the automatic pass's (same-source findBareShells + the same
    // row-insertion grace, never two sets of behavior), silent execution
    // (no Notice even when 0 items are deleted); unconstrained by the three switches - an explicit call IS explicit
    // intent. If the active file is not an in-scope weekly note -> Notice and abort.
    // 显式清理：命令面板「清理当前周记空标题壳」。豁免口径与
    // 自动 pass 完全一致（同源 findBareShells + 同款补行宽限，不留两套行为），静默执行
    // （删除 0 项也不弹 Notice）；不受三开关约束——显式调用即明确意图。活动文件不是
    // 作用域内周记 → Notice 提示并中止。
    this.addCommand({
      id: "cleanup-current-journal",
      name: t("main.cmd.cleanupCurrentJournal"),
      callback: () => {
        void (async () => {
          if (!(await this.ensureSetupForActiveUse())) return;
          const file = this.app.workspace.getActiveFile();
          if (!file || !isScopedWeekNotePath(file.path)) {
            new Notice(t("main.notice.cleanupNotJournal"));
            return;
          }
          try {
            // Silent: zero Notice on the success path
            // 静默：成功路径零 Notice
            await cleanupJournalShells(this.app, file.path);
          } catch (e) {
            // Error-code wiring: ModelError picks localized copy by code, other errors pass their message through verbatim
            // 错误码接线：ModelError 按 code 取本地化文案，其余错误原样透传 message
            new Notice(t("main.notice.cleanupFailed", { msg: modelErrorText(e) }));
          }
        })();
      },
    });

    // Explicit ledger outline-number correction: reorder rows to canonical DFS when needed, then
    // rewrite stale numbers; ambiguous issues are reported, never guessed.
    // 显式校正台账层级编号：需要时按规范 DFS 重排，再重写过期编号；歧义问题只报告、不猜。
    this.addCommand({
      id: "correct-ledger-numbers",
      name: t("main.cmd.correctLedgerNumbers"),
      callback: () => {
        void (async () => {
          if (!(await this.ensureSetupForActiveUse())) return;
          try {
            const r = await ledgerCorrectNumbers(this.app);
            const errors = r.issues.filter(
              (i) => i.severity === "error" || i.code === "outlineOrder",
            );
            if (errors.length) {
              new Notice(
                t("main.notice.ledgerCorrectFailed", {
                  msg: errors.map((i) => ledgerIssueText(i)).join("\n"),
                }),
              );
            } else if (r.changed) {
              new Notice(t("main.notice.ledgerCorrected"));
            } else {
              new Notice(t("main.notice.ledgerCorrectNone"));
            }
          } catch (e) {
            new Notice(
              t("main.notice.ledgerCorrectFailed", { msg: modelErrorText(e) }),
            );
          }
        })();
      },
    });

    // Welcome/setup guide re-entry: the first-run dialog is automatic; this command lets users
    // reopen the usage introduction later (guide mode shows the current data files).
    // 欢迎/初始化向导重入：首启弹窗自动出现；本命令供之后重看用法介绍
    // （向导模式显示当前数据文件）。
    this.addCommand({
      id: "open-setup-guide",
      name: t("main.cmd.openSetupGuide"),
      callback: () => this.openSetupGuide(),
    });
  }

  /**
   * Presence of the ledger/config data files (either language's name) under the current scope.
   * Called after the vault index is ready (onLayoutReady); a directory alone does not count.
   *
   * 当前作用域下台账/配置数据文件的存在性（两种语言名都算）。
   * 在 vault 清单就绪后调用（onLayoutReady）；只有目录不算。
   */
  private dataFilePresence(): { ledger: boolean; config: boolean } {
    const dir = scopeDir();
    const exists = (name: string) =>
      this.app.vault.getAbstractFileByPath(`${dir}/${name}`) instanceof TFile;
    return {
      ledger: exists(DATA_FILE_NAMES.ledger.en) || exists(DATA_FILE_NAMES.ledger.zh),
      config: exists(DATA_FILE_NAMES.config.en) || exists(DATA_FILE_NAMES.config.zh),
    };
  }

  /**
   * Startup data-file self-check + first-run setup:
   * - old user (any data file exists, flag missing) -> mark completed silently, ensure config;
   * - fresh install (no data file, flag false) -> a non-blocking Notice only; the wizard opens on
   *   the Notice action or the first active use of a data surface, never on its own;
   * - completed -> ensure config only (same as before).
   *
   * 启动数据文件自检 + 首启初始化：
   * - 老用户（已有任一数据文件、标记缺失）→ 静默标记完成，确保配置文件；
   * - 全新安装（无数据文件、标记 false）→ 只发一条不抢焦点的 Notice：向导由 Notice 按钮
   *   或首次主动使用数据功能时打开，启动本身不再弹窗；
   * - 已完成 → 只确保配置文件（同原行为）。
   */
  private async runStartupSetup(): Promise<void> {
    if (!this.settings.setupCompleted) {
      if (!this.needsFirstRunSetup()) {
        // Existing data surface: never prompt, never rename/convert; record the migration once.
        // 已有数据面：不弹窗、不改名/不转换；只记录一次迁移完成。
        this.settings.setupCompleted = true;
        await this.saveSettings();
      } else {
        this.showSetupNotice();
        return;
      }
    }
    await this.ensureConfigWithNotice();
  }

  /**
   * True while setup has not been completed and neither data file exists - the only state in
   * which the first-run wizard may be offered.
   *
   * 初始化尚未完成、且两个数据文件都不存在时为真——只有此状态才提供首启向导。
   */
  private needsFirstRunSetup(): boolean {
    return shouldShowFirstRunSetup(this.settings.setupCompleted, this.dataFilePresence());
  }

  /**
   * Non-blocking startup hint (no focus steal, auto-dismisses): a Notice with a button that
   * opens the wizard. Dismissing the wizard afterwards cancels setup; nothing is created until
   * "Get started".
   *
   * 启动时不抢焦点、会自动消失的提示：Notice 带一个打开向导的按钮。之后关闭向导 = 取消初始化，
   * 未点「开始使用」前不创建任何文件。
   */
  private showSetupNotice(): void {
    const notice = new Notice(t("setup.notice.later"), 15000);
    const open = notice.messageEl.createEl("button", {
      text: t("setup.guide.open"),
      cls: "pl-setup-notice-btn",
    });
    open.addEventListener("click", () => {
      notice.hide();
      void this.openSetupWizard();
    });
  }

  /**
   * Opens the first-run wizard; resolves true only when the user presses "Get started". Closing
   * the dialog (X / Esc / outside click) is a cancel: no file is created, setupCompleted stays
   * false, and the next active use offers the wizard again. A second trigger while the dialog is
   * already up aborts like a cancel (no stacked modals).
   *
   * 打开首启向导；仅当用户点「开始使用」完成初始化时返回 true。关闭弹窗（X / Esc / 点外部）
   * = 取消：不创建文件、setupCompleted 保持 false，下次主动使用数据功能时再次提供向导。
   * 弹窗已开时的重复触发与取消同效（不叠弹窗）。
   */
  private async openSetupWizard(): Promise<boolean> {
    if (this.setupWizardOpen) return false;
    if (!this.needsFirstRunSetup()) {
      // Data appeared in the meantime (e.g. created outside the plugin): treat as an old user.
      // 期间出现了数据文件（如插件外创建）：按老用户处理。
      if (!this.settings.setupCompleted) {
        this.settings.setupCompleted = true;
        await this.saveSettings();
      }
      await this.ensureConfigWithNotice();
      return true;
    }
    this.setupWizardOpen = true;
    try {
      const uiLocale = resolveUiLocale(this.settings.interfaceLanguage);
      const result = await openSetupModal(this.app, {
        mode: "setup",
        initialLanguage: defaultSetupLanguage(uiLocale),
        uiScale: uiScaleRatio(this.settings.uiScale),
      });
      if (!result) return false;
      await this.applySetupResult(result);
      return true;
    } finally {
      this.setupWizardOpen = false;
    }
  }

  /**
   * Gate for commands that need the data surface: on a fresh install the wizard is offered first
   * and the command continues only after the user finishes setup (a cancel aborts the command).
   *
   * 数据功能入口的闸门：全新安装先提供向导，用户完成初始化后命令才继续（取消则命令中止）。
   */
  private async ensureSetupForActiveUse(): Promise<boolean> {
    if (this.settings.setupCompleted) return true;
    if (!this.needsFirstRunSetup()) {
      this.settings.setupCompleted = true;
      await this.saveSettings();
      await this.ensureConfigWithNotice();
      return true;
    }
    return this.openSetupWizard();
  }

  /**
   * Applies the first-run choice: persist language, mark setup completed, create config + ledger.
   * File-creation failures surface as a Notice but do not undo the language choice (the ensure
   * channels retry later).
   *
   * 落定首启选择：保存语言、标记完成、创建配置 + 台账。
   * 文件创建失败只提示、不回滚语言选择（ensure 通道之后会重试）。
   */
  private async applySetupResult(result: SetupModalResult): Promise<void> {
    this.settings.dataFileLanguage = result.language;
    setDataFileLanguage(result.language);
    this.settings.setupCompleted = true;
    await this.saveSettings();
    try {
      const config = await ensureConfigFile(this.app);
      const ledger = await ensureLedgerFile(this.app);
      await refreshLedgerSnapshot(this.app);
      this.scheduleRefresh();
      new Notice(
        t("setup.notice.done", {
          ledger: ledger.name,
          config: config.name,
          scope: this.settings.scopeDir,
        }),
      );
    } catch (e) {
      new Notice(t("setup.notice.failed", { msg: modelErrorText(e) }));
      return;
    }
    if (result.openGantt) await this.activateView(VIEW_TYPE_GANTT);
  }

  /**
   * Ensures the config file at startup and surfaces a localized Notice on failure (the original
   * onLayoutReady self-check wiring, extracted for the setup branches).
   *
   * 启动时确保配置文件存在，失败弹本地化提示（原 onLayoutReady 自检接线，抽出供
   * 首启分支复用）。
   */
  private async ensureConfigWithNotice(): Promise<void> {
    try {
      await ensureConfigFile(this.app);
    } catch (e) {
      // Error-code wiring: ModelError picks localized copy by code, other errors pass their message through verbatim.
      // {name} = the config file name actually being operated on: the configPath-resolved path minus the directory
      // (resolution includes legacy fallback - when config is en but the index only holds 配置.md, the notice names
      // 配置.md), so the string entry never hard-codes a file name
      // 错误码接线：ModelError 按 code 取本地化文案，其余错误原样透传 message。
      // {name} = 实际操作的配置文件名：configPath 解析出的路径去目录（解析含 legacy 回落
      // ——配置 en 而清单里只有 配置.md 时，提示的就是 配置.md），词条不写死文件名
      const cfgPath = configPath(this.app);
      new Notice(
        t("main.notice.configInitFailed", {
          name: cfgPath.slice(cfgPath.lastIndexOf("/") + 1),
          msg: modelErrorText(e),
        }),
      );
    }
  }

  /**
   * Manual re-entry to the welcome guide (command palette / settings button):
   * uses setup mode when the data surface has not been initialized yet, otherwise guide mode
   * (usage introduction + current files; no language switch).
   *
   * 手动重开欢迎向导（命令面板 / 设置页按钮）：
   * 数据面尚未初始化时走 setup 模式，否则走 guide 模式
   * （用法介绍 + 当前文件；不改语言）。
   */
  openSetupGuide(): void {
    if (this.needsFirstRunSetup()) {
      // Explicit re-entry on an uninitialized vault: same wizard, still commit-only.
      // 未初始化库的显式重入：同一个向导，仍然只有「开始使用」才落定。
      void this.openSetupWizard();
      return;
    }
    // Show the actually resolved names (per-file legacy fallback), not just the setting -
    // in a vault with 台账.md + a setting of en, the guide must not claim Ledger.md.
    // 显示实际解析出的文件名（逐文件 legacy 回落），而不是只看设置——
    // 有 台账.md 而设置为 en 的库里，向导不能写成 Ledger.md。
    const fileName = (p: string) => p.slice(p.lastIndexOf("/") + 1);
    void openSetupModal(this.app, {
      mode: "guide",
      initialLanguage: this.settings.dataFileLanguage,
      uiScale: uiScaleRatio(this.settings.uiScale),
      guideFiles: {
        ledger: fileName(ledgerPath(this.app)),
        config: fileName(configPath(this.app)),
      },
    }).then((result) => {
      if (result?.openGantt) void this.activateView(VIEW_TYPE_GANTT);
    });
  }

  onunload(): void {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    if (this.maintenanceTimer !== null) window.clearTimeout(this.maintenanceTimer);
    if (this.ledgerValidationTimer !== null) window.clearTimeout(this.ledgerValidationTimer);
  }

  /**
   * The markdown file associated with the active leaf (file-less views -> null - activating the Gantt/log views etc. does not count as "opening a weekly note")
   *
   * 活动叶关联的 markdown 文件（无文件视图 → null——甘特/日志等视图激活不算"打开周记"）
   */
  private fileOfLeaf(leaf: WorkspaceLeaf | null): TFile | null {
    const f = (leaf?.view as { file?: TFile | null } | undefined)?.file;
    return f instanceof TFile ? f : null;
  }

  /**
   * Maintenance-pass debounce scheduling: the 800ms debounce is armed only when the target is an
   * in-scope weekly note (otherwise the pending timer is cancelled - activating a non-weekly-note file re-evaluates the
   * target to "none"); with the master switch off the whole wiring short-circuits;
   * the gate (scope + weekly-note file name) is re-checked inside the channel (the scope/switches may have changed
   * during the debounce).
   *
   * 维护 pass 防抖调度：目标是作用域内周记才武装 800ms 防抖
   * （否则取消在途计时——非周记文件激活等于目标重估为"无"）；总开关关闭整个接线短路；
   * gate（作用域 + 周记文件名）在通道内再校（防抖期间作用域/开关可能已变更）。
   */
  private scheduleJournalMaintenance(file: TFile | null): void {
    if (this.maintenanceTimer !== null) {
      window.clearTimeout(this.maintenanceTimer);
      this.maintenanceTimer = null;
    }
    // Master switch off: the whole wiring short-circuits
    // 总开关关闭：整个接线短路
    if (!this.settings.journalMaintenance) return;
    if (!file || !isScopedWeekNotePath(file.path)) return;
    this.maintenanceTimer = window.setTimeout(() => {
      this.maintenanceTimer = null;
      if (!this.settings.journalMaintenance) return;
      void runJournalMaintenance(this.app, file.path);
    }, JOURNAL_MAINTENANCE_DEBOUNCE_MS);
  }

  /**
   * Create a work item: parent dropdown options = all existing ledger work items (by path)
   *
   * 新建工作项：父项下拉选项 = 台账现有全部工作项（按路径）
   */
  async openCreateModal(): Promise<void> {
    const world = await readWorld(this.app);
    const parentOptions: ParentOption[] = world.items.map((i) => ({
      path: i.parentPath.concat(i.title),
      outline: i.outline,
    }));
    // The modal's font size is governed the same way: pass the same scaling convention as the three views (uiScale.ts)
    // 弹窗字号并入治理：传入与三视图相同的缩放口径（uiScale.ts）
    new WorkItemModal(
      this.app,
      null,
      parentOptions,
      null,
      () => this.refreshAll(),
      uiScaleRatio(this.settings.uiScale),
    ).open();
  }

  /**
   * Edit a work item (entered by clicking a row title in the Gantt): prefills the item's declared fields, with inherited values as placeholder hints
   *
   * 编辑工作项（甘特图点行标题进入）：预填本项声明字段，继承值作占位提示
   */
  async openEditModal(row: GanttRow): Promise<void> {
    const f = row.fields;
    const world = await readWorld(this.app);
    const fromPath = row.path;
    const fromKey = pathKey(fromPath);
    const startsWithFrom = (p: string[]): boolean =>
      p.length >= fromPath.length && pathKey(p.slice(0, fromPath.length)) === fromKey;
    // Subtree height bounds the reachable parent depth (moving a deep subtree under a deep parent can exceed the cap)
    // 子树高度决定可选的父项深度上限（深子树挂到深父项下可能超限）
    let height = 0;
    for (const it of world.items) {
      const p = it.parentPath.concat(it.title);
      if (startsWithFrom(p)) height = Math.max(height, p.length - fromPath.length);
    }
    const parentOptions: ParentOption[] = world.items
      .filter((it) => {
        const p = it.parentPath.concat(it.title);
        // Exclude the item itself and its descendants (cycle), and targets that would exceed the depth cap
        // 排除自身与后代（成环），以及会超过层级上限的目标
        return !startsWithFrom(p) && p.length + 1 + height <= LEDGER_MAX_LEVEL;
      })
      .map((it) => ({ path: it.parentPath.concat(it.title), outline: it.outline }));
    new WorkItemModal(
      this.app,
      {
        path: row.path,
        title: row.title,
        project: f.project ?? "",
        rolesText: (f.roles ?? []).join(","),
        type: f.type ?? "",
        planStart: f.planStartDay !== undefined ? dayToString(f.planStartDay) : "",
        planEnd: f.planEndDay !== undefined ? dayToString(f.planEndDay) : "",
      },
      parentOptions,
      { project: row.project, roles: row.roles, type: row.type },
      () => this.refreshAll(),
      uiScaleRatio(this.settings.uiScale),
      undefined,
      (from, to) => this.expectReparent(from, to),
    ).open();
  }

  /**
   * Register an intentional parent change so the ledger validation pass suppresses the
   * "parent changed, history may be unlinked" warning for it (the weekly-note migration follows the write).
   *
   * 登记一次有意的父级变化：台账校验 pass 对该次变化抑制「父级变化、历史可能失联」警告
   * （周记迁移在写入之后立即执行）。
   */
  private expectReparent(fromPath: string[], newParentPath: string[]): void {
    const title = fromPath[fromPath.length - 1] ?? "";
    this.expectedReparents.push({
      fromKey: pathKey(fromPath),
      toKey: pathKey(newParentPath.concat(title)),
      at: Date.now(),
    });
  }

  /**
   * Gantt row action: one click marks the item done (writes today's `完成` / `done` content line
   * under it in the current week's note) or reopens it (`重开` / `reopen`, a plain record that
   * deriveStatus pushes back to in-progress). The weekly-note write goes through the same
   * combined-write channel as the Gantt cell click; the vault event refreshes the three views,
   * and scheduleRefresh keeps the status badge in step. Duplicate clicks are deduped by the data
   * layer (same line already at the cursor).
   *
   * 甘特行操作：一键标记完成（把今天的 `完成` / `done` 内容行写到本周周记的本项下），
   * 或重开（`重开` / `reopen`，普通记录，deriveStatus 推回进行中）。周记写入复用甘特
   * 日格点击的组合写通道；vault 事件刷新三视图，scheduleRefresh 同步状态徽标。
   * 连点由数据层去重（光标行已有同文）。
   */
  async toggleItemDone(row: GanttRow): Promise<void> {
    const done = row.status !== "已完成";
    const today = parseDay(todayString());
    const monday = weekStartDay(today);
    const en = getLocale() === "en";
    const marker = done ? (en ? "done" : "完成") : en ? "reopen" : "重开";
    try {
      await appendDayEntryLine(this.app, monday, today, row.path, `- ${marker}`);
      new Notice(
        t(done ? "gantt.notice.markedDone" : "gantt.notice.reopened", { title: row.title }),
      );
      this.scheduleRefresh();
    } catch (e) {
      new Notice(t("gantt.notice.statusWriteFailed", { msg: modelErrorText(e) }));
    }
  }

  /**
   * Executor: cursor heading line -> ledger registration dialog (confirmation-based, reviewed in the dialog
   * before committing).
   * Parent-chain prefill convention (implementation assumption): prefill only if the chain's pathKey hits the ledger
   * key set, otherwise prefill the title only and leave the parent at the default top level - ledgerCreate requires
   * the parent to exist, and prefilling an orphan chain would fail on save with "找不到父项"; better to let the user
   * pick in the dialog. The key set comes from getLedgerSnapshot() (ledger changes are refreshed automatically),
   * and after a successful registration the ledger key set updates automatically via the vault event
   * wiring -> the decoration underline disappears on its own (discover-then-handle loop); the weekly-note line is
   * untouched (the ledger is the registration target).
   *
   * 执行体：光标标题行 → 台账登记弹窗（确认制，弹窗过目再落账）。
   * 预填父链口径：父链 pathKey 命中台账键集合才预填，否则只预填标题、
   * 父项留默认顶级——ledgerCreate 要求父项必须存在，孤儿父链预填会在保存时报
   * "找不到父项"，不如让用户在弹窗里选。键集合取 getLedgerSnapshot()（台账变化自动刷新），
   * 登记成功后台账键集合经 vault 事件接线自动更新 →
   * 装饰下划线自动消失（发现-处置闭环）；周记那行一字不动（台账才是登记目标）。
   */
  private async registerHeadingFromEditor(editor: Editor, file: TFile): Promise<void> {
    // The gate has passed, so this is never null
    // gate 已过，必非 null
    const monday = parseWeekFileName(weekNoteStem(file.path))![0];
    const cursorLine = editor.getCursor("head").line;
    const lines = editor.getValue().split(/\r\n?|\n/);
    const heads = scanJournalHeads(lines, monday);
    const headCtx = headingParentContext(heads, cursorLine);
    if (!headCtx) {
      // Theoretically unreachable (the gate has passed) - fallback for malformed structures such as a heading before the first day heading
      // 理论不可达（gate 已过）——标题不在首个日标题之后等畸形结构时的兜底
      new Notice(t("main.notice.registerNoParentContext"));
      return;
    }
    const lineText = lines[cursorLine] ?? "";
    const title = (/^(#{3,6})\s+(.+)$/.exec(lineText)?.[2] ?? "").trim();
    // Same regex as the gate, so in practice unreachable (defensive fallback)
    // 与 gate 同正则，实际不可达（防御性兜底）
    if (!title) return;
    // Parent dropdown options = all existing ledger work items (same mapping as openCreateModal)
    // 父项下拉选项 = 台账现有全部工作项（与 openCreateModal 同映射）
    const world = await readWorld(this.app);
    const parentOptions: ParentOption[] = world.items.map((i) => ({
      path: i.parentPath.concat(i.title),
      outline: i.outline,
    }));
    // Prefill: title = the heading line's text; the parent chain prefills only if its pathKey is already in the ledger key set (otherwise left at the default top level)
    // 预填：标题 = 标题行文本；父链仅当其 pathKey 已在台账键集合中才预填（否则留默认顶级）
    const parentKnown = getLedgerSnapshot().keys.has(pathKey(headCtx.parentPath));
    new WorkItemModal(
      this.app,
      null,
      parentOptions,
      null,
      () => this.refreshAll(),
      uiScaleRatio(this.settings.uiScale),
      { title, parentPath: parentKnown ? headCtx.parentPath : [] },
    ).open();
  }

  /**
   * Debounced ledger validation (in-editor text wins; otherwise read the current disk content). The
   * previous snapshot is captured at schedule time so a parent-chain change can still be warned
   * about after the cache refresh.
   *
   * 台账校验防抖（编辑器内文本优先；否则读当前磁盘内容）。调度时先抓住上一版快照，
   * 这样缓存刷新后仍能提示父链变化。
   */
  private scheduleLedgerValidation(
    path: string,
    text?: string,
    prevItems: LedgerItem[] = getLedgerSnapshot().items,
  ): void {
    this.pendingLedgerValidation = { path, text, prevItems };
    if (this.ledgerValidationTimer !== null) window.clearTimeout(this.ledgerValidationTimer);
    this.ledgerValidationTimer = window.setTimeout(() => {
      this.ledgerValidationTimer = null;
      const pending = this.pendingLedgerValidation;
      this.pendingLedgerValidation = null;
      if (pending) void this.validateLedger(pending.path, pending.text, pending.prevItems);
    }, LEDGER_VALIDATION_DEBOUNCE_MS);
  }

  private async validateLedger(
    path: string,
    text: string | undefined,
    prevItems: LedgerItem[],
  ): Promise<void> {
    let content = text;
    if (content === undefined) {
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) return;
      try {
        content = await this.app.vault.cachedRead(file);
      } catch {
        return;
      }
    }
    const detailed = parseLedgerDetailed(path, content);
    const issues = [...detailed.issues];
    // Best-effort parent-change warning: same title with exactly one previous parent whose path changed
    // 改父级提示（best-effort）：同名标题上一版只有一个父链、且新父链不同
    const prevByTitle = new Map<string, LedgerItem[]>();
    for (const it of prevItems) {
      const arr = prevByTitle.get(it.title);
      if (arr) arr.push(it);
      else prevByTitle.set(it.title, [it]);
    }
    for (const it of detailed.items) {
      const prev = prevByTitle.get(it.title);
      if (!prev || prev.length !== 1) continue;
      if (pathKey(prev[0].parentPath) !== pathKey(it.parentPath)) {
        issues.push({
          code: "outlineReparent",
          severity: "warning",
          title: it.title,
          oldParentPath: prev[0].parentPath,
          newParentPath: it.parentPath,
        });
      }
    }
    // Intentional parent changes migrate the weekly notes right after the ledger write: suppress the
    // one-shot "history may be unlinked" warning for exactly that transition (entries expire).
    // 有意改上级会在台账写入后立即迁移周记：只对这一条转变抑制一次「历史可能失联」提示（过期作废）。
    const now = Date.now();
    this.expectedReparents = this.expectedReparents.filter((e) => now - e.at < 15_000);
    const filtered = issues.filter((issue) => {
      if (issue.code !== "outlineReparent") return true;
      const title = issue.title ?? "";
      const oldKey = pathKey((issue.oldParentPath ?? []).concat(title));
      const newKey = pathKey((issue.newParentPath ?? []).concat(title));
      const at = this.expectedReparents.findIndex(
        (e) => e.fromKey === oldKey && e.toKey === newKey,
      );
      if (at < 0) return true;
      this.expectedReparents.splice(at, 1);
      return false;
    });
    this.showLedgerIssues(filtered);
  }

  /**
   * One deduped Notice per issue set; resets when the ledger is clean. Only the first three issues
   * are listed (the correction command handles the fixable ones).
   *
   * 同一批问题只弹一次 Notice；台账干净时重置签名。只列前三条（可修复项交给校正命令）。
   */
  private showLedgerIssues(issues: LedgerIssue[]): void {
    if (issues.length === 0) {
      this.ledgerIssueSignature = "";
      return;
    }
    const signature = issues
      .map(
        (i) =>
          `${i.code}\u001f${i.line ?? ""}\u001f${i.outline ?? ""}\u001f${i.expected ?? ""}\u001f` +
          `${i.title ?? ""}\u001f${(i.oldParentPath ?? []).join("/")}\u001f${(i.newParentPath ?? []).join("/")}`,
      )
      .sort()
      .join("\u001e");
    if (signature === this.ledgerIssueSignature) return;
    this.ledgerIssueSignature = signature;
    const head = issues.slice(0, 3).map((i) => ledgerIssueText(i)).join("\n");
    const more =
      issues.length > 3
        ? t("main.notice.ledgerIssuesMore", { count: issues.length - 3 })
        : "";
    const hint = t("main.notice.ledgerIssuesHint", {
      command: t("main.cmd.correctLedgerNumbers"),
    });
    new Notice(t("main.notice.ledgerIssues", { issues: `${head}${more}` }) + hint, 12000);
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.refreshAll();
      // After ledger/weekly-note changes, the reminder badge re-checks too (anti-nagging guarantees no repeated Notices)
      // 台账/周记变化后提醒徽标随之复查（防骚扰保证不会重复弹 Notice）
      void this.remind?.scan();
    }, 300);
  }

  /**
   * Refresh all three views (called after vault changes are throttled, and after the settings tab changes global display preferences)
   *
   * 刷新全部三视图（vault 变化节流后、以及设置页改全局展示偏好后调用）
   */
  refreshAll(): void {
    const refresh = (type: string) => {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        const view = leaf.view;
        const refreshable = view as unknown as { refresh?: () => void };
        if (typeof refreshable.refresh === "function") {
          refreshable.refresh();
        }
      }
    };
    refresh(VIEW_TYPE_GANTT);
    refresh(VIEW_TYPE_LOG);
    refresh(VIEW_TYPE_REPORT);
  }

  /**
   * Lets the settings tab refresh the Gantt after display preferences change (public: called across classes by the settings tab)
   *
   * 供设置页在改展示层偏好后刷新甘特图（public：设置页跨类调用）
   */
  refreshGantt(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_GANTT)) {
      const view = leaf.view as unknown as { refresh?: () => void };
      if (typeof view.refresh === "function") void view.refresh();
    }
  }

  /**
   * Persist settings (overrides Obsidian's Plugin.saveSettings semantics; the local typings do not declare that method)
   *
   * 持久化设置（覆盖 Obsidian Plugin.saveSettings 语义，本地 typings 未声明该方法）
   */
  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  /**
   * Update the scope directory (settings input or rename linkage), sync the data layer's single entry point
   * and persist; when the effective value changes, refresh the three views throttled (per-keystroke settings triggers
   * still produce only one refresh by the final value).
   * notice = the user-facing copy for the rename linkage; a missing directory is not created here - the first write
   * goes through ensureLedgerFile -> ensurePrismLogDir which creates it.
   *
   * 更新作用域目录（设置页输入或 rename 联动），同步数据层统一入口并落盘；
   * 生效值有变化时节流刷新三视图（设置页逐键触发也只按最终口径刷一次）。
   * notice = rename 联动时的用户提示文案；目录不存在不在此创建——首次写入时
   * ensureLedgerFile → ensurePrismLogDir 会补建。
   */
  applyScopeDir(raw: string, notice?: string): void {
    const next = normalizeScopeDir(raw);
    const changed = next !== this.settings.scopeDir || scopeDir() !== next;
    setScopeDir(next);
    if (this.settings.scopeDir !== next) {
      this.settings.scopeDir = next;
      void this.saveSettings();
    }
    if (notice) new Notice(t("main.notice.prefixWrapper", { notice }));
    // A scope change -> the ledger path changes with it, so the cache rebuilds on the new path immediately (shared by multiple features)
    // 作用域变化 → 台账路径随之变化，缓存立即按新路径重建（多处共用）
    if (changed) {
      void refreshLedgerSnapshot(this.app);
      this.scheduleRefresh();
    }
  }

  /**
   * Update the data file name language (called from the settings dropdown onChange):
   * normalize -> sync the data layer's single entry point -> persist only when the setting changed. When the effective
   * value changes, three places are **explicitly** updated in tow - the ledger cache (refreshLedgerSnapshot), the three
   * views (scheduleRefresh throttled refresh) and the settings tab itself (settingTab.display()). For the first two:
   * a switch may change the resolved ledger/config paths (when both file names coexist, the one matching this setting
   * wins), and the switch itself touches no file and has no vault event to rely on, so the cache and views must
   * actively follow here (same rationale as applyScopeDir). The settings tab: the 「角色词表」 section lower on the
   * same page loads once via configPath(app) during display() and has no self-refresh; without a rebuild it would keep
   * showing the previous config file's content - when two configs coexist, the vocabulary section must follow the
   * currently effective one;
   * the dropdown rebuilds this page in its own onChange, the same pattern as UI language switching. applyScopeDir
   * skips this step (per-keystroke text input - rebuilding the whole page on every keystroke is unacceptable); there
   * the vocabulary section keeps showing the previous config file's content until the next page rebuild.
   * No Notice (zero noise, same convention as UI language switching); no renaming of existing files, no data migration.
   *
   * 更新数据文件名语言（设置页下拉 onChange 调用）：规整 → 同步
   * 数据层统一入口 → 设置值有变才落盘。生效值有变化时**显式**跟随三处——台账缓存
   * （refreshLedgerSnapshot）、三视图（scheduleRefresh 节流刷新）与设置页本身
   * （settingTab.display()）。前两者：切换可能改变解析出的台账/配置路径（两种文件名并存时
   * 以本设置对应的为准），而切换本身不动任何文件、没有 vault 事件可依托，所以缓存与视图
   * 必须在这里主动跟随（applyScopeDir 同款理由）。设置页：同页下方的「角色词表」区只在
   * display() 时经 configPath(app) 加载一次、没有自刷新，不重建就会停留在上一份配置文件的
   * 内容上——两份配置并存时切换，词表区必须跟随当前生效的那份；
   * 下拉在自己的 onChange 里重建本页，与界面语言切换同一模式。applyScopeDir 不走这一步
   * （逐键触发的文本输入，每次击键重建整页不可接受；此时词表区会停留在上一份配置文件的内容上，直到页面下次重建）。
   * 不弹 Notice（零噪声，与界面语言切换同口径）；不给既有文件改名、不迁移数据。
   */
  applyDataFileLanguage(raw: string): void {
    const next = normalizeDataFileLanguage(raw);
    const changed = next !== this.settings.dataFileLanguage || dataFileLanguage() !== next;
    setDataFileLanguage(next);
    if (this.settings.dataFileLanguage !== next) {
      this.settings.dataFileLanguage = next;
      void this.saveSettings();
    }
    if (changed) {
      void refreshLedgerSnapshot(this.app);
      this.scheduleRefresh();
      // Settings-tab rebuild: the 「角色词表」 section below reloads from the newly resolved config file (see above)
      // 设置页重建：下方「角色词表」区按新解析出的配置文件重新加载（见上）
      this.refreshSettingsTab();
    }
  }

  /**
   * Re-scan reminders immediately (called after the settings tab changes the toggle/preset; the badge reflects it right away)
   *
   * 立即复查一次提醒（设置页开关/预案变更后调用，徽标随即反映）
   */
  rescanReminders(): Promise<void> {
    return this.remind ? this.remind.scan() : Promise.resolve();
  }

  /**
   * Reconfigure editor extensions immediately after the toggle flips (called by the settings tab).
   * Mechanism (official Obsidian, see registerEditorExtension's typings docs): after the mutable array passed at
   * registration changes, calling workspace.updateOptions() reconfigures all Markdown views from the new array -
   * the decoration plugins rebuild with it. A ViewPlugin reads settings lazily (no recomputation without a transaction
   * trigger), so this official reconfiguration channel is required instead of waiting for the user's next keystroke.
   *
   * 开关翻转后即时重配编辑器扩展（设置页调用）。
   * 机制（Obsidian 官方，见 registerEditorExtension 的 typings 文档）：注册时传入的
   * 可变数组内容变更后，调用 workspace.updateOptions() 会让全部 Markdown 视图按新
   * 数组重配置——装饰插件随之重建。ViewPlugin 读 settings 是惰性的（没有事务触发
   * 就不会重算），所以必须走这条官方重配通道，而不是等用户下一次击键。
   */
  reconfigureEditorExtensions(): void {
    if (!this.editorExtensions) return;
    // Rebuild the array contents in place (never reassign the member - Obsidian registered the array reference)
    // 原位重建数组内容（不能重新赋值成员——Obsidian 注册的是数组引用）
    this.editorExtensions.length = 0;
    this.editorExtensions.push(...createEditorExtensions(this));
    this.app.workspace.updateOptions();
  }

  /**
   * UI language switch chain (called from the settings language dropdown onChange):
   * setLocale (resolved via resolveUiLocale: manual overrides take effect directly, auto uses host detection) ->
   * registerCommands (command names take effect instantly) -> three-view redraw (after a language switch the open
   * three views are actively redrawn; Gantt sort mode skips content redraw while tab headers always follow) ->
   * ribbon tooltip sync ->
   * settings tab rebuild display() (the page holding the language option switches to the new language instantly).
   * Transient UI such as Notices/dialogs appears in the new language next time. Tab titles: getDisplayText() already
   * returns the new title after setLocale, but the host repaints tab headers only on layout events, so redrawOpenViews
   * triggers one through WorkspaceLeaf.updateHeader via duck-typing (not in the official typings, so its availability
   * is not covered by minAppVersion; skipped when the host lacks it or it throws).
   * No confirmation dialog, no Notice (zero-noise switching).
   *
   * 界面语言切换链路（设置页语言下拉 onChange 调用）：
   * setLocale（按 resolveUiLocale 解析，手动覆盖直接生效、auto 走宿主检测）→
   * registerCommands（命令名即时生效）→ 三视图重绘（切语言后主动重绘开着的三视图，
   * 甘特排序模式跳过内容重绘、标签头一律跟随）→ ribbon tooltip 同步 →
   * 设置页重建 display()（语言项所在页面
   * 即时换新语言）。
   * Notice/弹窗等瞬态 UI 下次出现即新语言。标签页标题：getDisplayText() 已随 setLocale
   * 返回新标题，但宿主只在布局事件时重画标签头，故由 redrawOpenViews 经
   * WorkspaceLeaf.updateHeader 的 duck-typing 触发一次（不在官方 typings，可用性不受
   * minAppVersion 保障；宿主没有或抛错即跳过）。
   * 不加确认弹窗、不加 Notice（零噪声切换）。
   */
  applyInterfaceLanguage(): void {
    setLocale(resolveUiLocale(this.settings.interfaceLanguage));
    this.registerCommands();
    this.redrawOpenViews();
    this.syncRibbonTooltip();
    // Settings-tab rebuild: open -> the whole page switches to the new language; closed -> just rebuilds the detached container (harmless, the framework re-calls display() when opened)
    // 设置页重建：打开中 → 整页换新语言；关闭中 → 只是重建游离容器（无害，打开时框架会重调 display()）
    this.refreshSettingsTab();
  }

  /**
   * Refresh the settings tab: update() on Obsidian 1.13+, display() on older hosts.
   *
   * 刷新设置页：Obsidian 1.13+ 用 update()，旧宿主用 display()。
   */
  private refreshSettingsTab(): void {
    const tab = this.settingTab;
    if (!tab) return;
    if (requireApiVersion("1.13.0")) {
      tab.update();
      return;
    }
    tab.display();
  }

  /**
   * Redraw on language switch: two steps for each open Gantt/log/report leaf -
   * (1) tab header follow (executed for all three leaf types, including those skipped by step (2)'s Gantt guard):
   * getDisplayText() already returns the new title after setLocale, but the host repaints tab headers only on layout
   * events (switching back to the tab does not refresh either), so this step triggers a repaint through
   * WorkspaceLeaf.updateHeader via duck-typing. The method is not in the official typings and has no @since, so its
   * availability is not covered by minAppVersion; if it is absent or throws, try/catch skips it and the header waits
   * for the host's next repaint.
   * (2) content redraw: call the public refresh() - the three views' render() rebuilds wholesale each time (toolbar,
   * filter controls, empty states, table headers, inline hints all draw their strings there), so one refresh swaps
   * everything to the new language.
   * Gantt guard (covers (2) only): leaves in sort mode skip the redraw - redrawing would wipe the drag state (drop
   * markers and the dragged row's DOM), and that leaf redraws on its own when it exits sort mode; (1) touches only tab
   * headers, never content, so a sorting leaf's title still switches language. (2)'s duck-typing matches refreshAll()
   * (background leaves may be unloaded DeferredViews; skipped when refresh is missing).
   * Scroll positions are not preserved. Serves language switching only - the vault-event path goes through
   * refreshAll().
   *
   * 切语言重绘：对开着的甘特/日志/周报三类 leaf 各做两步——
   * ① 标签头跟随（三类 leaf 一律执行，含被②的甘特守卫跳过的）：getDisplayText() 已随
   *    setLocale 返回新标题，但宿主只在布局事件时重画标签头（切回标签页也不刷），故本步
   *    经 WorkspaceLeaf.updateHeader 的 duck-typing 触发一次重画。该方法不在官方 typings、
   *    引不到 @since，可用性不受 minAppVersion 保障；宿主没有或调用抛错即由 try/catch
   *    跳过，标签头留待宿主下次重画。
   * ② 内容重绘：调 public refresh()——三视图的 render() 每次整体重建（工具栏、筛选控件、
   *    空态、表头、行内提示都在其中取词），一次 refresh 即全部换新语言。
   * 甘特守卫（只管②）：处于排序模式的 leaf 跳过重绘——重绘会冲掉拖拽态（落点标记与
   * 拖拽中的行 DOM），该 leaf 退出排序模式时自会重绘；①只动标签头不碰内容，排序中的
   * leaf 标题照样换语言。②的 duck-typing 同 refreshAll()（后台 leaf 可能是未装载的
   * DeferredView，无 refresh 即跳过）。
   * 不保持滚动位置。只服务切语言——vault 事件路径走
   * refreshAll()。
   */
  private redrawOpenViews(): void {
    for (const type of [VIEW_TYPE_GANTT, VIEW_TYPE_LOG, VIEW_TYPE_REPORT]) {
      for (const leaf of this.app.workspace.getLeavesOfType(type)) {
        // Tab header follow: getDisplayText() already returns the new title after setLocale, but the host repaints tab
        // headers only on layout events - trigger it once. WorkspaceLeaf.updateHeader is not in the official typings
        // (no @since): duck-typing + try/catch, skipped when the host lacks it or it throws
        // 标签头跟随：getDisplayText() 已随 setLocale 返回新标题，宿主只在布局事件时重画标签头——
        // 触发一次。WorkspaceLeaf.updateHeader 不在官方 typings（引不到 @since）：duck-typing +
        // try/catch，宿主没有或抛错即跳过
        const headerAware = leaf as unknown as { updateHeader?: () => void };
        if (typeof headerAware.updateHeader === "function") {
          try { headerAware.updateHeader(); } catch { /* Not in the official typings: absent or throwing is skipped, header redraw left to the host's next repaint; 不在官方 typings：缺失或抛错即跳过，标签头留待宿主下次重画 */ }
        }
        const view = leaf.view as unknown as {
          refresh?: () => void;
          isSortMode?: () => boolean;
        };
        if (typeof view.isSortMode === "function" && view.isSortMode()) continue;
        if (typeof view.refresh === "function") void view.refresh();
      }
    }
  }

  /**
   * Syncs the ribbon icon's tooltip to the current language (Obsidian renders the hover tip from aria-label; title is synced too)
   *
   * ribbon 图标 tooltip 同步为当前语言（Obsidian 以 aria-label 渲染悬浮提示；title 一并同步）
   */
  private syncRibbonTooltip(): void {
    if (!this.ribbonIconEl) return;
    const label = t("main.ribbon.gantt");
    this.ribbonIconEl.setAttribute("aria-label", label);
    this.ribbonIconEl.setAttribute("title", label);
  }

  /**
   * Open this plugin's settings tab (a light entry via the gear at a view's top-right; the original deep path "Settings -> Community plugins" is preserved)
   *
   * 打开本插件设置页（视图右上角齿轮浅入口；原「设置 → 第三方插件」深路径保留）
   */
  openSettings(): void {
    // app.setting is not in the official typings; minimal declaration following common community usage
    // app.setting 未进官方 typings，按社区通用用法最小声明
    const setting = (this.app as { setting?: { open(): void; openTabById(id: string): void } })
      .setting;
    if (!setting) {
      new Notice(t("main.notice.openSettingsFail"));
      return;
    }
    setting.open();
    setting.openTabById(this.manifest.id);
  }

  /**
   * Activate one of the three views (public: clicking the status-bar ⏰ badge opens the Gantt)
   *
   * 激活三视图之一（public：状态栏 ⏰ 徽标点击打开甘特图）
   */
  async activateView(type: string): Promise<void> {
    // Data-surface gate: a fresh install gets the wizard first; a cancel aborts the open.
    // 数据面闸门：全新安装先过向导；取消则不开视图。
    if (!(await this.ensureSetupForActiveUse())) return;
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(type);
    // When opening fresh, put it in a main-workspace tab: wide views like the Gantt do not work in the sidebar
    // 新开时放进主工作区标签页：甘特图等宽视图在侧边栏里不可用
    const leaf: WorkspaceLeaf = existing.length
      ? existing[0]
      : workspace.getLeaf("tab");
    await leaf.setViewState({ type, active: true });
    await workspace.revealLeaf(leaf);
  }
}

/**
 * Settings tab: presentation-layer preferences (swappable like a theme)
 *
 * 设置页：展示层偏好（像 theme 一样可换）
 */
class PrismLogSettingTab extends PluginSettingTab {
  private plugin: PrismLogPlugin;

  constructor(app: App, plugin: PrismLogPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  /**
   * Obsidian 1.13 declarative-settings bridge: return an empty list so every host version keeps
   * using display() (Obsidian only bypasses display() for a non-empty list). The full declarative
   * migration is tracked separately; this keeps pre-1.13 compatibility intact.
   *
   * 1.13 声明式设置桥接：返回空列表，所有宿主版本继续由 display() 渲染
   * （Obsidian 仅在列表非空时跳过 display()）。完整迁移另行排期，当前保持 1.13 以前兼容。
   */
  getSettingDefinitions(): SettingDefinitionItem[] {
    return [];
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    // In-plugin install help: condenses the README's install section so end users who never open the repo get guidance on the spot
    // 插件内安装帮助：压缩 README 安装节，让不打开仓库的最终用户也能就地拿到指导
    const help = containerEl.createDiv("pl-setting-help");
    help.createDiv({ text: t("main.setting.helpTitle"), cls: "pl-setting-help-title" });
    const helpList = help.createEl("ul");
    for (const line of [
      t("main.setting.helpLocalData"),
      t("main.setting.helpInstall"),
      t("main.setting.helpEnable"),
    ]) {
      helpList.createEl("li", { text: line });
    }
    // Welcome-guide re-entry: a visible entry for users who never open the command palette
    // (the automatic first-run dialog only appears on a fresh data surface).
    // 欢迎向导重入：不打开命令面板的用户也有可见入口
    // （自动首启弹窗只在数据面全新时出现）。
    help.createEl("button", { text: t("setup.guide.open"), cls: "pl-setting-guide-btn" })
      .addEventListener("click", () => this.plugin.openSetupGuide());
    // Scope directory: the root under which the plugin reads/writes data (changes take effect immediately, old-directory files are not migrated;
    // when the directory is renamed/moved, the rename linkage follows automatically - see vault.on("rename"))
    // 作用域目录：插件读写数据的根（改动即时生效、不迁移旧目录文件；
    // 目录被重命名/移动时由 rename 联动自动跟随——见 vault.on("rename")）
    new Setting(containerEl)
      .setName(t("main.setting.scopeDir.name"))
      .setDesc(t("main.setting.scopeDir.desc"))
      .addText((t) =>
        t
          .setPlaceholder(DEFAULT_SCOPE_DIR)
          .setValue(this.plugin.settings.scopeDir)
          .onChange((v) => this.plugin.applyScopeDir(v)),
      );
    // Data file name language. Placement: right after "scope directory" - both belong
    // to the "data storage" domain (the scope governs which directory holds the data; this option governs what the
    // ledger/config files inside it are called and which language's template is used when creating them); it is not
    // adjacent to "UI language" below because they belong to different domains (that one is a pure presentation
    // preference, never touching the data surface).
    // Option values = en/zh (matching DataFileLanguage); for the switch chain see applyDataFileLanguage -
    // no Notice; refreshes the ledger cache and the three views, and rebuilds this page (the 「角色词表」 section below
    // loads from the currently effective config file only during display(), so it must follow a switch when both
    // configs coexist)
    // 数据文件名语言。位置：紧随「作用域目录」——两者同属"数据
    // 存放"域（作用域管数据在哪个目录，本项管目录内台账/配置两文件叫什么名、新建时用什么
    // 语言的模板）；与下方「界面语言」分属不同域（那是纯展示层偏好，不碰数据面），故不相邻。
    // 选项值 = en/zh（与 DataFileLanguage 一致）；切换链路见 applyDataFileLanguage——
    // 不弹 Notice；刷台账缓存与三视图，并重建本页（下方「角色词表」区只在 display() 时按
    // 当前生效的配置文件加载，两份配置并存时切换后必须跟随）
    new Setting(containerEl)
      .setName(t("main.setting.dataFileLanguage.name"))
      .setDesc(t("main.setting.dataFileLanguage.desc"))
      .addDropdown((d) => {
        d.addOption("en", t("main.setting.dataFileLanguage.opt.en"));
        d.addOption("zh", t("main.setting.dataFileLanguage.opt.zh"));
        d.setValue(this.plugin.settings.dataFileLanguage).onChange((v) =>
          this.plugin.applyDataFileLanguage(v),
        );
      });
    // UI language: auto = follow the Obsidian host (getLanguage feature detection) / en / zh manual override;
    // for the switch chain see applyInterfaceLanguage - after persisting, setLocale -> command re-registration ->
    // three-view redraw + tab header follow (Gantt sort mode skips only the content redraw) -> ribbon tooltip ->
    // this page rebuilt
    // 界面语言：auto=跟随 Obsidian 宿主（getLanguage 特性检测）/ en / zh 手动覆盖；
    // 切换链路见 applyInterfaceLanguage——落盘后 setLocale → 命令重注册 → 三视图重绘 + 标签头
    // 跟随（甘特排序模式只跳过内容重绘）→ ribbon tooltip → 本页重建
    new Setting(containerEl)
      .setName(t("setting.language.name"))
      .setDesc(t("setting.language.desc"))
      .addDropdown((d) => {
        d.addOption("auto", t("setting.language.auto"));
        d.addOption("en", t("setting.language.en"));
        d.addOption("zh", t("setting.language.zh"));
        d.setValue(this.plugin.settings.interfaceLanguage).onChange((v) => {
          this.plugin.settings.interfaceLanguage = v as PrismLogSettings["interfaceLanguage"];
          void this.plugin.saveSettings();
          this.plugin.applyInterfaceLanguage();
        });
      });
    new Setting(containerEl)
      .setName(t("main.setting.ganttScheme.name"))
      .setDesc(t("main.setting.ganttScheme.desc"))
      .addDropdown((d) => {
        // Option labels = registry-keyed display strings: ganttSchemeLabel reads gantt.scheme.{id}.*,
        // the wrapper goes through the optionTemplate entry (zh uses full-width parentheses);
        // option values = ids
        // 选项显示 = 注册表键化显示词：ganttSchemeLabel 取 gantt.scheme.{id}.*，
        // 拼接壳走 optionTemplate 词条（zh 用全角括号）；option 值 = id
        for (const s of GANTT_SCHEMES)
          d.addOption(
            s.id,
            t("main.setting.ganttScheme.optionTemplate", {
              name: ganttSchemeLabel(s.id, "name"),
              desc: ganttSchemeLabel(s.id, "desc"),
            }),
          );
        d.setValue(this.plugin.settings.ganttScheme).onChange((v) => {
          this.plugin.settings.ganttScheme = v;
          void this.plugin.saveSettings();
          this.plugin.refreshGantt();
        });
      });
    // Daily work-hour target for the heatmap scheme: text field, committed on blur/Enter so typing
    // (e.g. "0.5") never gets clamped mid-keystroke; empty/invalid falls back to the default.
    // 工时热力方案的每日目标：文本框，失焦/回车时提交，避免边打字边夹紧（如输入 "0.5" 中途被改）；
    // 空/非法回落默认值。
    new Setting(containerEl)
      .setName(t("main.setting.dailyWorkHours.name"))
      .setDesc(t("main.setting.dailyWorkHours.desc"))
      .addText((text) => {
        text.inputEl.type = "number";
        text.inputEl.min = "1";
        text.inputEl.max = "24";
        text.inputEl.step = "0.5";
        text.setValue(String(this.plugin.settings.dailyWorkHours));
        const commit = () => {
          const raw = text.getValue().trim();
          const next =
            raw === "" ? DEFAULT_DAILY_WORK_HOURS : clampDailyWorkHours(Number(raw));
          this.plugin.settings.dailyWorkHours = next;
          text.setValue(String(next));
          void this.plugin.saveSettings();
          this.plugin.refreshGantt();
        };
        text.inputEl.addEventListener("blur", commit);
        text.inputEl.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            commit();
            text.inputEl.blur();
          }
        });
      });
    new Setting(containerEl)
      .setName(t("main.setting.uiScale.name"))
      .setDesc(t("main.setting.uiScale.desc"))
      .addDropdown((d) => {
        for (const p of UI_SCALE_OPTIONS) d.addOption(String(p), `${p}%`);
        d.setValue(String(this.plugin.settings.uiScale)).onChange((v) => {
          this.plugin.settings.uiScale = Number(v);
          void this.plugin.saveSettings();
          this.plugin.refreshAll();
        });
      });
    // Ledger-existence decoration toggle - after flipping, takes effect immediately via the official reconfiguration channel (no need to reopen the weekly note)
    // 台账存在性装饰开关——翻转后经官方重配通道即时生效（无需重开周记）
    new Setting(containerEl)
      .setName(t("main.setting.orphanDecor.name"))
      .setDesc(t("main.setting.orphanDecor.desc"))
      .addToggle((t) =>
        t.setValue(this.plugin.settings.orphanDecor).onChange((v) => {
          this.plugin.settings.orphanDecor = v;
          void this.plugin.saveSettings();
          // Reconfigure editor extensions so the toggle takes effect immediately (mutable array rebuilt in place + workspace.updateOptions)
          // 重配编辑器扩展使开关即时生效（可变数组原位重建 + workspace.updateOptions）
          this.plugin.reconfigureEditorExtensions();
        }),
      );
    // Weekly-note editing font-size flattening toggle - after flipping, takes effect immediately via the
    // official reconfiguration channel (same as orphanDecor);
    // turning it off restores Obsidian's default heading size ladder; reading mode is unaffected
    // 周记编辑态字号压平开关——翻转后经官方重配通道即时生效（同 orphanDecor）；
    // 关掉即恢复 Obsidian 默认字号阶梯，阅读态不受影响
    new Setting(containerEl)
      .setName(t("main.setting.journalFlatHeadings.name"))
      .setDesc(t("main.setting.journalFlatHeadings.desc"))
      .addToggle((t) =>
        t.setValue(this.plugin.settings.journalFlatHeadings).onChange((v) => {
          this.plugin.settings.journalFlatHeadings = v;
          void this.plugin.saveSettings();
          // Reconfigure editor extensions so the toggle takes effect immediately (mutable array rebuilt in place + workspace.updateOptions)
          // 重配编辑器扩展使开关即时生效（可变数组原位重建 + workspace.updateOptions）
          this.plugin.reconfigureEditorExtensions();
        }),
      );
    // Jump-landing flash scheme dropdown - the scheme registry FLASH_SCHEMES (interface/implementation
    // separated);
    // reading happens at each jump dispatch, so changes take effect immediately and no extension reconfiguration is needed
    // 跳转落点闪烁方案下拉——方案注册表 FLASH_SCHEMES（接口/实现分开），
    // 读取发生在每次跳转派发时，改了立即生效、无需重配扩展
    new Setting(containerEl)
      .setName(t("main.setting.flashScheme.name"))
      .setDesc(t("main.setting.flashScheme.desc"))
      .addDropdown((d) => {
        // Option labels = registry-keyed display strings: flashSchemeLabel reads flash.scheme.{id}.*,
        // the wrapper goes through the optionTemplate entry; option values = ids
        // 选项显示 = 注册表键化显示词：flashSchemeLabel 取 flash.scheme.{id}.*，
        // 拼接壳走 optionTemplate 词条；option 值 = id
        for (const f of FLASH_SCHEMES)
          d.addOption(
            f.id,
            t("main.setting.flashScheme.optionTemplate", {
              name: flashSchemeLabel(f.id, "name"),
              desc: flashSchemeLabel(f.id, "desc"),
            }),
          );
        d.setValue(this.plugin.settings.flashScheme).onChange((v) => {
          this.plugin.settings.flashScheme = v;
          void this.plugin.saveSettings();
        });
      });
    // Weekly-note maintenance section: master switch + shell-cleanup/sort sub-switches (all on by
    // default). Flips take effect immediately - the data layer's maintenance channel reads the current switch values on
    // every run; this section only persists and syncs the data-layer config entry
    // 周记维护区：总开关 + 清壳/排序两子开关（默认全开）。翻转即时
    // 生效——数据层维护通道每次执行都读当前开关值，这里只负责落盘与同步数据层配置入口
    new Setting(containerEl)
      .setName(t("main.setting.journalMaintenance.name"))
      .setDesc(t("main.setting.journalMaintenance.desc"))
      .addToggle((t) =>
        t.setValue(this.plugin.settings.journalMaintenance).onChange((v) => {
          this.plugin.settings.journalMaintenance = v;
          setJournalMaintenanceOptions({ master: v });
          void this.plugin.saveSettings();
        }),
      );
    new Setting(containerEl)
      .setName(t("main.setting.journalShellCleanup.name"))
      .setDesc(t("main.setting.journalShellCleanup.desc"))
      .addToggle((t) =>
        t.setValue(this.plugin.settings.journalShellCleanup).onChange((v) => {
          this.plugin.settings.journalShellCleanup = v;
          setJournalMaintenanceOptions({ shellCleanup: v });
          void this.plugin.saveSettings();
        }),
      );
    new Setting(containerEl)
      .setName(t("main.setting.journalSortOnOpen.name"))
      .setDesc(t("main.setting.journalSortOnOpen.desc"))
      .addToggle((t) =>
        t.setValue(this.plugin.settings.journalSortOnOpen).onChange((v) => {
          this.plugin.settings.journalSortOnOpen = v;
          setJournalMaintenanceOptions({ sortOnOpen: v });
          void this.plugin.saveSettings();
        }),
      );
    // Due-date reminder section: preset quick-pick + custom lead times; scanning and anti-nagging decisions live in model/remind
    // 到期提醒区：预案快速选 + 自定义提前量；扫描与防骚扰判定在 model/remind
    this.renderRemindSection(containerEl);
    // Role vocabulary management section: add/remove/rename/edit description; ledger-touching hit operations go through the three-step confirmation dialogs
    // 角色词表管理区：增/删/改名/改说明，动台账的命中操作走三件套确认框
    renderRoleVocabSection(containerEl, this.app, () => this.plugin.refreshAll());
  }

  /**
   * Due-date reminder settings: enable toggle + preset quick-pick (dropdown) + custom lead times (comma-separated), linked both ways
   *
   * 到期提醒设置：启用开关 + 预案快速选（下拉）+ 自定义提前量（逗号分隔）双向联动
   */
  private renderRemindSection(containerEl: HTMLElement): void {
    const presetIdOf = (days: number[]): string => {
      const hit = REMIND_PRESETS.find((p) => p.days.join(",") === days.join(","));
      return hit ? hit.id : "custom";
    };
    let leadText: TextComponent | null = null;
    let leadDrop: DropdownComponent | null = null;

    new Setting(containerEl)
      .setName(t("main.setting.remindEnabled.name"))
      .setDesc(t("main.setting.remindEnabled.desc"))
      .addToggle((t) =>
        t.setValue(this.plugin.settings.remindEnabled).onChange((v) => {
          this.plugin.settings.remindEnabled = v;
          void this.plugin.saveSettings();
          void this.plugin.rescanReminders();
        }),
      );

    new Setting(containerEl)
      .setName(t("main.setting.remindLeadPreset.name"))
      .setDesc(t("main.setting.remindLeadPreset.desc"))
      .addDropdown((d) => {
        leadDrop = d;
        // Preset display names go through registry-keyed entries: remind.preset.{id} (the key = the
        // REMIND_PRESETS entry id); option values = ids
        // 预案显示名走注册表键化词条：remind.preset.{id}（键 = REMIND_PRESETS
        // 条目 id）；option 值 = id
        for (const p of REMIND_PRESETS) d.addOption(p.id, t(`remind.preset.${p.id}` as TranslationKey));
        d.addOption("custom", t("main.setting.remindLeadPreset.custom"));
        d.setValue(presetIdOf(this.plugin.settings.remindLeadDays));
        d.onChange((v) => {
          if (v === "custom") return;
          const preset = REMIND_PRESETS.find((p) => p.id === v);
          if (!preset) return;
          this.plugin.settings.remindLeadDays = [...preset.days];
          void this.plugin.saveSettings();
          leadText?.setValue(preset.days.join(","));
        });
      });

    new Setting(containerEl)
      .setName(t("main.setting.remindLeadDays.name"))
      .setDesc(t("main.setting.remindLeadDays.desc"))
      .addText((t) => {
        leadText = t;
        t.setValue(this.plugin.settings.remindLeadDays.join(",")).onChange((v) => {
          const days = parseRemindLeadDays(v);
          this.plugin.settings.remindLeadDays = days;
          void this.plugin.saveSettings();
          leadDrop?.setValue(presetIdOf(days));
        });
      });
  }
}
