/**
 * First-run welcome / setup dialog (and the manual "welcome guide" re-entry).
 *
 * Two modes share one layout:
 * - setup: first enable with no data files. The user picks the data file language; closing the
 *   dialog is a cancel - nothing is created and the wizard is offered again on the next active
 *   use of a data surface (or from the command palette). Only "Get started" commits.
 * - guide: opened later from the command palette or the settings page. Shows the current data
 *   files and the same usage introduction; no language switch happens here (changing the setting
 *   never converts existing files).
 *
 * 首启欢迎 / 初始化弹窗（以及手动重开的「欢迎向导」）。
 *
 * 两种模式共用一套布局：
 * - setup：首次启用且没有任何数据文件时。用户选择数据文件语言；关闭弹窗 = 取消——
 *   不创建任何文件，下次主动使用数据功能（或从命令面板）时再次提供向导。
 *   只有「开始使用」才会落定。
 * - guide：之后从命令面板或设置页打开。显示当前数据文件与同一套用法介绍；这里不改语言
 *   （改设置不会转换既有文件）。
 */

import { App, Modal, Setting, setIcon } from "obsidian";
import { DATA_FILE_NAMES, type DataFileLanguage } from "./model";
import { t } from "./i18n";

export type SetupModalMode = "setup" | "guide";

/**
 * Dialog result: the chosen language plus whether to open the Gantt view afterwards.
 *
 * 弹窗结果：所选语言 + 是否在完成后打开甘特图。
 */
export interface SetupModalResult {
  language: DataFileLanguage;
  openGantt: boolean;
}

export interface SetupModalOptions {
  mode: SetupModalMode;
  /**
   * Preselected language: the resolved UI language for first run, or the current data language
   * for the guide.
   *
   * 预选语言：首启 = 解析后的界面语言；向导 = 当前数据语言。
   */
  initialLanguage: DataFileLanguage;
  /**
   * --pl-scale value (same governance as the three views / create modal); omitted = 1.
   *
   * --pl-scale 值（与三视图 / 新建弹窗同口径）；省略 = 1。
   */
  uiScale?: string;
  /**
   * Guide mode only: the actual resolved data file names (legacy fallback included). When
   * omitted, the names are derived from initialLanguage.
   *
   * 仅向导模式：实际解析出的数据文件名（含 legacy 回落）。省略时按
   * initialLanguage 推导。
   */
  guideFiles?: { ledger: string; config: string };
}

class SetupModal extends Modal {
  private language: DataFileLanguage;
  private openGantt = true;
  private finished = false;
  private readonly opts: SetupModalOptions;
  private readonly onDone: (result: SetupModalResult | null) => void;

  constructor(app: App, opts: SetupModalOptions, onDone: (result: SetupModalResult | null) => void) {
    super(app);
    this.opts = opts;
    this.language = opts.initialLanguage;
    this.onDone = onDone;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("prismlog-welcome-modal");
    if (this.opts.uiScale) contentEl.style.setProperty("--pl-scale", this.opts.uiScale);

    // Header: icon + title + one-paragraph pitch (a little presence on first enable)
    // 头部：图标 + 标题 + 一段介绍（首次启用时给插件一点存在感）
    const head = contentEl.createDiv("pl-welcome-head");
    const iconEl = head.createDiv("pl-welcome-icon");
    setIcon(iconEl, "sparkles");
    const headText = head.createDiv("pl-welcome-head-text");
    headText.createEl("h2", { text: t("setup.title") });
    headText.createEl("p", { text: t("setup.intro"), cls: "pl-welcome-intro" });

    const names = DATA_FILE_NAMES;
    if (this.opts.mode === "setup") {
      // Language choice: governs the file names + the new-file template of the ledger/config.
      // The preview updates live so the consequence is visible before committing.
      // 语言选择：决定台账/配置的文件名与新建模板；预览随选择即时更新，落定前就能看到后果。
      new Setting(contentEl)
        .setName(t("setup.language.name"))
        .setDesc(t("setup.language.desc"))
        .addDropdown((d) => {
          d.addOption("zh", t("main.setting.dataFileLanguage.opt.zh"));
          d.addOption("en", t("main.setting.dataFileLanguage.opt.en"));
          d.setValue(this.language).onChange((v) => {
            this.language = v === "zh" ? "zh" : "en";
            this.updateFilePreview();
          });
        });
      const preview = contentEl.createDiv("pl-welcome-files");
      this.filePreviewEl = preview;
      this.updateFilePreview();
    } else {
      // Guide mode: current files only; no switch here (the setting never converts existing files).
      // Prefer the actual resolved names (legacy fallback can differ from the setting).
      // 向导模式：只显示当前文件；这里不做切换（设置不会转换既有文件）。
      // 优先用实际解析出的文件名（legacy 回落可能与设置不同）。
      const files = this.opts.guideFiles;
      contentEl.createDiv({
        text: t("setup.guide.current", {
          files: files
            ? `${files.ledger} / ${files.config}`
            : `${names.ledger[this.language]} / ${names.config[this.language]}`,
        }),
        cls: "pl-welcome-files",
      });
    }

    // Three short steps: what the plugin creates, what the three views do, how to start
    // 三个短步骤：插件会建什么、三视图各自做什么、从哪里开始
    const steps = contentEl.createDiv("pl-welcome-steps");
    this.renderStep(steps, t("setup.step.files.title"), t("setup.step.files.desc"));
    this.renderStep(steps, t("setup.step.views.title"), t("setup.step.views.desc"));
    this.renderStep(steps, t("setup.step.start.title"), t("setup.step.start.desc"));

    if (this.opts.mode === "setup") {
      new Setting(contentEl)
        .setName(t("setup.openGantt.name"))
        .setDesc(t("setup.openGantt.desc"))
        .addToggle((tg) =>
          tg.setValue(true).onChange((v) => {
            this.openGantt = v;
          }),
        );
    }

    const actions = contentEl.createDiv("pl-welcome-actions");
    if (this.opts.mode === "setup") {
      const start = actions.createEl("button", { text: t("setup.start"), cls: "mod-cta" });
      start.addEventListener("click", () =>
        this.finish({ language: this.language, openGantt: this.openGantt }),
      );
      contentEl.createDiv({ text: t("setup.dismissHint"), cls: "pl-welcome-dismiss" });
    } else {
      const open = actions.createEl("button", { text: t("setup.guide.openGantt"), cls: "mod-cta" });
      open.addEventListener("click", () =>
        this.finish({ language: this.language, openGantt: true }),
      );
      const close = actions.createEl("button", { text: t("setup.guide.close") });
      close.addEventListener("click", () => this.finish(null));
    }
  }

  private filePreviewEl: HTMLElement | null = null;

  private updateFilePreview(): void {
    if (!this.filePreviewEl) return;
    const names = DATA_FILE_NAMES;
    this.filePreviewEl.setText(
      t("setup.files.preview", {
        ledger: names.ledger[this.language],
        config: names.config[this.language],
      }),
    );
  }

  private renderStep(parent: HTMLElement, title: string, desc: string): void {
    const card = parent.createDiv("pl-welcome-step");
    card.createDiv({ text: title, cls: "pl-welcome-step-title" });
    card.createDiv({ text: desc, cls: "pl-welcome-step-desc" });
  }

  private finish(result: SetupModalResult | null): void {
    if (this.finished) return;
    this.finished = true;
    this.close();
    this.onDone(result);
  }

  onClose(): void {
    // Dismissal (X / Esc / click outside) is a cancel in both modes: nothing is created and the
    // setup flag stays false, so the next active use offers the wizard again. Only "Get started"
    // (finish with a result) commits.
    // 直接关闭（X / Esc / 点外部）在两种模式下都算取消：不创建任何文件、初始化标记保持 false，
    // 下次主动使用数据功能时再次提供向导。只有「开始使用」（带结果 finish）才落定。
    if (!this.finished) {
      this.finished = true;
      this.onDone(null);
    }
    this.contentEl.empty();
  }
}

/**
 * Opens the dialog and resolves with its result (null = closed without committing; in setup mode
 * that means cancelled, so the caller must not create any file).
 *
 * 打开弹窗并返回结果（null = 未落定就关闭；setup 模式下即取消，调用方不得创建任何文件）。
 */
export function openSetupModal(
  app: App,
  opts: SetupModalOptions,
): Promise<SetupModalResult | null> {
  return new Promise((resolve) => {
    new SetupModal(app, opts, resolve).open();
  });
}
