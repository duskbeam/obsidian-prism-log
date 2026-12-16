import { App, MarkdownView, TFile, WorkspaceLeaf, WorkspaceSplit } from "obsidian";
import {
  applyShellCleanup,
  attachWorkHours,
  batchRemoveRole,
  batchRenameRole,
  batchReplaceRole,
  correctLedgerOutline,
  DATA_FILE_NAMES,
  DEFAULT_SCOPE_DIR,
  findBareShells,
  findLedgerItem,
  insertContentLineAfter,
  isDataFilePath,
  isPathInScope,
  LEDGER_HEADER_LABELS_EN,
  LEDGER_MAX_LEVEL,
  LEDGER_TITLE_COL,
  matchWeekNotePath,
  mergeLedgerJournal,
  ModelError,
  moveLedgerSubtree,
  normalizeDataFileLanguage,
  normalizeLedgerKey,
  normalizeScopeDir,
  parseConfigRoles,
  parseDay,
  parseJournalWeek,
  parseLedger,
  parseLedgerDetailed,
  parseWeekFileName,
  pathKey,
  reorderLedgerRows,
  renameTitleInJournal,
  reparentSubtreeInJournal,
  resolveDataFileLanguage,
  ROLE_TABLE_LABELS_EN,
  scanJournalDaySections,
  sortDayHeadings,
  sortDaySection,
  todayString,
  upsertDayEntry,
  upsertLedgerItem,
  weekFileName,
  weekNoteHeader,
  weekNoteStem,
  weekStartDay,
  type ConfigRoleEntry,
  type DataFileKind,
  type DataFileLanguage,
  type Dialect,
  type GanttRow,
  type JournalDay,
  type LedgerFields,
  type LedgerHeaderLabels,
  type LedgerIssue,
  type LedgerItem,
  type LedgerMoveResult,
  type RoleTableLabels,
  type ShellRemovalRange,
} from "./model";
import { getLocale, ledgerIssueText, t } from "./i18n";

/**
 * Current scope directory: every path in this file - ledger/config/weekly-note/directory ensuring -
 * derives from it; this is the single convergence point for the hard-coded `Prism Log/`, and nothing elsewhere
 * (data layer or view layer) hard-codes the directory name.
 * Initial value = the default; main.ts syncs via setScopeDir in three places: settings load at startup,
 * settings-tab edits, and the rename linkage.
 *
 * 当前作用域目录：本文件全部路径——台账/配置/周记/目录确保——都由它派生，
 * 这是硬编码 `Prism Log/` 的唯一收敛点，别处（数据层与视图层）一律不写死目录名。
 * 初始 = 默认值；main.ts 在三处调 setScopeDir 同步：启动载入设置、设置页修改、rename 联动。
 */
let currentScopeDir = DEFAULT_SCOPE_DIR;

/**
 * Current scope directory (all path building and in-scope checks read it through this getter)
 *
 * 当前作用域目录（拼路径、判定文件是否在作用域内一律经此取值）
 */
export function scopeDir(): string {
  return currentScopeDir;
}

/**
 * Updates the scope directory (normalized first) and returns the effective value; persisting settings and refreshing views are the caller's job
 *
 * 更新作用域目录（内部先规整），返回生效值；落盘设置与刷新视图由调用方负责
 */
export function setScopeDir(dir: string): string {
  currentScopeDir = normalizeScopeDir(dir);
  return currentScopeDir;
}

/**
 * Current data file name language: governs the **file names** of the ledger/config files - "en" (default) =
 * Ledger.md / Config.md, "zh" = 台账.md / 配置.md. Initial value = the default en;
 * main.ts syncs via setDataFileLanguage when loading settings and on settings-tab edits (the same data-layer
 * config entry pattern as setScopeDir - data.ts never imports main.ts's settings object back). The single source
 * of truth for the name table = model DATA_FILE_NAMES.
 *
 * 当前数据文件名语言：台账/配置两文件的**文件名**随它走——
 * "en"（缺省）= Ledger.md / Config.md，"zh" = 台账.md / 配置.md。初始 = 缺省 en；main.ts 在
 * 载入设置与设置页修改时经 setDataFileLanguage 同步（与 setScopeDir 同款数据层配置入口
 * ——data.ts 不反向 import main.ts 的设置对象）。名称表单一事实源 = model DATA_FILE_NAMES。
 */
let currentDataFileLanguage: DataFileLanguage = "en";

/**
 * Current data file name language
 *
 * 当前数据文件名语言
 */
export function dataFileLanguage(): DataFileLanguage {
  return currentDataFileLanguage;
}

/**
 * Updates the data file name language (normalized first: only "zh" takes effect, everything else falls back to en)
 * and returns the effective value; persisting settings and refreshing views/ledger caches are the caller's job
 *
 * 更新数据文件名语言（内部先规整：仅 "zh" 生效，其余回落 en），返回生效值；落盘设置与
 *  刷新视图/台账缓存由调用方负责 */
export function setDataFileLanguage(value: unknown): DataFileLanguage {
  currentDataFileLanguage = normalizeDataFileLanguage(value);
  return currentDataFileLanguage;
}

/**
 * Data file path resolution: scope directory + a file name resolved via
 * resolveDataFileLanguage - if the configured language's file exists -> use it; if not but the other language's
 * does -> legacy fallback (existing Chinese data stays fully intact); if neither exists -> the configured language
 * (a new file will be created under that name). The exists check = the vault's in-memory index lists the path and
 * it is a file (TFile). app is a required parameter: index queries must go through it, and nothing elsewhere may
 * cache paths and compute its own.
 * Timing note: during startup, before the index is built, both names miss -> falls back to the
 * configured language - onload-phase read paths therefore get "miss = empty data" (refreshed afterwards by vault
 * events); for the write path's anti-double-create guard see existingDataFileBeforeCreate.
 *
 * 数据文件路径解析：作用域目录 + 经 resolveDataFileLanguage 解析
 * 的文件名——配置语言的文件在 → 用它；不在而另一语言的在 → legacy 回落（既有中文数据零
 * 破坏）；都不在 → 配置语言（将按此名新建）。exists 判定 = vault 内存清单按路径收录且为
 * 文件（TFile）。app 为必填参：清单查询必须经它，别处不得缓存路径另算。
 * 时序注意：启动期清单未建立时两名都查不到 → 回落配置语言——onload 阶段的
 * 读路径因此拿到"查不到 = 空数据"（随后由 vault 事件刷新）；写路径的
 * 另建防护见 existingDataFileBeforeCreate。
 */
function dataFilePath(app: App, kind: DataFileKind): string {
  const names = DATA_FILE_NAMES[kind];
  const lang = resolveDataFileLanguage(kind, currentDataFileLanguage, (fileName) =>
    app.vault.getAbstractFileByPath(`${currentScopeDir}/${fileName}`) instanceof TFile,
  );
  return `${currentScopeDir}/${names[lang]}`;
}

/**
 * Ledger file path (Ledger.md / 台账.md: the file name resolves by the dataFileLanguage setting, per-file legacy fallback)
 *
 * 台账文件路径（Ledger.md / 台账.md：文件名随 dataFileLanguage 设置解析，逐文件 legacy 回落）
 */
export function ledgerPath(app: App): string {
  return dataFilePath(app, "ledger");
}

/**
 * Config file path (Config.md / 配置.md; resolved by the same convention as ledgerPath - ledger and config resolve independently)
 *
 * 配置文件路径（Config.md / 配置.md；解析口径同 ledgerPath，台账与配置各自独立解析）
 */
export function configPath(app: App): string {
  return dataFilePath(app, "config");
}

/**
 * Whether a path is the ledger file (one of the en/zh candidate paths): used by vault event callbacks for hit
 * tests. **Name comparison only, never queries the index** - when an event fires, the file may already be
 * deleted/moved away, and re-resolving via ledgerPath(app) would flip (see model isDataFilePath).
 * The scope is read live via scopeDir(), so directory renames are followed automatically.
 *
 * 路径是否为台账文件（en/zh 两个候选路径之一）：供 vault 事件回调做命中判定。
 * **只比名字、绝不查清单**——事件触发时
 * 文件可能已被删/已移走，走 ledgerPath(app) 重解析会翻转（见 model isDataFilePath）。
 * 作用域实时取 scopeDir()，目录改名自动跟随。
 */
export function isLedgerPath(path: string): boolean {
  return isDataFilePath("ledger", scopeDir(), path);
}

/**
 * Weekly/monthly report export directory (reportView's export channel). Exports follow the UI language (never
 * scanned, never read back, existing export directories are untouched). Known limitation: after a language switch
 * the old and new directories coexist.
 *
 * 周报/月报导出目录（reportView 导出通道）。导出物随 UI 语言（不被扫描、不回读，
 * 既有导出目录不动）。已知限制：语言切换后，
 * 新旧目录并存。
 */
export function reportsDir(): string {
  return `${currentScopeDir}/${getLocale() === "en" ? "Reports" : "周报"}`;
}

/**
 * Weekly note file path (Monday of week N)
 *
 * 周记文件路径（第 N 周的周一）
 */
export function weekFilePath(monday: number): string {
  return `${currentScopeDir}/${weekFileName(monday)}.md`;
}

/**
 * Ensures the scope directory exists (the plugin manages only its own directory; the directory name =
 * the current scope).
 * During startup the vault's in-memory index may not be built yet, so getAbstractFileByPath under-reports existing
 * directories, making createFolder throw "Folder already exists." and failing the whole plugin load (Obsidian 1.15).
 * Hence the disk is checked via adapter.exists, with a fallback for concurrent-creation races.
 * - In new code, every "check existence -> create" must carry the same fallback.
 *
 * 确保作用域目录存在（插件只管理自有目录；目录名 = 当前作用域）。
 * 启动期 vault 内存索引可能尚未建好，getAbstractFileByPath 会漏报已存在的目录，
 * 导致 createFolder 抛 "Folder already exists." 并使整个插件加载失败（Obsidian 1.15）。
 * 因此用 adapter.exists 查磁盘，并对并发创建的竞态兜底。
 * ——新代码里凡是"查存在→创建"都必须带同样的兜底。
 */
export async function ensurePrismLogDir(app: App): Promise<void> {
  try {
    if (!(await app.vault.adapter.exists(currentScopeDir))) {
      await app.vault.createFolder(currentScopeDir);
    }
  } catch (e) {
    if (!/already exists/i.test(String((e as Error)?.message ?? e))) throw e;
  }
}

/**
 * Lists all weekly note files (scope top level only, named YYYYMMDD-YYYYMMDD), ascending by Monday
 *
 * 列出全部周记文件（仅作用域顶层、按 YYYYMMDD-YYYYMMDD 命名），按周一起升序
 */
export function listWeekNotes(
  app: App,
): Array<{ file: TFile; key: string; monday: number; sunday: number }> {
  const out: Array<{ file: TFile; key: string; monday: number; sunday: number }> = [];
  // Only enumerate the scope folder (weekly notes live at its top level): the plugin never asks
  // the vault for a full file list, which keeps its file-path visibility limited to its own data.
  // 只枚举作用域目录（周记只在其顶层）：插件从不向库请求全量文件清单，
  // 文件路径可见范围因此限定在自己的数据目录内。
  const folder = app.vault.getFolderByPath(currentScopeDir);
  if (!folder) return out;
  for (const f of folder.children) {
    if (!(f instanceof TFile)) continue;
    const stem = matchWeekNotePath(f.path, currentScopeDir);
    if (!stem) continue;
    const range = parseWeekFileName(stem);
    // File name looks right but the dates are invalid -> skip, do not read
    // 文件名形似但日期非法 → 不读取
    if (!range) continue;
    out.push({ file: f, key: stem, monday: range[0], sunday: range[1] });
  }
  return out.sort((a, b) => a.monday - b.monday);
}

/**
 * Ensures the weekly note file exists (created if missing, with the standard first line) and returns the file
 *
 * 确保周记文件存在（不存在则创建，含标准首行），返回文件
 */
export async function ensureWeekFile(app: App, monday: number): Promise<TFile> {
  await ensurePrismLogDir(app);
  const path = weekFilePath(monday);
  const existing = app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFile) return existing;
  try {
    // New weekly titles follow the current UI locale: zh passes nothing = the default full-width-parenthesis
    // form, en passes the half-width-parenthesis form; only this creation branch is affected, existing files
    // are untouched
    // 新建周标题随当前 UI locale：zh 不传 = 缺省全角括号形态，en 传半角括号
    // 形态；只影响本新建分支，既有文件零触碰
    return await app.vault.create(
      path,
      `${weekNoteHeader(monday, getLocale() === "en" ? "en" : undefined)}\n`,
    );
  } catch (e) {
    // Startup-phase index race fallback: re-fetch when the file actually exists
    // 启动期索引竞态兜底：文件实际已存在时重新获取
    if (/already exists/i.test(String((e as Error)?.message ?? e))) {
      const retry = app.vault.getAbstractFileByPath(path);
      if (retry instanceof TFile) return retry;
    }
    throw e;
  }
}

/**
 * Index catch-up wait (for the anti-double-create guard): 200ms per round, at most 5 rounds (<=1s total)
 *
 * 清单追赶等待（防另建保险用）：每轮 200ms、最多 5 轮（总计 ≤1s）
 */
const DATA_FILE_INDEX_WAIT_MS = 200;
const DATA_FILE_INDEX_WAIT_ROUNDS = 5;

/**
 * "Anti-double-create" recheck before creating a data file (the vault's in-memory file index is built
 * only after all plugins finish onload and may lag behind the disk - an index miss != the file is not on disk;
 * creating directly would build a second copy, or hit an existing file and throw "File already exists.").
 * ensureLedgerFile/ensureConfigFile call this when the index misses, before creating, doing one disk recheck per
 * candidate name (adapter.exists):
 * (1) neither is on disk -> return null, the caller creates a new file under the resolved path;
 * (2) on disk but not yet indexed -> bounded wait and re-fetch (each round re-resolves the path - once the index
 *     picks up the other language's legacy file, the resolution flips over; <=1s total: 5x200ms), and the file is
 *     returned as soon as it is found;
 * (3) still not found -> throw (a clear message), **never create a second copy**.
 * Callable only after onload (current callers: user-action write channels, onLayoutReady's config self-check):
 * waiting inside onload only shifts index readiness 1:1 later and drags in the host's ~3s watchdog.
 *
 * 新建数据文件前的「防另建」复核（vault 内存文件清单在全部插件 onload 完成
 * 后才建立、且可能滞后于磁盘——清单查不到 ≠ 磁盘上没有；直接 create 会另建第二份，或撞
 * 磁盘已存在抛 "File already exists."）。ensureLedgerFile/ensureConfigFile 在清单未命中、
 * 准备 create 之前调用，对两个候选名各做一次磁盘复核（adapter.exists）：
 * ① 磁盘上都没有 → 返回 null，调用方按解析出的路径新建；
 * ② 磁盘上有而清单未收录 → 有界等待重取（每轮重新解析路径——清单收录另一语言的 legacy
 *    文件后解析结果会翻转过去；总计 ≤1s：5×200ms），取到即返回该文件；
 * ③ 仍取不到 → 抛错（message 明确），**绝不新建第二份**。
 * 只能在 onload 之后调用（现有调用方：用户动作写通道、onLayoutReady 的配置自检）：
 * onload 内等待只会把清单就绪 1:1 后移，且拖入宿主 ~3s 看门狗。
 */
async function existingDataFileBeforeCreate(app: App, kind: DataFileKind): Promise<TFile | null> {
  const names = DATA_FILE_NAMES[kind];
  const candidates = [names.en, names.zh].map((n) => `${currentScopeDir}/${n}`);
  const onDisk = await Promise.all(candidates.map((p) => app.vault.adapter.exists(p)));
  if (!onDisk[0] && !onDisk[1]) return null;
  for (let round = 0; ; round++) {
    const file = app.vault.getAbstractFileByPath(dataFilePath(app, kind));
    if (file instanceof TFile) return file;
    if (round >= DATA_FILE_INDEX_WAIT_ROUNDS) break;
    await new Promise((r) => window.setTimeout(r, DATA_FILE_INDEX_WAIT_MS));
  }
  const found = candidates.filter((_, i) => onDisk[i]).join(" / ");
  throw new ModelError(
    "dataFileIndexLag",
    `数据文件「${found}」已在磁盘上但 vault 文件清单 1 秒内未收录，已中止新建以防另建第二份，请稍后重试`,
  );
}

/**
 * Ensures the ledger file exists (created if missing, with the intro first line); the file name resolves via
 * ledgerPath(app) (Ledger.md / 台账.md, legacy fallback); an existing 台账.md is read/written as-is, never re-created
 *
 * 确保台账文件存在（不存在则创建，含说明首行）；文件名经 ledgerPath(app) 解析——
 * Ledger.md / 台账.md，legacy 回落，既有 台账.md 原样读写不另建 */
export async function ensureLedgerFile(app: App): Promise<TFile> {
  await ensurePrismLogDir(app);
  const path = ledgerPath(app);
  const existing = app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFile) return existing;
  // Anti-double-create guard: an index miss does not mean the file is absent from disk - recheck the
  // disk before create; if it is on disk, wait for the index to pick it up and return that file, never creating a
  // second copy (see existingDataFileBeforeCreate)
  // 防另建保险：清单未命中不等于磁盘上没有——create 之前先做磁盘复核，
  // 磁盘上有则等清单收录并返回那一份，绝不新建第二份（见 existingDataFileBeforeCreate）
  const onDisk = await existingDataFileBeforeCreate(app, "ledger");
  if (onDisk) return onDisk;
  // The template stops at the header + alignment row, no trailing blank line (it blocks the birth point): a trailing
  // "" in the template would be sewn into the data region once data rows land (upsert inserts appended rows before
  // the blank line), and reordering the last item would drag the block-end blank line into the middle of the table
  // and break it. The plugin never writes the 「## 保留区」 section (the reserved area is hand-built by users), so the
  // table-creation path does not depend on that blank line; the whitespace right before the reserved area is the
  // write-back path's own business - reorderLedgerRows re-pads the trailing blank-line run verbatim at the table end.
  // The new-file template follows the dataFileLanguage setting - the file name and template language share one
  // source: reaching here = neither candidate name exists, so the copy being created is the configured language's.
  // The zh template is the canonical new-format template: it must stay aligned with the parser and with
  // upsertLedgerItem's table-less creation (outline-number column first).
  // The en header is assembled from model LEDGER_HEADER_LABELS_EN (single source of truth, same source as
  // upsertLedgerItem's table-less creation).
  // 表头+对齐行即止，不带尾随空行（会堵出生点）：模板尾部的 "" 会在数据行落位后
  // 缝进数据区（upsert 追加行插在空行之前），末位项重排时块尾空行被拖进表格中间
  // 断表。插件从不写「## 保留区」分节（保留区由用户手建），建表路径不依赖该空行；
  // 保留区紧前的留白由写回路径自理——reorderLedgerRows 把尾随空行串原样垫回表尾。
  // 新建模板随 dataFileLanguage 设置——文件名与模板语言同源：走到这里 = 两个候选名都不存在，
  // 新建的即配置语言的那一份。
  // zh 模板 = 新格式规范模板，必须与解析器/无表建表保持一致（层级编号列在前）。
  // en 表头从 model LEDGER_HEADER_LABELS_EN 拼装（单一事实源，与 upsertLedgerItem 无表建表同源）。
  const lb = LEDGER_HEADER_LABELS_EN;
  const cols = [lb.outlineCol, lb.titleCol, ...lb.keys];
  const intro =
    currentDataFileLanguage === "en"
      ? [
          "# Ledger",
          "",
          "Work items are maintained by Prism Log: one row in the table below = one work item, and each column is a field. Hierarchy is encoded by the Outline Number column: dotted numbers (1, 1.1, 1.2.3), maintained automatically by the plugin; sibling order follows the row order. Project / Roles / Type inherit along the parent chain; child items can override them. Plan Start / Plan End (YYYY-MM-DD) do not inherit. Status is derived automatically from the journal logs (there is no status column). An empty cell = not declared; invalid values are treated as missing and preserved as-is. Unknown-key rows, bad values and free-form text that do not fit the table go into the reserved area below the table — the plugin skips them when parsing and preserves them verbatim when writing back.",
          "",
          `| ${cols.join(" | ")} |`,
          `|${cols.map(() => "---").join("|")}|`,
        ].join("\n")
      : [
          "# 台账",
          "",
          "工作项由 Prism Log 维护：下表一行 = 一个工作项，列即字段。层级由「层级编号」列表达：点号编号（1、1.1、1.2.3），由插件自动维护；同级顺序随表格行序。项目/角色/类型沿父链继承、子项可覆写；计划开始/计划结束（YYYY-MM-DD）不继承；状态由周记日志自动推导（无状态列）。空单元格 = 未声明；非法值视同缺失、原样保留。表格放不下的未知键行、坏值与自由文字写在表格后的保留区，插件解析时跳过、写回时原样保留。",
          "",
          "| 层级编号 | 工作项 | 项目 | 角色 | 类型 | 计划开始 | 计划结束 |",
          "|---|---|---|---|---|---|---|",
        ].join("\n");
  try {
    return await app.vault.create(path, intro);
  } catch (e) {
    if (/already exists/i.test(String((e as Error)?.message ?? e))) {
      const retry = app.vault.getAbstractFileByPath(path);
      if (retry instanceof TFile) return retry;
    }
    throw e;
  }
}

/**
 * Ensures the config file exists (the file name resolves via configPath(app): Config.md / 配置.md, legacy fallback;
 * an existing 配置.md is read/written as-is, never re-created; if missing, the standard template is created - section
 * placeholders + an empty table header, no vocabulary entries pre-filled). The startup race fallback is the same as
 * ensureLedgerFile's: check the disk -> create -> re-fetch on "already exists".
 *
 * 确保配置文件存在（文件名经 configPath(app) 解析——Config.md /
 * 配置.md，legacy 回落，既有配置.md 原样读写不另建：不存在则创建标准模板——
 * 分节占位 + 空表头，不预填任何词条）。启动期竞态兜底与 ensureLedgerFile 同款：查磁盘 →
 * create → "already exists" 时重取。
 */
export async function ensureConfigFile(app: App): Promise<TFile> {
  await ensurePrismLogDir(app);
  const path = configPath(app);
  const existing = app.vault.getAbstractFileByPath(path);
  if (existing instanceof TFile) return existing;
  // Anti-double-create guard, same as ensureLedgerFile: if on disk, wait for the index to pick it up and return that file
  // 防另建保险，同 ensureLedgerFile：磁盘上有则等清单收录并返回那一份
  const onDisk = await existingDataFileBeforeCreate(app, "config");
  if (onDisk) return onDisk;
  // The new-file template follows the dataFileLanguage setting, sharing one source with the file name.
  // The zh template text must stay byte-identical: existing Chinese data files depend on it.
  // The en section/header are assembled from model ROLE_TABLE_LABELS_EN (single source of truth, same source as addRole's automatic table creation).
  // 新建模板随 dataFileLanguage 设置，与文件名同源。
  // zh 模板文本必须保持逐字节一致：既有中文数据文件依赖它。
  // en 分节/表头从 model ROLE_TABLE_LABELS_EN 拼装（单一事实源，与 addRole 自动建表同源）。
  const lb = ROLE_TABLE_LABELS_EN;
  const intro =
    currentDataFileLanguage === "en"
      ? [
          "# Configuration",
          "",
          "Controlled vocabulary: one section per vocabulary; the table has two columns, `| Name | Description |`. Hand-edit friendly — add or remove rows directly to make changes. Unknown columns, other sections, comment lines and text outside tables are preserved verbatim. The vocabulary is the candidate list and the governance entry point; the source of truth for roles remains the Roles column in the ledger.",
          "",
          `## ${lb.section}`,
          "",
          `| ${lb.nameCol} | ${lb.descCol} |`,
          "|---|---|",
          "",
        ].join("\n")
      : [
          "# 配置",
          "",
          "受控词表：按词表分节，表格两列 `| 名称 | 说明 |`。手改友好——直接增删行即改；未知列、其他分节、注释行与表格外文字原样保留。词表是候选与治理入口，角色的事实源仍是台账「角色」列。",
          "",
          "## 角色",
          "",
          "| 名称 | 说明 |",
          "|---|---|",
          "",
        ].join("\n");
  try {
    return await app.vault.create(path, intro);
  } catch (e) {
    if (/already exists/i.test(String((e as Error)?.message ?? e))) {
      const retry = app.vault.getAbstractFileByPath(path);
      if (retry instanceof TFile) return retry;
    }
    throw e;
  }
}

/**
 * Reads the role vocabulary: missing file = empty vocabulary, no error and no creation (creation only goes through ensureConfigFile)
 *
 * 读取角色词表：缺文件 = 空词表，不报错也不创建（创建只走 ensureConfigFile）
 */
export async function loadConfig(app: App): Promise<ConfigRoleEntry[]> {
  const file = app.vault.getAbstractFileByPath(configPath(app));
  if (!(file instanceof TFile)) return [];
  return parseConfigRoles(await app.vault.cachedRead(file));
}

// ---------- Document dialect detection ("keep the write-back dialect"): spelling parameters only affect automatic table/section creation ----------
// Default dialect when no spelling info exists = the dataFileLanguage setting
// ---------- 文档方言判定（「写回方言保持」）：拼写参数只影响自动建表/建分节 ----------
// 无拼写信息时的缺省方言 = dataFileLanguage 设置

/**
 * Ledger document dialect (the first table whose header contains 「工作项」, same convention as model scanLedgerTable):
 * the header text is the zh canonical value -> "zh"; matched via an en alias (different original spelling) -> "en";
 * no table -> undefined (no spelling info; callers take the default from the dataFileLanguage setting).
 * Dialect detection only, no duplicated parsing - the row test `/^\s*\|/` and normalization both reuse model's
 * convention (normalizeLedgerKey).
 *
 * 台账文档方言（首个含「工作项」表头的表格，与 model scanLedgerTable 同口径）：表头原文
 * 是 zh 规范值 → "zh"；经 en 别名命中（原文拼写不同）→ "en"；无表 → undefined（无拼写
 * 信息，调用方按 dataFileLanguage 设置取缺省）。只做方言判定不复制解析——行判定 `/^\s*\|/` 与
 * 归一化均复用 model 的口径（normalizeLedgerKey）。
 */
function ledgerDocDialect(lines: string[]): Dialect | undefined {
  for (const line of lines) {
    if (!/^\s*\|/.test(line)) continue;
    const cells = line.split("|");
    const idx = cells.findIndex((c) => normalizeLedgerKey(c) === LEDGER_TITLE_COL);
    if (idx < 0) continue;
    return cells[idx].trim() === LEDGER_TITLE_COL ? "zh" : "en";
  }
  return undefined;
}

/**
 * Vocabulary document dialect (the first vocabulary section heading, same convention as model scanRoleTable):
 * 「角色」 -> "zh", Roles (case-insensitive) -> "en", no section -> undefined. addRole and friends build tables
 * automatically with labels only when the header/section is missing - the section spelling is the authoritative
 * dialect signal.
 *
 * 词表文档方言（首个词表分节标题，与 model scanRoleTable 同口径）：「角色」→ "zh"、
 * Roles（不区分大小写）→ "en"、无分节 → undefined。addRole 等只在缺表头/缺分节时
 * 用 labels 自动建表——分节拼写即方言权威信号。
 */
function roleDocDialect(lines: string[]): Dialect | undefined {
  for (const line of lines) {
    const m = /^##\s+(.*)$/.exec(line);
    if (!m) continue;
    const sec = m[1].trim();
    if (sec === "角色") return "zh";
    if (sec.toLowerCase() === "roles") return "en";
  }
  return undefined;
}

/**
 * Dialect default folding (follows the dataFileLanguage setting):
 * with no spelling info (table-less creation), use the current data file name language - pass EN for en, nothing for
 * zh (the labels default to zh)
 *
 * 方言缺省折算（随 dataFileLanguage 设置）：
 * 无拼写信息（新建无表场景）按当前数据文件名语言，en 传 EN、zh 不传（labels 缺省即 zh） */
function docDialectOrDefault(dialect: Dialect | undefined): Dialect {
  return dialect ?? currentDataFileLanguage;
}

/**
 * Header spelling for upsertLedgerItem's 6th optional parameter (keep the write-back dialect): en document -> EN;
 * zh document -> pass nothing (the labels default to zh); no table (no spelling info) -> by the
 * dataFileLanguage setting. With a table present, labels participate in only two assembly surfaces - table-less
 * automatic creation and missing-column completion (ensureLedgerColumn's new header spelling) - existing header
 * cells are never touched
 *
 * upsertLedgerItem 第 6 可选参的表头拼写（写回方言保持）：en 文档 → EN；zh 文档 →
 * 不传（labels 缺省即 zh）；无表（无拼写信息）→ 按 dataFileLanguage 设置。有表时 labels
 * 只参与两处拼装面——无表自动建表、缺列补列（ensureLedgerColumn 新列表头拼写）
 * ——既有表头单元格一律不动 */
function ledgerLabelsFor(lines: string[]): LedgerHeaderLabels | undefined {
  return docDialectOrDefault(ledgerDocDialect(lines)) === "en"
    ? LEDGER_HEADER_LABELS_EN
    : undefined;
}

/**
 * Localized message for the first error-level ledger issue (null = no blocking issue)
 *
 * 第一条 error 级台账问题的本地化文案（null = 无阻断问题）
 */
function ledgerInvalidText(issues: LedgerIssue[]): string | null {
  const err = issues.find((i) => i.severity === "error");
  return err
    ? t("data.err.ledgerInvalid", { msg: ledgerIssueText(err) })
    : null;
}

/**
 * Config file write-back channel: vault.process + model vocabulary operations (addRole/removeRole/updateRoleDesc/
 * renameRoleInConfig called inside mutate), the same pattern as the ledger/weekly notes - the cache is immediately
 * consistent.
 * mutate's 2nd parameter = the document dialect's vocabulary header/section spelling (decided by roleDocDialect; with
 * no section, the dataFileLanguage setting): passing it through to addRole's automatic
 * table/section creation (4th optional parameter) yields "keep the write-back dialect"; row deletion and cell-level
 * write-back (removeRole/renameRoleInConfig/updateRoleDesc) involve no spelling.
 *
 * 配置文件写回通道：vault.process + model 词表操作（addRole/removeRole/updateRoleDesc/
 * renameRoleInConfig 在 mutate 里调用），与台账/周记同一模式——缓存即时一致。
 * mutate 第二参 = 文档方言的词表表头/分节拼写（roleDocDialect 判定，无分节按 dataFileLanguage
 * 设置）：addRole 自动建表/建分节时透传（第 4 可选参）即得
 * 「写回方言保持」；行删/单元格级写回（removeRole/renameRoleInConfig/updateRoleDesc）不涉及拼写。
 */
export async function processConfig(
  app: App,
  mutate: (lines: string[], roleLabels?: RoleTableLabels) => string[],
): Promise<void> {
  const file = await ensureConfigFile(app);
  await app.vault.process(file, (content) => {
    const lines = content.split(/\r?\n/);
    const roleLabels =
      docDialectOrDefault(roleDocDialect(lines)) === "en" ? ROLE_TABLE_LABELS_EN : undefined;
    return mutate(lines, roleLabels).join("\n");
  });
}

// ---------- Weekly note maintenance channel: bare heading shell cleanup + ledger-order sorting ----------
// ---------- 周记维护通道：裸标题壳清理 + 台账序排序 ----------

/**
 * Per-file write queue: a promise chain serialized per path (Map<path, Promise>), shared by the maintenance and
 * row-insertion channels - two concurrent process calls would read the same disk state and the later write would
 * clobber the earlier one (the family of interleaved writes/TOCTOU); once serialized, each task's read-modify-write
 * exclusively owns the file. Queue tasks complete read-modify-write via vault.process
 * (the same callback sees the latest disk state); a task must never enqueue the same path again (it would wait on
 * itself, deadlocking). A predecessor's failure does not break the chain (later tasks still run), and errors go only
 * to each task's own caller.
 *
 * 单文件写队列：按路径串行化的 promise 链（Map<path, Promise>），维护通道与补行通道
 * 共用——并发的两次 process 会读到同一磁盘态、后写覆盖前写（同族交错写/TOCTOU），
 * 串行化后每个任务的读-改-写独占该文件。队列内任务用 vault.process 完成读-改-写
 * （同一回调内拿到磁盘最新态）；任务内部不得再对同一路径入队（会自等死锁）。前任任务
 * 失败不断链（后续任务照跑），错误只传给各自调用方。
 */
const fileWriteQueues = new Map<string, Promise<unknown>>();

/**
 * Enqueues a per-file write task (returns the task's own promise; failures propagate up to the caller)
 *
 * 入队执行单文件写任务（返回任务自身的 promise，失败向上抛给调用方）
 */
function enqueueFileWrite<T>(path: string, task: () => Promise<T>): Promise<T> {
  const prev = fileWriteQueues.get(path) ?? Promise.resolve();
  // Keep running even when the predecessor failed - one bad task never poisons the whole chain
  // 前任失败也继续跑——一个坏任务不毒化整条链
  const run = prev.then(task, task);
  const tail = run.then(
    () => undefined,
    () => undefined,
  );
  fileWriteQueues.set(path, tail);
  // Deregister after the tail settles (only if it is still the tail - a new task may have chained on meanwhile), keeping the Map from growing unboundedly with file count
  // 队尾结算后摘除登记（仅当仍是自己的尾巴——期间可能有新任务接上），Map 不随文件数无界增长
  void tail.then(() => {
    if (fileWriteQueues.get(path) === tail) fileWriteQueues.delete(path);
  });
  return run;
}

/**
 * The weekly-note maintenance three switches: main.ts syncs them in via
 * setJournalMaintenanceOptions when loading settings and on settings-tab flips (the same data-layer config entry
 * pattern as setScopeDir - data.ts never imports main.ts's settings object back).
 *
 * 周记维护三开关：main.ts 在载入设置与设置页翻转时经
 * setJournalMaintenanceOptions 同步进来（与 setScopeDir 同款数据层配置入口——data.ts
 * 不反向 import main.ts 的设置对象）。
 */
export interface JournalMaintenanceOptions {
  /**
   * Master switch: off = opening/jumping in runs no maintenance pass (the explicit cleanup command is unaffected)
   *
   * 总开关：关闭 = 打开/跳入不跑维护 pass（显式清理命令不受影响）
   */
  master: boolean;
  /**
   * Shell-cleanup sub-switch: bare heading shell cleanup (past days only - the current day is exempt, SHELL_EXEMPT_DAYS)
   *
   * 清壳子开关：裸标题壳清理（只清既往日——当日豁免，SHELL_EXEMPT_DAYS）
   */
  shellCleanup: boolean;
  /**
   * Sort sub-switch: on open, reorder work-item blocks by ledger order
   *
   * 排序子开关：打开时按台账序重排工作项块
   */
  sortOnOpen: boolean;
}

const maintenanceOptions: JournalMaintenanceOptions = {
  master: true,
  shellCleanup: true,
  sortOnOpen: true,
};

/**
 * Syncs the maintenance three switches (partial update: only the provided keys; called when loading settings and on settings-tab flips)
 *
 * 同步维护三开关（部分更新：只覆盖给出的键；载入设置与设置页翻转时调用）
 */
export function setJournalMaintenanceOptions(o: Partial<JournalMaintenanceOptions>): void {
  if (o.master !== undefined) maintenanceOptions.master = !!o.master;
  if (o.shellCleanup !== undefined) maintenanceOptions.shellCleanup = !!o.shellCleanup;
  if (o.sortOnOpen !== undefined) maintenanceOptions.sortOnOpen = !!o.sortOnOpen;
}

/**
 * Weekly note file check (shared by the maintenance channel, the debounce trigger, and the explicit cleanup channel, the same convention as editorDecor's decorations/commands, implemented in
 * logic): in scope (isPathInScope) + file name stem matches `^\d{8}-\d{8}$` (parseWeekFileName recognizes weekly
 * notes; look-alikes with invalid dates are rejected too).
 *
 * 周记文件校验（维护通道、防抖触发、显式清理通道共用，与 editorDecor 装饰/命令同一口径，写在逻辑里）：
 * 作用域内（isPathInScope）+ 文件名主干 `^\d{8}-\d{8}$`（parseWeekFileName 认周记，
 * 形似但日期非法一并拒绝）。
 */
export function isScopedWeekNotePath(path: string): boolean {
  return isPathInScope(path, scopeDir()) && parseWeekFileName(weekNoteStem(path)) !== null;
}

/**
 * Local today in YYYYMMDD compact form (findBareShells's today convention)
 *
 * 本地今天 YYYYMMDD 紧凑式（findBareShells 的 today 口径）
 */
function todayCompact(): string {
  return todayString().replace(/-/g, "");
}

/**
 * ledgerOrder supply: an array of full-path pathKeys in ledger document order (the sort basis for
 * sortDaySection / upsertDayEntry, shared by maintenance sorting and row insertion). Reuses the existing ledger load/parse
 * channel (parseLedger - ledger row order = Gantt row order, the symmetry established). Missing/empty ledger ->
 * empty array: sorting all orphans is stable = no movement; row insertion places orphans at the group tail
 * ("orphans last", matching the existing append behavior).
 *
 * ledgerOrder 供给：台账文档序的工作项全路径 pathKey 数组（sortDaySection /
 * upsertDayEntry 的排序基准，供维护排序与补行插位共用）。复用既有台账加载/解析
 * 通道（parseLedger——台账行序即甘特行序，已建立对称）。台账缺文件/为空 → 空数组：
 * 排序全孤儿稳定 = 无位移；补行按"孤儿殿后"插组尾（与既有追加行为同点）。
 */
export async function ledgerOrderKeys(app: App): Promise<string[]> {
  const file = app.vault.getAbstractFileByPath(ledgerPath(app));
  if (!(file instanceof TFile)) return [];
  const items = parseLedger(file.path, await app.vault.read(file));
  return items.map((i) => pathKey(i.parentPath.concat(i.title)));
}

/**
 * Row-insertion shell grace (the implementation-level fallback for the invariant "the deletion
 * moment must not be the row insertion itself"): the current-day exemption protects only today, not "backfilling past
 * days via a Gantt click" - if a freshly backfilled past-day bare shell were deleted immediately by the pass right
 * after (maintenance on the jump chain, the debounce trigger), a "click -> create shell -> delete shell" jitter loop
 * would form. When an insertion lands a shell, register (file -> day); during the grace window that day's shell-cleanup
 * ranges are skipped wholesale; the registration expires automatically (the next natural pass cleans as usual).
 * Affects shell cleanup only - sorting has no deletion semantics and is unconstrained. The constant is centralized for
 * tuning; the explicit cleanup command uses the same convention (same source, same rules, never two sets of behavior).
 *
 * 补行落壳宽限（"删除时机不能是补行本身"这一不变量的实现级兜底）：
 * 当日豁免只保护今天，管不到"甘特点击补记既往日"——刚补出的既往日裸壳若被紧随其后的
 * pass（跳转链上的维护、防抖触发）立即删除，会形成"点击→建壳→删壳"抖动循环。
 * 补行落壳时登记 (文件 → 日)，宽限期内该日的清壳区间整体跳过；过期自动失效（下一次
 * 自然 pass 照清）。只影响清壳——排序无删除语义不受限。常量集中可调；显式清理命令
 * 同口径（同源同规则，不留两套行为）。
 */
const JOURNAL_SHELL_GRACE_MS = 60_000;
const recentUpsertDays = new Map<string, Map<number, number>>();

/**
 * Row-insertion shell registration: called when a combined write actually adds heading rows (protects the target day from immediate shell cleanup by the next pass)
 *
 * 补行落壳登记：组合写实际新增标题行时调用（保护目标日免遭紧随 pass 立即清壳）
 */
function markShellGrace(path: string, day: number): void {
  let byDay = recentUpsertDays.get(path);
  if (!byDay) {
    byDay = new Map<number, number>();
    recentUpsertDays.set(path, byDay);
  }
  byDay.set(day, Date.now());
}

/**
 * The set of days currently in the row-insertion grace window (expired entries are pruned along the way)
 *
 * 当前处于补行宽限期的日集合（过期条目顺手摘除）
 */
function shellGraceDays(path: string): Set<number> {
  const out = new Set<number>();
  const byDay = recentUpsertDays.get(path);
  if (!byDay) return out;
  const now = Date.now();
  for (const [day, ts] of byDay) {
    if (now - ts < JOURNAL_SHELL_GRACE_MS) out.add(day);
    else byDay.delete(day);
  }
  return out;
}

/**
 * Filters shell-cleanup ranges by row-insertion grace days (findBareShells's ranges all fall inside some day-section
 * span - only non-exempt days are scanned). Bare shells inside grace days are not deleted this round, left to the next
 * natural pass; other days are pruned as usual.
 *
 * 清壳区间按补行宽限日过滤（findBareShells 的区间都落在某日小节 span 内——只扫非豁免日）。
 * 宽限日内的裸壳本轮暂不删，留给下一次自然 pass；其余日照常整枝。
 */
function dropGraceRanges(
  lines: string[],
  monday: number,
  ranges: ShellRemovalRange[],
  graceDays: Set<number>,
): ShellRemovalRange[] {
  if (!ranges.length || !graceDays.size) return ranges;
  const secs = scanJournalDaySections(lines, monday);
  return ranges.filter((r) => {
    const sec = secs.find((s) => r.start >= s.dayLine && r.start < s.dayEnd);
    return !(sec !== undefined && graceDays.has(sec.day));
  });
}

/**
 * Counts work-item heading rows inside the ranges (a range holds only shell heading rows + the blank lines under them - i.e. the number of shells actually deleted, including recursive pruning)
 *
 * 区间内工作项标题行计数（区间只含壳标题行 + 名下空行——即实际删除的壳数，含递归整枝）
 */
function countShellHeadings(lines: string[], ranges: ShellRemovalRange[]): number {
  let n = 0;
  for (const r of ranges) {
    for (let i = r.start; i < r.end && i < lines.length; i++) {
      if (/^#{3,6}\s/.test(lines[i])) n++;
    }
  }
  return n;
}

/**
 * Maintenance pass computation kernel: executes per the switch combination - shell cleanup on = findBareShells
 * (past days only, today = local today) + drop row-insertion grace ranges + applyShellCleanup (recursive pruning
 * deletes in one round); sort on = first order day sections chronologically (contiguous day sections only), then
 * rescan and call sortDaySection per deduplicated day (multiple sections of one day: only the first is touched - the
 * same convention as row-insertion positioning; day content stays with its day, prose stays pinned, orphans-last is
 * stable). Pure line transformation: with no change, lines is the same reference as the input (byte-identical).
 *
 * 维护 pass 计算内核：按开关组合执行——清壳开 = findBareShells（只清既往日，
 * today = 本地今天）+ 剔除补行宽限区间 + applyShellCleanup（递归整枝一次删）；排序开 =
 * 先按日期重排日小节（仅连续日小节），再扫一次（行号以清壳后为准），对每个去重日调 sortDaySection
 * （同日多小节只动第一个——与补行定位同口径；日内容随日移动、随笔钉原位、孤儿殿后稳定）。纯行变换，
 * 无变化时 lines 与输入同引用（字节级不动）。
 */
function computeMaintenance(
  lines: string[],
  monday: number,
  ledgerOrder: string[],
  shellOn: boolean,
  sortOn: boolean,
  graceDays: Set<number>,
): { lines: string[]; cleaned: boolean; sorted: boolean; removedShellCount: number } {
  let out = lines;
  let cleaned = false;
  let sorted = false;
  let removedShellCount = 0;
  if (shellOn) {
    const shells = findBareShells(out, monday, todayCompact());
    const kept = dropGraceRanges(out, monday, shells.ranges, graceDays);
    if (kept.length) {
      removedShellCount = countShellHeadings(out, kept);
      out = applyShellCleanup(out, kept).lines;
      cleaned = true;
    }
  }
  if (sortOn) {
    // Day sections first: chronological order before the per-day ledger-order sort.
    // 先排日小节：按日期归位，再按台账序排每个日小节内的工作项。
    const dayOrder = sortDayHeadings(out, monday);
    if (dayOrder.changed) {
      out = dayOrder.lines;
      sorted = true;
    }
    const seen = new Set<number>();
    for (const sec of scanJournalDaySections(out, monday)) {
      // Deduplicated day (with multiple sections of one day, sortDaySection touches only the first)
      // 去重日（同日多小节 sortDaySection 只动第一个）
      if (seen.has(sec.day)) continue;
      seen.add(sec.day);
      const r = sortDaySection(out, monday, sec.day, ledgerOrder);
      if (r.changed) {
        out = r.lines;
        sorted = true;
      }
    }
  }
  return { lines: out, cleaned, sorted, removedShellCount };
}

/**
 * Maintenance pass result (when changed = false, the caller falls back to zero write-back)
 *
 * 维护 pass 产出（changed = false 时调用方零写回兜底）
 */
export interface JournalMaintenanceResult {
  /**
   * Whether this pass produced any change (shell cleanup or sorting)
   *
   * 本次 pass 是否产生任何变化（清壳或排序）
   */
  changed: boolean;
  /**
   * Whether shell cleanup produced a change
   *
   * 清壳是否产生变化
   */
  cleaned: boolean;
  /**
   * Whether sorting produced a change
   *
   * 排序是否产生变化
   */
  sorted: boolean;
  /**
   * Number of deleted shell headings (all shells within the pruned trees, including recursively merged parent/mid levels; grace-skipped ones excluded)
   *
   * 删除的壳标题数（整枝内全部壳，含递归并入的父/中间层；宽限跳过的不计）
   */
  removedShellCount: number;
}

/**
 * Maintenance channel: runs one maintenance pass over in-scope weekly notes (enters the per-file write queue, serialized
 * against the row-insertion channel to prevent interleaving).
 * Check failure (out of scope / not a weekly-note file name) or the master switch off -> null (zero reads/writes, the
 * caller short-circuits); switches all off or no change -> zero write-back (no vault.process call, no mtime touch -
 * repeated activation of the same file relies on this idempotence); write-back only on change, recomputed once against
 * the latest disk state inside the vault.process callback (guards against the file changing externally between the
 * precheck read and the write - the same two-phase pattern as ledgerReorder).
 *
 * 维护通道：对作用域内周记跑一个维护 pass（进单文件写队列，与补行通道串行防交错）。
 * 校验不过（非作用域内 / 非周记文件名）或总开关关闭 → null（零读写，调用方短路）；
 * 开关全关或无变化 → 零写回（不调 vault.process，不 touch mtime——同一文件重复激活靠
 * 此幂等兜底）；有变化才写回，写回在 vault.process 回调内对磁盘最新态重算一次
 * （防预检读与写入之间文件被外部改动——ledgerReorder 同款两段式）。
 */
export async function runJournalMaintenance(
  app: App,
  path: string,
): Promise<JournalMaintenanceResult | null> {
  if (!isScopedWeekNotePath(path)) return null;
  if (!maintenanceOptions.master) return null;
  const week = parseWeekFileName(weekNoteStem(path));
  const file = app.vault.getAbstractFileByPath(path);
  // The check has passed; defensive fallback
  // 校验已过，防御性兜底
  if (!week || !(file instanceof TFile)) return null;
  const monday = week[0];
  return enqueueFileWrite(path, async (): Promise<JournalMaintenanceResult> => {
    const shellOn = maintenanceOptions.shellCleanup;
    const sortOn = maintenanceOptions.sortOnOpen;
    const noop: JournalMaintenanceResult = {
      changed: false,
      cleaned: false,
      sorted: false,
      removedShellCount: 0,
    };
    // All switches off = zero write-back
    // 开关全关 = 零写回
    if (!shellOn && !sortOn) return noop;
    const graceDays = shellGraceDays(path);
    const ledgerOrder = await ledgerOrderKeys(app);
    const before = (await app.vault.read(file)).split(/\r?\n/);
    const preview = computeMaintenance(before, monday, ledgerOrder, shellOn, sortOn, graceDays);
    // No change = zero write-back (the idempotence anchor)
    // 无变化 = 零写回（幂等定点）
    if (!preview.cleaned && !preview.sorted) return noop;
    const result: JournalMaintenanceResult = { ...noop };
    await app.vault.process(file, (content) => {
      const fresh = computeMaintenance(
        content.split(/\r?\n/),
        monday,
        ledgerOrder,
        shellOn,
        sortOn,
        graceDays,
      );
      result.changed = fresh.cleaned || fresh.sorted;
      result.cleaned = fresh.cleaned;
      result.sorted = fresh.sorted;
      result.removedShellCount = fresh.removedShellCount;
      return result.changed ? fresh.lines.join("\n") : content;
    });
    return result;
  });
}

/**
 * Explicit cleanup channel: shell cleanup only - the exemption rules exactly match the automatic
 * pass (same-source findBareShells + the same row-insertion grace), but it is unconstrained by the three switches
 * (an explicit call IS explicit intent). Silent:
 * no popup even when 0 items are deleted (Notices belong only to the caller's failure paths). Returns the number of
 * deleted shell headings.
 *
 * 显式清理通道：只做清壳——豁免口径与自动 pass 完全一致（同源
 * findBareShells + 同款补行宽限），但不受三开关约束（显式调用即明确意图）。静默：
 * 删除 0 项也不弹（Notice 只归调用方的失败路径）。返回删除的壳标题数。
 */
export async function cleanupJournalShells(app: App, path: string): Promise<number> {
  if (!isScopedWeekNotePath(path)) return 0;
  const week = parseWeekFileName(weekNoteStem(path));
  const file = app.vault.getAbstractFileByPath(path);
  if (!week || !(file instanceof TFile)) return 0;
  const monday = week[0];
  return enqueueFileWrite(path, async (): Promise<number> => {
    const graceDays = shellGraceDays(path);
    const before = (await app.vault.read(file)).split(/\r?\n/);
    const shells = findBareShells(before, monday, todayCompact());
    const kept = dropGraceRanges(before, monday, shells.ranges, graceDays);
    // Nothing deletable (or everything is inside the row-insertion grace window) = zero write-back
    // 无可删（或全在补行宽限期内）= 零写回
    if (!kept.length) return 0;
    let removed = 0;
    await app.vault.process(file, (content) => {
      const lines = content.split(/\r?\n/);
      const fresh = findBareShells(lines, monday, todayCompact());
      const keptFresh = dropGraceRanges(lines, monday, fresh.ranges, graceDays);
      if (!keptFresh.length) return content;
      removed = countShellHeadings(lines, keptFresh);
      return applyShellCleanup(lines, keptFresh).lines.join("\n");
    });
    return removed;
  });
}

/**
 * Line-array equality (length + per-line; no join comparison - prevents CRLF being normalized by join("\n") into a false change)
 *
 * 行数组全等（长度 + 逐行；不用 join 比较——防 CRLF 被 join("\n") 归一出假变化）
 */
function linesEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Combined-write kernel (shared by Gantt clicks / jump-to-today's-section): a single vault.process completes
 * "maintenance (per the three switches) -> row insertion (upsertDayEntry with ledger-order positioning)
 * -> cursor computation"; the cursor's three-rule coordinates are taken on the final post-maintenance text (reorder
 * first, compute the cursor second). Enters the per-file write queue (serialized against the maintenance channel to
 * prevent interleaving). No line change = zero write-back (the target already exists and maintenance has nothing to
 * do - rules 2/3 change zero lines, the cursor is still returned); write-back only on change, with the cursor taken
 * from the final text inside the write-back callback. When insertion actually adds heading rows, register the
 * row-insertion grace (prevents shell-cleanup jitter from the next pass, see markShellGrace).
 *
 * 组合写内核（甘特点击 / 跳到今天小节共用）：单次 vault.process 完成
 * "维护（按三开关）→ 补行（upsertDayEntry 带台账序插位）→ 算光标"，
 * 光标三规则坐标在维护后的最终文本上取得（先重排后算光标）。进单文件写队列
 * （与维护通道串行防交错）。无行变化 = 零写回（目标已存在且维护无事可做——规则②/③
 * 零行变更，光标照常返回）；有变化才写回，光标取写回回调内最终文本的坐标。补行实际
 * 新增标题行时登记补行宽限（防紧随 pass 清壳抖动，见 markShellGrace）。
 */
async function combinedDayEntryWrite(
  app: App,
  file: TFile,
  monday: number,
  day: number,
  itemPath: string[],
  contentLine?: string,
): Promise<SectionRef> {
  return enqueueFileWrite(file.path, async (): Promise<SectionRef> => {
    const graceDays = shellGraceDays(file.path);
    const ledgerOrder = await ledgerOrderKeys(app);
    const run = (
      lines: string[],
    ): { lines: string[]; cursorLine: number; cursorCh: number; addedLines: number } => {
      let out = lines;
      if (maintenanceOptions.master) {
        const m = computeMaintenance(
          out,
          monday,
          ledgerOrder,
          maintenanceOptions.shellCleanup,
          maintenanceOptions.sortOnOpen,
          graceDays,
        );
        if (m.cleaned || m.sorted) out = m.lines;
      }
      // New day headings follow the current UI locale: zh passes nothing = the default zh form (full-width
      // parentheses + the Chinese weekday), en passes the EN weekday word form; existing headings are located via
      // resolveDayHeading's dual recognition and preserved as-is (maintenance/sorting never touch existing rows)
      // 新建日标题随当前 UI locale：zh 不传 = 缺省 zh 形态（全角括号 + 中文星期），en 传 EN
      // 星期词形；既有标题经 resolveDayHeading 双认定位、原样保留（维护/排序不动既有行）
      const r = upsertDayEntry(
        out,
        monday,
        day,
        itemPath,
        ledgerOrder,
        getLocale() === "en" ? "en" : undefined,
      );
      let outLines = r.lines;
      let cursorLine = r.cursorLine;
      let cursorCh = r.cursorCh;
      let addedLines = outLines.length - out.length;
      // Optional content write (status markers from the Gantt row action): insert directly after
      // the cursor line (target heading / its last content line), dedupe and empty-bullet replace
      // per insertContentLineAfter. Heading insertion alone keeps the original behavior.
      // 可选内容行写入（甘特行操作的状态标记）：插在光标行之后（目标标题 / 其最后一条
      // 内容行），去重与空列表项替换由 insertContentLineAfter 负责；只补标题时保持原行为。
      if (contentLine) {
        const inserted = insertContentLineAfter(outLines, cursorLine, contentLine);
        if (inserted) {
          addedLines += inserted.lines.length - outLines.length;
          outLines = inserted.lines;
          cursorLine = inserted.line;
          cursorCh = (outLines[cursorLine] ?? contentLine).length;
        }
      }
      return { lines: outLines, cursorLine, cursorCh, addedLines };
    };
    const beforeLines = (await app.vault.read(file)).split(/\r?\n/);
    const preview = run(beforeLines);
    let cursor = { line: preview.cursorLine, ch: preview.cursorCh };
    if (!linesEqual(preview.lines, beforeLines)) {
      // Changed: recompute against the latest disk state inside vault.process (read-modify-write in the same callback); the cursor takes the final text's coordinates
      // 有变化：vault.process 内对磁盘最新态重算（读-改-写同一回调），光标取最终文本坐标
      await app.vault.process(file, (content) => {
        const freshLines = content.split(/\r?\n/);
        const fresh = run(freshLines);
        // Insertion landed a shell: register it
        // 补行落壳登记
        if (fresh.addedLines > 0) markShellGrace(file.path, day);
        cursor = { line: fresh.cursorLine, ch: fresh.cursorCh };
        return linesEqual(fresh.lines, freshLines) ? content : fresh.lines.join("\n");
      });
    }
    return { path: file.path, line: cursor.line, ch: cursor.ch };
  });
}

/**
 * Relocates the jump target line after maintenance (eliminating the "compute the line number first, reorder
 * second" race): prefer the undrifted fast path (same line number, same text); otherwise search by the anchor (the
 * line's pre-maintenance text) - first the day section the anchor belonged to (sorting never moves blocks across days),
 * then fall back to the first matching line in the whole file (with same-name headings, the first match wins); if the
 * anchor was deleted by shell cleanup (it was a bare shell) -> land on the original day section's heading line; if even
 * the section is gone -> clamp to the original line number.
 *
 * 维护后重定位跳转目标行（杜绝"先算行号后重排"竞态）：优先未漂移快路径（同行号
 * 同文本）；否则按锚点（维护前该行原文）查找——先锚点原所属日小节（排序不跨日搬块），
 * 再退全文首个同文行（同名标题命中首个）；锚点已被清壳删除（本身是裸壳）→ 落到
 * 原日小节标题行；连小节都不在了 → 原行号夹紧兜底。
 */
function relocateJumpLine(
  preLines: string[],
  postLines: string[],
  monday: number,
  anchorLine: number,
  anchor: string | null,
): number {
  const clampTo = (ls: string[], n: number): number =>
    Math.min(Math.max(n, 0), Math.max(0, ls.length - 1));
  if (anchor === null) return clampTo(postLines, anchorLine);
  if (postLines[clampTo(postLines, anchorLine)] === anchor) return clampTo(postLines, anchorLine);
  const preSec = scanJournalDaySections(preLines, monday).find(
    (s) => anchorLine >= s.dayLine && anchorLine < s.dayEnd,
  );
  const postSecs = scanJournalDaySections(postLines, monday);
  const postSec = preSec ? postSecs.find((s) => s.day === preSec.day) : undefined;
  const scopes: Array<[number, number]> = [];
  if (postSec) scopes.push([postSec.dayLine, postSec.dayEnd]);
  scopes.push([0, postLines.length]);
  for (const [from, to] of scopes) {
    for (let i = from; i < to && i < postLines.length; i++) {
      if (postLines[i] === anchor) return i;
    }
  }
  return postSec ? postSec.dayLine : clampTo(postLines, anchorLine);
}

export interface PrismLogData {
  items: LedgerItem[];
  days: JournalDay[];
}

/**
 * One-shot read: ledger work items + all weekly notes' logs (shared by the three views)
 *
 * 一次读齐：台账工作项 + 全部周记的日志（三视图共用）
 */
export async function readWorld(app: App): Promise<PrismLogData> {
  const ledgerFile = app.vault.getAbstractFileByPath(ledgerPath(app));
  const items =
    ledgerFile instanceof TFile
      ? parseLedger(ledgerFile.path, await app.vault.cachedRead(ledgerFile))
      : [];
  const keys = new Set(items.map((i) => pathKey(i.parentPath.concat(i.title))));
  const days: JournalDay[] = [];
  for (const { file, key, monday } of listWeekNotes(app)) {
    days.push(...parseJournalWeek(file.path, key, monday, await app.vault.cachedRead(file), keys));
  }
  return { items, days };
}

/**
 * Gantt rows: the work-item tree after merging the ledger ∪ journal (the Gantt view's data source).
 * Work hours are attached here: each row gets its per-day hours, with child hours rolled up into
 * their parents level by level (see model.attachWorkHours).
 *
 * 甘特行：台账 ∪ 日志合并后的工作项树（甘特图视图的数据源）。
 * 工时在此挂上：每行带按天工时，子项工时逐级汇总进父项（见 model.attachWorkHours）。
 */
export async function readGanttRows(app: App): Promise<GanttRow[]> {
  const { items, days } = await readWorld(app);
  const rows = mergeLedgerJournal(items, days, parseDay(todayString()));
  return attachWorkHours(rows, days);
}

export interface SectionRef {
  /**
   * File path relative to the vault
   *
   * 文件 vault 相对路径
   */
  path: string;
  /**
   * Cursor target line number (0-based)
   *
   * 光标目标行号（0 基）
   */
  line: number;
  /**
   * Cursor column (0-based)
   *
   * 光标列（0 基）
   */
  ch: number;
}

/**
 * Ensures a weekly note contains "a day + the ancestor-chain work-item headings" (clicking a Gantt cell -> headings
 * are backfilled automatically; after Enter the user types directly in their preferred syntax). No content rows are
 * pre-written; the cursor lands by the unified three rules (end of the target heading line / end of the content line;
 * see model.upsertDayEntry).
 * Combined write: within one vault.process, run the maintenance pass first (per the three switches), then insert rows -
 * insertion takes its ledger-order position, and the cursor's three rules land on the final post-maintenance text
 * (reorder first, then compute the cursor); the single read-modify-write enters the per-file write queue (shared with
 * the maintenance channel, preventing interleaved writes); no line change = zero write-back.
 *
 * 确保某周周记中存在"某日 + 祖先链工作项标题"（甘特图点击某行某列 → 自动补标题，
 * 用户回车后自选语法直接打字）。不预写内容行；
 * 光标按统一三规则落位（目标标题行末 / 内容行末；见 model.upsertDayEntry）。
 * 组合写：同一 vault.process 内先跑维护 pass（按三开关）再补行——补行
 * 即插台账序位，光标三规则在维护后的最终文本上落位（先重排后算光标）；单次
 * 读-改-写进单文件写队列（与维护通道共用，防交错写），无行变化 = 零写回。
 */
export async function ensureDayEntry(
  app: App,
  monday: number,
  day: number,
  itemPath: string[],
): Promise<SectionRef> {
  const file = await ensureWeekFile(app, monday);
  return combinedDayEntryWrite(app, file, monday, day, itemPath);
}

/**
 * Appends one content line under the target work item in the given day's weekly note (used by the
 * Gantt row action to write `完成` / `重开`). Ensures the day + ancestor-chain headings first via the
 * same combined-write kernel as ensureDayEntry; duplicate text at the cursor line is a no-op and an
 * empty list bullet is replaced. Returns the line reference of the content line.
 *
 * 在指定日期的周记中，向目标工作项下追加一条内容行（甘特行操作用来写 `完成` / `重开`）。
 * 与 ensureDayEntry 共用同一组合写内核：先确保日 + 祖先链标题；光标行同文去重、
 * 空列表项替换。返回内容行的行引用。
 */
export async function appendDayEntryLine(
  app: App,
  monday: number,
  day: number,
  itemPath: string[],
  contentLine: string,
): Promise<SectionRef> {
  const file = await ensureWeekFile(app, monday);
  return combinedDayEntryWrite(app, file, monday, day, itemPath, contentLine);
}

/**
 * "jump to today's section": ensures this week's weekly note and today's day heading exist (headings only, never
 * content rows: no rows are pre-inserted and Enter is never pressed on the user's behalf); returns the cursor = end of
 * the day heading line (the degenerate case of rule 1).
 * Combined write: the maintenance pass (per the three switches) and ensuring the day heading complete within one
 * vault.process, the cursor taken on the final post-maintenance text (path = [] uses upsertDayEntry's jump-to-today
 * convention).
 * Flash dispatch belongs to the caller (main.ts command callbacks) - this layer does not import editorDecor (cycle
 * prevention).
 *
 * 「跳到今天小节」：确保本周周记与今日日标题存在（只补标题，永不补内容行——
 * 不预插行、不代回车），返回光标 = 日标题行末（规则①的退化情形）。
 * 组合写：维护 pass（按三开关）与确保日标题同一 vault.process 内完成，
 * 光标在维护后最终文本上取得（path = [] 走 upsertDayEntry 的跳到今天专用口径）。
 * 闪光派发由调用方（main.ts 命令回调）做——本层不 import editorDecor（防环）。
 */
export async function openTodaySection(app: App): Promise<SectionRef> {
  const today = parseDay(todayString());
  const monday = weekStartDay(today);
  const file = await ensureWeekFile(app, monday);
  return combinedDayEntryWrite(app, file, monday, today, []);
}

export interface LedgerEntryInput {
  /**
   * Parent path (empty = top level); for locating only, never written to the ledger
   *
   * 父项路径（空 = 顶级）；仅用于定位，不写入台账
   */
  parentPath: string[];
  title: string;
  project?: string;
  roles?: string[];
  type?: string;
  /** YYYY-MM-DD */
  /** YYYY-MM-DD（日期格式） */
  planStart?: string;
  /** YYYY-MM-DD */
  /** YYYY-MM-DD（日期格式） */
  planEnd?: string;
}

function toLedgerFields(f: LedgerEntryInput): LedgerFields {
  return {
    project: f.project || undefined,
    roles: f.roles ?? [],
    type: f.type || undefined,
    planStartDay: f.planStart ? parseDay(f.planStart) : undefined,
    planEndDay: f.planEnd ? parseDay(f.planEnd) : undefined,
  };
}

/**
 * Creates a ledger work item (duplicate names within the same parent error out; the parent must exist); returns the
 * heading line number. Duplicate/parent-existence validation runs inside the process callback against fresh lines
 * (process already re-splits lines, so no extra cost), so concurrent writes in the read-modify-write window cannot
 * bypass it (TOCTOU); on validation failure the callback returns the original content and sets a flag, and the outer
 * layer throws.
 *
 * 新建台账工作项（同父项内重名报错、父项必须存在）；返回标题行号。
 * 重名/父项存在性校验在 process 回调内对新鲜行执行（process 内已重切行，无额外成本），
 * 读改写窗口内的并发写入无法绕过校验（TOCTOU）；
 * 校验失败在回调内返回原内容并置标志，外层抛错。
 */
export async function ledgerCreate(app: App, f: LedgerEntryInput): Promise<SectionRef> {
  const file = await ensureLedgerFile(app);
  let headingLine = 0;
  // validation failure message (empty string = pass; an object shell sidesteps TS closure narrowing)
  // 校验失败信息（空串 = 通过；对象壳规避 TS 闭包收窄）
  const failure = { message: "" };
  await app.vault.process(file, (content) => {
    const lines = content.split(/\r?\n/);
    if (f.parentPath.length) {
      const parent = f.parentPath[f.parentPath.length - 1];
      if (findLedgerItem(lines, f.parentPath.slice(0, -1), parent) < 0) {
        failure.message = t("data.err.parentNotFound", { path: f.parentPath.join(" / ") });
        return content;
      }
    }
    if (findLedgerItem(lines, f.parentPath, f.title) >= 0) {
      const where = f.parentPath.length
        ? t("data.err.whereUnder", { path: f.parentPath.join(" / ") })
        : t("data.err.whereInLedger");
      failure.message = t("data.err.duplicate", { where, title: f.title });
      return content;
    }
    // Keep the write-back dialect: en documents pass the EN header spelling (only the table-less automatic-creation branch uses it in assembly)
    // 写回方言保持：en 文档传 EN 表头拼写（仅无表自动建表分支参与拼装）
    const r = upsertLedgerItem(
      lines,
      f.parentPath,
      f.title,
      toLedgerFields(f),
      undefined,
      ledgerLabelsFor(lines),
    );
    const invalid = ledgerInvalidText(r.issues);
    if (invalid) {
      failure.message = invalid;
      return content;
    }
    headingLine = r.headingLine;
    return r.lines.join("\n");
  });
  if (failure.message) throw new Error(failure.message);
  // Force-reload open ledger editors after the write lands
  // 写通道落盘后强制重载已开的台账编辑器
  await refreshFileEditors(app, ledgerPath(app));
  return { path: file.path, line: headingLine, ch: 0 };
}

/**
 * Updates a ledger work item (surgical: only changed cells are touched; child rows and the reserved area are
 * untouched); when the title changes: rename in the ledger + synchronously replace "same-name heading rows under the
 * same parent-chain path" across all weekly notes (matched by path).
 * Existence/duplicate validation + upsert both run inside the ledger process callback against fresh lines (the same
 * pattern as ledgerCreate), so concurrent writes inside the read-modify-write window cannot bypass it (TOCTOU); on
 * validation failure the original content is returned with a flag set and the outer layer throws (the weekly notes are
 * then completely untouched); hence the ledger is written first and the weekly notes second.
 * The weekly-note rename linkage transforms each file's own fresh content inside its process callback (the same
 * pattern as ledgerReorder's "re-validate inside process"), so fresh edits inside the read-modify-write window are
 * never overwritten by a stale precomputed full text (lost updates); when count=0 the content is returned as-is (no
 * hit, no rewrite - this also keeps join("\n") from silently normalizing line endings).
 *
 * 更新台账工作项（外科手术式只改有变化的单元格、子项行与保留区不动）；标题变化时：
 * 台账改名 + 全库周记中"同父链路径下的同名标题行"同步替换（按路径匹配）。
 * 存在性/重名校验 + upsert 都在台账 process 回调内对新鲜行执行（与 ledgerCreate 同款
 * 模式），读改写窗口内的并发写入无法绕过校验（TOCTOU）；校验失败返回原内容并置标志、
 * 外层抛错（此时周记完全未动）；因此先写台账、后写周记。
 * 周记改名联动对每个文件各自在 process 回调内对其新鲜内容做变换（与 ledgerReorder 的
 * "process 内再校验"同款模式），读改写窗口内的新鲜编辑不会被过期的预计算全文覆盖
 * （丢更新）；count=0 时原样返回（无命中不改写——也不让 join("\n") 偷偷归一换行符）。
 */
export async function ledgerUpdate(
  app: App,
  fromPath: string[],
  f: LedgerEntryInput,
): Promise<SectionRef> {
  const file = await ensureLedgerFile(app);
  const fromTitle = fromPath[fromPath.length - 1];
  const parentPath = fromPath.slice(0, -1);
  const renamed = !!f.title && f.title !== fromTitle;
  let headingLine = 0;
  // validation failure message (empty string = pass; an object shell sidesteps TS closure narrowing)
  // 校验失败信息（空串 = 通过；对象壳规避 TS 闭包收窄）
  const failure = { message: "" };
  await app.vault.process(file, (content) => {
    const lines = content.split(/\r?\n/);
    if (findLedgerItem(lines, parentPath, fromTitle) < 0) {
      failure.message = t("data.err.itemNotFound", { path: fromPath.join(" / ") });
      return content;
    }
    if (renamed && findLedgerItem(lines, parentPath, f.title) >= 0) {
      const where = parentPath.length
        ? t("data.err.whereUnder", { path: parentPath.join(" / ") })
        : t("data.err.whereInLedger");
      failure.message = t("data.err.duplicate", { where, title: f.title });
      return content;
    }
    const r = upsertLedgerItem(
      lines,
      parentPath,
      fromTitle,
      toLedgerFields(f),
      renamed ? f.title : undefined,
      // Keep the write-back dialect, same as ledgerCreate
      // 写回方言保持，同 ledgerCreate
      ledgerLabelsFor(lines),
    );
    const invalid = ledgerInvalidText(r.issues);
    if (invalid) {
      failure.message = invalid;
      return content;
    }
    headingLine = r.headingLine;
    return r.lines.join("\n");
  });
  if (failure.message) throw new Error(failure.message);
  // (the rename-linkage weekly-note writes do not pass through here; only the ledger editor is refreshed)
  // （改名联动的周记写不经此处，只刷新台账编辑器）
  await refreshFileEditors(app, ledgerPath(app));
  if (renamed) {
    for (const { file: wf } of listWeekNotes(app)) {
      await app.vault.process(wf, (content) => {
        const r = renameTitleInJournal(content, parentPath, fromTitle, f.title);
        return r.count > 0 ? r.body : content;
      });
    }
  }
  return { path: file.path, line: headingLine, ch: 0 };
}

/** Localized text for a failed move (format issues reuse the shared ledger-issue wording) */
/** 移动失败文案（格式问题沿用台账问题文案） */
function ledgerMoveErrorText(
  r: LedgerMoveResult,
  fromPath: string[],
  newParentPath: string[],
): string {
  const title = fromPath[fromPath.length - 1] ?? "";
  switch (r.error) {
    case "itemNotFound":
      return t("data.err.itemNotFound", { path: fromPath.join(" / ") });
    case "parentNotFound":
      return t("data.err.parentNotFound", { path: newParentPath.join(" / ") });
    case "moveIntoSelf":
      return t("data.err.reparentIntoSelf", { title });
    case "moveTooDeep":
      return t("data.err.reparentTooDeep", { max: String(LEDGER_MAX_LEVEL) });
    case "moveTitleDuplicate":
      return t("data.err.duplicate", {
        where: newParentPath.length
          ? t("data.err.whereUnder", { path: newParentPath.join(" / ") })
          : t("data.err.whereInLedger"),
        title,
      });
    case "moveFailed":
    default: {
      const invalid = r.issues ? ledgerInvalidText(r.issues) : null;
      return invalid ?? t("data.err.reparentFailed", { msg: r.detail ?? "" });
    }
  }
}

export interface LedgerReparentResult extends SectionRef {
  /**
   * Weekly notes whose heading migration failed after the ledger write (vault-relative paths)
   *
   * 台账写入后周记标题迁移失败的文件（vault 相对路径）
   */
  weeklyFailures: string[];
}

/**
 * Move a work item under another parent (edit-modal parent change): the ledger write (structure + field
 * updates in one process callback) comes first, then every weekly note migrates the subtree's heading blocks
 * by parent-chain path inside its own process callback (same ledger-first model as the rename linkage).
 * A title change is applied after the move: the weekly headings are then renamed under the new parent chain.
 * Ledger validation failures throw (nothing written); weekly migration failures are returned per file so the
 * caller can warn without pretending the ledger write failed.
 *
 * 调整工作项上级（编辑弹窗改父项）：先写台账（结构与字段更新在同一次 process 回调内完成），
 * 再逐周记在各自的 process 回调里按父链路径迁移子树标题块（与改名联动同款「台账先写」模型）。
 * 标题同时修改时在移动之后进行：周记标题随后按新父链改名。
 * 台账校验失败直接抛错（零写入）；周记迁移失败按文件返回，调用方可告警而不误报台账失败。
 */
export async function ledgerReparent(
  app: App,
  fromPath: string[],
  f: LedgerEntryInput,
): Promise<LedgerReparentResult> {
  const file = await ensureLedgerFile(app);
  const fromTitle = fromPath[fromPath.length - 1];
  const oldParent = fromPath.slice(0, -1);
  const renamed = !!f.title && f.title !== fromTitle;
  // Same parent: keep the existing field-update path (including its rename linkage)
  // 同一父项：沿用现有字段更新通道（含改名联动）
  if (pathKey(oldParent) === pathKey(f.parentPath)) {
    const ref = await ledgerUpdate(app, fromPath, f);
    return { ...ref, weeklyFailures: [] };
  }

  let headingLine = 0;
  const failure = { message: "" };
  await app.vault.process(file, (content) => {
    const lines = content.split(/\r?\n/);
    const moved = moveLedgerSubtree(lines, fromPath, f.parentPath);
    if (moved.error) {
      failure.message = ledgerMoveErrorText(moved, fromPath, f.parentPath);
      return content;
    }
    // Rename/duplicate validation against the post-move tree (findLedgerItem sees the moved row under the new parent)
    // 移动后的树上做改名/重名校验（findLedgerItem 已能看到新父项下的目标行）
    if (renamed && findLedgerItem(moved.lines, f.parentPath, f.title) >= 0) {
      failure.message = t("data.err.duplicate", {
        where: t("data.err.whereUnder", { path: f.parentPath.join(" / ") }),
        title: f.title,
      });
      return content;
    }
    const r = upsertLedgerItem(
      moved.lines,
      f.parentPath,
      fromTitle,
      toLedgerFields(f),
      renamed ? f.title : undefined,
      ledgerLabelsFor(moved.lines),
    );
    const invalid = ledgerInvalidText(r.issues);
    if (invalid) {
      failure.message = invalid;
      return content;
    }
    headingLine = r.headingLine;
    return r.lines.join("\n");
  });
  if (failure.message) throw new Error(failure.message);
  await refreshFileEditors(app, ledgerPath(app));

  const weeklyFailures: string[] = [];
  for (const { file: wf, monday } of listWeekNotes(app)) {
    try {
      await app.vault.process(wf, (content) => {
        const r = reparentSubtreeInJournal(content, monday, fromPath, f.parentPath);
        if (r.error) {
          weeklyFailures.push(wf.path);
          return content;
        }
        if (!r.count) return content;
        return renamed
          ? renameTitleInJournal(r.body, f.parentPath, fromTitle, f.title).body
          : r.body;
      });
    } catch {
      weeklyFailures.push(wf.path);
    }
  }
  return { path: file.path, line: headingLine, ch: 0, weeklyFailures };
}

/**
 * Batch write-back of ledger row order: written in one shot when Gantt sort mode exits. orderedKeys = the
 * target document order of all work-item keys (Gantt row order = ledger row order, both ends consistent). First a
 * precheck on the cache for a "no change, early return" (avoids producing redundant modify events); the actual
 * write-back re-validates once inside vault.process (guards against the file changing externally between the two
 * reads); a rejected validation (index inconsistency/cross-level order) or a write failure throws with the file
 * untouched - the caller notifies and restores the UI.
 *
 * 台账行序批量写回：甘特排序模式退出时一次性写。orderedKeys = 全部工作项键的
 * 目标文档序（甘特行序即台账行序，两端一致）。先按缓存预检"无变化早退"（不产生多余
 * modify 事件）；真正写回在 vault.process 内再校验一次（防两次读之间文件被外部改动），
 * 校验拒绝（清单不一致/跨级序）或写失败都会抛错，文件不动——调用方提示并还原界面。
 */
export async function ledgerReorder(app: App, orderedKeys: string[]): Promise<boolean> {
  const file = await ensureLedgerFile(app);
  const preview = reorderLedgerRows(
    (await app.vault.cachedRead(file)).split(/\r?\n/),
    orderedKeys,
  );
  if (preview.error) throw new Error(preview.error);
  if (!preview.changed) return false;
  await app.vault.process(file, (content) => {
    const r = reorderLedgerRows(content.split(/\r?\n/), orderedKeys);
    if (r.error) throw new Error(r.error);
    return r.lines.join("\n");
  });
  // (the no-change early-return path never reaches this; no write, no refresh)
  // （无变化早退路径不落此，无写不刷新）
  await refreshFileEditors(app, ledgerPath(app));
  return true;
}

/**
 * Explicit "correct outline numbers" channel: reorders rows to canonical DFS when the physical
 * order disagrees with the tree, rewrites stale numbers, and never guesses ambiguous issues.
 * Returns changed + remaining issues; throws on a reorder rejection so the caller can notify.
 *
 * 显式「校正层级编号」通道：行序与树不一致时按规范 DFS 重排、重写过期编号，
 * 绝不猜歧义问题。返回 changed + 剩余问题；重排被拒绝时抛错由调用方提示。
 */
export async function ledgerCorrectNumbers(
  app: App,
): Promise<{ changed: boolean; issues: LedgerIssue[] }> {
  const file = await ensureLedgerFile(app);
  let issues: LedgerIssue[] = [];
  let changed = false;
  await app.vault.process(file, (content) => {
    const r = correctLedgerOutline(content.split(/\r?\n/));
    issues = r.issues;
    if (r.error) throw new Error(r.error);
    if (r.issues.some((i) => i.severity === "error") || !r.changed) return content;
    changed = true;
    return r.lines.join("\n");
  });
  if (changed) await refreshFileEditors(app, ledgerPath(app));
  return { changed, issues };
}

// ---------- Ledger role batch governance: reuses the existing ledger write-back channel ----------
// ---------- 台账角色批量治理：复用既有 ledger 写回通道 ----------

/**
 * Batch-removes a role: every work item directly declaring the word drops it (an emptied declaration clears the
 * 「角色」 cell); unknown columns/free text/the reserved area/child items are preserved. Returns the number of items
 * actually rewritten (see model.countRoleHits; the same prompt as the confirmation dialog).
 *
 * 批量移除角色：全部直接声明该词的工作项去掉该词（声明去空则「角色」单元格清空），
 * 未知列/自由文字/保留区/子项不丢。返回实际改写的命中项数（见 model.countRoleHits；与确认框是同一提示）。
 */
export async function ledgerBatchRemoveRole(app: App, role: string): Promise<number> {
  const file = await ensureLedgerFile(app);
  let hits = 0;
  const failure = { message: "" };
  await app.vault.process(file, (content) => {
    const invalid = ledgerInvalidText(parseLedgerDetailed(file.path, content).issues);
    if (invalid) {
      failure.message = invalid;
      return content;
    }
    const r = batchRemoveRole(content.split(/\r?\n/), role);
    hits = r.hits;
    return r.lines.join("\n");
  });
  if (failure.message) throw new Error(failure.message);
  // Force-reload open ledger editors after the write lands
  // 写通道落盘后强制重载已开的台账编辑器
  await refreshFileEditors(app, ledgerPath(app));
  return hits;
}

/**
 * Batch rename/merge role (ledger side): both words' declared references fold into the new name; both words on one item merge into one place
 *
 * 批量改名/合并角色（台账侧）：两词的声明引用都归入新名，同项双词并为一处
 */
export async function ledgerBatchRenameRole(
  app: App,
  from: string,
  to: string,
): Promise<{ hits: number; merged: boolean }> {
  const file = await ensureLedgerFile(app);
  let hits = 0;
  let merged = false;
  const failure = { message: "" };
  await app.vault.process(file, (content) => {
    const invalid = ledgerInvalidText(parseLedgerDetailed(file.path, content).issues);
    if (invalid) {
      failure.message = invalid;
      return content;
    }
    const r = batchRenameRole(content.split(/\r?\n/), from, to);
    hits = r.hits;
    merged = r.merged;
    return r.lines.join("\n");
  });
  if (failure.message) throw new Error(failure.message);
  // Force-reload open ledger editors after the write lands
  // 写通道落盘后强制重载已开的台账编辑器
  await refreshFileEditors(app, ledgerPath(app));
  return { hits, merged };
}

/**
 * Batch replace role (ledger side): all occurrences of the old word in declarations fold into the new word, with no
 * way to tell afterwards which were the old word (the risk the confirmation dialog warns about)
 *
 * 批量替换角色（台账侧）：声明中的旧词全部归入新词，之后无法分辨原为旧词（即确认框提示的风险）
 */
export async function ledgerBatchReplaceRole(
  app: App,
  from: string,
  to: string,
): Promise<number> {
  const file = await ensureLedgerFile(app);
  let hits = 0;
  const failure = { message: "" };
  await app.vault.process(file, (content) => {
    const invalid = ledgerInvalidText(parseLedgerDetailed(file.path, content).issues);
    if (invalid) {
      failure.message = invalid;
      return content;
    }
    const r = batchReplaceRole(content.split(/\r?\n/), from, to);
    hits = r.hits;
    return r.lines.join("\n");
  });
  if (failure.message) throw new Error(failure.message);
  // Force-reload open ledger editors after the write lands
  // 写通道落盘后强制重载已开的台账编辑器
  await refreshFileEditors(app, ledgerPath(app));
  return hits;
}

/**
 * After a ledger write channel persists, force-reload the doc of every editor holding that file open from disk and
 * clear its dirty flag, so a stale-doc autosave cannot write a stale copy back over the ledger. The per-file write
 * queue cannot reach the editor side. Called by the 6 ledger write channels in this file (with ledgerPath(app)'s
 * result) and by createModal after a modal save; weekly-note maintenance passes go through the per-file write queue
 * and never reach here.
 * Mechanism (step (1) must run before step (2)):
 * (1) pre-clean with view.setViewData(disk content, true) - the normal path by which a MarkdownView loads a file:
 *     doc = disk content and undo history cleared. It also resets the view's synced tracking, after which
 *     autosave/unload-save perform zero disk writes (content and mtime unchanged). This step must precede (2): a bare
 *     setViewState rebuild lands the current doc via unload-save, so a dirty doc would be written back as-is; after
 *     pre-cleaning the unload-save is a zero-write no-op.
 * (2) leaf.setViewState empty-state swap rebuild - first {type:"empty"} then back to the original viewState: a fresh
 *     CM instance reads from disk, the old instance is destroyed along with its pending autosave timer; source/reading
 *     modes are preserved as-is. Only public typings APIs are used.
 * (3) cursor restore copies openAtLine's wait pattern: wait for the doc's line count to catch up with disk (<=1s,
 *     20x50ms polling), then setCursor + scrollIntoView (setCursor clamps internally, landing at the end when the line
 *     count shrank).
 * No matching leaf (including a background leaf lazily unloaded by Obsidian into a DeferredView - on
 * reactivation the rebuild re-reads from disk, so there is no stale copy to write) = return directly without reading
 * the file, zero overhead; a single leaf's rebuild failure does not block the others (the data is already persisted).
 *
 * @since API surface (every API below is explicitly public in obsidian.d.ts and available in every supported
 * Obsidian version):
 *   - workspace.getLeavesOfType / leaf.view instanceof MarkdownView / view.file /
 *     editor.lineCount / editor.getCursor / editor.setCursor / editor.scrollIntoView:
 *     the same APIs openAtLine (this file, right below) calls;
 *   - MarkdownView.setViewData(data, clear): explicitly public in obsidian.d.ts (the MarkdownView section),
 *     no @since marker = available since ancient versions;
 *   - leaf.getViewState / leaf.setViewState: explicitly public in obsidian.d.ts (the WorkspaceLeaf section),
 *     no @since marker = available since ancient versions;
 *   - vault.adapter.read: DataAdapter.read, explicitly public in obsidian.d.ts, no @since = available since ancient versions.
 *
 * 台账写通道落盘后，把开着该文件的编辑器 doc 从磁盘强制重载并清脏标记，使陈旧 doc 的
 * 自动保存不会把陈旧副本写回台账；单文件写队列管不到编辑器侧。由本文件的 6 条台账写通道
 * 以 ledgerPath(app) 的结果调用，createModal 在弹窗保存后也调用一次；周记维护 pass 走
 * 单文件写队列、不经此处。
 * 机制（步骤①必须先于步骤②）：
 * ①预清洗 view.setViewData(磁盘内容, true)——MarkdownView 装载文件的正路：doc = 磁盘内容
 *   并清撤销历史。它同时复位视图的已同步跟踪，此后自动保存/卸载保存全程零写盘
 *   （内容与 mtime 均不变）。这一步必须先于②：裸 setViewState 重建会经卸载保存把当前
 *   doc 落盘，脏 doc 即原样写回；预清洗后卸载保存是零写盘的 no-op。
 * ②leaf.setViewState 空态交换重建——先 {type:"empty"} 再回原 viewState：全新 CM 实例从
 *   磁盘读入，旧实例连同挂起的自动保存定时器销毁；源码/阅读两模式原样保留。只用公开
 *   typings 内的 API。
 * ③光标恢复照抄 openAtLine 的等待模式：等 doc 行数追上磁盘（≤1s，20×50ms 轮询）后
 *   setCursor + scrollIntoView（setCursor 自带 clamp，行数缩小时落尾）。
 * 无匹配 leaf（含后台 leaf 被 Obsidian 延迟卸载成 DeferredView 的情形——重建激活时自会
 * 从磁盘重读，无陈旧副本可写）= 不读文件直接返回，零开销；单个 leaf 重建失败不阻断
 * 其余 leaf（数据已落盘）。
 *
 * @since API 面（下列 API 均为 obsidian.d.ts 显式 public，所有受支持的 Obsidian 版本均可用）：
 *   - workspace.getLeavesOfType / leaf.view instanceof MarkdownView / view.file /
 *     editor.lineCount / editor.getCursor / editor.setCursor / editor.scrollIntoView：
 *     openAtLine（本文件，紧随本函数）调用的同一批 API；
 *   - MarkdownView.setViewData(data, clear)：obsidian.d.ts 显式 public（MarkdownView 章节），
 *     无 @since 标注 = 远古可用；
 *   - leaf.getViewState / leaf.setViewState：obsidian.d.ts 显式 public（WorkspaceLeaf 章节），
 *     无 @since 标注 = 远古可用；
 *   - vault.adapter.read：DataAdapter.read，obsidian.d.ts 显式 public，无 @since = 远古可用。
 */
export async function refreshFileEditors(app: App, path: string): Promise<void> {
  const leaves = app.workspace
    .getLeavesOfType("markdown")
    .filter((l) => l.view instanceof MarkdownView && l.view.file?.path === path);
  // No ledger editor open = return directly at zero cost (the file is not read)
  // 台账编辑器未开 = 零开销直返（不读文件）
  if (!leaves.length) return;
  // The disk's raw byte content (str), the reload baseline
  // 磁盘原字节内容（str），重载基准
  const fresh = await app.vault.adapter.read(path);
  const expectedLines = fresh.split(/\r?\n/).length;
  for (const leaf of leaves) {
    const view = leaf.view;
    // Defense: the view may have swapped during iteration
    // 防御：遍历间 view 已换
    if (!(view instanceof MarkdownView) || view.file?.path !== path) continue;
    try {
      const cursor = view.editor.getCursor();
      // (1) pre-clean: doc = disk + clear history (precedes (2), see above)
      // ①预清洗：doc=磁盘 + 清历史（先于②，见上）
      view.setViewData(fresh, true);
      const vs = leaf.getViewState();
      // (2) empty-state swap rebuild
      // ②空态交换重建
      await leaf.setViewState({ type: "empty" });
      await leaf.setViewState(vs);
      const nv = leaf.view;
      if (!(nv instanceof MarkdownView)) continue;
      for (let i = 0; i < 20 && nv.editor.lineCount() !== expectedLines; i++) {
        // (3) wait for the doc to catch up with disk (same pattern as openAtLine)
        // ③等 doc 追上磁盘（同 openAtLine 模式）
        await new Promise((r) => window.setTimeout(r, 50));
      }
      nv.editor.setCursor(cursor);
      nv.editor.scrollIntoView({ from: cursor, to: cursor }, true);
    } catch {
      // The refresh is best-effort hardening after the write channel persists; a failure never rolls back the write semantics
      // 刷新是写通道落盘后的尽力而为加固，失败不回滚写语义
    }
  }
}

/**
 * Opens a file and places the cursor at the given line/column (0-based): prefers reusing an existing md tab, avoiding
 * pushing the current view out.
 * When jumping into an in-scope weekly note: run the maintenance pass first (the maintenance channel, idempotent
 * zero-write-back fallback, per the three switches) - entries such as the log view's jump-back carry line numbers
 * precomputed at refresh time; if maintenance changed the file, the target line is relocated on the final text by
 * anchor (relocateJumpLine), eliminating the "compute the line number first, reorder second" race;
 * no maintenance change / out-of-scope weekly note / master switch off -> the line/column pass through unchanged
 * (zero overhead).
 *
 * 打开文件并把光标定位到指定行列（0 基）：优先复用已有 md 标签页，避免把视图顶掉。
 * 跳入作用域内周记时：先跑维护 pass（维护通道，幂等
 * 零写回兜底、按三开关）——日志视图回跳等入口拿的是刷新时预计算的行号，维护若改动了
 * 文件，在最终文本上按锚点重定位目标行（relocateJumpLine），杜绝"先算行号后重排"竞态；
 * 维护无变化 / 非作用域内周记 / 总开关关闭 → 行列号原样直通（零开销）。
 */
export async function openAtLine(app: App, path: string, line: number, ch = 0, focus = false): Promise<void> {
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return;
  let targetLine = line;
  let targetCh = ch;
  const week = isScopedWeekNotePath(path) ? parseWeekFileName(weekNoteStem(path)) : null;
  if (week) {
    const preLines = (await app.vault.read(file)).split(/\r?\n/);
    const anchorLine = Math.min(Math.max(line, 0), Math.max(0, preLines.length - 1));
    const anchor = preLines[anchorLine] ?? null;
    const m = await runJournalMaintenance(app, path);
    if (m && m.changed) {
      const postLines = (await app.vault.read(file)).split(/\r?\n/);
      targetLine = relocateJumpLine(preLines, postLines, week[0], anchorLine, anchor);
      targetCh = Math.min(ch, (postLines[targetLine] ?? "").length);
    }
  }
  const mdLeaf = app.workspace.getLeavesOfType("markdown")[0];
  const leaf: WorkspaceLeaf = mdLeaf ?? app.workspace.getLeaf("tab");
  await leaf.openFile(file, { eState: { line: targetLine } });
  await app.workspace.revealLeaf(leaf);
  // Fallback: on some versions eState does not take effect, so position and scroll the file's own editor into view
  // directly (find the view by file, not by "the currently active view" - after a Gantt click the active leaf is
  // still the Gantt, so the active view is not the target editor)
  // 兜底：个别版本 eState 不生效，直接对该文件的编辑器定位并滚动到可见
  // （按文件找视图而非"当前活动视图"——甘特点击后活动 leaf 仍是甘特，活动视图并非目标编辑器）
  const view = app.workspace
    .getLeavesOfType("markdown")
    .map((l) => l.view)
    .find((v): v is MarkdownView => v instanceof MarkdownView && v.file === file);
  if (view) {
    // When the target file is **already open in an editor**, content just written by vault.process syncs into the
    // editor doc asynchronously - a setCursor running before the sync gets clamped to the old doc's last line and the
    // cursor lands wrong (ruining the three-rule landing of jump row insertion). Wait for the doc's line count to catch
    // up with the actual disk state before positioning: for a freshly opened editor the two values are equal
    // immediately, zero wait; for an already-open editor, wait at most ~1s. cachedRead is fresh right after a process
    // write.
    // 目标文件**已在编辑器中打开**时，vault.process 刚写入的内容是异步同步进编辑器 doc 的——
    // setCursor 若跑在同步前会被 clamp 到旧 doc 末行，光标落错位置（跳转补行的三规则落点就废了）。
    // 等 doc 行数追上磁盘实态再定位：新开编辑器两值即刻相等、零等待；已开场景最多等 ~1s。
    // cachedRead 在 process 写后即新鲜。
    const expected = (await app.vault.cachedRead(file)).split(/\r?\n/).length;
    for (let i = 0; i < 20 && view.editor.lineCount() !== expected; i++) {
      await new Promise((r) => window.setTimeout(r, 50));
    }
    view.editor.setCursor({ line: targetLine, ch: targetCh });
    view.editor.scrollIntoView({ from: { line: targetLine, ch: targetCh }, to: { line: targetLine, ch: targetCh } }, true);
    // Gantt date-cell jumps only: hand focus to the target editor so the cursor is visible and typing works immediately
    // 仅甘特日期格跳转：把焦点交给目标编辑器，光标可见、可直接输入
    if (focus) view.editor.focus();
  }
}

/**
 * Explicit "Open ledger" entry: reuse an already-open ledger tab when one exists (reveal and
 * focus it, as if the tab was clicked); otherwise open a new tab right beside the anchor leaf
 * (the Gantt tab) instead of replacing the user's current document.
 *
 * 显式「打开台账」入口：已有台账标签时复用并聚焦（等同点一下该标签）；否则在锚点标签（甘特页）
 * 紧邻右侧新开标签，不替换用户当前文档。
 */
export async function openLedgerTab(app: App, anchorLeaf: WorkspaceLeaf | null): Promise<void> {
  const path = ledgerPath(app);
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return;
  const existing = app.workspace
    .getLeavesOfType("markdown")
    .find((l) => l.view instanceof MarkdownView && l.view.file?.path === path);
  if (existing) {
    app.workspace.setActiveLeaf(existing, { focus: true });
    await app.workspace.revealLeaf(existing);
    return;
  }
  let leaf: WorkspaceLeaf | null = null;
  const parent = anchorLeaf?.parent as unknown as { children?: WorkspaceLeaf[] } | null;
  if (anchorLeaf && parent && Array.isArray(parent.children)) {
    const idx = parent.children.indexOf(anchorLeaf);
    if (idx >= 0) leaf = app.workspace.createLeafInParent(parent as unknown as WorkspaceSplit, idx + 1);
  }
  if (!leaf) leaf = app.workspace.getLeaf("tab");
  await leaf.openFile(file, { eState: { line: 0 } });
  app.workspace.setActiveLeaf(leaf, { focus: true });
  await app.workspace.revealLeaf(leaf);
}
