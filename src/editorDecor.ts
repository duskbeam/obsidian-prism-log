import { App, TFile, editorInfoField } from "obsidian";
import { RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, hoverTooltip } from "@codemirror/view";
import type { DecorationSet, ViewUpdate } from "@codemirror/view";
import { ledgerPath, scopeDir } from "./data";
import { t, type TranslationKey } from "./i18n";
import {
  findSimilarTitles,
  headingLevelOf,
  isPathInScope,
  parseLedger,
  parseWeekFileName,
  pathKey,
  scanJournalHeads,
  weekNoteStem,
  type JournalHead,
  type LedgerItem,
} from "./model";

/**
 * Editor enhancement: CodeMirror 6 editing infrastructure —
 * - ledger-existence decoration (journal ↔ ledger "spell check": orphan work-item
 *   headings get an amber wavy underline)
 * - journal heading level indent rendering (editing-mode Decoration.line indented by
 *   tree depth)
 * - jump-target flash (after a gantt/log jump, the target line highlights for 1 second
 *   then fades out, via the official one-shot StateEffect channel)
 * - Weekly-note editing-state heading size flattening (level 1~6 real heading lines
 *   get the pl-flat line decoration; the font-size/line-height flattening itself is done by
 *   styles.css under that anchor; reading view untouched)
 * Architecture direction (acyclic): views → editorDecor → data/model, one-way; this module
 * does not import main.ts (main.ts is the top-level assembler importing this module in
 * reverse); the plugin shape is the minimal structural type PrismLogEditorHost.
 * @codemirror/state and @codemirror/view are host-built stable surfaces (the esbuild
 * external allowlist); devDeps are type-only and never reach the bundle; the CM built-in
 * versions are not in typings, so the type checker cannot confirm the host's actual API surface.
 *
 * 编辑器增强：CodeMirror 6 编辑基建——
 * - 台账存在性装饰（周记 ↔ 台账"拼写核对"：孤儿工作项标题画琥珀波浪线）
 * - 周记标题层级缩进渲染（编辑态 Decoration.line 按树深缩进）
 * - 落点闪烁（甘特/日志跳转后目标行高亮 1 秒淡出，StateEffect 官方一次性消息通道）
 * - 周记编辑态标题字号压平（1~6 级真标题行挂 pl-flat 行装饰，字号/行距压平由
 *   styles.css 在该锚点下完成；阅读态不动）
 * 架构方向（无环）：views → editorDecor → data/model 单向；本模块不 import main.ts
 * （main.ts 是顶层组装者反向导入本模块），插件形状用最小结构类型 PrismLogEditorHost。
 * @codemirror/state、@codemirror/view 是宿主内置稳定面（esbuild external 白名单），
 * devDeps 只作类型专用、不进产物；CM 内置版本不在 typings，类型检查器无法确认宿主实际提供的 API 面。

/**
 * Flash schemes (a registry, following the principle
 * "separate the interface from the implementation"): the scheme set is fixed but
 * extensible; the implementation is switchable keyframes.
 *
 * 闪烁方案（注册表，遵循"接口和实现分开"的原则）：方案集固定可增补，实现=keyframes 可切换
 */
export interface FlashScheme {
  id: string;
  /**
   * Total animation duration (ms) — must match the duration of the corresponding keyframes
   * in styles.css; change both sides together.
   *
   * 动画总时长（毫秒）——与 styles.css 对应 keyframes 时长一致，两边同步改
   */
  ms: number;
  /**
   * Scheme class added on top of .pl-flash (keyframes live in styles.css)
   *
   * 附加在 .pl-flash 上的方案类（keyframes 在 styles.css）
   */
  cssClass: string;
}

/**
 * Flash scheme set: pulse double pulse (default) / bar amber bar /
 * fade strong fade, switchable on the settings page.
 * Display words are dictionary-keyed: the registry stores only the id and functional fields (no
 * name/desc); display words come from the dictionary via flashSchemeLabel()
 * (flash.scheme.{id}.*) — when adding an entry, add the same-id keys to locales/editor.ts too.
 *
 * 闪烁方案集：pulse 双脉冲默认 / bar 琥珀竖条 / fade 加浓渐隐，设置页可切换。
 * 显示词键化：注册表仅存 id 与功能字段（无 name/desc），显示词经 flashSchemeLabel()
 * 取词典 flash.scheme.{id}.* 词条——新增条目时须在 locales/editor.ts 同步补同 id 键。
 */
export const FLASH_SCHEMES: FlashScheme[] = [
  { id: "pulse", ms: 1800, cssClass: "pl-flash-pulse" },
  { id: "bar", ms: 1600, cssClass: "pl-flash-bar" },
  { id: "fade", ms: 1600, cssClass: "pl-flash-strong" },
];

/**
 * Scheme id → scheme (unknown id falls back to the default double pulse)
 *
 * 方案 id → 方案（未知 id 回落默认双脉冲）
 */
export function flashSchemeOf(id: string): FlashScheme {
  return FLASH_SCHEMES.find((s) => s.id === id) ?? FLASH_SCHEMES[0];
}

/**
 * Scheme display words (registry keying): the FLASH_SCHEMES registry stores only the id
 * and functional fields; the render side fetches words from the dictionary via
 * flash.scheme.{id}.{name|desc} (keys live in editor.ts; the id matches the registry entry exactly).
 * Exported so main.ts's settings-page dropdown shares the same mapping; keys are constructed
 * in a controlled way by this function (the id comes from the registry list), so the type
 * assertion is safe.
 *
 * 方案显示词（注册表键化）：FLASH_SCHEMES 注册表仅存 id 与功能字段，渲染面经
 * flash.scheme.{id}.{name|desc} 取词典词条（键进 editor.ts，id 与注册表条目完全一致）。
 * 导出供 main.ts 设置页下拉共用同一映射；键由本函数受控构造（id 来自注册表清单），断言安全。
 */
export function flashSchemeLabel(id: string, part: "name" | "desc"): string {
  return t(`flash.scheme.${id}.${part}` as TranslationKey);
}

// ---------- Ledger cache service (shared by the decoration layer; the editor suggestions consume it too) ----------
// ---------- 台账缓存服务（装饰层共用；编辑器补全也消费） ----------

/**
 * Ledger work-item snapshot: items = the raw list, keys = the pathKey set of all work items,
 * gen = the cache generation counter
 *
 * 台账工作项快照：items 原始列表、keys = 全部工作项 pathKey 集合、gen 缓存代际计数
 */
export interface LedgerSnapshot {
  items: LedgerItem[];
  keys: Set<string>;
  gen: number;
}

let ledgerSnapshot: LedgerSnapshot = { items: [], keys: new Set(), gen: 0 };

/**
 * Current ledger snapshot (read-only reference; decoration/suggestion consumers use gen to
 * decide whether a recompute is needed)
 *
 * 当前台账快照（只读引用；装饰/补全按 gen 判断是否需要重算）
 */
export function getLedgerSnapshot(): LedgerSnapshot {
  return ledgerSnapshot;
}

/**
 * Rebuild the ledger snapshot (called only when the ledger file changes / on
 * scope switch / at startup — decoupled from the per-keystroke document scan). A missing
 * file or a parse error → items emptied but gen still advances (the cache service never
 * throws — decoration is an assistive feature and must not drag editing down; advancing the
 * generation makes old decorations recompute under the "empty ledger" policy instead of
 * staying on a stale snapshot).
 *
 * 重建台账快照（只在台账文件变化 / 作用域切换 / 启动时调，与每击键的
 * 文档扫描解耦）。缺文件或解析异常 → items 置空但 gen 仍推进（缓存服务永不抛——装饰是
 * 辅助功能不能拖垮编辑；推进代际让旧装饰按"空台账"策略重算而非停留在过期快照上）。
 */
export async function refreshLedgerSnapshot(app: App): Promise<void> {
  try {
    const file = app.vault.getAbstractFileByPath(ledgerPath(app));
    const items =
      file instanceof TFile ? parseLedger(file.path, await app.vault.cachedRead(file)) : [];
    ledgerSnapshot = {
      items,
      keys: new Set(items.map((it) => pathKey(it.parentPath.concat(it.title)))),
      gen: ledgerSnapshot.gen + 1,
    };
  } catch (e) {
    ledgerSnapshot = { items: [], keys: new Set(), gen: ledgerSnapshot.gen + 1 };
    // Silent reset to empty: the decoration side already has the gantt "unlinked" chip as a
    // fallback, so editing is not disturbed
    // 静默置空：装饰面已有甘特"未关联"chip 兜底，不打扰编辑
    void e;
  }
}

/**
 * Vault-relative file path → file name stem (strips the directory and the .md suffix).
 * Shared precondition check for editing/reading mode: the stem is recognized as a weekly
 * journal via parseWeekFileName (non-journal files get zero decoration).
 * The implementation lives in model.ts (a pure function, testable).
 *
 * 文件 vault 相对路径 → 文件名主干（去目录与 .md 后缀）。
 * 供编辑态/阅读态共同的前置判定：主干经 parseWeekFileName 认周记（非周记文件零装饰）。
 * 实现住 model.ts（纯函数可测）。
 */
export { weekNoteStem } from "./model";

// ---------- jump-target flash: StateEffect (outside world → extension) + StateField attaching line decorations ----------
// ---------- 落点闪烁：StateEffect（外部世界 → 扩展）+ StateField 挂行装饰 ----------

/**
 * Flash payload: line = 0-based line number; nonce distinguishes consecutive dispatches;
 * cssClass/ms = the scheme resolved at dispatch time
 *
 * 闪烁载荷：line = 0 基行号；nonce 区分连续多次派发；cssClass/ms = 派发时解析好的方案
 */
const flashEffect = StateEffect.define<{
  line: number;
  nonce: number;
  cssClass: string;
  ms: number;
} | null>();

/**
 * Flash state field: a non-null effect → attach the pl-flash line decoration to that line;
 * null → clear. Any docChanged transaction clears the flash immediately (the flash window
 * is only 1 second).
 *
 * 闪烁状态字段：收到非 null effect → 该行挂 pl-flash 行装饰；null → 清空。
 * 任何 docChanged 事务都会立即清空闪烁（闪烁窗口只有 1 秒）。
 */
const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    if (tr.docChanged) return Decoration.none;
    for (const effect of tr.effects) {
      // Only accept our own effect: tr.effects is the full transaction effect stream (Obsidian's
      // built-in extensions dispatch into it too); the identity check keeps a foreign effect
      // object from being read as a flash payload via .line
      // 只认自己的 effect：tr.effects 是全事务效果流（Obsidian 内建扩展也在往里派发），
      // identity 过滤避免把外来效果对象当闪烁载荷读 .line
      if (!effect.is(flashEffect)) continue;
      if (effect.value === null) return Decoration.none;
      // Clamp the line number against out-of-range (the document may have shrunk between
      // dispatch and application)
      // 行号夹紧防越界（派发与生效之间文档可能又变短）
      const line = Math.min(Math.max(effect.value.line, 0), tr.state.doc.lines - 1);
      const pos = tr.state.doc.line(line + 1).from;
      return Decoration.set([
        Decoration.line({ class: `pl-flash ${effect.value.cssClass}` }).range(pos),
      ]);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * Registry of open editors: flashLine/orphanHover route through it (added when the
 * decoration plugin is constructed / removed on destroy)
 *
 * 打开着的编辑器注册表：flashLine/orphanHover 经此路由（装饰插件构造 add / destroy remove）
 */
const flashViews = new Set<EditorView>();
let flashNonce = 0;
/**
 * Editor host (settings read at dispatch/hover time): injected by createEditorExtensions,
 * assembled at the top level in main.ts
 *
 * 编辑器宿主（派发/悬停时读设置）：createEditorExtensions 注入，main.ts 顶层组装
 */
let editorHost: PrismLogEditorHost | null = null;

/**
 * Flash start delay (ms): after a jump, the page switch/scroll may not have settled while
 * the animation is already burning; wait until "a human can actually see it" before playing,
 * or the eye is missed. The CSS animation-delay uses the same value (styles.css
 * `--pl-flash-delay`); the removal timer = ms + this value (otherwise the decoration would
 * be cleared mid-animation).
 *
 * 闪烁起始延迟（毫秒）：跳转后页面切换/滚动还没到位时
 * 动画已在烧，等"人能看到了"再播才抓得住眼睛。CSS animation-delay 用同值（styles.css
 * `--pl-flash-delay`），摘除计时 = ms + 本值（否则装饰会在动画中段被清）。
 */
export const FLASH_DELAY_MS = 350;

/**
 * jump-target flash dispatch (gantt click-to-add-row, log jump back, jump-to-today call): for the
 * journal editor whose path matches, attach the pl-flash line decoration to the target line
 * under the current scheme and remove it after the scheme's ms (scheme registry,
 * switchable on the settings page). The scheme is read at dispatch time — changing the
 * setting takes effect immediately, no extension reconfiguration needed. No matching open
 * editor → stay silent (the flash is icing on the cake, not a required part of the jump
 * path); the removal dispatch is wrapped in try — the view may already be destroyed.
 *
 * 落点闪烁派发（甘特点击补行、日志回跳、跳到今天调用）：给 path 匹配的周记编辑器目标行
 * 按当前方案挂 pl-flash 行装饰，方案 ms 后摘除（方案注册表，设置页可切）。
 * 方案读取发生在**派发时**——改设置立即生效，无需重配扩展。找不到匹配的已开编辑器就
 * 静默（闪烁只是锦上添花，不是跳转链路的必要环节）；摘除时 dispatch 包 try——视图可能已销毁。
 */
export function flashLine(app: App, path: string, line: number): void {
  // Dispatch routes through the module-level registry; app is only a placeholder (kept to
  // satisfy the parameter contract)
  // 派发经模块级注册表路由；app 仅占位（只为满足形参契约）
  void app;
  const scheme = flashSchemeOf(editorHost?.settings.flashScheme ?? FLASH_SCHEMES[0].id);
  for (const view of flashViews) {
    const info = view.state.field(editorInfoField, false);
    if (info?.file?.path !== path) continue;
    view.dispatch({
      effects: flashEffect.of({ line, nonce: ++flashNonce, cssClass: scheme.cssClass, ms: scheme.ms }),
    });
    // On the CSS side, animation-delay delays before playing (the decoration class attaches
    // immediately; during the delay there is no background, so nothing is visible); the
    // removal timer = ms + delay, so the animation finishes playing before the clear
    // CSS 侧 animation-delay 先延迟再播（装饰类即刻挂上、延迟期间无背景不可见），
    // 摘除计时 = ms + delay，保证动画完整播完才清
    setTimeout(() => {
      try {
        view.dispatch({ effects: flashEffect.of(null) });
      } catch {
        // View already destroyed (tab closed, etc.): a failed flash removal is harmless
        // 视图已销毁（关闭标签页等）：闪烁摘除失败无碍
      }
    }, scheme.ms + FLASH_DELAY_MS);
  }
}

/**
 * fuzzy hover: hovering an orphan heading → a list of similar ledger
 * items for human judgment. findSimilarTitles implements that interface (a pure function
 * in model.ts pinned by tests). Scan/match is computed at hover time (not the keystroke
 * path; scale is a non-issue); same gates as the decoration (scope + journal + the
 * orphanDecor switch — a gentle hint that can be turned off). hoverTooltip is stable
 * CodeMirror 6 core (external allowlist).
 *
 * 模糊悬停：悬停孤儿标题 → 相似台账项清单供人工判断。
 * findSimilarTitles 实现该接口（model.ts 纯函数 + 测试钉契约）。
 * 扫描/匹配按 hover 现算（非击键路径，量级无忧）；与装饰同一套准入判定（作用域 + 周记 +
 * orphanDecor 开关——提示温和可关）。hoverTooltip 为 CodeMirror 6 稳定核心
 * （external 白名单）。
 */
const orphanHover = hoverTooltip(
  (view, pos) => {
    if (!editorHost?.settings.orphanDecor) return null;
    const snap = getLedgerSnapshot();
    // Empty ledger means no candidates (saves one scan)
    // 空台账无候选（免一次扫描）
    if (!snap.keys.size) return null;
    const path = currentFilePath(view);
    if (!path || !isPathInScope(path, scopeDir())) return null;
    const week = parseWeekFileName(weekNoteStem(path));
    if (!week) return null;
    const line = view.state.doc.lineAt(pos);
    const head = scanJournalHeads(
      view.state.doc.toString().split(/\r\n?|\n/),
      week[0],
    ).find((h) => h.line === line.number - 1);
    if (!head) return null;
    // Already registered = a normal line, zero disturbance
    // 已登记 = 正常行，零打扰
    if (snap.keys.has(pathKey(head.path))) return null;
    const similar = findSimilarTitles(
      head.path,
      snap.items.map((i) => ({ title: i.title, parentPath: i.parentPath })),
    );
    const tip = document.createElement("div");
    tip.addClass("pl-orphan-tip");
    tip.createDiv({ cls: "pl-orphan-tip-title", text: t("editorDecor.hover.orphanTitle") });
    if (similar.length) {
      tip.createDiv({ cls: "pl-orphan-tip-label", text: t("editorDecor.hover.similarLabel") });
      const ul = tip.createEl("ul");
      for (const c of similar) {
        const li = ul.createEl("li");
        li.createSpan({ cls: "pl-orphan-tip-item", text: c.title });
        if (c.parentPath.length) {
          li.createSpan({ cls: "pl-orphan-tip-path", text: c.parentPath.join(" / ") });
        }
      }
    } else {
      tip.createDiv({
        cls: "pl-orphan-tip-none",
        // The command name is joined from the same key as the main.ts "Register heading to
        // ledger" command (main.cmd.registerHeadingToLedger); no translation is copied. The
        // key lands in the core fragment; the cross-fragment reference passes
        // compile time via the TranslationKey assertion (same policy as i18n.ts monthLabel's
        // controlled construction); before the fragment is filled, the fallback chain shows
        // the key name (catchable by design).
        // 命令名与 main.ts「登记标题到台账」命令（main.cmd.registerHeadingToLedger）同源键拼接，
        //（与 i18n.ts monthLabel 受控构造同一策略），片未填充前按兜底链显示键名（设计上即可被发现）。
        text: t("editorDecor.hover.none", {
          cmd: t("main.cmd.registerHeadingToLedger" as TranslationKey),
        }),
      });
    }
    return { pos: line.from, create: () => ({ dom: tip }) };
  },
  { hoverTime: 250 },
);

// ---------- decoration plugin: linear stack scan → line decorations (indent) + mark decoration (orphan) ----------
// ---------- 装饰插件：线性栈扫描 → 行装饰（缩进）+ 标记装饰（孤儿） ----------

/**
 * Minimal structural type for the host: depends only on the settings.orphanDecor /
 * settings.journalFlatHeadings / settings.flashScheme switches (avoids an import cycle with
 * main.ts). Instant effect on toggle comes from main.ts via the official reconfiguration
 * channel ("mutable array + workspace.updateOptions()"); the flash scheme is read at
 * dispatch time (no reconfiguration needed).
 *
 * 宿主最小结构类型：只依赖 settings.orphanDecor / settings.journalFlatHeadings /
 * settings.flashScheme 三个开关（避免 import main.ts 成环）。开关翻转的即时生效由
 * main.ts 走"可变数组 + workspace.updateOptions()"官方重配通道；闪烁方案读取发生在
 * 派发时（无需重配）。
 */
export interface PrismLogEditorHost {
  settings: {
    /**
     * ledger-existence decoration switch (amber wavy underline on orphan headings; on by default)
     *
     * 台账存在性装饰开关（孤儿标题画琥珀波浪线；默认开）
     */
    orphanDecor: boolean;
    /**
     * Weekly-note editing-state size-flattening switch (level 1~6 real heading lines get pl-flat,
     * flattened by CSS; on by default)
     *
     * 周记编辑态：字号压平开关（1~6 级真标题行挂 pl-flat，CSS 压平；默认开）
     */
    journalFlatHeadings: boolean;
    /**
     * jump-target flash scheme id (FLASH_SCHEMES; default pulse double pulse)
     *
     * 落点闪烁方案 id（FLASH_SCHEMES；默认 pulse 双脉冲）
     */
    flashScheme: string;
  };
}

/**
 * Journal decoration plugin value: both the constructor and update do only "gate check +
 * whole-document linear scan" (the per-keystroke rescan must be linear — scanJournalHeads
 * is a stack algorithm; documents are small, about 2ms at this scale). Rebuilt only when the
 * document changes / the file switches / the snapshot gen changes / a switch changes; all
 * other updates reuse as is.
 *
 * 周记装饰插件值：构造与 update 都只做"准入判定 + 全文档线性扫描"（每击键重扫必须线性——
 * scanJournalHeads 栈算法，文档量小，该量级约 2ms）。
 * 仅在文档变化 / 所在文件切换 / 快照 gen 变化 / 开关变化时重建，其余 update 直接复用。
 */
class JournalDecorator {
  /**
   * Current decoration set (consumed by ViewPlugin.spec.decorations; RangeSetBuilder output
   * is guaranteed ordered)
   *
   * 当前装饰集（ViewPlugin.spec.decorations 消费；RangeSetBuilder 产出保证有序）
   */
  decorations: DecorationSet = Decoration.none;

  private lastPath: string | null = null;
  private lastGen = -1;
  private lastOrphan = false;
  private lastFlat = false;

  constructor(
    private view: EditorView,
    private host: PrismLogEditorHost,
  ) {
    flashViews.add(view);
    this.decorations = this.build();
  }

  destroy(): void {
    flashViews.delete(this.view);
  }

  update(update: ViewUpdate): void {
    const snap = getLedgerSnapshot();
    const orphanOn = this.host.settings.orphanDecor;
    const flatOn = this.host.settings.journalFlatHeadings;
    // lastPath reads the new state: a file switch changes editorInfoField without docChanged,
    // caught by the path comparison
    // lastPath 读的是新状态：文件切换时 editorInfoField 变化不带 docChanged，靠路径比对接住
    const path = currentFilePath(this.view);
    if (
      !update.docChanged &&
      path === this.lastPath &&
      snap.gen === this.lastGen &&
      orphanOn === this.lastOrphan &&
      flatOn === this.lastFlat
    ) {
      return;
    }
    this.decorations = this.build();
  }

  private build(): DecorationSet {
    const view = this.view;
    const snap = getLedgerSnapshot();
    const orphanOn = this.host.settings.orphanDecor;
    const flatOn = this.host.settings.journalFlatHeadings;
    const path = currentFilePath(view);
    this.lastPath = path;
    this.lastGen = snap.gen;
    this.lastOrphan = orphanOn;
    this.lastFlat = flatOn;
    // Gate (written in logic, not in styles) — empty path / out of scope /
    // non-journal file name → empty decoration set, the extension acts as absent. The scope
    // is read live via scopeDir(), so renames are followed automatically;
    // Ledger.md/Config.md only have #/## headings, and the indent/orphan decorations only
    // match ###~######, so they naturally hit nothing there — no per-file special casing needed.
    // note: flattening also matches #/## (week and day headings treated alike), but it is
    // likewise kept out of non-journals by this gate — ledger/config still get zero decoration
    // 准入判定（写在逻辑里而非样式里）——路径空 / 作用域外 / 非周记文件名
    // → 空装饰集，扩展等于不存在。作用域实时读 scopeDir()，改名自动跟随；
    // 台账.md/配置.md 只有 #/## 标题，缩进/孤儿装饰只认 ###~###### 天然零命中，无需按文件细分。
    // 注意：压平连 #/## 也认（周标题/日标题一视同仁），但压平同样被本判定拦在周记之外，
    // 台账/配置仍零装饰
    if (!path || !isPathInScope(path, scopeDir())) return Decoration.none;
    const week = parseWeekFileName(weekNoteStem(path));
    if (!week) return Decoration.none;
    const monday = week[0];

    const doc = view.state.doc;
    // The line-splitting regex matches CM's internal DefaultSplit (/\r\n?|\n/), guaranteeing
    // a 1:1 alignment between array indexes and doc.line(n) line numbers (doc.toString joins
    // with \n, so normally no \r remains; this same regex here is pure defense)
    // 切行正则与 CM 内部 DefaultSplit（/\r\n?|\n/）一致——保证数组下标与 doc.line(n)
    // 的行号 1:1 对齐（doc.toString 以 \n 连接，正常无 \r 残留；这里同款正则纯作防御）
    const lines = doc.toString().split(/\r\n?|\n/);
    const heads = scanJournalHeads(lines, monday);
    if (!flatOn && !heads.length) return Decoration.none;
    // Line number → scan output (pl-ind/pl-orphan only match ###~###### output inside a day
    // context); pl-flat bypasses this map — it is decided by line shape (headingLevelOf) and
    // does not require a day context
    // 行号 → 扫描产出（pl-ind/pl-orphan 只认 ###~###### 且日上下文内的产出）；
    // pl-flat 不经此映射——它按行形态判定（headingLevelOf），不要求日上下文
    const headByLine = new Map<number, JournalHead>();
    for (const head of heads) headByLine.set(head.line, head);
    const builder = new RangeSetBuilder<Decoration>();
    for (let i = 0; i < lines.length; i++) {
      const head = headByLine.get(i);
      // Flatten off + no scan output on this line: skip
      // 压平关 + 本行无产出：跳过
      if (!flatOn && !head) continue;
      const line = doc.line(i + 1);
      // Weekly-note editing-state size flattening (journalFlatHeadings switch on): level 1~6 real heading
      // lines uniformly get the pl-flat line decoration (week headings, day headings and work
      // items treated alike; ####### fake headings don't count — headingLevelOf shares the
      // scan's regex policy). The flattening of size/line-height/spacing is done under the
      // .pl-flat anchor in styles.css; switch off = the anchor class is not produced →
      // Obsidian's default look is restored unchanged
      // 周记编辑态：字号压平（journalFlatHeadings 开关开）：1~6 级真标题行统一挂 pl-flat
      // 行装饰（周标题/日标题/工作项一视同仁；####### 假标题不算——headingLevelOf 与
      // 扫描同正则策略）。字号/行距/间距的压平在 styles.css 的 .pl-flat 锚点下完成；
      // 开关关 = 不产出锚点类 → Obsidian 默认观感原样恢复
      if (flatOn && headingLevelOf(lines[i]) !== null) {
        builder.add(line.from, line.from, Decoration.line({ class: "pl-flat" }));
      }
      // indent (added regardless of orphan status — indentation is a structural view):
      // the level comes from tree depth, not the # count; with skip-level writing only tree
      // depth reflects the real structure; level 1 (###) gets no indent and no class,
      // 2/3/4 → pl-ind-1/2/3
      // 缩进（不管孤儿与否都加——缩进是结构展示）：按树深而非 # 数定级，
      // 越级书写时树深才反映真实结构；level 1（###）不缩进不产出类，2/3/4 → pl-ind-1/2/3
      if (head && head.level >= 2) {
        builder.add(
          line.from,
          line.from,
          Decoration.line({ class: `pl-ind-${head.level - 1}` }),
        );
      }
      // orphan (only orphans are marked; normal lines get zero marks):
      // a path-level comparison (parent chain + title pathKey) not in the ledger key set →
      // the heading text segment (after the ### prefix to end of line) gets an amber wavy
      // underline; normal lines always stay clean
      // 孤儿（只标孤儿，正常行零标记）：路径级比较（父链 + 标题 pathKey）
      // ∉ 台账键集合 → 标题文本段（### 前缀之后到行尾）画琥珀波浪线；正常行永远干净
      if (head && orphanOn && !snap.keys.has(pathKey(head.path))) {
        const m = /^#{1,6}\s+/.exec(lines[head.line]);
        const from = line.from + (m ? m[0].length : 0);
        if (from < line.to) {
          builder.add(from, line.to, Decoration.mark({ class: "pl-orphan" }));
        }
      }
    }
    return builder.finish();
  }
}

/**
 * The file path associated with the editor (editorInfoField: an officially exported
 * Obsidian StateField; no @since annotation means it long predates 1.13.0)
 *
 * 编辑器关联文件路径（editorInfoField：Obsidian 官方导出的 StateField，无 @since 标注 = 远早于 1.13.0）
 */
function currentFilePath(view: EditorView): string | null {
  const info = view.state.field(editorInfoField, false);
  return info?.file?.path ?? null;
}

/**
 * Editor extension factory (called from main.ts onload): returns the extension array handed
 * to registerEditorExtension. Official mechanism: pass a mutable array, and after its
 * contents change call workspace.updateOptions() to reconfigure all open editors — the
 * toggle's instant effect goes through this path (main.ts reconfigureEditorExtensions).
 * Decoration ranges = line spans (doc.line's from); RangeSetBuilder requires ascending from
 * order and, at the same position, line decorations before mark decorations — the scan is
 * naturally ascending by line, line decorations sit at line start while marks sit after the
 * prefix, so the order is already satisfied.
 *
 * 编辑器扩展工厂（main.ts onload 调用）：返回交给 registerEditorExtension 的扩展数组。
 * 官方机制：传入"可变数组"，数组内容变更后调用 workspace.updateOptions() 即可对全部
 * 已开编辑器重配置——开关翻转的即时生效走这条路（main.ts reconfigureEditorExtensions）。
 * 装饰范围 = 行区间（doc.line 的 from）；RangeSetBuilder 要求按 from 升序且同位处
 * 行装饰先于标记装饰——扫描天然按行升序、行装饰在行首而标记在前缀之后，序已满足。
 */
export function createEditorExtensions(host: PrismLogEditorHost): Extension[] {
  // The flash scheme / hover switch are read from settings at dispatch time through this
  // 闪烁方案/悬停开关派发时经此读设置
  editorHost = host;
  const decorator = ViewPlugin.define(
    (view) => new JournalDecorator(view, host),
    { decorations: (v) => v.decorations },
  );
  return [decorator, orphanHover, flashField];
}
