import { ItemView, setIcon, WorkspaceLeaf } from "obsidian";
import { openAtLine, readWorld } from "./data";
import { statusLabel, t, typeLabel } from "./i18n";
import { flashLine } from "./editorDecor";
import type PrismLogPlugin from "./main";
import {
  buildWorkRecords,
  collectLogRefs,
  dayToString,
  deriveStatus,
  parseDay,
  pathKey,
  resolveLedger,
  STATUS_COLORS,
  STATUS_LIST,
  todayString,
  type LogRef,
  type Status,
} from "./model";
import { weekChipLabel } from "./weekChip";
import { uiScaleRatio } from "./uiScale";

export const VIEW_TYPE_LOG = "prismlog-log-view";

/**
 * Filter sentinel values (value/label separation): values are internal English keys used only for
 * comparison and the dropdown value; display words come from the dictionary; session state is not persisted and the
 * sentinel is never written into ledger data.
 *
 * 筛选哨兵值（值/标签分离）：值为内部英文键，仅参与比较与下拉 value；显示词走词典；
 * 会话态不持久化，哨兵绝不写入台账数据
 */
const FILTER_ALL = "__all__";
const FILTER_UNCATEGORIZED = "__uncategorized__";
/**
 * No-project fallback sentinel (projectOf's default bucket, doubling as a project-filter option value; display via the shared label.unlinkedLedger key). In-memory only, never written into ledger data.
 *
 * 无项目回退哨兵（projectOf 缺省桶，兼项目筛选选项值；显示走 label.unlinkedLedger 共享键）。仅存于内存，绝不写入台账数据
 */
const UNLINKED_PROJECT = "__unlinked__";

/**
 * Canonical uncategorized project word (the ledger's default project value, kept verbatim in data). The view layer
 * treats it as a display surface, so it maps to the dictionary like the filter sentinel; the two are distinct.
 *
 * 「未分类」规范数据词（台账项目缺省值，数据中逐字保留）。视图层视其为显示面，故与筛选哨兵同走词典映射；
 * 两者严格区分——哨兵只是内部键
 */
const UNCATEGORIZED_WORD = "未分类";

/**
 * Sentinel value → display word (value/label separation). Status words are display surface:
 * statusLabel mapping (dropdown option values are STATUS_LIST canonical values; filtering compares those canonical
 * values); the canonical uncategorized project word is display surface too and shares the same dictionary
 * word as the sentinel; other data words (roles/project names) pass through — statusLabel returns unknown values
 * verbatim.
 *
 * 哨兵值 → 显示词（值/标签分离）。状态词为显示面：statusLabel 映射
 * （下拉 option 值为 STATUS_LIST 规范值，筛选比较同样用这些规范值）；「未分类」规范数据词同属
 * 显示面，与哨兵共用同一词典词；其余数据词（角色/项目名）原样透传——statusLabel 对未知值恒原样返回。
 */
function filterValueLabel(value: string): string {
  if (value === FILTER_UNCATEGORIZED || value === UNCATEGORIZED_WORD)
    return t("filter.uncategorized");
  if (value === UNLINKED_PROJECT) return t("label.unlinkedLedger");
  return statusLabel(value);
}

/**
 * Merged group: all per-day entries of one work item (parent-chain path + title).
 *
 * 合并组：同一工作项（父链路径+标题）的全部按日条目
 */
interface LogGroup {
  /**
   * Match key (parent chain + title).
   *
   * 匹配键（父链 + 标题）
   */
  key: string;
  title: string;
  /**
   * Depth level (level 1 = 0, indented with the tree).
   *
   * 层级深度（一级 = 0，随树缩进）
   */
  depth: number;
  /**
   * Whether the path matches the ledger.
   *
   * 路径能否对上台账
   */
  linked: boolean;
  /**
   * In-group display order: by day ascending, same day by line number (the view re-sorts before rendering).
   *
   * 组内展示序：按日正序、同日按行号（渲染前由视图重排）
   */
  refs: LogRef[];
}

/**
 * Merge flat log entries into groups by work item (pure function).
 * Linked groups sort by ledgerOrder (resolveLedger's output order = ledger document order = Gantt row order),
 * with keys missing from the ledger appended at the end as a fallback; unlinked groups go into "unlinked" by
 * first-appearance order (most recently active first). In-group entries keep input order (the caller re-sorts by
 * day ascending, same day by line number, before rendering).
 *
 * 把平铺的日志条目按工作项合并成组（纯函数）。
 * 已关联组按 ledgerOrder（resolveLedger 输出序 = 台账文档顺序 = 甘特行序）排列，
 * 台账中缺位的键兜底追加在末尾；未关联组按首次出现序（最近活跃在前）归入「未关联」。
 * 组内条目保持传入顺序（调用方渲染前按日正序重排、同日按行号）。
 */
function groupLogRefs(
  refs: LogRef[],
  ledgerOrder: string[],
): { linked: LogGroup[]; unlinked: LogGroup[] } {
  const byKey = new Map<string, LogRef[]>();
  for (const r of refs) {
    const k = pathKey(r.path);
    const arr = byKey.get(k);
    if (arr) arr.push(r);
    else byKey.set(k, [r]);
  }
  const toGroup = (k: string): LogGroup => {
    const rs = byKey.get(k)!;
    return { key: k, title: rs[0].title, depth: rs[0].depth, linked: rs[0].linked, refs: rs };
  };
  const linked: LogGroup[] = [];
  const unlinked: LogGroup[] = [];
  const done = new Set<string>();
  for (const k of ledgerOrder) {
    if (!byKey.has(k) || done.has(k)) continue;
    done.add(k);
    linked.push(toGroup(k));
  }
  for (const k of byKey.keys()) {
    if (done.has(k)) continue;
    done.add(k);
    (byKey.get(k)![0].linked ? linked : unlinked).push(toGroup(k));
  }
  return { linked, unlinked };
}

/**
 * View 2: Work log — grouped by the work-item tree:
 * group order = ledger document order (consistent with the Gantt view, same source as mergeLedgerJournal);
 * in-group by day ascending, carrying each day's log content for the work item (data source = weekly-note
 * parsing via collectLogRefs); attribute info (project/type/roles/status/planned end) shows once under the title,
 * not per day; indentation follows the tree; entries whose paths do not match the ledger carry the "unlinked ledger"
 * badge and go into the "unlinked" group.
 *
 * 视图二：工作日志——按工作项树分组展示：
 * 组序 = 台账文档顺序（与甘特图一致，mergeLedgerJournal 同源）；组内按日正序
 * 挂该工作项每天的日志内容（数据源 = 周记解析，经 collectLogRefs）；
 * 属性类信息（项目/类型/角色/状态/计划结束）只在标题下展示一次，不按天重复；
 * 层级缩进随树；路径对不上台账的条目带"未关联台账"徽标并归入「未关联」组。
 */
export class LogView extends ItemView {
  private plugin: PrismLogPlugin;
  private allRefs: LogRef[] = [];
  private resolvedByKey = new Map<string, { project: string; roles: string[]; type: string; planEnd?: string }>();
  /**
   * Match keys in ledger document order (= Gantt row order; the sort basis for linked groups).
   *
   * 台账文档顺序的匹配键（= 甘特行序；已关联组的排序依据）
   */
  private resolvedOrder: string[] = [];
  private recordsByKey = new Map<string, { day: number; text: string }[]>();
  private filter = {
    search: "",
    from: "",
    to: "",
    project: FILTER_ALL,
    role: FILTER_ALL,
    status: FILTER_ALL,
  };

  constructor(leaf: WorkspaceLeaf, plugin: PrismLogPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_LOG;
  }
  getDisplayText(): string {
    return t("view.log.name");
  }
  getIcon(): string {
    return "list";
  }

  async onOpen(): Promise<void> {
    await this.refresh();
  }
  async onClose(): Promise<void> {}

  async refresh(): Promise<void> {
    const world = await readWorld(this.app);
    this.allRefs = collectLogRefs(world.days);
    const resolved = resolveLedger(world.items);
    this.resolvedByKey = new Map(
      resolved.map((r) => [
        r.key,
        {
          project: r.project,
          roles: r.roles,
          type: r.type,
          planEnd: r.planEndDay !== undefined ? dayToString(r.planEndDay) : undefined,
        },
      ]),
    );
    this.recordsByKey = buildWorkRecords(world.days);
    this.resolvedOrder = resolved.map((r) => r.key);
    this.render();
  }

  private statusOf(r: LogRef): Status | null {
    if (!r.linked) return null;
    return deriveStatus(this.recordsByKey.get(pathKey(r.path)) ?? [], parseDay(todayString())).status;
  }

  private projectOf(r: LogRef): string {
    return this.resolvedByKey.get(pathKey(r.path))?.project ?? UNLINKED_PROJECT;
  }

  private render(): void {
    const content = this.contentEl;
    content.empty();
    content.addClass("prismlog-log");
    // Font size: root font size = md body × settings scale (styles.css reads --pl-scale)
    // 字号：根字号 = md 正文 × 设置缩放（styles.css 读 --pl-scale）
    content.style.setProperty("--pl-scale", uiScaleRatio(this.plugin.settings.uiScale));

    // ---- Toolbar ----
    // ---- 工具栏 ----
    const toolbar = content.createDiv("pl-toolbar");
    const search = toolbar.createEl("input", {
      type: "search",
      placeholder: t("log.search.placeholder"),
      cls: "pl-search",
    });
    search.value = this.filter.search;
    search.oninput = () => {
      this.filter.search = search.value;
      this.renderList();
    };

    const date = (key: "from" | "to", placeholder: string) => {
      const input = toolbar.createEl("input", { type: "date" }) as HTMLInputElement;
      input.value = this.filter[key];
      input.onchange = () => {
        this.filter[key] = input.value;
        this.renderList();
      };
      input.placeholder = placeholder;
      return input;
    };
    date("from", t("log.filter.from"));
    date("to", t("log.filter.to"));

    // Dropdown options = the "{label}: value" templates (log.filter.allOption/option); values stay sentinel/data-word constants, label/option display words separated via filterValueLabel
    // 下拉选项 =「{label}：值」模板（log.filter.allOption/option）；值恒为哨兵/数据词常量，label/option 显示词经 filterValueLabel 分离
    const makeSel = (
      key: "project" | "role" | "status",
      options: string[],
      label: string,
    ) => {
      const sel = toolbar.createEl("select", { cls: "dropdown" });
      sel.add(new Option(t("log.filter.allOption", { label }), FILTER_ALL));
      for (const o of options) {
        sel.add(new Option(t("log.filter.option", { label, option: filterValueLabel(o) }), o));
      }
      sel.value = this.filter[key];
      if (![...options, FILTER_ALL].includes(this.filter[key])) sel.value = FILTER_ALL;
      sel.onchange = () => {
        this.filter[key] = sel.value;
        this.renderList();
      };
      return sel;
    };

    // Sentinels stay last in both dropdowns (alphabetical sort would push them to the front)
    // 两个下拉的哨兵保持最后（字母序会把哨兵挤到最前）
    const projectValues = [...new Set(this.allRefs.map((r) => this.projectOf(r)))];
    const projectOptions = projectValues.filter((p) => p !== UNLINKED_PROJECT).sort();
    if (projectValues.includes(UNLINKED_PROJECT)) projectOptions.push(UNLINKED_PROJECT);
    makeSel("project", projectOptions, t("log.filter.project"));
    const roleSet = new Set<string>();
    for (const r of this.allRefs) {
      const roles = this.resolvedByKey.get(pathKey(r.path))?.roles ?? [];
      if (r.linked && roles.length) roles.forEach((role) => roleSet.add(role));
      else roleSet.add(FILTER_UNCATEGORIZED);
    }
    const roleOptions = [...roleSet].filter((r) => r !== FILTER_UNCATEGORIZED).sort();
    if (roleSet.has(FILTER_UNCATEGORIZED)) roleOptions.push(FILTER_UNCATEGORIZED);
    makeSel("role", roleOptions, t("log.filter.role"));
    // Option values = STATUS_LIST canonical values (so filtering compares canonical values); display via filterValueLabel → statusLabel
    // 选项值 = STATUS_LIST 规范值（筛选比较用规范值），显示经 filterValueLabel → statusLabel
    makeSel("status", [...STATUS_LIST], t("log.filter.status"));

    const newBtn = toolbar.createEl("button", { text: t("action.newWorkItem"), cls: "mod-cta" });
    newBtn.onclick = () => this.plugin.openCreateModal();

    // Shallow settings entry: the top-right gear goes straight to plugin settings (the original deep path is kept)
    // 设置浅入口：右上角齿轮直达插件设置（原深层路径保留）
    const gearBtn = toolbar.createEl("button", {
      cls: "pl-gear pl-push",
      title: t("app.openSettings"),
    });
    setIcon(gearBtn, "settings");
    gearBtn.onclick = () => this.plugin.openSettings();

    this.listEl = content.createDiv("pl-log-list");
    this.renderList();
  }

  private listEl!: HTMLElement;

  private renderList(): void {
    const f = this.filter;
    // Filtering works per entry under "entry = day × work-item trace" (search/dates act on days, project/role/status on items)
    // 筛选按"条目 = 日 × 工作项痕迹"逐条过滤（搜索/日期作用于天，项目/角色/状态作用于项）
    const refs = this.allRefs
      .filter((r) => {
        const hit = r.title.toLowerCase().includes(f.search.toLowerCase());
        const inContent = r.content.some((c) =>
          c.toLowerCase().includes(f.search.toLowerCase()),
        );
        if (f.search && !hit && !inContent) return false;
        const date = dayToString(r.day);
        if (f.from && date < f.from) return false;
        if (f.to && date > f.to) return false;
        if (f.project !== FILTER_ALL && this.projectOf(r) !== f.project) return false;
        if (f.role !== FILTER_ALL) {
          const roles = this.resolvedByKey.get(pathKey(r.path))?.roles ?? [];
          if (f.role === FILTER_UNCATEGORIZED ? r.linked && roles.length > 0 : !roles.includes(f.role)) {
            return false;
          }
        }
        if (f.status !== FILTER_ALL && this.statusOf(r) !== f.status) return false;
        return true;
      })
      // In-group by day ascending (matches the weekly note's reading direction, reading down lands exactly on the group-head status); same day by line number
      // 组内按日正序（与周记原文阅读方向一致，读到底正好落在组头状态）；同日按行号
      .sort((a, b) => a.day - b.day || a.titleLine - b.titleLine);

    // Merged display: linked groups by ledger document order (Gantt row order), unlinked groups collected into "unlinked"
    // 合并展示：已关联组按台账文档顺序（甘特行序），未关联组收进「未关联」
    const { linked, unlinked } = groupLogRefs(refs, this.resolvedOrder);

    this.listEl.empty();
    this.listEl
      .createDiv("pl-count")
      .setText(t("log.count", { items: linked.length + unlinked.length, entries: refs.length }));

    if (!refs.length) {
      this.listEl.createDiv({ cls: "pl-empty", text: t("log.empty.noMatch") });
      return;
    }

    for (const g of linked) this.renderGroup(g);
    if (unlinked.length) {
      this.listEl.createDiv("pl-log-section").setText(t("log.section.unlinked"));
      for (const g of unlinked) this.renderGroup(g);
    }
  }

  /**
   * Render one work-item group: attributes shown once under the title; in-group by day ascending; week column first, date column after.
   *
   * 渲染一个工作项组：标题下属性只展示一次；组内按日正序、周列在前日期列在后
   */
  private renderGroup(g: LogGroup): void {
    const resolved = this.resolvedByKey.get(g.key);
    const status = this.statusOf(g.refs[0]);
    const group = this.listEl.createDiv("pl-log-group");

    const head = group.createDiv("pl-log-head");
    // Landing flash: dispatched only after openAtLine succeeds (the editor is already open); otherwise the target view is not yet registered and the dispatch is silent
    // 落点闪烁：openAtLine 成功（编辑器已开）后才派发，否则目标视图尚未注册、派发静默
    head.onclick = () =>
      void openAtLine(this.app, g.refs[0].file, g.refs[0].titleLine).then(() =>
        flashLine(this.app, g.refs[0].file, g.refs[0].titleLine),
      );

    const main = head.createDiv("pl-log-main");
    const title = main.createDiv("pl-log-title");
    title.style.paddingLeft = `${g.depth * 16}px`;
    if (g.depth > 0) title.createSpan({ cls: "pl-branch", text: "└ " });
    title.createSpan({ text: g.title });
    const meta = main.createDiv("pl-log-meta");
    if (resolved) {
      // Project chip is display surface too (value/label separation, closing the last gap):
      // filterValueLabel mapping (the dropdown options on this page already go through it);
      // inside `if (resolved)` project can never be the UNLINKED_PROJECT sentinel, so the
      // mapping is harmless to it
      // 项目 chip 同属显示面（值/标签分离，补上这一处）：filterValueLabel 映射（同页下拉项
      // 已走该映射）；`if (resolved)` 内 project 不可能是 UNLINKED_PROJECT 哨兵，映射对其无害
      meta.createSpan({ cls: "pl-chip", text: filterValueLabel(resolved.project) });
      // Type chip is display surface: typeLabel mapping, zh = canonical value verbatim, unknown values pass through
      // 类型 chip 为显示面：typeLabel 映射，zh = 规范值逐字、未知值原样透传
      if (resolved.type) meta.createSpan({ cls: "pl-chip", text: typeLabel(resolved.type) });
      for (const role of resolved.roles) {
        meta.createSpan({ cls: "pl-chip pl-chip-role", text: role });
      }
    }
    if (!g.linked) meta.createSpan({ cls: "pl-chip pl-chip-warn", text: t("label.unlinkedLedger") });

    const side = head.createDiv("pl-log-side");
    if (status) {
      const chip = side.createSpan("pl-chip pl-chip-status");
      // Status chip is display surface: statusLabel mapping (zh = canonical value verbatim);
      // STATUS_COLORS keys and the comparison surface (statusOf) use canonical values
      // 状态 chip 为显示面：statusLabel 映射（zh = 规范值逐字）；
      // STATUS_COLORS 键与比较面（statusOf）用规范值
      chip.setText(statusLabel(status));
      chip.style.background = STATUS_COLORS[status] ?? "#9e9e9e";
    }
    if (resolved?.planEnd) {
      side.createSpan({ cls: "pl-log-dates", text: t("log.meta.planEnd", { date: resolved.planEnd }) });
    }

    // In-group entries by day ascending, same day by line number; clicking returns to that day's weekly-note title line.
    // Column swap: week column first (within a week only its first row renders a solid chip; other rows keep an equal-width empty placeholder for column alignment),
    // date column after, kept row by row. In-group day-ascending → same-week entries are contiguous, so comparing the week key with the previous row identifies the first row
    // 组内条目按日正序、同日按行号；点击回到该日周记标题行。
    // 列序互换：周信息列在前（同周仅该周首行出实体 chip，其余行留同宽空占位保持列对齐）、
    // 日期列在后逐行保留。组内按日正序 → 同周条目连续，与上一行比对周键即可判定首行
    let weekShown: string | null = null;
    for (const r of g.refs) {
      const day = group.createDiv("pl-log-day");
      day.style.paddingLeft = `${g.depth * 16 + 18}px`;
      // Landing flash: same as above — dispatched only after openAtLine succeeds
      // 落点闪烁：同上——openAtLine 成功后才派发
      day.onclick = () =>
        void openAtLine(this.app, r.file, r.titleLine).then(() =>
          flashLine(this.app, r.file, r.titleLine),
        );
      if (r.weekKey !== weekShown) {
        day.createSpan({ cls: "pl-chip pl-log-weekchip", text: weekChipLabel(r.weekKey) });
        weekShown = r.weekKey;
      } else {
        // Empty placeholder padded with a no-break space: an empty inline box's baseline collapses to the bottom edge; padding a character aligns its text baseline with the solid chip's
        // 空占位补不间断空格：空内联盒的基线会塌到底边，补字后与实体 chip 文本基线一致
        day.createSpan({ cls: "pl-chip pl-chip-blank pl-log-weekchip", text: "\u00A0" });
      }
      day.createSpan({ cls: "pl-chip pl-log-daychip", text: dayToString(r.day).slice(5) });
      const lines = r.content.filter((c) => c.trim());
      // Bare trace with a row but no typed text: keep only the date trace
      // 只建行不打字的裸痕迹：只留日期痕迹
      if (!lines.length) continue;
      const text = day.createDiv("pl-log-text");
      for (const c of lines) text.createDiv("pl-log-line").setText(c);
    }
  }
}
