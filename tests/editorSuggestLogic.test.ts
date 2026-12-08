import assert from "node:assert/strict";
import { test } from "node:test";

import {
  filterTitleCandidates,
  headingParentContext,
  MARKER_WORD_ALIASES,
  MARKER_WORD_STATUS,
  parseDay,
  scanJournalHeads,
  STATUS_MARKER_WORDS,
  statusWordCandidates,
  stripMarkerText,
  type TitleCandidateInput,
} from "../src/model.ts";

// ---------- Editor completion pure functions (title completion / status-word completion; imports model only, same style as editorScan.test.ts) ----------
// ---------- 编辑器补全纯函数（标题补全 / 状态词补全，只 import model 同 editorScan.test.ts 风格） ----------

/**
 * Fixture base week: 2026-11-09 (Mon) ~ 11-15 (Sun), 2026W46 (same base as editorScan.test.ts)
 *
 * 测试基准周：2026-11-09（周一）~ 11-15（周日），2026W46（与 editorScan.test.ts 同基准）
 */
const MONDAY = parseDay("2026-11-09");

/**
 * Path-key function injected into filterTitleCandidates: same implementation as model.pathKey (joined with \u001f)
 *
 * 注入 filterTitleCandidates 的路径键函数：与 model.pathKey 同实现（\u001f 连接）
 */
const parentKeyOf = (p: string[]): string => p.join("\u001f");

// ---------- status marker word table same-source (the word-table constants and the derivation verdict share one mapping) ----------
// ---------- 状态标记词表同源（词表常量与推导判定同一张映射） ----------

test("same-source invariant: every word in the table maps through stripMarkerText to the same status", () => {
  // Word-table key order = completion candidate display order, pinned (completion list order stays stable, no jumping)
  // 词表键序 = 补全候选展示序，钉住（补全列表顺序稳定不跳）
  assert.deepEqual(STATUS_MARKER_WORDS, ["完成", "办结", "阻塞"]);
  assert.equal(MARKER_WORD_STATUS["完成"], "已完成");
  assert.equal(MARKER_WORD_STATUS["办结"], "已完成");
  assert.equal(MARKER_WORD_STATUS["阻塞"], "阻塞");
  for (const w of STATUS_MARKER_WORDS) {
    assert.equal(stripMarkerText(w), MARKER_WORD_STATUS[w], `词「${w}」推导与词表不同源`);
  }
});

test("behavior unchanged: only whole-line matches after stripping sentence-end punctuation count as marker words, aligned with model.test.ts", () => {
  assert.equal(stripMarkerText("完成"), "已完成");
  assert.equal(stripMarkerText("办结"), "已完成");
  assert.equal(stripMarkerText("完成。"), "已完成");
  // Half-width sentence-end punctuation stripped the same way
  // 句末半角标点同剥
  assert.equal(stripMarkerText("办结!"), "已完成");
  assert.equal(stripMarkerText(" 阻塞 "), "阻塞");
  assert.equal(stripMarkerText("阻塞，"), "阻塞");
  // No trigger → plain record (null)
  // 不触发 → 普通记录（null）
  // List markers are stripped upstream; a whole line containing "- " does not count
  // 列表符在上游已剥，整行含 "- " 不算
  assert.equal(stripMarkerText("- 完成"), null);
  // Mid-sentence does not count
  // 句中不算
  assert.equal(stripMarkerText("完成了对接"), null);
  // Not a marker word
  // 非标记词
  assert.equal(stripMarkerText("已完成"), null);
  // Parenthesized annotation ≠ whole-line marker word
  // 带括号注记 ≠ 整行标记词
  assert.equal(stripMarkerText("完成（示例部分）"), null);
  assert.equal(stripMarkerText("上午联调"), null);
  assert.equal(stripMarkerText(""), null);
  // Prototype-chain key names not mis-detected (the word table is held on a null-prototype object, the same prototype-pollution guard used across the codebase)
  // 原型链键名不误判（词表以 null 原型对象承接，与代码库其余部分使用同款原型污染防护）
  assert.equal(stripMarkerText("toString"), null);
  assert.equal(stripMarkerText("__proto__"), null);
});

test("statusWordCandidates: prefix filtering; empty query pops nothing; a whole status word does not surface its synonym", () => {
  assert.deepEqual(statusWordCandidates(""), []);
  assert.deepEqual(statusWordCandidates("完"), ["完成"]);
  assert.deepEqual(statusWordCandidates("办"), ["办结"]);
  assert.deepEqual(statusWordCandidates("阻"), ["阻塞"]);
  assert.deepEqual(statusWordCandidates("完成"), ["完成"]);
  assert.deepEqual(statusWordCandidates("了"), []);
  assert.equal(statusWordCandidates("完成").includes("办结"), false);
  // Every word is its own candidate (same-source self-consistency: adding a word to the table covers it here automatically)
  // 每个词自身都是自己的候选（同源自洽：词表加词后此处自动覆盖）
  for (const w of STATUS_MARKER_WORDS) {
    assert.deepEqual(statusWordCandidates(w), [w]);
  }
});

// ---------- candidate word table follows the UI language (an en UI pops done/closed/blocked) ----------
// ---------- 候选词表随界面语言（en UI 弹 done/closed/blocked） ----------

// Fixture: the en word table (MARKER_WORD_ALIASES keys); asserts prefix filtering and the empty-query guard, no zh forms asserted.
// 夹具为英文词表（MARKER_WORD_ALIASES 键）；断言前缀过滤与空串守卫，不涉中文形态断言。
test("statusWordCandidates over the en word table: candidates are the MARKER_WORD_ALIASES keys (key order = display order), with the same prefix matching and empty-query guard", () => {
  const en = Object.keys(MARKER_WORD_ALIASES);
  // Display order pinned (matches the alias-table order)
  // 展示序钉住（与别名表顺序一致）
  assert.deepEqual(en, ["done", "closed", "blocked"]);
  // Empty query pops nothing (same guard)
  // 空串不弹（同一守卫）
  assert.deepEqual(statusWordCandidates("", en), []);
  // Typing d pops done
  // 打 d 弹 done
  assert.deepEqual(statusWordCandidates("d", en), ["done"]);
  // Typing c pops closed
  // 打 c 弹 closed
  assert.deepEqual(statusWordCandidates("c", en), ["closed"]);
  assert.deepEqual(statusWordCandidates("b", en), ["blocked"]);
  assert.deepEqual(statusWordCandidates("do", en), ["done"]);
  assert.deepEqual(statusWordCandidates("bl", en), ["blocked"]);
  // Prefix mismatch → empty array (popover collapses)
  // 前缀失配 → 空数组（浮层收起）
  assert.deepEqual(statusWordCandidates("ck", en), []);
  // Every word exactly round-trips to itself (the same self-consistency as the zh alias table: adding a word to the alias table covers it here automatically)
  // 每个词自身精确往返（与 zh 别名表同款同源自洽：别名表加词后此处自动覆盖）
  for (const w of en) {
    assert.deepEqual(statusWordCandidates(w, en), [w]);
  }
});

// Cross-table isolation with the zh and en word tables as fixtures; asserts empty candidate lists on foreign prefixes.
// 以中英两套词表为夹具的跨表隔离；断言外来前缀得到空候选列表。
test("statusWordCandidates keeps word tables isolated: the zh table ignores en prefixes, the en table ignores zh prefixes", () => {
  assert.deepEqual(statusWordCandidates("d", STATUS_MARKER_WORDS), []);
  assert.deepEqual(statusWordCandidates("完", Object.keys(MARKER_WORD_ALIASES)), []);
});

// Default-parameter equivalence over zh queries; compares two calls so no zh value is pinned, only the default-table contract.
// 对中文查询做缺省参数等价检查；比较两次调用，不钉任何中文值，只钉缺省词表契约。
test("statusWordCandidates default-table verbatim regression: no second argument equals passing STATUS_MARKER_WORDS explicitly (zh behavior unchanged)", () => {
  for (const q of ["", "完", "办", "阻", "完成", "了", "上午联调"]) {
    assert.deepEqual(statusWordCandidates(q), statusWordCandidates(q, STATUS_MARKER_WORDS));
  }
});

// ---------- title completion: cursor parent-chain context ----------
// ---------- 标题补全：光标父链上下文 ----------

// Fixture: zh headings inside a ## day context; asserts level and parent path (structure only, not zh data forms).
// 夹具：## 日上下文中的中文标题；断言 level 与父链（仅结构，不涉中文形态）。
test("headingParentContext returns level and parent path for work-item heading lines (full path minus self)", () => {
  const lines = [
    "## 20261111（星期三）", // 0
    // line 0
    // 行号 0
    "### A", // 1
    // line 1
    // 行号 1
    "- 内容", // 2
    // line 2
    // 行号 2
    "#### B", // 3
    // line 3
    // 行号 3
    "随笔一行", // 4
    // line 4
    // 行号 4
    "##### C", // 5
    // line 5
    // 行号 5
  ];
  const heads = scanJournalHeads(lines, MONDAY);
  assert.deepEqual(headingParentContext(heads, 1), { level: 1, parentPath: [] });
  assert.deepEqual(headingParentContext(heads, 3), { level: 2, parentPath: ["A"] });
  assert.deepEqual(headingParentContext(heads, 5), { level: 3, parentPath: ["A", "B"] });
});

// Fixture: zh lines of every non-work-item kind; asserts null for each (incl. an out-of-range line number).
// 夹具：各类非工作项的中文行；断言逐一返回 null（含越界行号）。
test("headingParentContext returns null for non-work-item heading lines (prose / day headings / content lines / before the first day heading)", () => {
  const lines = [
    // 0: before the first day heading, not collected by the scan
    // 0：首个日标题前，扫描不收集
    "### 前置标题",
    // 1: day heading (## produces no item)
    // 1：日标题（## 不产出）
    "## 20261111（星期三）",
    "### A", // 2
    // line 2
    // 行号 2
    "- 内容", // 3
    // line 3
    // 行号 3
    "随笔一行", // 4
    // line 4
    // 行号 4
  ];
  const heads = scanJournalHeads(lines, MONDAY);
  // The pre-day-heading title was not collected
  // 前置标题未收集
  assert.deepEqual(heads.map((h) => h.line), [2]);
  assert.equal(headingParentContext(heads, 0), null);
  assert.equal(headingParentContext(heads, 1), null);
  assert.equal(headingParentContext(heads, 3), null);
  assert.equal(headingParentContext(heads, 4), null);
  // Out-of-range lines return null as well
  // 越界行同样 null
  assert.equal(headingParentContext(heads, 99), null);
});

// ---------- title completion: candidate filtering (level + parent-chain awareness + query containment) ----------
// ---------- 标题补全：候选过滤（层级 + 父链感知 + query 包含） ----------

const ITEMS: TitleCandidateInput[] = [
  { title: "需求评审", parentPath: [], project: "中台", type: "需求型" },
  { title: "示例跟进", parentPath: ["大项目"], project: "中台" },
  { title: "示例跟进", parentPath: ["别的项目"], type: "专项型" },
  { title: "接口联调", parentPath: ["大项目", "接口模块"] },
  { title: "Web API 联调", parentPath: ["大项目", "接口模块"] },
  { title: "部署上线", parentPath: ["发布"] },
];

// Fixture: zh ledger items (ITEMS); asserts level filtering keeps only parentPath.length + 1 === level.
// 夹具：中文台账条目（ITEMS）；断言层级过滤只留 parentPath.length + 1 === level。
test("filterTitleCandidates filters by level: depth mismatches are dropped (parentPath.length + 1 === level)", () => {
  assert.deepEqual(
    filterTitleCandidates(ITEMS, "", 1, false, parentKeyOf, []).map((i) => i.title),
    ["需求评审"],
  );
  assert.deepEqual(
    filterTitleCandidates(ITEMS, "", 2, false, parentKeyOf, []).map((i) => i.title),
    ["示例跟进", "示例跟进", "部署上线"],
  );
  assert.deepEqual(
    filterTitleCandidates(ITEMS, "", 3, false, parentKeyOf, []).map((i) => i.title),
    ["接口联调", "Web API 联调"],
  );
});

// Fixture: zh ledger items with same-title entries under different parents; asserts strict parent-key filtering.
// 夹具：同名条目挂不同父链的中文台账条目；断言父键严格过滤。
test("filterTitleCandidates enforces strict parent chains: parentKeyInLedger=true keeps only children sharing the cursor's parent (anti-split)", () => {
  assert.deepEqual(
    filterTitleCandidates(ITEMS, "", 2, true, parentKeyOf, ["大项目"]).map((i) => i.title),
    // Same-name and different-name children under 别的项目 / 发布 are both dropped
    // 别的项目/发布 下的同名与异名子项都剔除
    ["示例跟进"],
  );
  assert.deepEqual(
    filterTitleCandidates(ITEMS, "", 3, true, parentKeyOf, ["大项目", "接口模块"]).map(
      (i) => i.title,
    ),
    ["接口联调", "Web API 联调"],
  );
});

// Fixture: zh ledger items; asserts relaxed mode returns everything within the level regardless of parent match.
// 夹具：中文台账条目；断言放宽模式返回层级内全部候选（不论父链匹配）。
test("filterTitleCandidates relaxes parent chains: parentKeyInLedger=false returns everything within the level (parent used only beyond level)", () => {
  assert.deepEqual(
    filterTitleCandidates(ITEMS, "", 2, false, parentKeyOf, ["大项目"]).map((i) => i.title),
    ["示例跟进", "示例跟进", "部署上线"],
  );
});

// Fixture: zh titles incl. one ASCII-bearing title (Web API 联调); asserts case-insensitive, trimmed query containment on titles only.
// 夹具：中文标题（含一条带 ASCII 的 Web API 联调）；断言查询包含过滤大小写不敏感、先 trim、只匹配标题。
test("filterTitleCandidates filters by query containment: case-insensitive + trimmed first; matches titles only, not parent chain or project", () => {
  assert.deepEqual(
    filterTitleCandidates(ITEMS, "api", 3, false, parentKeyOf, []).map((i) => i.title),
    ["Web API 联调"],
  );
  assert.deepEqual(
    filterTitleCandidates(ITEMS, "  联调  ", 3, false, parentKeyOf, []).map((i) => i.title),
    ["接口联调", "Web API 联调"],
  );
  assert.deepEqual(filterTitleCandidates(ITEMS, "大项目", 2, false, parentKeyOf, []), []);
});

// Fixture: zh ledger items; asserts strict parent chain + query composition and the empty-query full-list behavior.
// 夹具：中文台账条目；断言严格父链 + query 组合与空 query 全出行为。
test("filterTitleCandidates combines strict parent chain + query; an empty query returns every candidate within the level", () => {
  assert.deepEqual(
    filterTitleCandidates(ITEMS, "跟进", 2, true, parentKeyOf, ["大项目"]).map((i) => i.title),
    ["示例跟进"],
  );
  // Empty query = nothing typed yet: every candidate within the level (parent-chain awareness still applies)
  // 空 query = 未打字：该层级全部候选（父链感知仍生效）
  assert.deepEqual(
    filterTitleCandidates(ITEMS, "", 2, true, parentKeyOf, ["发布"]).map((i) => i.title),
    ["部署上线"],
  );
});
