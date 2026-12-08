import {
  App,
  EditorSuggest,
  type Editor,
  type EditorPosition,
  type EditorSuggestContext,
  type EditorSuggestTriggerInfo,
  type Instruction,
  type TFile,
} from "obsidian";
import { scopeDir } from "./data";
import {
  filterTitleCandidates,
  headingParentContext,
  isPathInScope,
  MARKER_WORD_ALIASES,
  MARKER_WORD_STATUS,
  parseWeekFileName,
  scanJournalHeads,
  STATUS_MARKER_WORDS,
  statusWordCandidates,
  weekNoteStem,
  type TitleCandidateInput,
} from "./model";
import { getLedgerSnapshot } from "./editorDecor";
import { getLocale, statusLabel, t, typeLabel } from "./i18n";

/**
 * Editor enhancement: two EditorSuggest instances —
 * - title completion: inside `#{3,6}` heading lines, complete work-item names from ledger
 *   candidates (split prevention: when the cursor's parent chain is a ledger item, filter
 *   strictly to same-parent items, relaxing to level-only when there is no match; prose/
 *   day-heading/week-heading lines never pop — by design)
 * - status word completion: after the list marker on content lines, complete from the
 *   status marker word list (the list shares its source with the stripMarkerText derivation;
 *   the same MARKER_WORD_STATUS feeds both, so candidate words and status decisions stay in
 *   sync automatically — by design; the candidate word list follows the UI language: zh
 *   canonical words / en alias keys — read matching accepts both word forms, so only the
 *   popped word form changes)
 * Architecture direction (acyclic): editorSuggest → data/model/editorDecor, one-way; main.ts
 * assembles at the top level and imports in reverse. Gates are written in logic:
 * empty file / out of scope / non-journal file name → onTrigger returns null and the
 * suggestions act as absent; onTrigger runs on every keystroke, so gates and the line regex
 * return early.
 *
 * 编辑器增强：EditorSuggest 双实例——
 * - 标题补全：`#{3,6}` 标题行内按台账候选补全工作项名（防分裂：光标父链是台账项时
 *   严格过滤到同父子项，匹配不上放宽为仅层级；散文/日标题/周标题永不弹——设计使然）
 * - 状态词补全：内容行列表符后按状态标记词表补全（词表与 stripMarkerText 推导同源，
 *   同一张 MARKER_WORD_STATUS 喂两处，改词候选与判定自动同步——设计使然；候选词表随界面
 *   语言：zh 规范词 / en 别名键——读匹配对两种词形都认，只换弹出的词形）
 * 架构方向（无环）：editorSuggest → data/model/editorDecor 单向；main.ts 顶层组装反向导入。
 * 准入判定写在逻辑里：文件空 / 作用域外 / 非周记文件名 → onTrigger 返回 null，
 * 建议等于不存在；onTrigger 每击键都跑，准入判定与行正则尽早 return。
 */

// ---------- Shared gates (scope + journal check, same policy as the decoration) ----------
// ---------- 公共准入判定（作用域 + 周记判定，与装饰同一策略） ----------

/**
 * Editor-associated file → that week's Monday (epoch days); empty file / out of scope /
 * file name stem not a journal → null. The scope is read live via scopeDir() (renames are
 * followed automatically); the journal check is identical to editorDecor's
 * (weekNoteStem → parseWeekFileName), so in non-journal files both suggests act as absent.
 *
 * 编辑器关联文件 → 该周周一（epoch days）；文件空 / 作用域外 / 文件名主干非周记 → null。
 * 作用域实时读 scopeDir()（改名自动跟随）；周记判定与 editorDecor 同款
 * （weekNoteStem → parseWeekFileName），非周记文件里两个 suggest 都等于不存在。
 */
function journalMonday(file: TFile | null): number | null {
  if (!file) return null;
  if (!isPathInScope(file.path, scopeDir())) return null;
  const week = parseWeekFileName(weekNoteStem(file.path));
  return week ? week[0] : null;
}

/**
 * Path key (same implementation as model.pathKey): a small same-shape function local to the
 * completion side; the data.ts key function surface is not imported
 *
 * 路径键（与 model.pathKey 同实现）：补全侧就地同形小函数，不引 data.ts 的键函数面
 */
const parentKeyOf = (path: string[]): string => path.join("\u001f");

/**
 * Split the document text by lines: the regex matches CM's internal DefaultSplit
 * (/\r\n?|\n/), guaranteeing a 1:1 alignment between array indexes and scanJournalHeads'
 * line numbers (same defense as editorDecor; normal documents have no residual \r).
 *
 * 文档文本按行切分：正则与 CM 内部 DefaultSplit（/\r\n?|\n/）一致，保证数组下标与
 * scanJournalHeads 的行号 1:1（editorDecor 同款防御，正常文档无 \r 残留）。
 */
function splitDocLines(editor: Editor): string[] {
  return editor.getValue().split(/\r\n?|\n/);
}

// ---------- title completion (work-item name split prevention) ----------
// ---------- 标题补全（工作项名防分裂） ----------

/**
 * The candidate type takes the completion-side projection TitleCandidateInput rather than
 * LedgerItem: getSuggestions consumes filterTitleCandidates' output (a projection of ledger
 * rows), and selection/rendering needs only those four fields — the generic aligns with the
 * data flow.
 *
 * 候选类型取补全面投影 TitleCandidateInput 而非 LedgerItem：getSuggestions 消费的是
 * filterTitleCandidates 的输出（台账行的投影），选中/渲染也只需要这四个字段——泛型与
 * 数据流对齐。
 */
export class TitleSuggest extends EditorSuggest<TitleCandidateInput> {
  constructor(app: App) {
    super(app);
    const instructions: Instruction[] = [
      { command: "↵", purpose: t("editorSuggest.titleInstruction") },
    ];
    this.setInstructions(instructions);
    this.limit = 12;
  }

  /**
   * Trigger: only inside `#{3,6}` heading lines with the cursor in the heading text area
   * (after the `### ` prefix) — by design. Prose/day-heading/week-heading lines never match
   * the regex and never pop; an empty fragment (just typed `### `) still pops — candidates =
   * all ledger items of that level, to aid discovery (filterTitleCandidates' empty-query
   * full-export policy).
   *
   * 触发：仅 `#{3,6}` 标题行内、光标在标题文本区（`### ` 前缀之后）才弹（设计使然）。
   * 散文/日标题/周标题行正则不命中，永不弹；空片段（刚打好 `### `）也弹——候选 = 该层级
   * 全部台账项，方便发现（filterTitleCandidates 空 query 全出策略）。
   */
  onTrigger(
    cursor: EditorPosition,
    editor: Editor,
    file: TFile | null,
  ): EditorSuggestTriggerInfo | null {
    if (journalMonday(file) === null) return null;
    const line = editor.getLine(cursor.line);
    const m = /^(#{3,6})\s/.exec(line);
    if (!m) return null;
    // Cursor still inside the line-start prefix (within the ###) → no pop
    // 光标还在行首前缀里（### 之中）不弹
    if (cursor.ch < m[0].length) return null;
    return {
      start: { line: cursor.line, ch: m[0].length },
      end: cursor,
      query: line.slice(m[0].length, cursor.ch),
    };
  }

  /**
   * Candidates: the ledger snapshot (supplied by the cache service, rebuilt only when the
   * ledger changes — no special handling) is projected, then passed through
   * filterTitleCandidates. The cursor line is located via headingParentContext: if it is not
   * a collected work-item heading (before the first day heading / a prose line — onTrigger's
   * line-start regex blocks most; this is the scan-based fallback), no pop.
   *
   * 候选：台账快照（缓存服务供给，台账变化才重建——不做特殊处理）投影后
   * 走 filterTitleCandidates。光标行经 headingParentContext 定位：不是收集到的工作项标题
   * （首个日标题前/散文行——onTrigger 的行首正则挡了大多数，这里是基于扫描的兜底）不弹。
   */
  getSuggestions(context: EditorSuggestContext): TitleCandidateInput[] {
    const monday = journalMonday(context.file);
    if (monday === null) return [];
    const lines = splitDocLines(context.editor);
    const heads = scanJournalHeads(lines, monday);
    const ctx = headingParentContext(heads, context.end.line);
    if (!ctx) return [];
    const snap = getLedgerSnapshot();
    // Parent-chain awareness (split prevention): if the cursor's parent chain is a ledger
    // item → candidates strictly limited to same-parent items; otherwise relaxed to level-only
    // 父链感知（防分裂）：光标父链是台账某项 → 候选严格到"同父子项"；否则放宽仅层级
    const parentKeyInLedger =
      ctx.parentPath.length > 0 && snap.keys.has(parentKeyOf(ctx.parentPath));
    const items = snap.items.map((i) => ({
      title: i.title,
      parentPath: i.parentPath,
      project: i.fields.project,
      type: i.fields.type,
    }));
    return filterTitleCandidates(
      items,
      context.query,
      ctx.level,
      parentKeyInLedger,
      parentKeyOf,
      ctx.parentPath,
    )
      // If the typed fragment is exactly a ledger exact name (including a re-trigger after
      // selecting a completion) → candidates emptied, popup collapsed: the completion action
      // only swaps text, so popping the same name again is zero-information noise (the
      // framework re-triggers after Enter-completing, which would re-pop the same name in place)
      // 已打片段恰为台账精确名（含选中补全后的再触发）→ 候选清空、浮层收起：补全动作
      // 只换文本，同名再弹是零信息噪声（回车补全后框架会再触发，同名会原地重弹）
      .filter((it) => it.title !== context.query.trim())
      .slice(0, 20);
  }

  /**
   * Candidate row = title (bold) + small project/type chips (drawn only when set) + level
   * hint (not drawn when the parent chain is empty) — by design
   *
   * 候选行 = 标题（加粗）+ 项目/类型小 chip（有值才画）+ 层级提示（父链空不画）——既定设计
   */
  renderSuggestion(item: TitleCandidateInput, el: HTMLElement): void {
    el.createSpan({ cls: "pl-sugg-title", text: item.title });
    if (item.project) el.createSpan({ cls: "pl-sugg-chip", text: item.project });
    // The type chip is a display surface: the typeLabel mapping; zh = canonical value
    // verbatim, unknown values passed through as is
    // 类型 chip 为显示面：typeLabel 映射，zh = 规范值逐字、未知值原样透传
    if (item.type) el.createSpan({ cls: "pl-sugg-chip", text: typeLabel(item.type) });
    if (item.parentPath.length) {
      el.createSpan({ cls: "pl-sugg-path", text: item.parentPath.join(" / ") });
    }
  }

  /**
   * Select: swap the typed fragment for the ledger exact name (the line-start `#{3,6} `
   * prefix, before start, stays untouched); zero writes beyond this explicit replacement
   * (journals are pure logs). After the replacement the cursor is explicitly
   * placed at the end of the replaced text:
   * in the empty-fragment case (`### ` with start==end) the framework may leave the cursor
   * before the insertion point — the re-trigger query falls back to an empty string, the
   * empty-fragment branch pops the full candidate list again, and the popup "doesn't close
   * after selecting".
   *
   * 选中：把已打片段换成台账精确名（行首 `#{3,6} ` 前缀在 start 之前不动）；
   * 除这次显式替换外零写入（周记是纯日志）。
   * 替换后**显式把光标放到替换文本末尾**：空片段（`### `
   * 时 start==end）场景下框架可能把光标留在插入点之前——重触发 query 回落空串，空片段
   * 分支把全量候选原样弹回，浮层"选完不消失"。
   */
  selectSuggestion(
    item: TitleCandidateInput,
    evt: MouseEvent | KeyboardEvent,
    context?: EditorSuggestContext,
  ): void {
    // Selection does one explicit replacement only; the event itself is not consumed
    // 选中只做一次显式替换，事件本身无消费
    void evt;
    const ctx = context ?? this.context;
    if (!ctx) return;
    ctx.editor.replaceRange(item.title, ctx.start, ctx.end);
    ctx.editor.setSelection({
      line: ctx.start.line,
      ch: ctx.start.ch + item.title.length,
    });
  }
}

// ---------- status word completion (zero-threshold hits on status derivation) ----------
// ---------- 状态词补全（状态推导零门槛命中） ----------

/**
 * The status-word candidate list follows the UI language: zh → the canonical word list
 * STATUS_MARKER_WORDS, en → the MARKER_WORD_ALIASES key list (done/closed/blocked; key
 * order = display order). The candidate word form follows the language; write validity does
 * not: stripMarkerText's read matching accepts both Chinese and English — writing zh words
 * in an en document or en words in a zh document is valid and parseable either way — this
 * list only decides "which word form pops". getLocale() is fetched live on each trigger
 * (the popup is transient UI; after a language switch its next appearance is in the new
 * language).
 *
 * 状态词候选词表随界面语言：zh → 规范词表 STATUS_MARKER_WORDS
 * en → MARKER_WORD_ALIASES 键表（done/closed/blocked，键序即展示序）。
 * 候选词形随语言、写入合法性不随：stripMarkerText 读匹配中英双认，en 文档写
 * zh 词、zh 文档写 en 词都合法可解析——本表只决定「弹出什么词形」。每次触发实时取
 * getLocale()（浮层是瞬态 UI，语言切换后下次出现即新语言）。
 */
function statusWordsForLocale(): readonly string[] {
  return getLocale() === "en" ? Object.keys(MARKER_WORD_ALIASES) : STATUS_MARKER_WORDS;
}

export class StatusSuggest extends EditorSuggest<string> {
  constructor(app: App) {
    super(app);
    const instructions: Instruction[] = [
      { command: "↵", purpose: t("editorSuggest.statusInstruction") },
    ];
    this.setInstructions(instructions);
    // The word list has just three words; the limit covers them all
    // 词表就三个词，全量兜住
    this.limit = 3;
  }

  /**
   * Trigger: a content line (after indent + list marker) with a non-empty typed fragment
   * (empty lines never pop — by design: at least one character typed). The regex only
   * accepts a line-start list marker (typing mid-line is supported); there must already be a
   * collected work-item heading above the cursor (head.line < cursor.line); lines before the
   * first day heading / lines without work items never pop — zero false disturbance. These
   * guards are followed by a trigger-prefix precheck: the typed fragment must prefix-match
   * the current UI language word list (zh canonical words / en alias keys,
   * statusWordsForLocale); on prefix mismatch candidates are necessarily empty and the popup
   * necessarily collapses — onTrigger rejects early, byte-for-byte equivalent to "collapse on
   * empty candidates after triggering" (typing "d" in en pops done / "c" pops closed via this
   * list's prefix matching; done/closed/blocked are pairwise non-prefixes, pinned by
   * dialect.test).
   *
   * 触发：内容行（缩进 + 列表符之后）且已打片段非空（空行不弹——设计使然：至少打出一个字）。
   * 正则只认行首列表符（支持光标在行中打字）；光标上方须已有收集到的工作项标题
   * （head.line < cursor.line），首个日标题前/无工作项的行不弹——零误扰。
   * 上述守卫之后是触发前缀预检：已打片段须前缀命中当前界面语言词表
   * （zh 规范词 / en 别名键，statusWordsForLocale），前缀失配候选必空、浮层必收起——
   * onTrigger 提前拒绝，行为与「触发后空候选收起」逐字等价（en 打 "d" 弹 done / "c" 弹
   * closed 由该词表前缀匹配生效；done/closed/blocked 两两互为非前缀，dialect.test 钉死）。
   */
  onTrigger(
    cursor: EditorPosition,
    editor: Editor,
    file: TFile | null,
  ): EditorSuggestTriggerInfo | null {
    const monday = journalMonday(file);
    if (monday === null) return null;
    const line = editor.getLine(cursor.line);
    const m = /^\s*[-*+]\s+/.exec(line);
    if (!m) return null;
    const query = line.slice(m[0].length, cursor.ch);
    if (!query.trim()) return null;
    const heads = scanJournalHeads(splitDocLines(editor), monday);
    if (!heads.some((h) => h.line < cursor.line)) return null;
    // The precheck policy matches getSuggestions' candidate filtering verbatim (startsWith on
    // the raw query, no trim)
    // 前缀预检策略与 getSuggestions 的候选过滤逐字一致（原始 query 的 startsWith，不 trim）
    if (!statusWordsForLocale().some((w) => w.startsWith(query))) return null;
    return { start: { line: cursor.line, ch: m[0].length }, end: cursor, query };
  }

  /**
   * Candidates = prefix matches of the current UI language word list (same-source export
   * from model + the word list follows the language); an empty array
   * makes the framework collapse the popup automatically (zero false disturbance on prefix
   * mismatch). A fragment that is exactly a complete word (including a re-trigger after
   * selecting a completion) also collapses — the replacement would be a no-op, so re-popping
   * is noise (same guard, identical for both zh and en).
   *
   * 候选 = 当前界面语言词表的前缀匹配（model 同源导出 + 词表随语言）；
   * 空数组时框架自动收起浮层（前缀失配零误扰）。片段恰为完整词（含选中补全后的再触发）
   * 也收起——替换是无操作，再弹即噪声（同款守卫，zh/en 两语言同款）
   */
  getSuggestions(context: EditorSuggestContext): string[] {
    const exact = context.query.trim();
    return statusWordCandidates(context.query, statusWordsForLocale()).filter(
      (w) => w !== exact,
    );
  }

  /**
   * Candidate row = bold word + consequence note. The note text shares its source with the
   * word-list mapping (assembled from the mapping's values, no if/else hardcoding), so it
   * follows automatically when the word list changes; candidates carry no "current status"
   * note. Status lookup accepts both languages: zh canonical words go through
   * MARKER_WORD_STATUS, en alias words through MARKER_WORD_ALIASES (both tables are
   * isomorphic null-prototype objects, word→status from the same source; the statusNote
   * template has complete keys in both languages + the statusLabel display mapping, so under
   * en the note is the English status word).
   *
   * 候选行 = 词加粗 + 后果注记。注记文案与词表映射同源（按映射的值拼，不 if/else 硬编码）
   * ——词表改词时这里自动跟随；候选不带当前状态注记。状态查找双认：zh 规范词
   * 走 MARKER_WORD_STATUS，en 别名词走 MARKER_WORD_ALIASES（两表同构 null 原型，词→状态
   * 同源；模板 statusNote 双语键齐全 + statusLabel 显示映射，en 下注记即英文状态词）。
   */
  renderSuggestion(word: string, el: HTMLElement): void {
    el.createSpan({ cls: "pl-sugg-title", text: word });
    const status = MARKER_WORD_STATUS[word] ?? MARKER_WORD_ALIASES[word];
    // Parameterized shell: {status} goes through the statusLabel display mapping (zh =
    // canonical value verbatim, en = Done/Blocked); the candidate word itself keeps the
    // word list's canonical spelling untouched (the written value = the whole-line marker
    // word, not a display surface)
    // 参数化外壳：{status} 经 statusLabel 显示映射（zh = 规范值逐字、en = Done/
    // Blocked）；候选词本身保持词表规范拼写不动（写入值 = 整行标记词，非显示面）
    if (status)
      el.createSpan({
        cls: "pl-sugg-path",
        text: t("editorSuggest.statusNote", { status: statusLabel(status) }),
      });
  }

  /**
   * Select: swap the fragment for the exact keyword; the line then satisfies the derivation
   * condition (stripMarkerText matches the whole line) and the live-recompute surfaces
   * (gantt/reminders/log/report) take effect automatically; the data layer stays frozen —
   * this only lowers the bar for "writing a line the rules recognize". After the replacement
   * the cursor is explicitly placed at the end of the replaced text (the same cursor
   * placement as in TitleSuggest).
   *
   * 选中：片段换成精确关键词，行即满足推导条件（stripMarkerText 整行匹配），实时重算面
   * （甘特/提醒/日志/周报）自动生效；数据层冻结不破——只降低"写出规则认的行"的门槛。
   * 替换后光标显式落替换文本末尾（光标落点与 TitleSuggest 一致）。
   */
  selectSuggestion(
    word: string,
    evt: MouseEvent | KeyboardEvent,
    context?: EditorSuggestContext,
  ): void {
    void evt;
    const ctx = context ?? this.context;
    if (!ctx) return;
    ctx.editor.replaceRange(word, ctx.start, ctx.end);
    ctx.editor.setSelection({
      line: ctx.start.line,
      ch: ctx.start.ch + word.length,
    });
  }
}
