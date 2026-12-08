import { ItemView, Notice, setIcon, TFile, WorkspaceLeaf } from "obsidian";
import { ensureWeekFile, openAtLine, readWorld, reportsDir } from "./data";
import { statusLabel, t } from "./i18n";
import type PrismLogPlugin from "./main";
import {
  aggregateReport,
  buildReportText,
  dayToString,
  isoWeekLabel,
  monthRangeFromLabel,
  parseDay,
  reportOutlineWidth,
  STATUS_LIST,
  STATUS_SYMBOLS,
  todayString,
  weekRangeFromLabel,
  type ReportGroup,
  type StatusLabels,
} from "./model";
import { uiScaleRatio } from "./uiScale";

export const VIEW_TYPE_REPORT = "prismlog-report-view";

// Uncategorized sentinel (canonical data word, the same word as logView/ganttView's FILTER_UNCATEGORIZED):
// aggregateReport files both uncategorized projects and uncategorized role entries into buckets named
// by this canonical word, so one word serves two buckets (project groups and role groups). The swap to
// the dictionary display word happens purely at the view layer in render (model.ts and its canonical
// constants are not involved); the zh dictionary value of "filter.uncategorized" is this canonical word
// verbatim, so zh rendering/export emit exactly that word, and under en the display matches
// logView/ganttView's uncategorized filter sentinel ("Uncategorized").
// 未分类哨兵（规范数据词，与 logView/ganttView 的 FILTER_UNCATEGORIZED 同词）：
// aggregateReport 把无项目项与无角色项都归入以该规范词命名的桶，一词两用（项目分组桶与角色分组桶共用）。
// 换成词典显示词的替换纯发生在 render 的视图层（不涉及 model.ts 及其规范常量）；
// filter.uncategorized 的 zh 词典值即该规范词逐字，故 zh 渲染/导出输出的就是该规范词；
// en 下显示与 logView/ganttView 未分类筛选哨兵一致（Uncategorized）。
const UNCATEGORIZED_WORD = "未分类";

/**
 * View 3: weekly/monthly report — project → role → status three-level
 * aggregation, copy/export. Statuses are recomputed as of "the end of that week" (point-in-time
 * parameter); child items indent by parent chain; week labels use the
 * system-wide ISO basic format, export file name `周报 2026W46.md`.
 *
 * 视图三：周报/月报——project → role → status 三层聚合、复制/导出。
 * 状态按"截至该周末"重算当时状态（时点参数）；子项按父链缩进；
 * 周标签全系统 ISO 基本式，导出文件名 `周报 2026W46.md`。
 */
export class ReportView extends ItemView {
  private plugin: PrismLogPlugin;
  private mode: "week" | "month" = "week";
  private label = "";
  private reportText = "";
  // The period label that reportText belongs to + a render sequence number: when render
  // returns early (invalid period) or a read throws, reportText has already been cleared at
  // the entry, so the previous period's content does not linger; before export/copy the
  // label is re-checked for the same period, guaranteeing "the export file name and its
  // content always belong to the same period" (including the window where render hasn't
  // finished after shiftPeriod switches the period).
  // reportText 所属期间标签 + render 代号：render 提前返回（期间无效）或读取抛错时
  // reportText 已在入口清空，不残留上一期内容；导出/复制前再校验标签同期，保证
  // "导出文件名与内容永远同期"（含 shiftPeriod 换期后 render 尚未完成的窗口）。
  private reportLabel = "";
  private renderSeq = 0;

  constructor(leaf: WorkspaceLeaf, plugin: PrismLogPlugin) {
    super(leaf);
    this.plugin = plugin;
    this.label = this.currentLabel();
  }

  private currentLabel(): string {
    const today = parseDay(todayString());
    return this.mode === "week"
      ? isoWeekLabel(today)
      : dayToString(today).slice(0, 7);
  }

  /**
   * The "weekly/monthly report" kind display word: one source for three touchpoints (copy
   * notice / body header / export file name; follows the UI language, exports follow the
   * language)
   *
   * 「周报/月报」kind 显示词：复制提示/正文头/导出文件名三触点同源（随 UI 语言，导出物随语言）
   */
  private kindLabel(): string {
    return this.mode === "week" ? t("report.kind.week") : t("report.kind.month");
  }

  getViewType(): string {
    return VIEW_TYPE_REPORT;
  }
  getDisplayText(): string {
    return t("view.report.name");
  }
  getIcon(): string {
    return "file-text";
  }

  async onOpen(): Promise<void> {
    await this.refresh();
  }
  async onClose(): Promise<void> {}

  async refresh(): Promise<void> {
    await this.render();
  }

  private periodRange(): [number, number] | null {
    return this.mode === "week"
      ? weekRangeFromLabel(this.label)
      : monthRangeFromLabel(this.label);
  }

  private shiftPeriod(delta: number): void {
    if (this.mode === "week") {
      const range = weekRangeFromLabel(this.label);
      if (!range) return;
      this.label = isoWeekLabel(range[0] + delta * 7);
    } else {
      const m = /^(\d{4})-(\d{2})$/.exec(this.label);
      if (!m) return;
      const monthIndex = Number(m[1]) * 12 + (Number(m[2]) - 1) + delta;
      const y = Math.floor(monthIndex / 12);
      const mm = String((monthIndex % 12) + 1).padStart(2, "0");
      this.label = `${y}-${mm}`;
    }
    void this.render();
  }

  private async render(): Promise<void> {
    const seq = ++this.renderSeq;
    // Clear the previous period's output on entry: an early return on an invalid period
    // or a failed read never leaves the old reportText behind
    // 进入即清空上一期产物：期间无效提前返回/读取失败时不会残留旧 reportText
    this.reportText = "";
    this.reportLabel = "";
    const content = this.contentEl;
    content.empty();
    content.addClass("prismlog-report");
    // Font size: root font size = md body text × the setting's scale (styles.css reads --pl-scale)
    // 字号：根字号 = md 正文 × 设置缩放（styles.css 读 --pl-scale）
    content.style.setProperty("--pl-scale", uiScaleRatio(this.plugin.settings.uiScale));

    // ---- Toolbar ----
    // ---- 工具栏 ----
    const toolbar = content.createDiv("pl-toolbar");
    const modeSel = toolbar.createEl("select", { cls: "dropdown" });
    modeSel.add(new Option(t("report.mode.week"), "week"));
    modeSel.add(new Option(t("report.mode.month"), "month"));
    modeSel.value = this.mode;
    modeSel.onchange = () => {
      this.mode = modeSel.value as "week" | "month";
      this.label = this.currentLabel();
      void this.render();
    };

    const prev = toolbar.createEl("button", { text: "←" });
    prev.onclick = () => this.shiftPeriod(-1);

    const valueInput = toolbar.createEl("input");
    if (this.mode === "week") {
      // ISO basic-format text input (one basic format system-wide), tolerant of the extended format
      // ISO 基本式文本输入（全系统统一基本式），容错扩展式
      valueInput.type = "text";
      valueInput.value = this.label;
      valueInput.setCssStyles({ width: "90px" });
      valueInput.onchange = () => {
        const m = /^(\d{4})-?W(\d{1,2})$/i.exec(valueInput.value.trim());
        const range = m ? weekRangeFromLabel(`${m[1]}W${m[2]}`) : null;
        if (!range || Number(m![2]) < 1 || Number(m![2]) > 53) {
          new Notice(t("notice.weekLabelInvalid"));
          valueInput.value = this.label;
          return;
        }
        this.label = `${m![1]}W${String(Number(m![2])).padStart(2, "0")}`;
        void this.render();
      };
    } else {
      valueInput.type = "month";
      valueInput.value = this.label;
      valueInput.onchange = () => {
        this.label = valueInput.value;
        void this.render();
      };
    }

    const next = toolbar.createEl("button", { text: "→" });
    next.onclick = () => this.shiftPeriod(1);

    const copyBtn = toolbar.createEl("button", { text: t("report.btn.copy"), cls: "mod-cta" });
    copyBtn.onclick = async () => {
      // Same policy as export: do nothing when content is missing or not the current period
      // 与导出同口径：内容缺失或非当前期间一律不操作
      if (!this.reportText || this.reportLabel !== this.label) return;
      await navigator.clipboard.writeText(this.reportText);
      // The notice takes the kind word (weekly/monthly report) by the current mode
      // 提示按当前模式取 kind 词（周报/月报）
      new Notice(t("notice.reportCopied", { kind: this.kindLabel() }));
    };

    const exportBtn = toolbar.createEl("button", { text: t("report.btn.export") });
    exportBtn.onclick = () => void this.exportMarkdown();

    // Shallow settings entry: the top-right gear goes straight to plugin settings (the old deep path kept)
    // 设置浅入口：右上角齿轮直达插件设置（原深层路径保留）
    const gearBtn = toolbar.createEl("button", {
      cls: "pl-gear pl-push",
      title: t("app.openSettings"),
    });
    setIcon(gearBtn, "settings");
    gearBtn.onclick = () => this.plugin.openSettings();

    // ---- Compute period and aggregate ----
    // ---- 计算期间与聚合 ----
    const range = this.periodRange();
    if (!range) {
      content.createDiv({ cls: "pl-empty", text: t("report.invalidPeriod") });
      return;
    }
    const [startDay, endDay] = range;
    const rangeLabel = `${dayToString(startDay)} ~ ${dayToString(endDay)}`;
    const kind = this.kindLabel();
    const header = t("report.header", { kind, label: this.label, range: rangeLabel });

    const world = await readWorld(this.app);
    // A newer render has taken over: the old period is forbidden from writing back state and DOM
    // 已被更新的 render 接管：旧期间禁止写回状态与 DOM
    if (seq !== this.renderSeq) return;
    const groups: ReportGroup[] = aggregateReport(world.items, world.days, startDay, endDay);
    // View-layer sentinel display swap (value/label separation): aggregateReport groups by the canonical
    // word; one map here swaps both group names to the dictionary display word - the uncategorized
    // project group (h4 group names in the body and the `## ${g.project}` lines of the exported
    // buildReportText body) and the uncategorized role buckets inside every group (the h5 role names in
    // the body and the `**${r.role}**` lines of the export). All downstream consumers read displayGroups
    // as the single source; the zh dictionary value = the canonical word verbatim (the zh value of
    // "filter.uncategorized" is 「未分类」 itself), so zh rendering and export show the canonical word
    // itself; under en the names display "Uncategorized", consistent with logView/ganttView's
    // uncategorized filter sentinel. model.ts and its canonical constants are not involved - the swap
    // happens purely at the view layer.
    // 视图层哨兵显示替换（值/标签分离）：aggregateReport 以规范词分组，此处一处 map 把两类组名都换成
    // 词典显示词——未分类项目分组（正文 h4 分组名与导出正文 buildReportText 的 `## ${g.project}`）
    // 与各组内未分类角色桶（正文 h5 角色名与导出的 `**${r.role}**`）。下游一律经由 displayGroups
    // 单一来源；zh 词典值 = 规范词逐字（filter.uncategorized 的 zh 值即「未分类」），zh 渲染与导出
    // 显示的就是规范词本身；en 下组名显示 Uncategorized，与 logView/ganttView 未分类筛选哨兵口径一致。
    // 不涉及 model.ts 及其规范常量，替换纯发生在视图层。
    const displayGroups: ReportGroup[] = groups.map((g) => ({
      ...g,
      project: g.project === UNCATEGORIZED_WORD ? t("filter.uncategorized") : g.project,
      roles: g.roles.map((r) =>
        r.role === UNCATEGORIZED_WORD ? { ...r, role: t("filter.uncategorized") } : r,
      ),
    }));
    // The exported body's status words follow the UI language: labels are
    // assembled from STATUS_LIST + statusLabel (a single source, no hand-written second copy
    // of English); zh = canonical values verbatim; symbols and the outline-number column are
    // locale-neutral, not parameterized
    // 导出正文状态词随 UI 语言：标签从 STATUS_LIST + statusLabel 组装
    // （单一来源，不手写第二份英文），zh = 规范值逐字；符号与编号列 locale 中立不参数化
    const labels: StatusLabels = Object.fromEntries(
      STATUS_LIST.map((s) => [s, statusLabel(s)] as const),
    );
    this.reportText = buildReportText(header, displayGroups, labels);
    this.reportLabel = this.label;
    // Number-column width shared by the rendered view and the exported text: every entry's text
    // starts at the same column, with no depth indentation.
    // 渲染视图与导出文本共用编号列宽：所有条目的文字从同一列开始，不再按层级缩进。
    const outlineWidth = reportOutlineWidth(displayGroups);

    // ---- Render ----
    // ---- 渲染 ----
    content.createEl("h3", { text: header });
    const body = content.createDiv("pl-report-body");

    if (!displayGroups.length) {
      const empty = body.createDiv({
        cls: "pl-empty",
        text: t("report.empty.noRecords"),
      });
      if (this.mode === "week") {
        empty.createEl("button", { text: t("report.btn.createWeekFile"), cls: "mod-cta" }).onclick =
          async () => {
            const file = await ensureWeekFile(this.app, startDay);
            await openAtLine(this.app, file.path, 0);
          };
      }
      return;
    }
    for (const g of displayGroups) {
      body.createEl("h4", { text: g.project });
      for (const r of g.roles) {
        body.createEl("h5", { text: r.role });
        for (const s of r.statuses) {
          const line = body.createDiv("pl-report-status");
          // The status line is a display surface: the symbol is locale-neutral and
          // untouched; the status word goes through statusLabel (zh = canonical value verbatim)
          // 状态行为显示面：符号 locale 中立不动，状态词走 statusLabel（zh = 规范值逐字）
          line.setText(`${STATUS_SYMBOLS[s.status] ?? "⬜"} ${statusLabel(s.status)}`);
          const ul = body.createEl("ul");
          for (const e of s.entries) {
            const li = ul.createEl("li");
            // Outline-number column: fixed-width inline block; the role chip / title then start
            // at the same column for every entry (no depth indentation).
            // 编号列：定宽 inline-block；roles/标题因此对所有条目从同一列开始（不再按层级缩进）。
            const num = li.createSpan({ cls: "pl-report-outline", text: e.outline });
            num.setCssStyles({
              display: "inline-block",
              width: `${outlineWidth}ch`,
              marginRight: "0.5em",
            });
            if (e.roles.length) li.createSpan({ cls: "pl-chip pl-chip-role", text: e.roles.join("/") });
            li.createSpan({ text: e.title });
            if (e.summary) {
              const summary = li.createDiv({ cls: "pl-report-summary", text: e.summary });
              // Keep the summary under the text column, not under the number column.
              // 摘要保持在文字列下方，不跑到编号列下方。
              summary.style.marginLeft = `calc(${outlineWidth}ch + 0.5em)`;
            }
          }
        }
      }
    }
  }

  private async exportMarkdown(): Promise<void> {
    // Before export, verify the content is of the current label's period: on an invalid
    // period/failed read reportText is already cleared, so the previous period's content is
    // never exported under this period's file name
    // 导出前校验内容与当前标签同期：期间无效/读取失败时 reportText 已清空，
    // 不会把上一期内容导进本期文件名
    if (!this.reportText || this.reportLabel !== this.label) return;
    // Lingering-content guard: snapshot after the guard, re-check after the await — within
    // the export I/O window, a period switch/re-render can write neither empty content nor
    // new-period content into the old period's file name (file name and content always the same period)
    // 残留内容防护：守卫后快照、await 后复检——导出 I/O 窗口内
    // 换期/重渲染不会把空内容或新期内容写进旧期文件名（文件名与内容永远同期）
    const text = this.reportText;
    const label = this.reportLabel;
    const dir = reportsDir();
    if (!this.app.vault.getAbstractFileByPath(dir)) {
      await this.app.vault.createFolder(dir);
    }
    if (this.reportText !== text || this.reportLabel !== label) return;
    // The export file name follows the UI language (exports are not scanned or read back;
    // existing exported files are untouched)
    // 导出文件名随 UI 语言（导出物不被扫描、不回读，既有导出文件不动）
    const path = `${dir}/${this.kindLabel()} ${label}.md`;
    const existing = this.app.vault.getAbstractFileByPath(path);
    if (existing instanceof TFile) {
      await this.app.vault.process(existing, () => text);
      new Notice(t("notice.reportUpdated", { path }));
    } else {
      await this.app.vault.create(path, text);
      new Notice(t("notice.reportExported", { path }));
    }
  }
}
