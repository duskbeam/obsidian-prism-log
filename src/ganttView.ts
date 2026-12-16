import { ItemView, Notice, setIcon, WorkspaceLeaf } from "obsidian";
import {
  ensureDayEntry,
  ledgerPath,
  ledgerReorder,
  openAtLine,
  openLedgerTab,
  readGanttRows,
} from "./data";
import { listJoin, statusLabel, t, typeLabel, type TranslationKey } from "./i18n";
import type PrismLogPlugin from "./main";
import { flashLine } from "./editorDecor";
import {
  dayHourTotals,
  dayToString,
  keepKeysHidingCompleted,
  parseDay,
  pathKey,
  STATUS_COLORS,
  todayString,
  weekStartDay,
  workHourLevel,
  type GanttRow,
} from "./model";
import { uiScaleRatio } from "./uiScale";

export const VIEW_TYPE_GANTT = "prismlog-gantt-view";

const DEFAULT_LABEL_WIDTH = 220;
const MIN_LABEL_WIDTH = 140;
const MAX_LABEL_WIDTH = 480;

/**
 * Clamp a persisted work-item column width; hand-edited data.json values fall back to the default.
 *
 * 夹紧持久化的工作项列宽；手改 data.json 的非法值回落默认。
 */
function clampLabelWidth(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_LABEL_WIDTH;
  return Math.min(MAX_LABEL_WIDTH, Math.max(MIN_LABEL_WIDTH, Math.round(value)));
}

/**
 * Default daily work-hour target for the work-hour heatmap (hours ÷ target → cell intensity).
 * The `dailyWorkHours` setting is clamped to 1-24 and rounded to one decimal; invalid or
 * hand-edited values fall back to this default.
 *
 * 工时热力方案的默认每日工作时长（工时 ÷ 目标 → 格子深浅）。
 * 设置项 `dailyWorkHours` 夹紧在 1–24、保留一位小数；非法或手改值回落此默认。
 */
export const DEFAULT_DAILY_WORK_HOURS = 8;

/**
 * Normalize the daily work-hour target: finite number → clamp to 1-24 and round to one decimal;
 * anything else → the default.
 *
 * 规整每日工作时长目标：有限数 → 夹紧 1–24 并保留一位小数；其余 → 默认值。
 */
export function clampDailyWorkHours(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_DAILY_WORK_HOURS;
  return Math.round(Math.min(24, Math.max(1, value)) * 10) / 10;
}

/**
 * Scheme display words (registry keying): the GANTT_SCHEMES registry stores only the id and functional
 * fields; rendering fetches words from the dictionary via gantt.scheme.{id}.{name|desc} (keys live in views.ts,
 * ids exactly matching registry entries).
 * Exported so main.ts's settings dropdown shares the same mapping; keys are constructed under this function's
 * control (the id comes from the registry list), keeping the assertion safe.
 *
 * 方案显示词（注册表键化）：GANTT_SCHEMES 注册表仅存 id 与功能字段，渲染面经
 * gantt.scheme.{id}.{name|desc} 取词典词条（键进 views.ts，id 与注册表条目完全一致）。
 * 导出供 main.ts 设置页下拉共用同一映射；键由本函数受控构造（id 来自注册表清单），断言安全。
 */
export function ganttSchemeLabel(id: string, part: "name" | "desc"): string {
  return t(`gantt.scheme.${id}.${part}` as TranslationKey);
}

/**
 * Sort write-back rejection string → display-word map: keys = the raw error strings returned by
 * model.reorderLedgerRows (gantt.reorderError.*, zh values verbatim); misses pass through unchanged (non-rejection
 * errors such as vault write failures bypass the dictionary). Only the display string is affected — reorderLedgerRows'
 * rejection logic and return structure are not.
 *
 * 排序写回拒绝串 → 显示词映射：键 = model.reorderLedgerRows 返回的 error 原串
 * （gantt.reorderError.*，zh 值 = 原串逐字），未命中映射的原样透传（vault 写失败等非
 * 拒绝类错误不经词典）。只影响显示串——reorderLedgerRows 的拒绝判定与返回结构不受影响。
 */
const REORDER_ERROR_KEYS: Readonly<Record<string, TranslationKey>> = {
  "台账中没有工作项表格": "gantt.reorderError.noTable",
  "排序结果与台账当前内容不一致（台账可能已被外部修改），未写回": "gantt.reorderError.mismatch",
  "排序只能在工作项的同级内进行（不允许跨级移动），未写回": "gantt.reorderError.notSameLevel",
  "台账层级编号存在问题，未写回（请先运行「校正层级编号」）": "gantt.reorderError.ledgerInvalid",
};

/**
 * Role-filter sentinel values (value/label separation): the value is an internal English key used only for
 * comparison and the dropdown value; display words come from the dictionary; session state is not persisted and the
 * sentinel is never written into ledger data.
 *
 * 角色筛选哨兵值（值/标签分离）：值为内部英文键，仅参与比较与下拉 value；显示词走词典；
 * 会话态不持久化，哨兵绝不写入台账数据
 */
const FILTER_ALL = "__all__";
const FILTER_UNCATEGORIZED = "__uncategorized__";

/**
 * Canonical uncategorized project word (the ledger's default project value, kept verbatim in data). The view layer
 * treats it as a display surface, so it maps to the dictionary like the role sentinel; it is never a filter sentinel.
 *
 * 「未分类」规范数据词（台账项目缺省值，数据中逐字保留）。视图层视其为显示面，故与角色哨兵同走词典映射；
 * 绝不用作筛选哨兵
 */
const UNCATEGORIZED_WORD = "未分类";

/**
 * Single-track bar (bar = actual only, planned end = diamond).
 *
 * 单行横条（横条 = 纯实际，计划结束 = 菱形）
 */
interface BarSpec {
  start: number;
  end: number;
  color: string;
  hover: string;
}

// ---------- Plan/actual display schemes (presentation layer, swappable like a theme; the fact source is not affected) ----------
// ---------- 计划/实际显示方案（展示层，可像 theme 一样更换；不影响事实源） ----------

/**
 * Scheme render context: facts (barSpec + plan window) + geometry helpers; the scheme only decides "how to draw".
 *
 * 方案渲染上下文：事实（barSpec + 计划窗口）+ 几何助手，方案只决定"怎么画"
 */
export interface SchemeCtx {
  row: GanttRow;
  /**
   * actual-bar fact (null when not started and no plan dates).
   *
   * 实际横条事实（未开始无计划日期时为 null）
   */
  bar: BarSpec | null;
  /**
   * Plan window (epoch days; not inherited — only the item's own declaration).
   *
   * 计划窗口（epoch days；不继承，只认本项声明）
   */
  plan: { start?: number; end?: number };
  today: number;
  /**
   * Per-day work hours for this row (own + descendants; undefined when the row did not go through
   * readGanttRows). Read by the work-hour heatmap scheme only.
   *
   * 本行的按天工时（自身 + 后代；未经 readGanttRows 的行没有该字段）。仅工时热力方案读取。
   */
  hoursByDay?: ReadonlyMap<number, number>;
  /**
   * Daily work-hour target for the heatmap (hours ÷ target → intensity).
   *
   * 工时热力的每日目标（工时 ÷ 目标 → 深浅）。
   */
  dailyHours: number;
  /**
   * Visible timeline bounds (epoch days); heat cells outside are clipped so they never overflow the track.
   *
   * 可见时间轴边界（epoch days）；界外的热力格子裁掉，避免溢出轨道。
   */
  viewStart: number;
  viewEnd: number;
  track: HTMLElement;
  leftPct: (day: number) => number;
  widthPct: (start: number, end: number) => number;
  /**
   * Pixel x of a day's center point (within the track).
   *
   * 某日中心点的像素 x（轨道内）
   */
  xPx: (day: number) => number;
}

export interface GanttScheme {
  id: string;
  render: (ctx: SchemeCtx) => void;
}

/**
 * Actual bar (shared by all schemes; under dual-track/band, "not started" draws no bar — the plan lane/band already expresses the window).
 *
 * 实际横条（各方案共用；双轨/背景带下"未开始"不画——计划道/背景带已表达窗口）
 */
function drawActualBar(ctx: SchemeCtx): void {
  const bar = ctx.bar;
  if (!bar) return;
  const el = ctx.track.createDiv("pl-bar");
  el.style.left = `${ctx.leftPct(bar.start)}%`;
  el.style.width = `${ctx.widthPct(bar.start, bar.end)}%`;
  el.style.background = bar.color;
  // Status word is display surface: statusLabel mapping, zh = canonical value verbatim
  // 状态词为显示面：statusLabel 映射，zh = 规范值逐字
  el.title = `${statusLabel(ctx.row.status)} · ${bar.hover}`;
  el.createDiv("pl-bar-text").setText(ctx.row.title);
}

/**
 * Hour display: integers stay bare, fractions keep one decimal (2.5 → "2.5", 2 → "2").
 *
 * 工时显示：整数不带小数，分数保留一位（2.5 → "2.5"，2 → "2"）。
 */
function formatHours(hours: number): string {
  return Number.isInteger(hours) ? String(hours) : String(Math.round(hours * 10) / 10);
}

/**
 * Work-hour heatmap (fourth scheme): a thin status-colored baseline keeps the active span
 * readable, while one cell per day carries the truth - a cell's intensity = that day's hours ÷
 * the daily target (4 steps, capped at the target); days with no hours stay blank except a faint
 * neutral cell for days that were touched (heading/check-in/status marker) without a recorded
 * number, so "not filled in" never masquerades as "no work at all". Parent rows receive the
 * rolled-up hours and touched days from attachWorkHours, so their cells show self + direct
 * children level by level - a parent keeps the neutral cell of a child that recorded work
 * without filling hours. Plan markers are intentionally absent in this scheme (it is a
 * work-intensity view, not a plan deviation view).
 *
 * 工时热力（第四方案）：细状态色基线保留活跃跨度，真相由每天一格承载——格子深浅 =
 * 当日工时 ÷ 每日目标（4 档，达到目标封顶）；没有工时的日子留空，但"出现过"的日子
 * （标题/打卡/状态标记）画一个极淡中性格，避免"没填"被误读成"没干活"。父行读取的是
 * attachWorkHours 逐级汇总后的工时与触达日，故格子 = 自身 + 直接子项逐级汇总——
 * 子项有记录但没填工时时，父行同样保留中性灰格。本方案刻意不画计划标记
 * （它是工作强度视图，不是计划偏差视图）。
 */
function drawHoursHeat(ctx: SchemeCtx): void {
  const bar = ctx.bar;
  // Touched days include descendants (attachWorkHours rollup), so a parent row keeps the neutral
  // cell of a child that recorded work without filling hours.
  // 出现过日含后代（attachWorkHours 汇总）：子项有记录但没填工时时，父行也保留中性灰格。
  const touched = new Set(ctx.row.subtreeTouchDays ?? ctx.row.touchDays);
  const hours = ctx.row.hoursByDay;
  // Thin baseline = the row's own actual span only; a not-started row has no actual work, so no baseline
  // (its cells may still show child hours - a parent can be "not started" itself while its children work).
  // 细基线只表示本行自身的实际跨度；未开始的行没有实际工作，不画基线
  // （它的格子仍可显示子项工时——父项自身未开始、子项在干活是正常情况）。
  if (bar && ctx.row.status !== "未开始") {
    const base = ctx.track.createDiv("pl-hours-base");
    base.style.left = `${ctx.leftPct(bar.start)}%`;
    base.style.width = `${ctx.widthPct(bar.start, bar.end)}%`;
    base.style.background = bar.color;
    base.title = `${statusLabel(ctx.row.status)} · ${bar.hover}`;
  }
  // Cell days: every day with a token (including child hours rolled up into a parent whose own
  // records start later), plus every touched day (own + descendants), not clipped to the row's own
  // span - rolled-up hours already show outside it, so the neutral cells follow the same rule.
  // Zero-token days stay in the set (explicit 0h).
  // 格子日：所有带 token 的日子（含汇总到父项、但父项自身记录开始更晚的子项工时），
  // 加上所有出现过日（自身 + 后代），不按本行自身跨度裁剪——汇总工时本来就能显示在跨度外，
  // 灰格按同一规则；显式 0h 留在集合里。
  const days = new Set<number>();
  for (const d of hours?.keys() ?? []) days.add(d);
  for (const d of touched) days.add(d);
  for (const day of [...days].sort((a, b) => a - b)) {
    if (day < ctx.viewStart || day > ctx.viewEnd) continue;
    const hasToken = hours?.has(day) ?? false;
    const value = hours?.get(day) ?? 0;
    const isTouched = touched.has(day);
    if (!hasToken && !isTouched) continue;
    const cell = ctx.track.createDiv("pl-hour-cell");
    cell.style.left = `${ctx.leftPct(day)}%`;
    cell.style.width = `${ctx.widthPct(day, day)}%`;
    if (value > 0) {
      const ratio = value / ctx.dailyHours;
      cell.addClass(`pl-hour-l${workHourLevel(value, ctx.dailyHours)}`);
      cell.title = t("gantt.hours.cell", {
        date: dayToString(day),
        hours: formatHours(value),
        target: formatHours(ctx.dailyHours),
        percent: Math.round(ratio * 100),
      });
    } else if (hasToken) {
      // An explicit 0h shares the "no hours recorded" neutral cell; the tooltip still says 0h
      // 显式 0h 与「未填工时」共用中性灰格；悬停仍显示 0h
      cell.addClass("pl-hour-untracked");
      cell.title = t("gantt.hours.cell", {
        date: dayToString(day),
        hours: "0",
        target: formatHours(ctx.dailyHours),
        percent: 0,
      });
    } else {
      cell.addClass("pl-hour-untracked");
      cell.title = t("gantt.hours.cellNoHours", { date: dayToString(day) });
    }
  }
}

/**
 * Planned-end diamond.
 *
 * 计划结束菱形
 */
function drawDiamond(ctx: SchemeCtx): void {
  if (ctx.plan.end === undefined) return;
  const d = ctx.track.createDiv("pl-diamond");
  d.style.left = `${ctx.xPx(ctx.plan.end) - 5}px`;
  const crossed = ctx.bar ? ctx.bar.end > ctx.plan.end : false;
  d.title = t("gantt.hover.planEnd", { planEnd: ctx.row.planEnd! }) + (crossed ? t("gantt.hover.overdueInline") : "");
}

/**
 * Plan window: both ends → thin outlined bar; only one end → tick mark.
 *
 * 计划窗口：双端 → 细框条；只填其一 → 刻度标记
 */
function drawPlanLane(ctx: SchemeCtx, cls: string): void {
  const { start, end } = ctx.plan;
  if (start !== undefined && end !== undefined) {
    const el = ctx.track.createDiv(cls);
    el.style.left = `${ctx.leftPct(start)}%`;
    el.style.width = `${ctx.widthPct(start, end)}%`;
    el.title = t("gantt.hover.planWindow", { start: ctx.row.planStart!, end: ctx.row.planEnd! });
    return;
  }
  if (end !== undefined) drawPlanTick(ctx, end, t("gantt.hover.planEnd", { planEnd: ctx.row.planEnd! }));
  else if (start !== undefined) drawPlanTick(ctx, start, t("gantt.hover.planStart", { planStart: ctx.row.planStart! }));
}

function drawPlanTick(ctx: SchemeCtx, day: number, label: string): void {
  const t = ctx.track.createDiv("pl-plantick");
  t.style.left = `${ctx.xPx(day) - 1}px`;
  t.title = label;
}

/**
 * Plan background band: the outline turns red once the bar passes the band's end (deviation signal).
 *
 * 计划背景带：越过带尾描边变红（偏离信号）
 */
function drawPlanBand(ctx: SchemeCtx): void {
  const { start, end } = ctx.plan;
  if (start !== undefined && end !== undefined) {
    const el = ctx.track.createDiv("pl-plan-band");
    el.style.left = `${ctx.leftPct(start)}%`;
    el.style.width = `${ctx.widthPct(start, end)}%`;
    const overdue = ctx.bar ? ctx.bar.end > end : false;
    if (overdue) el.addClass("pl-overdue");
    el.title =
      t("gantt.hover.planWindow", { start: ctx.row.planStart!, end: ctx.row.planEnd! }) +
      (overdue ? t("gantt.hover.overdueBandNote") : "");
    return;
  }
  if (end !== undefined) drawPlanTick(ctx, end, t("gantt.hover.planEnd", { planEnd: ctx.row.planEnd! }));
  else if (start !== undefined) drawPlanTick(ctx, start, t("gantt.hover.planStart", { planStart: ctx.row.planStart! }));
}

/**
 * Scheme registry: adding a representation = adding one render entry, zero intrusion.
 * Display words are dictionary-keyed: the registry stores only the id and functional fields (no name/desc);
 * display words come from the dictionary via ganttSchemeLabel() (gantt.scheme.{id}.*) — new entries
 * must add the same-id keys in locales/views.ts in sync.
 *
 * 方案注册表：新增表示法 = 加一项 render，零侵入。
 * 显示词按词典键化：注册表仅存 id 与功能字段（无 name/desc），显示词经 ganttSchemeLabel()
 * 取词典 gantt.scheme.{id}.* 词条——新增条目时须在 locales/views.ts 同步补同 id 键。 */
export const GANTT_SCHEMES: GanttScheme[] = [
  {
    id: "diamond",
    render(ctx) {
      if (ctx.bar) drawActualBar(ctx);
      drawDiamond(ctx);
    },
  },
  {
    id: "dual",
    render(ctx) {
      ctx.track.addClass("pl-sch-dual");
      drawPlanLane(ctx, "pl-planbar");
      if (ctx.bar && ctx.row.status !== "未开始") drawActualBar(ctx);
    },
  },
  {
    id: "band",
    render(ctx) {
      ctx.track.addClass("pl-sch-band");
      drawPlanBand(ctx);
      if (ctx.bar && ctx.row.status !== "未开始") drawActualBar(ctx);
    },
  },
  {
    id: "hours",
    render(ctx) {
      ctx.track.addClass("pl-sch-hours");
      drawHoursHeat(ctx);
    },
  },
];

/**
 * View 1: Gantt chart.
 * Rows = all ledger work items (including sub-items at every level), indented into a collapsible parent/child tree;
 * status = derived from the logs (up to today); bars = actual only:
 * - Not started: gray bar = planned start~planned end (no bar if only one is filled); In progress: blue bar = first record~today;
 * - Blocked: red bar; Completed: green bar = first record~completion day; planned end = a diamond milestone on the track.
 * - Click any day cell in a row → open that day's weekly note, auto-filling "day title + ancestor chain + `- ` line";
 * - Click a row title → edit the work item (writes the ledger).
 *
 * 视图一：甘特图。
 * 行 = 台账全部工作项（含各级子项），按父子缩进成树、可折叠；
 * 状态 = 日志推导（截至今天）；横条 = 纯实际：
 * - 未开始：灰条 = 计划开始~计划结束（只填其一则无条）；进行中：蓝条 = 首记录~今天；
 * - 阻塞：红条；已完成：绿条 = 首记录~完成日；计划结束 = 轨道上的菱形里程碑。
 * - 点击行任意日格 → 打开该日所在周的周记，自动补"日标题+祖先链+`- `行"；
 * - 点击行标题 → 编辑工作项（写台账）。
 */
export class GanttView extends ItemView {
  private plugin: PrismLogPlugin;
  private rows: GanttRow[] = [];
  private roleFilter = FILTER_ALL;
  // Scale: week = 28px/day, month = 10px/day
  // 刻度：周=28px/天，月=10px/天
  private dayWidth = 28;
  private collapsed = new Set<string>();
  private viewStart = 0;
  private viewEnd = 0;
  // Sort mode: the drag handle moves only DOM and in-memory order; the ledger row order is written back once on exit
  // 排序模式：手柄拖拽只动 DOM 与内存序，退出模式时台账行序一次写回
  private sortMode = false;
  /**
   * Rows in sort mode (document order; DOM re-attached after a subtree block is dragged).
   *
   * 排序模式中的行（文档序；拖拽搬移子树块后重挂 DOM）
   */
  private sortRows: Array<{ key: string; depth: number; parentKey: string; el: HTMLElement }> = [];
  /**
   * Pending row order produced by dragging (key order; re-attachable across re-renders, discarded back to the ledger's original order on key-set mismatch).
   *
   * 拖拽产生的待写行序（键序；重渲染时可重挂，键集合对不上则弃用回台账原序）
   */
  private sortOrder: string[] | null = null;
  /**
   * Role filter from before sort mode (sorting must cover all work items; forced to "all" during, restored on exit).
   *
   * 进排序模式前的角色过滤（排序要覆盖全部工作项，期间强制"全部"，退出还原）
   */
  private sortSavedFilter: string | null = null;

  constructor(leaf: WorkspaceLeaf, plugin: PrismLogPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_GANTT;
  }
  getDisplayText(): string {
    return t("view.gantt.name");
  }
  getIcon(): string {
    return "calendar-range";
  }

  async onOpen(): Promise<void> {
    await this.refresh();
  }
  async onClose(): Promise<void> {}

  async refresh(): Promise<void> {
    this.rows = await readGanttRows(this.app);
    this.render();
  }

  /**
   * Whether sort mode is active (guard for the language-switch redraw: no redraw while sorting, protecting the pending row order mid-drag).
   *
   * 是否处于排序模式（供切语言重绘做守卫：排序中不重绘，防打断拖拽中的待写行序）
   */
  isSortMode(): boolean {
    return this.sortMode;
  }

  /**
   * Role filtering keeps the tree intact: hit rows display with their ancestors and descendants; non-matching subtrees hide entirely (inheritance rule).
   *
   * 角色过滤保树完整：命中行连同祖先与后代显示，未命中子树整体隐藏（继承规则）
   */
  private filterRows(rows: GanttRow[]): GanttRow[] {
    let filtered = rows;
    if (this.roleFilter !== FILTER_ALL) {
      const match = new Set(
        rows
          .filter((r) =>
            this.roleFilter === FILTER_UNCATEGORIZED
              ? r.roles.length === 0
              : r.roles.includes(this.roleFilter),
          )
          .map((r) => r.key),
      );
      const visible = new Set<string>();
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (!match.has(r.key)) continue;
        visible.add(r.key);
        for (let d = 0; d < r.depth; d++) visible.add(pathKey(r.path.slice(0, d + 1)));
        for (let j = i + 1; j < rows.length && rows[j].depth > r.depth; j++) visible.add(rows[j].key);
      }
      filtered = rows.filter((r) => visible.has(r.key));
    }
    if (!this.plugin.settings.hideCompleted) return filtered;
    // Completed filter composes with the role filter; both preserve the tree (ancestors of
    // active rows stay, completed-only subtrees disappear)
    // 已完成过滤与角色过滤叠加；两者都保树（活跃行的祖先保留，纯已完成子树隐藏）
    const kept = keepKeysHidingCompleted(filtered);
    return filtered.filter((r) => kept.has(r.key));
  }

  /**
   * bar semantics: the start follows the first record, the end follows status; not started = gray plan-window bar.
   *
   * 横条语义：起点跟首记录走、终点跟状态走；未开始 = 计划窗口灰条
   */
  private barSpec(row: GanttRow, today: number): BarSpec | null {
    const planStart = row.planStart !== undefined ? parseDay(row.planStart) : undefined;
    const planEnd = row.planEnd !== undefined ? parseDay(row.planEnd) : undefined;
    switch (row.status) {
      case "未开始": {
        if (planStart === undefined || planEnd === undefined) return null;
        let end = planEnd;
        if (end < planStart) end = planStart;
        const hover =
          planEnd >= today
            ? t("gantt.hover.daysUntilPlanEnd", { days: planEnd - today })
            : t("gantt.hover.planEndPast", { days: today - planEnd });
        return { start: planStart, end, color: STATUS_COLORS["未开始"], hover };
      }
      case "进行中": {
        const start = row.firstRecordDay ?? today;
        const hover =
          planEnd !== undefined
            ? planEnd >= today
              ? t("gantt.hover.daysLeft", { days: planEnd - today })
              : t("gantt.hover.overdue", { days: today - planEnd })
            : t("gantt.hover.startToToday", { date: dayToString(start) });
        return { start, end: Math.max(today, start), color: STATUS_COLORS["进行中"], hover };
      }
      case "阻塞": {
        const start = row.firstRecordDay ?? today;
        const blocked = row.blockedDay ?? start;
        return {
          start,
          end: Math.max(today, start),
          color: STATUS_COLORS["阻塞"],
          hover: t("gantt.hover.blockedSince", { date: dayToString(blocked) }),
        };
      }
      case "已完成": {
        const start = row.firstRecordDay ?? today;
        const done = row.completedDay ?? row.lastRecordDay ?? start;
        let hover = t("gantt.hover.completedOn", { date: dayToString(done) });
        if (planEnd !== undefined) {
          const diff = planEnd - done;
          hover =
            diff > 0
              ? t("gantt.hover.finishedEarly", { days: diff })
              : diff < 0
                ? t("gantt.hover.finishedLate", { days: -diff })
                : t("gantt.hover.onTime");
        }
        return { start, end: Math.max(done, start), color: STATUS_COLORS["已完成"], hover };
      }
    }
  }

  private render(): void {
    const content = this.contentEl;
    content.empty();
    content.addClass("prismlog-gantt");
    // Font size: root font size = md body × settings scale (styles.css reads --pl-scale)
    // 字号：根字号 = md 正文 × 设置缩放（styles.css 读 --pl-scale）
    content.style.setProperty("--pl-scale", uiScaleRatio(this.plugin.settings.uiScale));
    // Work-item column width: persisted setting, draggable from the header edge
    // 工作项列宽：持久化设置，可从表头右缘拖动
    content.style.setProperty(
      "--pl-label-width",
      `${clampLabelWidth(this.plugin.settings.ganttLabelWidth)}px`,
    );

    // ---- Toolbar ----
    // ---- 工具栏 ----
    const toolbar = content.createDiv("pl-toolbar");
    const scaleSel = toolbar.createEl("select", { cls: "dropdown" });
    scaleSel.add(new Option(t("gantt.scale.week"), "28"));
    scaleSel.add(new Option(t("gantt.scale.month"), "10"));
    scaleSel.value = String(this.dayWidth);
    scaleSel.onchange = () => {
      this.dayWidth = Number(scaleSel.value);
      this.render();
    };

    const roleSet = new Set<string>();
    for (const it of this.rows) {
      if (it.roles.length) it.roles.forEach((r) => roleSet.add(r));
      else roleSet.add(FILTER_UNCATEGORIZED);
    }
    // Sentinel display words (value/label separation): the dropdown value stays the sentinel constant, the label comes from the dictionary
    // 哨兵值显示词（值/标签分离）：下拉 value 恒为哨兵常量，label 走词典
    const roleDisplay = (r: string): string =>
      r === FILTER_UNCATEGORIZED ? t("filter.uncategorized") : r;
    const roleSel = toolbar.createEl("select", { cls: "dropdown" });
    roleSel.add(new Option(t("gantt.filter.role", { role: t("filter.all") }), FILTER_ALL));
    // Keep the sentinel last (it must not jump to the front of the alphabetical order)
    // 哨兵保持最后（不随字母序跳到最前）
    const roleOptions = [...roleSet].filter((r) => r !== FILTER_UNCATEGORIZED).sort();
    if (roleSet.has(FILTER_UNCATEGORIZED)) roleOptions.push(FILTER_UNCATEGORIZED);
    for (const r of roleOptions) {
      roleSel.add(new Option(t("gantt.filter.role", { role: roleDisplay(r) }), r));
    }
    roleSel.value = this.roleFilter;
    if (![...roleSet, FILTER_ALL].includes(this.roleFilter)) roleSel.value = FILTER_ALL;
    // Filtering during sort would hide rows, making the row order incomplete
    // 排序期间过滤会隐藏行，行序将不完整
    roleSel.disabled = this.sortMode;
    roleSel.onchange = () => {
      this.roleFilter = roleSel.value;
      this.render();
    };

    // Hide completed: persisted in plugin settings; disabled during sort (sorting must cover all
    // rows, and the role filter is disabled there for the same reason)
    // 隐藏已完成：持久化在插件设置；排序期间禁用（排序要覆盖全部行，角色过滤同理）
    const hideDoneLabel = toolbar.createEl("label", { cls: "pl-check" });
    const hideDoneBox = hideDoneLabel.createEl("input", { type: "checkbox" });
    hideDoneBox.checked = this.plugin.settings.hideCompleted;
    hideDoneBox.disabled = this.sortMode;
    hideDoneLabel.createSpan({ text: t("gantt.filter.hideCompleted") });
    hideDoneBox.onchange = () => {
      this.plugin.settings.hideCompleted = hideDoneBox.checked;
      void this.plugin.saveSettings();
      this.render();
    };

    const todayBtn = toolbar.createEl("button", { text: t("gantt.btn.today") });
    todayBtn.onclick = () => this.scrollToToday();

    const ledgerBtn = toolbar.createEl("button", { text: t("gantt.btn.openLedger") });
    ledgerBtn.onclick = () => void openLedgerTab(this.app, this.leaf);

    const newBtn = toolbar.createEl("button", { text: t("action.newWorkItem"), cls: "mod-cta" });
    newBtn.onclick = () => this.plugin.openCreateModal();

    // Sort-mode toggle: on entry a drag handle appears at every row head (same-level reorder only); on exit the ledger row order is written back once
    // 排序模式开关：进入后所有行首出现拖拽手柄（限同级重排），退出时台账行序一次写回
    const sortBtn = toolbar.createEl("button", {
      text: this.sortMode ? t("gantt.btn.sortDone") : t("gantt.btn.sort"),
      cls: this.sortMode ? "pl-sortbtn is-on" : "pl-sortbtn",
      title: t("gantt.sort.tooltip"),
    });
    sortBtn.disabled = !this.rows.length;
    sortBtn.onclick = () => void this.toggleSortMode();
    // Disable ledger-mutating entries during sort (a write-back would interrupt the pending row order mid-drag)
    // 排序期间禁用会改台账的入口（写回会打断拖拽中的待写行序）
    newBtn.disabled = this.sortMode;

    // Plan/actual display scheme (persisted in plugin settings, swappable like a theme)
    // Low-frequency item moved to the far right of the toolbar row, decoupled from the frequent buttons on the left (pl-push = margin-left:auto)
    // 计划/实际显示方案（持久化在插件设置，像 theme 一样可换）
    // 低频项移到工具行最右侧，与左侧常用按钮区脱开（pl-push = margin-left:auto）
    const schemeSel = toolbar.createEl("select", { cls: "dropdown pl-push" });
    // {name} receives the scheme display word (gantt.scheme.{id}.name dictionary entry)
    // {name} 传方案显示词（gantt.scheme.{id}.name 词典词条）
    for (const s of GANTT_SCHEMES)
      schemeSel.add(new Option(t("gantt.filter.scheme", { name: ganttSchemeLabel(s.id, "name") }), s.id));
    const schemeId = GANTT_SCHEMES.some((s) => s.id === this.plugin.settings.ganttScheme)
      ? this.plugin.settings.ganttScheme
      : GANTT_SCHEMES[0].id;
    schemeSel.value = schemeId;
    schemeSel.title = ganttSchemeLabel(schemeId, "desc");
    schemeSel.onchange = () => {
      this.plugin.settings.ganttScheme = schemeSel.value;
      void this.plugin.saveSettings();
      this.render();
    };

    // Shallow settings entry: the top-right gear goes straight to plugin settings (the original deep path is kept)
    // 设置浅入口：右上角齿轮直达插件设置（原深层路径保留）
    const gearBtn = toolbar.createEl("button", { cls: "pl-gear", title: t("app.openSettings") });
    setIcon(gearBtn, "settings");
    gearBtn.onclick = () => this.plugin.openSettings();

    // Sort mode expands all and renders by the pending row order; normal mode filters by role (tree kept intact)
    // 排序模式展开全部并按待写行序渲染；常规模式按角色过滤（保树完整）
    const rows = this.sortMode ? this.orderedRows() : this.filterRows(this.rows);

    if (!this.rows.length) {
      content.createDiv({
        cls: "pl-empty",
        // {newBtn} shares the key with the CTA button (action.newWorkItem)
        // {newBtn} 与 CTA 按钮同源键（action.newWorkItem）
        text: t("gantt.empty.noItems", {
          newBtn: t("action.newWorkItem"),
          ledger: ledgerPath(this.app),
        }),
      });
      return;
    }

    const today = todayString();
    const todayDay = parseDay(today);

    // Current scheme (settings is the single fact source; an unknown id falls back to the default)
    // 当前方案（设置是唯一事实源；未知 id 回落默认）
    const scheme =
      GANTT_SCHEMES.find((s) => s.id === this.plugin.settings.ganttScheme) ?? GANTT_SCHEMES[0];
    // Heatmap divisor: one clamp per render, shared by every row
    // 热力除数：每次渲染夹紧一次，全行共用
    const dailyHours = clampDailyWorkHours(this.plugin.settings.dailyWorkHours);
    // Calendar-header day totals (work-hour heatmap only): sum the depth-0 rows, whose rolled-up
    // maps already contain every descendant, so each hour is counted exactly once. Computed from
    // the full tree (this.rows), so role/hide-completed filters never change the day's fact.
    // 日历表头当日总计（仅工时热力）：把所有第一层行相加——第一层的汇总映射已含全部后代，
    // 每小时正好计一次。取完整树（this.rows）计算，角色过滤/隐藏已完成不影响「当天事实」。
    const dayTotals = scheme.id === "hours" ? dayHourTotals(this.rows) : null;

    // ---- Timeline range (one week padded on both ends; rows without dates that never started are excluded) ----
    // ---- 时间轴范围（前后各留一周；未开始无日期的行不参与） ----
    const dayCandidates: number[] = [todayDay];
    for (const it of rows) {
      if (it.planStart) dayCandidates.push(parseDay(it.planStart));
      if (it.planEnd) dayCandidates.push(parseDay(it.planEnd));
      for (const k of [it.firstRecordDay, it.completedDay, it.blockedDay, it.lastRecordDay]) {
        if (k !== undefined) dayCandidates.push(k);
      }
    }
    this.viewStart = weekStartDay(Math.min(...dayCandidates)) - 7;
    this.viewEnd = weekStartDay(Math.max(...dayCandidates)) + 13;
    const totalDays = this.viewEnd - this.viewStart + 1;
    const trackWidth = totalDays * this.dayWidth;
    const leftPct = (s: number) => ((s - this.viewStart) / totalDays) * 100;
    const widthPct = (s: number, e: number) => ((e - s + 1) / totalDays) * 100;

    const scroll = content.createDiv("pl-scroll");
    // Sticky header: both header rows live in one sticky wrapper so vertical scrolling never moves them
    // 吸顶表头：两行表头放在同一个 sticky 容器里，纵向滚动时不动
    const head = scroll.createDiv("pl-head");

    // ---- Month header ----
    // ---- 月份表头 ----
    const headerRow = head.createDiv("pl-row pl-header");
    const headerLabel = headerRow.createDiv("pl-label");
    headerLabel.setText(t("gantt.header.workItems"));
    // Column resize handle: drag the header's right edge; width clamps and persists in settings
    // 列宽拖动手柄：拖动表头右缘；宽度夹紧并持久化到设置
    const resizeHandle = headerLabel.createSpan({ cls: "pl-label-resize" });
    resizeHandle.title = t("gantt.header.resizeHint");
    resizeHandle.addEventListener("pointerdown", (ev: PointerEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      const startX = ev.clientX;
      const startWidth = clampLabelWidth(this.plugin.settings.ganttLabelWidth);
      let latest = startWidth;
      const onMove = (move: PointerEvent) => {
        latest = clampLabelWidth(startWidth + move.clientX - startX);
        content.style.setProperty("--pl-label-width", `${latest}px`);
      };
      const finish = () => {
        resizeHandle.removeEventListener("pointermove", onMove);
        resizeHandle.removeEventListener("pointerup", finish);
        resizeHandle.removeEventListener("pointercancel", finish);
        this.plugin.settings.ganttLabelWidth = latest;
        void this.plugin.saveSettings();
      };
      resizeHandle.setPointerCapture(ev.pointerId);
      resizeHandle.addEventListener("pointermove", onMove);
      resizeHandle.addEventListener("pointerup", finish);
      resizeHandle.addEventListener("pointercancel", finish);
    });
    // Double-click resets to the default width
    // 双击恢复默认列宽
    resizeHandle.addEventListener("dblclick", (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.plugin.settings.ganttLabelWidth = DEFAULT_LABEL_WIDTH;
      content.style.setProperty("--pl-label-width", `${DEFAULT_LABEL_WIDTH}px`);
      void this.plugin.saveSettings();
    });
    const headTrack = headerRow.createDiv("pl-track");
    headTrack.style.width = `${trackWidth}px`;
    let cur = this.viewStart;
    while (cur <= this.viewEnd) {
      const month = dayToString(cur).slice(0, 7);
      let end = cur;
      while (end + 1 <= this.viewEnd && dayToString(end + 1).slice(0, 7) === month) end++;
      const seg = headTrack.createDiv("pl-month");
      const segWidth = (end - cur + 1) * this.dayWidth;
      seg.style.width = `${segWidth}px`;
      // Narrow slices (the view starts/ends mid-month) show only the month number; full YYYY-MM stays in the tooltip.
      // 窄月份段（视图从月中开始/结束）只显示月份数字；完整 YYYY-MM 留在悬停提示里。
      seg.setText(segWidth >= 56 ? month : segWidth >= 18 ? month.slice(5) : "");
      seg.title = month;
      cur = end + 1;
    }

    // ---- Day header ----
    // ---- 日表头 ----
    const daysRow = head.createDiv("pl-row pl-days");
    daysRow.createDiv("pl-label");
    const dayTrack = daysRow.createDiv("pl-track");
    dayTrack.style.width = `${trackWidth}px`;
    // Highlight the day column header on hover
    // 悬停时按日高亮列头
    const dayHeaderCells = new Map<number, HTMLElement>();
    for (let d = this.viewStart; d <= this.viewEnd; d++) {
      const s = dayToString(d);
      const cell = dayTrack.createDiv("pl-day");
      cell.style.width = `${this.dayWidth}px`;
      cell.setText(s.slice(8));
      const dow = new Date(d * 86400000).getUTCDay();
      const isWeekend = dow === 0 || dow === 6;
      if (isWeekend) cell.addClass("pl-weekend");
      if (s === today) cell.addClass("pl-today");
      // Work-hour heatmap only: every calendar day shows its day total on hover (no pass/fail
      // wording - the corner check alone marks reaching the target). Weekdays also show the
      // target and get the check when reached; weekends have no target, so their hover shows
      // only the filled hours and they never get a check.
      // 仅工时热力方案：日历每一天悬停都显示当日合计（不写达标/未达标字样——是否达标只由
      // 右下角对勾表达）。工作日同时显示目标且合计 ≥ 目标时打勾；周末没有目标，悬停只显示
      // 填写的工时，且一律不打勾。
      if (dayTotals) {
        const total = dayTotals.get(d) ?? 0;
        if (isWeekend) {
          cell.title = t("gantt.hours.dayWeekendTotal", {
            date: s,
            hours: formatHours(total),
          });
        } else {
          if (total >= dailyHours) cell.addClass("pl-day-full");
          cell.title = t("gantt.hours.dayTotal", {
            date: s,
            hours: formatHours(total),
            target: formatHours(dailyHours),
          });
        }
      }
      dayHeaderCells.set(d, cell);
    }

    // ---- Rows (tree indentation, collapsible parents; sort mode expands all and replaces carets with drag handles) ----
    // ---- 行（树形缩进，父项可折叠；排序模式下展开全部、行首手柄取代三角） ----
    // Pale vertical hover-date band on each row's track
    // 每行轨道的悬停日期竖带
    const hoverBands: HTMLElement[] = [];
    // Depth of the collapsed parent: deeper rows after it are hidden
    // 折叠的父项深度：其后更深行隐藏
    let hideBelow: number | null = null;
    // Drag shared state (rebuilt on every render): the current drag row and the drop marker
    // 拖拽共享态（每次 render 重建）：当前拖拽行与落点标记
    let dragEl: HTMLElement | null = null;
    let dropEl: HTMLElement | null = null;
    let dropBelow = false;
    const clearDropMark = () => {
      if (dropEl) {
        dropEl.removeClass("pl-drop-above");
        dropEl.removeClass("pl-drop-below");
        dropEl = null;
      }
    };
    if (this.sortMode) this.sortRows = [];
    for (let i = 0; i < rows.length; i++) {
      const it = rows[i];
      if (!this.sortMode && hideBelow !== null) {
        if (it.depth > hideBelow) continue;
        hideBelow = null;
      }
      const hasChildren = i + 1 < rows.length && rows[i + 1].depth > it.depth;
      const isCollapsed = !this.sortMode && hasChildren && this.collapsed.has(it.key);
      if (isCollapsed) hideBelow = it.depth;

      const row = scroll.createDiv("pl-row pl-item-row");
      const label = row.createDiv("pl-label");
      // Uniform indent rule: one Chinese-character width per level (1em scales with font size, consistent chart-wide; the caret placeholder sits outside it)
      // 层级缩进统一规则：每级 1 个中文字符宽（1em 随字号缩放，全图一致；三角占位在其外）
      label.style.setProperty("--pl-depth", String(it.depth));
      if (this.sortMode) {
        // The drag handle occupies the caret-width slot: same-level alignment survives sort mode; dragging moves only DOM and in-memory order
        // 拖拽手柄占用三角等宽槽：同级对齐不被排序模式破坏；拖拽只动 DOM 与内存序
        const handle = label.createSpan({ cls: "pl-caret pl-handle", text: "⋮⋮" });
        handle.setAttr("draggable", "true");
        handle.setAttr("title", t("gantt.sort.handleTooltip"));
        this.sortRows.push({
          key: it.key,
          depth: it.depth,
          parentKey: pathKey(it.path.slice(0, -1)),
          el: row,
        });
        handle.addEventListener("dragstart", (e) => {
          dragEl = row;
          row.addClass("pl-dragging");
          if (e.dataTransfer) {
            e.dataTransfer.setData("text/plain", it.title);
            e.dataTransfer.effectAllowed = "move";
            // Drag image from the label column (the whole row is too wide)
            // 拖影用标签列（整行太宽）
            e.dataTransfer.setDragImage(label, 30, 12);
          }
        });
        handle.addEventListener("dragend", () => {
          row.removeClass("pl-dragging");
          dragEl = null;
          clearDropMark();
        });
        row.addEventListener("dragover", (e) => {
          if (!dragEl || dragEl === row) return;
          const drag = this.sortRows.find((r) => r.el === dragEl);
          // Same level only: the target and the dragged item must share the parent chain (same depth, same parent), otherwise unresponsive (deny cursor shown)
          // 限同级：目标与拖拽项必须同父链（同深度同父），否则不响应（显示禁止光标）
          if (!drag || drag.depth !== it.depth || drag.parentKey !== pathKey(it.path.slice(0, -1)))
            return;
          e.preventDefault();
          if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
          const tIdx = this.sortRows.findIndex((r) => r.el === row);
          const rect = row.getBoundingClientRect();
          const below = e.clientY > rect.top + rect.height / 2;
          let markEl: HTMLElement = row;
          if (below) {
            // Drop below the target's half: insert after its entire visible subtree (gaps between parent and child rows cannot receive drops, keeping DFS contiguous)
            // 落点在目标下半：插到其整个可见子树之后（父子的行间空隙落不进，保 DFS 连续）
            let end = tIdx + 1;
            while (end < this.sortRows.length && this.sortRows[end].depth > it.depth) end++;
            if (end - 1 > tIdx) markEl = this.sortRows[end - 1].el;
          }
          if (dropEl !== markEl || dropBelow !== below) {
            clearDropMark();
            dropEl = markEl;
            dropBelow = below;
            markEl.addClass(below ? "pl-drop-below" : "pl-drop-above");
          }
        });
        row.addEventListener("dragleave", () => {
          if (dropEl) clearDropMark();
        });
        row.addEventListener("drop", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const from = dragEl;
          const target = dropEl;
          const below = dropBelow;
          clearDropMark();
          if (from) from.removeClass("pl-dragging");
          dragEl = null;
          if (from && target) this.moveSortRows(from, target, below);
        });
      } else if (hasChildren) {
        const caret = label.createSpan({ cls: "pl-caret", text: isCollapsed ? "▶" : "▼" });
        caret.onclick = (ev) => {
          ev.stopPropagation();
          if (isCollapsed) this.collapsed.delete(it.key);
          else this.collapsed.add(it.key);
          this.render();
        };
      } else {
        // Caret placeholder separated from text indent: rows without a caret get an equal-width empty placeholder, so text starts align
        // 三角占位与文字缩进分离：无三角的同级行补等宽空占位，文字起点恒一致
        label.createSpan({ cls: "pl-caret" });
      }
      label.createSpan({ cls: "pl-title", text: it.title });
      // Row status action: one click writes today's `完成` / `重开` content line under this item
      // (the same weekly-note write channel as the Gantt cell click). Hidden during sort mode,
      // where ledger/weekly-note writes would interrupt the pending row order.
      // 行状态操作：一键把今天的 `完成` / `重开` 内容行写到本项下
      // （与甘特点击日格同一周记写通道）。排序模式隐藏——写回会打断待写行序。
      if (!this.sortMode) {
        const isDone = it.status === "已完成";
        label.addClass("pl-has-status");
        const statusBtn = label.createEl("button", { cls: "pl-row-status" });
        statusBtn.title = isDone ? t("gantt.row.reopen") : t("gantt.row.markDone");
        setIcon(statusBtn, isDone ? "rotate-ccw" : "check");
        statusBtn.onclick = (ev) => {
          ev.stopPropagation();
          void this.plugin.toggleItemDone(it);
        };
      }
      // {sortDone} shares the key with the sort button (gantt.btn.sortDone); type/status are display
      // surface: typeLabel/statusLabel mapping, zh = canonical value verbatim. The project
      // name passes through as the data word, except the canonical uncategorized word, which is display
      // surface (same inline mapping as the role dropdown); the type segment is omitted when the type
      // is empty (no empty segment or doubled separator); weeks join via listJoin (locale-aware
      // separator)
      // {sortDone} 与排序按钮同源键（gantt.btn.sortDone）；类型/状态为显示面：
      // typeLabel/statusLabel 映射，zh = 规范值逐字。项目名按数据词透传，唯「未分类」
      // 规范数据词属显示面（与角色下拉同款内联映射）；类型为空时省略类型段（不出空段、
      // 不留多余分隔符）；周列举经 listJoin 连接（locale 相关分隔符）
      const planInfo =
        it.planStart || it.planEnd
          ? t("gantt.title.planInfo", { start: it.planStart ?? "?", end: it.planEnd ?? "?" })
          : t("gantt.title.noPlan");
      const projectLabel =
        it.project === UNCATEGORIZED_WORD ? t("filter.uncategorized") : it.project;
      const typePart = it.type ? " · " + typeLabel(it.type) : "";
      const rolesPart = it.roles.length ? " · " + it.roles.join("/") : "";
      label.title =
        `${projectLabel}${typePart}${rolesPart}` +
        ` · ${statusLabel(it.status)}${planInfo}` +
        (it.weeks.length ? t("gantt.title.recordedIn", { weeks: listJoin(it.weeks) }) : "") +
        (this.sortMode
          ? t("gantt.title.sortModeHint", { sortDone: t("gantt.btn.sortDone") })
          : t("gantt.title.clickHint"));
      // Pause row-title editing / timeline row-adding entries during sort (ledger/weekly-note writes would interrupt the pending row order)
      // 排序期间暂停行标题编辑/时间轴补行入口（写台账/周记会打断待写行序）
      if (!this.sortMode) label.onclick = () => void this.plugin.openEditModal(it);

      const track = row.createDiv("pl-track");
      track.style.width = `${trackWidth}px`;

      // Hover vertical positioning: besides the row background (horizontal), add a pale vertical band for the day (vertical), bottom layer so bars stay visible
      // 悬停纵向定位：行底色（横向）之外补当日淡色竖带（纵向），置底层不挡横条
      const band = track.createDiv("pl-col-hover");
      band.style.width = `${this.dayWidth}px`;
      hoverBands.push(band);

      // Today vertical line
      // 今天竖线
      const line = track.createDiv("pl-today-line");
      line.style.left = `${leftPct(todayDay)}%`;

      // Plan/actual display scheme (swappable presentation; fact source = barSpec + plan window)
      // 计划/实际显示方案（展示层可换；事实源 = barSpec + 计划窗口）
      scheme.render({
        row: it,
        bar: this.barSpec(it, todayDay),
        plan: {
          start: it.planStart !== undefined ? parseDay(it.planStart) : undefined,
          end: it.planEnd !== undefined ? parseDay(it.planEnd) : undefined,
        },
        today: todayDay,
        hoursByDay: it.hoursByDay,
        dailyHours,
        viewStart: this.viewStart,
        viewEnd: this.viewEnd,
        track,
        leftPct,
        widthPct,
        xPx: (day) => (day - this.viewStart + 0.5) * this.dayWidth,
      });

      // Click any day cell in a row (bars included) → open that day's weekly note and auto-fill rows (paused during sort mode)
      // 点击行的任意日格（含横条）→ 打开该日所在周的周记并自动补行（排序模式中暂停）
      track.onclick = (ev) => {
        if (this.sortMode) return;
        const rect = track.getBoundingClientRect();
        const offset = ev.clientX - rect.left;
        const day = Math.min(
          this.viewEnd,
          Math.max(this.viewStart, this.viewStart + Math.floor(offset / this.dayWidth)),
        );
        void this.openDayLog(it, day);
      };
    }

    // Hover cross-positioning: hovering the calendar area shows the day's pale vertical band on every row track + a synced day-header highlight
    // 悬停交叉定位：悬停日历区时全行轨道显示当日淡色竖带 + 日表头同步高亮
    let hoverDay: number | null = null;
    const setHoverDay = (day: number | null) => {
      if (day === hoverDay) return;
      if (hoverDay !== null) dayHeaderCells.get(hoverDay)?.removeClass("pl-hover-col");
      hoverDay = day;
      for (const band of hoverBands) {
        if (day === null) {
          band.removeClass("is-active");
          continue;
        }
        band.style.left = `${((day - this.viewStart) / totalDays) * 100}%`;
        band.addClass("is-active");
      }
    };
    scroll.addEventListener("mousemove", (ev) => {
      const rect = dayTrack.getBoundingClientRect();
      // Row tracks and the day-header track share the same left edge; convert via the header rect
      // 各行轨道与日表头轨道左缘对齐，用表头矩形换算
      const rel = ev.clientX - rect.left;
      if (rel < 0 || rel >= trackWidth) return setHoverDay(null);
      setHoverDay(this.viewStart + Math.floor(rel / this.dayWidth));
    });
    scroll.addEventListener("mouseleave", () => setHoverDay(null));

    this.scrollToToday();
  }

  // ---------- Sort mode (handle dragging; the ledger row order is written back once on exit) ----------
  // ---------- 排序模式（手柄拖拽，退出时台账行序一次写回） ----------

  /**
   * Sort-mode toggle: enter = force full expansion and render handles; exit = batch write-back (failure notifies and rolls the UI back).
   *
   * 排序模式开关：进入 = 强制全量展开渲染手柄；退出 = 批量写回（失败提示并回滚界面）
   */
  private async toggleSortMode(): Promise<void> {
    if (!this.sortMode) {
      this.sortMode = true;
      this.sortOrder = null;
      this.sortRows = [];
      this.sortSavedFilter = this.roleFilter;
      // Sorting must cover all work items: hidden filtered-out rows would sort wrongly
      // 排序要覆盖全部工作项：过滤掉的隐藏行不参与会排错
      this.roleFilter = FILTER_ALL;
      this.collapsed.clear();
      this.render();
      return;
    }
    // ---- Exit: write the pending row order back to the ledger in one shot (dragging only ever touched the DOM) ----
    // ---- 退出：把待写行序一次写回台账（拖拽过程只动过 DOM） ----
    const newOrder = (this.sortOrder ?? this.rows.map((r) => r.key)).slice();
    const oldOrder = this.rows.map((r) => r.key);
    this.sortMode = false;
    this.sortOrder = null;
    this.sortRows = [];
    if (this.sortSavedFilter !== null) {
      this.roleFilter = this.sortSavedFilter;
      this.sortSavedFilter = null;
    }
    if (newOrder.join("\n") === oldOrder.join("\n")) {
      // Order untouched: no file write
      // 没动过顺序：不写文件
      this.render();
      return;
    }
    try {
      await ledgerReorder(this.app, newOrder);
    } catch (err) {
      // Write-back failure: rebuild the UI from the in-memory original ledger order (rollback); the ledger decides the row order.
      // Rejection strings (reorderLedgerRows' raw errors) map to display words (zh = verbatim); unmapped ones (vault
      // write failures etc.) pass through; the hasOwnProperty guard prevents accidental prototype-chain key hits
      // 写回失败：界面按内存中的台账原序重建（回滚），行序以台账为准。
      // 拒绝串（reorderLedgerRows 的 error 原串）经映射表换显示词（zh = 原串逐字），
      // 未命中映射（vault 写失败等）原样透传；hasOwnProperty 守卫防原型链键误命中
      const raw = String((err as Error)?.message ?? err);
      const message = Object.prototype.hasOwnProperty.call(REORDER_ERROR_KEYS, raw)
        ? t(REORDER_ERROR_KEYS[raw])
        : raw;
      new Notice(t("notice.sortWriteFailed", { message }));
      this.render();
      return;
    }
    // Success: re-read from disk (vault modify also triggers a refresh; this refreshes immediately)
    // 成功：从磁盘重读（vault modify 也会触发刷新，这里即时刷一次）
    await this.refresh();
  }

  /**
   * Row order in sort mode: apply the pending order (used only if the key multisets match; a mismatch = the ledger was externally changed, discard and fall back).
   *
   * 排序模式的行序：挂待写序（键多集一致才用；对不上 = 台账被外部改过，弃用回原序）
   */
  private orderedRows(): GanttRow[] {
    if (!this.sortOrder) return this.rows;
    const pool = new Map<string, GanttRow[]>();
    for (const r of this.rows) {
      const q = pool.get(r.key);
      if (q) q.push(r);
      else pool.set(r.key, [r]);
    }
    const seq: GanttRow[] = [];
    for (const k of this.sortOrder) {
      const q = pool.get(k);
      if (!q || !q.length) return this.rows;
      seq.push(q.shift()!);
    }
    for (const q of pool.values()) if (q.length) return this.rows;
    return seq;
  }

  /**
   * Row-order move within sort mode (the dragged item together with its subtree block; only DOM and in-memory order change; write-back happens in batch on exit).
   *
   * 排序模式内的行序搬移（拖拽项连同子树块；只动 DOM 与内存序，写回在退出时批量进行）
   */
  private moveSortRows(fromEl: HTMLElement, targetEl: HTMLElement, below: boolean): void {
    const rows = this.sortRows;
    const from = rows.findIndex((r) => r.el === fromEl);
    let to = rows.findIndex((r) => r.el === targetEl);
    if (from < 0 || to < 0 || from === to) return;
    const depth = rows[from].depth;
    // The dragged item moves together with its subtree (in expanded state the subtree = the contiguous deeper rows that follow)
    // 拖拽项连同其子树整体搬移（展开态下子树 = 其后连续更深行）
    let end = from + 1;
    while (end < rows.length && rows[end].depth > depth) end++;
    const slice = rows.splice(from, end - from);
    to = rows.findIndex((r) => r.el === targetEl);
    // Theoretically unreachable (the target is not inside the dragged subtree, so it must still be among the remaining rows)
    // 理论不可达（目标不在拖拽子树内，必仍在剩余行中）
    if (to < 0) return;
    if (below) {
      // Drop below the target's half: insert after the target's entire visible subtree (gaps inside the subtree cannot receive drops, keeping DFS contiguous)
      // 目标下半落点：插到目标整个可见子树之后（子树内空隙落不进，保 DFS 连续）
      let tend = to + 1;
      while (tend < rows.length && rows[tend].depth > rows[to].depth) tend++;
      to = tend;
    }
    rows.splice(to, 0, ...slice);
    this.sortOrder = rows.map((r) => r.key);
    const scroll = this.contentEl.querySelector<HTMLElement>(".pl-scroll");
    // Re-append the row elements in the new order
    // 按新序重挂行元素
    if (scroll) for (const r of rows) scroll.appendChild(r.el);
  }

  /**
   * Open the weekly note of the week containing day, ensuring the "day title + ancestor-chain titles" exist (no `- ` pre-written);
   * the cursor lands by the three rules.
   *
   * 打开 day 所在周的周记，确保"日标题 + 祖先链标题"存在（不预写 `- `），光标按三规则落位
   */
  private async openDayLog(row: GanttRow, day: number): Promise<void> {
    const monday = weekStartDay(day);
    try {
      const ref = await ensureDayEntry(this.app, monday, day, row.path);
      await openAtLine(this.app, ref.path, ref.line, ref.ch, true);
      // Landing flash: once the jump completes, the target line's background flashes once (1s fade-out) to lock the landing spot at a glance (zero document writes)
      // 落点闪烁：跳转完成后目标行背景闪一下（1 秒淡出），一眼锁定落点（零文档写入）
      flashLine(this.app, ref.path, ref.line);
    } catch (err) {
      new Notice(t("notice.logWriteFailed", { message: String((err as Error)?.message ?? err) }));
    }
  }

  private scrollToToday(): void {
    const scrollEl = this.contentEl.querySelector<HTMLElement>(".pl-scroll");
    if (!scrollEl) return;
    const offset = (parseDay(todayString()) - this.viewStart) * this.dayWidth;
    const labelWidth = clampLabelWidth(this.plugin.settings.ganttLabelWidth);
    scrollEl.scrollLeft = Math.max(0, labelWidth + offset - scrollEl.clientWidth / 2);
  }
}
