import { App, Modal, Notice, requireApiVersion, Setting, type ButtonComponent } from "obsidian";
import {
  addRole,
  countRoleHits,
  findRoleHits,
  parseConfigRoles,
  removeRole,
  renameRoleInConfig,
  splitRoleNames,
  updateRoleDesc,
  type ConfigRoleEntry,
  type LedgerItem,
} from "./model";
import {
  configPath,
  ledgerBatchRemoveRole,
  ledgerBatchRenameRole,
  loadConfig,
  processConfig,
  readWorld,
} from "./data";
import { getLocale, modelErrorText, t } from "./i18n";

/**
 * Mark a destructive button: setDestructive on Obsidian 1.13+, setWarning on older hosts.
 *
 * 危险按钮标记：Obsidian 1.13+ 用 setDestructive，旧宿主回退 setWarning。
 */
function markDestructive(button: ButtonComponent): void {
  if (requireApiVersion("1.13.0")) {
    button.setDestructive();
    return;
  }
  // pre-1.13 fallback: local signature without the deprecation marker
  // 1.13 以前回退：通过去掉弃用标记的本地签名调用
  const legacy = button as unknown as { setWarning: () => ButtonComponent };
  legacy.setWarning();
}

/**
 * Role vocab UI layer: the settings-page vocab management section, the three-part
 * confirmation modal, and save-time new-word import guidance. Hit counting and write-back all go through the
 * data layer (loadConfig/processConfig/ledgerBatch*); this file re-implements no parsing conventions.
 *
 * 角色词表界面层：设置页词表管理区、三件套确认框、
 * 保存新词引导入库。命中统计与写回全走数据层（loadConfig/processConfig/ledgerBatch*），
 * 本文件不重复实现任何解析约定。
 */

/**
 * Split convention for role input in modals: delegates to model's splitRoleNames (the single splitting
 * implementation, the same convention as the ledger's roles column) - a role name may contain spaces; commas, the
 * enumeration comma and semicolons (Chinese or English) separate roles.
 *
 * 弹窗角色输入的切分约定：委托 model 的 splitRoleNames（唯一切分实现，与台账「角色」列同一约定）——
 * 角色名可以含空格；逗号、顿号、分号（中英文）分隔角色。
 */
export function splitRolesText(text: string): string[] {
  return splitRoleNames(text);
}

/**
 * Batch-import new words: dedupe first inside mutate via parseConfigRoles (idempotent, safe against manual
 * edits/concurrent races); duplicates are skipped without error.
 * labels = the document dialect's vocab spelling (decided by processConfig), forwarded to addRole: when an en doc
 * lacks sections/headers, auto-created tables use en word forms, never mixing zh; a zh doc passes
 * nothing = the default byte-for-byte as-is.
 *
 * 批量引导新词入库：mutate 内先 parseConfigRoles 查重（幂等，手改/并发竞态安全），重名跳过不报错。
 *  labels = 文档方言词表拼写（processConfig 判定）转发 addRole：en 文档缺分节/缺表头
 *  自动建表时用 en 词形，不混 zh；zh 文档不传 = 用缺省，逐字节原样 */
export async function addRolesToConfig(app: App, words: string[]): Promise<void> {
  await processConfig(app, (lines, labels) => {
    const known = new Set(parseConfigRoles(lines.join("\n")).map((r) => r.name));
    let out = lines;
    for (const w of words) {
      if (!known.has(w)) out = addRole(out, w, "", labels);
    }
    return out;
  });
}

// ---------- Three-part confirmation modal ----------
// ---------- 三件套确认框 ----------

/**
 * Confirmation kinds: remove = delete (vocab + ledger deleted in one shot);
 * merge/replace = the two outcomes of a rename.
 *
 * 确认框种类：remove = 删除（词表+台账一次删），merge/replace = 改名的两种去向
 */
type RoleGovKind = "remove" | "merge" | "replace";

export interface RoleGovernSpec {
  kind: RoleGovKind;
  /**
   * Primary word (the one removed/renamed).
   *
   * 主词（被删/被改名的词）
   */
  role: string;
  /**
   * Target word (merge/replace).
   *
   * 目标词（merge/replace）
   */
  to?: string;
  /**
   * Primary hits = the findRoleHits result (affected work items, for the expandable list).
   *
   * 主命中项 = findRoleHits 结果（受影响工作项，展开列表用）
   */
  hits: LedgerItem[];
  /**
   * The target word's existing hit count in the ledger = countRoleHits(items, to) (merge must list "B already has M occurrences").
   *
   * 目标词在台账已有命中数 = countRoleHits(items, to)（合并须列出「B 已有 M 处」）
   */
  toHits: number;
  /**
   * Both-words-in-one-item count (work items declaring both words, i.e. batchRenameRole's merged criterion).
   *
   * 同项双词数（同时声明两词的工作项数，即 batchRenameRole 的 merged 判定标准）
   */
  overlap: number;
  /**
   * Confirm callback: merge/replace = vocab + ledger write-back; remove = vocab removal with ledger declarations cleared in sync (single convention).
   *
   * 确认回调：merge/replace = 词表+台账写回；remove = 词表移除并同步清除台账声明（单一约定）
   */
  onConfirm: () => Promise<void>;
}

/**
 * Three-part confirmation modal (always shown when the ledger is touched with hits >= 1; zero-hit operations are
 * executed directly by the caller):
 * ① persistent hit count + a "view N hits" expandable full list (affected work-item titles);
 * ② handling: how these N occurrences will be changed;
 * ③ equally ranked risk warning: irreversibility distinctions (remove/merge/replace each with its
 * own wording).
 *
 * 三件套确认框（凡动台账且命中 ≥1 必弹；无命中操作由调用方直接执行）：
 * ① 命中数常驻 + 「查看 N 处命中」按需展开全列表（受影响工作项标题）；
 * ② 处理方式：这 N 处会被怎么改；
 * ③ 风险同级警示：不可逆区分性（移除/合并/替换各自措辞）。
 */
export class RoleGovernModal extends Modal {
  constructor(
    app: App,
    private spec: RoleGovernSpec,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, spec } = this;
    contentEl.addClass("prismlog-role-modal");
    contentEl.createEl("h3", { text: this.title() });

    // ① Persistent hit count (on merge, the target word's existing hit count is displayed persistently too)
    // ① 命中数常驻（合并时目标词已有命中数一并常驻展示）
    contentEl
      .createDiv("pl-gov-hits-line")
      .setText(this.hitLineText());

    // "View N hits" expands the full list on demand
    // 「查看 N 处命中」按需展开全列表
    let expanded = false;
    const listEl = contentEl.createDiv("pl-gov-hit-list");
    for (const it of spec.hits) {
      listEl.createDiv({ text: it.parentPath.concat(it.title).join(" / ") });
    }
    listEl.hide();
    new Setting(contentEl).addButton((b) =>
      b.setButtonText(t("roleVocab.gov.viewHits", { n: spec.hits.length })).onClick(() => {
        expanded = !expanded;
        if (expanded) listEl.show();
        else listEl.hide();
        b.setButtonText(
          expanded
            ? t("roleVocab.gov.collapseHits")
            : t("roleVocab.gov.viewHits", { n: spec.hits.length }),
        );
      }),
    );

    // ② Handling
    // ② 处理方式
    const actionEl = contentEl.createDiv("pl-gov-action");
    for (const line of this.handlingLines()) actionEl.createDiv({ text: line });

    // ③ Equally ranked risk warning (irreversibility distinctions)
    // ③ 风险同级警示（不可逆区分性）
    const riskEl = contentEl.createDiv("pl-gov-risk");
    for (const line of this.riskLines()) {
      riskEl.createDiv({
        text: line,
        cls: line.startsWith("⚠️") ? "pl-gov-risk-warn" : "pl-gov-risk-safe",
      });
    }

    const buttons = new Setting(contentEl);
    // Delete is a single convention — delete = vocab removal + ledger declarations cleared; the only confirm button renders in warning red
    // 删除为单一约定——删 = 词表移除并清台账声明，唯一确认按钮红显
    const confirmText =
      spec.kind === "remove"
        ? t("roleVocab.gov.confirmDelete")
        : spec.kind === "merge"
          ? t("roleVocab.gov.confirmMerge")
          : t("roleVocab.gov.confirmRename");
    buttons.addButton((b) => {
      if (spec.kind === "remove") markDestructive(b);
      return b.setButtonText(confirmText).onClick(() => void this.run(spec.onConfirm));
    });
    buttons.addButton((b) => b.setButtonText(t("roleVocab.action.cancel")).onClick(() => this.close()));
  }

  /**
   * Run the confirm callback: on failure, notify and keep the modal open (vocab/ledger write-back atomicity is guaranteed by the data layer).
   *
   * 执行确认回调：失败提示并保持弹窗（词表/台账写回由数据层保证原子性）
   */
  private async run(exec?: () => Promise<void>): Promise<void> {
    if (!exec) return;
    try {
      await exec();
      this.close();
    } catch (e) {
      new Notice(t("roleVocab.notice.operationFailed", { msg: modelErrorText(e) }));
    }
  }

  private title(): string {
    const { spec } = this;
    // spec.to is optional only because remove omits the field; the merge/replace branches always have it (caller-guaranteed), the assertion adds zero runtime change
    // spec.to 类型可选只因 remove 省略该字段；merge/replace 分支必有（调用方保证），断言零运行时变化
    if (spec.kind === "merge")
      return t("roleVocab.gov.titleMerge", { role: spec.role, to: spec.to! });
    if (spec.kind === "replace")
      return t("roleVocab.gov.titleRename", { role: spec.role, to: spec.to! });
    return t("roleVocab.gov.titleRemove", { role: spec.role });
  }

  private hitLineText(): string {
    const { spec } = this;
    if (spec.kind === "merge") {
      return t("roleVocab.gov.hitsLineMerge", {
        role: spec.role,
        n: spec.hits.length,
        to: spec.to!,
        m: spec.toHits,
      });
    }
    if (spec.kind === "remove") {
      // Notice wording = "N work items use this role and will be cleared", shown up front persistently
      // 提示措辞 = 「有 N 条工作项使用本角色，将会清除」前置常驻
      return t("roleVocab.gov.hitsLineRemove", { n: spec.hits.length });
    }
    const base = t("roleVocab.gov.hitsLineReplace", { role: spec.role, n: spec.hits.length });
    return spec.toHits
      ? base + t("roleVocab.gov.hitsLineReplaceSuffix", { to: spec.to!, m: spec.toHits })
      : base;
  }

  private handlingLines(): string[] {
    const { spec } = this;
    const overlapNote = spec.overlap ? t("roleVocab.gov.overlapNote", { k: spec.overlap }) : "";
    if (spec.kind === "merge") {
      return [
        t("roleVocab.gov.handlingMerge1", { to: spec.to! }),
        t("roleVocab.gov.handlingMerge2", {
          role: spec.role,
          n: spec.hits.length,
          to: spec.to!,
          overlapNote,
        }),
      ];
    }
    if (spec.kind === "replace") {
      return [
        t("roleVocab.gov.handlingReplace1"),
        t("roleVocab.gov.handlingReplace2", {
          n: spec.hits.length,
          role: spec.role,
          to: spec.to!,
          overlapNote,
        }),
      ];
    }
    return [
      t("roleVocab.gov.handlingRemove1", { n: spec.hits.length, role: spec.role }),
      t("roleVocab.gov.handlingRemove2"),
    ];
  }

  private riskLines(): string[] {
    const { spec } = this;
    // The ⚠️ prefix is relied upon by onOpen's startsWith("⚠️") style check — the risk* entries' zh/en values must all start with ⚠️
    // ⚠️ 前缀被 onOpen 的 startsWith("⚠️") 样式判定依赖——risk* 词条 zh/en 值都必须以 ⚠️ 开头
    if (spec.kind === "merge") {
      return [t("roleVocab.gov.riskMerge", { role: spec.role, to: spec.to! })];
    }
    if (spec.kind === "replace") {
      return [t("roleVocab.gov.riskReplace", { role: spec.role })];
    }
    return [t("roleVocab.gov.riskRemove")];
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// ---------- Vocab small input modal (shared by add / rename / edit-description) ----------
// ---------- 词表小输入弹窗（新增 / 改名 / 改说明共用） ----------

export interface RolePromptSpec {
  title: string;
  /**
   * Name input prefill (undefined = no name field shown).
   *
   * 名称输入框预填值（传 undefined = 不显示名称框）
   */
  name?: string;
  /**
   * Description input prefill (undefined = no description field shown).
   *
   * 说明输入框预填值（传 undefined = 不显示说明框）
   */
  desc?: string;
  namePlaceholder?: string;
  descPlaceholder?: string;
  confirmText: string;
  /**
   * Confirm callback: throwing = notify and keep open (duplicate-name/empty-name/missing-column validation is the data layer model's job).
   *
   * 确认回调：抛错 = 提示并保持打开（重名/空名/缺列等校验由数据层 model 负责）
   */
  onConfirm: (name: string, desc: string) => Promise<void> | void;
}

export class RolePromptModal extends Modal {
  constructor(
    app: App,
    private spec: RolePromptSpec,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl, spec } = this;
    contentEl.addClass("prismlog-role-modal");
    contentEl.createEl("h3", { text: spec.title });
    let name = spec.name ?? "";
    let desc = spec.desc ?? "";
    if (spec.name !== undefined) {
      const prefill = spec.name;
      new Setting(contentEl).setName(t("roleVocab.prompt.name")).addText((t) => {
        t.setPlaceholder(spec.namePlaceholder ?? "")
          .setValue(prefill)
          .onChange((v) => (name = v));
        return t;
      });
    }
    if (spec.desc !== undefined) {
      const prefill = spec.desc;
      new Setting(contentEl).setName(t("roleVocab.prompt.desc")).addText((t) => {
        t.setPlaceholder(spec.descPlaceholder ?? "")
          .setValue(prefill)
          .onChange((v) => (desc = v));
        return t;
      });
    }
    new Setting(contentEl)
      .addButton((b) =>
        b.setButtonText(spec.confirmText).setCta().onClick(() => void this.submit(name, desc)),
      )
      .addButton((b) => b.setButtonText(t("roleVocab.action.cancel")).onClick(() => this.close()));
    this.contentEl.addEventListener("keydown", (e) => {
      // Focus on a button yields to native keyboard activation (Enter→click, single submit), otherwise double-fire
      // 焦点在按钮上让位原生键盘激活（Enter→click，单次提交），否则双触发
      if (e.key !== "Enter") return;
      if ((e.target as Node | null)?.instanceOf(HTMLButtonElement)) return;
      void this.submit(name, desc);
    });
  }

  private async submit(name: string, desc: string): Promise<void> {
    try {
      await this.spec.onConfirm(name.trim(), desc.trim());
      this.close();
    } catch (e) {
      new Notice(t("roleVocab.notice.operationFailed", { msg: modelErrorText(e) }));
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// ---------- Save-time new-word import guidance (one-click add, skippable) ----------
// ---------- 保存新词引导入库（一键加入，可跳过） ----------

/**
 * On saving a work item, new words not in the vocab → ask whether to add them to Config.md;
 * both add and skip end up saving the ledger via onProceed (a failed add does not block —
 * the ledger is the fact source for roles).
 *
 * 保存工作项时发现新词不在词表 → 询问是否加入配置.md；
 * 加入 / 跳过最终都走 onProceed 保存台账（加入失败也不拦截——台账是角色事实源）。
 */
export class RoleVocabImportModal extends Modal {
  constructor(
    app: App,
    private words: string[],
    private onProceed: () => Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("prismlog-role-modal");
    contentEl.createEl("h3", { text: t("roleVocab.import.title") });
    contentEl
      .createDiv("pl-gov-hits-line")
      .setText(
        t("roleVocab.import.wordList", {
          // The enumeration comma is a locale formatting choice
          // 顿号属 locale 格式
          words: this.words.join(getLocale() === "zh" ? "、" : ", "),
        }),
      );
    contentEl.createDiv({
      text: t("roleVocab.import.desc", { configPath: configPath(this.app) }),
      cls: "pl-import-desc",
    });
    new Setting(contentEl)
      .addButton((b) =>
        b.setButtonText(t("roleVocab.import.addAndSave")).setCta().onClick(() => void this.run(true)),
      )
      .addButton((b) =>
        b.setButtonText(t("roleVocab.import.skip")).onClick(() => void this.run(false)),
      )
      .addButton((b) => b.setButtonText(t("roleVocab.action.cancel")).onClick(() => this.close()));
  }

  private async run(added: boolean): Promise<void> {
    if (added) {
      try {
        await addRolesToConfig(this.app, this.words);
      } catch (e) {
        new Notice(t("roleVocab.import.addFailed", { msg: modelErrorText(e) }));
      }
    }
    this.close();
    try {
      await this.onProceed();
    } catch (e) {
      new Notice(t("roleVocab.import.saveFailed", { msg: modelErrorText(e) }));
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// ---------- Settings-page "Role Vocab" management section ----------
// ---------- 设置页「角色词表」管理区 ----------

/**
 * Appends a "Role Vocab" section to the settings-page container: each row name/description/[Rename]/[Edit description]/[Delete]
 * + "Add role" at the bottom. Add/edit-description = pure vocab edits, executed directly; rename/delete count hits first
 * when the ledger is involved (readWorld + countRoleHits): hits >= 1 opens the three-part confirm modal, hits = 0
 * executes without a modal.
 *
 * 在设置页容器追加「角色词表」区块：每行 名称/说明/[改名]/[改说明]/[删除] + 底部「新增角色」。
 * 增/改说明 = 纯词表编辑直接执行；改名/删除涉及台账时先统计命中（readWorld + countRoleHits），
 * 命中 ≥1 弹三件套确认框，命中 = 0 不弹框直接执行。
 */
export function renderRoleVocabSection(
  container: HTMLElement,
  app: App,
  onDataChanged: () => void,
): void {
  const host = container.createDiv("pl-vocab");
  const refresh = (): void => {
    host.empty();
    void buildVocabSection(host, app, onDataChanged, refresh);
  };
  refresh();
}

async function buildVocabSection(
  host: HTMLElement,
  app: App,
  onDataChanged: () => void,
  refresh: () => void,
): Promise<void> {
  host.createEl("h3", { text: t("roleVocab.section.title") });
  host.createDiv({
    text: t("roleVocab.section.intro", { configPath: configPath(app) }),
    cls: "pl-vocab-intro",
  });
  let roles: ConfigRoleEntry[] = [];
  try {
    // Missing file = empty vocab (no creation, no error; creation only goes through the write-back path)
    // 缺文件 = 空词表（不创建不报错，创建只走写回通道）
    roles = await loadConfig(app);
  } catch (e) {
    host.createDiv({
      text: t("roleVocab.section.readFailed", { msg: modelErrorText(e) }),
      cls: "pl-vocab-empty",
    });
    return;
  }
  if (!roles.length) {
    host.createDiv({
      // "Add role" shares the key with the section-bottom button (the embedded button name stays linked, no duplicated translation)
      // 「新增角色」与区块底部按钮同源键（内嵌按钮名联动，不复制译文）
      text: t("roleVocab.section.empty", { addBtn: t("roleVocab.section.add") }),
      cls: "pl-vocab-empty",
    });
  }
  for (const role of roles) {
    new Setting(host)
      .setName(role.name)
      .setDesc(role.desc || t("roleVocab.section.noDesc"))
      .addButton((b) =>
        b
          .setButtonText(t("roleVocab.section.rename"))
          .onClick(() => void promptRename(app, role.name, onDataChanged, refresh)),
      )
      .addButton((b) =>
        b.setButtonText(t("roleVocab.section.editDesc")).onClick(() => void promptDesc(app, role, refresh)),
      )
      .addButton((b) => {
        markDestructive(b);
        return b
          .setButtonText(t("roleVocab.section.delete"))
          .onClick(() => void startRemove(app, role.name, onDataChanged, refresh));
      });
  }
  new Setting(host)
    .setName(t("roleVocab.section.add"))
    .setDesc(t("roleVocab.section.addDesc"))
    .addButton((b) =>
      b.setButtonText(t("roleVocab.section.add")).setCta().onClick(() => {
        new RolePromptModal(app, {
          title: t("roleVocab.section.add"),
          name: "",
          desc: "",
          namePlaceholder: t("roleVocab.prompt.namePlaceholder"),
          descPlaceholder: t("roleVocab.prompt.descPlaceholder"),
          confirmText: t("roleVocab.prompt.confirmAdd"),
          onConfirm: async (name, desc) => {
            // Duplicate name/empty name/line breaks error from model addRole → the modal stays open and notifies
            // labels forwarding: an en doc auto-creates tables/sections with en word forms; a zh doc passes nothing = as-is
            // 重名/空名/含换行由 model addRole 报错 → 弹窗保持打开并提示
            // labels 转发：en 文档自动建表/建分节用 en 词形；zh 文档不传 = 按缺省原样
            await processConfig(app, (lines, labels) => addRole(lines, name, desc, labels));
            new Notice(t("roleVocab.notice.added", { name }));
            refresh();
          },
        }).open();
      }),
    );
}

/**
 * Rename entry: a small modal collects the new word; a duplicate in the vocab = merge (three-part confirmation).
 *
 * 改名入口：小弹窗收新词；词表内重名 = 合并（三件套确认）
 */
async function promptRename(
  app: App,
  role: string,
  onDataChanged: () => void,
  refresh: () => void,
): Promise<void> {
  new RolePromptModal(app, {
    title: t("roleVocab.prompt.renameTitle", { role }),
    name: role,
    namePlaceholder: t("roleVocab.prompt.renamePlaceholder"),
    confirmText: t("roleVocab.action.ok"),
    onConfirm: (newName) => {
      if (!newName) {
        new Notice(t("roleVocab.notice.nameEmpty"));
        return;
      }
      if (newName === role) {
        new Notice(t("roleVocab.notice.nameUnchanged"));
        return;
      }
      void runRename(app, role, newName, onDataChanged, refresh);
    },
  }).open();
}

/**
 * Rename execution: no hits = pure vocab edit (or a vocab merge-into-one-line); hits >= 1 → three-part modal (vocab + ledger written back together).
 *
 * 改名执行：无命中 = 纯词表编辑（或词表并一行）；命中 ≥1 → 三件套（词表 + 台账一起写回）
 */
async function runRename(
  app: App,
  role: string,
  to: string,
  onDataChanged: () => void,
  refresh: () => void,
): Promise<void> {
  try {
    const world = await readWorld(app);
    const hits = findRoleHits(world.items, role);
    const toHits = countRoleHits(world.items, to);
    const overlap = world.items.filter(
      (it) => it.fields.roles.includes(role) && it.fields.roles.includes(to),
    ).length;
    if (!hits.length) {
      // No hits = pure vocab edit: no confirm modal, no ledger touch (and no ledger file conjured by the write-back)
      // 无命中 = 纯词表编辑，不弹确认框、不动台账（也不因写回而凭空建台账文件）
      let merged = false;
      await processConfig(app, (lines) => {
        const r = renameRoleInConfig(lines, role, to);
        merged = r.merged;
        return r.lines;
      });
      new Notice(
        merged
          ? t("roleVocab.notice.mergedVocabOnly", { role, to })
          : t("roleVocab.notice.renamedVocabOnly", { role, to }),
      );
      refresh();
      return;
    }
    const toInVocab = (await loadConfig(app)).some((e) => e.name === to);
    new RoleGovernModal(app, {
      kind: toInVocab ? "merge" : "replace",
      role,
      to,
      hits,
      toHits,
      overlap,
      onConfirm: async () => {
        await processConfig(app, (lines) => renameRoleInConfig(lines, role, to).lines);
        const r = await ledgerBatchRenameRole(app, role, to);
        onDataChanged();
        refresh();
        const overlapNote = r.merged ? t("roleVocab.notice.overlapNote", { k: overlap }) : "";
        new Notice(
          toInVocab
            ? t("roleVocab.notice.mergedWithLedger", { role, to, n: r.hits, overlapNote })
            : t("roleVocab.notice.renamedWithLedger", { role, to, n: r.hits, overlapNote }),
        );
      },
    }).open();
  } catch (e) {
    new Notice(t("roleVocab.notice.operationFailed", { msg: modelErrorText(e) }));
  }
}

/**
 * Edit description = pure config operation (no ledger touch, no confirmation modal).
 *
 * 改说明 = 纯配置操作（不动台账，无确认框）
 */
async function promptDesc(app: App, role: ConfigRoleEntry, refresh: () => void): Promise<void> {
  new RolePromptModal(app, {
    title: t("roleVocab.prompt.descTitle", { name: role.name }),
    desc: role.desc,
    descPlaceholder: t("roleVocab.prompt.descPlaceholder"),
    confirmText: t("roleVocab.prompt.confirmDesc"),
    onConfirm: async (_name, desc) => {
      // RolePromptModal.submit passes the callback (name, desc) positionally (roleVocab.ts submit),
      // and the edit-description modal has no name field (spec.name = undefined → the first arg is always an empty string).
      // The description is therefore taken from the second arg.
      // No hit / missing "description" column errors come from model updateRoleDesc → the modal stays open and notifies
      // RolePromptModal.submit 按 (name, desc) 位置传参回调（roleVocab.ts submit），
      // 而改说明弹窗无名称框（spec.name = undefined → 首参恒为空串）。
      // 因此说明取第二参。
      // 未命中/表头缺「说明」列由 model updateRoleDesc 报错 → 弹窗保持打开并提示
      await processConfig(app, (lines) => updateRoleDesc(lines, role.name, desc));
      new Notice(t("roleVocab.notice.descUpdated", { name: role.name }));
      refresh();
    },
  }).open();
}

/**
 * Delete: hits = 0 removes the vocab entry directly; hits >= 1 → three-part modal (single convention:
 * delete = vocab removal + ledger declarations cleared).
 *
 * 删除：命中 = 0 直接移除词表条目；命中 ≥1 → 三件套（单口径：删 = 词表移除并清台账声明）
 */
async function startRemove(
  app: App,
  role: string,
  onDataChanged: () => void,
  refresh: () => void,
): Promise<void> {
  try {
    const world = await readWorld(app);
    const hits = findRoleHits(world.items, role);
    if (!hits.length) {
      await processConfig(app, (lines) => removeRole(lines, role));
      new Notice(t("roleVocab.notice.removedVocabOnly", { role }));
      refresh();
      return;
    }
    new RoleGovernModal(app, {
      kind: "remove",
      role,
      hits,
      toHits: 0,
      overlap: 0,
      onConfirm: async () => {
        await processConfig(app, (lines) => removeRole(lines, role));
        const n = await ledgerBatchRemoveRole(app, role);
        onDataChanged();
        refresh();
        new Notice(t("roleVocab.notice.deleted", { role, n }));
      },
    }).open();
  } catch (e) {
    new Notice(t("roleVocab.notice.operationFailed", { msg: modelErrorText(e) }));
  }
}
