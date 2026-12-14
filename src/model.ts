/**
 * Pure data models and utility functions: no Obsidian API dependency; unit-testable directly in Node.
 * Data model:
 * - Heading level = work-item level: weekly notes have `##` days -> `###`~`######` level-1~4 work items;
 *   the ledger stores the same levels in a mandatory, plugin-maintained outline-number column (1 / 1.1 / 1.2.3).
 * - Weekly note file name `YYYYMMDD-YYYYMMDD.md` (Monday-Sunday); week labels are ISO 8601
 *   basic form `2026W46` system-wide.
 * - Ledger fields: project/roles/type inherit along the parent chain with child overrides; planned start/end
 *   (YYYY-MM-DD) are not inherited; there are no status or progress keys. Storage is an md table:
 *   one row = one work item, columns are fields, hierarchy lives in the mandatory outline-number column (the prefix
 *   decides parent/level; document row order decides sibling order; the plugin renumbers automatically); empty cell =
 *   undeclared, bad values in known columns count as missing and are preserved as-is; unknown-key rows and free text
 *   that do not fit the table live in the reserved region after it, and no write-back ever touches lines outside the
 *   table.
 * - Status is not a stored field: it is derived from dated actual records (non-empty content rows) -
 *   zero records = not started, any record = in progress, a whole-row done/closed/blocked marker sets the status,
 *   the last record wins; derivation takes an as-of parameter (Gantt = today, weekly report = end of week).
 * - Gantt bars = actual work only (start follows the first record, end follows the status); planned end = diamond
 *   milestone (bars are drawn in the view layer, this layer only produces facts).
 * - Role vocabulary of the config file: stored as a name/description md table under the roles section;
 *   the vocabulary is the candidate/governance entry point, while the source of truth for roles remains the ledger's
 *   role-declaration rows; parsing tolerates hand-edited variants (missing alignment row/unknown columns/comment
 *   rows/other sections kept as-is), and write-back is surgical, touching only the target row.
 * - Data file name language: ledger/config **file names** follow the dataFileLanguage setting - default en
 *   (Ledger.md/Config.md), switchable to zh (the Chinese names); existing Chinese data keeps working through per-file
 *   legacy fallback (DATA_FILE_NAMES / resolveDataFileLanguage, pure functions).
 * - Weekly note maintenance pass: on open/jump, first prune bare heading shells of past
 *   days (current day exempt, past days cleaned, exemption window centralized in SHELL_EXEMPT_DAYS; recursion prunes
 *   whole branches in one round), then order day sections chronologically and reorder each day's work-item blocks
 *   by ledger order (subtrees move whole, in-block line order untouched, prose pinned in place); row insertion can
 *   take ledger order (computeInsertPosition / upsertDayEntry 5th parameter), and a missing day section is inserted
 *   at its chronological position (appended at the end of the file only when no later day exists); all pure
 *   functions - no changed bytes, zero write-back.
 * - Due-date advance reminders: scan basis = the ledger planned-end field (not inherited) + derived
 *   status; which items to remind / lead-time hits / anti-nagging are the pure functions at the end of this file;
 *   anti-nagging dates live in plugin data.json, never in md.
 *
 * 纯数据模型与工具函数：不依赖 Obsidian API，可在 Node 中直接单测。
 *
 * 数据模型：
 * - 标题级别 = 工作项层级：周记 `##` 日 → `###`~`######` 一~四级工作项；
 *   台账用必填、插件自动维护的「层级编号」列存同一层级（1 / 1.1 / 1.2.3）。
 * - 周记文件名 `YYYYMMDD-YYYYMMDD.md`（周一~周日），周标签全系统
 *   ISO 8601 基本式 `2026W46`。
 * - 台账字段：项目/角色/类型 沿父链继承+子项覆写；计划开始/计划结束（YYYY-MM-DD）
 *   不继承；没有状态/进度键。存储格式为 md 表格：
 *   一行 = 一个工作项，列即字段，层级写在必填的「层级编号」列（前缀决定父级/层级，
 *   文档行序决定同级顺序，插件自动重编号）；空单元格 = 未声明，已知列坏值视同缺失且
 *   原样保留；表格放不下的未知键行与自由文字在表格后的保留区，任何写回都不触碰表格外的行。
 * - 状态不是存储字段：由带日期的实际记录（非空内容行）推导——零记录=未开始、
 *   有记录=进行中、整行 `完成`/`办结`/`阻塞` 置状态、最后一条说了算；推导带
 *   "时点"参数（甘特=今天、周报=截至周末）。
 * - 甘特横条 = 纯实际（起点跟首记录走、终点跟状态走），计划结束 = 菱形里程碑
 *   （横条绘制在视图层，本层只出事实）。
 * - 配置.md 角色词表：`Prism Log/配置.md` 按 `## 角色` 分节存
 *   `| 名称 | 说明 |` 表格，词表是候选与治理入口，角色事实源仍是台账的角色声明行；
 *   解析容忍手改变体（缺对齐行/未知列/注释行/其他分节原样保留），写回外科手术式只动目标行。
 * - 数据文件名语言：台账/配置的**文件名**随 dataFileLanguage 设置——缺省 en
 *   （Ledger.md/Config.md），可切 zh（台账.md/配置.md）；既有中文数据经逐文件 legacy
 *   回落继续读写（DATA_FILE_NAMES / resolveDataFileLanguage，纯函数）。
 * - 周记维护 pass：打开/跳入周记时先清既往日裸标题壳
 *   （当日豁免、既往日清，豁免期 SHELL_EXEMPT_DAYS 集中可调；递归整枝一轮算尽），再按日期重排日小节、
 *   按台账序重排各日工作项块（子树整块搬、块内行序不动、随笔钉原位）；补行插位
 *   可传台账序（computeInsertPosition / upsertDayEntry 第 5 参），缺失日小节按日期插入、
 *   没有更晚日才追加文件末尾；全部为纯函数，无变化字节级零写回。
 * - 到期提前提醒：扫描口径 = 台账「计划结束」（不继承）+ 推导状态，
 *   哪些项该提醒/提前量命中/防骚扰判定都是本文件尾部的纯函数；防骚扰日期存插件
 *   data.json，不进 md。
 */

export const STATUS_LIST = ["未开始", "进行中", "阻塞", "已完成"] as const;
export type Status = (typeof STATUS_LIST)[number];

/**
 * Status color mapping (presentation layer)
 *
 * 状态颜色映射（展示层）
 */
export const STATUS_COLORS: Record<string, string> = {
  "已完成": "#7cb342",
  "进行中": "#42a5f5",
  "阻塞": "#e53935",
  "未开始": "#9e9e9e",
};

/**
 * Weekly-report status symbols
 *
 * 周报状态符号
 */
export const STATUS_SYMBOLS: Record<string, string> = {
  "已完成": "✅",
  "进行中": "🚧",
  "阻塞": "⛔",
  "未开始": "⬜",
};

/**
 * Structured model error (i18n error-code pattern): code lets the UI localize by key, while message keeps the canonical
 * Chinese copy (tests assert on this exact text, so it must not drift) - it extends Error, so instanceof Error and the
 * message property behave as for any Error and upstream catch blocks need no special handling.
 *
 * 结构化模型错误（i18n 错误码模式）：code 供 UI 层按键本地化显示，message 保持中文规范文案
 * （测试断言的就是这段文本，不得漂移）——继承自 Error，instanceof Error 与 message 属性
 * 与普通 Error 无异，上层 catch 无需特殊处理。
 */
export class ModelError extends Error {
  /**
   * Stable error code (1:1 with message; a localization key consumed by the UI layer)
   *
   * 稳定错误码（与 message 一一对应；本地化键，UI 层消费）
   */
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ModelError";
    this.code = code;
  }
}

/**
 * Normalized id for a legacy type value (display/compat only): the type column is fully free-form and has no
 * whitelist; any other value is not normalized and passes through as-is
 *
 * 旧值类型归一化 id（仅显示/兼容）：类型列完全自由、无白名单；其余值不归一、原样透传
 */
export type TypeKey = "requirement" | "initiative";

/**
 * Legacy type value -> canonical id for display/compat only: "需求型"/"Requirement" -> "requirement" (the old
 * requirement type), "专项型"/"Initiative" -> "initiative" (the old initiative type; en is case-insensitive).
 * Types are not constrained to these two values; any other (custom) value returns undefined and callers
 * pass the original value through as-is.
 *
 * 旧值类型 → 规范 id（仅显示/兼容）："需求型"/"Requirement" → "requirement"（旧需求型）、
 * "专项型"/"Initiative" → "initiative"（旧专项型；en 不区分大小写）。类型不限定于这两个值，
 * 其余自定义值返回 undefined，调用方按原值透传。
 */
export function typeKeyOf(value: string): TypeKey | undefined {
  const v = value.trim();
  if (v === "需求型") return "requirement";
  if (v === "专项型") return "initiative";
  const lower = v.toLowerCase();
  if (lower === "requirement") return "requirement";
  if (lower === "initiative") return "initiative";
  return undefined;
}

export function toDateString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Separators between role names: the comma, the enumeration comma and the semicolon, in Chinese or English form
// 角色名之间的分隔符：逗号、顿号、分号，中英文形式都认
const ROLE_SEPARATOR_RE = /[,，、;；]/;

/**
 * Split delimited text into role names (the single splitting implementation, shared by the ledger's read side and
 * the modals' input side).
 * - a role name may contain spaces: whitespace is not a separator;
 * - separators are the comma, the enumeration comma and the semicolon only, in Chinese or English form
 *   (`,` `，` `、` `;` `；`);
 * - every item is trimmed and empty items are dropped; the original order is kept and duplicates are left alone
 *   (dedupe belongs to normalizeRoles).
 *
 * 把分隔文本切成角色名（唯一切分实现，台账读取侧与弹窗输入侧共用）。
 * - 角色名可以含空格：空白不作分隔符；
 * - 分隔符只有逗号、顿号、分号，中英文形式都认（`,` `，` `、` `;` `；`）；
 * - 每项去首尾空白、空项丢弃；保持原顺序、重复项原样保留（去重归 normalizeRoles）。
 */
export function splitRoleNames(text: string): string[] {
  return text
    .split(ROLE_SEPARATOR_RE)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Normalize roles: array or delimited string -> deduplicated non-empty array.
 * - string: split by splitRoleNames - spaces belong to the role name, only commas / the enumeration comma /
 *   semicolons (Chinese or English) separate roles;
 * - array: every element is one role as-is - trimmed and dropped when empty, never split.
 * Dedupe keeps the first occurrence and the original order.
 *
 * roles 归一化：数组或分隔字符串 → 去重后的非空数组。
 * - 字符串：按 splitRoleNames 切分——空格属于角色名，只有逗号/顿号/分号（中英文）分隔角色；
 * - 数组：每个元素原样算一个角色——去首尾空白、空项丢弃，不切分。
 * 去重保留首次出现项与原顺序。
 */
export function normalizeRoles(value: unknown): string[] {
  let parts: string[] = [];
  if (Array.isArray(value)) parts = value.map(String);
  else if (typeof value === "string") parts = splitRoleNames(value);
  const cleaned = parts.map((s) => s.trim()).filter(Boolean);
  return [...new Set(cleaned)];
}

// ---------- Date ranges and week/month utilities (internally computed in "days since epoch") ----------
// ---------- 日期区间与周/月工具（内部统一用"自 epoch 的天数"运算） ----------

export function parseDay(s: string): number {
  const [y, m, d] = s.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

export function dayToString(days: number): string {
  return new Date(days * 86400000).toISOString().slice(0, 10);
}

/**
 * YYYY-MM-DD -> YYYYMMDD (compact form for file names / day headings)
 *
 * YYYY-MM-DD → YYYYMMDD（文件名/日标题用紧凑式）
 */
function compactDate(days: number): string {
  return dayToString(days).replace(/-/g, "");
}

export function todayString(): string {
  return toDateString(new Date());
}

/**
 * Monday as the first day of a week (ISO)
 *
 * 以周一为一周起点（ISO）
 */
export function weekStartDay(days: number): number {
  const dow = (new Date(days * 86400000).getUTCDay() + 6) % 7;
  return days - dow;
}

/**
 * ISO-8601 week label, basic form: e.g. "2026W46"
 *
 * ISO-8601 周号标签，基本式：如 "2026W46"
 */
export function isoWeekLabel(days: number): string {
  const d = new Date(days * 86400000);
  const target = new Date(d);
  // Thursday of the target week (ISO anchor)
  // 本周四
  target.setUTCDate(target.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  firstThursday.setUTCDate(
    firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3,
  );
  const week =
    1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86400000));
  return `${target.getUTCFullYear()}W${String(week).padStart(2, "0")}`;
}

/**
 * Week label -> [Monday, Sunday] day-number range; basic form "2026W46", tolerant extended form "2026-W46".
 * A label in full- or half-width parentheses is accepted too: `（2026W46）` / `(2026W46)` resolve like the bare label.
 *
 * 周标签 → [周一, 周日] 的天数区间；基本式 "2026W46"，容错扩展式 "2026-W46"。
 * 带全角/半角括号的标签同样接受：`（2026W46）`/`(2026W46)` 与裸标签解析结果相同。 */
export function weekRangeFromLabel(label: string): [number, number] | null {
  const m = /^[(（]?\s*(\d{4})-?W(\d{1,2})\s*[）)]?$/.exec(label.trim());
  if (!m) return null;
  const jan4 = parseDay(`${Number(m[1])}-01-04`);
  const start = weekStartDay(jan4) + (Number(m[2]) - 1) * 7;
  return [start, start + 6];
}

/**
 * "2026-11" -> [first day, last day] day-number range
 *
 * "2026-11" → [月初, 月末] 的天数区间
 */
export function monthRangeFromLabel(label: string): [number, number] | null {
  const m = /^(\d{4})-(\d{2})$/.exec(label.trim());
  if (!m) return null;
  const start = parseDay(`${m[1]}-${m[2]}-01`);
  const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return [start, start + end - 1];
}

// ---------- Month calendar grid (popup date-picker data source) ----------
// ---------- 月历网格（弹窗日期控件弹层数据源） ----------

/**
 * Static info of a month grid: year, month (1-12), first-day weekday (Mon=0) and days in month
 *
 * 月历网格静态信息：年、月（1-12）、首日星期（周一=0）与当月天数
 */
export interface MonthGridInfo {
  year: number;
  month: number;
  /**
   * Weekday of the 1st (Mon = 0 ... Sun = 6), same convention as weekStartDay (weeks start Monday system-wide)
   *
   * 1 日的星期（周一 = 0 … 周日 = 6），与 weekStartDay 同口径（全系统周一起始）
   */
  firstWeekday: number;
  /**
   * Days in the month (28-31; leap years come from Date.UTC month-end normalization)
   *
   * 当月天数（28-31；闰年由 Date.UTC 月末归一化保证）
   */
  daysInMonth: number;
}

/**
 * Month grid math (pure function, the sole date source of the popup calendar layer): invalid input returns null.
 * Year limited to integers 1000-9999 (four digits; Date.UTC maps two-digit years into 1900-1999);
 * month limited to integers 1-12; first-day weekday reuses weekStartDay (Mon=0), consistent with the week conventions
 * of weekly notes and the Gantt.
 *
 * 月历网格数学（纯函数，弹窗月历弹层的唯一日期来源）：非法输入返回 null。
 * 年限 1000-9999 整数（四位数；Date.UTC 会把两位数年份映射到 1900–1999）；
 * 月限 1-12 整数；首日星期复用 weekStartDay（周一=0），与周记/甘特的周口径一致。
 */
export function monthGrid(year: number, month: number): MonthGridInfo | null {
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null;
  if (year < 1000 || year > 9999 || month < 1 || month > 12) return null;
  const first = parseDay(`${year}-${String(month).padStart(2, "0")}-01`);
  return {
    year,
    month,
    firstWeekday: first - weekStartDay(first),
    daysInMonth: new Date(Date.UTC(year, month, 0)).getUTCDate(),
  };
}

// ---------- Weekly note file naming ----------
// ---------- 周记文件命名 ----------

/**
 * Weekly note file name (no directory): Monday through Sunday, e.g. "20261109-20261115"
 *
 * 周记文件名（不含目录）：周一~周日，如 "20261109-20261115"
 */
export function weekFileName(monday: number): string {
  return `${compactDate(monday)}-${compactDate(monday + 6)}`;
}

/**
 * Heading dialect (a creation-side parameter; model has zero imports, defined locally without depending on i18n.ts).
 * The default zh output is fixed byte for byte (existing notes use it) - the parse side recognizes both dialects
 * read-only, the creation side follows the caller's locale.
 *
 * 标题方言（创建侧参数；model 零 import，本地定义不依赖 i18n.ts）。缺省 zh 的输出逐字节
 * 固定（既有笔记即此写法）——解析侧双认只读不改，创建侧随调用方 locale。
 */
export type Dialect = "zh" | "en";

/**
 * First-line title of a weekly note file (- for identifiers, ~ for human reading):
 * # 20261109~20261115 (2026W46) with the en dialect (half-width parentheses); the default zh dialect uses full-width.
 *
 * 周记文件首行标题（标识符用 -、人读用 ~）：# 20261109~20261115（2026W46）。
 *  en 方言括号用半角：# 20261109~20261115 (2026W46)；缺省 zh 括号用全角。 */
export function weekNoteHeader(monday: number, dialect?: Dialect): string {
  const week = isoWeekLabel(monday);
  if (dialect === "en") return `# ${weekFileName(monday).replace("-", "~")} (${week})`;
  return `# ${weekFileName(monday).replace("-", "~")}（${week}）`;
}

/**
 * Parse a weekly note file-name stem into [Monday, Sunday] day numbers; invalid (bad date) returns null
 *
 * 解析周记文件名主干为 [周一, 周日] 天数；非法（坏日期）返回 null
 */
export function parseWeekFileName(stem: string): [number, number] | null {
  const m = /^(\d{8})-(\d{8})$/.exec(stem);
  if (!m) return null;
  const toS = (c: string) => `${c.slice(0, 4)}-${c.slice(4, 6)}-${c.slice(6, 8)}`;
  const s = toS(m[1]);
  const e = toS(m[2]);
  if (dayToString(parseDay(s)) !== s || dayToString(parseDay(e)) !== e) return null;
  return [parseDay(s), parseDay(e)];
}

// ---------- Path keys (parent-chain path + title) ----------
// ---------- 路径键（父链路径 + 标题，匹配身份证） ----------

/**
 * Convert a title path into a matching key (the unified internal form)
 *
 * 把标题路径折算为匹配键（内部统一形态）
 */
export function pathKey(path: string[]): string {
  return path.join("\u001f");
}

// ---------- Ledger: the single home of structured fields (field model; stored as an md table) ----------
// ---------- 台账：结构化字段的唯一存放处（字段模型；以 md 表格存储） ----------

/**
 * The ledger = an md table of "one row = one work item": columns are fields, located by header name
 * (hand-reordered columns are still recognized). Hierarchy lives in the mandatory outline-number column:
 * the prefix decides parent/level, document row order decides sibling order, and the plugin computes the
 * canonical numbers (stale numbers are reported and rewritten on write-back).
 * - Empty cell = undeclared; invalid values in known columns (bad dates etc.) count as missing, but the cell is
 *   preserved as-is;
 * - Unknown-key rows, bad values and free text that do not fit the table are written in the reserved region after it
 *   (the data region ends at the first line that is neither a table row nor a blank/comment line), and no write-back
 *   touches lines outside the table;
 * - Write-back is surgical: only changed target cells are rewritten (reusing the original cell's padding style);
 *   bad values are not cleaned; outline numbers are the one derived column that may be rewritten.
 *
 * 台账 = 「一行 = 一个工作项」的 md 表格：列即字段，列按表头名字定位
 * （手改列序也能认）。层级写在必填的「层级编号」列：前缀决定父级/层级、文档行序决定
 * 同级顺序，插件计算规范编号（过期编号报告并在写回时重写）。
 * - 空单元格 = 未声明；已知列的非法值（坏日期等）视同缺失，但单元格原样保留；
 * - 表格放不下的未知键行、坏值、自由文字写在表格后的保留区（数据区止于首个既非表格
 *   行也非空行/注释行的行），任何写回都不触碰表格外的行；
 * - 写回外科手术式：只改有变化的目标单元格（沿用原单元格的内边距风格），坏值不清洗；
 *   层级编号是唯一可能被批量重写的派生列。
 */

/**
 * Known ledger field keys (= canonical column names)
 *
 * 台账已知字段键（= 标准列名）
 */
export const LEDGER_KEYS = ["项目", "角色", "类型", "计划开始", "计划结束"] as const;

/**
 * Work-item name column (title only; hierarchy lives in the outline-number column)
 *
 * 工作项名称列（只放标题；层级由「层级编号」列承载）
 */
export const LEDGER_TITLE_COL = "工作项";

/**
 * Outline-number column (mandatory; one dotted number per work item, e.g. 1 / 1.1 / 1.2.3;
 * the plugin maintains it from the tree - users never hand-maintain numbers)
 *
 * 层级编号列（必填；每个工作项一个点号编号，如 1 / 1.1 / 1.2.3；
 * 由插件按树自动维护，用户不需要手工维护编号）
 */
export const LEDGER_OUTLINE_COL = "层级编号";

/**
 * English aliases of ledger column names (i18n: canonical values = the two constants above; aliases live in a
 * separate table used only on the read path - scanLedgerTable header location and buildLedgerRowLine column lookup
 * both normalize via normalizeLedgerKey). en matching is case-insensitive; key = lowercase alias, value = canonical key.
 *
 * 台账列名英文别名（i18n：规范值 = 上面两个常量，别名独立成表只进
 * 读路径——scanLedgerTable 表头定位与 buildLedgerRowLine 列查找经 normalizeLedgerKey
 * 归一化）。en 匹配不区分大小写；键 = 小写别名，值 = 规范键。
 */
export const LEDGER_KEY_ALIASES: Readonly<Record<string, string>> = Object.assign(
  Object.create(null) as Record<string, string>,
  {
    "work item": LEDGER_TITLE_COL,
    "outline number": LEDGER_OUTLINE_COL,
    "outline no.": LEDGER_OUTLINE_COL,
    "outline no": LEDGER_OUTLINE_COL,
    "project": "项目",
    "roles": "角色",
    "type": "类型",
    "plan start": "计划开始",
    "plan end": "计划结束",
  },
);

/**
 * Ledger column-name normalization (unified dialect folding at the parse entry): zh canonical values match exactly,
 * en aliases fold case-insensitively to canonical keys; unknown column names pass through as-is (unknown columns stay
 * out of the structure and are preserved verbatim on write-back).
 *
 * 台账列名归一化（解析入口统一方言折算）：中文精确匹配规范值、英文别名不区分大小写
 * 折算到规范键；未知列名原样透传（未知列不进结构、写回原样保留）。
 */
export function normalizeLedgerKey(raw: string): string {
  const v = raw.trim();
  if ((LEDGER_KEYS as readonly string[]).includes(v)) return v;
  if (v === LEDGER_TITLE_COL || v === LEDGER_OUTLINE_COL) return v;
  return LEDGER_KEY_ALIASES[v.toLowerCase()] ?? v;
}

/**
 * Ledger header labels (for creating new ledger tables; default zh = canonical values, the headers of existing zh files)
 *
 * 台账表头标签（新建台账表用；缺省 zh = 规范值，即既有 zh 文件所用的表头）
 */
export interface LedgerHeaderLabels {
  /**
   * Header of the outline-number column
   *
   * 层级编号列表头
   */
  outlineCol: string;
  /**
   * Header of the work-item name column
   *
   * 工作项名称列表头
   */
  titleCol: string;
  /**
   * Field column headers (order = LEDGER_KEYS order)
   *
   * 字段列表头（序 = LEDGER_KEYS 序）
   */
  keys: readonly string[];
}

/**
 * zh canonical ledger header labels (default; same source as LEDGER_TITLE_COL/LEDGER_KEYS)
 *
 * 台账表头 zh 规范标签（缺省；与 LEDGER_TITLE_COL/LEDGER_KEYS 同源）
 */
export const LEDGER_HEADER_LABELS_ZH: LedgerHeaderLabels = {
  outlineCol: LEDGER_OUTLINE_COL,
  titleCol: LEDGER_TITLE_COL,
  keys: LEDGER_KEYS,
};

/**
 * en ledger header labels (English word forms; for new English document templates)
 *
 * 台账表头 en 标签（英文词形；新建英文文档模板用）
 */
export const LEDGER_HEADER_LABELS_EN: LedgerHeaderLabels = {
  outlineCol: "Outline Number",
  titleCol: "Work Item",
  keys: ["Project", "Roles", "Type", "Plan Start", "Plan End"],
};

// ---------- Data file name language: English file names by default + legacy fallback for existing Chinese data ----------
// ---------- 数据文件名语言：默认英文文件名 + 既有中文数据 legacy 回落 ----------

/**
 * Data file name language: "en" = ledger/config file names in English (Ledger.md / Config.md, **default**); "zh" = the
 * Chinese names. Only governs **file names** - the dialect of document content is governed separately by Dialect and
 * the two label tables LEDGER_HEADER_LABELS_* / ROLE_TABLE_LABELS_*.
 *
 * 数据文件名语言："en" = 台账/配置文件名用英文（Ledger.md / Config.md，**缺省**）；"zh" = 用中文
 * （台账.md / 配置.md）。只管**文件名**——文档内容的方言另由 Dialect 与
 * LEDGER_HEADER_LABELS_* / ROLE_TABLE_LABELS_* 两张标签表管。
 */
export type DataFileLanguage = "en" | "zh";

/**
 * Data file kind: ledger = the ledger file, config = the config (role vocabulary) file
 *
 * 数据文件种类：ledger = 台账，config = 配置（角色词表）
 */
export type DataFileKind = "ledger" | "config";

/**
 * Single source of truth for data file names: en = English names (used when creating files under the default setting),
 * zh = Chinese names (must stay exactly as written: existing files under these names are found by the legacy fallback).
 * data.ts's ledgerPath/configPath resolve via resolveDataFileLanguage before looking up words - no other place may
 * hard-code file names.
 *
 * 数据文件名的单一事实源：en = 英文名（缺省设置下新建用），
 * zh = 中文名（必须逐字保持：既有文件用的就是这些名字，靠 legacy 回落找到）。data.ts 的 ledgerPath/
 * configPath 经 resolveDataFileLanguage 解析后取词——别处不得再写死文件名。
 */
export const DATA_FILE_NAMES: Readonly<Record<DataFileKind, Readonly<Record<DataFileLanguage, string>>>> = {
  ledger: { en: "Ledger.md", zh: "台账.md" },
  config: { en: "Config.md", zh: "配置.md" },
};

/**
 * Setting value normalization (defense against hand-edited data.json): "zh" -> "zh"; everything else (missing/null/
 * unknown string/non-string) -> "en". Strict lowercase exact match, no trim or case folding ("ZH", " zh " all count as
 * unknown and fall back to the default) - same convention as interfaceLanguage's hand-edit fallback: prefer the
 * default over guessing.
 *
 * 设置值规整（data.json 手改防御）："zh" → "zh"；其余一切（缺失/null/未知串/非字符串）
 * → "en"。严格小写精确匹配，不做 trim/大小写折叠（"ZH"、" zh " 都算未知值，回落缺省）
 * ——与 interfaceLanguage 的手改回落同一口径：宁取缺省不猜。
 */
export function normalizeDataFileLanguage(value: unknown): DataFileLanguage {
  return value === "zh" ? "zh" : "en";
}

/**
 * Data file name language resolution (pure function, no I/O; per-file independent - ledger and config each resolve
 * on their own): (1) the configured language's file exists -> configured language; (2) otherwise the other language's
 * file exists -> the other language (legacy fallback, symmetric both ways: existing files of either naming keep
 * working under either setting); (3) neither exists -> configured language (new files use that name).
 * When both names exist -> the configured language wins. exists takes the **bare file name** (no directory) - the
 * directory is the caller's job (data.ts's scoped directory); this function knows nothing about paths.
 *
 * 数据文件名语言解析（纯函数、无 I/O；逐文件独立——台账与配置各解析各的）：
 * ① 配置语言的文件存在 → 配置语言；② 否则另一语言的文件存在 → 另一语言（legacy
 *   回落，双向对称：缺省 en 设置下既有 台账.md/配置.md 照常读写，切到 zh 时既有
 *   Ledger.md/Config.md 也照常）；③ 都不存在 → 配置语言（将按此名新建）。
 * 两名并存 → 配置语言优先。exists 收**裸文件名**（不含目录）——目录由调用方拼
 * （data.ts 的作用域目录），本函数不感知路径。
 */
export function resolveDataFileLanguage(
  kind: DataFileKind,
  configured: DataFileLanguage,
  exists: (fileName: string) => boolean,
): DataFileLanguage {
  const names = DATA_FILE_NAMES[kind];
  const cfg = normalizeDataFileLanguage(configured);
  if (exists(names[cfg])) return cfg;
  const other: DataFileLanguage = cfg === "en" ? "zh" : "en";
  if (exists(names[other])) return other;
  return cfg;
}

/**
 * Whether a path is a data file of the given kind - true iff it is one of the en/zh candidate paths
 * (`${dir}/${DATA_FILE_NAMES[kind].en}` or `.zh`). **Compares names only, never consults the vault.** Reason: by the
 * time a vault event callback fires, the file may already be deleted/moved; any vault-dependent re-resolution would
 * flip - once the legacy file is deleted, path resolution immediately returns the configured language's name, and
 * post-hoc comparisons like `path === ledgerPath(app)` stop matching and caches never invalidate. Event matching
 * therefore recognizes only the name set, regardless of whether the file currently exists.
 * dir = scoped directory; exact equality only - subdirectory paths, suffixed names like `.bak`, and same-named files
 * outside the directory never match. Pure function, no I/O.
 *
 * 路径是否为某 kind 的数据文件——en/zh 两个候选路径（`${dir}/${DATA_FILE_NAMES[kind].en}`
 * 与 `.zh`）之一即 true。**只比名字、绝不查清单**。原因：vault 事件回调触发时文件可能已被删/
 * 已移走，任何依赖清单的重解析都会翻转——legacy 文件一删，路径解析立刻回到配置语言名，
 * `path === ledgerPath(app)` 式的事后比对不再命中、缓存不作废。事件匹配因此只认名字集合，
 * 与文件此刻是否存在无关。
 * dir = 作用域目录；精确相等——`Prism Log/sub/台账.md`、`Prism Log/台账.md.bak`、根目录
 * 同名文件都不命中。纯函数、无 I/O。
 */
export function isDataFilePath(kind: DataFileKind, dir: string, path: string): boolean {
  const names = DATA_FILE_NAMES[kind];
  return path === `${dir}/${names.en}` || path === `${dir}/${names.zh}`;
}

/**
 * Maximum work-item depth (the ledger and the journal share the same 4-level cap)
 *
 * 工作项最大层级（台账与周记共用同一 4 级上限）
 */
export const LEDGER_MAX_LEVEL = 4;

/**
 * Strict outline-number grammar: dotted positive integers, 1-4 segments, no leading zeros
 *
 * 层级编号严格语法：点号分隔的正整数，1~4 段，不允许前导零
 */
const LEDGER_OUTLINE_RE = /^[1-9]\d*(\.[1-9]\d*){0,3}$/;

/**
 * A ledger-format issue found while parsing: `error` blocks writes, `fixable` is repaired by
 * normalize/correction, `warning` is informational (e.g. a parent change may orphan journal logs)
 *
 * 台账解析中发现的问题：`error` 阻止写入，`fixable` 由规范化/校正修复，
 * `warning` 只提示（如改父级可能让历史周记失联）
 */
export type LedgerIssueCode =
  | "outlineMissingColumn"
  | "outlineMissing"
  | "outlineInvalid"
  | "outlineDuplicate"
  | "outlineParentMissing"
  | "outlineStale"
  | "outlineOrder"
  | "titleDuplicate"
  | "outlineReparent";

export interface LedgerIssue {
  code: LedgerIssueCode;
  severity: "error" | "fixable" | "warning";
  /**
   * 0-based data-row line (when the issue is row-local)
   *
   * 0 基数据行行号（行级问题时）
   */
  line?: number;
  title?: string;
  outline?: string;
  expected?: string;
  parentOutline?: string;
  oldParentPath?: string[];
  newParentPath?: string[];
}

export interface LedgerFields {
  project?: string;
  roles: string[];
  type?: string;
  /**
   * Planned start (epoch days; not inherited)
   *
   * 计划开始（epoch days；不继承）
   */
  planStartDay?: number;
  /**
   * Planned end (epoch days; not inherited)
   *
   * 计划结束（epoch days；不继承）
   */
  planEndDay?: number;
}

export interface LedgerItem {
  /**
   * Vault-relative path of the ledger file
   *
   * 台账文件 vault 相对路径
   */
  file: string;
  /**
   * Line number of the table data row (0-based)
   *
   * 表格数据行行号（0 基）
   */
  line: number;
  /**
   * Outline number as stored in the ledger (valid items only; the parent picker uses it as a
   * display-only hierarchy label)
   *
   * 台账中存储的层级编号（仅有效工作项；父项选择器把它当纯显示用的层级标签）
   */
  outline: string;
  /**
   * Work-item level 1-4 (outline-number segment count; more than four segments is invalid)
   *
   * 工作项层级 1~4（层级编号段数；超过四段非法）
   */
  level: number;
  title: string;
  /**
   * Parent title chain (excluding self)
   *
   * 父项标题链（不含自身）
   */
  parentPath: string[];
  /**
   * Fields declared by this item (raw values before inheritance; empty cell / invalid value = undeclared)
   *
   * 本项声明的字段（继承前的原始值；空单元格/非法值 = 未声明）
   */
  fields: LedgerFields;
}

const LEDGER_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type LedgerKey = (typeof LEDGER_KEYS)[number];

/**
 * Field value -> cell text (undeclared = empty string)
 *
 * 字段值 → 单元格文本（未声明 = 空串）
 */
function ledgerCellText(k: LedgerKey, f: LedgerFields): string {
  switch (k) {
    case "项目":
      return f.project ?? "";
    case "角色":
      return f.roles.join(",");
    case "类型":
      return f.type ?? "";
    case "计划开始":
      return f.planStartDay !== undefined ? dayToString(f.planStartDay) : "";
    case "计划结束":
      return f.planEndDay !== undefined ? dayToString(f.planEndDay) : "";
  }
}

/**
 * Comparable domain value of a field (undefined = undeclared)
 *
 * 字段的比较域值（undefined = 未声明）
 */
function ledgerFieldValue(
  k: LedgerKey,
  f: LedgerFields,
): string | string[] | number | undefined {
  switch (k) {
    case "项目":
      return f.project;
    case "角色":
      return f.roles;
    case "类型":
      return f.type;
    case "计划开始":
      return f.planStartDay;
    case "计划结束":
      return f.planEndDay;
  }
}

/**
 * Parse a single cell into a domain value (for write-back comparison)
 *
 * 单列单元格解析为域值（写回比较用）
 */
function parsedLedgerCell(k: LedgerKey, raw: string): LedgerFields {
  const f: LedgerFields = { roles: [] };
  applyLedgerCell(k, raw, f);
  return f;
}

/**
 * Cell text -> field value (absorbed into fields). Invalid values in known columns count as missing:
 * they enter no field and are not cleaned - the cell's original text stays in the table, nothing is silently dropped.
 *
 * 单元格文本 → 字段值（吸收进 fields）。已知列的非法值视同缺失：
 * 不进字段、也不清洗——单元格原文保留在表格里，不静默丢失。
 */
function applyLedgerCell(k: LedgerKey, raw: string, f: LedgerFields): void {
  const v = configCellValue(raw);
  switch (k) {
    case "项目":
      if (v) f.project = v;
      return;
    case "角色":
      f.roles = normalizeRoles(v);
      return;
    case "类型":
      if (v) f.type = v;
      return;
    case "计划开始":
    case "计划结束":
      if (!LEDGER_DATE_RE.test(v) || dayToString(parseDay(v)) !== v) return;
      if (k === "计划开始") f.planStartDay = parseDay(v);
      else f.planEndDay = parseDay(v);
      return;
  }
}

/**
 * Read the name cell: trim/unescape only (hierarchy lives in the separate outline-number column)
 *
 * 名称单元格读取：只做去内边距/反转义（层级在独立的「层级编号」列）
 */
function readLedgerTitleCell(raw: string): string {
  return configCellValue(raw);
}

/**
 * Read the outline-number cell: trim/unescape only; grammar validation happens later
 *
 * 层级编号单元格读取：只做去内边距/反转义；语法校验在后
 */
function readLedgerOutlineCell(raw: string): string {
  return configCellValue(raw);
}

/**
 * Padding for ledger cell write-back: reuse the original ASCII whitespace style (not \s - values must never be swallowed as padding)
 *
 * 台账单元格写回的内边距：沿用原文的 ASCII 空白风格（不用 \s——值不能被当内边距吞掉）
 */
function padCellLike(raw: string, text: string): string {
  if (!raw.trim()) return ` ${text} `;
  const lead = /^[ \t]*/.exec(raw)![0];
  const trail = /[ \t]+$/.exec(raw)![0];
  return lead + text + trail;
}

/**
 * Field domain-value equality (undeclared undefined equals empty string; roles compared as arrays)
 *
 * 字段域值相等判断（未声明 undefined 与空串等价；角色按数组）
 */
function ledgerColEquals(k: LedgerKey, a: unknown, b: unknown): boolean {
  if (k === "角色") return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
  return (a ?? "") === (b ?? "");
}

/**
 * A ledger table row (parsing and write-back share the same positioning). Non-item rows
 * (empty title) carry no outline semantics and are only preserved/moved with their block.
 *
 * 台账表格行（解析与写回共用同一套定位）。非工作项行（空标题）不参与层级，
 * 只随所在块保留/搬移。
 */
interface LedgerRow {
  line: number;
  /**
   * Split structure of the row (cell raw text keeps "\|" escapes and padding; write-back swaps only the target cell)
   *
   * 行的切分结构（单元格原文保留 `\|` 转义与内边距；写回只换目标单元格）
   */
  row: ConfigTableRow;
  title: string;
  /**
   * Raw (trimmed) outline-number cell text
   *
   * 层级编号单元格原文（去内边距）
   */
  outlineRaw: string;
  /**
   * Parsed outline number (canonical spelling of the stored value; "" for non-items/invalid)
   *
   * 解析后的层级编号（存储值的规范拼写；非工作项/非法行为 ""）
   */
  outline: string;
  /**
   * Parsed segments (empty for non-items/invalid)
   *
   * 解析后的段数组（非工作项/非法行为空）
   */
  segments: number[];
  /**
   * Whether the row is a valid work item (non-empty title + valid outline + existing parent)
   *
   * 是否为合法工作项（非空标题 + 合法编号 + 父项存在）
   */
  valid: boolean;
  level: number;
  /**
   * Parent outline number ("" = top level)
   *
   * 父项层级编号（"" = 顶级）
   */
  parentOutline: string;
  parentPath: string[];
  /**
   * Canonical outline number computed from the tree + document sibling order
   *
   * 按树 + 文档同级顺序算出的规范层级编号
   */
  canonical: string;
}

interface LedgerTableScan {
  /**
   * Header row (0-based); no ledger table = -1
   *
   * 表头行（0 基）；无台账表 = -1
   */
  headerLine: number;
  headerRow: ConfigTableRow | null;
  /**
   * Index of the work-item name column
   *
   * 「工作项」列下标
   */
  nameIdx: number;
  /**
   * Index of the outline-number column (missing = -1)
   *
   * 「层级编号」列下标（缺列 = -1）
   */
  outlineIdx: number;
  /**
   * Index of each known field column (missing from the header = -1)
   *
   * 已知字段列下标（表头缺列 = -1）
   */
  colIdx: Record<LedgerKey, number>;
  /**
   * Original spelling of known columns in the document (indexed by canonical key; en documents record original spellings for write-back reuse; missing column = "")
   *
   * 已知列在文档中的原文拼写（按规范键索引；en 文档记录原拼写供写回沿用；缺列 = ""）
   */
  spelling: Record<LedgerKey, string>;
  /**
   * Original spelling of the work-item name column / outline-number column (no table = "")
   *
   * 「工作项」/「层级编号」列的原文拼写（无表 = ""）
   */
  titleSpelling: string;
  outlineSpelling: string;
  /**
   * Alignment row after the header (optional = -1); filled in sync when adding columns
   *
   * 表头后的对齐行（可缺 = -1）；补列时同步补齐
   */
  alignLine: number;
  /**
   * All table rows in the data region (empty-name rows included - for write-back positioning, skipped during parsing)
   *
   * 数据区内的全部表格行（含空名称行——写回定位用，解析时跳过）
   */
  rows: LedgerRow[];
  /**
   * Format issues found while building the tree
   *
   * 建树时发现的格式问题
   */
  issues: LedgerIssue[];
  /**
   * Canonical DFS path keys of all valid work items (used by the correction command)
   *
   * 全部合法工作项的规范 DFS 路径键（校正命令用）
   */
  canonicalOrder: string[];
  /**
   * End of the data region (exclusive) = the first line that is neither a table row nor a blank/comment line; everything after is the reserved region
   *
   * 数据区结束（exclusive）＝首个既非表格行也非空行/注释行的行，其后全是保留区
   */
  regionEnd: number;
}

/**
 * Build the work-item tree from the outline-number column + document order:
 * - the outline prefix decides parent/level; sibling order = document row order;
 * - the stored last segment is a cache: canonical numbers are computed from the tree and
 *   compared with the stored values (differences are fixable);
 * - invalid/duplicate/missing-parent rows are excluded from the model and reported;
 * - title paths are the journal-matching keys, so same-parent duplicate titles are an error.
 *
 * 从「层级编号」列 + 文档行序建工作项树：
 * - 编号前缀决定父级/层级；同级顺序 = 文档行序；
 * - 存储的最后一段是缓存：按树算出规范编号并与存储值比较（差异可自动修）；
 * - 非法/重复/缺父号的行不进模型、只报问题；
 * - 标题路径是周记匹配键，同父同名是错误。
 */
function buildLedgerTree(scan: LedgerTableScan): void {
  if (scan.outlineIdx < 0) {
    // Without the mandatory column, non-empty rows cannot be modeled; one issue is enough.
    // 缺必填列时非空行无法建模；报一条总问题即可。
    return;
  }
  // 1. Parse the outline cell of every non-empty row
  // 1. 解析每个非空行的编号单元格
  for (const r of scan.rows) {
    if (!r.title) continue;
    const raw = r.outlineRaw;
    if (!raw) {
      scan.issues.push({ code: "outlineMissing", severity: "error", line: r.line, title: r.title });
      continue;
    }
    if (!LEDGER_OUTLINE_RE.test(raw)) {
      scan.issues.push({
        code: "outlineInvalid",
        severity: "error",
        line: r.line,
        title: r.title,
        outline: raw,
      });
      continue;
    }
    const segments = raw.split(".").map((s) => Number(s));
    r.outline = raw;
    r.segments = segments;
    r.level = segments.length;
    r.parentOutline = segments.slice(0, -1).join(".");
    r.valid = true;
  }
  // 2. Duplicate stored numbers make parent links ambiguous
  // 2. 存储编号重复会让父链歧义
  const byOutline = new Map<string, LedgerRow[]>();
  for (const r of scan.rows) {
    if (!r.valid || !r.title) continue;
    const arr = byOutline.get(r.outline);
    if (arr) arr.push(r);
    else byOutline.set(r.outline, [r]);
  }
  const unique = new Map<string, LedgerRow>();
  for (const [outline, rows] of byOutline) {
    if (rows.length > 1) {
      for (const r of rows) {
        r.valid = false;
        scan.issues.push({
          code: "outlineDuplicate",
          severity: "error",
          line: r.line,
          title: r.title,
          outline,
        });
      }
    } else {
      unique.set(outline, rows[0]);
    }
  }
  // 3. Propagate missing parents (a parent invalidated above also invalidates its descendants)
  // 3. 缺父号传播（上面被判定非法的父项也会让后代失效）
  let changed = true;
  while (changed) {
    changed = false;
    for (const r of scan.rows) {
      if (!r.valid || !r.title) continue;
      if (r.parentOutline && !unique.has(r.parentOutline)) {
        r.valid = false;
        unique.delete(r.outline);
        scan.issues.push({
          code: "outlineParentMissing",
          severity: "error",
          line: r.line,
          title: r.title,
          outline: r.outline,
          parentOutline: r.parentOutline,
        });
        changed = true;
      }
    }
  }
  // 4. Children in document order (sibling order = row order)
  // 4. 子项按文档行序（同级顺序 = 行序）
  const children = new Map<string, LedgerRow[]>();
  for (const r of scan.rows) {
    if (!r.valid || !r.title) continue;
    const arr = children.get(r.parentOutline);
    if (arr) arr.push(r);
    else children.set(r.parentOutline, [r]);
  }
  // 5. DFS: parent paths, canonical numbers, canonical order
  // 5. DFS：父链、规范编号、规范顺序
  const canonicalItems: LedgerRow[] = [];
  const visit = (r: LedgerRow, parentPath: string[], canonical: string): void => {
    r.parentPath = parentPath;
    r.canonical = canonical;
    canonicalItems.push(r);
    const kids = children.get(r.outline) ?? [];
    kids.forEach((k, i) => visit(k, parentPath.concat(r.title), `${canonical}.${i + 1}`));
  };
  (children.get("") ?? []).forEach((r, i) => visit(r, [], String(i + 1)));
  // 6. Stale numbers (fixable), physical order vs canonical DFS (fixable), duplicate title paths (error)
  // 6. 编号过期（可修）、物理行序 vs 规范 DFS（可修）、同父同名路径（错误）
  const documentItems = scan.rows.filter((r) => r.valid && !!r.title);
  for (const r of documentItems) {
    if (r.outline !== r.canonical) {
      scan.issues.push({
        code: "outlineStale",
        severity: "fixable",
        line: r.line,
        title: r.title,
        outline: r.outline,
        expected: r.canonical,
      });
    }
  }
  const canonicalLines = canonicalItems.map((r) => r.line);
  const documentLines = documentItems.map((r) => r.line);
  if (
    canonicalLines.length !== documentLines.length ||
    canonicalLines.some((l, i) => l !== documentLines[i])
  ) {
    const at = canonicalLines.find((l, i) => documentLines[i] !== l);
    scan.issues.push({
      code: "outlineOrder",
      severity: "fixable",
      line: at ?? canonicalLines[0] ?? scan.headerLine,
    });
  }
  const seen = new Set<string>();
  for (const r of canonicalItems) {
    const key = pathKey(r.parentPath.concat(r.title));
    if (seen.has(key)) {
      scan.issues.push({
        code: "titleDuplicate",
        severity: "error",
        line: r.line,
        title: r.title,
        outline: r.canonical,
      });
    } else {
      seen.add(key);
    }
  }
  scan.canonicalOrder = canonicalItems.map((r) => pathKey(r.parentPath.concat(r.title)));
}

/**
 * Locate the ledger table and parse all data rows (shared by parsing and write-back; only the first table with a
 * work-item name-column header counts - header names are compared after normalizeLedgerKey normalization:
 * zh exact, en aliases dual-recognized).
 *
 * 定位台账表格并解析全部数据行（解析与写回共用；只认第一张含「工作项」表头的表格——
 * 表头名经 normalizeLedgerKey 归一化后比对：zh 精确、en 别名双认） */
function scanLedgerTable(lines: string[]): LedgerTableScan {
  const scan: LedgerTableScan = {
    headerLine: -1,
    headerRow: null,
    nameIdx: -1,
    outlineIdx: -1,
    colIdx: { "项目": -1, "角色": -1, "类型": -1, "计划开始": -1, "计划结束": -1 },
    spelling: { "项目": "", "角色": "", "类型": "", "计划开始": "", "计划结束": "" },
    titleSpelling: "",
    outlineSpelling: "",
    alignLine: -1,
    rows: [],
    issues: [],
    canonicalOrder: [],
    regionEnd: lines.length,
  };
  for (let i = 0; i < lines.length; i++) {
    const hr = splitConfigTableRow(lines[i]);
    if (!hr) continue;
    const nameIdx = hr.cells.findIndex(
      (c) => normalizeLedgerKey(configCellValue(c)) === LEDGER_TITLE_COL,
    );
    if (nameIdx < 0) continue;
    scan.headerLine = i;
    scan.headerRow = hr;
    scan.nameIdx = nameIdx;
    scan.titleSpelling = configCellValue(hr.cells[nameIdx]);
    scan.outlineIdx = hr.cells.findIndex(
      (c) => normalizeLedgerKey(configCellValue(c)) === LEDGER_OUTLINE_COL,
    );
    scan.outlineSpelling =
      scan.outlineIdx >= 0 ? configCellValue(hr.cells[scan.outlineIdx]) : "";
    for (const k of LEDGER_KEYS) {
      scan.colIdx[k] = hr.cells.findIndex((c) => normalizeLedgerKey(configCellValue(c)) === k);
      scan.spelling[k] = scan.colIdx[k] >= 0 ? configCellValue(hr.cells[scan.colIdx[k]]) : "";
    }
    if (scan.outlineIdx < 0) {
      scan.issues.push({ code: "outlineMissingColumn", severity: "error", line: i });
    }
    let j = i + 1;
    for (; j < lines.length; j++) {
      const l = lines[j];
      // Blank lines are transparent (hand-edited blank lines do not truncate the table)
      // 空行透明（手改空行不截断表格）
      if (!l.trim()) continue;
      const r = splitConfigTableRow(l);
      if (!r) {
        // HTML comment lines are transparent (commented-out rows are neither parsed nor truncate the table)
        // 注释行透明（注释掉的行不解析也不截断表格）
        if (/^\s*<!--/.test(l)) continue;
        // Any other non-table line ends the data region; everything after it is the reserved region
        // 其余非表格行 = 数据区结束，其后全是保留区
        break;
      }
      if (isConfigAlignmentRow(r.cells)) {
        if (scan.alignLine < 0) scan.alignLine = j;
        continue;
      }
      const nameRaw = scan.nameIdx < r.cells.length ? r.cells[scan.nameIdx] : "";
      const outlineRaw =
        scan.outlineIdx >= 0 && scan.outlineIdx < r.cells.length
          ? readLedgerOutlineCell(r.cells[scan.outlineIdx])
          : "";
      scan.rows.push({
        line: j,
        row: r,
        title: readLedgerTitleCell(nameRaw),
        outlineRaw,
        outline: "",
        segments: [],
        valid: false,
        level: 0,
        parentOutline: "",
        parentPath: [],
        canonical: "",
      });
    }
    scan.regionEnd = j;
    buildLedgerTree(scan);
    break;
  }
  return scan;
}

/**
 * Parse the ledger body with diagnostics: items = valid work items in document order; issues =
 * non-localized format problems for the validation hooks/correction command.
 *
 * 解析台账正文并带诊断：items = 文档序的合法工作项；issues = 未本地化的格式问题，
 * 供校验钩子/校正命令消费。
 */
export function parseLedgerDetailed(
  file: string,
  body: string,
): { items: LedgerItem[]; issues: LedgerIssue[] } {
  const scan = scanLedgerTable(body.split(/\r?\n/));
  const items: LedgerItem[] = [];
  for (const r of scan.rows) {
    if (!r.valid || !r.title) continue;
    const fields: LedgerFields = { roles: [] };
    for (const k of LEDGER_KEYS) {
      const idx = scan.colIdx[k];
      if (idx >= 0 && idx < r.row.cells.length) applyLedgerCell(k, r.row.cells[idx], fields);
    }
    items.push({ file, line: r.line, outline: r.outline, level: r.level, title: r.title, parentPath: r.parentPath, fields });
  }
  return { items, issues: scan.issues };
}

/**
 * Parse the ledger body into a list of work items (document order; invalid/duplicate/missing-parent rows are excluded)
 *
 * 解析台账正文为工作项列表（文档顺序；非法/重复/缺父号的行不进列表）
 */
export function parseLedger(file: string, body: string): LedgerItem[] {
  return parseLedgerDetailed(file, body).items;
}

/**
 * Find a work item's data-row line number by "parent-chain path + title" in the ledger lines; -1 if absent
 *
 * 在台账行数组中按"父链路径 + 标题"找工作项数据行行号；无则 -1
 */
export function findLedgerItem(lines: string[], parentPath: string[], title: string): number {
  const scan = scanLedgerTable(lines);
  const hit = scan.rows.find(
    (r) => r.valid && !!r.title && r.title === title && pathKey(r.parentPath) === pathKey(parentPath),
  );
  return hit ? hit.line : -1;
}

/**
 * Build a standard data row from an outline number and fields (undeclared = empty cell); canonical
 * column order = outline, title, then LEDGER_KEYS.
 *
 * 由层级编号与字段生成标准数据行（未声明 = 空单元格）；规范列序 = 编号、标题、字段。
 */
export function formatLedgerItem(outline: string, title: string, f: LedgerFields): string {
  const cells = [configEscapeCell(outline), configEscapeCell(title)];
  for (const k of LEDGER_KEYS) cells.push(configEscapeCell(ledgerCellText(k, f)));
  return `| ${cells.join(" | ")} |`;
}

/**
 * Build a data row following the header's column order (unknown columns get empty cells, keeping the table rectangular)
 *
 * 按表头列序生成数据行（未知列补空单元格，保持表格矩形）
 */
function buildLedgerRowLine(
  scan: LedgerTableScan,
  outline: string,
  title: string,
  f: LedgerFields,
): string {
  const header = scan.headerRow as ConfigTableRow;
  const cells: string[] = [];
  for (let p = 0; p < header.cells.length; p++) {
    if (p === scan.outlineIdx) {
      cells.push(configEscapeCell(outline));
      continue;
    }
    if (p === scan.nameIdx) {
      cells.push(configEscapeCell(title));
      continue;
    }
    const name = configCellValue(header.cells[p]);
    // Column names compared after normalization: zh exact match, en aliases accepted both ways (en documents write field values in the existing column order; the header row is untouched)
    // 列名经归一化比对：zh 精确、en 别名双认（en 文档按既有列序写入字段值，表头行不动）
    const k = (LEDGER_KEYS as readonly string[]).indexOf(normalizeLedgerKey(name));
    cells.push(configEscapeCell(k >= 0 ? ledgerCellText(LEDGER_KEYS[k], f) : ""));
  }
  return `| ${cells.join(" | ")} |`;
}

/**
 * Add a column when the header lacks it and a value must be written: append the column to the header, the alignment
 * row, and empty cells to all data rows (only completes the rectangle, no content lost).
 * The new column's header spelling comes from labels, indexed by the key's position in LEDGER_KEYS (default = the zh
 * canonical value). Callers pass the en header labels for an en document, so the added header cell never mixes a zh
 * spelling into an en header; existing header cells are never touched.
 *
 * 表头缺列且要写入值时补列：表头加列、对齐行与全部数据行补空单元格（只补齐矩形，内容不丢）。
 * 新列表头拼写取自 labels，按键在 LEDGER_KEYS 中的序取词（缺省 = zh 规范值）。en 文档由调用方传入 en 表头标签，
 * 故补入的表头单元格不会把 zh 拼写混进 en 表头；既有表头单元格一律不动。 */
function ensureLedgerColumn(
  out: string[],
  scan: LedgerTableScan,
  k: LedgerKey,
  labels?: LedgerHeaderLabels,
): LedgerTableScan {
  const hrow = splitConfigTableRow(out[scan.headerLine])!;
  const idx = hrow.cells.length;
  const spell = labels?.keys[(LEDGER_KEYS as readonly string[]).indexOf(k)] ?? k;
  hrow.cells.push(` ${spell} `);
  out[scan.headerLine] = joinConfigTableRow(hrow);
  if (scan.alignLine >= 0) {
    const arow = splitConfigTableRow(out[scan.alignLine])!;
    while (arow.cells.length < idx) arow.cells.push("  ");
    arow.cells.push("---");
    out[scan.alignLine] = joinConfigTableRow(arow);
  }
  for (const r of scan.rows) {
    const rrow = splitConfigTableRow(out[r.line])!;
    while (rrow.cells.length < idx) rrow.cells.push("  ");
    if (rrow.cells.length === idx) rrow.cells.push("  ");
    out[r.line] = joinConfigTableRow(rrow);
  }
  return scanLedgerTable(out);
}

/**
 * Rewrite stale outline numbers in place (cell-only, no row moves). Error-level issues block the
 * rewrite and are returned as-is; `outlineOrder` is reported but not fixed here (the correction
 * command reorders rows first). Idempotent when clean.
 *
 * 原地重写过期层级编号（只改单元格、不移动行）。error 级问题阻止重写并原样返回；
 * `outlineOrder` 只报不修（校正命令先重排行）。已规范时幂等。
 */
export function normalizeLedgerOutline(lines: string[]): {
  lines: string[];
  changed: boolean;
  issues: LedgerIssue[];
} {
  const scan = scanLedgerTable(lines);
  if (scan.headerLine < 0) return { lines, changed: false, issues: [] };
  if (scan.issues.some((i) => i.severity === "error")) {
    return { lines, changed: false, issues: scan.issues };
  }
  const out = [...lines];
  let changed = false;
  for (const r of scan.rows) {
    if (!r.valid || !r.title || !r.canonical || r.outline === r.canonical) continue;
    const cells = [...r.row.cells];
    while (cells.length <= scan.outlineIdx) cells.push("  ");
    cells[scan.outlineIdx] = padCellLike(cells[scan.outlineIdx] ?? "", r.canonical);
    out[r.line] = joinConfigTableRow({ ...r.row, cells });
    changed = true;
  }
  const remaining = scan.issues.filter((i) => i.code === "outlineOrder");
  return { lines: out, changed, issues: remaining };
}

/**
 * Full correction used by the explicit command: reorder rows to canonical DFS when the physical
 * order disagrees with the tree, then rewrite stale numbers. Ambiguous issues (invalid/duplicate/
 * missing parent/same-parent duplicate title) are never guessed: they are returned for the user.
 *
 * 校正命令的完整修复：物理行序与树不一致时先按规范 DFS 重排，再重写过期编号。
 * 歧义问题（非法/重复/缺父号/同父同名）绝不猜：原样返回给用户决策。
 */
export function correctLedgerOutline(lines: string[]): {
  lines: string[];
  changed: boolean;
  issues: LedgerIssue[];
  error?: string;
} {
  let scan = scanLedgerTable(lines);
  if (scan.headerLine < 0) {
    return { lines, changed: false, issues: [], error: "台账中没有工作项表格" };
  }
  if (scan.issues.some((i) => i.severity === "error")) {
    return { lines, changed: false, issues: scan.issues };
  }
  let out = lines;
  let changed = false;
  if (scan.issues.some((i) => i.code === "outlineOrder")) {
    const reordered = reorderLedgerRows(out, scan.canonicalOrder);
    if (reordered.error) {
      return { lines, changed: false, issues: scan.issues, error: reordered.error };
    }
    out = reordered.lines;
    changed = reordered.changed;
    scan = scanLedgerTable(out);
    if (scan.issues.some((i) => i.severity === "error")) {
      return { lines, changed: false, issues: scan.issues };
    }
  }
  const norm = normalizeLedgerOutline(out);
  if (norm.issues.some((i) => i.severity === "error")) {
    return { lines, changed: false, issues: norm.issues };
  }
  return { lines: norm.lines, changed: changed || norm.changed, issues: norm.issues };
}

/**
 * Add/update one work item in the ledger lines (pure function, table storage, surgical).
 * - Update: stale outline numbers are normalized first (cell-only), then only changed target
 *   cells (name/known fields) are rewritten; bad values/unknown columns/other rows/the reserved
 *   region stay byte-for-byte. Rename = swap only the name cell and keep the outline number.
 * - Insert: the new outline number is the next number under the parent (or next top-level);
 *   the row is inserted after the parent's current physical block (table stays contiguous).
 *   No table: create header + alignment + first row; a child without a table/parent is an error.
 * Returns headingLine = the target data row's line number (0-based); issues non-empty means the
 * caller must not write (error-level).
 *
 * 在台账行数组中新增/更新一个工作项（纯函数，表格存储，外科手术式）。
 * - 更新：先原地规范化过期编号，再只改有变化的目标单元格（名称/已知字段）；坏值/未知列/
 *   其余行/保留区逐字节保留。改名 = 只换名称单元格并保留层级编号。
 * - 新增：编号 = 父项下的下一个子序号（或下一个顶级序号）；行插到父项当前物理块之后
 *   （表格保持连续）。无表：建表头 + 对齐行 + 首行；子项无表/无父 = 错误。
 * 返回 headingLine = 目标数据行行号（0 基）；issues 非空（error 级）时调用方不得写入。
 */
export function upsertLedgerItem(
  lines: string[],
  parentPath: string[],
  title: string,
  fields: LedgerFields,
  newTitle?: string,
  labels?: LedgerHeaderLabels,
): { lines: string[]; headingLine: number; issues: LedgerIssue[] } {
  let out = [...lines];
  let scan = scanLedgerTable(out);
  if (scan.headerLine < 0) {
    // A child cannot exist without its parent rows; callers validate this, the pure core protects itself too.
    // 子项不能没有父项行存在；调用方会校验，纯函数自己也兜底。
    if (parentPath.length > 0) {
      return {
        lines: out,
        headingLine: -1,
        issues: [
          {
            code: "outlineParentMissing",
            severity: "error",
            title,
            parentOutline: parentPath.join(" / "),
          },
        ],
      };
    }
    // Create table when none exists (header spelling parameterized: default zh canonical values; en callers pass LEDGER_HEADER_LABELS_EN)
    // 无表建表（表头拼写参数化：缺省 zh 规范值；en 调用方传 LEDGER_HEADER_LABELS_EN）
    const lb = labels ?? LEDGER_HEADER_LABELS_ZH;
    while (out.length && !out[out.length - 1].trim()) out.pop();
    out.push(
      "",
      `| ${[lb.outlineCol, lb.titleCol, ...lb.keys].join(" | ")} |`,
      `|${[lb.outlineCol, lb.titleCol, ...lb.keys].map(() => "---").join("|")}|`,
      formatLedgerItem("1", title, fields),
    );
    return { lines: out, headingLine: out.length - 1, issues: [] };
  }
  // Normalize stale numbers before any structural read; error-level issues block the write.
  // 任何结构读取前先规范化过期编号；error 级问题阻止写入。
  const norm = normalizeLedgerOutline(out);
  if (norm.issues.some((i) => i.severity === "error")) {
    return { lines, headingLine: -1, issues: norm.issues };
  }
  out = norm.lines;
  scan = scanLedgerTable(out);
  if (scan.outlineIdx < 0) {
    return { lines, headingLine: -1, issues: scan.issues };
  }
  const isTarget = (r: LedgerRow) =>
    r.valid && !!r.title && pathKey(r.parentPath) === pathKey(parentPath) && r.title === title;
  const hit = scan.rows.find(isTarget);
  if (hit) {
    // ---- Update: add missing columns first (append-only, nothing lost), then compare cell by cell and write only changed cells ----
    // ---- 更新：缺列先补（内容只补不丢），再逐格比较、只写有变化的单元格 ----
    for (const k of LEDGER_KEYS) {
      if (scan.colIdx[k] < 0 && ledgerCellText(k, fields) !== "") {
        scan = ensureLedgerColumn(out, scan, k, labels);
      }
    }
    // Column insertion adds/removes no rows; line numbers and parent chains stay intact
    // 补列不增删行，行号与父链不变
    const row = scan.rows.find(isTarget)!;
    const cells = [...row.row.cells];
    let dirty = false;
    if (newTitle !== undefined && newTitle !== title) {
      cells[scan.nameIdx] = padCellLike(cells[scan.nameIdx] ?? "", configEscapeCell(newTitle));
      dirty = true;
    }
    for (const k of LEDGER_KEYS) {
      const idx = scan.colIdx[k];
      // Column missing and nothing to write (columns needing values were added above)
      // 缺列且无需写值（需要写的列已在上面补齐）
      if (idx < 0) continue;
      const cur =
        idx < cells.length ? ledgerFieldValue(k, parsedLedgerCell(k, cells[idx])) : undefined;
      if (ledgerColEquals(k, cur, ledgerFieldValue(k, fields))) continue;
      while (cells.length <= idx) cells.push("  ");
      cells[idx] = padCellLike(cells[idx], configEscapeCell(ledgerCellText(k, fields)));
      dirty = true;
    }
    if (dirty) out[row.line] = joinConfigTableRow({ ...row.row, cells });
    return { lines: out, headingLine: row.line, issues: norm.issues };
  }
  // ---- Insert: add missing columns first, then compute the next outline number and the insertion point ----
  // ---- 新增：先补列，再算下一个编号与插入点 ----
  for (const k of LEDGER_KEYS) {
    if (scan.colIdx[k] < 0 && ledgerCellText(k, fields) !== "") {
      scan = ensureLedgerColumn(out, scan, k, labels);
    }
  }
  const parent = parentPath.length
    ? scan.rows.find(
        (r) =>
          r.valid &&
          !!r.title &&
          pathKey(r.parentPath.concat(r.title)) === pathKey(parentPath),
      )
    : undefined;
  if (parentPath.length && !parent) {
    return {
      lines: out,
      headingLine: -1,
      issues: [
        {
          code: "outlineParentMissing",
          severity: "error",
          title,
          parentOutline: parentPath.join(" / "),
        },
      ],
    };
  }
  const newOutline = parent
    ? `${parent.outline}.${
        scan.rows.filter((r) => r.valid && !!r.title && r.parentOutline === parent.outline).length + 1
      }`
    : String(scan.rows.filter((r) => r.valid && !!r.title && r.parentOutline === "").length + 1);
  let at: number;
  if (parent) {
    at = parent.line + 1;
    for (const r of scan.rows) {
      if (r.line < at) continue;
      // Stop at the next item at the parent's level or shallower; non-items and deeper items stay in the block
      // 停在下一位同级或更浅的工作项；非工作项与更深项留在块内
      if (r.valid && !!r.title && r.level <= parent.level) break;
      at = r.line + 1;
    }
  } else {
    at = scan.rows.length
      ? scan.rows[scan.rows.length - 1].line + 1
      : scan.alignLine >= 0
        ? scan.alignLine + 1
        : scan.headerLine + 1;
  }
  out.splice(at, 0, buildLedgerRowLine(scan, newOutline, title, fields));
  // Final in-place normalization: the inserted row may shift sibling numbers in an
  // order-inconsistent table; line numbers do not move.
  // 插入后原地规范化：行序不一致的表里，新行可能改变同级编号；行号不移动。
  const finalNorm = normalizeLedgerOutline(out);
  if (finalNorm.issues.some((i) => i.severity === "error")) {
    return { lines, headingLine: -1, issues: finalNorm.issues };
  }
  return { lines: finalNorm.lines, headingLine: at, issues: finalNorm.issues };
}

/**
 * Ledger row reordering (pure function, surgical): reorder the table's data region by orderedKeys (the
 * target document order of all work-item keys); written back in one shot when Gantt sort mode exits.
 * - orderedKeys must be exactly the ledger's full work-item set (multiset equality; duplicates consumed one by one
 *   in document order);
 * - the new order must preserve each item's parent chain = same-level reordering only (cross-level/broken-chain
 *   orders are rejected and returned as-is);
 * - row text is preserved byte-for-byte except the derived outline-number cells (sibling numbers change with the
 *   order and are rewritten in place): name/field cells, unknown columns and padding untouched; comment rows and
 *   non-item rows (empty-name rows etc.) inside the data region move with their subtree block as a whole; nothing
 *   outside the table (before the header / reserved region) is touched. Pure blank lines are the exception:
 *   blank lines in the data region carry no parsing semantics (parsing is transparent to them, stripping loses no
 *   observable information), so they are stripped from block slices at assembly and the data region is rebuilt as one
 *   contiguous table - otherwise the last item's trailing blank line would be dragged into the middle of the table
 *   and break it; the run of trailing blank lines right before the reserved-region marker heading is re-padded
 *   verbatim at the table end, keeping the whitespace semantics.
 * Returns changed = whether an actual change was produced; error non-empty = write-back rejected (lines returned as-is).
 *
 * 台账行序重排（纯函数，外科手术式）：按 orderedKeys（全部工作项键的
 * 目标文档序）重排表格数据区，甘特排序模式退出时一次性写回。
 * - orderedKeys 必须恰为台账全部工作项（多集相等；重名按文档序逐个消费）；
 * - 新序必须保持每项原父链 = 只允许同级内重排（跨级/断链序一律拒绝、原样返回）；
 * - 行文本逐字节保留，唯一例外是派生的层级编号单元格（同级编号随行序变化、原地重写）：
 *   名称/字段单元格、未知列、内边距不动；数据区内的注释行与
 *   非工作项行（空名称行等）随所在子树块整体搬移；表格外（表头前/保留区）不触碰。
 *   纯空行例外：数据区内的空行没有解析语义（解析对空行透明，剥离不损失可
 *   观察信息），组装时从块切片中剥离，换数据区恒连续成表——否则末位项的块尾空行
 *   会被拖进表格中间断表；「## 保留区」紧前的尾随空行串原样垫回表尾，留白语义不变。
 * 返回 changed = 是否产生实际变化；error 非空 = 拒绝写回（lines 原样返回）。
 */
export function reorderLedgerRows(
  lines: string[],
  orderedKeys: string[],
): { lines: string[]; changed: boolean; error?: string } {
  const scan = scanLedgerTable(lines);
  if (scan.headerLine < 0) return { lines, changed: false, error: "台账中没有工作项表格" };
  if (scan.issues.some((i) => i.severity === "error")) {
    return { lines, changed: false, error: "台账层级编号存在问题，未写回（请先运行「校正层级编号」）" };
  }
  const isItemRow = (r: LedgerRow) => r.valid && !!r.title;
  // Subtree block: from this item's row up to (exclusive) the next work-item row in the data region whose level is <= its own -
  // descendant rows, comment rows and non-item rows move with the block as a whole (pure blank lines are stripped at assembly);
  // sibling blocks exactly tile the parent block, leaving no trailing gap
  // 子树块：本项行起，至数据区内下一个层级 ≤ 自身的工作项行止（exclusive）——块内的
  // 后代行、注释行与非工作项行随块整体搬移（纯空行在组装时剥离）；兄弟块恰好
  // 连续铺满父项块，无尾隙
  interface Piece {
    key: string;
    line: number;
    level: number;
    endLine: number;
    /**
     * Line number of the first child in original order (no children = endLine)
     *
     * 原始序首个子项行号（无子项 = endLine）
     */
    childLine: number;
    path: string[];
  }
  const pieces: Piece[] = [];
  const rows = scan.rows;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!isItemRow(r)) continue;
    let endLine = scan.regionEnd;
    let childLine = scan.regionEnd;
    let childSeen = false;
    for (let j = i + 1; j < rows.length; j++) {
      const q = rows[j];
      if (isItemRow(q) && q.level <= r.level) {
        // Shallower non-item rows (e.g. empty names) do not cut the block; they move with it
        // 浅的非工作项行（空名称等）不截块，随块走
        endLine = q.line;
        break;
      }
      if (!isItemRow(q)) continue;
      if (!childSeen && isItemRow(q)) {
        childLine = q.line;
        childSeen = true;
      }
    }
    pieces.push({
      key: pathKey(r.parentPath.concat(r.title)),
      line: r.line,
      level: r.level,
      endLine,
      childLine: childSeen ? childLine : endLine,
      path: r.parentPath.concat(r.title),
    });
  }
  // Consume-by-key matching (duplicate names consumed one by one in document order); list vs ledger mismatch = reject (guards against concurrent edits mis-ordering)
  // 按键消费式匹配（重名按文档序逐个占用）；清单与台账不一致 = 拒绝（防并发修改错排）
  const mismatch = "排序结果与台账当前内容不一致（台账可能已被外部修改），未写回";
  const pool = pieces.slice();
  const seq: Piece[] = [];
  for (const k of orderedKeys) {
    const at = pool.findIndex((p) => p.key === k);
    if (at < 0) return { lines, changed: false, error: mismatch };
    seq.push(pool[at]);
    pool.splice(at, 1);
  }
  if (pool.length) return { lines, changed: false, error: mismatch };
  // Tree validity: the new order must be a legal DFS order and every item's parent chain must match the original table (interaction constraint = same-level reordering only)
  // 树有效性：新序必须是合法 DFS 序且每项父链与原表一致（交互约束 = 只许同级重排）
  const stack: Piece[] = [];
  for (const it of seq) {
    while (stack.length && stack[stack.length - 1].level >= it.level) stack.pop();
    const expect = stack.length ? pathKey(stack[stack.length - 1].path) : "";
    if (expect !== pathKey(it.path.slice(0, -1))) {
      return { lines, changed: false, error: "排序只能在工作项的同级内进行（不允许跨级移动），未写回" };
    }
    stack.push(it);
  }
  // Assembly: everything before the first work-item row (header and stray non-item rows) + data region rebuilt in the new order + reserved region.
  // Each original line fragment is emitted exactly once: an item emits its own row plus the gap before its children, child blocks recurse in the new order,
  // and the last original child block ends exactly at this item's block end (siblings tile it fully), so parent blocks have no trailing gap.
  // 组装：首个工作项行之前（含表头与游离非工作项行）+ 数据区按新序重组 + 保留区。
  // 每个原始行片段恰输出一次：项自身行+子前隙由本项输出，子项块按新序递归输出，
  // 末位原始子项块恰好终于本项块尾（兄弟块连续铺满），故父项无尾隙。
  const out = lines.slice(0, pieces.length ? pieces[0].line : scan.regionEnd);
  let pos = 0;
  // Blank-line stripping: pure blank lines in the data region carry no parsing semantics (scanLedgerTable is transparent to blank lines,
  // stripping loses no observable information), but they get sewn into the tail of their subtree block and move with it - if the last item
  // moves to a non-last position, its blank line lands mid-table and breaks the table. Hence pure blank lines are always stripped from piece-range
  // slices; comment rows, empty-name rows and other non-blank lines are not stripped and keep moving with their block (no md table truncation).
  // Exception: the run of trailing blank lines right before the reserved-region marker heading is boundary padding, not item content - it is picked out
  // of the moving stream and re-padded verbatim at the end of the data region (between table end and reserved region), keeping the whitespace semantics.
  // 空行剥离：数据区内的纯空行没有解析语义（scanLedgerTable 对空行透明，
  // 剥离不损失可观察信息），但会缝进所在子树块尾一起搬移——末位项拖到非末位时空行
  // 落进表格中间断表。故 piece 区间切片里的纯空行一律剥离；注释行、空名称行等非空
  // 行不剥离，继续随块搬移（不截断 md 表格）。
  // 例外：「## 保留区」紧前的尾随空行串是保留区边界留白而非项内容，从搬移流中单独
  // 摘出、原样垫回数据区末尾（表尾与保留区之间），重排后留白语义不变。
  const isBlankLine = (s: string): boolean => !s.trim();
  let tailBlank = scan.regionEnd;
  while (tailBlank > 0 && isBlankLine(lines[tailBlank - 1])) tailBlank--;
  const emitLevel = (parentLevel: number): void => {
    while (pos < seq.length && seq[pos].level > parentLevel) {
      const it = seq[pos++];
      for (let k = it.line; k < it.childLine; k++) {
        if (!isBlankLine(lines[k])) out.push(lines[k]);
      }
      if (it.childLine !== it.endLine) emitLevel(it.level);
    }
  };
  emitLevel(0);
  if (pieces.length) out.push(...lines.slice(tailBlank, scan.regionEnd));
  const result = out.concat(lines.slice(scan.regionEnd));
  if (result.join("\n") === lines.join("\n")) return { lines, changed: false };
  // Row order changed -> sibling numbers changed: rewrite the outline cells (cell-only).
  // 行序变化 → 同级编号变化：重写编号单元格（只改单元格）。
  const norm = normalizeLedgerOutline(result);
  if (norm.issues.some((i) => i.severity === "error")) {
    return { lines, changed: false, error: "台账层级编号存在问题，未写回（请先运行「校正层级编号」）" };
  }
  return { lines: norm.lines, changed: true };
}

/**
 * Errors specific to moving a work item under another parent (format issues travel in `issues`)
 *
 * 调整上级专属的错误码（格式问题仍走 `issues`）
 */
export type LedgerMoveErrorCode =
  | "itemNotFound"
  | "parentNotFound"
  | "moveIntoSelf"
  | "moveTooDeep"
  | "moveTitleDuplicate"
  | "moveFailed";

export interface LedgerMoveResult {
  lines: string[];
  /**
   * The moved item's row line after the move (-1 on failure)
   *
   * 移动后目标行的行号（失败 = -1）
   */
  headingLine: number;
  error?: LedgerMoveErrorCode;
  /**
   * Internal structural failure detail (already localized at the data layer where possible)
   *
   * 内部结构失败详情（数据层能本地化的地方已本地化）
   */
  detail?: string;
  issues?: LedgerIssue[];
}

/**
 * Move a work item (with its whole subtree) under another parent in the ledger (pure, table storage).
 * - The table is corrected to canonical DFS first (no-op on healthy tables; ambiguous issues block the move);
 * - The subtree block is cut out, its outline prefix rewritten to the target parent's next child number,
 *   and the block inserted at the end of the target parent's block (top level = table end);
 * - Title/fields/unknown cells/comments/the reserved region are untouched; ambiguous states are never guessed.
 * Same parent = no-op. Validation: item exists, parent exists, no self/descendant target, depth <= 4,
 * no same-title child under the target parent.
 *
 * 在台账中把工作项（连同整棵子树）移到另一个父项下（纯函数，表格存储）。
 * - 先把表校正到规范 DFS（健康表零变化；歧义问题阻止移动）；
 * - 切出子树块，按目标父项的下一个子序号改前缀，再插到目标父项块末尾（顶级 = 表尾）；
 * - 名称/字段/未知列/注释/保留区不动；歧义状态绝不猜。同一父项 = 无操作。
 * 校验：项存在、父项存在、不能移到自身/后代、层级 ≤ 4、目标父项下不得有同名子项。
 */
export function moveLedgerSubtree(
  lines: string[],
  fromPath: string[],
  newParentPath: string[],
): LedgerMoveResult {
  const fail = (
    error: LedgerMoveErrorCode,
    issues?: LedgerIssue[],
    detail?: string,
  ): LedgerMoveResult => ({ lines, headingLine: -1, error, issues, detail });
  if (!fromPath.length) return fail("itemNotFound");

  // Canonical DFS first: parent links are unambiguous and the moved subtree is one contiguous block.
  // 先校正到规范 DFS：父链无歧义，子树在物理上是一块连续行。
  const corrected = correctLedgerOutline(lines);
  if (corrected.error) return fail("moveFailed", corrected.issues, corrected.error);
  if (corrected.issues.some((i) => i.severity === "error")) {
    return fail("moveFailed", corrected.issues);
  }
  const source = corrected.lines;
  const scan = scanLedgerTable(source);
  if (scan.headerLine < 0 || scan.outlineIdx < 0) return fail("moveFailed", scan.issues);
  const valid = scan.rows.filter((r) => r.valid && !!r.title);
  const fromKey = pathKey(fromPath);
  const from = valid.find((r) => pathKey(r.parentPath.concat(r.title)) === fromKey);
  if (!from) return fail("itemNotFound");

  // Same parent = no structural change (field edits stay on the upsert path)
  // 同一父项 = 结构不变（字段编辑仍走 upsert）
  if (pathKey(from.parentPath) === pathKey(newParentPath)) {
    return { lines, headingLine: from.line };
  }

  if (newParentPath.length) {
    const parentKey = pathKey(newParentPath);
    if (!valid.some((r) => pathKey(r.parentPath.concat(r.title)) === parentKey)) {
      return fail("parentNotFound");
    }
    // Target inside the moved subtree (including itself) would create a cycle
    // 目标落在被移动子树内（含自身）会成环
    if (
      newParentPath.length >= fromPath.length &&
      pathKey(newParentPath.slice(0, fromPath.length)) === fromKey
    ) {
      return fail("moveIntoSelf");
    }
  }

  const inSubtree = (r: LedgerRow): boolean => {
    const p = r.parentPath.concat(r.title);
    return p.length >= fromPath.length && pathKey(p.slice(0, fromPath.length)) === fromKey;
  };
  let height = 0;
  for (const r of valid) if (inSubtree(r)) height = Math.max(height, r.level - from.level);
  if (newParentPath.length + 1 + height > LEDGER_MAX_LEVEL) return fail("moveTooDeep");

  for (const r of valid) {
    if (pathKey(r.parentPath) === pathKey(newParentPath) && r.title === from.title) {
      return fail("moveTitleDuplicate");
    }
  }

  // Moved block: own row through the next valid item at the same/shallower level; comments and
  // empty-name rows travel with it, pure trailing blank lines stay behind as table padding.
  // 子树块：本行起至下一个同级/更浅的合法项行；注释与空名称行随块走，纯尾部空行留在原处当表内留白。
  let blockEnd = scan.regionEnd;
  for (const r of valid) {
    if (r.line > from.line && r.level <= from.level) {
      blockEnd = r.line;
      break;
    }
  }
  while (blockEnd > from.line + 1 && !source[blockEnd - 1].trim()) blockEnd--;

  // Target prefix = next child number under the new parent (top level = append after the last root)
  // 目标前缀 = 新父项下的下一个子序号（顶级 = 追加到最后一个根项之后）
  let newRoot: string;
  if (newParentPath.length === 0) {
    newRoot = String(valid.filter((r) => r.level === 1).length + 1);
  } else {
    const parent = valid.find(
      (r) => pathKey(r.parentPath.concat(r.title)) === pathKey(newParentPath),
    )!;
    const childCount = valid.filter((r) => r.parentOutline === parent.outline).length;
    newRoot = `${parent.outline}.${childCount + 1}`;
  }

  // Rewrite the subtree's outline cells before cutting (source line numbers are still valid)
  // 切块前先改子树编号单元格（此时仍用源行号）
  const block = source.slice(from.line, blockEnd);
  for (const r of valid) {
    if (!inSubtree(r)) continue;
    const number = newRoot + r.outline.slice(from.outline.length);
    const cells = [...r.row.cells];
    while (cells.length <= scan.outlineIdx) cells.push("  ");
    cells[scan.outlineIdx] = padCellLike(cells[scan.outlineIdx] ?? "", number);
    block[r.line - from.line] = joinConfigTableRow({ ...r.row, cells });
  }

  // Cut, then insert at the end of the target parent's block (top level = before the reserved region)
  // 切出后插到目标父项块末尾（顶级 = 保留区之前）
  const remaining = source.slice(0, from.line).concat(source.slice(blockEnd));
  const rscan = scanLedgerTable(remaining);
  if (rscan.issues.some((i) => i.severity === "error")) return fail("moveFailed", rscan.issues);
  let at: number;
  if (newParentPath.length === 0) {
    at = rscan.regionEnd;
    while (at > 0 && !remaining[at - 1].trim()) at--;
  } else {
    const rvalid = rscan.rows.filter((r) => r.valid && !!r.title);
    const parent = rvalid.find(
      (r) => pathKey(r.parentPath.concat(r.title)) === pathKey(newParentPath),
    );
    if (!parent) return fail("parentNotFound");
    at = rscan.regionEnd;
    for (const r of rvalid) {
      if (r.line > parent.line && r.level <= parent.level) {
        at = r.line;
        break;
      }
    }
    while (at > parent.line + 1 && !remaining[at - 1].trim()) at--;
  }
  const assembled = remaining.slice(0, at).concat(block, remaining.slice(at));

  // Final canonical pass: sibling numbers after the cut/insert shift, the moved prefix is already correct
  // 最终规范化：切/插后兄弟编号会变，新前缀已就位
  const normalized = correctLedgerOutline(assembled);
  if (normalized.error) return fail("moveFailed", normalized.issues, normalized.error);
  if (normalized.issues.some((i) => i.severity === "error")) {
    return fail("moveFailed", normalized.issues);
  }
  const finalScan = scanLedgerTable(normalized.lines);
  // The full path changes with the parent: look the moved row up under its NEW path
  // 完整路径随父项变化：按新路径定位被移动的行
  const newFromKey = pathKey(newParentPath.concat(from.title));
  const moved = finalScan.rows.find(
    (r) => r.valid && !!r.title && pathKey(r.parentPath.concat(r.title)) === newFromKey,
  );
  if (!moved) return fail("moveFailed", finalScan.issues);
  return { lines: normalized.lines, headingLine: moved.line };
}

// ---------- Ledger inheritance and overrides ----------
// ---------- 台账继承与覆写 ----------

export interface ResolvedLedgerItem extends LedgerItem {
  /**
   * Matching key (parent chain + title)
   *
   * 匹配键（父链 + 标题）
   */
  key: string;
  /**
   * Effective project after inheritance (default: the unclassified value)
   *
   * 继承后的有效项目（缺省"未分类"）
   */
  project: string;
  /**
   * Effective roles after inheritance
   *
   * 继承后的有效角色
   */
  roles: string[];
  /**
   * Effective type after inheritance (optional, no default: types are free-form)
   *
   * 继承后的有效类型（可选、无缺省：类型自由填写）
   */
  type: string;
  /**
   * Effective planned dates (not inherited; only this item's own declaration)
   *
   * 继承后的有效计划日期（不继承，仅本项声明）
   */
  planStartDay?: number;
  planEndDay?: number;
}

/**
 * Resolve inheritance and overrides: project/roles/type take the nearest declaration up the parent chain; planned dates only from the item itself
 *
 * 解析继承与覆写：项目/角色/类型沿父链取"最近声明"，计划日期只认本项声明
 */
export function resolveLedger(items: LedgerItem[]): ResolvedLedgerItem[] {
  const byKey = new Map<string, LedgerItem>();
  for (const it of items) byKey.set(pathKey(it.parentPath.concat(it.title)), it);
  const inherit = <T>(
    parentPath: string[],
    get: (f: LedgerFields) => T | undefined,
    isEmpty: (v: T) => boolean,
  ): T | undefined => {
    for (let j = parentPath.length - 1; j >= 0; j--) {
      const anc = byKey.get(pathKey(parentPath.slice(0, j + 1)));
      if (!anc) continue;
      const v = get(anc.fields);
      if (v !== undefined && !isEmpty(v)) return v;
    }
    return undefined;
  };
  return items.map((it) => {
    const roles = inherit(it.parentPath, (f) => f.roles, (v) => v.length === 0);
    return {
      ...it,
      key: pathKey(it.parentPath.concat(it.title)),
      project:
        it.fields.project ??
        inherit(it.parentPath, (f) => f.project, () => false) ??
        "未分类",
      roles: it.fields.roles.length ? it.fields.roles : roles ?? [],
      type: it.fields.type ?? inherit(it.parentPath, (f) => f.type, () => false) ?? "",
      planStartDay: it.fields.planStartDay,
      planEndDay: it.fields.planEndDay,
    };
  });
}

// ---------- Day headings (## YYYYMMDD + weekday suffix; tolerant variants are read-only, never rewritten) ----------
// ---------- 日标题（## YYYYMMDD（星期X），容错变体只读不改） ----------

/**
 * Mon=0 ... Sun=6 (the Chinese character table = canonical write-back values)
 *
 * 周一=0 … 周日=6（中文字表 = 规范写回值）
 */
const WEEKDAY_CHARS = ["一", "二", "三", "四", "五", "六", "日"];
const WEEKDAY_LOOKUP: Record<string, number> = { 一: 0, 二: 1, 三: 2, 四: 3, 五: 4, 六: 5, 日: 6, 天: 6 };

/**
 * English weekday names (Mon=0 ... Sun=6, same order as WEEKDAY_CHARS; suffix for en day headings)
 *
 * 英文星期词（周一=0 … 周日=6，与 WEEKDAY_CHARS 同序；en 日标题后缀）
 */
export const WEEKDAY_NAMES_EN = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

const WEEKDAY_LOOKUP_EN: Readonly<Record<string, number>> = Object.assign(
  Object.create(null) as Record<string, number>,
  {
    monday: 0,
    tuesday: 1,
    wednesday: 2,
    thursday: 3,
    friday: 4,
    saturday: 5,
    sunday: 6,
  },
);

/**
 * Day heading text for new notes; the en dialect uses half-width parentheses and the English weekday, default zh full-width parentheses and the Chinese weekday
 *
 * 新建日标题文本：en 方言用半角括号与英文星期（`20261111 (Wednesday)`），缺省 zh 用全角括号与中文星期（"20261111（星期三）"）
 */
export function formatDayLabel(day: number, dialect?: Dialect): string {
  const dow = (new Date(day * 86400000).getUTCDay() + 6) % 7;
  if (dialect === "en") return `${compactDate(day)} (${WEEKDAY_NAMES_EN[dow]})`;
  return `${compactDate(day)}（星期${WEEKDAY_CHARS[dow]}）`;
}

export interface ParsedDayHeading {
  year?: number;
  month?: number;
  day?: number;
  /**
   * Mon=0 ... Sun=6 (when a bare weekday heading stands alone)
   *
   * 周一=0 … 周日=6（"周X"/"星期X" 单独成标题时）
   */
  weekday?: number;
}

/**
 * Extract a date from day-heading text. Tolerant variants (read-only, never rewritten): compact
 * `YYYYMMDD` with a weekday suffix, `YYYY-MM-DD`, `MM-DD`, `MM/DD`, `YYYY/MM/DD`, `MM-DD` with an optional bare
 * weekday suffix (parentheses optional), and a bare weekday heading on its own (Chinese or English form).
 * Unrecognizable inputs (e.g. `13-40`) return null; callers skip them as plain text.
 *
 * 从日标题文本提取日期。容错变体（只读不改）：
 * `20261111（星期三）` / `2026-11-11` / `11-11` / `11/11` / `2026/11/11` /
 * `11-11 周三`（后缀可不带括号）/ `周三`、`（星期三）` 单独成标题。
 * 认不出的（如 `13-40`）返回 null，由调用方当普通文字跳过。
 */
export function parseDayHeadingText(text: string): ParsedDayHeading | null {
  const t = text.trim();
  const wOnly = /^[（(]?\s*(?:周|星期)([一二三四五六日天])\s*[）)]?/.exec(t);
  if (wOnly) return { weekday: WEEKDAY_LOOKUP[wOnly[1]] };
  // en day-heading dual recognition (i18n; read-only tolerance, no rewriting): "(Wednesday)" standalone, full- or half-width parenthesized,
  // or as a suffix - parentheses optional, case-insensitive, the same tolerance philosophy as the Chinese variants; zh input never enters this branch
  // en 日标题双认（i18n，只读容错不改写）：`(Wednesday)`/`（Wednesday）` 单独
  // 或为后缀——括号可缺、不区分大小写，与中文变体同一容忍哲学；zh 输入不进此分支
  const wOnlyEn = /^[（(]?\s*(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s*[）)]?/i.exec(
    t,
  );
  if (wOnlyEn) return { weekday: WEEKDAY_LOOKUP_EN[wOnlyEn[1].toLowerCase()] };
  // Strip the weekday suffix (Chinese weekday forms or (Monday); parentheses optional)
  // 剥（星期X）/ 周X / (Monday) 后缀（括号可缺）
  const stripped = t
    .replace(/\s*[（(]?\s*(?:周|星期)[一二三四五六日天]\s*[）)]?\s*$/, "")
    .replace(
      /\s*[（(]?\s*(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s*[）)]?\s*$/i,
      "",
    )
    .trim();
  // Compact YYYYMMDD form
  // 紧凑式 YYYYMMDD
  let m = /^(\d{4})(\d{2})(\d{2})/.exec(stripped);
  if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  m = /^(?:(\d{4})[-\u002F])?(\d{1,2})[-\u002F](\d{1,2})/.exec(stripped);
  if (m) {
    const month = Number(m[2]);
    const day = Number(m[3]);
    // e.g. 13-40: not a recognizable date
    // 如 13-40：认不出
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const out: ParsedDayHeading = { month, day };
    if (m[1]) out.year = Number(m[1]);
    return out;
  }
  return null;
}

/**
 * Resolve day-heading text to a concrete date within the week ([monday, monday+6]).
 * Without a year, probe with the current Monday's year (+/-1 year as a fallback for cross-year weeks);
 * outside the range -> null.
 *
 * 把日标题文本解析为所在周（[monday, monday+6]）内的具体日期。
 * 无年份时按本周周一的年份试探（±1 年兜底跨年周）；不在区间内 → null。
 */
export function resolveDayHeading(monday: number, text: string): number | null {
  const parsed = parseDayHeadingText(text);
  if (!parsed) return null;
  if (parsed.weekday !== undefined) return monday + parsed.weekday;
  const month = parsed.month as number;
  const day = parsed.day as number;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const base = Number(dayToString(monday).slice(0, 4));
  const years = parsed.year !== undefined ? [parsed.year] : [base, base + 1, base - 1];
  for (const y of years) {
    const s = `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    // e.g. February 30
    // 如 2 月 30 日
    if (dayToString(parseDay(s)) !== s) continue;
    const d = parseDay(s);
    if (d >= monday && d <= monday + 6) return d;
  }
  return null;
}

// ---------- Weekly note (pure log) parsing (heading-level scheme) ----------
// ---------- 周记（纯日志）解析（标题级别制） ----------

export interface JournalItemNode {
  /**
   * Full path (including self), e.g. ["Project Alpha", "进度跟进"]
   *
   * 完整路径（含自身），如 ["Project Alpha", "进度跟进"]
   */
  path: string[];
  title: string;
  /**
   * Work-item level 1-4 (### = 1)
   *
   * 工作项层级 1~4（### = 1）
   */
  level: number;
  /**
   * Heading line number (0-based)
   *
   * 标题行号（0 基）
   */
  titleLine: number;
  /**
   * Content lines under this item (text after stripping indent and list marker; empty string = blank content line)
   *
   * 本项名下的内容行（剥缩进与列表符后的文本；空串 = 空内容行）
   */
  content: string[];
  /**
   * Whether the path matches the ledger (parent-chain path + title)
   *
   * 路径能否对上台账（父链路径 + 标题）
   */
  linked: boolean;
  children: JournalItemNode[];
}

export interface JournalDay {
  file: string;
  /**
   * Weekly note file-name stem, e.g. "20261109-20261115"
   *
   * 周记文件名主干，如 "20261109-20261115"
   */
  weekKey: string;
  /**
   * Day (epoch days)
   *
   * 日（epoch days）
   */
  day: number;
  /**
   * Day heading line number (0-based)
   *
   * 日标题行号（0 基）
   */
  line: number;
  /**
   * Original day heading text
   *
   * 日标题原文
   */
  label: string;
  /**
   * Top-level work items (### level)
   *
   * 顶层工作项（### 级）
   */
  items: JournalItemNode[];
  /**
   * The day's prose
   *
   * 当日随笔
   */
  prose: string[];
}

/**
 * Content line = an empty list row (reusable placeholder), a list row (standard "-", tolerant "*" / "+"), or indented bare text
 *
 * 内容行 = 空列表行（占位可复用）、列表行（标准 `-`，容错 `*`/`+`）、缩进裸文本
 */
function isContentLine(line: string): boolean {
  return /^\s*[-*+]\s*$/.test(line) || /^\s*[-*+]\s+\S/.test(line) || /^[ \t]+\S/.test(line);
}

/**
 * Strip indent and list marker from a content line (body kept as-is, no trailing trim)
 *
 * 剥内容行的缩进与列表符（保留正文原样，不 trim 尾部）
 */
function stripContentPrefix(raw: string): string {
  const s = raw.replace(/^[ \t]+/, "");
  if (/^[-*+]\s*$/.test(s)) return "";
  return s.replace(/^[-*+]\s+/, "");
}

/**
 * Parse a weekly note body into a "day -> work-item tree" list.
 * - `##` heading text resolving to a date in this week -> a new day; unresolvable -> the section is skipped
 * - `###`~`######` -> work items, level = level - 2, parent = the deepest open heading of the same day one level up
 * - Content lines belong to the most recently opened work item; none open -> the day's prose; other non-blank lines
 *   -> prose
 *
 * 解析周记正文为"日 → 工作项树"列表。
 * - `##` 标题文本解析出本周内日期 → 新的一天；认不出 → 分节跳过
 * - `###`~`######` → 工作项，层级 = 级别-2，父项 = 同日更深一级的开放标题
 * - 内容行归属最近打开的工作项；无打开项 → 当日随笔；其余非空行 → 随笔
 */
export function parseJournalWeek(
  file: string,
  weekKey: string,
  monday: number,
  body: string,
  ledgerKeys: Set<string>,
): JournalDay[] {
  const lines = body.split(/\r?\n/);
  const days: JournalDay[] = [];
  let cur: JournalDay | null = null;
  const stack: JournalItemNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const hm = /^(#{1,6})\s+(.*)$/.exec(raw);
    if (hm) {
      const hashes = hm[1].length;
      const text = hm[2].trim();
      if (hashes <= 2) {
        cur = null;
        stack.length = 0;
        if (hashes === 2) {
          const d = resolveDayHeading(monday, text);
          if (d !== null) {
            cur = { file, weekKey, day: d, line: i, label: text, items: [], prose: [] };
            days.push(cur);
          }
        }
        continue;
      }
      // Work-item headings before the first day heading are ignored
      // 首个日标题前的工作项标题忽略
      if (!cur) continue;
      const level = hashes - 2;
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      const parentPath = stack.map((s) => s.title);
      const path = parentPath.concat(text);
      const node: JournalItemNode = {
        path,
        title: text,
        level,
        titleLine: i,
        content: [],
        linked: ledgerKeys.has(pathKey(path)),
        children: [],
      };
      if (stack.length) stack[stack.length - 1].children.push(node);
      else cur.items.push(node);
      stack.push(node);
      continue;
    }
    if (!cur || !raw.trim()) continue;
    if (isContentLine(raw)) {
      const text = stripContentPrefix(raw);
      if (stack.length) {
        stack[stack.length - 1].content.push(text);
      } else if (text.trim()) {
        cur.prose.push(raw.trim());
      }
      continue;
    }
    cur.prose.push(raw.trim());
  }
  return days;
}

// ---------- Editor linear heading scan (a pure function with the same stack semantics as parseJournalWeek) ----------
// ---------- 编辑器线性标题扫描（与 parseJournalWeek 同款栈语义的纯函数） ----------

/**
 * File vault-relative path -> file-name stem (directory and .md suffix stripped).
 * Shared pre-check for "recognize weekly note" in editor enhancements: the stem is validated by parseWeekFileName
 * (non-weekly-note files get zero decoration and zero popups).
 *
 * 文件 vault 相对路径 → 文件名主干（去目录与 .md 后缀）。
 * 编辑器增强的"认周记"前置判定共用：主干经 parseWeekFileName 验证（非周记文件零装饰/零弹窗）。
 */
export function weekNoteStem(path: string): string {
  const base = path.slice(path.lastIndexOf("/") + 1);
  return base.endsWith(".md") ? base.slice(0, -".md".length) : base;
}

/**
 * Scan output for a single weekly-note heading (orphan detection + indentation share this).
 * Covers only `###`~`######` work-item heading lines; `#`/`##` only participate in context resets and produce nothing.
 *
 * 周记单条标题的扫描产出（孤儿判定 + 缩进共用）。
 * 只覆盖 `###`~`######` 工作项标题行；`#`/`##` 只参与上下文重置，不产出。
 */
export interface JournalHead {
  /**
   * Heading line number (0-based)
   *
   * 标题行号（0 基）
   */
  line: number;
  /**
   * Work-item level 1-4 (### = 1, same convention as parseJournalWeek)
   *
   * 工作项层级 1~4（### = 1，与 parseJournalWeek 同口径）
   */
  level: number;
  /**
   * Heading text (trimmed)
   *
   * 标题文本（trim 后）
   */
  title: string;
  /**
   * Full path (parent chain + self); after pathKey it can be matched against the ledger key set
   *
   * 完整路径（父链 + 自身），经 pathKey 转换后即可与台账键集合比对
   */
  path: string[];
}

/**
 * Whole-document linear stack scan of `###`~`######` heading lines (every keystroke's rescan must be
 * linear). Context semantics are exactly the same as parseJournalWeek:
 * - heading lines matching `^(#{1,6})\s+(.*)$`; `#`/`##` always reset - a `##` whose text resolves via
 *   resolveDayHeading to a date in this week opens a day context; unresolvable (e.g. `13-40`) or `#` -> no context,
 *   and subsequent `###`~`######` are not collected (same convention as the parser's "work-item headings before the
 *   first day heading are ignored");
 * - work-item headings: level = level - 2; first pop open headings with level >= their own; path = the stack's title
 *   chain + self;
 * - `#######` (7 #'s) and `###` (no space) match the same regex as the parser: neither a hit nor a reset;
 * - all other lines (content/blank/prose) are ignored; never throws (monday is consumed only via resolveDayHeading).
 *
 * 全文档线性栈扫描 `###`~`######` 标题行（每击键重扫必须线性）。
 * 上下文语义与 parseJournalWeek 完全一致：
 * - `^(#{1,6})\s+(.*)$` 命中的标题行；`#`/`##` 一律重置——`##` 文本经 resolveDayHeading
 *   解析出本周日期 → 开启日上下文；解析不出（如 `13-40`）或 `#` → 无上下文，
 *   后续 `###`~`######` 不收集（与 parser"首个日标题前的工作项标题忽略"同口径）；
 * - 工作项标题：level = 级别-2，先弹出栈内 level >= 自身的开放标题，路径 = 栈内标题链 + 自身；
 * - `#######`（7 个 #）与 `###`（无空格）与 parser 同正则，不命中、也不重置；
 * - 其余行（内容/空行/随笔）忽略；不抛异常（monday 只经 resolveDayHeading 消费）。
 */
export function scanJournalHeads(lines: string[], monday: number): JournalHead[] {
  const heads: JournalHead[] = [];
  // In-day context (equivalent of cur !== null in parseJournalWeek)
  // 日上下文（parseJournalWeek 的 cur !== null 等价物）
  let inDay = false;
  const stack: Array<{ level: number; title: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const hm = /^(#{1,6})\s+(.*)$/.exec(lines[i]);
    if (!hm) continue;
    const hashes = hm[1].length;
    const text = hm[2].trim();
    if (hashes <= 2) {
      stack.length = 0;
      inDay = hashes === 2 && resolveDayHeading(monday, text) !== null;
      continue;
    }
    // Work-item headings before the first day heading (or after an invalid ##) are not collected
    // 首个日标题前（或非法 ## 之后）的工作项标题不收集
    if (!inDay) continue;
    const level = hashes - 2;
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    heads.push({ line: i, level, title: text, path: stack.map((s) => s.title).concat(text) });
    stack.push({ level, title: text });
  }
  return heads;
}

/**
 * Whether a line is a real level 1-6 heading (the line-level criterion for font-size flattening):
 * `^(#{1,6})\s` match returns level 1-6, otherwise null. Same regex convention as scanJournalHeads/parseJournalWeek -
 * `#######` (7 #'s) is a fake heading, `###` without a space does not match, leading indentation is not a heading;
 * **day context is not distinguished** - flattening is an editor-state visual criterion and treats week/day/work-item
 * and stray headings (e.g. a `##` remarks section) alike (by design).
 * Only inspects the line prefix, O(1).
 *
 * 行是否为 1~6 级真标题（字号压平的行判定口径）：`^(#{1,6})\s` 命中返回级别
 * 1~6，其余返回 null。与 scanJournalHeads/parseJournalWeek 同正则口径——`#######`
 * （7 个 #）是假标题、`###` 无空格不命中、行首缩进不是标题；**不区分日上下文**——压平
 * 是编辑态视觉口径，周标题/日标题/工作项/游离标题（如 `## 备注小节`）一视同仁（设计如此）。
 * 只看行前缀，O(1)。
 */
export function headingLevelOf(line: string): number | null {
  const m = /^(#{1,6})\s/.exec(line);
  return m ? m[1].length : null;
}

// ---------- Editor completion pure functions (title-completion candidate filtering; pure functions live in model) ----------
// ---------- 编辑器补全纯函数（标题补全候选过滤，纯函数进 model 同惯例） ----------

/**
 * Parent-chain context of the heading line under the cursor (title completion): heads = scanJournalHeads output,
 * line = cursor line (0-based). Matches the entry with head.line === line: level = tree depth, parentPath = the full
 * path minus self (the parent chain).
 * Returns null = the cursor line is not a collected work-item heading (prose / ## day heading / before the first day
 * heading - the scan never collected it), and title completion shows no popup for it.
 *
 * 光标所在标题行的父链上下文（标题补全）：heads = scanJournalHeads 产出、line = 光标行
 * （0 基）。命中 head.line === line 的那条：level = 树深、parentPath = 完整路径去自身（父链）。
 * 返回 null = 光标行不是收集到的工作项标题（散文 / ## 日标题 / 首个日标题之前——扫描根本
 * 没收集它），标题补全对其零弹窗。
 */
export function headingParentContext(
  heads: JournalHead[],
  line: number,
): { level: number; parentPath: string[] } | null {
  for (const head of heads) {
    if (head.line === line) {
      return { level: head.level, parentPath: head.path.slice(0, -1) };
    }
  }
  return null;
}

/**
 * Filter input for title-completion candidates: the completion-facing projection of ledger work items (title/parent chain/project/type)
 *
 * 标题补全候选的过滤输入：台账工作项的补全面投影（标题/父链/项目/类型）
 */
export interface TitleCandidateInput {
  title: string;
  /**
   * Parent title chain (excluding self)
   *
   * 父项标题链（不含自身）
   */
  parentPath: string[];
  project?: string;
  type?: string;
}

/**
 * candidate filtering: (1) level match (depth = parent-chain length + 1), (2) parent-chain awareness,
 * (3) typed-prefix containment.
 * - Parent-chain awareness ("work-item name anti-split"): when parentKeyInLedger = the cursor's parent
 *   chain is itself a key in the ledger set, filter strictly to children "under the same parent as the cursor"
 *   (parentKeyOf(parentPath)); if no match, relax to level-only matching - the boolean is computed by the caller;
 *   this function does no set lookups (stays pure, no snapshot dependency).
 * - parentPath = the cursor context's parent chain (headingParentContext's parentPath), the reference parent for
 *   strict filtering.
 * - The parentKeyOf key function is injected by the caller (pathKey's implementation works; tests use
 *   p => p.join("\u001f")) - comparison goes through keys rather than direct array equality, converging the key
 *   form in one place.
 * - Containment filtering only runs when query.trim() is non-empty, case-insensitive (both sides through
 *   toLocaleLowerCase).
 *
 * 候选过滤：①层级匹配（depth = 父链长 + 1）②父链感知 ③已打片段包含。
 * - 父链感知（"工作项名防分裂"）：parentKeyInLedger = 光标父链是台账键集合内的
 *   一项时，严格过滤到"与光标同父"的子项（parentKeyOf(parentPath)）；匹配不上放宽为仅
 *   层级匹配——布尔由调用方算好传入，本函数不做集合查询（保持纯函数、无快照依赖）。
 * - parentPath = 光标上下文的父链（headingParentContext 的 parentPath），严格过滤的参照父。
 * - parentKeyOf 键函数由调用方注入（与 pathKey 同实现即可，测试用 p => p.join("\u001f")）
 *   ——比较走键而非数组直等，键形态收敛一处。
 * - query.trim() 非空才做包含过滤，大小写不敏感（两侧同走 toLocaleLowerCase）。
 */
export function filterTitleCandidates(
  items: TitleCandidateInput[],
  query: string,
  level: number,
  parentKeyInLedger: boolean,
  parentKeyOf: (p: string[]) => string,
  parentPath: string[],
): TitleCandidateInput[] {
  const q = query.trim().toLocaleLowerCase();
  return items.filter((it) => {
    if (it.parentPath.length + 1 !== level) return false;
    if (parentKeyInLedger && parentPath.length > 0) {
      if (parentKeyOf(it.parentPath) !== parentKeyOf(parentPath)) return false;
    }
    if (q && !it.title.toLocaleLowerCase().includes(q)) return false;
    return true;
  });
}

// ---------- fuzzy hover (the interface contract is fixed; the implementation can be swapped wholesale with zero intrusion) ----------
// ---------- 模糊悬停（接口契约固定，实现可整体替换零侵入） ----------

/**
 * Similar candidate (presented at path level - same-named items under different parents appear as separate entries, so that the right parent can be chosen by hand)
 *
 * 相似候选（路径级呈现——同名多父项各自成条，以便人工选定正确的父项）
 */
export interface SimilarCandidate {
  title: string;
  parentPath: string[];
  /**
   * Score tier (primary sort key, descending): exact=3, prefix=2, contains=1, edit-distance=0
   *
   * 得分档（排序主键，降序）：精确=3 前缀=2 包含=1 编辑距离=0
   */
  tier: number;
  /**
   * Edit distance (secondary sort within a tier, ascending)
   *
   * 编辑距离（同档内次级排序，升序）
   */
  distance: number;
}

/**
 * Guardrail cap of the edit-distance tier (prevents false positives on short names - the threshold constant is centralized here; tuning the value tunes sensitivity)
 *
 * 编辑距离档的护栏上限（防短名误报——阈值常量集中，调值即调灵敏度）
 */
export const SIMILAR_MAX_EDIT_DISTANCE = 2;

/**
 * Maximum number of entries in the similar-titles list
 *
 * 相似清单最多条数
 */
export const SIMILAR_LIMIT = 3;

/**
 * Levenshtein edit distance (classic DP; titles are short strings, O(mn) is fine)
 *
 * 最短编辑距离（经典 DP；标题都是短串，O(mn) 无虞）
 */
export function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev: number[] = [];
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const cur: number[] = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/**
 * Orphan full path vs ledger item set -> a similar-titles list sorted by similarity.
 * Four tiers: title exact match -> prefix (either direction) -> containment (either direction)
 * -> edit distance; all comparisons run on titles (path tail), case-insensitive. **Guardrail**: edit distance <=
 * SIMILAR_MAX_EDIT_DISTANCE and <= half the shorter name's length - a two-character name must not eat the full
 * distance of 2 (prevents short-name false positives, the distance <= nameLength/2 convention). Candidates carry
 * full parent-chain paths - when the same title exists under multiple parents, each occurrence is a separate entry,
 * preventing path misjudgment (by design).
 * This function implements the interface: it can be swapped wholesale as long as the contract
 * (params/return) holds.
 *
 * 孤儿全路径 vs 台账项集 → 按相似度排序的相似清单。
 * 四档：标题精确相等 → 前缀（任一方向）→ 包含（任一方向）→ 编辑距离；比较都在
 * 标题（路径末段）上做，大小写不敏感。**护栏**：编辑距离 ≤ SIMILAR_MAX_EDIT_DISTANCE 且
 * ≤ 较短名字长的一半——"待办"这类两字名不吃满 2 距离（防短名误报，距离 ≤ 名长/2 口径）。
 * 候选带全父链路径——"进度跟进"多父项同名时各自成条，防路径误判（设计如此）。
 * 本函数实现该接口：契约（入参/出参）不变即可整体替换。
 */
export function findSimilarTitles(
  orphanPath: string[],
  ledger: Array<{ title: string; parentPath: string[] }>,
  limit = SIMILAR_LIMIT,
): SimilarCandidate[] {
  const title = (orphanPath[orphanPath.length - 1] ?? "").trim().toLocaleLowerCase();
  if (!title) return [];
  const out: SimilarCandidate[] = [];
  for (const it of ledger) {
    const t = it.title.trim().toLocaleLowerCase();
    if (!t) continue;
    if (t === title) {
      out.push({ title: it.title, parentPath: it.parentPath, tier: 3, distance: 0 });
      continue;
    }
    const dist = editDistance(title, t);
    if (t.startsWith(title) || title.startsWith(t)) {
      out.push({ title: it.title, parentPath: it.parentPath, tier: 2, distance: dist });
      continue;
    }
    if (t.includes(title) || title.includes(t)) {
      out.push({ title: it.title, parentPath: it.parentPath, tier: 1, distance: dist });
      continue;
    }
    const guard = Math.floor(Math.min(title.length, t.length) / 2);
    if (dist <= Math.min(SIMILAR_MAX_EDIT_DISTANCE, guard)) {
      out.push({ title: it.title, parentPath: it.parentPath, tier: 0, distance: dist });
    }
  }
  return out
    .sort((a, b) => b.tier - a.tier || a.distance - b.distance)
    .slice(0, limit);
}

// ---------- Actual records and status derivation ----------
// ---------- 实际记录与状态推导 ----------

export interface WorkRecord {
  /**
   * Record day (epoch days)
   *
   * 记录日（epoch days）
   */
  day: number;
  /**
   * Logical text (list marker / indent already stripped)
   *
   * 逻辑文本（已剥列表符/缩进）
   */
  text: string;
}

/**
 * Collect all work items' actual records (non-empty content rows), grouped by pathKey, sorted by day ascending.
 * Pure heading check-ins, blank lines and whitespace do not count as records (click-to-create-row without typing
 * changes neither status nor bars).
 *
 * 收集全部工作项的实际记录（非空内容行），按 pathKey 分组、按日升序。
 * 纯标题打卡、空行、空白不算记录（点击建行不打字，状态与横条都不动）。
 */
export function buildWorkRecords(days: JournalDay[]): Map<string, WorkRecord[]> {
  const map = new Map<string, WorkRecord[]>();
  const visit = (node: JournalItemNode, day: number) => {
    for (const c of node.content) {
      if (!c.trim()) continue;
      const key = pathKey(node.path);
      let arr = map.get(key);
      if (!arr) {
        arr = [];
        map.set(key, arr);
      }
      arr.push({ day, text: c });
    }
    for (const ch of node.children) visit(ch, day);
  };
  for (const d of days) for (const it of d.items) visit(it, d.day);
  for (const arr of map.values()) arr.sort((a, b) => a.day - b.day);
  return map;
}

// ---------- Work hours (per-day manual fill-in) ----------
// ---------- 工时（按天手工填报） ----------

/**
 * Work-hour token at the end of a content line: content + one whitespace + `<number>h` (or `小时`),
 * case-insensitive, optional spaces between number and unit, optional trailing sentence punctuation.
 * A token not at the line end (e.g. "2h of work later") is ignored, and the token must be separated
 * from the preceding content by whitespace (full-width space included) - "方案2.5h" without the space
 * is plain text, not an hour entry. Accepted range is 0-24 hours per line; out-of-range or malformed
 * values are ignored (no hours recorded), so a typo never inflates the heatmap. Marker lines
 * (`完成` / `done`) are unaffected: status derivation and this parser are independent.
 *
 * 内容行尾的工时 token：内容 + 一个空白 + `<数字>h`（或 `小时`），大小写不敏感，数字与单位
 * 之间可有空格，行尾可带句末标点。不在行尾（如"2h 后再说"）不认；token 前必须有空白分隔
 * （含全角空格）——"方案2.5h"不加空格按正文处理，不算工时。单行接受 0–24 小时；越界或格式
 * 错误一律忽略（不记工时），避免手误放大热力图。标记行（`完成` / `done`）不受影响：
 * 状态推导与本解析器互不依赖。
 */
export function parseWorkHours(text: string): number | undefined {
  const m = /(?:^|\s)(\d+(?:\.\d+)?)\s*(?:h|小时)\s*[。．.,，!！?？;；:：~～…]*$/i.exec(
    text.trim(),
  );
  if (!m) return undefined;
  const hours = Number(m[1]);
  if (!Number.isFinite(hours) || hours < 0 || hours > 24) return undefined;
  return hours;
}

/**
 * Work-hour intensity level for the heatmap: five equal steps of the daily target
 * (<25% -> 1, 25-50% -> 2, 50-75% -> 3, 75-100% -> 4, >=100% -> 5).
 * Boundary values belong to the higher level (25% -> 2, 50% -> 3, 75% -> 4, 100% -> 5).
 * Non-finite hours or a non-positive target fall back to the lowest level; callers handle an
 * explicit 0h separately (it is a "filled zero" state, not an intensity level).
 *
 * 工时热力的强度档：按每日目标五等分（<25% → 1、25–50% → 2、50–75% → 3、
 * 75–100% → 4、≥100% → 5）。边界值归入更高档（25% → 2、50% → 3、75% → 4、100% → 5）。
 * 工时非有限数或目标非正时回落最低档；显式 0h 由调用方单独处理（它是"填了 0"的状态，
 * 不是强度档）。
 */
export function workHourLevel(hours: number, dailyHours: number): 1 | 2 | 3 | 4 | 5 {
  if (!Number.isFinite(hours) || !(dailyHours > 0)) return 1;
  const ratio = hours / dailyHours;
  if (ratio >= 1) return 5;
  if (ratio >= 0.75) return 4;
  if (ratio >= 0.5) return 3;
  if (ratio >= 0.25) return 2;
  return 1;
}

/**
 * Per-day work hours grouped by pathKey: every content line's trailing hour token is summed per
 * item/day. Lines without a token contribute nothing; the map only contains keys/days with at least
 * one parsed token. Same collection walk as buildWorkRecords (non-empty content rows only).
 *
 * 按 pathKey 分组的按天工时：每条内容行的行尾工时 token 按 工作项/日 求和。无 token 的行不
 * 贡献；映射只含至少解析出一个 token 的 键/日。收集遍历与 buildWorkRecords 相同（仅非空内容行）。
 */
export function buildWorkHours(days: JournalDay[]): Map<string, Map<number, number>> {
  const map = new Map<string, Map<number, number>>();
  const visit = (node: JournalItemNode, day: number) => {
    for (const c of node.content) {
      if (!c.trim()) continue;
      const hours = parseWorkHours(c);
      if (hours === undefined) continue;
      const key = pathKey(node.path);
      let byDay = map.get(key);
      if (!byDay) {
        byDay = new Map();
        map.set(key, byDay);
      }
      byDay.set(day, (byDay.get(day) ?? 0) + hours);
    }
    for (const ch of node.children) visit(ch, day);
  };
  for (const d of days) for (const it of d.items) visit(it, d.day);
  return map;
}

/**
 * Attach per-day hours to Gantt rows and roll child hours up into their parents: a row's heat =
 * its own hours + every direct child's heat (each child's heat already contains its own descendants,
 * so this is the "self + direct children" rule applied level by level). Rows are DFS pre-order
 * (ancestors first); walking in reverse guarantees children are complete before their parent is
 * summed. The same pass rolls touched days up (own + descendants) so a parent can keep the neutral
 * "recorded but no hours" cell of its children. Returns new row objects (the input rows are not
 * mutated).
 *
 * 把按天工时挂到甘特行，并逐级向上汇总：一行的热力 = 自身工时 + 每个直接子项的热力
 * （子项热力已含其后代，故等价于"自身 + 直接子项"规则逐级应用）。同一趟把「出现过」的日
 * 也逐级向上汇总（自身 + 后代），使父项能继承子项「有记录未填工时」的中性灰格。
 * 行序为 DFS 先序（祖先在前）；倒序行走保证子项先汇总完、父项后加。返回新行对象（不改动入参行）。
 */
export function attachWorkHours(rows: readonly GanttRow[], days: JournalDay[]): GanttRow[] {
  const own = buildWorkHours(days);
  const total = new Map<string, Map<number, number>>();
  const touched = new Map<string, Set<number>>();
  for (const r of rows) {
    total.set(r.key, new Map<number, number>(own.get(r.key) ?? []));
    touched.set(r.key, new Set(r.touchDays));
  }
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.depth === 0) continue;
    const parent = total.get(pathKey(r.path.slice(0, -1)));
    const mine = total.get(r.key);
    if (parent && mine) {
      for (const [day, hours] of mine) parent.set(day, (parent.get(day) ?? 0) + hours);
    }
    const parentTouched = touched.get(pathKey(r.path.slice(0, -1)));
    const mineTouched = touched.get(r.key);
    if (parentTouched && mineTouched) {
      for (const day of mineTouched) parentTouched.add(day);
    }
  }
  return rows.map((r) => ({
    ...r,
    hoursByDay: total.get(r.key) ?? new Map<number, number>(),
    subtreeTouchDays: [...(touched.get(r.key) ?? [])].sort((a, b) => a - b),
  }));
}

/**
 * Per-day grand total across the whole tree: sum every top-level (depth 0) row's hours. A
 * depth-0 row's map already contains all of its descendants (attachWorkHours rolls up level by
 * level), so adding top-level rows counts each hour exactly once. Used by the Gantt calendar
 * header to mark days whose total reached the daily target.
 *
 * 全树按天总计：把所有第一层（depth 0）行的工时相加。第一层行的映射已含全部后代
 * （attachWorkHours 逐级汇总），故每小时正好计一次。供甘特日历表头标记当日已达到目标。
 */
export function dayHourTotals(rows: readonly GanttRow[]): Map<number, number> {
  const total = new Map<number, number>();
  for (const r of rows) {
    if (r.depth !== 0 || !r.hoursByDay) continue;
    for (const [day, hours] of r.hoursByDay) total.set(day, (total.get(day) ?? 0) + hours);
  }
  return total;
}

/**
 * status marker-word table (single source of truth: the word-table constant and the derivation logic share one source -
 * stripMarkerText's whole-line matching and the editor's status-word completion candidates/consequence annotations
 * reference the same mapping; changing a word syncs both places automatically).
 * Built on a null prototype: when a whole line happens to be a prototype-chain key like toString/__proto__, it is
 * treated as a plain record (?? null) instead of pulling a real value from Object.prototype - the same vigilance as
 * prototype-pollution defense.
 *
 * 状态标记词表（单一事实源：词表常量与推导判定同源——stripMarkerText 的整行匹配与编辑器
 * 状态词补全的候选/后果注记引用同一张映射，改词两处自动同步）。
 * 用 null 原型承接：整行碰巧是 toString/__proto__ 这类原型链键名时按普通记录处理（?? null），
 * 不从 Object.prototype 捞出真值——与原型污染防御同一警惕。
 */
export const MARKER_WORD_STATUS: Readonly<Record<string, Status>> = Object.assign(
  Object.create(null) as Record<string, Status>,
  {
    "完成": "已完成",
    "办结": "已完成",
    "阻塞": "阻塞",
  },
);

/**
 * Keys of the status marker-word table (key order = completion candidate display order, stable)
 *
 * 状态标记词表键（键序 = 补全候选展示序，稳定）
 */
export const STATUS_MARKER_WORDS = Object.keys(MARKER_WORD_STATUS);

/**
 * English aliases of the status marker words (i18n: done/closed map to the completed
 * status, blocked maps to the blocked status).
 * **A separate table, never merged into MARKER_WORD_STATUS** - the editor's completion candidate surface
 * (STATUS_MARKER_WORDS/statusWordCandidates, pinned by editorSuggestLogic tests for key list and prefix round-trip)
 * stays unaware of aliases; aliases only enter the read-matching surface of stripMarkerText/deriveStatus. Mutually
 * non-prefix (done/closed/blocked are pairwise non-prefixes, as the completion round-trip requires; block is not an
 * alias because it is a prefix of blocked). Same null-prototype defense.
 *
 * 状态标记词英文别名（i18n：done/closed→已完成、blocked→阻塞）。
 * **独立表、绝不并入 MARKER_WORD_STATUS**——编辑器补全候选面（STATUS_MARKER_WORDS/
 * statusWordCandidates，editorSuggestLogic.test 钉死键清单与前缀往返）不感知别名；
 * 别名只进 stripMarkerText/deriveStatus 的读匹配面。互为非前缀（done/closed/blocked
 * 两两互不为前缀，补全往返要求如此；block 是 blocked 的前缀，故不作别名）。null 原型同款防御。
 */
export const MARKER_WORD_ALIASES: Readonly<Record<string, Status>> = Object.assign(
  Object.create(null) as Record<string, Status>,
  {
    "done": "已完成",
    "closed": "已完成",
    "blocked": "阻塞",
  },
);

/**
 * status-word completion candidates: marker words with the typed segment (query) as prefix. Empty string = no
 * typing, no popup (by design); prefix mismatch returns an empty array (the editor suggestion framework collapses
 * automatically, zero noise).
 * Optional words = the candidate word table, default STATUS_MARKER_WORDS (the zh word list; editorSuggestLogic pins
 * the key list and prefix round-trip); the editor side passes the word table of the current UI language (candidates
 * follow the UI language - en passes MARKER_WORD_ALIASES's key list done/closed/blocked, key order = display order;
 * word-form dual-recognition is guaranteed by stripMarkerText's read matching, so en words written into any-language
 * documents parse fine). This function knows nothing about language concepts (model has zero imports); word-table
 * choice is left to the caller.
 *
 * 状态词补全候选：已打片段（query）为前缀的标记词。空串 = 未打字不弹（设计如此）；
 * 前缀失配返回空数组（编辑器建议框架自动收起，零误扰）。
 * 可选 words = 候选词表，缺省 STATUS_MARKER_WORDS（中文词表；editorSuggestLogic 钉死键清单
 * 与前缀往返）；编辑器侧传当前界面语言词表（候选随界面语言——en 传 MARKER_WORD_ALIASES
 * 键表 done/closed/blocked，键序即展示序；词形双认由 stripMarkerText 读匹配面保证，en 词写进
 * 任何语言文档都可解析）。本函数不感知语言概念（model 零 import），词表选择留给调用方。
 */
export function statusWordCandidates(
  query: string,
  words: readonly string[] = STATUS_MARKER_WORDS,
): string[] {
  if (!query) return [];
  return words.filter((w) => w.startsWith(query));
}

/**
 * Marker-word recognition: after stripping sentence-final punctuation, a whole line equal to a done-marker sets the
 * completed status; the blocked-marker sets the blocked status. A marker word inside a sentence (e.g. "finished
 * liaising with ...") does not trigger. Judgement words come from the word tables
 * (MARKER_WORD_STATUS / MARKER_WORD_ALIASES), not from literals in this function.
 *
 * 标记词识别：剥句末标点后整行等于 `完成`/`办结` → 已完成；`阻塞` → 阻塞。
 * 写在句子里的"完成了对接"不触发。判定词取自词表（MARKER_WORD_STATUS / MARKER_WORD_ALIASES），
 * 而非本函数内的字面量。
 */
export function stripMarkerText(text: string): Status | null {
  const t = text
    .trim()
    .replace(/[。．.,，、!！?？;；:：~～…]+$/, "")
    .trim();
  return MARKER_WORD_STATUS[t] ?? MARKER_WORD_ALIASES[t.toLowerCase()] ?? null;
}

export interface DerivedStatus {
  status: Status;
  /**
   * First actual record day
   *
   * 首条实际记录日
   */
  firstRecordDay?: number;
  /**
   * Last actual record day
   *
   * 末条实际记录日
   */
  lastRecordDay?: number;
  /**
   * Day of the record that last set the completed status (when the current status is completed, this is the completion day)
   *
   * 最后一次置为已完成的那条记录日（当前状态为已完成时 = 完成日）
   */
  completedDay?: number;
  /**
   * Day of the record that last set the blocked status
   *
   * 最后一次置为阻塞的那条记录日
   */
  blockedDay?: number;
}

/**
 * Status derivation (pure function, with an as-of parameter asOfDay: Gantt = today, weekly report = end of week).
 * Zero records = not started; scanned in time order, the last record wins -
 * marker rows set the corresponding status, plain records push the status back to in-progress (re-open/unblock).
 *
 * 状态推导（纯函数，带时点参数 asOfDay：甘特=今天、周报=截至周末）。
 * 零记录=未开始；按时间顺序扫描，最后一条说了算——
 * 标记行置对应状态，普通记录一律推回"进行中"（重开/解除）。
 */
export function deriveStatus(records: WorkRecord[], asOfDay: number): DerivedStatus {
  // Status literals are taken from STATUS_LIST as the single source instead of hard-coded strings
  // 状态字面量取自 STATUS_LIST 单一来源，而非硬编码字符串
  const out: DerivedStatus = { status: STATUS_LIST[0] };
  let status: Status = STATUS_LIST[0];
  for (const r of records) {
    if (r.day > asOfDay) continue;
    const marker = stripMarkerText(r.text);
    status = marker ?? STATUS_LIST[1];
    if (out.firstRecordDay === undefined) out.firstRecordDay = r.day;
    out.lastRecordDay = r.day;
    if (marker === STATUS_LIST[3]) out.completedDay = r.day;
    if (marker === STATUS_LIST[2]) out.blockedDay = r.day;
  }
  out.status = status;
  return out;
}

// ---------- Click-to-insert rows (the only path that writes weekly notes) ----------
// ---------- 点击补行（唯一写周记的场景） ----------

/**
 * In the weekly note lines, "ensure the day heading and ancestor-chain work-item headings exist for a day, and give
 * a landing point per the unified three cursor rules" (pure function; inserts headings only, **never pre-writes
 * "- " content rows**).
 * 
 * Content rows are never pre-written: the marker syntax of a new row (`- `, `- [ ]` or other) is left to the
 * person writing the note, and a pre-written row that is never used would remain as a leftover empty "- " row. An
 * empty "- " row is not a storage structure (status derivation only counts non-empty content rows).
 * 
 * Unified three cursor rules (apply to every jump/insert entry - Gantt clicks, etc.):
 * (1) target heading (with full heading path) absent -> generate the missing heading lines, cursor = **end of the
 *     target heading line**;
 * (2) heading exists but has no content -> cursor = **end of the heading line**;
 * (3) heading exists and already has content -> cursor = **end of the last content line**.
 * "Last" always means the end of some line; no line is ever created; an existing empty "- " row is a non-empty line
 * ("- " has length 2), i.e. a content row, so the cursor naturally lands at its line end - the "reuse" semantics fall
 * out of rule 3, no special-casing, no duplicate appends.
 * 
 * Other behavior:
 * - First line not `# ` -> prepend the week title (fallback);
 * - Day heading absent -> insert the standard `## YYYYMMDD` + weekday-suffix heading before the first existing
 *   day heading with a later date; append at file end only when no later day exists (existing sections are not
 *   reordered or moved);
 * - Missing work items -> fill in level by level from the first missing one, inserted at the end of the owning
 *   container's section (day or nearest ancestor), skipping trailing blank lines;
 * - **path = [] (semantics)**: only ensure the day heading exists (create if missing); cursor always =
 *   end of the day heading line (degenerate case of rule 1), never content rows - the rule "jump to today's
 *   section" neither pre-inserts rows nor presses Enter for you.
 * - Optional ledgerOrder: when passed (the ledger document-order array of all work items' full-path pathKeys),
 *   missing target headings and ancestor chains are **inserted level by level in ledger order** - each level before the
 *   first same-level block that sorts later (e.g. an item with ledger order 2 lands right before one with order 5); if
 *   none sorts later, at the end of that sibling group (orphans count as maximum order, see computeInsertPosition); day
 *   heading creation follows the chronological insertion rule above; the path = [] semantics and the three cursor rules
 *   are the same as above (coordinates are computed on the final text: reorder first, compute the cursor last). **Default (not passed) =
 *   append at the end of the container section**.
 *
 * 在周记行数组中"确保某日存在日标题与祖先链工作项标题，并按统一光标三规则给出落点"
 * （纯函数；只补标题、**不预写 `- ` 内容行**）。
 *
 * 不预写内容行：新行用 `- `、`- [ ]` 还是别的语法由记录者自行决定，预先写出却不用的行会残留为
 * 空 `- ` 行。空 `- ` 行非存储结构（状态推导只认非空内容行）。
 *
 * 统一光标三规则（适用于一切跳转补行入口——甘特点击等）：
 * ① 目标标题（含完整标题路径）不存在 → 生成缺失的标题行，光标 = **目标标题行末**；
 * ② 标题已存在但名下无内容 → 光标 = **标题行末**；
 * ③ 标题已存在且名下已有内容 → 光标 = **内容最后一行的行末**。
 * "最后"均指某行行末，一律不新建行；既有空 `- ` 行是非空行（`- ` 长 2）即内容行，
 * 光标自然落其行末——"复用"语义由规则③自然达成，无需特判、不重复追加。
 *
 * 其余行为：
 * - 首行非 `# ` → 前置补周标题（兜底）；
 * - 日标题不存在 → 按标准 `## YYYYMMDD（星期X）` 插到第一个日期更晚的已有日标题之前；
 *   没有更晚日才追加文件尾（不改动、不重排既有小节）；
 * - 工作项缺失 → 从缺失层起逐级补齐，插到所属容器（日或最近祖先）小节末尾（越过尾部空行）；
 * - **path = []（专用口径）**：仅确保日标题存在（缺失则新建），光标一律 = 日标题
 *   行末（规则①的退化情形），永不补内容行——"跳到今天小节"不预插行不代回车。
 * - 可选 ledgerOrder：
 *   传入（工作项全路径 pathKey 的台账文档序数组）时，缺失的目标标题与祖先链**逐级按
 *   台账序插位**——每级插到同级第一个台账序靠后的块之前（例如台账序为 2 的工作项就落在序为 5 的项之前），无更
 *   靠后者插到该同级组末尾（孤儿视作最大序，见 computeInsertPosition）；日标题创建按上面的按日期插位规则；
 *   path = [] 语义与光标三规则同上（坐标在最终文本上计算：先重排后算光标）。
 *   **缺省（不传）= 追加到容器小节末尾**。
 */
/**
 * Insert a missing day heading (with its ancestor chain) at its chronological position: before the first
 * existing day heading whose date is later; append at file end only when no later day exists. Existing
 * sections stay byte-identical; keep one blank line on each side, reusing an existing blank before the
 * insertion point instead of doubling it.
 *
 * 按日期插入缺失的日标题（连同祖先链）：插到第一个日期更晚的已有日标题之前；没有更晚日才追加文件尾。
 * 既有小节逐字节不动；前后各留一个空行，插入点前已有空行则复用，不叠加。
 */
function insertDaySection(
  out: string[],
  monday: number,
  day: number,
  path: string[],
  dialect?: Dialect,
): { lines: string[]; cursorLine: number; cursorCh: number } {
  const chain = [`## ${formatDayLabel(day, dialect)}`];
  for (let k = 0; k < path.length; k++) chain.push(`${"#".repeat(k + 3)} ${path[k]}`);
  let insertAt = -1;
  for (let i = 0; i < out.length; i++) {
    const m = /^##\s+(.*)$/.exec(out[i]);
    if (!m) continue;
    const d = resolveDayHeading(monday, m[1]);
    if (d !== null && d > day) {
      insertAt = i;
      break;
    }
  }
  if (insertAt < 0) {
    while (out.length && !out[out.length - 1].trim()) out.pop();
    const add = ["", ...chain];
    const cursorLine = out.length + add.length - 1;
    out.push(...add);
    return { lines: out, cursorLine, cursorCh: chain[chain.length - 1].length };
  }
  const add: string[] = [];
  if (insertAt > 0 && out[insertAt - 1].trim()) add.push("");
  add.push(...chain, "");
  out.splice(insertAt, 0, ...add);
  const cursorLine = insertAt + (add[0] === "" ? 1 : 0) + chain.length - 1;
  return { lines: out, cursorLine, cursorCh: chain[chain.length - 1].length };
}

export function upsertDayEntry(
  lines: string[],
  monday: number,
  day: number,
  path: string[],
  ledgerOrder?: string[],
  dialect?: Dialect,
): { lines: string[]; cursorLine: number; cursorCh: number } {
  let out = [...lines];
  if (!out.length || !/^#\s/.test(out[0])) {
    // Fallback: prepend the week title when the first line is not an H1
    // 首行非一级标题时兜底补周标题
    out = [weekNoteHeader(monday, dialect), "", ...out];
  }

  let dayLine = -1;
  for (let i = 0; i < out.length; i++) {
    const m = /^##\s+(.*)$/.exec(out[i]);
    if (m && resolveDayHeading(monday, m[1]) === day) {
      dayLine = i;
      break;
    }
  }

  if (path.length === 0) {
    // semantics: only ensure the day heading exists (never insert content rows). Existing -> zero line changes;
    // missing -> insert at its chronological position (or append when no later day exists); cursor = end of the day heading.
    // 口径：只确保日标题（永不补内容行）。已有 → 零行变更；缺失 → 按日期插位（无更晚日则追加）；光标 = 日标题行末。
    if (dayLine >= 0) return { lines: out, cursorLine: dayLine, cursorCh: out[dayLine].length };
    return insertDaySection(out, monday, day, [], dialect);
  }

  if (dayLine < 0) {
    // New day heading: insert chronologically before the first later day, or append at EOF when none is later;
    // existing sections are not moved. Cursor = end of the target heading (the last newly inserted heading line).
    // 新建日标题：按日期插到第一个更晚日之前；没有更晚日则追加文件尾；既有小节不搬移。
    // 光标 = 目标标题（最后一条新插标题）行末。
    return insertDaySection(out, monday, day, path, dialect);
  }

  // Day section ends at the next # / ## heading or EOF
  // 日小节结束 = 下一个 # / ## 标题或 EOF
  const dayEnd = (() => {
    let e = dayLine + 1;
    while (e < out.length && !/^#{1,2}\s/.test(out[e])) e++;
    return e;
  })();

  // Walk path to find the deepest existing ancestor (cursor = its heading line, cursorLevel = its level)
  // 沿 path 找最深已存在的祖先（cursor = 其标题行，cursorLevel = 其层级）
  let cursor = -1;
  let cursorLevel = 0;
  let found = 0;
  for (let k = 0; k < path.length; k++) {
    const hashes = k + 3;
    const re = new RegExp(`^${"#".repeat(hashes)}\\s+(.*)$`);
    const startScan = cursor < 0 ? dayLine + 1 : cursor + 1;
    const containerHashes = cursor < 0 ? 2 : cursorLevel + 2;
    let end = startScan;
    while (end < out.length) {
      if (/^#{1,2}\s/.test(out[end])) break;
      if (cursor >= 0 && new RegExp(`^#{1,${containerHashes}}\\s`).test(out[end])) break;
      end++;
    }
    if (end > dayEnd) end = dayEnd;
    let hit = -1;
    for (let j = startScan; j < end; j++) {
      const m = re.exec(out[j]);
      if (m && m[1].trim() === path[k]) {
        hit = j;
        break;
      }
    }
    if (hit < 0) break;
    cursor = hit;
    cursorLevel = k + 1;
    found = k + 1;
  }

  if (found === path.length && cursor >= 0) {
    // Target exists: zero line changes (no appends, no insertions). Rules 2/3:
    // content block = the lines after the target heading up to the next heading of level 1-6 (or the end of the day section); non-blank lines inside are content lines;
    // with content lines -> cursor = end of the last content line (skip pure blank lines at the block tail first - blank lines never count as content);
    // block all blank/empty -> cursor = end of the target heading line.
    // 目标已存在：零行变更（不追加、不插行）。规则②/③：
    // 内容块 = 目标标题行之后到下一个 `#{1,6}` 标题（或日小节末）为止，块内非空行 = 内容行；
    // 有内容行 → 光标 = 最后一条内容行行末（跳过块尾纯空行再取——空行永远不算内容）；
    // 块内全空/无行 → 光标 = 目标标题行末。
    let end = cursor + 1;
    while (end < out.length && end < dayEnd && !/^#{1,6}\s/.test(out[end])) end++;
    let last = end - 1;
    // Skip trailing blank lines of the block to find the last content line
    // 越过块尾纯空行取最后内容行
    while (last > cursor && !out[last].trim()) last--;
    if (last > cursor) return { lines: out, cursorLine: last, cursorCh: out[last].length };
    return { lines: out, cursorLine: cursor, cursorCh: out[cursor].length };
  }

  // Missing: complete the ancestor-chain headings from the found level down (no "- " written, rule 1).
  // 缺失：从 found 层起补齐祖先链标题（不写 `- `，规则①）。
  if (ledgerOrder) {
    // insert level by level in ledger order - each level goes before the first same-level block that sorts later in the ledger;
    // if none sorts later, at the end of that sibling group (orphans count as maximum order). Cursor = end of the last newly inserted heading
    // (= the target heading, rule 1); coordinates are computed on the final text (reorder first, compute the cursor last).
    // 按台账序逐级插位——每级插到同级第一个台账序靠后的块之前，无更靠后者
    // 插到该同级组末尾（孤儿视作最大序）。光标 = 最后新插标题（= 目标标题）行末（规则①），
    // 坐标在最终文本上计算（先重排，后算光标）。
    let cursorLine = -1;
    for (let k = found; k < path.length; k++) {
      const at = computeInsertPosition(out, monday, day, path.slice(0, k), path[k], ledgerOrder);
      // Guard (container location failure is theoretically unreachable - the ancestor chain was ensured by the found-scan / previous insertions):
      // fall back to the container start = the line after the deepest existing ancestor (for the day container, the line after the day heading)
      // 防御（容器定位失败理论不可达——祖先链已由 found 扫描/前一轮插位确保存在）：
      // 回落到容器起点 = 已有最深祖先的下一行（日容器 = 日标题的下一行）
      const fallback = k === found ? (cursor < 0 ? dayLine + 1 : cursor + 1) : cursorLine + 1;
      const at2 = at >= 0 ? at : fallback;
      out.splice(at2, 0, `${"#".repeat(k + 3)} ${path[k]}`);
      cursorLine = at2;
    }
    return { lines: out, cursorLine, cursorCh: out[cursorLine].length };
  }
  // Default (no ledgerOrder passed): insert at the end of the container section (skipping trailing blank lines)
  // 缺省（未传 ledgerOrder）：插到容器小节末尾（越过尾部空行）
  const containerHashes = found === 0 ? 2 : found + 2;
  const startScan = found === 0 ? dayLine + 1 : cursor + 1;
  let end = startScan;
  while (end < out.length) {
    if (/^#{1,2}\s/.test(out[end])) break;
    if (found > 0 && new RegExp(`^#{1,${containerHashes}}\\s`).test(out[end])) break;
    end++;
  }
  if (end > dayEnd) end = dayEnd;
  let insertAt = end;
  while (insertAt > startScan && !out[insertAt - 1].trim()) insertAt--;
  const add: string[] = [];
  for (let k = found; k < path.length; k++) add.push(`${"#".repeat(k + 3)} ${path[k]}`);
  out.splice(insertAt, 0, ...add);
  // Last inserted heading = the target title
  // 最后一条新插标题 = 目标标题
  const cursorLine = insertAt + add.length - 1;
  return { lines: out, cursorLine, cursorCh: out[cursorLine].length };
}

export interface InsertedContentLine {
  /**
   * New line array (the input array is never mutated)
   *
   * 新行数组（绝不原地修改输入）
   */
  lines: string[];
  /**
   * Final line index of the content line (inserted, replaced, or the already-present duplicate)
   *
   * 内容行的最终行号（新插、替换，或已存在同文的原行）
   */
  line: number;
}

/**
 * Inserts a content line directly after the cursor line returned by upsertDayEntry (click-to-insert
 * paths return the target heading line or the last content line under it). Rules:
 * - the cursor line already equals the content text -> no change (double-click dedupe);
 * - the cursor line is an empty list bullet (`-` / `- `) -> replace it instead of stacking a
 *   second bullet;
 * - otherwise insert after the cursor line (before any child heading/blank separator that follows).
 * Pure: returns a new array, never mutates the input; out-of-range cursor or blank content -> null.
 *
 * 在 upsertDayEntry 返回的光标行后插入内容行（点击补行路径返回目标标题行或
 * 其最后一条内容行）。规则：
 * - 光标行已等于内容文本 → 零变化（连点去重）；
 * - 光标行是空列表项（`-` / `- `）→ 替换它，不再叠第二条；
 * - 其余插在光标行之后（位于后续子标题/空行分隔之前）。
 * 纯函数：返回新数组，不原地修改；光标越界或内容为空 → null。
 */
export function insertContentLineAfter(
  lines: string[],
  cursorLine: number,
  contentLine: string,
): InsertedContentLine | null {
  if (!Number.isInteger(cursorLine) || cursorLine < 0 || cursorLine >= lines.length) return null;
  const text = contentLine.trim();
  if (!text) return null;
  const current = (lines[cursorLine] ?? "").trim();
  if (current === text) return { lines, line: cursorLine };
  if (current === "-" || current === "- ") {
    const replaced = [...lines];
    replaced[cursorLine] = contentLine;
    return { lines: replaced, line: cursorLine };
  }
  const inserted = [...lines];
  inserted.splice(cursorLine + 1, 0, contentLine);
  return { lines: inserted, line: cursorLine + 1 };
}

// ---------- Weekly note maintenance pass (bare-shell cleanup + ledger-order sorting) ----------
// ---------- 周记维护 pass（裸标题壳清理 + 台账序排序） ----------

/**
 * Shell-cleanup exemption window (days): sections with date > today - exemption window are never
 * touched. Default 1 = today only exempt - the current day's section is never touched (the anti-flapping rule:
 * constraint "deletion must not happen as part of row insertion"); yesterday and earlier enter shell-cleanup scope
 * (a day's shells are cleaned from the next day onwards);
 * changing the value tunes the exemption window (2 = keep yesterday too).
 *
 * 清壳豁免期（天）：小节日期 > today − 豁免期的一律不动。默认 1 = 仅当日
 * 豁免——当日小节永不动（防抖动规则："删除时机不能是补行本身"），昨日及更早入清壳范围
 * （某日的壳自次日起清理）；调值即调豁免窗（2 = 再保昨日）。
 */
export const SHELL_EXEMPT_DAYS = 1;

/**
 * A work-item heading block inside a day section (category 1 of the three-way split: ### through ######, same stack semantics as parseJournalWeek)
 *
 * 日小节内的工作项标题块（三分类之①：`###`~`######`，与 parseJournalWeek 同款栈语义）
 */
export interface DaySectionBlockScan {
  /**
   * Heading line number (0-based)
   *
   * 标题行号（0 基）
   */
  titleLine: number;
  /**
   * Work-item level 1-4 (### = 1)
   *
   * 工作项层级 1~4（### = 1）
   */
  level: number;
  /**
   * Heading text (trimmed)
   *
   * 标题文本（trim 后）
   */
  title: string;
  /**
   * Full path (parent chain + self; out-of-level writing is reconciled by stack semantics, same convention as parseJournalWeek)
   *
   * 完整路径（父链 + 自身；越级书写按栈语义互认，与 parseJournalWeek 同口径）
   */
  path: string[];
  /**
   * End of the block region (exclusive) = the next heading of any level or the end of the day section - lines "under" the block run to the next heading
   *
   * 块区域结束（exclusive）＝下一个任意级别标题行或日小节尾——"名下"行到下一标题为止
   */
  regionEnd: number;
  /**
   * Line numbers of content lines under the block (0-based ascending; empty "- " rows also count as content - fake-shell protection)
   *
   * 名下内容行行号（0 基升序；空 `- ` 行也算内容行——假壳保护）
   */
  contentLines: number[];
  /**
   * Line numbers of free lines under the block (ascending; prose lines - parsed as the day's prose; sorting pins them in place by this list; shell cleanup never deletes prose)
   *
   * 名下自由行行号（升序；散文行——解析归当日随笔；排序据此钉原位，清壳永不删散文）
   */
  freeLines: number[];
  /**
   * Line numbers of blank lines under the block (ascending; blank lines carry no parsing semantics - they move with the block and are deleted with the branch during shell cleanup)
   *
   * 名下空行行号（升序；空行无解析语义，随块搬移、清壳时随枝删除）
   */
  blankLines: number[];
  /**
   * Direct child blocks (headings one level deeper opened under stack semantics, in document order)
   *
   * 直接子块（栈语义下更深一级打开的标题，文档序）
   */
  children: DaySectionBlockScan[];
}

/**
 * Output of a day-section scan (three-way split: (1) work-item heading blocks, (2) content lines under them, (3) headingless free lines; blank lines are attributed separately)
 *
 * 日小节扫描产出（三分类：①工作项标题块 ②名下内容行 ③无标题自由行；空行单独归属）
 */
export interface DaySectionScan {
  /**
   * Day (epoch days; resolveDayHeading has resolved the date within the week)
   *
   * 日（epoch days；resolveDayHeading 已解析出本周内日期）
   */
  day: number;
  /**
   * Day heading line number (0-based)
   *
   * 日标题行号（0 基）
   */
  dayLine: number;
  /**
   * End of the day section (exclusive) = the next #/## heading line or EOF
   *
   * 日小节结束（exclusive）＝下一个 `#`/`##` 标题行或 EOF
   */
  dayEnd: number;
  /**
   * Top-level work-item blocks (### level, document order)
   *
   * 顶层工作项块（### 级，文档序）
   */
  blocks: DaySectionBlockScan[];
  /**
   * Line numbers of headingless free lines (ascending; = each block's freeLines unioned with unclaimed free lines - the full category-3 list)
   *
   * 无标题自由行行号（升序；= 各块 freeLines ∪ 无主自由行——三分类之③全清单）
   */
  freeLines: number[];
  /**
   * Line numbers of unclaimed blank lines (ascending; under no block - pinned in place during sorting)
   *
   * 无主空行行号（升序；不落在任何块名下——排序时钉原位）
   */
  looseBlanks: number[];
}

/**
 * Whole-document day-section block scan (stack semantics shared with parseJournalWeek/scanJournalHeads):
 * - a `##` whose text resolves to a date in this week opens a day section; `#` and unresolvable `##` (e.g. a `##`
 *   remarks section) exit the day context, and following lines/headings are not collected (same convention as the
 *   parser's "ignore before the first day heading");
 * - `###`~`######` -> work-item heading blocks, level = level - 2, parent = the nearest shallower open heading on the
 *   stack (out-of-level reconciled);
 * - content lines (`-`/`*`/`+`/indented, **empty "- " rows count too**) belong to the most recently opened block;
 *   none open -> free lines;
 * - prose lines are always free lines (parsed as the day's prose) - when under a block they are also recorded in
 *   that block's freeLines (pinned in place during sorting, never deleted by shell cleanup, and **excluded from
 *   shell judgement** - prose is not work-item content);
 * - blank lines belong to the most recently opened block (move with it / deleted with its branch); none open ->
 *   looseBlanks (pinned in place).
 * Pure function: reads lines only, zero side effects.
 *
 * 全文档日小节块扫描（与 parseJournalWeek/scanJournalHeads 同源栈语义）：
 * - `##` 文本解析出本周日期 → 开启日小节；`#` 与解析不出的 `##`（如 `## 备注小节`）→
 *   出日上下文，其后行/标题不收集（与 parser"首个日标题前忽略"同口径）；
 * - `###`~`######` → 工作项标题块，level = 级别-2，父项 = 栈内最近更浅标题（越级互认）；
 * - 内容行（`-`/`*`/`+`/缩进，**空 `- ` 行也算**）归属最近打开的块；无打开块 → 自由行；
 * - 散文行一律自由行（解析归当日随笔）——落在块名下同时记入该块 freeLines（排序钉原位、
 *   清壳永不删，**不参与壳判定**——散文不是工作项内容）；
 * - 空行归属最近打开的块（随块搬移/随枝删除），无打开块 → looseBlanks（钉原位）。
 * 纯函数：只读 lines，零副作用。
 */
export function scanJournalDaySections(lines: string[], monday: number): DaySectionScan[] {
  const out: DaySectionScan[] = [];
  let sec: DaySectionScan | null = null;
  const stack: DaySectionBlockScan[] = [];
  const closeSection = (endLine: number): void => {
    if (!sec) return;
    sec.dayEnd = endLine;
    // Only the stack top's regionEnd is still undelimited (deeper blocks are delimited as they open - when a new heading appears, delimit the stack top first, then pop)
    // 仅栈顶的 regionEnd 未定界（深层块随开随定——新标题出现时先给栈顶定界再弹栈）
    if (stack.length) stack[stack.length - 1].regionEnd = endLine;
    stack.length = 0;
    sec = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const hm = /^(#{1,6})\s+(.*)$/.exec(raw);
    if (hm) {
      const hashes = hm[1].length;
      const text = hm[2].trim();
      if (hashes <= 2) {
        closeSection(i);
        if (hashes === 2) {
          const d = resolveDayHeading(monday, text);
          if (d !== null) {
            sec = {
              day: d,
              dayLine: i,
              dayEnd: lines.length,
              blocks: [],
              freeLines: [],
              looseBlanks: [],
            };
            out.push(sec);
          }
        }
        continue;
      }
      // Not collected before the first day heading (or after an invalid ##)
      // 首个日标题前（或非法 ## 之后）不收集
      if (!sec) continue;
      if (stack.length) stack[stack.length - 1].regionEnd = i;
      const level = hashes - 2;
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      const parentPath = stack.map((s) => s.title);
      const block: DaySectionBlockScan = {
        titleLine: i,
        level,
        title: text,
        path: parentPath.concat(text),
        regionEnd: -1,
        contentLines: [],
        freeLines: [],
        blankLines: [],
        children: [],
      };
      if (stack.length) stack[stack.length - 1].children.push(block);
      else sec.blocks.push(block);
      stack.push(block);
      continue;
    }
    if (!sec) continue;
    if (!raw.trim()) {
      if (stack.length) stack[stack.length - 1].blankLines.push(i);
      else sec.looseBlanks.push(i);
      continue;
    }
    if (isContentLine(raw)) {
      if (stack.length) stack[stack.length - 1].contentLines.push(i);
      // Unclaimed list/indented lines become free lines
      // 无主列表行/缩进行 → 自由行
      else sec.freeLines.push(i);
      continue;
    }
    // Prose line: parsed as the day's prose (a free line); if it falls under a block it is also recorded in that block's freeLines (for pinning during sorting)
    // 散文行：解析归当日随笔（自由行）；落在块名下同时记入块 freeLines（排序钉原位用）
    if (stack.length) stack[stack.length - 1].freeLines.push(i);
    sec.freeLines.push(i);
  }
  closeSection(lines.length);
  return out;
}

/**
 * Line ranges to delete in shell cleanup (0-based, start inclusive / end exclusive; one contiguous range per pruned branch)
 *
 * 清壳的删除行区间（0 基，含 start 不含 end；一个整枝一个连续区间）
 */
export interface ShellRemovalRange {
  start: number;
  end: number;
}

/**
 * "YYYYMMDD" compact form -> epoch days; invalid (wrong format / bad date) returns null
 *
 * "YYYYMMDD" 紧凑式 → epoch days；非法（格式不符/坏日期）返回 null
 */
function parseCompactDay(s: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  if (dayToString(parseDay(iso)) !== iso) return null;
  return parseDay(iso);
}

/**
 * Bare-shell judgement: zero content lines under the item (empty "- " rows count as content - fake-shell protection)
 * and all child blocks are shells (no surviving child). Prose under the item does **not** anchor it - by parsing
 * conventions prose belongs to the day's prose and is not an actual record of the work item, so deleting the heading
 * keeps the prose and the prose stays pinned in place, byte-for-byte.
 * Under this convention, cleanup and sorting commute and are idempotent: sorting pins prose at absolute original
 * positions and may make its former block "lose" the prose - if prose anchored blocks, a split block would become a
 * new shell next round (non-idempotent).
 *
 * 裸标题壳判定：名下零内容行（空 `- ` 行也算内容——假壳保护）+ 全部子块皆壳（无存活
 * 子块）。名下散文**不**锚定——散文按解析口径是当日随笔、不构成工作项的实际记录
 * 删标题留散文、散文钉原位逐字节守恒。此口径下清壳与排序可交换且幂等：排序把散文钉在
 * 绝对原位、可能使其原属块名下"失去"散文——若散文参与锚定，被拆散的块会在下一轮变成
 * 新壳（非幂等）。
 */
function isBareShell(b: DaySectionBlockScan): boolean {
  return b.contentLines.length === 0 && b.children.every(isBareShell);
}

/**
 * Total shell headings in the subtree (the removedShellCount semantics of recursive pruning)
 *
 * 子树内壳标题总数（递归整枝的 removedShellCount 口径）
 */
function countBareShells(b: DaySectionBlockScan): number {
  return 1 + b.children.reduce((n, c) => n + countBareShells(c), 0);
}

/**
 * Bare-shell scan: find past-day shells with "zero content lines and no surviving child
 * blocks", **pruned recursively** - parents/middle layers that become bare after child shells are deleted fold into
 * the same round; output = the list of line ranges to delete; deletable lines = all shell heading lines in the
 * branch + blank lines under them (blank lines go with the branch, leaving no orphans); **content lines / prose
 * lines are never deleted** (prose is pinned in place byte-for-byte and may interleave with heading lines -> one
 * branch can split into multiple contiguous ranges). Past days only: sections with date > today - SHELL_EXEMPT_DAYS
 * are all exempt (default: today only).
 * today is the YYYYMMDD compact form; unresolvable (invalid) -> nothing is cleaned (conservative: rather miss than
 * mis-delete).
 *
 * 裸标题壳扫描：找出既往日"名下零内容行且无存活子块"的壳，
 * **递归整枝**——子壳删掉后变裸的父/中间层同一轮并入；输出 = 删除行区间清单，可删行 =
 * 枝内全部壳标题行 + 名下空行（空行随枝删不留孤儿）；**内容行/散文行永不删除**（散文
 * 钉原位逐字节守恒，可能与标题行交错 → 一个枝可拆成多个连续区间）。只清既往日：小节
 * 日期 > today − SHELL_EXEMPT_DAYS 的一律豁免（默认仅当日）。
 * today 为 YYYYMMDD 紧凑式；解析不出（非法）→ 不清任何东西（保守：宁可漏删不误删）。
 */
export function findBareShells(
  lines: string[],
  monday: number,
  today: string,
): { ranges: ShellRemovalRange[]; shellCount: number } {
  const todayDay = parseCompactDay(today);
  if (todayDay === null) return { ranges: [], shellCount: 0 };
  const threshold = todayDay - SHELL_EXEMPT_DAYS;
  const ranges: ShellRemovalRange[] = [];
  let shellCount = 0;
  for (const sec of scanJournalDaySections(lines, monday)) {
    // Exempt: anything later than today - exempt window (default: today only) is left untouched
    // 豁免：晚于 today − 豁免期（默认仅当日）一律不动
    if (sec.day > threshold) continue;
    const visit = (b: DaySectionBlockScan): void => {
      if (isBareShell(b)) {
        // Removable lines of a pruned branch = all heading lines in the branch + blank lines under them (sorted ascending, then split into runs of
        // consecutive lines - prose/content lines are not included, so runs break naturally there)
        // 整枝可删行 = 枝内全部标题行 + 名下空行（升序化后按连续游程切段——散文/内容行
        // 不入列，游程自然断开）
        const lns: number[] = [];
        const walk = (x: DaySectionBlockScan): void => {
          lns.push(x.titleLine);
          for (const bl of x.blankLines) lns.push(bl);
          x.children.forEach(walk);
        };
        walk(b);
        lns.sort((p, q) => p - q);
        let s = lns[0];
        let prev = lns[0];
        for (let i = 1; i < lns.length; i++) {
          if (lns[i] === prev + 1) {
            prev = lns[i];
            continue;
          }
          ranges.push({ start: s, end: prev + 1 });
          s = prev = lns[i];
        }
        ranges.push({ start: s, end: prev + 1 });
        shellCount += countBareShells(b);
        return;
      }
      b.children.forEach(visit);
    };
    sec.blocks.forEach(visit);
  }
  return { ranges, shellCount };
}

/**
 * Shell-cleanup application: remove the ranged lines and return the new line array. Ranges must not overlap
 * (findBareShells output already satisfies this; defensively still sorted by start, later range wins on overlap).
 * No ranges = original returned (**byte-identical**, no reordering/normalization of any line); lines outside target
 * days are in no range and are preserved byte-for-byte.
 *
 * 清壳应用：按区间移除行返回新行数组。区间须互不重叠（findBareShells 产出即如此；
 * 防御性起见仍按 start 排序、重叠取后者）。无区间 = 原文返回（**字节级恒等**，不重排/
 * 归一化任何行）；目标日以外的行不在任何区间内，逐字节守恒。
 */
export function applyShellCleanup(
  lines: string[],
  ranges: ShellRemovalRange[],
): { lines: string[]; changed: boolean } {
  if (!ranges.length) return { lines, changed: false };
  const sorted = ranges.slice().sort((a, b) => a.start - b.start);
  const out: string[] = [];
  let pos = 0;
  for (const r of sorted) {
    while (pos < r.start && pos < lines.length) out.push(lines[pos++]);
    pos = Math.max(pos, r.end);
  }
  while (pos < lines.length) out.push(lines[pos++]);
  return { lines: out, changed: true };
}

/**
 * ledgerOrder (the ledger document-order array of all work items' full-path pathKeys) -> null-prototype ordinal map
 * (same vigilance: when a pathKey happens to be a prototype-chain key like __proto__/toString it is treated as
 * a plain key, no values pulled from Object.prototype). Unknown paths (orphans) have no ordinal - ledgerOrder.length
 * serves as the maximum-order sentinel (last); a finite sentinel avoids Infinity subtraction producing NaN and
 * breaking the comparator.
 *
 * ledgerOrder（工作项全路径 pathKey 的台账文档序数组）→ null 原型序数映射（同款
 * 警惕：pathKey 碰巧是 __proto__/toString 这类原型链键名时按普通键处理，不从
 * Object.prototype 捞值）。未知路径（孤儿）无序数——以 ledgerOrder.length 为最大序
 * 哨兵（殿后），有限哨兵避免 Infinity 相减得 NaN 破坏比较器。
 */
function buildLedgerOrdinals(
  ledgerOrder: string[],
): { ord: Record<string, number | undefined>; sentinel: number } {
  const ord: Record<string, number | undefined> = Object.create(null) as Record<
    string,
    number | undefined
  >;
  for (let i = 0; i < ledgerOrder.length; i++) {
    // First occurrence wins (duplicates are out of contract)
    // 首见为准（契约内不重复）
    if (ord[ledgerOrder[i]] === undefined) ord[ledgerOrder[i]] = i;
  }
  return { ord, sentinel: ledgerOrder.length };
}

/**
 * Ledger ordinal of a path (unknown = sentinel = maximum order; orphans go last)
 *
 * 路径的台账序数（未知 = 哨兵 = 最大序，孤儿殿后）
 */
function ledgerOrdinalOf(
  ord: Record<string, number | undefined>,
  sentinel: number,
  path: string[],
): number {
  return ord[pathKey(path)] ?? sentinel;
}

/**
 * Sort one day section (the core: shared by sortDaySection's single-day API and the maintenancePass full pass).
 * Returns the replacement line array for the section span (dayLine+1 ~ dayEnd) (**length-identical** - only swapped
 * within the span), or null when already ordered (byte-identical). Algorithm = the weekly-note mirror of
 * reorderLedgerRows:
 * - each sibling group (a parent block's children / the day's top-level blocks) is reordered by ledger order,
 *   key = (ordinal, original index) - an explicit secondary key delivers "stable sort" semantics (orphans keep their
 *   relative order), independent of sort's stability;
 * - subtrees move whole: DFS-order output = block heading + its movable lines (content/blank, in original order) +
 *   child blocks recursed in the new order;
 * - headingless free lines (prose + unclaimed list rows) and unclaimed blank lines are **pinned in place** (absolute
 *   line numbers never move) - heading-block moves skip them without carrying them; a free line landing between two
 *   moved rows has no parsing impact (prose takes no part in tree attribution);
 * - assembly = the slots other than free/unclaimed-blank lines are refilled in the new DFS order; conservation guard:
 *   if slot count does not equal movable row count, the original text is left untouched (theoretically unreachable).
 *
 * 排序单个日小节（内核：sortDaySection 单日 API 与 maintenancePass 全量 pass 共用）。
 * 返回小节 span（dayLine+1 ~ dayEnd）的替换行数组（**长度恒等**——只在 span 内置换），
 * 已有序返回 null（字节恒等）。算法 = reorderLedgerRows 的周记侧镜像：
 * - 每个同级组（同父块的孩子 / 日顶层块）按台账序重排，键 = (序数, 原始序)——显式二级
 *   键达成"稳定排序"语义（孤儿彼此保持原相对顺序），不依赖 sort 实现的稳定性；
 * - 子树整体搬移：DFS 序输出 = 块标题 + 名下可搬行（内容/空行，原行序）+ 子块按新序递归；
 * - 无标题自由行（散文 + 无主列表行）与无主空行**钉原位**（绝对行号不动），标题块搬移
 *   时跳过它们不携带——自由行落进搬移块两行之间亦无解析影响（随笔不参与树归属）；
 * - 装配 = 自由行/无主空行以外的槽位按新 DFS 序顺次回填；守恒防御：槽位数 ≠ 可搬行数
 *   时不动原文（理论不可达）。
 */
function sortDaySectionSpan(
  lines: string[],
  sec: DaySectionScan,
  ord: Record<string, number | undefined>,
  sentinel: number,
): string[] | null {
  const keyOf = (b: DaySectionBlockScan): number => ledgerOrdinalOf(ord, sentinel, b.path);
  // In document order, sibling groups always have non-increasing levels (stack semantics: the next sibling heading pops the previous one). The parse tree is
  // uniquely determined by the heading-level sequence - moving a cross-level run would nest deeper headings under shallower ones and change parent chains
  // (out-of-level writing), so reordering happens only within level runs (stably, by (ledger order, original order) inside a run) -
  // the structural equivalent, on the weekly-note side, of the "same-level reordering only" tree-validity constraint of reorderLedgerRows.
  // 同级组在文档序中级别必非递增（栈语义：后一个同级标题把前者弹出为止）。解析树由
  // 标题级别序列唯一决定——跨等级游程搬移会让更深标题嵌进更浅标题、改变父链（越级
  // 书写场景），故重排只在等级游程内进行（游程内按 (台账序, 原始序) 稳定重排）——
  // reorderLedgerRows"只许同级重排"的树有效性约束在周记侧的结构等价物。
  const sortSiblings = (kids: DaySectionBlockScan[]): DaySectionBlockScan[] => {
    const runs: DaySectionBlockScan[][] = [];
    for (const k of kids) {
      const last = runs[runs.length - 1];
      if (last && last[0].level === k.level) last.push(k);
      else runs.push([k]);
    }
    const out: DaySectionBlockScan[] = [];
    for (const run of runs) {
      const sorted = run
        .map((b, i) => ({ b, i }))
        .sort((x, y) => keyOf(x.b) - keyOf(y.b) || x.i - y.i);
      for (const s of sorted) out.push(s.b);
    }
    return out;
  };
  const emit = (b: DaySectionBlockScan, out: string[]): void => {
    out.push(lines[b.titleLine]);
    // Original line order (content and blank lines interleaved)
    // 原行序（内容+空行交错）
    const own = b.contentLines.concat(b.blankLines).sort((x, y) => x - y);
    for (const ln of own) out.push(lines[ln]);
    for (const k of sortSiblings(b.children)) emit(k, out);
  };
  const fill: string[] = [];
  for (const t of sortSiblings(sec.blocks)) emit(t, fill);
  const pinned = new Set<number>(sec.freeLines);
  for (const lb of sec.looseBlanks) pinned.add(lb);
  let slots = 0;
  for (let i = sec.dayLine + 1; i < sec.dayEnd; i++) if (!pinned.has(i)) slots++;
  // Guard: leave the text untouched if conservation is violated
  // 防御：守恒破坏时不动原文
  if (fill.length !== slots) return null;
  const span: string[] = [];
  let k = 0;
  for (let i = sec.dayLine + 1; i < sec.dayEnd; i++) {
    span.push(pinned.has(i) ? lines[i] : fill[k++]);
  }
  for (let i = 0; i < span.length; i++) {
    // Changed
    // 有变化
    if (span[i] !== lines[sec.dayLine + 1 + i]) return span;
  }
  // Already ordered: byte-identical
  // 已有序：字节恒等
  return null;
}

/**
 * Sort day sections chronologically (Monday -> Sunday), moving each day's whole body with it. Only a
 * contiguous run of day sections is sorted: if a non-day `#`/`##` heading cuts between them, the text is
 * left untouched (no cross-section movement). Trailing blank lines stay in their positional gaps, so the
 * line count and separator layout are preserved. Multiple sections of the same day keep their relative
 * order (stable). Already ordered -> original reference, changed = false.
 *
 * 按日期（周一 → 周日）重排日小节，整节内容随日移动。只处理连续的日小节：日小节之间出现
 * 非日 `#`/`##` 标题时原样不动（不跨节搬移）。小节尾部空行留在原来的位置间隙里，行数与
 * 分隔布局不变；同日多小节保持相对顺序（稳定）；已有序时返回原引用且 changed = false。
 */
export function sortDayHeadings(
  lines: string[],
  monday: number,
): { lines: string[]; changed: boolean } {
  const secs = scanJournalDaySections(lines, monday);
  if (secs.length < 2) return { lines, changed: false };
  // Contiguous day sections only: a non-day H1/H2 between them is a barrier we refuse to cross.
  // 仅连续日小节：中间的非日 H1/H2 视为屏障，不跨节搬移。
  for (let i = 1; i < secs.length; i++) {
    if (secs[i - 1].dayEnd !== secs[i].dayLine) return { lines, changed: false };
  }
  const bodies: string[][] = [];
  const gaps: string[][] = [];
  let tail: string[] = [];
  for (let i = 0; i < secs.length; i++) {
    const block = lines.slice(secs[i].dayLine, secs[i].dayEnd);
    let end = block.length;
    while (end > 1 && !block[end - 1].trim()) end--;
    bodies.push(block.slice(0, end));
    const blanks = block.slice(end);
    if (i < secs.length - 1) gaps.push(blanks);
    else tail = blanks;
  }
  const order = bodies
    .map((_, i) => i)
    .sort((a, b) => secs[a].day - secs[b].day || a - b);
  if (order.every((v, i) => v === i)) return { lines, changed: false };
  const out = lines.slice(0, secs[0].dayLine);
  for (let i = 0; i < order.length; i++) {
    out.push(...bodies[order[i]]);
    if (i < order.length - 1) out.push(...(gaps[i] ?? []));
  }
  out.push(...tail, ...lines.slice(secs[secs.length - 1].dayEnd));
  return { lines: out, changed: true };
}

/**
 * Sort the target day's section: within the target day, work-item blocks are reordered by
 * ledger order (ledgerOrder = the ledger document-order array of full-path pathKeys) - ordinal = the full path's
 * position in ledgerOrder; unknown paths (orphans) sort after linked siblings and keep their relative order (stable
 * sort); subtrees move whole (a parent block's move carries its descendants), in-block relative line order untouched,
 * headingless free lines pinned in place (skipped, not carried, during moves), day heading lines not reordered;
 * zero changes outside the target day; when already ordered the original is returned (byte-identical). When a day has
 * multiple sections, only the first is touched (same positioning convention as upsertDayEntry).
 *
 * 排序目标日小节：目标日内工作项块按台账序（ledgerOrder = 全路径
 * pathKey 的台账文档序数组）重排——序数 = 全路径在 ledgerOrder 的位置，未知路径（孤儿）
 * 排同级已关联项之后且彼此保持原相对顺序（稳定排序）；子树整体搬移（父块移动则其后代块
 * 随行）、块内行相对顺序不动、无标题自由行钉原位（搬移时跳过不携带）、日标题行不重排；
 * 目标日以外零改动；已有序时返回原文（字节恒等）。同日出现多个小节只动第一个（与
 * upsertDayEntry 的定位口径一致）。
 */
export function sortDaySection(
  lines: string[],
  monday: number,
  day: number,
  ledgerOrder: string[],
): { lines: string[]; changed: boolean } {
  const { ord, sentinel } = buildLedgerOrdinals(ledgerOrder);
  const sec = scanJournalDaySections(lines, monday).find((s) => s.day === day);
  if (!sec) return { lines, changed: false };
  const span = sortDaySectionSpan(lines, sec, ord, sentinel);
  if (!span) return { lines, changed: false };
  return {
    lines: lines.slice(0, sec.dayLine + 1).concat(span, lines.slice(sec.dayEnd)),
    changed: true,
  };
}

/**
 * Compute the insertion line for a missing work-item heading:
 * within the container's **sibling group** (day-section top level or under the parent block), insert before the first
 * sibling block heading that sorts later in ledger order (e.g. an item with ledger order 2 lands right before one with
 * order 5); if none sorts later = end of the group (skipping the container's trailing blank lines - same spot as the
 * default append; orphans count as maximum order - linked new items sort before orphans, new orphans go to the group
 * end). Returns the line number the new row should be inserted before (0-based, inserted above that line); -1 = the day
 * section or the parent container does not exist (parent-chain validation is the caller's job - same convention as
 * upsertLedgerItem's "caller validates parent presence").
 * Sibling = a heading line of exactly childLevel (`^#{k+3}\s`) inside the container region - the same convention as
 * upsertDayEntry's level-by-level locating regex, so a subsequent click's three-rule locating still hits (no
 * cross-level ambiguity introduced).
 *
 * 计算缺失工作项标题的插位行号：
 * 在容器（日小节顶层或父块名下）的**同级组**内，插到第一个台账序靠后的兄弟块标题行之前
 * （例如台账序为 2 的工作项就落在序为 5 的项之前）；无更靠后者 = 组末尾（越过容器尾部空行——与缺省追加行为同点；
 * 孤儿视作最大序——已关联新项插到孤儿之前，新孤儿排组末）。返回新行应插入的行号
 * （0 基，插在该行之前）；-1 = 日小节或父容器不存在（与 upsertLedgerItem 的约定一致：
 * 父项是否存在由调用方负责校验）。
 * 同级 = 容器区域内恰好 childLevel 级（`^#{k+3}\s`）的标题行——与 upsertDayEntry 的
 * 逐级定位正则同口径，保证补行后再次点击的三规则定位能命中（不引入越级歧义）。
 */
export function computeInsertPosition(
  lines: string[],
  monday: number,
  day: number,
  parentPath: string[],
  title: string,
  ledgerOrder: string[],
): number {
  // Locate the day section (same as upsertDayEntry: the first ## whose text resolves to the target day)
  // 定位日小节（与 upsertDayEntry 同款：首个 `##` 且解析出目标日）
  let dayLine = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = /^##\s+(.*)$/.exec(lines[i]);
    if (m && resolveDayHeading(monday, m[1]) === day) {
      dayLine = i;
      break;
    }
  }
  if (dayLine < 0) return -1;
  let dayEnd = dayLine + 1;
  while (dayEnd < lines.length && !/^#{1,2}\s/.test(lines[dayEnd])) dayEnd++;

  // Walk parentPath to locate the parent container heading line level by level (the same exact-level scanning as upsertDayEntry)
  // 沿 parentPath 逐级定位父容器标题行（沿用 upsertDayEntry 的精确级别扫描口径）
  let cursorLine = -1;
  let cursorLevel = 0;
  for (let k = 0; k < parentPath.length; k++) {
    const hashes = k + 3;
    const re = new RegExp(`^${"#".repeat(hashes)}\\s+(.*)$`);
    const startScan = cursorLine < 0 ? dayLine + 1 : cursorLine + 1;
    const containerHashes = cursorLine < 0 ? 2 : cursorLevel + 2;
    let end = startScan;
    while (end < lines.length) {
      if (/^#{1,2}\s/.test(lines[end])) break;
      if (cursorLine >= 0 && new RegExp(`^#{1,${containerHashes}}\\s`).test(lines[end])) break;
      end++;
    }
    if (end > dayEnd) end = dayEnd;
    let hit = -1;
    for (let j = startScan; j < end; j++) {
      const m = re.exec(lines[j]);
      if (m && m[1].trim() === parentPath[k]) {
        hit = j;
        break;
      }
    }
    // Broken parent chain (caller is responsible for validation)
    // 父链断裂（调用方负责校验）
    if (hit < 0) return -1;
    cursorLine = hit;
    cursorLevel = k + 1;
  }

  // Container region = the active range of the sibling group (the day section, or under the parent block until the next out-of-scope heading)
  // 容器区域 = 同级组的活动范围（日小节 / 父块名下到下一个出界标题）
  const childHashes = parentPath.length + 3;
  const startScan = cursorLine < 0 ? dayLine + 1 : cursorLine + 1;
  const containerHashes = cursorLine < 0 ? 2 : cursorLevel + 2;
  let end = startScan;
  while (end < lines.length) {
    if (/^#{1,2}\s/.test(lines[end])) break;
    if (cursorLine >= 0 && new RegExp(`^#{1,${containerHashes}}\\s`).test(lines[end])) break;
    end++;
  }
  if (end > dayEnd) end = dayEnd;

  // First sibling block that sorts later in ledger order -> insert before its heading line; none -> end of the group (skipping the container's trailing blank lines)
  // 同级第一个台账序靠后的兄弟块 → 插其标题行之前；无 → 组末尾（越过容器尾部空行）
  const { ord, sentinel } = buildLedgerOrdinals(ledgerOrder);
  const newOrd = ledgerOrdinalOf(ord, sentinel, parentPath.concat(title));
  const childRe = new RegExp(`^${"#".repeat(childHashes)}\\s+(.*)$`);
  for (let j = startScan; j < end; j++) {
    const m = childRe.exec(lines[j]);
    if (!m) continue;
    if (ledgerOrdinalOf(ord, sentinel, parentPath.concat(m[1].trim())) > newOrd) return j;
  }
  let at = end;
  while (at > startScan && !lines[at - 1].trim()) at--;
  return at;
}

/**
 * Output of the maintenance pass (shell cleanup first, then sorting, one pass; when changed = false the caller writes nothing back)
 *
 * 维护 pass 产出（先清壳 → 后排序一次完成；changed = false 时调用方零写回）
 */
export interface MaintenancePassResult {
  /**
   * Full text after maintenance; when changed = false it is byte-identical to the input (the original string returned as-is; no line splitting/joining or EOL normalization)
   *
   * 维护后的全文；changed = false 时与输入**逐字节恒等**（原字符串原样返回，不做行拆并/行尾归一化）
   */
  text: string;
  /**
   * Whether this pass changed anything (cleanup or sorting)
   *
   * 本次 pass 是否产生任何变化（清壳或排序）
   */
  changed: boolean;
  /**
   * Number of deleted shell headings (all shells in pruned branches, including parents/middle layers merged in by recursive pruning)
   *
   * 删除的壳标题数（整枝内全部壳，含递归整枝并入的父/中间层）
   */
  removedShellCount: number;
  /**
   * Whether shell cleanup changed anything
   *
   * 清壳是否产生变化
   */
  cleaned: boolean;
  /**
   * Whether sorting changed anything
   *
   * 排序是否产生变化
   */
  sorted: boolean;
}

/**
 * Weekly note maintenance pass (runs automatically on open/jump; shell cleanup first ->
 * sorting second):
 * - Shell cleanup: findBareShells (past days only, today exempt) -> applyShellCleanup;
 * - Sorting: first order day sections chronologically (contiguous day sections only), then re-sort all day
 *   sections' work-item blocks by ledger order as a fallback (hand-typed items and historical disorder - sorting
 *   has no deletion semantics and is not bound by cleanup exemptions); sorting **length-identically swaps** rows
 *   only within a section span, line counts unchanged, sections' line numbers never drift, so per-section
 *   application is safe;
 * - **Idempotent**: re-running on its own output yields changed = false and byte-identical text (no shells left to
 *   clean, order already correct); three consecutive calls converge;
 * - Zero write-back on no change: when changed = false, text is byte-identical to the input. Pure function: never
 *   mutates its input.
 *
 * 周记维护 pass（打开/跳入周记时自动跑；先清壳 → 后排序）：
 * - 清壳：findBareShells（只清既往日，仅当日豁免）→ applyShellCleanup；
 * - 排序：先按日期重排日小节（仅连续日小节），再全部日小节按台账序全量兜底（手打项与历史乱序——
 *   排序无删除语义，不受清壳豁免约束）；排序只在小节 span 内**等长置换**行，行数不变，各小节
 *   行号互不漂移，逐段应用安全；
 * - **幂等**：对自身输出再跑 changed = false 且字节恒等（清壳无壳可删、排序已有序），
 *   三连调用定点；
 * - 无变化零写回：changed = false 时 text 与输入逐字节恒等。纯函数：不改动入参。
 */
export function maintenancePass(
  body: string,
  monday: number,
  today: string,
  ledgerOrder: string[],
): MaintenancePassResult {
  const lines0 = body.split(/\r?\n/);
  const shells = findBareShells(lines0, monday, today);
  const cleaned = shells.ranges.length > 0;
  let lines = cleaned ? applyShellCleanup(lines0, shells.ranges).lines : lines0;
  let sorted = false;
  // Day sections first: chronological order before per-day work-item sorting.
  // 先排日小节：按日期归位，再排每个日小节内的工作项。
  const dayOrder = sortDayHeadings(lines, monday);
  if (dayOrder.changed) {
    lines = dayOrder.lines;
    sorted = true;
  }
  const { ord, sentinel } = buildLedgerOrdinals(ledgerOrder);
  for (const sec of scanJournalDaySections(lines, monday)) {
    const span = sortDaySectionSpan(lines, sec, ord, sentinel);
    if (!span) continue;
    sorted = true;
    lines = lines.slice(0, sec.dayLine + 1).concat(span, lines.slice(sec.dayEnd));
  }
  const changed = cleaned || sorted;
  return {
    text: changed ? lines.join("\n") : body,
    changed,
    removedShellCount: shells.shellCount,
    cleaned,
    sorted,
  };
}

// ---------- Gantt rows: ledger joined with records/touches (the fact source) ----------
// ---------- 甘特行：台账 ∪ 记录/痕迹（事实源） ----------

export interface GanttRow {
  /**
   * Matching key (parent chain + title)
   *
   * 匹配键（父链 + 标题）
   */
  key: string;
  /**
   * Full path (including self)
   *
   * 完整路径（含自身）
   */
  path: string[];
  title: string;
  /**
   * Depth (top level = 0)
   *
   * 层级深度（一级 = 0）
   */
  depth: number;
  project: string;
  roles: string[];
  type: string;
  /**
   * Derived status (as of today)
   *
   * 推导状态（截至今天）
   */
  status: Status;
  /**
   * Planned start (this item's own declaration, no inheritance)
   *
   * 计划开始（本项声明，无继承）
   */
  planStart?: string;
  /**
   * Planned end (this item's own declaration, no inheritance; on the Gantt = diamond milestone)
   *
   * 计划结束（本项声明，无继承；甘特上 = 菱形里程碑）
   */
  planEnd?: string;
  firstRecordDay?: number;
  lastRecordDay?: number;
  completedDay?: number;
  blockedDay?: number;
  /**
   * Week labels touched (ISO basic form, ascending)
   *
   * 出现过的周标签（ISO 基本式，升序）
   */
  weeks: string[];
  /**
   * Days touched (ascending; bare check-ins included)
   *
   * 出现过的日（升序；含裸打卡）
   */
  touchDays: number[];
  /**
   * Per-day work hours (own + every descendant rolled up level by level, i.e. the "self + direct
   * children" rule applied bottom-up); attached by attachWorkHours / readGanttRows. Rows coming
   * straight from mergeLedgerJournal have no such field.
   *
   * 按天工时（自身 + 全部后代逐级汇总，即"自身 + 直接子项"规则自底向上应用）；
   * 由 attachWorkHours / readGanttRows 挂上。直接来自 mergeLedgerJournal 的行没有该字段。
   */
  hoursByDay?: ReadonlyMap<number, number>;
  /**
   * Days touched by this row or any descendant (ascending; own touchDays plus children's rollup),
   * attached by attachWorkHours / readGanttRows. The work-hour heatmap uses it to draw the neutral
   * "recorded but no hours" cell on parent rows too. Rows coming straight from mergeLedgerJournal
   * have no such field.
   *
   * 本行或任一后代出现过的日（升序；自身 touchDays + 子项汇总），
   * 由 attachWorkHours / readGanttRows 挂上。工时热力用它给父行也画「有记录未填工时」的中性灰格。
   * 直接来自 mergeLedgerJournal 的行没有该字段。
   */
  subtreeTouchDays?: number[];
  ledgerFile: string;
  ledgerLine: number;
  /**
   * Fields declared by this item (prefills the edit dialog; displayed values carry inheritance and are kept distinct from these)
   *
   * 本项声明字段（编辑弹窗预填；展示值带继承，与它区分）
   */
  fields: LedgerFields;
}

/**
 * Keys kept by the "hide completed" filter, with the tree intact:
 * - a row whose own status is not completed is kept;
 * - ancestors of every kept row are kept too (so a completed parent of an active child stays
 *   as the ancestor chain);
 * - a completed row with no non-completed descendant is dropped together with its completed-only
 *   subtree.
 * Rows are DFS pre-order (ancestors before descendants), the same order readGanttRows produces;
 * pathKey supplies the ancestor keys.
 *
 * 「隐藏已完成」过滤保留的键集合（保树完整）：
 * - 自身状态非已完成的行保留；
 * - 每个保留行的祖先也保留（已完成父项若有未完成子项，作为祖先链留下）；
 * - 已完成且没有未完成后代的行，连同其纯已完成子树一起隐藏。
 * 行序为 DFS 先序（祖先在前，后代在后，与 readGanttRows 同序）；祖先键经 pathKey 取得。
 */
export function keepKeysHidingCompleted(rows: readonly GanttRow[]): Set<string> {
  const kept = new Set<string>();
  for (const r of rows) {
    if (r.status === "已完成") continue;
    kept.add(r.key);
    for (let d = 0; d < r.depth; d++) kept.add(pathKey(r.path.slice(0, d + 1)));
  }
  return kept;
}

/**
 * Merge ledger and journal into Gantt rows (pure function). Rows = all ledger work items (child items at every
 * level, document order); fields take effective post-inheritance values; status/record days = derivation as of
 * todayDay.
 * Work items whose journal paths do not match produce no row (marked as not-linked-in-ledger in the log view).
 *
 * 合并台账与日志为甘特行（纯函数）。行 = 台账全部工作项（含各级子项，文档顺序）；
 * 字段取继承后的有效值；状态/记录日 = 截至 todayDay 的推导。
 * 周记中路径对不上的工作项不产生行（日志视图标"未关联台账"）。
 */
export function mergeLedgerJournal(
  items: LedgerItem[],
  days: JournalDay[],
  todayDay: number,
): GanttRow[] {
  const resolved = resolveLedger(items);
  const records = buildWorkRecords(days);
  const touchDays = new Map<string, number[]>();
  const touchWeeks = new Map<string, string[]>();
  for (const d of days) {
    const week = isoWeekLabel(d.day);
    const visit = (node: JournalItemNode) => {
      const key = pathKey(node.path);
      let arr = touchDays.get(key);
      if (!arr) {
        arr = [];
        touchDays.set(key, arr);
      }
      arr.push(d.day);
      let ws = touchWeeks.get(key);
      if (!ws) {
        ws = [];
        touchWeeks.set(key, ws);
      }
      if (!ws.includes(week)) ws.push(week);
      for (const ch of node.children) visit(ch);
    };
    for (const it of d.items) visit(it);
  }
  return resolved.map((r) => {
    const d = deriveStatus(records.get(r.key) ?? [], todayDay);
    const t = (touchDays.get(r.key) ?? []).slice().sort((a, b) => a - b);
    const weeks = (touchWeeks.get(r.key) ?? []).slice().sort();
    return {
      key: r.key,
      path: r.parentPath.concat(r.title),
      title: r.title,
      depth: r.parentPath.length,
      project: r.project,
      roles: r.roles,
      type: r.type,
      status: d.status,
      planStart: r.planStartDay !== undefined ? dayToString(r.planStartDay) : undefined,
      planEnd: r.planEndDay !== undefined ? dayToString(r.planEndDay) : undefined,
      firstRecordDay: d.firstRecordDay,
      lastRecordDay: d.lastRecordDay,
      completedDay: d.completedDay,
      blockedDay: d.blockedDay,
      weeks,
      touchDays: t,
      ledgerFile: r.file,
      ledgerLine: r.line,
      fields: r.fields,
    };
  });
}

// ---------- Work log ----------
// ---------- 工作日志 ----------

export interface LogRef {
  file: string;
  /**
   * Weekly note file-name stem
   *
   * 周记文件名主干
   */
  weekKey: string;
  day: number;
  titleLine: number;
  title: string;
  /**
   * Full path (including self)
   *
   * 完整路径（含自身）
   */
  path: string[];
  /**
   * Depth (top level = 0)
   *
   * 层级深度（一级 = 0）
   */
  depth: number;
  linked: boolean;
  content: string[];
}

/**
 * Flatten all days' work items (pre-order = document order), sorted by day descending, then by line number ascending within a day
 *
 * 展平全部日的工作项（先序=文档顺序），按日倒序、同日内按行号升序
 */
export function collectLogRefs(days: JournalDay[]): LogRef[] {
  const out: LogRef[] = [];
  for (const d of days) {
    const visit = (node: JournalItemNode) => {
      out.push({
        file: d.file,
        weekKey: d.weekKey,
        day: d.day,
        titleLine: node.titleLine,
        title: node.title,
        path: node.path,
        depth: node.path.length - 1,
        linked: node.linked,
        content: node.content,
      });
      for (const ch of node.children) visit(ch);
    };
    for (const it of d.items) visit(it);
  }
  return out.sort((a, b) => b.day - a.day || a.titleLine - b.titleLine);
}

// ---------- Weekly / monthly reports (point-in-time derivation: as of period end) ----------
// ---------- 周报 / 月报（时点推导：截至期末） ----------

export interface ReportEntry {
  /**
   * Outline number as stored in the ledger (the report text aligns the text column after it)
   *
   * 台账中存储的层级编号（报告正文用它对齐文字列）
   */
  outline: string;
  title: string;
  roles: string[];
  summary: string;
  /**
   * Parent-chain depth (kept for callers that still want tree depth; the report text no longer
   * indents by it)
   *
   * 父链深度（保留给仍需要树深的调用方；报告正文不再用它缩进）
   */
  depth: number;
}

export interface ReportGroup {
  project: string;
  roles: Array<{
    role: string;
    statuses: Array<{ status: string; entries: ReportEntry[] }>;
  }>;
}

/**
 * Maximum outline-number length across all report entries (the padding width of the number
 * column)
 *
 * 全部报告条目的层级编号最大长度（编号列的补齐宽度）
 */
export function reportOutlineWidth(groups: ReportGroup[]): number {
  let max = 1;
  for (const g of groups) {
    for (const r of g.roles) {
      for (const s of r.statuses) {
        for (const e of s.entries) {
          if (e.outline.length > max) max = e.outline.length;
        }
      }
    }
  }
  return max;
}

/**
 * Period aggregation (pure function): takes work items that appeared within [startDay, endDay] (bare check-ins
 * included), fields take effective post-inheritance values; status is re-computed "as of period end" (point-in-time
 * parameter); entries follow ledger document order (parents before children); depth feeds indented display.
 *
 * 期间聚合（纯函数）：取 [startDay, endDay] 内出现过的工作项（含裸打卡），
 * 字段取继承后的有效值；状态按"截至期末"重算当时状态（时点参数）；
 * 条目按台账文档顺序（父先子后），depth 供缩进展示。
 */
export function aggregateReport(
  items: LedgerItem[],
  days: JournalDay[],
  startDay: number,
  endDay: number,
): ReportGroup[] {
  const resolved = resolveLedger(items);
  const byKey = new Map(resolved.map((r) => [r.key, r] as [string, ResolvedLedgerItem]));
  const records = buildWorkRecords(days);

  const picked = new Map<string, { r: ResolvedLedgerItem; order: number; content: string[] }>();
  for (const d of days) {
    if (d.day < startDay || d.day > endDay) continue;
    const visit = (node: JournalItemNode) => {
      const r = byKey.get(pathKey(node.path));
      if (r && !picked.has(r.key)) {
        picked.set(r.key, { r, order: resolved.indexOf(r), content: [] });
      }
      for (const ch of node.children) visit(ch);
    };
    for (const it of d.items) visit(it);
  }
  // Content lines within the period (for summaries)
  // 期间内内容行（摘要用）
  for (const d of days) {
    if (d.day < startDay || d.day > endDay) continue;
    const visit = (node: JournalItemNode) => {
      const rec = picked.get(pathKey(node.path));
      if (rec) rec.content.push(...node.content.filter((c) => c.trim()));
      for (const ch of node.children) visit(ch);
    };
    for (const it of d.items) visit(it);
  }

  const projects = new Map<string, Array<{ r: ResolvedLedgerItem; order: number; content: string[] }>>();
  for (const rec of picked.values()) {
    const p = rec.r.project;
    const arr = projects.get(p);
    if (arr) arr.push(rec);
    else projects.set(p, [rec]);
  }

  // Weekly-report status group order = STATUS_LIST reversed
  // 周报状态组序 = STATUS_LIST 倒序
  const statusOrder: Status[] = [...STATUS_LIST].reverse();
  const result: ReportGroup[] = [];
  for (const [project, recs] of [...projects.entries()].sort((a, b) =>
    a[0] === "未分类" ? 1 : b[0] === "未分类" ? -1 : a[0].localeCompare(b[0]),
  )) {
    const rolesMap = new Map<string, Array<{ r: ResolvedLedgerItem; order: number; content: string[] }>>();
    for (const rec of recs) {
      const roleKeys = rec.r.roles.length ? rec.r.roles : ["未分类"];
      for (const role of roleKeys) {
        const arr = rolesMap.get(role);
        if (arr) arr.push(rec);
        else rolesMap.set(role, [rec]);
      }
    }
    const roles: ReportGroup["roles"] = [];
    for (const [role, roleRecs] of [...rolesMap.entries()].sort((a, b) =>
      a[0] === "未分类" ? 1 : b[0] === "未分类" ? -1 : a[0].localeCompare(b[0]),
    )) {
      const statuses = statusOrder
        .filter((status) =>
          roleRecs.some((rec) => deriveStatus(records.get(rec.r.key) ?? [], endDay).status === status),
        )
        .map((status) => ({
          status,
          entries: roleRecs
            .filter((rec) => deriveStatus(records.get(rec.r.key) ?? [], endDay).status === status)
            .sort((a, b) => a.order - b.order)
            .map<ReportEntry>((rec) => ({
              outline: rec.r.outline,
              title: rec.r.title,
              roles: rec.r.roles,
              depth: rec.r.parentPath.length,
              summary: firstParagraphSummary(rec.content.join("\n")),
            })),
        }));
      if (statuses.length) roles.push({ role, statuses });
    }
    if (roles.length) result.push({ project, roles });
  }
  return result;
}

// ---------- Rename sync (rewrite heading rows by parent-chain path) ----------
// ---------- 改名同步（按父链路径替换标题行） ----------

/**
 * Replace in the weekly note every "same-named work-item heading row under the same parent-chain path" with the new
 * title (level preserved, body untouched).
 * Path chains continue naturally through renames: after an ancestor is replaced, descendants keep matching under the
 * new parent chain.
 *
 * 把周记中"同父链路径下的同名工作项标题行"替换为新标题（保留级别，不碰正文）。
 * 路径链随改名自然延续：祖先被替换后，后代按新父链继续匹配。
 */
export function renameTitleInJournal(
  body: string,
  parentPath: string[],
  from: string,
  to: string,
): { body: string; count: number } {
  const lines = body.split(/\r?\n/);
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const stack: Array<{ hashes: number; title: string }> = [];
  let count = 0;
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,6})\s+(.*)$/.exec(lines[i]);
    if (!m) continue;
    const hashes = m[1].length;
    const title = m[2].trim();
    if (hashes <= 2) {
      stack.length = 0;
      continue;
    }
    while (stack.length && stack[stack.length - 1].hashes >= hashes) stack.pop();
    if (pathKey(stack.map((s) => s.title)) === pathKey(parentPath) && title === from) {
      // Function-style replacement: the string-replacement form would re-interpret sequences like $& / $' / $` / $1 inside the new title as
      // the match / surrounding context / capture groups, silently corrupting it; the function-style return value lands verbatim.
      // 函数式替换：字符串替换 `` `$1 ${to}` `` 会把 to 中的 `$&`/`$'`/`` $` ``/`$1`
      // 等序列再解释成匹配串/前后文/分组，新标题被静默改写；函数式返回值逐字落地。
      lines[i] = lines[i].replace(
        new RegExp(`^(#{${hashes}})\\s+${esc}\\s*$`),
        (m, h: string) => `${h} ${to}`,
      );
      count++;
      stack.push({ hashes, title: to });
      continue;
    }
    stack.push({ hashes, title });
  }
  return { body: lines.join("\n"), count };
}

// ---------- Reparent sync (relocate heading blocks by parent-chain path) ----------
// ---------- 改上级同步（按父链路径搬迁标题块） ----------

export interface JournalReparentResult {
  body: string;
  /**
   * Number of heading blocks moved (0 = no match, body returned verbatim)
   *
   * 搬迁的标题块数（0 = 无命中，body 原样返回）
   */
  count: number;
  error?: "headingLevelOutOfRange";
  /**
   * 0-based offending line when error is set
   *
   * 出错时的 0 基行号
   */
  line?: number;
}

/**
 * Migrate every occurrence of a work-item subtree in one weekly note from its old parent chain to a new
 * one (pure). Each day section is handled independently:
 * - a heading block = the matched heading through the next heading at the same or a shallower level
 *   (descendants and content lines travel together);
 * - the block is cut out and re-inserted at the end of the deepest existing prefix of the new parent
 *   chain in that day; missing ancestor headings are inserted first (full chain at the day end when no
 *   prefix exists);
 * - every heading in the block shifts by the level delta, so descendant paths follow naturally;
 * - content lines, other branches and untouched days stay byte-for-byte; no match -> original body.
 * Moving to the current parent is a no-op. A heading that would leave the 3-6 hash range reports
 * `headingLevelOutOfRange` and leaves the body untouched (ledger validation normally prevents this).
 *
 * 把一条周记中某工作项子树的所有出现从旧父链迁到新父链（纯函数）。每天独立处理：
 * - 标题块 = 命中的标题行起，至下一个同级/更浅标题（后代与内容行整体随行）；
 * - 整块切出后插到当天「新父链最长已存在前缀」的末尾；缺的祖先标题先补（完全不存在则补在当天末尾）；
 * - 块内所有标题按层级差增减 `#`，后代路径自然跟随；
 * - 内容行、其他分支、未命中的日子逐字节保留；无命中 → 原文返回。
 * 移到当前父项 = 无操作。增减后超出 3~6 个 `#` 时报 `headingLevelOutOfRange` 且原文不动
 * （正常由台账侧层级校验拦住）。
 */
export function reparentSubtreeInJournal(
  body: string,
  monday: number,
  fromPath: string[],
  toParentPath: string[],
): JournalReparentResult {
  if (!fromPath.length) return { body, count: 0 };
  if (pathKey(fromPath.slice(0, -1)) === pathKey(toParentPath)) return { body, count: 0 };
  const lines = body.split(/\r?\n/);
  // Day ranges: a `##` resolving to a date opens one; any `#`/`##` closes it
  // 日小节范围：解析出日期的 `##` 开启，任何 `#`/`##` 关闭
  const ranges: Array<{ start: number; end: number }> = [];
  let open: { start: number; end: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const m = /^(#{1,2})\s+(.*)$/.exec(lines[i]);
    if (!m) continue;
    if (open) {
      open.end = i;
      ranges.push(open);
      open = null;
    }
    if (m[1].length === 2 && resolveDayHeading(monday, m[2].trim()) !== null) {
      open = { start: i, end: lines.length };
    }
  }
  if (open) ranges.push(open);

  let count = 0;
  // Back to front: modifying a later range never invalidates an earlier range's indexes
  // 从后往前：改后面的小节不会让前面的索引失效
  for (let ri = ranges.length - 1; ri >= 0; ri--) {
    const range = ranges[ri];
    const day = lines.slice(range.start, range.end);
    const res = reparentInJournalDay(day, monday, fromPath, toParentPath);
    if (res.error) {
      return { body, count, error: res.error, line: range.start + (res.line ?? 0) };
    }
    if (res.count) {
      lines.splice(range.start, range.end - range.start, ...res.lines);
      count += res.count;
    }
  }
  return count ? { body: lines.join("\n"), count } : { body, count: 0 };
}

/** One day section of reparentSubtreeInJournal (linear stack semantics shared with scanJournalHeads) */
/** reparentSubtreeInJournal 的单日小节（与 scanJournalHeads 同一套栈语义） */
function reparentInJournalDay(
  lines: string[],
  monday: number,
  fromPath: string[],
  toParentPath: string[],
): { lines: string[]; count: number; error?: "headingLevelOutOfRange"; line?: number } {
  const fromKey = pathKey(fromPath);
  let count = 0;
  for (;;) {
    const heads = scanJournalHeads(lines, monday);
    // Bottom-up: the last remaining occurrence keeps earlier indexes stable
    // 自下而上：最后一条未处理的出现，前面的索引保持有效
    let hit: JournalHead | null = null;
    for (let i = heads.length - 1; i >= 0; i--) {
      if (pathKey(heads[i].path) === fromKey) {
        hit = heads[i];
        break;
      }
    }
    if (!hit) break;
    const start = hit.line;
    const level = hit.level;
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
      const m = /^(#{1,6})\s+/.exec(lines[i]);
      if (m && m[1].length - 2 <= level) {
        end = i;
        break;
      }
    }
    const block = lines.slice(start, end);
    const delta = toParentPath.length + 1 - level;
    if (delta !== 0) {
      for (let i = 0; i < block.length; i++) {
        const m = /^(#{3,6})(\s+.*)$/.exec(block[i]);
        if (!m) continue;
        const hashes = m[1].length + delta;
        if (hashes < 3 || hashes > 6) {
          return { lines, count, error: "headingLevelOutOfRange", line: start + i };
        }
        block[i] = "#".repeat(hashes) + m[2];
      }
    }
    lines.splice(start, end - start);
    const ins = reparentInsertionPoint(lines, monday, toParentPath);
    lines.splice(ins.at, 0, ...ins.prefix, ...block);
    count++;
  }
  return { lines, count };
}

/**
 * Insertion point for a migrated block in one day: the end of the deepest existing prefix of the target
 * parent chain (day end when no prefix exists), plus the missing ancestor headings at their levels.
 *
 * 单日内迁移块的插入点：目标父链「最长已存在前缀」的末尾（完全不存在 = 当天末尾），
 * 以及需要补写的缺失祖先标题（按各自层级）。
 */
function reparentInsertionPoint(
  lines: string[],
  monday: number,
  toParentPath: string[],
): { at: number; prefix: string[] } {
  let dayEnd = lines.length;
  while (dayEnd > 0 && !lines[dayEnd - 1].trim()) dayEnd--;
  if (!toParentPath.length) return { at: dayEnd, prefix: [] };
  const heads = scanJournalHeads(lines, monday);
  let best: JournalHead | null = null;
  for (const h of heads) {
    if (h.path.length > toParentPath.length) continue;
    let prefixMatch = true;
    for (let i = 0; i < h.path.length; i++) {
      if (h.path[i] !== toParentPath[i]) {
        prefixMatch = false;
        break;
      }
    }
    if (!prefixMatch) continue;
    if (!best || h.path.length >= best.path.length) best = h;
  }
  if (!best) {
    return {
      at: dayEnd,
      prefix: toParentPath.map((title, i) => `${"#".repeat(i + 3)} ${title}`),
    };
  }
  const parentLevel = best.path.length;
  let at = lines.length;
  for (let i = best.line + 1; i < lines.length; i++) {
    const m = /^(#{1,6})\s+/.exec(lines[i]);
    if (m && m[1].length - 2 <= parentLevel) {
      at = i;
      break;
    }
  }
  while (at > best.line + 1 && !lines[at - 1].trim()) at--;
  const prefix = toParentPath
    .slice(parentLevel)
    .map((title, i) => `${"#".repeat(parentLevel + i + 3)} ${title}`);
  return { at, prefix };
}

// ---------- Summaries and weekly-report text ----------
// ---------- 摘要与周报文本 ----------

/**
 * Backtracking-free wiki-link text stripping: the regex `\[\[([^\]|]*)(\|([^\]]*))?\]\]` used as a global
 * replacement, on long runs of `[` (e.g. 100KB of consecutive `[[`), does an O(n) scan with backtracking from every
 * start - O(n^2) overall, hanging summary extraction. This code locates `[[` via indexOf and finds `]]` linearly
 * to extract the link text (the alias after `|` is dropped), point-for-point equivalent to that regex: the
 * link-text segment contains no `]`/`|`, the alias segment contains no `]`; if one attempt scans to the end of the
 * string without finding `]`/`|`, every later start must fail the same way (can wrap up wholesale), and failed
 * retries also jump past the "decisive bracket", so any input is linear time.
 *
 * 无回溯的 wiki 链接文本剥离：正则 `\[\[([^\]|]*)(\|([^\]]*))?\]\]` 作全局替换时对
 * 超长 `[` 连排行（如 100KB 连续 `[[`）会在每个起点做 O(n) 扫描+回溯，整体 O(n²) 直接
 * 挂死摘要提取。这里用 indexOf 定位 `[[`、线性找 `]]` 提取链接文本（`|` 后别名丢弃），
 * 语义与该正则逐点一致：链接文本段不含 `]`/`|`，别名段不含 `]`；一次尝试若扫到串尾
 * 仍无 `]`/`|`，其后所有起点必然同样失败（可整体收尾），失败重试也会跳到"决定性括号"
 * 之后，保证任何输入都是线性时间。
 */
export function stripWikiLinks(line: string): string {
  let out = "";
  // Boundary confirmed to be emitted literally
  // 已确认按字面输出的边界
  let emit = 0;
  // Start for the next indexOf("[[") (failed retries only advance it, never emit)
  // 下一次 indexOf("[[") 的起点（失败重试只推进它，不动 emit）
  let search = 0;
  for (;;) {
    const start = line.indexOf("[[", search);
    if (start < 0) break;
    // Link text segment: after "[[" up to the first "]" or "|"
    // 链接文本段：`[[` 之后到首个 `]` 或 `|`
    let i = start + 2;
    while (i < line.length && line[i] !== "]" && line[i] !== "|") i++;
    // scanned to end of string without "]/|" - every later start must fail the same way
    // 扫到串尾仍无 `]`/`|` → 后续起点必然同样失败
    if (i >= line.length) break;
    if (line[i] === "]") {
      if (line[i + 1] === "]") {
        out += line.slice(emit, start) + line.slice(start + 2, i);
        emit = i + 2;
        search = i + 2;
        continue;
      }
      // Single "]" failure: all starts whose text segment ends at or before i are stuck on the same "]"; skip past it
      // 单 `]` 失败：文本段 ≤ i 的起点都困在同一个 `]` 上，跳过
      search = i - 1;
      continue;
    }
    // "|" branch: the alias segment runs to the first "]", which must be followed by "]]"
    // `|` 分支：别名段到首个 `]`，随后必须是 `]]`
    let j = i + 1;
    while (j < line.length && line[j] !== "]") j++;
    // alias segment scanned to end of string (no "]" after) - later starts fail the same way
    // 别名段扫到串尾（其后再无 `]`）→ 后续起点同样失败
    if (j >= line.length) break;
    if (line[j + 1] === "]") {
      out += line.slice(emit, start) + line.slice(start + 2, i);
      emit = j + 2;
      search = j + 2;
      continue;
    }
    // Unpaired "]]" failure: all starts whose text segment ends at or before j are stuck on the same "]"; skip past it
    // `]]` 不齐失败：文本段 ≤ j 的起点都困在同一个 `]` 上，跳过
    search = j - 1;
  }
  return out + line.slice(emit);
}

/**
 * Extract the body's first non-empty paragraph as the summary, capped at max characters
 *
 * 提取正文第一个非空段落作为摘要，取前 max 字符
 */
export function firstParagraphSummary(content: string, max = 60): string {
  const body = content.replace(/^---\r?\n[\s\S]*?\r?\n---/, "").trim();
  for (const para of body.split(/\n\s*\n/)) {
    const line = para
      .split("\n")
      // Drop heading lines
      // 丢弃标题行
      .filter((l) => !/^\s*#{1,6}\s/.test(l))
      .map((l) => {
        // wiki-link stripping goes through the backtracking-free scan of stripWikiLinks (a global-regex replacement backtracks O(n^2) on runs of "[")
        // wiki 链接剥离走 stripWikiLinks 的无回溯扫描（正则作全局替换时对 `[` 连排行会 O(n²) 回溯）
        return stripWikiLinks(l.replace(/^[#>*\-\s\u005B\]xX]+/, "")).trim();
      })
      .filter(Boolean)
      .join(" ");
    if (line) return line.length > max ? line.slice(0, max) + "…" : line;
  }
  return "";
}

/**
 * Status display-word record (buildReportText's optional 3rd parameter): key = canonical status (STATUS_LIST),
 * value = display word. Default (not passed) = canonical Chinese words (pinned byte-for-byte by tests);
 * en callers pass the English labels matching STATUS_LIST. The status symbols and outline-number
 * column are not parameterized (locale-neutral).
 *
 * 状态显示词记录（buildReportText 第 3 参可选）：键 = 规范状态（STATUS_LIST），值 = 显示词。
 * 缺省不传 = 规范中文词（由测试逐字节钉定）；en 调用方传
 * STATUS_LIST 对应的英文标签。符号 ✅🚧⛔⬜ 与编号列不参数化（locale 中立）。
 */
export type StatusLabels = Readonly<Record<string, string>>;

/**
 * Generate weekly-report Markdown text (project -> roles -> status three-level aggregation). Each
 * entry is a top-level `-` bullet whose text starts with the outline number, padded with NBSPs to a
 * fixed-width column; the roles/title then start at the same column. No indentation characters and
 * no nested-list syntax (a parent may sit in another status group, and 4+ half-width spaces would
 * become a code block). Pure function, easy to unit-test.
 *
 * 生成周报 Markdown 文本（project → roles → status 三层聚合）。每条是顶层 `-` 条目，
 * 文字以层级编号开头，用 NBSP 补到固定宽度；roles/标题因此从同一列开始。不使用缩进字符，
 * 也不使用嵌套列表（父项可能落在别的状态组，且半角空格 ≥4 会渲染成代码块）。纯函数，便于单测。
 */
export function buildReportText(
  header: string,
  groups: ReportGroup[],
  labels?: StatusLabels,
): string {
  const lines: string[] = [header, ""];
  const outlineWidth = reportOutlineWidth(groups);
  for (const g of groups) {
    lines.push(`## ${g.project}`, "");
    for (const r of g.roles) {
      lines.push(`**${r.role}**`, "");
      for (const s of r.statuses) {
        const label = labels?.[s.status] ?? s.status;
        lines.push(`${STATUS_SYMBOLS[s.status] ?? "⬜"} ${label}`, "");
        for (const e of s.entries) {
          const roles = e.roles.length ? `[${e.roles.join("/")}] ` : "";
          const summary = e.summary ? `。${e.summary}` : "";
          lines.push(`- ${e.outline.padEnd(outlineWidth + 2, "\u00A0")}${roles}${e.title}${summary}`);
        }
        lines.push("");
      }
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

// ---------- Role vocabulary in the config data file ----------
// ---------- 配置.md 角色词表 ----------

/**
 * A vocabulary entry (one row of the roles-section table). name is the vocabulary's primary key; desc may be empty;
 * hand-edited content outside the table (comments, unknown columns, other sections) never enters this structure and
 * is only guaranteed to be preserved as-is on write-back.
 *
 * 词表条目（`## 角色` 表格的一行）。name 为词表主键，desc 说明可空；
 * 表格之外的手改内容（注释、未知列、其他分节）不进本结构，只保证写回时原样保留。
 */
export interface ConfigRoleEntry {
  name: string;
  desc: string;
}

/**
 * Read a table cell's value: strip padding whitespace first, then unescape "\|" (reversed order would swallow inner spaces after an escaped pipe)
 *
 * 表格单元格读取值：先剥内边距空白再反转义 `\|`（顺序反了会吞掉转义竖线后的内文空格）
 */
function configCellValue(raw: string): string {
  return raw.trim().replace(/\\\|/g, "|");
}

/**
 * Write a table cell's value: "|" -> "\|" (the only character needing escape inside a GFM table)
 *
 * 表格单元格写入值：`|` → `\|`（GFM 表格内唯一需要转义的字符）
 */
function configEscapeCell(text: string): string {
  return text.replace(/\|/g, "\\|");
}

/**
 * Role-vocabulary name validation: non-empty, no newlines (a table row cannot hold one) and no separators
 * (a name holding one would be split when the ledger's roles column is read back); spaces are allowed.
 * Returns the trimmed value.
 *
 * 词表名称校验：非空、不含换行（表格行装不下换行）、不含分隔符（含了的话台账「角色」列读回时会被拆开）；
 * 空格允许。返回 trim 后的值。
 * 结构化错误（错误码模式）：message = 中文规范文案逐字不动，code 供 UI 本地化。 */
function assertRoleName(name: string): string {
  const v = name.trim();
  if (!v) throw new ModelError("roleNameEmpty", "词表名称不能为空");
  if (/[\r\n]/.test(v)) throw new ModelError("roleNameNewline", "词表名称不能包含换行");
  if (ROLE_SEPARATOR_RE.test(v)) throw new ModelError("roleNameSeparator", "词表名称不能包含逗号、顿号或分号");
  return v;
}

/**
 * Role-vocabulary description validation: may be empty (clearing the description is legal) but no newlines; returns the trimmed value
 *
 * 词表说明校验：允许为空（清空说明合法），但不含换行；返回 trim 后的值
 */
function assertRoleDesc(desc: string): string {
  if (/[\r\n]/.test(desc)) throw new ModelError("roleDescNewline", "词表说明不能包含换行");
  return desc.trim();
}

interface ConfigTableRow {
  /**
   * Leading whitespace + the first pipe
   *
   * 行首空白 + 首个管道
   */
  head: string;
  /**
   * Raw text of each cell (keeps "\|" escapes and padding; write-back swaps only the target cell, everything else byte-preserved)
   *
   * 各单元格原文（保留 `\|` 转义与内边距；写回只换目标单元格，其余逐字节保留）
   */
  cells: string[];
  /**
   * Closing pipe (if present) + trailing whitespace
   *
   * 结尾管道（若存在）+ 行尾空白
   */
  tail: string;
}

/**
 * Split cell raw text: an unescaped "|" separates cells; "\|" stays inside the cell verbatim
 *
 * 切分单元格原文：未转义的 `|` 作分隔，`\|` 原样留在单元格里
 */
function splitConfigCells(body: string): string[] {
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "\\" && body[i + 1] === "|") {
      cur += "\\|";
      i++;
      continue;
    }
    if (body[i] === "|") {
      cells.push(cur);
      cur = "";
      continue;
    }
    cur += body[i];
  }
  cells.push(cur);
  return cells;
}

/**
 * Split a line into a table-row structure; no leading pipe -> null (non-table rows: comments, free text and other
 * content pass through as-is). The closing pipe is optional (tolerates hand edits), and trailing whitespace goes
 * into tail and is preserved as-is.
 *
 * 把一行切成表格行结构；无前导管道 → null（非表格行：注释、自由文字、其他内容原样放行）。
 * 结尾管道可缺（容错手改），行尾空白归入 tail 原样保留。
 */
function splitConfigTableRow(line: string): ConfigTableRow | null {
  const hm = /^\s*\|/.exec(line);
  if (!hm) return null;
  const rest = line.slice(hm[0].length);
  const tws = /\s*$/.exec(rest)![0];
  const core = rest.slice(0, rest.length - tws.length);
  // Find the last unescaped pipe: exactly at line end = has closing pipe (closed); otherwise the whole segment is cell content
  // 找最后一个未转义管道：恰在行尾 = 有结尾管道（闭合），否则整段都是单元格内容
  let last = -1;
  for (let i = 0; i < core.length; i++) {
    if (core[i] === "\\" && core[i + 1] === "|") {
      i++;
      continue;
    }
    if (core[i] === "|") last = i;
  }
  const closed = last >= 0 && last === core.length - 1;
  const body = closed ? core.slice(0, last) : core;
  return { head: hm[0], cells: splitConfigCells(body), tail: (closed ? "|" : "") + tws };
}

function joinConfigTableRow(row: ConfigTableRow): string {
  return row.head + row.cells.join("|") + row.tail;
}

/**
 * Alignment row ("|---|:---:|" etc.): every cell is empty or pure ":?-+:?", with at least one containing hyphens
 *
 * 对齐行（`|---|:---:|` 等）：全部单元格为空或纯 `:?-+:?`，且至少一个带连字符
 */
function isConfigAlignmentRow(cells: string[]): boolean {
  let dash = false;
  for (const c of cells) {
    const t = c.trim();
    if (!t) continue;
    if (/^:?-+:?$/.test(t)) {
      dash = true;
      continue;
    }
    return false;
  }
  return dash;
}

/**
 * Reuse the original text's padding style when writing a cell back (compact tables stay compact, spaced ones stay spaced)
 *
 * 写回单元格时沿用原文字的内边距风格（紧凑表保持紧凑，带空格的带空格）
 */
function configPadLike(raw: string, text: string): string {
  if (!raw.trim()) return ` ${text} `;
  const lead = /^\s*/.exec(raw)![0];
  const core = raw.trim();
  const trail = raw.slice(lead.length + core.length);
  return lead + text + trail;
}

interface RoleTableScan {
  /**
   * The roles-section heading line (0-based); no section = -1
   *
   * `## 角色` 标题行（0 基）；无分节 = -1
   */
  sectionStart: number;
  /**
   * End of the section (exclusive): the next #/## heading line or EOF (### and deeper do not count as out of bounds)
   *
   * 分节结束（exclusive）：下一个 `#`/`##` 标题行或 EOF（`###` 及更深不算出界）
   */
  sectionEnd: number;
  /**
   * Header = the first table row in the section containing a name-column cell; none = -1 (then no data rows are parsed - no guessing)
   *
   * 表头 = 分节内首个含「名称」单元格的表格行；无 = -1（此时不解析任何数据行，不瞎猜）
   */
  headerLine: number;
  /**
   * Index of the name column (located by header cell, so reordered columns are still recognized)
   *
   * 「名称」列下标（按表头单元格定位，列换序也能认）
   */
  nameIdx: number;
  /**
   * Index of the description column; no description column in the header = -1 (descriptions are always empty)
   *
   * 「说明」列下标；表头无「说明」列 = -1（说明一律空）
   */
  descIdx: number;
}

/**
 * Locate the roles section and its table header (parsing and write-back share the same positioning, keeping one consistent convention)
 *
 * 定位 `## 角色` 分节与其表格表头（解析与写回共用同一套定位，保证口径一致）
 */
function scanRoleTable(lines: string[]): RoleTableScan {
  const scan: RoleTableScan = {
    sectionStart: -1,
    sectionEnd: lines.length,
    headerLine: -1,
    nameIdx: -1,
    descIdx: -1,
  };
  for (let i = 0; i < lines.length; i++) {
    if (scan.sectionStart < 0) {
      const m = /^##\s+(.*)$/.exec(lines[i]);
      // Section name compared after normalization: zh exact match on the canonical name, en alias Roles (case-insensitive; read-only tolerance, no rewriting)
      // 分节名归一化比对：zh 精确「角色」、en 别名 Roles（不区分大小写，只读容错不改写）
      const sec = m ? m[1].trim() : "";
      if (m && (sec === "角色" || sec.toLowerCase() === "roles")) {
        scan.sectionStart = i;
        for (let j = i + 1; j < lines.length; j++) {
          if (/^#{1,2}\s/.test(lines[j])) {
            scan.sectionEnd = j;
            break;
          }
        }
      }
      continue;
    }
    if (i >= scan.sectionEnd) break;
    const row = splitConfigTableRow(lines[i]);
    if (!row) continue;
    const nameIdx = row.cells.findIndex((c) => normalizeRoleCol(c) === "名称");
    if (nameIdx < 0) continue;
    scan.headerLine = i;
    scan.nameIdx = nameIdx;
    scan.descIdx = row.cells.findIndex((c) => normalizeRoleCol(c) === "说明");
    break;
  }
  return scan;
}

/**
 * Normalize role-table column names (read-side dual recognition of aliases): zh canonical values matched exactly, en aliases (case-insensitive) folded to canonical names
 *
 * 词表列名归一化（读侧别名双认）：zh 规范值精确匹配，en 别名（不区分大小写）折算到规范名
 */
function normalizeRoleCol(raw: string): string {
  const v = configCellValue(raw);
  if (v === "名称") return v;
  const lower = v.toLowerCase();
  if (lower === "name") return "名称";
  if (lower === "description") return "说明";
  return v;
}

/**
 * Parse the config file's role vocabulary (pure function).
 * - Only data rows inside the roles section after the name-column header count; other sections, text outside the
 *   table and comment rows never enter the result;
 * - tolerates hand-edited variants: missing alignment row, unknown columns (columns located by header name, extras
 *   ignored), reordered columns, missing closing pipe;
 * - invalid values count as missing: empty-name rows are skipped, and without a name header the whole table is not
 *   parsed - never guess.
 *
 * 解析配置.md 的角色词表（纯函数）。
 * - 只认 `## 角色` 分节内、`名称` 表头之后的数据行；其他分节、表格外文字、注释行一律不进结果；
 * - 容忍手改变体：缺对齐行、未知列（按表头名字定位列，多余列忽略）、列换序、缺结尾管道；
 * - 非法值视同缺失：空名称行跳过、无「名称」表头整个表格不解析——绝不瞎猜。
 */
export function parseConfigRoles(body: string): ConfigRoleEntry[] {
  const lines = body.split(/\r?\n/);
  const scan = scanRoleTable(lines);
  if (scan.headerLine < 0) return [];
  const out: ConfigRoleEntry[] = [];
  for (let i = scan.headerLine + 1; i < scan.sectionEnd; i++) {
    const row = splitConfigTableRow(lines[i]);
    if (!row || isConfigAlignmentRow(row.cells)) continue;
    const name = scan.nameIdx < row.cells.length ? configCellValue(row.cells[scan.nameIdx]) : "";
    if (!name) continue;
    const desc =
      scan.descIdx >= 0 && scan.descIdx < row.cells.length
        ? configCellValue(row.cells[scan.descIdx])
        : "";
    out.push({ name, desc });
  }
  return out;
}

/**
 * Find all data rows whose name equals the target (shared by parsing and write-back; out-of-contract duplicate rows are all listed)
 *
 * 找出名称等于目标的全部数据行（解析与写回共用；契约外重名行会全部列出）
 */
function findConfigRoleRows(
  lines: string[],
  scan: RoleTableScan,
  name: string,
): Array<{ line: number; row: ConfigTableRow }> {
  const out: Array<{ line: number; row: ConfigTableRow }> = [];
  if (scan.headerLine < 0) return out;
  for (let i = scan.headerLine + 1; i < scan.sectionEnd; i++) {
    const row = splitConfigTableRow(lines[i]);
    if (!row || isConfigAlignmentRow(row.cells)) continue;
    if (scan.nameIdx < row.cells.length && configCellValue(row.cells[scan.nameIdx]) === name) {
      out.push({ line: i, row });
    }
  }
  return out;
}

/**
 * Role-vocabulary header/section labels (for addRole auto-creating tables; default = the canonical zh labels; en callers pass ROLE_TABLE_LABELS_EN)
 *
 * 词表表头/分节标签（addRole 自动建表用；缺省 = zh 规范标签，en 传 ROLE_TABLE_LABELS_EN）
 */
export interface RoleTableLabels {
  /**
   * Section title (without the ## prefix)
   *
   * 分节标题（不含 `## `）
   */
  section: string;
  nameCol: string;
  descCol: string;
}

/**
 * zh canonical role-vocabulary labels (default)
 *
 * 词表 zh 规范标签（缺省）
 */
export const ROLE_TABLE_LABELS_ZH: RoleTableLabels = { section: "角色", nameCol: "名称", descCol: "说明" };

/**
 * en role-vocabulary labels (for new English documents)
 *
 * 词表 en 标签（新建英文文档用）
 */
export const ROLE_TABLE_LABELS_EN: RoleTableLabels = {
  section: "Roles",
  nameCol: "Name",
  descCol: "Description",
};

/**
 * Add a vocabulary entry (pure function, surgical):
 * - with a table: append after the table's last data row, all other bytes unchanged;
 * - with a roles section but no header: create a standard table right after the heading;
 * - no section at all: create one at file end (same append style as upsertLedgerItem).
 * Duplicate names throw (callers check with parseConfigRoles first); names/descriptions with newlines throw (a table
 * row cannot hold them).
 *
 * 新增词表条目（纯函数，外科手术式）：
 * - 有表：追加到表格最后一个数据行之后，其余字节不变；
 * - 有 `## 角色` 分节但无表头：紧随标题新建标准表；
 * - 连分节都没有：文末新建分节（沿用 upsertLedgerItem 的追加风格）。
 * 重名报错（调用方先用 parseConfigRoles 查重）；名称/说明含换行报错（表格行装不下）。
 */
export function addRole(
  lines: string[],
  name: string,
  desc = "",
  labels?: RoleTableLabels,
): string[] {
  // Section title and header spellings are parameterized; the default zh values come from the canonical constants
  // 分节标题与表头拼写参数化；缺省 zh 值取自规范常量
  const lb = labels ?? ROLE_TABLE_LABELS_ZH;
  const n = assertRoleName(name);
  const entry = `| ${configEscapeCell(n)} | ${configEscapeCell(assertRoleDesc(desc))} |`;
  const scan = scanRoleTable(lines);
  if (findConfigRoleRows(lines, scan, n).length) {
    throw new ModelError("roleDuplicate", `词表中已存在角色「${n}」`);
  }
  if (scan.headerLine >= 0) {
    let at = scan.headerLine + 1;
    for (let i = scan.headerLine + 1; i < scan.sectionEnd; i++) {
      if (splitConfigTableRow(lines[i])) at = i + 1;
    }
    return [...lines.slice(0, at), entry, ...lines.slice(at)];
  }
  if (scan.sectionStart >= 0) {
    const block = ["", `| ${lb.nameCol} | ${lb.descCol} |`, "|---|---|", entry];
    return [
      ...lines.slice(0, scan.sectionStart + 1),
      ...block,
      ...lines.slice(scan.sectionStart + 1),
    ];
  }
  const out = [...lines];
  while (out.length && !out[out.length - 1].trim()) out.pop();
  out.push("", `## ${lb.section}`, "", `| ${lb.nameCol} | ${lb.descCol} |`, "|---|---|", entry);
  return out;
}

/**
 * Remove a vocabulary entry (pure function): deletes all data rows whose name matches; all other bytes unchanged.
 * No hit (including empty names) -> returned as-is (idempotent, no error).
 *
 * 从词表删除条目（纯函数）：删除全部名称匹配的数据行，其余字节不变。
 * 未命中（含空名称）→ 原样返回（幂等，不报错）。
 */
export function removeRole(lines: string[], name: string): string[] {
  const n = name.trim();
  if (!n) return lines;
  const scan = scanRoleTable(lines);
  const hits = findConfigRoleRows(lines, scan, n);
  if (!hits.length) return lines;
  const kill = new Set(hits.map((h) => h.line));
  return lines.filter((_, i) => !kill.has(i));
}

/**
 * Update an entry's description (pure function): swaps only the target row's description cell - unknown-column cells
 * and all other rows are preserved byte-for-byte (reusing the original cell's padding style; when a row is shorter
 * than the header, intermediate empty cells are filled).
 * Out-of-contract duplicates: the first hit is updated, the rest as-is (same convention as ledger upsert).
 * No hit throws; a header lacking the description column (a hand-edited degenerate state - a description written
 * into a row cannot be read back) -> throws rather than blind-writing.
 *
 * 修改条目说明（纯函数）：只换目标行的「说明」单元格——未知列单元格与其余行逐字节保留
 * （沿用原单元格的内边距风格；行比表头短时补齐中间空单元格）。
 * 契约外重名：更新首个命中、其余原样（与台账 upsert 口径一致）。
 * 未命中报错；表头无「说明」列（手改退化态，写进行的说明无法回读）→ 报错不瞎写。
 */
export function updateRoleDesc(lines: string[], name: string, desc: string): string[] {
  const d = configEscapeCell(assertRoleDesc(desc));
  const scan = scanRoleTable(lines);
  const hits = findConfigRoleRows(lines, scan, name.trim());
  if (!hits.length) throw new ModelError("roleMissing", `词表中没有角色「${name.trim()}」`);
  if (scan.headerLine >= 0 && scan.descIdx < 0) {
    throw new ModelError("roleDescColumnMissing", "词表表头缺少「说明」列，无法更新说明");
  }
  const { row } = hits[0];
  while (row.cells.length <= scan.descIdx) row.cells.push("");
  row.cells[scan.descIdx] = configPadLike(row.cells[scan.descIdx], d);
  const out = [...lines];
  out[hits[0].line] = joinConfigTableRow(row);
  return out;
}

/**
 * Rename in the vocabulary (pure function): replaces the target row's name cell (description and unknown columns
 * preserved as-is).
 * A duplicate within the vocabulary = merge: keep the target's original row untouched, delete the
 * source's row, the vocabulary loses one row, merged=true tells the caller (ledger-side reference consolidation goes
 * through batchRenameRole).
 * No hit throws; invalid target (empty/contains newline) throws; source === target returns as-is.
 *
 * 词表改名（纯函数）：替换目标行「名称」单元格（说明与未知列原样保留）。
 * 遇词表内重名 = 合并：保留 to 的原行不动、删除 from 的行，词表并一行，
 * merged=true 提示调用方（台账侧引用归并走 batchRenameRole）。
 * 未命中报错；to 非法（空/含换行）报错；from === to 原样返回。
 */
export function renameRoleInConfig(
  lines: string[],
  from: string,
  to: string,
): { lines: string[]; merged: boolean } {
  const f = from.trim();
  const t = assertRoleName(to);
  const scan = scanRoleTable(lines);
  const fromRows = findConfigRoleRows(lines, scan, f);
  if (!fromRows.length) throw new ModelError("roleMissing", `词表中没有角色「${f}」`);
  if (f === t) return { lines, merged: false };
  const toRows = findConfigRoleRows(lines, scan, t);
  if (toRows.length) {
    const kill = new Set(fromRows.map((h) => h.line));
    return { lines: lines.filter((_, i) => !kill.has(i)), merged: true };
  }
  const { row } = fromRows[0];
  row.cells[scan.nameIdx] = configPadLike(row.cells[scan.nameIdx], configEscapeCell(t));
  const out = [...lines];
  out[fromRows[0].line] = joinConfigTableRow(row);
  return { lines: out, merged: false };
}

// ---------- Ledger role batch governance (a hit = exact match on a directly declared role) ----------
// ---------- 台账角色批量治理（命中 = 直接声明行精确匹配） ----------

/**
 * Result of ledger batch governance: the updated full lines + the number of items whose declarations were actually rewritten
 *
 * 台账批量治理结果：更新后的全文行 + 本次实际改写声明的命中项数
 */
export interface LedgerRoleBatchResult {
  lines: string[];
  hits: number;
}

/**
 * Role hit items (hit criterion): the ledger roles column **directly declared**, comma-split, trimmed,
 * exact match.
 * Inherited items don't count (children follow their parents automatically), the weekly note has no role field and
 * takes no part - this function consumes only parsed ledger results.
 *
 * 角色命中项（命中口径）：台账「角色」列**直接声明**逗号切分 trim 后精确匹配。
 * 继承项不计（子项随父项自动跟随）、周记无角色字段不参与——本函数只吃台账解析结果。
 */
export function findRoleHits(items: LedgerItem[], role: string): LedgerItem[] {
  const r = role.trim();
  if (!r) return [];
  return items.filter((it) => it.fields.roles.includes(r));
}

/**
 * Number of hits (the standing number in the confirmation dialog)
 *
 * 命中数（三件套确认框的常驻数字）
 */
export function countRoleHits(items: LedgerItem[], role: string): number {
  return findRoleHits(items, role).length;
}

/**
 * Batch ledger governance core: for every work item that "directly declares the target word", rewrite its roles cell
 * through the existing upsertLedgerItem channel - unknown columns, other rows and the reserved region outside the
 * table are never lost (the same guarantees as ledgerUpdate). transform returning null = non-hit items untouched;
 * returning a new role list (an empty array = clear the role cell). Out-of-contract duplicates of the same
 * (parent chain, title): only the first hit is processed, the rest as-is (same convention as ledger upsert).
 *
 * 台账批量治理核心：对每个"直接声明了目标词"的工作项，走既有 upsertLedgerItem 通道
 * 改写其「角色」单元格——未知列、其余行、表格外保留区一律不丢（同 ledgerUpdate 的保证）。
 * transform 返回 null = 非命中项不动；返回新角色表（可空数组 = 角色单元格清空）。
 * 契约外同 (父链,标题) 重名项：只处理首个命中、其余原样（与台账 upsert 口径一致）。
 */
function batchRewriteRoles(
  lines: string[],
  transform: (roles: string[]) => string[] | null,
): LedgerRoleBatchResult {
  // Ambiguous ledger structure (duplicate titles etc.) must never be rewritten blindly.
  // 歧义台账结构（同父同名等）绝不盲目批量改写。
  if (parseLedgerDetailed("", lines.join("\n")).issues.some((i) => i.severity === "error")) {
    return { lines, hits: 0 };
  }
  // The file label plays no part in batch rewriting
  // file 标签在批量改写中不参与
  const items = parseLedger("", lines.join("\n"));
  let out = lines;
  let hits = 0;
  const done = new Set<string>();
  for (const it of items) {
    const roles = transform(it.fields.roles);
    if (roles === null) continue;
    const key = pathKey(it.parentPath.concat(it.title));
    if (done.has(key)) continue;
    done.add(key);
    out = upsertLedgerItem(out, it.parentPath, it.title, { ...it.fields, roles }).lines;
    hits++;
  }
  return { lines: out, hits };
}

/**
 * Batch-remove a role: for every work item directly declaring the word, remove it from the declared values (an
 * emptied list clears the role cell).
 * Only hit items' role cells are touched; the name column is not changed on any row - same-parent duplicate-name
 * validation is naturally unaffected.
 *
 * 批量移除角色：全部直接声明该词的工作项，声明值中去掉该词（去空后角色单元格清空）。
 * 只动命中项的角色单元格，名称列一行不改——同父项重名校验规则天然不受影响。
 */
export function batchRemoveRole(lines: string[], role: string): LedgerRoleBatchResult {
  const r = role.trim();
  return batchRewriteRoles(lines, (roles) =>
    roles.includes(r) ? roles.filter((x) => x !== r) : null,
  );
}

/**
 * Batch-replace a role (the ledger-side write-back shared by merge/replace): all declarations of the source word
 * fold into the target word; an item declaring both dedupes via normalizeRoles = references consolidate into one.
 * After replacement, source hits drop to zero and target hits = the sum of both (a conservation invariant,
 * fuzz-tested).
 *
 * 批量替换角色（合并/替换共用的台账侧写回）：声明中的 from 全部归入 to，
 * 同项双词（既声明 from 又声明 to）经 normalizeRoles 去重 = 引用并为一处。
 * 替换后 from 命中清零、to 命中 = 二者之和（守恒不变量进 fuzz）。
 */
export function batchReplaceRole(lines: string[], from: string, to: string): LedgerRoleBatchResult {
  const f = from.trim();
  const t = assertRoleName(to);
  return batchRewriteRoles(lines, (roles) =>
    roles.includes(f) ? normalizeRoles(roles.map((x) => (x === f ? t : x))) : null,
  );
}

/**
 * Batch-rename a role (the ledger-side action for rename/merge beyond REPLACE, with merge semantics):
 * the ledger write-back is exactly batchReplaceRole (references to both words fold into the new name);
 * merged = whether any item declared both words (references consolidated), for the caller to surface.
 *
 * 批量改名角色（改名/合并操作 REPLACE 之外的台账侧动作，含合并语义）：
 * 台账写回与 batchReplaceRole 完全一致（两词引用都归入新名）；
 * merged = 是否存在同时声明两词的项（引用被并为一处），供调用方提示。
 */
export function batchRenameRole(
  lines: string[],
  from: string,
  to: string,
): LedgerRoleBatchResult & { merged: boolean } {
  const f = from.trim();
  const t = assertRoleName(to);
  let merged = false;
  const r = batchRewriteRoles(lines, (roles) => {
    if (!roles.includes(f)) return null;
    if (roles.includes(t)) merged = true;
    return normalizeRoles(roles.map((x) => (x === f ? t : x)));
  });
  return { ...r, merged };
}

// ---------- Due-date advance reminders (pure logic; presentation lives in remind.ts) ----------
// ---------- 到期提前提醒（纯逻辑，表现层在 remind.ts） ----------

/**
 * Lead-time presets (quick picks on the settings page): days = remind this many days ahead.
 * Due today (0) and overdue (<0) are not in days - unfinished items are **always** reminded, no configuration
 * needed; days only decides "how many days out the nagging starts".
 *
 * 提前量预案（设置页快速选）：days = 提前几天提醒。
 * 当天到期(0)与逾期(<0)不在 days 里——对未完成项**始终**提醒，不需要配置；
 * days 只决定"还差几天时开始喊"。
 */
export interface RemindPreset {
  id: string;
  days: number[];
}

export const REMIND_PRESETS: RemindPreset[] = [
  { id: "lead-5-3-1", days: [5, 3, 1] },
  { id: "lead-8-4-2-1", days: [8, 4, 2, 1] },
  { id: "due-only", days: [] },
];

/**
 * Default preset = the first group (5/3/1 days ahead)
 *
 * 默认预案 = 第一组（提前 5/3/1 天）
 */
export const DEFAULT_REMIND_LEAD_DAYS = [...REMIND_PRESETS[0].days];

/**
 * Custom lead-time parsing (comma-separated input on the settings page): accepts both Chinese and English
 * separators, keeps only non-negative integers, dedupes and normalizes descending (same convention as preset
 * echo-back); invalid segments are ignored, all-invalid = empty list (= due today + overdue only).
 *
 * 自定义提前量解析（设置页逗号分隔输入）：中英文分隔符都认，只留非负整数，
 * 去重后按降序规范化（与预案回显同口径）；非法片段忽略，全非法 = 空表（= 仅当天+逾期）。
 */
export function parseRemindLeadDays(text: string): number[] {
  const seen = new Set<number>();
  for (const part of text.split(/[,，、;；\s]+/)) {
    if (!/^\d+$/.test(part)) continue;
    seen.add(Number(part));
  }
  return [...seen].sort((a, b) => b - a);
}

/**
 * Lead-time hit test (pure function): lead = planned end - today.
 * Overdue (lead<0) and due today (lead=0) always hit for unfinished items; an approaching hit = lead exactly in the
 * lead list. Returns the hit lead (negative = overdue by |lead| days), null = no hit.
 *
 * 提前量命中判定（纯函数）：lead = 计划结束 - 今天。
 * 逾期（lead<0）与当天（lead=0）对未完成项始终命中；临期命中 = lead 恰在提前量列表中。
 * 返回命中的 lead（负 = 已逾期 |lead| 天），未命中 = null。
 */
export function remindLeadHit(
  planEndDay: number,
  todayDay: number,
  leadDays: number[],
): number | null {
  const lead = planEndDay - todayDay;
  if (lead <= 0) return lead;
  return leadDays.includes(lead) ? lead : null;
}

/**
 * Lead-time copy (presentation-layer default). Parameterization (the same optional-parameter
 * pattern as buildReportText labels): default/zh = canonical Chinese words (pinned byte-for-byte by tests);
 * dialect = "en" switches to the English word forms (enumerated;
 * single word form, no plural branching):
 *   lead < 0 -> "Overdue by {n} days"; lead = 0 -> "Due today"; lead > 0 -> "Ends in {n} days".
 *
 * 提前量文案（表现层默认）。参数化（buildReportText labels 同款可选参
 * 数模式）：缺省/zh = 规范中文词（测试逐字节钉定）；dialect = "en"
 * 走英文词形（列举式、单一词形不做复数分支）：
 *   已逾期 {n} 天 → Overdue by {n} days
 *   今天到期     → Due today
 *   还有 {n} 天到期 → Ends in {n} days
 */
export function remindLeadText(lead: number, dialect?: Dialect): string {
  if (dialect === "en") {
    if (lead < 0) return `Overdue by ${-lead} days`;
    if (lead === 0) return "Due today";
    return `Ends in ${lead} days`;
  }
  if (lead < 0) return `已逾期 ${-lead} 天`;
  if (lead === 0) return "今天到期";
  return `还有 ${lead} 天到期`;
}

/**
 * A work item due for a reminder (scan result; one entry = one ledger work item)
 *
 * 该提醒的工作项（扫描结果，一条 = 台账一个工作项）
 */
export interface RemindTarget {
  /**
   * Work-item key (parent chain + title; the same identity used by anti-nagging records and ledger renames)
   *
   * 工作项键（父链 + 标题，与防骚扰记录、台账改名的匹配身份证同源）
   */
  key: string;
  /**
   * Full path (including self)
   *
   * 完整路径（含自身）
   */
  path: string[];
  title: string;
  project: string;
  roles: string[];
  /**
   * Derived status (as of today; completed items are excluded)
   *
   * 推导状态（截至今天；已完成不进结果）
   */
  status: Status;
  /**
   * Whether blocked (not exempt from reminders; copy may flag it)
   *
   * 是否阻塞（不豁免提醒，文案可标注）
   */
  blocked: boolean;
  /**
   * Planned end (YYYY-MM-DD)
   *
   * 计划结束（YYYY-MM-DD）
   */
  planEnd: string;
  /**
   * Hit lead value: <0 = overdue, 0 = due today
   *
   * 命中的提前量：<0 = 已逾期，0 = 当天到期
   */
  lead: number;
}

/**
 * Collect the work items to remind today (pure function):
 * - scan basis = the ledger planned-end field (this item's own declaration, not inherited - same source as the
 *   Gantt diamond) + derived status;
 * - completed items are exempt (both done-markers map to the same status); blocked items are not exempt, only
 *   flagged as blocked;
 * - items without a planned end take no part; no anti-nagging filtering here (the status-bar badge counts
 *   approaching items at all times).
 * Sorting: deepest overdue first; same lead sorted stably by path key.
 *
 * 汇总今天该提醒的工作项（纯函数）：
 * - 扫描口径 = 台账「计划结束」（本项声明，不继承——与甘特菱形同源）+ 推导状态；
 * - 已完成豁免（`完成`/`办结` 同词）；阻塞不豁免、只标 blocked；
 * - 无「计划结束」的项不参与；未过滤防骚扰（状态栏徽标口径 = 临期计数常驻）。
 * 排序：逾期最深在前，同 lead 按路径键稳定排序。
 */
export function collectDueReminders(
  items: ResolvedLedgerItem[],
  records: Map<string, WorkRecord[]>,
  todayDay: number,
  leadDays: number[],
): RemindTarget[] {
  const out: RemindTarget[] = [];
  for (const it of items) {
    if (it.planEndDay === undefined) continue;
    const lead = remindLeadHit(it.planEndDay, todayDay, leadDays);
    if (lead === null) continue;
    const d = deriveStatus(records.get(it.key) ?? [], todayDay);
    // Completed/closed items are exempt
    // 已完成/办结豁免
    if (d.status === "已完成") continue;
    out.push({
      key: it.key,
      path: it.parentPath.concat(it.title),
      title: it.title,
      project: it.project,
      roles: it.roles,
      status: d.status,
      blocked: d.status === "阻塞",
      planEnd: dayToString(it.planEndDay),
      lead,
    });
  }
  return out.sort((a, b) => a.lead - b.lead || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/**
 * Anti-nagging test (pure function): drop entries already reminded today (todayDay) -
 * each entry at most once per day; the badge count is taken before filtering (always shows all approaching items).
 *
 * 防骚扰判定（纯函数）：剔除今天（todayDay）已提醒过的条目——
 * 同一条一天最多提醒一次；徽标计数在过滤前取（常驻显示全部临期）。
 */
export function filterRemindedToday(
  targets: RemindTarget[],
  lastReminded: RemindState,
  todayDay: number,
): RemindTarget[] {
  const today = dayToString(todayDay);
  return targets.filter((t) => lastReminded[t.key] !== today);
}

/**
 * Anti-nagging record: work-item key -> last reminded date (YYYY-MM-DD), stored in plugin data.json
 *
 * 防骚扰记录：工作项键 → 最后提醒日（YYYY-MM-DD），存插件 data.json
 */
export type RemindState = Record<string, string>;

/**
 * Prune anti-nagging records: keys no longer present in the ledger are dropped (stale entries after renames/deletions do not grow forever)
 *
 * 清理防骚扰记录：台账里已不存在的键不再保留（改名/删项后的残留不无限增长）
 */
export function pruneRemindState(state: RemindState, validKeys: Iterable<string>): RemindState {
  const keep = new Set(validKeys);
  const out: RemindState = {};
  for (const k of Object.keys(state)) if (keep.has(k)) out[k] = state[k];
  return out;
}

// ---------- Scoped directory paths ----------
// ---------- 作用域目录路径 ----------

/**
 * The plugin's scoped directory: ledger/weekly notes/config/weekly-note exports all live under it (default
 * `Prism Log`; a missing or invalid scope setting resolves to it). Path normalization, scope judgement and
 * rename-sync pure logic all live in this section
 * (unit-testable in Node); data.ts holds the current value and is the sole outlet (scopeDir/setScopeDir);
 * view and data layers must not hard-code the directory name.
 *
 * 插件的作用域目录：台账/周记/配置/周报导出都在其下（默认 `Prism Log`；
 * 设置中缺少或非法的作用域取值都回落到它）。
 * 路径规整、作用域判定与 rename 联动的纯逻辑全部在本节（Node 可单测）；
 * data.ts 持有当前值并作为唯一出口（scopeDir/setScopeDir），
 * 视图与数据层禁止写死目录名。
 */

/**
 * The default scope directory name; the effective value is held by data.ts (scopeDir / setScopeDir)
 *
 * 默认作用域目录名；生效值由 data.ts 持有（scopeDir / setScopeDir）
 */
export const DEFAULT_SCOPE_DIR = "Prism Log";

/**
 * Normalize scoped-path input (shared by hand-typed settings input and rename-sync conversion): trim ends,
 * normalize backslashes and consecutive slashes, strip leading/trailing slashes. Empty string / pure slashes fall
 * back to the default - the scope must be a non-empty subdirectory (the vault root itself is not supported).
 * path-traversal defense: if the normalized value still contains `..` segments (`../xxx`, `xxx/../yyy`) or
 * segments starting with `.` (`.`, `..`, `.hidden`) they could push reads/writes outside the scope directory - same
 * fallback to the default as the empty string.
 *
 * 规整作用域路径输入（设置页手输 / rename 联动换算共用）：去首尾空白、反斜杠与连续
 * 斜杠归一、去首尾斜杠。空串/纯斜杠回落默认值——作用域必须是非空子目录（不支持
 * vault 根目录本身）。
 * 路径穿越防御：规整后仍含 `..` 段（`../xxx`、`xxx/../yyy`）或以 `.` 开头的段
 * （`.`、`..`、`.隐藏`）都能把读取/写入范围送出作用域目录——与空串同款回落默认值。
 */
export function normalizeScopeDir(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/]+/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
  if (!cleaned) return DEFAULT_SCOPE_DIR;
  for (const seg of cleaned.split("/")) {
    if (seg === ".." || seg.startsWith(".")) return DEFAULT_SCOPE_DIR;
  }
  return cleaned;
}

/**
 * Whether path is inside the scope (= the directory itself or a descendant). Prefix comparison uses a "/" boundary: Prism Log2 does not falsely match Prism Log
 *
 * path 是否落在作用域内（= 目录本身或其后代）。前缀比对带 `/` 边界：`Prism Log2` 不误命中 `Prism Log`
 */
export function isPathInScope(path: string, scope: string): boolean {
  return path === scope || path.startsWith(scope + "/");
}

/**
 * rename sync: when the scoped directory itself (or an ancestor) is renamed/moved, return the converted new
 * scope path; all other renames (inside/outside the scope) return null meaning the scope is unchanged. Covers three
 * operations - rename, lifting up one level, sinking deeper: Obsidian only fires a rename event for the renamed
 * directory itself (descendant paths follow along, no per-file events), so comparing along the ancestor chain
 * catches everything.
 *
 * rename 联动：作用域目录本身（或其祖先）被改名/移动时，返回换算后的新作用域路径；
 * 其余 rename（作用域内部、外部）返回 null 表示作用域不变。覆盖三类操作——
 * 重命名、上提（去一层）、下沉（挪到更深目录）：Obsidian 只对被改名的目录本身发
 * rename 事件（后代路径随动、不发逐文件事件），所以按"祖先链"比对即可全部接住。
 */
export function scopeAfterRename(oldPath: string, newPath: string, scope: string): string | null {
  if (scope === oldPath) return normalizeScopeDir(newPath);
  if (scope.startsWith(oldPath + "/")) {
    return normalizeScopeDir(newPath + scope.slice(oldPath.length));
  }
  return null;
}

/**
 * moved-out-of-scope criterion: inside the scope before the rename and outside after = the data will never be
 * scanned again. When the scoped directory itself is renamed, the caller must first convert
 * the new scope via scopeAfterRename and then judge - moving the whole directory (data included) does not count as
 * moving out, no false alarm.
 *
 * 移出告警口径：rename 前在作用域内、后不在 = 数据从此不被扫描。
 * 作用域目录本身被改名时，调用方须先用 scopeAfterRename 换算出新作用域再判定——
 * 整体搬家（连同其中数据）不算移出，不误报。
 */
export function movedOutOfScope(oldPath: string, newPath: string, scope: string): boolean {
  return isPathInScope(oldPath, scope) && !isPathInScope(newPath, scope);
}

/**
 * Weekly note file hit: <scope>/YYYYMMDD-YYYYMMDD.md (naming, scope top level only), returning the
 * file-name stem; outside the scope, in a subdirectory, or with a non-matching name returns null.
 *
 * 周记文件命中：<作用域>/YYYYMMDD-YYYYMMDD.md（命名，仅作用域顶层），返回
 * 文件名主干；不在作用域内、在子目录里、或名字不符返回 null。
 */
export function matchWeekNotePath(path: string, scope: string): string | null {
  const prefix = scope + "/";
  if (!path.startsWith(prefix)) return null;
  const m = /^(\d{8}-\d{8})\.md$/.exec(path.slice(prefix.length));
  return m ? m[1] : null;
}
