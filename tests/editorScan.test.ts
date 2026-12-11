import assert from "node:assert/strict";
import { test } from "node:test";

import {
  findSimilarTitles,
  headingLevelOf,
  parseDay,
  scanJournalHeads,
  weekNoteStem,
} from "../src/model.ts";

// ---------- Editor linear heading scan (orphan-heading detection + shared indentation; pure functions that live in model) ----------
// ---------- 编辑器线性标题扫描（孤儿判定 + 缩进共用，放在 model 里的纯函数） ----------

/**
 * Fixture base week: 2026-11-09 (Mon) ~ 11-15 (Sun), 2026W46
 *
 * 测试基准周：2026-11-09（周一）~ 11-15（周日），2026W46
 */
const MONDAY = parseDay("2026-11-09");

// Fixture: a zh day-heading line plus an ###/####/##### chain; assertions target path/level structure only, not zh data forms.
// 夹具：中文日标题行 + ###/####/##### 链；断言只针对 path/level 结构，不涉中文数据形态。
test("scanJournalHeads builds correct paths and levels 1/2/3 through a ## day heading + ### A + #### B + ##### C chain", () => {
  const heads = scanJournalHeads(
    ["## 20261111（星期三）", "### A", "#### B", "##### C"],
    MONDAY,
  );
  assert.deepEqual(
    heads.map((h) => ({ line: h.line, level: h.level, title: h.title, path: h.path })),
    [
      { line: 1, level: 1, title: "A", path: ["A"] },
      { line: 2, level: 2, title: "B", path: ["A", "B"] },
      { line: 3, level: 3, title: "C", path: ["A", "B", "C"] },
    ],
  );
});

// Fixture: zh headings (same day heading, zh item titles); asserts the sibling-level path fallback shape.
// 夹具：中文标题（同款日标题、中文条目标题）；断言同级回退的 path 形态。
test("scanJournalHeads falls back at the same level: #### B followed by #### B2 yields B2 path=[A,B2]", () => {
  const heads = scanJournalHeads(
    ["## 20261111（星期三）", "### A", "#### B", "#### B2"],
    MONDAY,
  );
  assert.deepEqual(heads[2].path, ["A", "B2"]);
});

// Fixture: zh headings at mixed levels; asserts stack-pop behavior when a shallower heading follows a deeper one.
// 夹具：混合层级的中文标题；断言更浅级标题随后出现时的出栈行为。
test("scanJournalHeads pops the stack: ### C after #### B starts a new top-level path=[C]", () => {
  const heads = scanJournalHeads(
    ["## 20261111（星期三）", "### A", "#### B", "### C"],
    MONDAY,
  );
  assert.deepEqual(heads.map((h) => h.path), [["A"], ["A", "B"], ["C"]]);
});

// Fixture: two ## zh day headings; asserts the context reset at the second day heading.
// 夹具：两个 ## 中文日标题；断言第二个日标题处的上下文重置。
test("scanJournalHeads resets on a second ## day heading: ### D after it yields path=[D]", () => {
  const heads = scanJournalHeads(
    ["## 20261111（星期三）", "### A", "## 20261112（星期四）", "### D"],
    MONDAY,
  );
  assert.deepEqual(heads.map((h) => h.path), [["A"], ["D"]]);
});

// Fixture: an invalid ## day line (13-40); asserts no context opens and later headings are not collected.
// 夹具：非法 ## 日行（13-40）；断言不开上下文、后续标题不收集。
test("scanJournalHeads does not open a context for an invalid ## (13-40): later ### lines are not collected", () => {
  const heads = scanJournalHeads(["## 13-40", "### A", "#### B"], MONDAY);
  assert.deepEqual(heads, []);
});

// Fixture: a ### line before the first zh day heading; asserts the scan ignores it.
// 夹具：首个中文日标题之前的 ### 行；断言扫描忽略它。
test("scanJournalHeads ignores ### lines before the first day heading", () => {
  const heads = scanJournalHeads(["### 前置标题", "## 20261111（星期三）", "### B"], MONDAY);
  assert.deepEqual(heads.map((h) => h.title), ["B"]);
});

// Fixture: look-alike lines (7 hashes, ### without a space); asserts they neither match nor reset the context.
// 夹具：形似标题行（7 个井号、无空格 ###）；断言既不命中也不重置上下文。
test("scanJournalHeads neither matches nor resets on ####### (7 hashes) and ### without a space", () => {
  const heads = scanJournalHeads(
    ["## 20261111（星期三）", "####### 假标题", "###A", "### 真标题"],
    MONDAY,
  );
  // Both look-alike line shapes neither collect nor break the context (same regex rules as parseJournalWeek)
  // 两类形似行既不收集也不打断上下文（与 parseJournalWeek 同正则口径）
  assert.deepEqual(heads.map((h) => h.title), ["真标题"]);
});

// Fixture: zh headings with a skipped level and a # reset marker; asserts level assignment and collection stop.
// 夹具：含越级与 # 重置标记的中文标题；断言级别归属与收集停止。
test("scanJournalHeads handles # reset and skipped levels: ##### after ### keeps the ### parent at level 3; nothing collected after #", () => {
  const heads = scanJournalHeads(
    ["## 20261111（星期三）", "### 父项", "##### 越级子项", "# 重置标记", "### 不收集"],
    MONDAY,
  );
  assert.deepEqual(
    heads.map((h) => ({ level: h.level, path: h.path })),
    [
      { level: 1, path: ["父项"] },
      // Skipped-level nesting: parent = the nearest shallower-level ###
      // 越级书写：父 = 最近更浅级的 ###
      { level: 3, path: ["父项", "越级子项"] },
    ],
  );
});

// Fixture: a zh heading padded with spaces; asserts title trimming.
// 夹具：带前后空格的中文标题；断言标题 trim。
test("scanJournalHeads trims heading text: leading and trailing whitespace stripped", () => {
  const heads = scanJournalHeads(["## 20261111（星期三）", "###   带空格标题  "], MONDAY);
  assert.equal(heads[0].title, "带空格标题");
});

// Fixture: prose, blank lines and journal entry lines around one zh heading; asserts a stable single result.
// 夹具：一条中文标题夹杂随笔/空行/内容行；断言结果稳定为一条。
test("scanJournalHeads ignores prose lines, blank lines and journal entries: result length stays stable", () => {
  const heads = scanJournalHeads(
    [
      "",
      "这是一段开头的随笔",
      "## 20261111（星期三）",
      "",
      "- 完成了对接",
      "### A",
      "- 内容行",
      "  缩进裸文本",
      "",
      "段落随笔",
    ],
    MONDAY,
  );
  assert.equal(heads.length, 1);
  assert.equal(heads[0].line, 5);
  assert.deepEqual(heads[0].path, ["A"]);
});

// ---------- headingLevelOf (line test for the weekly-note editing-state font-size flattening: genuine headings levels 1~6, pure function) ----------
// ---------- headingLevelOf（周记编辑态字号压平的行判定：1~6 级真标题，纯函数） ----------

// Fixture: heading lines of levels 1~6 with zh week/day labels; asserts the returned level number.
// 夹具：1~6 级标题行（含中文周/日标签）；断言返回的级别数字。
test("headingLevelOf returns the level for genuine headings of levels 1-6 (week/day/work-item headings alike)", () => {
  assert.equal(headingLevelOf("# 20261109~20261115（2026W46）"), 1);
  assert.equal(headingLevelOf("## 20261111（星期三）"), 2);
  assert.equal(headingLevelOf("### A"), 3);
  assert.equal(headingLevelOf("#### B"), 4);
  assert.equal(headingLevelOf("##### C"), 5);
  assert.equal(headingLevelOf("###### D"), 6);
});

// Fixture: fake headings and plain zh prose lines; asserts null for all non-headings.
// 夹具：假标题与中文普通行；断言非标题一律返回 null。
test("headingLevelOf returns null for fake headings and plain lines (same regex rules as scanJournalHeads)", () => {
  assert.equal(headingLevelOf("####### 7 连 # 假标题"), null);
  assert.equal(headingLevelOf("###无空格"), null);
  // Bare hash without a space
  // 裸井号无空格
  assert.equal(headingLevelOf("#"), null);
  assert.equal(headingLevelOf(""), null);
  assert.equal(headingLevelOf("- 内容行"), null);
  assert.equal(headingLevelOf("  ### 行首缩进不是标题"), null);
  assert.equal(headingLevelOf("正文随笔行"), null);
});

// Fixture: a ## note section and a stray ### outside any day context; asserts heading detection without day context.
// 夹具：## 备注小节与游离 ###（无日上下文）；断言无日上下文也判为标题。
test("headingLevelOf needs no day context: ## note sections and stray ### before the first day heading still count", () => {
  // Flattening is a line-shape test (all headings treated alike), deliberately different from scanJournalHeads' day-context collection rules
  // 压平是行形态判定（全部标题一视同仁），与 scanJournalHeads 的日上下文收集口径刻意不同
  assert.equal(headingLevelOf("## 备注小节"), 2);
  assert.equal(headingLevelOf("### 游离标题"), 3);
});

// ---------- weekNoteStem (precondition for the editor enhancement "recognize weekly notes"; the stem's last character must survive the extension strip — a blanket slice(0,-4) would eat it) ----------
// ---------- weekNoteStem（编辑器增强"认周记"前置判定；主干末位字符不能被扩展名剥离吃掉——一刀切的 slice(0,-4) 会吃掉它） ----------

// Fixture: a weekly-note path with directory and .md extension; asserts stem extraction.
// 夹具：带目录与 .md 后缀的周记路径；断言主干提取。
test("weekNoteStem strips directory and .md extension: only 3 characters removed, stem intact", () => {
  assert.equal(weekNoteStem("Prism Log/20261109-20261115.md"), "20261109-20261115");
});

// Fixture: bare file name, extension-less and non-md names (incl. a zh file name); asserts passthrough stems.
// 夹具：裸文件名、无扩展名与非 md 名（含中文文件名）；断言主干透传。
test("weekNoteStem handles bare file names, missing extensions and non-md names", () => {
  assert.equal(weekNoteStem("20261109-20261115.md"), "20261109-20261115");
  assert.equal(weekNoteStem("20261109-20261115"), "20261109-20261115");
  assert.equal(weekNoteStem("Prism Log/台账.md"), "台账");
});

// ---------- findSimilarTitles (the fuzzy-hover similarity lookup; these assertions pin the contract any implementation must satisfy) ----------
// ---------- findSimilarTitles（模糊悬停的相似标题查找；这些断言固定的是任何实现都要满足的契约） ----------

/**
 * Ledger sample (covers the same-name multi-parent / prefix / containment / edit-distance / short-name tiers)
 *
 * 台账样例（覆盖 同名多父/前缀/包含/编辑距离/短名 各档）
 */
const LEDGER = [
  { title: "示例跟进", parentPath: ["Project Alpha"] },
  { title: "示例跟进", parentPath: ["Workstream G"] },
  { title: "Project Alpha", parentPath: [] },
  { title: "Workstream D", parentPath: ["Project Alpha", "示例跟进"] },
  { title: "巡例", parentPath: [] },
];

// Fixture: zh ledger entries with duplicate titles under different parents; asserts path-level exact matching.
// 夹具：同名标题挂不同父链的中文台账条目；断言路径级精确匹配。
test("findSimilarTitles lists exact duplicate names with per-path parents (guards against multi-parent mis-grouping)", () => {
  const r = findSimilarTitles(["Project Alpha", "示例跟进"], LEDGER);
  assert.equal(r.length, 2);
  assert.deepEqual(r.map((c) => c.parentPath), [["Project Alpha"], ["Workstream G"]]);
  assert.ok(r.every((c) => c.tier === 3));
});

// Fixture: zh ledger entries; asserts prefix-tier (either direction) and containment-tier matches.
// 夹具：中文台账条目；断言前缀档（双向）与包含档命中。
test("findSimilarTitles matches the prefix tier (either direction) and the containment tier", () => {
  const r1 = findSimilarTitles(["Project Alpha答复"], LEDGER);
  assert.equal(r1[0].title, "Project Alpha");
  assert.equal(r1[0].tier, 2);
  // Contains "示例跟进" but is not a prefix (a true containment case)
  // 包含"示例跟进"但非前缀（真包含例）
  const r2 = findSimilarTitles(["本周示例跟进"], LEDGER);
  assert.equal(r2[0].title, "示例跟进");
  assert.equal(r2[0].tier, 1);
});

// Fixture: zh ledger entries; asserts edit-distance tier hits and short-name guard rejections.
// 夹具：中文台账条目；断言编辑距离档命中与短名护栏拒绝。
test("findSimilarTitles applies the edit-distance tier with the short-name guard (distance ≤ half the name length)", () => {
  // The ledger's "巡例" also prefix-hits (tier 2 takes the first slot)
  // 台账"巡例"同时前缀命中（tier 2 抢首位）
  const r1 = findSimilarTitles(["巡例子项甲"], LEDGER);
  assert.equal(r1[0].title, "巡例");
  // Edit-distance tier still produces: distance 1 from "Workstream D", 12-char name guard 6 → hits tier 0
  // 编辑距离档照常产出：与"Workstream D"距离 1，12 字名护栏 6 → 命中 tier 0
  const r1b = findSimilarTitles(["Workstreem D"], LEDGER);
  assert.ok(r1b.some((c) => c.title === "Workstream D" && c.tier === 0));
  // Distance 1 from "巡例", 2-char name guard 1 → hits
  // 与"巡例"距离 1，2 字名护栏 1 → 命中
  const r2 = findSimilarTitles(["巡项"], LEDGER);
  assert.ok(r2.some((c) => c.title === "巡例"));
  // Distance 2 from "巡例" > guard 1 → no hit
  // 与"巡例"距离 2 > 护栏 1 → 不命中
  const r3 = findSimilarTitles(["巡项科"], LEDGER);
  assert.ok(!r3.some((c) => c.title === "巡例"));
});

// Fixture: zh ledger entries; asserts sort order (tier desc, distance asc), limit truncation and empty-title handling.
// 夹具：中文台账条目；断言排序（tier 降序、距离升序）、limit 截断与空标题处理。
test("findSimilarTitles sorts (tier desc, distance asc), truncates by limit, and handles empty titles", () => {
  const r = findSimilarTitles(["Workstream D"], LEDGER);
  // Exact > everything else
  // 精确 > 其他
  assert.equal(r[0].title, "Workstream D");
  assert.ok(r.length <= 3);
  assert.deepEqual(findSimilarTitles([""], LEDGER), []);
  assert.deepEqual(findSimilarTitles([], LEDGER), []);
});
