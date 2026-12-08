import { Notice } from "obsidian";
import { readWorld } from "./data";
import { VIEW_TYPE_GANTT } from "./ganttView";
import {
  buildWorkRecords,
  collectDueReminders,
  filterRemindedToday,
  parseDay,
  pruneRemindState,
  remindLeadText,
  resolveLedger,
  todayString,
  type RemindState,
  type RemindTarget,
} from "./model";
import { getLocale, listJoin, t } from "./i18n";
import type PrismLogPlugin from "./main";

/**
 * Due-date advance reminder engine (presentation layer):
 * - Scan = ledger "plan end" + derived statuses; which items should remind is decided
 *   wholly by pure functions in model;
 * - Timing = one scan at startup (after layout is ready, avoiding the startup index race) +
 *   an hourly recheck via registerInterval (auto-cleaned on plugin unload) + a throttled
 *   recheck on vault changes (reused by main.scheduleRefresh);
 * - Channel = in-app Notice + status bar badge (due count; click opens the gantt);
 * - Anti-nag = data.json records each item's last reminded date; the same item reminds at
 *   most once a day (the check is model.filterRemindedToday; stale keys are pruned with
 *   pruneRemindState before saving).
 *
 * 到期提前提醒引擎（表现层）：
 * - 扫描 = 台账「计划结束」+ 推导状态，哪些项该提醒的判定全在 model 纯函数；
 * - 时机 = 启动扫描一次（等布局就绪，避开启动期索引竞态）+ registerInterval
 *   每小时复查（插件卸载自动清理）+ vault 变化节流后复查（main.scheduleRefresh 复用）；
 * - 通道 = 应用内 Notice + 状态栏徽标（临期计数，点击打开甘特图）；
 * - 防骚扰 = data.json 记每条最后提醒日期，同一条一天最多提醒一次
 *   （判定在 model.filterRemindedToday，落盘前用 pruneRemindState 清残留键）。
 */

/**
 * Recheck interval: hourly
 *
 * 复查周期：每小时
 */
const REMIND_SCAN_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Detail-line cap for a single Notice: beyond it, merge into one summary to avoid a
 * startup-time flood
 *
 * 单条 Notice 的明细条数上限：超过则合并为一条汇总，避免启动期刷屏
 */
const NOTICE_DETAIL_LIMIT = 5;

/**
 * Text of one reminder (shared by Notice detail lines / badge tooltip)
 *
 * 一条提醒的文案（Notice 明细行 / 徽标悬停共用）
 */
function targetLine(target: RemindTarget): string {
  // {mark} is a display surface: the remind.mark.blocked entry (the ⛔ symbol is
  // locale-neutral; the status word/punctuation follows the language; zh = "⛔阻塞，"
  // verbatim); the target.blocked boolean and collectDueReminders' done-exemption/
  // blocked marking (pure model functions) are not affected. {leadText} = model remindLeadText
  // (parameterized wiring: pass the dialect per the current locale; the zh locale
  // passes nothing = the default).
  // {mark} 为显示面：remind.mark.blocked 词条（符号 ⛔ locale 中立，状态词/标点
  // 随语言，zh = "⛔阻塞，" 逐字）；target.blocked 布尔与 collectDueReminders 的
  // 已完成豁免/阻塞判定（model 纯函数）不受影响。{leadText} = model remindLeadText（参数化
  // 接线：随当前 locale 传 dialect，zh locale 不传 = 缺省）。
  const mark = target.blocked ? t("remind.mark.blocked") : "";
  return t("remind.targetLine", {
    path: target.path.join(" / "),
    mark,
    leadText: remindLeadText(target.lead, getLocale() === "en" ? "en" : undefined),
    planEnd: target.planEnd,
  });
}

export class RemindEngine {
  private badge: HTMLElement;
  /**
   * Re-entry guard: skip this trigger while the last scan (full read + save) hasn't finished
   *
   * 防重入：上次扫描未完（读全库 + 落盘）时跳过本次触发
   */
  private scanning = false;

  constructor(private plugin: PrismLogPlugin) {
    this.badge = plugin.addStatusBarItem();
    this.badge.addClass("pl-remind-badge");
    this.badge.hide();
    this.badge.onclick = () => void plugin.activateView(VIEW_TYPE_GANTT);
  }

  /**
   * One scan at startup + an hourly recheck via registerInterval (auto-cleaned on unload)
   *
   * 启动扫描一次 + registerInterval 每小时复查（卸载自动清理）
   */
  start(): void {
    this.plugin.app.workspace.onLayoutReady(() => void this.scan());
    this.plugin.registerInterval(
      window.setInterval(() => void this.scan(), REMIND_SCAN_INTERVAL_MS),
    );
  }

  /**
   * One scan: first update the status bar badge (all due counts, unaffected by anti-nag);
   * a Notice goes out only for items "not reminded today", and the anti-nag date is
   * recorded to disk.
   *
   * 扫描一次：先更新状态栏徽标（全部临期计数，不受防骚扰影响）；
   * 有「今天还没提醒过」的条目才发 Notice，并记防骚扰日期落盘。
   */
  async scan(): Promise<void> {
    if (this.scanning) return;
    this.scanning = true;
    try {
      const { settings } = this.plugin;
      if (!settings.remindEnabled) {
        this.renderBadge([]);
        return;
      }
      const world = await readWorld(this.plugin.app);
      const resolved = resolveLedger(world.items);
      const todayDay = parseDay(todayString());
      const targets = collectDueReminders(
        resolved,
        buildWorkRecords(world.days),
        todayDay,
        settings.remindLeadDays,
      );
      this.renderBadge(targets);
      const fresh = filterRemindedToday(targets, settings.remindLast, todayDay);
      if (!fresh.length) return;
      this.notify(fresh, targets.length);
      const next: RemindState = { ...settings.remindLast };
      const today = todayString();
      for (const t of fresh) next[t.key] = today;
      settings.remindLast = pruneRemindState(
        next,
        resolved.map((i) => i.key),
      );
      await this.plugin.saveSettings();
    } finally {
      this.scanning = false;
    }
  }

  /**
   * Status bar badge (due count): hidden at 0; hover lists all items, click opens the gantt
   *
   * 状态栏徽标（临期计数）：0 条隐藏；悬停列全部条目，点击打开甘特图
   */
  private renderBadge(targets: RemindTarget[]): void {
    this.badge.empty();
    if (!targets.length) {
      this.badge.hide();
      return;
    }
    this.badge.setText(`⏰ ${targets.length}`);
    this.badge.setAttribute(
      "title",
      t("remind.badgeTooltip", { lines: targets.map(targetLine).join("\n") }),
    );
    this.badge.show();
  }

  /**
   * Notice channel: ≤5 items listed line by line (stays until manually dismissed); more
   * than that → one summary (auto-dismisses)
   *
   * Notice 通道：≤5 条逐行列出（常驻直到手动关闭），更多则汇总一条（自动消失）
   */
  private notify(fresh: RemindTarget[], total: number): void {
    if (fresh.length <= NOTICE_DETAIL_LIMIT) {
      const frag = document.createDocumentFragment();
      const head = document.createElement("div");
      head.textContent = t("remind.noticeHead", { n: fresh.length });
      frag.appendChild(head);
      for (const t of fresh) {
        const div = document.createElement("div");
        div.textContent = targetLine(t);
        frag.appendChild(div);
      }
      new Notice(frag, 0);
      return;
    }
    new Notice(
      t("remind.noticeSummary", {
        total,
        limit: NOTICE_DETAIL_LIMIT,
        titles: listJoin(fresh.slice(0, NOTICE_DETAIL_LIMIT).map((item) => item.title)),
      }),
    );
  }
}
