import { App, Modal, Notice, Scope, setIcon, Setting, TextComponent } from "obsidian";
import {
  ledgerCreate,
  ledgerReparent,
  ledgerUpdate,
  loadConfig,
  openAtLine,
  refreshFileEditors,
  type LedgerEntryInput,
  type SectionRef,
} from "./data";
import { modelErrorText, monthLabel, t, typeLabel } from "./i18n";
import { dayToString, monthGrid, parseDay, pathKey, todayString } from "./model";
import { RoleVocabImportModal, splitRolesText } from "./roleVocab";

/**
 * Parent dropdown options for the modal (decides hierarchy and position when creating).
 *
 * 弹窗的父项下拉选项（新建时决定层级与位置）
 */
export interface ParentOption {
  /**
   * Full path (including itself).
   *
   * 完整路径（含自身）
   */
  path: string[];
  /**
   * Outline number as stored in the ledger (display-only; the option value remains the path).
   *
   * 台账中存储的层级编号（仅显示；选项值仍是路径）
   */
  outline: string;
}

/**
 * Existing values for the modal form (prefills the item's declared fields when editing).
 *
 * 弹窗表单的既有值（编辑工作项时预填本项声明字段）
 */
export interface WorkItemFormValues {
  /**
   * Full path of the edit target (including itself).
   *
   * 编辑目标的完整路径（含自身）
   */
  path: string[];
  title: string;
  project: string;
  /**
   * Roles prefill as a comma string (the external contract is a string; the modal's internal
   * state uses roles: string[]).
   *
   * 预填角色的逗号串（外部契约为字符串；弹窗内部状态使用 roles: string[]）
   */
  rolesText: string;
  type: string;
  planStart: string;
  planEnd: string;
}

/**
 * Inherited-value hints for editing (used as placeholder text).
 *
 * 编辑时的继承值提示（占位文本用）
 */
export interface InheritedHints {
  project?: string;
  roles?: string[];
  type?: string;
}

/**
 * Runtime state of the modal form (roles are not here — they live in the separate multi-select
 * state this.roles, maintained jointly by checkboxes, manual entry, and × removal).
 *
 * 弹窗表单运行时状态（角色不在此——它是独立多选状态 this.roles，勾选/手打/× 移除共同维护）
 */
interface WorkItemFormState {
  path: string[];
  title: string;
  project: string;
  type: string;
  planStart: string;
  planEnd: string;
}

/**
 * Month-calendar popover state (at most one open at a time; opening a new popover closes the old one first).
 *
 * 月历弹层运行状态（同一时刻至多一个，打开新弹层先关旧弹层）
 */
interface CalendarState {
  /**
   * Anchor control row (the popover positions off it; clicks inside do not trigger "close on outside click").
   *
   * 锚定控件行（弹层定位与其内点击不触发"点外关闭"）
   */
  fieldEl: HTMLDivElement;
  /**
   * Date text input (popover date picks write back here; inline validation syncs with it).
   *
   * 日期文本框（弹层选日写回、行内校验同步）
   */
  input: HTMLInputElement;
  /**
   * Inline hint for invalid values.
   *
   * 坏值行内提示
   */
  hintEl: HTMLSpanElement;
  /**
   * Popover root element (absolutely positioned inside .prismlog-create-modal; inherits --pl-scale and theme variables).
   *
   * 弹层根元素（absolute 定位于 .prismlog-create-modal 内，继承 --pl-scale 与主题变量）
   */
  popEl: HTMLDivElement;
  titleEl: HTMLDivElement;
  gridEl: HTMLDivElement;
  /**
   * Year/month shown in the popover (month 1-12; shiftCalendarMonth keeps it within monthGrid's domain).
   *
   * 弹层展示的年/月（1-12；shiftCalendarMonth 保证在 monthGrid 定义域内）
   */
  year: number;
  month: number;
  /**
   * Keyboard cursor day (days since epoch; arrow keys move, Enter selects).
   *
   * 键盘光标日（自 epoch 天数；方向键移动、Enter 选中）
   */
  cursor: number;
  /**
   * Write-back for a picked date (same callback as typing: writes f.planStart / f.planEnd).
   *
   * 选日写回（与手打同一回调：写 f.planStart / f.planEnd）
   */
  onWrite: (v: string) => void;
  /**
   * Outside-click close listener (document-level; removed in closeCalendar).
   *
   * 点外关闭监听（document 级，closeCalendar 时移除）
   */
  onDocPointer: (e: MouseEvent) => void;
}

/**
 * Weekday header dictionary keys, Monday-first (same week convention as the whole system;
 * display words fetched live via t(), en shows Mon…Sun).
 *
 * 周一起始的星期表头词典键（与全系统周口径一致；显示词经 t() 现取，en 为 Mon…Sun）
 */
const CAL_WEEKDAY_KEYS = [
  "modal.cal.weekday.1",
  "modal.cal.weekday.2",
  "modal.cal.weekday.3",
  "modal.cal.weekday.4",
  "modal.cal.weekday.5",
  "modal.cal.weekday.6",
  "modal.cal.weekday.7",
] as const;

/**
 * Valid ledger date criterion (aligned with model.ts applyLedgerCell's read path: YYYY-MM-DD shape + parseDay round-trip).
 *
 * 台账日期合法口径（对齐 model.ts applyLedgerCell 的读路径：YYYY-MM-DD 形状 + parseDay 往返）
 */
const LEDGER_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A date that is non-empty and absorbable by the ledger verbatim (invalid values are treated as
 * undeclared at the save boundary; see the doSave comment).
 *
 * 非空且能被台账原样吸收的日期（坏值在保存边界按未声明处理，见 doSave 注释）
 */
function isValidLedgerDate(s: string): boolean {
  return LEDGER_DATE_RE.test(s) && dayToString(parseDay(s)) === s;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * New/edit work-item modal: writes to the ledger.
 * Fields = title/project/type/roles/planned start/planned end; create may pick a parent (decides title level and position).
 * While editing, the parent is fixed and cannot move; renaming also replaces same-named title rows under the same
 * parent chain in the weekly notes. Layout: label-value groups left-aligned, uniform control width, font size
 * follows governance (styles.css in sync). Role field: vocab checkbox grid primary, manual entry secondary,
 * selected chips echoed back. Date fields: text input + in-control calendar icon + self-drawn month popover;
 * one date field = one Tab stop.
 *
 * 新建/编辑工作项弹窗：写入台账。
 * 字段 = 标题/项目/类型/角色/计划开始/计划结束；新建可选父项（决定标题级别与位置）。
 * 编辑时父项固定不可移动；改名会同步替换周记中同父链路径下的同名标题行。
 * 布局：标签值成组居左、控件统一宽、字号随治理缩放（styles.css 同步）。
 * 角色字段：词表复选框网格为主、手打行为辅，已选 chips 回显。
 * 日期字段：文本框 + 控件内日历图标 + 自绘月历弹层，一个日期字段 = Tab 一格。
 */
export class WorkItemModal extends Modal {
  private f: WorkItemFormState;
  private parentPath: string[] = [];
  // Role multi-select: vocab checkbox = select, the manual row admits new words, selected chips removable via ×
  // 角色多选：词表勾选即选、手打行承接新词、已选 chips 可 × 移除
  private roles: string[] = [];
  /**
   * Manual-entry input (buffer: Enter/blur merges the split words into roles and clears it).
   *
   * 手打行输入框（缓冲区：Enter/失焦把切分出的词并入 roles 并清空）
   */
  private rolesInput: TextComponent | null = null;
  /**
   * Registry of vocab checkboxes (syncs echo-back after async load; a manual word not in the vocab has no
   * checkbox and only shows in the selected row).
   *
   * 词表勾选框登记（异步载入后用于回显同步；手打词不在词表则无框，只在已选行可见）
   */
  private roleBoxes: Array<{ name: string; box: HTMLInputElement }> = [];
  /**
   * Selected-chips row + checkbox grid container (nulled in onClose).
   *
   * 已选 chips 行 + 勾选网格容器（onClose 置空）
   */
  private rolePicker: { selectedEl: HTMLDivElement; gridEl: HTMLDivElement } | null = null;
  /**
   * Currently open month-calendar popover (null = closed; the global Enter submit is explicitly suppressed while it is open).
   *
   * 当前打开的月历弹层（null = 关闭；弹层打开期间全局 Enter 提交显式抑制）
   */
  private calendar: CalendarState | null = null;
  /**
   * Temporary keymap scope pushed while the popover is open (parent = the modal scope). Esc dispatches at the
   * keymap layer (window capture listener → the active scope's keys matched in registration order; the first
   * concrete-key handler consumes it). The modal's built-in Esc, registered earlier on this scope, consumes first —
   * another registration on the same scope cannot intercept (the modal closes along with it),
   * and element-level stopPropagation cannot intercept either. So while the popover is open, a temporary scope
   * parented on the modal scope is pushed to take over Esc (only closes the popover); on close it is popped and Esc
   * semantics are restored; other keys fall back through the parent chain to the modal scope, unchanged.
   *
   * 弹层打开期间压栈的临时 keymap scope（父 scope = 弹窗 scope）。Esc 的分发在 keymap
   * 层（window 捕获监听 → 活动 scope 的 keys 按注册序逐个匹配、首个具体键 handler 即消费），
   * 弹窗内建 Esc 在本 scope 上先注册先消费——同 scope 再登记拦不住（弹窗会跟着关），
   * 元素级 stopPropagation 同样拦不住。故弹层开着时把一个以弹窗 scope 为父的临时 scope 压栈
   * 接管 Esc（只关弹层），关弹层时退栈、Esc 语义复原；其余按键经 parent 链落回弹窗 scope，不变。
   */
  private escScope: Scope | null = null;

  constructor(
    app: App,
    private existing: WorkItemFormValues | null,
    private parentOptions: ParentOption[],
    private inherited: InheritedHints | null,
    private onSaved: () => void,
    /**
     * Font-size governance: --pl-scale value (main passes uiScaleRatio(settings.uiScale), same convention as the three views).
     *
     * 字号治理：--pl-scale 值（main 传 uiScaleRatio(settings.uiScale)，与三视图同口径）
     */
    private uiScale: string = "1",
    /**
     * Create-mode prefill (consumed only when existing === null; edit mode entirely unaffected):
     * title = the weekly-note title line text; parentPath = the parent chain derived from the shallower headings
     * above (the caller pre-filtered against the ledger key set; here existence is validated against parentOptions
     * once more — double insurance, since ledgerCreate requires the parent to exist).
     *
     * 创建模式预填（仅 existing === null 时消费；编辑模式完全不受影响）：
     * title = 周记标题行文本，parentPath = 按上方更浅级标题推导的父链（调用方已按
     * 台账键集合预筛；此处再对 parentOptions 存在性校验一次——双保险，因 ledgerCreate
     * 要求父项必须存在）。
     */
    private createPrefill?: { title: string; parentPath: string[] },
    /**
     * Edit-mode parent change: fired right before the ledger write so the host can suppress the
     * "parent changed, history may be unlinked" warning for this intentional move (the migration runs after).
     *
     * 编辑模式改上级：台账写入前触发，宿主借此抑制「父级变化、历史可能失联」的误报（迁移紧随其后）。
     */
    private onReparentStart?: (fromPath: string[], newParentPath: string[]) => void,
  ) {
    super(app);
    this.f = {
      path: existing?.path ?? [],
      title: existing?.title ?? "",
      project: existing?.project ?? "",
      type: existing?.type ?? "",
      planStart: existing?.planStart ?? "",
      planEnd: existing?.planEnd ?? "",
    };
    // Prefill: pre-check/pre-echo the item's declared roles (the external contract is the rolesText comma string)
    // 预填：预勾选/预回显本项声明角色（外部契约是 rolesText 逗号串）
    this.roles = splitRolesText(existing?.rolesText ?? "");
    this.parentPath = existing ? existing.path.slice(0, -1) : [];
    // Create-mode prefill: title goes into form state; the parent is selected only if that path exists in the options (otherwise stays default top level)
    // 创建模式预填：标题进表单状态；父项仅在选项里存在该路径时选中（不存在则保持默认顶级）
    if (!existing && this.createPrefill) {
      this.f.title = this.createPrefill.title;
      const key = this.createPrefill.parentPath.join("\u001f");
      if (
        this.createPrefill.parentPath.length &&
        this.parentOptions.some((o) => o.path.join("\u001f") === key)
      ) {
        this.parentPath = this.createPrefill.parentPath;
      }
    }
  }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("prismlog-create-modal");
    // Font size: root font size = md body × settings scale (styles.css reads --pl-scale); same convention as the three views
    // 字号：根字号 = md 正文 × 设置缩放（styles.css 读 --pl-scale）；与三视图同一口径
    this.contentEl.style.setProperty("--pl-scale", this.uiScale);
    this.contentEl.createEl("h3", { text: this.existing ? t("modal.title.edit") : t("modal.title.new") });

    const text = (
      name: string,
      placeholder: string,
      value: string,
      cb: (v: string) => void,
    ) =>
      new Setting(this.contentEl).setName(name).addText((t) => {
        t.setPlaceholder(placeholder).setValue(value).onChange(cb);
        return t;
      });

    text(t("modal.label.title"), t("modal.placeholder.title"), this.f.title, (v) => (this.f.title = v.trim()));
    if (this.existing) {
      // Layout: long hints render as a full-width muted note (the fixed-width label column is too narrow for them)
      // 布局：长提示用整行浅色说明显示（定宽标签列太窄，放不下）
      this.contentEl.createDiv({ text: t("modal.hint.parentMovable"), cls: "pl-modal-hint" });
    }

    new Setting(this.contentEl).setName(t("modal.label.parent")).addDropdown((d) => {
      d.addOption("", t("modal.parent.topLevel"));
      // Two-column display: pad the outline number with NBSPs so every title starts at the
      // same column. Native <option> collapses consecutive ASCII spaces; NBSP survives. The
      // padding is label-only: the option value remains the real path, so it never reaches
      // the ledger.
      // 两列显示：用 NBSP 把层级编号补到同宽，标题从同一列开始。原生 <option> 会折叠
      // 连续半角空格，NBSP 不会；填充只存在于 label，选项值仍是真实路径，不会进入台账。
      const outlineWidth = this.parentOptions.reduce(
        (max, o) => Math.max(max, o.outline.length),
        1,
      );
      for (const o of this.parentOptions) {
        d.addOption(
          o.path.join("\u001f"),
          `${o.outline.padEnd(outlineWidth + 2, "\u00A0")}${o.path[o.path.length - 1]}`,
        );
      }
      // Initial value = parentPath settled in the constructor (default top level = empty string; with prefill the parent chain is echoed;
      // in edit mode this is the item's current parent)
      // 初值 = 构造器定好的 parentPath（默认顶级 = 空串；预填父链时回显该父项；编辑模式 = 当前父项）
      d.setValue(this.parentPath.join("\u001f")).onChange((v) => {
        this.parentPath = v ? v.split("\u001f") : [];
      });
    });

    const projectHint = this.inherited?.project
      ? t("modal.placeholder.project.inherit", { project: this.inherited.project })
      : t("modal.placeholder.project", { uncategorized: t("filter.uncategorized") });
    text(t("modal.label.project"), projectHint, this.f.project, (v) => (this.f.project = v.trim()));

    // Type: free-form, optional input (no fixed dropdown). Empty = inherit the parent's type (empty at top level = no
    // type); the value is stored as typed. Display goes through typeLabel (value/label separation) — known words
    // are translated for display, unknown words pass through verbatim.
    // 类型：自由输入、可选（无固定下拉）。留空 = 继承父项类型（顶级留空 = 无类型）；值按输入原样存储。
    // 显示由 typeLabel 负责值/标签分离——已知词翻译显示，未知词原样透传。
    new Setting(this.contentEl)
      .setName(t("modal.label.type"))
      .setDesc(t("modal.type.optionalHint"))
      .addText((tc) => {
        const hint = this.inherited?.type
          ? t("modal.type.inheritHint", { type: typeLabel(this.inherited.type) })
          : t("modal.type.placeholder");
        tc.setPlaceholder(hint).setValue(this.f.type).onChange((v) => (this.f.type = v));
        return tc;
      });

    this.roleSetting();
    this.dateSetting(t("modal.label.planStart"), this.f.planStart, (v) => (this.f.planStart = v));
    this.dateSetting(t("modal.label.planEnd"), this.f.planEnd, (v) => (this.f.planEnd = v));

    new Setting(this.contentEl)
      .setClass("pl-modal-actions")
      .addButton((b) =>
        b
          .setButtonText(this.existing ? t("modal.btn.save") : t("modal.btn.create"))
          .setCta()
          .onClick(() => void this.submit()),
      )
      .addButton((b) => b.setButtonText(t("modal.btn.cancel")).onClick(() => this.close()));

    this.contentEl.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      // Focus on a button: yield to the button's native keyboard activation (Enter→click, single submit). Without this filter,
      // global submit and native activation double-fire — save would write the ledger twice / double-open the import prompt,
      // cancel would save then exit. The popover's ‹ › buttons do not pass through here (popEl keydown stopPropagation first; semantics unaffected)
      // 焦点在按钮上：让位给按钮原生键盘激活（Enter→click，单次提交）。无此过滤时
      // 全局提交与原生激活双触发——保存钮重复写台账/重复弹引导框，取消钮先存后退。
      // 弹层的 ‹ › 按钮不经过这里（popEl keydown 先 stopPropagation，语义不受影响）
      if ((e.target as Node | null)?.instanceOf(HTMLButtonElement)) return;
      // While the popover is open: Enter belongs to the popover (pick the current day), the global submit is explicitly suppressed, restored after close.
      // (Keys inside the popover have another stopPropagation layer as backup; double insurance in onCalendarKeydown)
      // 弹层打开期间：Enter 语义归弹层（选中当日），全局提交显式抑制，关闭后恢复原状。
      // （弹层内按键另有一层 stopPropagation 兜底，双保险见 onCalendarKeydown）
      if (this.calendar) return;
      void this.submit();
    });
  }

  // ---------- Roles: checkbox grid primary, manual entry secondary ----------
  // ---------- 角色：复选框网格为主、手打为辅 ----------

  /**
   * Role field: vocab entries render as a checkbox grid (check = select, title = description) + a selected-chips echo row
   * (× to remove) + a manual-entry row (Enter/blur merges the split words in). Vocab read failure/empty → silently degrades
   * to the manual row only (fallback). Data contract: the save boundary is roles: string[] → join(",")
   * into the ledger "roles" cell.
   *
   * 角色字段：词表词条渲染为复选框网格（勾选即选，title=说明）+ 已选 chips 回显行（× 移除）
   * + 手打行（Enter/失焦把切分出的词并入）。词表读取失败/为空 → 静默只剩手打行（兜底口径）。
   * 数据契约：保存边界是 roles: string[] → join(",") 写台账「角色」单元格。
   */
  private roleSetting(): void {
    const rolesHint = this.inherited?.roles?.length
      ? t("modal.placeholder.roles.inherit", { roles: this.inherited.roles.join(",") })
      : t("modal.placeholder.roles");
    new Setting(this.contentEl).setName(t("modal.label.roles")).addText((t) => {
      this.rolesInput = t;
      t.setPlaceholder(rolesHint);
      // Manual-row Enter = add word, not submit form: stopPropagation isolates from the modal's global Enter submit (same coordination as the date popover)
      // 手打行 Enter = 加入词而非提交表单：stopPropagation 隔离弹窗全局 Enter 提交（与日期弹层同款协调）
      t.inputEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          this.commitManualRoles();
        }
      });
      // Blur merges too (words land before clicking save/checkboxes/other controls; empty input = no-op, no submit)
      // 失焦同样并入（点保存/勾选框/其他控件前先落词；空输入 = 无操作不提交）
      t.inputEl.addEventListener("blur", () => this.commitManualRoles());
      return t;
    });

    // Checkbox area (selected-chips row on top, vocab grid below; the whole area is absent when the vocab is empty or the read fails)
    // 勾选区（已选 chips 行在上、词表网格在下；空词表/读取失败整区不出现）
    const pickerEl = this.contentEl.createDiv("pl-role-picker");
    // Rule hint under the manual-entry input: always shown, unlike the placeholder, which the inherit hint replaces when roles are inherited
    // 手打行下方的规则提示：常显；占位语在有继承角色时会被替换，规则只能放在这里
    pickerEl.createDiv({ cls: "pl-role-hint", text: t("modal.roles.nameHint") });
    const selectedEl = pickerEl.createDiv("pl-role-selected");
    selectedEl.hide();
    const gridEl = pickerEl.createDiv("pl-role-grid");
    gridEl.hide();
    this.rolePicker = { selectedEl, gridEl };
    this.renderRolePicker();

    void loadConfig(this.app)
      .then((entries) => {
        // Modal closed or empty vocab → skip the grid (empty vocab degrades to manual-entry only, fallback)
        // 弹窗已关闭或词表为空 → 不渲染网格（词表为空退化纯手打行，兜底口径）
        if (!entries.length || !gridEl.isConnected) return;
        for (const entry of entries) {
          const opt = gridEl.createEl("label", { cls: "pl-role-option" });
          opt.title = entry.desc ? t("modal.role.tooltip", { name: entry.name, desc: entry.desc }) : entry.name;
          const box = opt.createEl("input", { type: "checkbox" });
          box.checked = this.roles.includes(entry.name);
          box.addEventListener("change", () => {
            if (box.checked) this.addRoles([entry.name]);
            else this.removeRoles([entry.name]);
          });
          opt.createSpan({ text: entry.name, cls: "pl-role-option-name" });
          this.roleBoxes.push({ name: entry.name, box });
        }
        if (gridEl.isConnected) gridEl.show();
      })
      .catch(() => {
        /* Vocab read failure: no grid (save-time import guidance is the fallback); manual entry still works.
         *
         * 词表读取失败不渲染网格（保存时引导入库兜底），手打行照常 */
      });
  }

  /**
   * Manual-row submit: merge the split words into the selected array and clear the input; empty input = no-op.
   *
   * 手打行提交：切分出的词并入选中数组并清空输入框；空输入 = 无操作
   */
  private commitManualRoles(): void {
    const t = this.rolesInput;
    if (!t) return;
    const words = splitRolesText(t.getValue());
    if (!words.length) return;
    t.setValue("");
    this.addRoles(words);
  }

  /**
   * Merge in new words (order-preserving dedup; unified entry for checkbox and manual input), then sync the echo-back.
   *
   * 并入新词（保序去重；勾选与手打统一入口），随后同步回显
   */
  private addRoles(words: string[]): void {
    for (const w of words) if (!this.roles.includes(w)) this.roles.push(w);
    this.renderRolePicker();
  }

  /**
   * Remove words (unified entry for chip × / checkbox uncheck), then sync the echo-back.
   *
   * 移除词（chips × / 勾选取消统一入口），随后同步回显
   */
  private removeRoles(words: string[]): void {
    this.roles = this.roles.filter((r) => !words.includes(r));
    this.renderRolePicker();
  }

  /**
   * Echo the multi-select result: selected-chips row (× to remove) + vocab checkbox sync; a manual word not in the
   * vocab only shows in the selected row.
   *
   * 多选结果回显：已选 chips 行（× 可移除）+ 词表勾选框同步；手打词不在词表则只在已选行可见
   */
  private renderRolePicker(): void {
    const picker = this.rolePicker;
    if (!picker) return;
    const { selectedEl } = picker;
    selectedEl.empty();
    if (this.roles.length) {
      selectedEl.createSpan({ text: t("modal.roles.selectedLabel"), cls: "pl-role-selected-label" });
      for (const name of this.roles) {
        const chip = selectedEl.createSpan({ cls: "pl-role-chip" });
        chip.createSpan({ text: name });
        const x = chip.createSpan({
          text: "×",
          cls: "pl-role-chip-x",
          attr: { "aria-label": t("modal.role.remove", { name }) },
        });
        x.title = t("modal.role.remove", { name });
        x.onclick = () => {
          this.removeRoles([name]);
          this.rolesInput?.inputEl.focus();
        };
      }
      selectedEl.show();
    } else {
      selectedEl.hide();
    }
    for (const b of this.roleBoxes) b.box.checked = this.roles.includes(b.name);
  }

  // ---------- Dates: fully self-drawn field (text input + in-control calendar icon + self-drawn month popover) ----------
  // ---------- 日期：整字段自绘（文本框 + 控件内日历图标 + 自绘月历弹层） ----------

  /**
   * Date row (planned start/planned end): text input (value/placeholder both YYYY-MM-DD, same source as the ledger) + a
   * calendar icon embedded at the input's right (same container, visually part of the control);
   * clicking the icon opens the self-drawn month popover. Tab order fully custom: one date field = one Tab stop.
   * Invalid-value rule: non-empty but unparseable → red border + inline hint, save not blocked
   * (doSave treats it as undeclared).
   *
   * 日期行（计划开始/计划结束）：文本框（值/占位均 YYYY-MM-DD，与台账同源）+ 输入框右侧
   * 内嵌日历图标（同容器，视觉上属于控件的一部分）；点击图标开自绘月历弹层。
   * Tab 序完全自定：一个日期字段 = Tab 一格。坏值口径：非空但解析失败
   * → 红边框 + 行内提示，不拦截保存（doSave 按未声明处理）。
   */
  private dateSetting(name: string, value: string, cb: (v: string) => void): void {
    const setting = new Setting(this.contentEl).setName(name);
    let inputEl: HTMLInputElement | null = null;
    // Control container and inline hint are created first (the input moves into the container after addText, the icon joins last)
    // 控件容器与行内提示先行占位（输入框 addText 后移入容器，图标最后加入）
    const fieldEl = setting.controlEl.createDiv("pl-date-field");
    const hintEl = setting.controlEl.createSpan({
      text: t("modal.date.invalidHint"),
      cls: "pl-date-hint",
    });
    hintEl.hide();
    setting.addText((t) => {
      inputEl = t.inputEl;
      t.setPlaceholder("YYYY-MM-DD").setValue(value);
      t.inputEl.addEventListener("input", () => {
        // Typed values enter form state verbatim (invalid ones included; the save boundary validates uniformly); inline validation only hints, never blocks
        // 手打原样入表单状态（含坏值，保存边界统一校验），行内校验只提示不拦截
        cb(t.inputEl.value);
        this.syncDateValidity(t.inputEl, hintEl);
      });
      return t;
    });
    // addText runs synchronously; unreachable in practice (only for type narrowing)
    // addText 同步执行，实际不可达（类型收窄用）
    if (!inputEl) return;
    // Move the input into the same container: icon + text input form one control
    // 输入框移入同容器：图标与文本框构成一个控件
    fieldEl.appendChild(inputEl);
    const btn = fieldEl.createEl("button", {
      cls: "clickable-icon pl-date-open",
      attr: { type: "button", "aria-label": t("modal.date.openAria") },
    });
    setIcon(btn, "calendar");
    btn.onclick = () => {
      if (this.calendar?.fieldEl === fieldEl) this.closeCalendar();
      else this.openCalendar(fieldEl, inputEl!, hintEl, cb);
    };
    this.syncDateValidity(inputEl, hintEl);
  }

  /**
   * Inline validation sync: non-empty but unparseable → red border + hint text; empty/valid value → restore.
   *
   * 行内校验同步：非空但解析失败 → 红边框 + 提示文字；空值/合法值 → 复原
   */
  private syncDateValidity(input: HTMLInputElement, hintEl: HTMLElement): void {
    const bad = input.value !== "" && !isValidLedgerDate(input.value);
    input.classList.toggle("pl-date-invalid", bad);
    if (bad) hintEl.show();
    else hintEl.hide();
  }

  /**
   * Open the popover (close any open one first; at most one at a time): initial month = the selected value's month,
   * else today's; cursor from the same source.
   *
   * 开弹层（先关已开的，同一时刻至多一个）：初始月 = 已选值所在月否则今天所在月，光标同源
   */
  private openCalendar(
    fieldEl: HTMLDivElement,
    input: HTMLInputElement,
    hintEl: HTMLSpanElement,
    onWrite: (v: string) => void,
  ): void {
    this.closeCalendar();
    let year: number;
    let month: number;
    let cursor: number;
    if (isValidLedgerDate(input.value)) {
      cursor = parseDay(input.value);
      year = Number(input.value.slice(0, 4));
      month = Number(input.value.slice(5, 7));
    } else {
      const today = todayString();
      cursor = parseDay(today);
      year = Number(today.slice(0, 4));
      month = Number(today.slice(5, 7));
    }
    const popEl = this.contentEl.createDiv("pl-cal-popover");
    const headEl = popEl.createDiv("pl-cal-head");
    const prevBtn = headEl.createEl("button", {
      cls: "clickable-icon pl-cal-nav",
      attr: { type: "button", "aria-label": t("modal.cal.prevMonth") },
    });
    setIcon(prevBtn, "chevron-left");
    const titleEl = headEl.createDiv("pl-cal-title");
    const nextBtn = headEl.createEl("button", {
      cls: "clickable-icon pl-cal-nav",
      attr: { type: "button", "aria-label": t("modal.cal.nextMonth") },
    });
    setIcon(nextBtn, "chevron-right");
    const gridEl = popEl.createDiv("pl-cal-grid");
    // Close on outside click: except clicks inside the popover and the control row (the icon button toggles itself, avoiding a close-reopen flicker)
    // 点外关闭：弹层与控件行内点击除外（图标按钮自身走 toggle，不致"关了又开"闪烁）
    const onDocPointer = (e: MouseEvent): void => {
      const target = e.target as Node | null;
      if (target && (popEl.contains(target) || fieldEl.contains(target))) return;
      this.closeCalendar();
    };
    this.calendar = {
      fieldEl,
      input,
      hintEl,
      popEl,
      titleEl,
      gridEl,
      year,
      month,
      cursor,
      onWrite,
      onDocPointer,
    };
    // Popover keyboard: arrows move, Enter picks the day, Esc closes; all stopPropagation
    // — explicitly coordinating with the modal's global Enter submit (contentEl level); Enter semantics restored after close
    // 弹层键盘：方向键移动、Enter 选中当日、Esc 关闭；全部 stopPropagation
    // —— 显式协调弹窗全局 Enter 提交（contentEl 级），弹层关闭后 Enter 语义恢复原状
    popEl.addEventListener("keydown", (e) => this.onCalendarKeydown(e));
    // Esc is taken over by the temporary keymap scope (see the escScope comment): only closes the popover and refocuses the input; the modal stays open
    // Esc 由临时 keymap scope 接管（见 escScope 注释）：只关弹层并还焦输入框，弹窗不关
    const escScope = new Scope(this.scope);
    escScope.register([], "Escape", () => {
      this.closeCalendar();
      input.focus();
    });
    this.escScope = escScope;
    this.app.keymap.pushScope(escScope);
    prevBtn.onclick = () => this.shiftCalendarMonth(-1);
    nextBtn.onclick = () => this.shiftCalendarMonth(1);
    activeDocument.addEventListener("pointerdown", onDocPointer);
    this.renderCalendar();
    this.positionCalendar();
    this.focusCalendarCursor();
  }

  /**
   * Close the popover: pop the temporary keymap scope (Esc semantics restored), remove the outside-click listener and the popover element.
   *
   * 关弹层：临时 keymap scope 退栈（Esc 语义复原）、移除点外监听与弹层元素
   */
  private closeCalendar(): void {
    const cal = this.calendar;
    if (!cal) return;
    if (this.escScope) {
      this.app.keymap.popScope(this.escScope);
      this.escScope = null;
    }
    activeDocument.removeEventListener("pointerdown", cal.onDocPointer);
    cal.popEl.remove();
    this.calendar = null;
  }

  /**
   * Redraw the popover (year-month title + weekday header + 6×7 grid): out-of-month days left blank (kept simple); today/selected highlighted.
   *
   * 重画弹层（年月标题 + 星期表头 + 6×7 网格）：非本月日期留空（取简），今天/已选高亮
   */
  private renderCalendar(): void {
    const cal = this.calendar;
    if (!cal) return;
    // Word-order-coupled title: params pass {year, monthNum, monthName} together; each locale template takes what it needs
    // 语序耦合标题：params 同传 {year, monthNum, monthName}，各语言模板各取所需
    cal.titleEl.setText(
      t("modal.cal.title", { year: cal.year, monthNum: pad2(cal.month), monthName: monthLabel(cal.month) }),
    );
    const grid = monthGrid(cal.year, cal.month);
    // year/month are kept within the domain by openCalendar/shiftCalendarMonth (defensive fallback)
    // year/month 由 openCalendar/shiftCalendarMonth 保持在定义域内（防御性兜底）
    if (!grid) return;
    cal.gridEl.empty();
    for (const key of CAL_WEEKDAY_KEYS) {
      cal.gridEl.createDiv({ text: t(key), cls: "pl-cal-weekday" });
    }
    const today = parseDay(todayString());
    const selected = isValidLedgerDate(cal.input.value) ? parseDay(cal.input.value) : null;
    for (let i = 0; i < grid.firstWeekday; i++) {
      cal.gridEl.createDiv({ cls: "pl-cal-blank" });
    }
    for (let d = 1; d <= grid.daysInMonth; d++) {
      const day = parseDay(`${cal.year}-${pad2(cal.month)}-${pad2(d)}`);
      const cell = cal.gridEl.createDiv({ text: String(d), cls: "pl-cal-day" });
      cell.classList.toggle("is-today", day === today);
      cell.classList.toggle("is-selected", day === selected);
      // Keep the popover out of Tab order (Tab goes straight from the date field to the next field); cursor via arrow keys
      // 弹层不进 Tab 序（Tab 从日期字段直穿到下一个字段），光标用方向键
      cell.tabIndex = -1;
      cell.onclick = () => this.pickCalendarDay(day);
    }
    for (let i = grid.firstWeekday + grid.daysInMonth; i < 42; i++) {
      // Pad to 6 rows so the popover height stays stable
      // 补齐 6 行，弹层高度稳定
      cal.gridEl.createDiv({ cls: "pl-cal-blank" });
    }
  }

  /**
   * Popover keyboard: Enter picks the day; arrows move the cursor; Esc only closes the popover (keymap-layer interception is primary, this is the fallback).
   *
   * 弹层键盘：Enter 选中当日；方向键移动光标；Esc 只关弹层（keymap 层拦截为主，此处兜底）
   */
  private onCalendarKeydown(e: KeyboardEvent): void {
    const cal = this.calendar;
    if (!cal) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.closeCalendar();
      cal.input.focus();
      return;
    }
    if (e.key === "Enter") {
      // Also suppress native button activation (avoid re-triggering month nav when focus sits on ‹ ›)
      // 同时压制按钮原生激活（焦点落在 ‹ › 上时避免再触发翻月）
      e.preventDefault();
      e.stopPropagation();
      this.pickCalendarDay(cal.cursor);
      return;
    }
    const step =
      e.key === "ArrowLeft"
        ? -1
        : e.key === "ArrowRight"
          ? 1
          : e.key === "ArrowUp"
            ? -7
            : e.key === "ArrowDown"
              ? 7
              : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    this.moveCalendarCursor(cal.cursor + step);
  }

  /**
   * Pick via click/Enter: write back to the text input and form state (same callback as typing), clear the inline hint, and close the popover.
   *
   * 点选/回车选中：写回文本框与表单状态（与手打同一回调），清行内提示并关闭弹层
   */
  private pickCalendarDay(day: number): void {
    const cal = this.calendar;
    if (!cal) return;
    cal.cursor = day;
    cal.input.value = dayToString(day);
    cal.input.classList.remove("pl-date-invalid");
    cal.hintEl.hide();
    cal.onWrite(cal.input.value);
    this.closeCalendar();
    cal.input.focus();
  }

  /**
   * Arrow-key cursor movement: when crossing months, the grid redraws on the cursor's month and keeps focus.
   *
   * 方向键移动光标：跨月时网格跟随光标所在月重画并保持焦点
   */
  private moveCalendarCursor(next: number): void {
    const cal = this.calendar;
    if (!cal) return;
    const s = dayToString(next);
    const y = Number(s.slice(0, 4));
    const m = Number(s.slice(5, 7));
    // Outside monthGrid's domain (unreachable in practice; defensive fallback)
    // monthGrid 定义域外（实际不可达，防御性兜底）
    if (y < 1000 || y > 9999) return;
    cal.cursor = next;
    if (y !== cal.year || m !== cal.month) {
      cal.year = y;
      cal.month = m;
      this.renderCalendar();
    }
    this.focusCalendarCursor();
  }

  /**
   * Prev/next month: clamp the cursor day number to the target month's length (e.g. 1/31 → 2/28); grid redraws, focus kept.
   *
   * 上/下月切换：光标日号夹紧到目标月天数（如 1/31 → 2/28），网格重画、焦点保持
   */
  private shiftCalendarMonth(delta: number): void {
    const cal = this.calendar;
    if (!cal) return;
    let y = cal.year;
    let m = cal.month + delta;
    if (m < 1) {
      m = 12;
      y--;
    } else if (m > 12) {
      m = 1;
      y++;
    }
    // Outside monthGrid's domain (unreachable in practice; defensive fallback)
    // monthGrid 定义域外（实际不可达，防御性兜底）
    if (y < 1000 || y > 9999) return;
    cal.year = y;
    cal.month = m;
    const days = monthGrid(y, m)?.daysInMonth ?? 28;
    const dom = Number(dayToString(cal.cursor).slice(8, 10));
    cal.cursor = parseDay(`${y}-${pad2(m)}-${pad2(Math.min(dom, days))}`);
    this.renderCalendar();
    this.focusCalendarCursor();
  }

  /**
   * Focus the cursor day (called after popover open/move/month switch so arrow keys act immediately).
   *
   * 焦点落到光标日（弹层打开/移动/翻月后调用，方向键即生效）
   */
  private focusCalendarCursor(): void {
    const cal = this.calendar;
    if (!cal) return;
    const dom = Number(dayToString(cal.cursor).slice(8, 10));
    const cells = cal.gridEl.querySelectorAll<HTMLDivElement>(".pl-cal-day");
    cells[dom - 1]?.focus();
  }

  /**
   * Popover positioning: absolutely rendered inside .prismlog-create-modal (inherits --pl-scale and
   * theme variables), anchored below the control row; right edge clamped against overflow (no occlusion/overflow at
   * min-width 26em); flips above the control row when there is no room below but room above; coordinates account for
   * scrollTop so it stays attached while the modal scrolls.
   *
   * 弹层定位：absolute 渲染在 .prismlog-create-modal 内（继承 --pl-scale
   * 与主题变量），锚定控件行下方；右缘夹紧防溢出（min-width 26em 下不遮挡不溢出）；
   * 下方放不下且上方放得下时翻转到控件行上方；坐标计入 scrollTop，随弹窗滚动保持贴合。
   */
  private positionCalendar(): void {
    const cal = this.calendar;
    if (!cal) return;
    const content = this.contentEl;
    const contentRect = content.getBoundingClientRect();
    const fieldRect = cal.fieldEl.getBoundingClientRect();
    const popW = cal.popEl.offsetWidth;
    const popH = cal.popEl.offsetHeight;
    let left = fieldRect.left - contentRect.left;
    const maxLeft = content.clientWidth - popW - 4;
    if (left > maxLeft) left = Math.max(4, maxLeft);
    let top = fieldRect.bottom - contentRect.top + content.scrollTop + 4;
    const belowSpace = content.clientHeight - (fieldRect.bottom - contentRect.top);
    const aboveSpace = fieldRect.top - contentRect.top;
    if (popH > belowSpace && aboveSpace > popH + 4) {
      top = fieldRect.top - contentRect.top + content.scrollTop - popH - 4;
    }
    cal.popEl.style.left = `${Math.max(4, left)}px`;
    cal.popEl.style.top = `${Math.max(0, top)}px`;
  }

  private async submit(): Promise<void> {
    if (!this.f.title) {
      new Notice(t("notice.titleRequired"));
      return;
    }
    const roles = [...this.roles];
    // Import guidance: new words not in the vocab → prompt "add them to Config.md?" (one-click add, skippable);
    // vocab read failure does not block saving (treated as no vocab; the ledger is written as usual)
    // 引导入库：新词不在词表 → 弹「是否加入配置.md」（一键加入，可跳过）；
    // 词表读取失败不拦截保存（按无词表处理，台账照常写入）
    let newWords: string[] = [];
    try {
      const known = new Set((await loadConfig(this.app)).map((r) => r.name));
      newWords = roles.filter((r) => !known.has(r));
    } catch {
      // No vocab: skip the guidance
      // 无词表时跳过引导
    }
    if (newWords.length) {
      new RoleVocabImportModal(this.app, newWords, () => this.doSave(roles)).open();
      return;
    }
    try {
      await this.doSave(roles);
    } catch (e) {
      // Save-failure shell (error-code wiring): ModelError resolves localized text by code (i18n.modelErrorText);
      // other errors (including already-localized data.err.* strings from the data layer) pass message through verbatim, no double translation
      // 保存失败外壳（错误码接线）：ModelError 按 code 取本地化文案（i18n.modelErrorText），
      // 其余错误（含 data 层 data.err.* 已本地化串）原样透传 message，不重复翻译
      new Notice(t("notice.saveFailed", { message: modelErrorText(e) }));
    }
  }

  /**
   * Write to the ledger and open it at position (errors propagate up: the direct path is caught by submit, the
   * guidance path by the guidance modal). Invalid-value rule: non-empty but invalid dates do
   * not block saving and are written back as undeclared — upsert skips rewriting existing cells when the comparison
   * domain is equal (hand-written invalid text is preserved verbatim); valid values go to parseDay untouched. The raw
   * invalid string is never handed to toLedgerFields: its parseDay has no validation — "2026-13-45" would be
   * normalized by Date.UTC into a phantom date (2027-02-14), and "abc" yields NaN making ledgerCellText throw
   * Invalid time value; both violate "parse failure counts as missing".
   *
   * 写入台账并定位打开（错误向上抛：直接路径由 submit 兜、引导路径由引导弹窗兜）。
   * 坏值口径：非空但非法的日期不拦截保存、按未声明写回——
   * upsert 比较域相等时既有单元格不重写（手写坏值原文保留），合法值原样交给 parseDay。
   * 不把坏值原串交给 toLedgerFields：其 parseDay 无校验，"2026-13-45" 会被 Date.UTC
   * 归一成幻影日期（2027-02-14）、"abc" 得 NaN 令 ledgerCellText 抛 Invalid time value，
   * 两者都违背"解析视同缺失"。
   */
  private async doSave(roles: string[]): Promise<void> {
    const input: LedgerEntryInput = {
      parentPath: this.parentPath,
      title: this.f.title,
      project: this.f.project || undefined,
      roles,
      type: this.f.type,
      planStart: isValidLedgerDate(this.f.planStart) ? this.f.planStart : undefined,
      planEnd: isValidLedgerDate(this.f.planEnd) ? this.f.planEnd : undefined,
    };

    let ref: SectionRef;
    let weeklyFailures: string[] = [];
    let reparented = false;
    if (this.existing) {
      // Parent change = subtree move (ledger + all weekly notes); same parent keeps the plain update path
      // 父项变化 = 子树移动（台账 + 全部周记）；父项不变走普通更新通道
      const parentChanged = pathKey(this.f.path.slice(0, -1)) !== pathKey(this.parentPath);
      if (parentChanged) {
        this.onReparentStart?.(this.f.path, this.parentPath);
        const moved = await ledgerReparent(this.app, this.f.path, input);
        ref = { path: moved.path, line: moved.line, ch: moved.ch };
        weeklyFailures = moved.weeklyFailures;
        reparented = true;
      } else {
        ref = await ledgerUpdate(this.app, this.f.path, input);
      }
    } else {
      ref = await ledgerCreate(this.app, input);
    }
    new Notice(
      reparented
        ? t("notice.ledgerReparented", { title: this.f.title })
        : this.existing
          ? t("notice.ledgerUpdated")
          : t("notice.ledgerCreated", { path: ref.path }),
    );
    if (weeklyFailures.length) {
      new Notice(
        t("notice.reparentWeeklyFailed", {
          count: String(weeklyFailures.length),
          files: weeklyFailures.map((p) => p.slice(p.lastIndexOf("/") + 1)).join(", "),
        }),
      );
    }
    this.close();
    await openAtLine(this.app, ref.path, ref.line);
    // After the write lands, the editor opened by this openAtLine can receive the write's vault modify event: the
    // Live Preview table component re-flows the table to display width, so the doc drifts from disk and turns dirty.
    // A forced reload after writing clears the dirty flag (same mechanism as data.ts refreshFileEditors), so the
    // editor's autosave never writes a stale copy back over the write.
    // 写通道落盘后，本次 openAtLine 新开的编辑器可能收到该次写入的 vault modify 事件：Live Preview 表格组件
    // 会按显示宽度重排整表，doc 因此偏离磁盘并变脏。写后强制重载清脏标记（与 data.ts refreshFileEditors
    // 同一机制），编辑器自动保存就不会把陈旧副本写回覆盖本次写入。
    await refreshFileEditors(this.app, ref.path);
    this.onSaved?.();
  }

  onClose(): void {
    this.closeCalendar();
    this.contentEl.empty();
    this.rolesInput = null;
    this.roleBoxes = [];
    this.rolePicker = null;
  }
}
