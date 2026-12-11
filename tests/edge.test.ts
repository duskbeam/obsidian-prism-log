import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addRole,
  aggregateReport,
  applyShellCleanup,
  batchRemoveRole,
  batchRenameRole,
  buildWorkRecords,
  collectLogRefs,
  computeInsertPosition,
  countRoleHits,
  dayToString,
  DEFAULT_SCOPE_DIR,
  deriveStatus,
  findBareShells,
  findLedgerItem,
  formatDayLabel,
  isPathInScope,
  isoWeekLabel,
  maintenancePass,
  matchWeekNotePath,
  mergeLedgerJournal,
  movedOutOfScope,
  normalizeScopeDir,
  parseConfigRoles,
  parseDay,
  parseDayHeadingText,
  parseJournalWeek,
  parseLedger,
  parseLedgerDetailed,
  parseWeekFileName,
  pathKey,
  removeRole,
  reorderLedgerRows,
  renameRoleInConfig,
  renameTitleInJournal,
  resolveDayHeading,
  resolveLedger,
  scanJournalDaySections,
  scopeAfterRename,
  sortDaySection,
  stripMarkerText,
  updateRoleDesc,
  upsertDayEntry,
  upsertLedgerItem,
  weekFileName,
  weekNoteHeader,
  weekStartDay,
  type JournalItemNode,
} from "../src/model.ts";

const MON = parseDay("2026-11-09");

// ---------- Date and week utilities edge cases ----------
// ---------- 日期与周工具的边界 ----------

// Pure week-label math on ISO date strings; no Chinese-shaped data under test.
// 纯周标签计算，ISO 日期串，不涉及中文形态数据。
test("compute ISO week labels across year boundaries (Thursday anchor) with zero padding", () => {
  // Friday; the Thursday of that week is 2026-12-31
  // 周五，周四 2026-12-31
  assert.equal(isoWeekLabel(parseDay("2027-01-01")), "2026W53");
  // Monday
  // 周一
  assert.equal(isoWeekLabel(parseDay("2027-01-04")), "2027W01");
  // W01 zero-padded to two digits
  // W01 补零两位
  assert.equal(isoWeekLabel(parseDay("2026-01-01")), "2026W01");
});

test("cross-year week ranges and leap-year Feb 29", () => {
  assert.equal(weekFileName(parseDay("2026-12-28")), "20261228-20270103");
  assert.equal(weekNoteHeader(parseDay("2026-12-28")), "# 20261228~20270103（2026W53）");
  // 2026 is not a leap year
  // 2026 非闰年
  assert.equal(parseWeekFileName("20260229-20260306"), null);
  assert.deepEqual(parseWeekFileName("20280229-20280306"), [
    parseDay("2028-02-29"),
    parseDay("2028-03-06"),
  // 2028 leap year holds
  // 2028 闰年成立
  ]);
});

test("Saturday inside a cross-year week", () => {
  assert.equal(formatDayLabel(parseDay("2027-01-02")), "20270102（星期六）");
});

// ---------- Day heading parsing tolerance edge cases ----------
// ---------- 日标题解析的容错边界 ----------

test("slash dates with year, fullwidth-paren weekday suffixes, weekday followed by other text", () => {
  assert.deepEqual(parseDayHeadingText("2026/11/09"), { year: 2026, month: 11, day: 9 });
  assert.deepEqual(parseDayHeadingText("20261109 星期一"), { year: 2026, month: 11, day: 9 });
  assert.deepEqual(parseDayHeadingText("11-11（周三）"), { month: 11, day: 11 });
  // "周三xyz" is not a valid weekday suffix, but the date prefix is still recognized (read-only tolerance)
  // "周三xyz" 不是合法星期后缀，但日期前缀仍可识别（只读容错）
  assert.deepEqual(parseDayHeadingText("11-11 周三xyz"), { month: 11, day: 11 });
  assert.equal(parseDayHeadingText(""), null);
  assert.equal(parseDayHeadingText("0-0"), null);
});

// Pure calendar validation on month-day strings; no Chinese-shaped data under test.
// 纯日历校验，月-日字符串，不涉及中文形态数据。
test("reject nonexistent Feb 30 and hit leap-year Feb 29 in resolveDayHeading", () => {
  const mon2026 = weekStartDay(parseDay("2026-03-04"));
  assert.equal(resolveDayHeading(mon2026, "02-30"), null);
  const mon2028 = weekStartDay(parseDay("2028-02-29"));
  assert.equal(resolveDayHeading(mon2028, "02-29"), parseDay("2028-02-29"));
});

test("resolveDayHeading: 天 and 日 weekday spellings are equivalent", () => {
  assert.equal(resolveDayHeading(MON, "周日"), MON + 6);
  assert.equal(resolveDayHeading(MON, "星期天"), MON + 6);
  assert.equal(resolveDayHeading(MON, "（星期日）"), MON + 6);
});

// ---------- Marker-word punctuation edge cases ----------
// ---------- 标记词的标点边界 ----------

test("various sentence-final punctuation, quote/whitespace wrapping, non-whole-line", () => {
  assert.equal(stripMarkerText("完成！"), "已完成");
  assert.equal(stripMarkerText("办结；"), "已完成");
  assert.equal(stripMarkerText("阻塞…"), "阻塞");
  assert.equal(stripMarkerText("完成～"), "已完成");
  // mid-sentence
  // 句中
  assert.equal(stripMarkerText("  完成了。"), null);
  assert.equal(stripMarkerText("已完成。"), null);
  assert.equal(stripMarkerText("基本完成"), null);
  assert.equal(stripMarkerText("阻塞中"), null);
  assert.equal(stripMarkerText(""), null);
});

test("empty/whitespace records treated as plain records, defensive", () => {
  const d = deriveStatus(
    [
      { day: parseDay("2026-11-10"), text: "" },
      { day: parseDay("2026-11-11"), text: "完成" },
    ],
    parseDay("2026-11-11"),
  );
  assert.equal(d.status, "已完成");
  assert.equal(d.firstRecordDay, parseDay("2026-11-10"));
});

// ---------- Ledger parsing edge cases (md-table storage) ----------
// ---------- 台账解析的边界（表格存储） ----------

const LEDGER_HEADER =
  "| 层级编号 | 工作项 | 项目 | 角色 | 类型 | 计划开始 | 计划结束 |";
const LEDGER_ALIGN = "|---|---|---|---|---|---|---|";
function ledRow(outline: string, title: string, ...cols: string[]): string {
  return `| ${outline} | ${title} | ${cols.join(" | ")} |`;
}

test("colons are ordinary characters, fullwidth-comma role splitting, escaped-pipe name restoration", () => {
  const body = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "a\\|b", "A:B", "架构，安全", "", "", ""),
  ].join("\n");
  const item = parseLedger("f", body)[0];
  // name cell `\|` unescaped
  // 名称单元格 `\|` 反转义
  assert.equal(item.title, "a|b");
  assert.equal(item.fields.project, "A:B");
  assert.deepEqual(item.fields.roles, ["架构", "安全"]);
});

// Fixture uses a Chinese ledger table with trailing free text and a second table; assertions target parse boundaries.
// 夹具用带表格后自由文字与第二张表的中文台账表格，断言目标是解析边界。
test("ignore garbage lines after the table and never absorb a second table", () => {
  const body = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "真项", "X", "", "", "", ""),
    "####### 七井不是标题",
    "- 备注: y",
    "",
    "| 名称 | 说明 |",
    "|---|---|",
    "| 别的表 | 不算工作项 |",
  ].join("\n");
  const items = parseLedger("f", body);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "真项");
  assert.equal(items[0].fields.project, "X");
});

// Fixture uses Chinese ledger rows with a hand-written comment line; assertions target whitespace normalization and line transparency.
// 夹具用带手写注释行的中文台账行，断言目标是空白归一与行透明。
test("trim extra whitespace in name cells and treat comment lines between tables as transparent", () => {
  const body = [
    LEDGER_HEADER,
    "<!-- 手改注释 -->",
    LEDGER_ALIGN,
    "| 1 |  需求X  | A |  |  |  |  |",
    ledRow("2", "需求Y", "B", "", "", "", ""),
  ].join("\n");
  const items = parseLedger("f", body);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, "需求X");
  assert.equal(items[0].fields.project, "A");
});

// Fixture uses same-parent duplicate titles; assertions target the strict policy (reported, writes blocked).
// 夹具用同父同名行，断言目标是严格策略（报告问题、阻止写入）。
test("same-parent duplicate titles are reported and block writes", () => {
  const lines = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "Project Alpha", "XXX", "", "", "", ""),
    ledRow("1.1", "工作流F", "", "安全", "", "", ""),
    ledRow("1.2", "工作流F", "", "经理", "", "", ""),
  ];
  const detailed = parseLedgerDetailed("f", lines.join("\n"));
  assert.equal(detailed.items.length, 3);
  assert.ok(detailed.issues.some((i) => i.code === "titleDuplicate"));
  const target = detailed.items[1];
  const r = upsertLedgerItem(lines, target.parentPath, target.title, target.fields, "工作流F改");
  assert.ok(r.issues.some((i) => i.severity === "error"));
  // ambiguous duplicate: nothing rewritten
  // 歧义重名：一行都不改写
  assert.deepEqual(r.lines, lines);
});

// Fixture uses Chinese journal and ledger documents with CRLF endings; assertions target parse equivalence.
// 夹具用 CRLF 行尾的中文周记与台账文档，断言目标是解析等价。
test("tolerate CRLF line endings in journal and ledger parsing", () => {
  const body = [
    "# 20261109~20261115（2026W46）",
    "## 20261109（星期一）",
    "### Project Alpha",
    "- 启动",
  ].join("\r\n");
  const days = parseJournalWeek("f", "20261109-20261115", MON, body, new Set([pathKey(["Project Alpha"])]));
  assert.equal(days.length, 1);
  assert.equal(days[0].items[0].title, "Project Alpha");
  assert.deepEqual(days[0].items[0].content, ["启动"]);
  const item = parseLedger(
    "f",
    [LEDGER_HEADER, LEDGER_ALIGN, ledRow("1", "项A", "X", "", "", "", "")].join("\r\n"),
  )[0];
  assert.equal(item.fields.project, "X");
});

// Fixture uses Chinese journal headings; assertions target node independence and source-line ordering.
// 夹具用中文周记标题，断言目标是节点独立性与源行顺序。
test("treat two same-day same-title headings as two independent nodes", () => {
  const body = [
    "## 20261109（星期一）",
    "### 巡检",
    "- 上午",
    "### 巡检",
    "- 下午",
  ].join("\n");
  const days = parseJournalWeek("f", "k", MON, body, new Set());
  assert.equal(days[0].items.length, 2);
  const refs = collectLogRefs(days);
  assert.equal(refs.length, 2);
  assert.ok(refs[0].titleLine < refs[1].titleLine);
});

// Fixture uses a nested Chinese ledger tree and journal headings; assertions target path-based mutual recognition.
// 夹具用嵌套中文台账树与周记标题，断言目标是按路径互认。
test("match nested paths across journal heading levels; path matches, level does not participate", () => {
  const ledgerBody = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "A", "P", "", "", "", ""),
    ledRow("1.1", "C", "", "", "", "", "2026-11-20"),
  ].join("\n");
  const item = parseLedger("f", ledgerBody)[1];
  assert.deepEqual(item.parentPath, ["A"]);
  // outline 1.1 → level 2
  // 层级编号 1.1 → 二级
  assert.equal(item.level, 2);
  const days = parseJournalWeek(
    "f",
    "k",
    MON,
    ["## 20261109（星期一）", "### A", "##### C", "- 推进"].join("\n"),
    new Set([pathKey(["A", "C"])]),
  );
  const c = days[0].items[0].children[0];
  assert.equal(c.title, "C");
  // path length 2 < level 3 (skip-level tolerance)
  // path 长度 2 < level 3（越级容错）
  assert.deepEqual(c.path, ["A", "C"]);
  // mutually recognized by path
  // 按路径互认
  assert.equal(c.linked, true);
});

// ---------- Ledger write-back edge cases ----------
// ---------- 台账写回的边界 ----------

// Fixture uses a minimal Chinese ledger table; assertions target the missing-parent guard.
// 夹具用最小中文台账表格，断言目标是父项缺失守卫。
test("a child insert with a missing parent is rejected by the pure core", () => {
  const lines = [LEDGER_HEADER, LEDGER_ALIGN, ledRow("1", "已有项", "", "", "", "", "")];
  const r = upsertLedgerItem(lines, ["幽灵父项"], "新项", { roles: [] });
  assert.equal(r.headingLine, -1);
  assert.ok(r.issues.some((i) => i.severity === "error"));
  // parent missing: no row appended
  // 父项缺失：不追加行
  assert.deepEqual(r.lines, lines);
});

// Fixture uses a Chinese ledger table with an extra column and a preservation zone; assertions target surgical cell updates.
// 夹具用带附加列与保留区的中文台账表格，断言目标是外科手术式单元格更新。
test("preserve unknown columns and the preservation zone byte-for-byte, touching only the target cell of the target row", () => {
  const lines = [
    "| 层级编号 | 工作项 | 项目 | 角色 | 类型 | 计划开始 | 计划结束 | 附加 |",
    "|---|---|---|---|---|---|---|---|",
    ledRow("1", "项A", "旧项目", "", "", "", "") + " 别的列 |",
    ledRow("2", "项B", "P", "", "", "", "") + " 原样 |",
    "",
    "- 项A 的备注行（保留区）",
  ];
  const r = upsertLedgerItem(lines, [], "项A", { roles: [], project: "新项目" });
  // only the project cell changed; the extra column verbatim
  // 只动项目单元格，附加列原样
  assert.equal(r.lines[2], "| 1 | 项A | 新项目 |  |  |  |  | 别的列 |");
  // other rows byte-identical
  // 其余行字节不动
  assert.equal(r.lines[3], lines[3]);
  // preservation zone untouched
  // 保留区不动
  assert.deepEqual(r.lines.slice(4), lines.slice(4));
});

// Fixture uses a minimal Chinese ledger table; assertions target child insert position and table contiguity.
// 夹具用最小中文台账表格，断言目标是子项插入位置与表格连续性。
test("insert child rows immediately after a last-row parent, keeping the table contiguous", () => {
  const lines = [LEDGER_HEADER, LEDGER_ALIGN, ledRow("1", "父项", "P", "", "", "", "")];
  const r = upsertLedgerItem(lines, ["父项"], "子项", { roles: [] });
  assert.deepEqual(r.lines, [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "父项", "P", "", "", "", ""),
    "| 1.1 | 子项 |  |  |  |  |  |",
  ]);
});

// Fixture uses a hand-edited two-column Chinese ledger table; assertions target column extension without content loss.
// 夹具用手改两列的中文台账表格，断言目标是补列且内容不丢。
test("auto-extend missing header columns when a value must be written, padding the alignment row and other data rows with empty cells", () => {
  const lines = [
    // hand-edited degraded table: outline + name + project only
    // 手改退化表：只有编号、名称、项目三列
    "| 层级编号 | 工作项 | 项目 |",
    "|---|---|---|",
    ledRow("1", "已有项", "P"),
    ledRow("2", "另一项", "Q"),
  ];
  const r = upsertLedgerItem(lines, [], "已有项", { roles: ["架构"], project: "P" });
  assert.deepEqual(r.lines, [
    "| 层级编号 | 工作项 | 项目 | 角色 |",
    "|---|---|---|---|",
    // target row gets the new column value
    // 目标行写入新列值
    "| 1 | 已有项 | P | 架构 |",
    // other rows padded with empty cells
    // 其余行补空单元格
    "| 2 | 另一项 | Q |  |",
  ]);
  const after = parseLedger("f", r.lines.join("\n"));
  assert.deepEqual(after.find((i) => i.title === "已有项")!.fields.roles, ["架构"]);
  // undeclared with no value to write → no column added, returned as-is
  // 未声明不写值 → 不补列，原样返回
  const r2 = upsertLedgerItem(lines, [], "已有项", { roles: [], project: "P" });
  assert.deepEqual(r2.lines, lines);
});

// Fixture uses a hand-built full-field Chinese ledger row; assertions target field-value roundtrip.
// 夹具用手写的全字段中文台账行，断言目标是字段值 roundtrip。
test("roundtrip full-field ledger rows through parse with values intact", () => {
  const row = ledgerRowForTest("1", "全字段项", {
    project: "P1",
    roles: ["架构", "安全"],
    type: "专项型",
    planStartDay: parseDay("2026-11-09"),
    planEndDay: parseDay("2026-11-20"),
  });
  const item = parseLedger("f", [LEDGER_HEADER, LEDGER_ALIGN, row].join("\n"))[0];
  assert.equal(item.fields.project, "P1");
  assert.deepEqual(item.fields.roles, ["架构", "安全"]);
  assert.equal(item.fields.type, "专项型");
  assert.equal(item.fields.planStartDay, parseDay("2026-11-09"));
  assert.equal(item.fields.planEndDay, parseDay("2026-11-20"));
  const resolved = resolveLedger([item])[0];
  assert.equal(resolved.type, "专项型");
});

function ledgerRowForTest(outline: string, title: string, f: Record<string, unknown>): string {
  // avoid depending on formatLedgerItem (covered by the main suite); hand-write the equivalent here
  // 避免依赖 formatLedgerItem（主套件已覆盖），这里手写等价物
  const cells = [
    (f.project as string) ?? "",
    Array.isArray(f.roles) ? (f.roles as string[]).join(",") : "",
    (f.type as string) ?? "",
    f.planStartDay !== undefined ? dayToString(f.planStartDay as number) : "",
    f.planEndDay !== undefined ? dayToString(f.planEndDay as number) : "",
  ];
  return `| ${outline} | ${title} | ${cells.join(" | ")} |`;
}

// ---------- Row reordering edge cases ----------
// ---------- 行序重排的边界 ----------

function ledgerKeysOf(body: string): string[] {
  return parseLedger("f", body).map((i) => pathKey(i.parentPath.concat(i.title)));
}

// Fixture uses a Chinese ledger table with comment lines, empty-name rows, unknown columns, and a preservation zone; assertions target whole-block moves and blank-line stripping.
// 夹具用带注释行/空名称行/未知列/保留区的中文台账表格，断言目标是整块搬移与空行剥离。
test("move comment lines and empty-name rows with their subtree blocks, strip pure blank lines on write-back, keep unknown columns byte-identical", () => {
  const emptyRow = "|  |  |  | 空名称行不算工作项 |  |  |  |  |";
  const body = [
    "| 层级编号 | 工作项 | 项目 | 未知列 | 角色 | 类型 | 计划开始 | 计划结束 |",
    "|---|---|---|---|---|---|---|---|",
    // block = 甲 row + blank line + empty-name row
    // 块 = 甲行 + 空行 + 空名称行
    ledRow("1", "甲", "P1", "", "", "", "", ""),
    "",
    emptyRow,
    // block = 乙 row + comment line + child row
    // 块 = 乙行 + 注释 + 子项行
    ledRow("2", "乙", "P2", "", "安全", "", "", ""),
    "    <!-- 人工注释：透明行 -->",
    ledRow("2.1", "乙一", "", "", "", "", "", ""),
    ledRow("3", "丙", "", "", "", "", "", ""),
    "",
    "## 保留区",
    "自由文字",
  ].join("\n");
  // document order: 甲、乙、乙一、丙
  // 文档序：甲、乙、乙一、丙
  const keys = ledgerKeysOf(body);
  const r = reorderLedgerRows(body.split("\n"), [keys[3], keys[0], keys[1], keys[2]]);
  assert.equal(r.error, undefined);
  assert.equal(r.changed, true);
  // pure blank lines inside the data region carry no parsing semantics and are stripped from block slices on write-back — the blank lines carried by the 甲 and 丙 blocks do
  // not land mid-table and split it; non-blank lines such as comment lines and empty-name rows keep moving with their whole block; the blank line at the tail of the 丙 block is
  // trailing padding before "## 保留区" and is padded back at the end of the data region as-is. Every line is output exactly once; unknown columns and the preservation zone are
  // byte-identical.
  //
  // 数据区内的纯空行没有解析语义，写回时从块切片剥离——甲块与丙块携带的空行
  // 不落进表格中间断表；注释行/空名称行等非空行继续随块整体搬移；丙块尾的空行是
  // 「## 保留区」前的尾随留白，原样垫回数据区末尾。逐行恰输出一次，未知列与保留区
  // 字节不动。
  assert.deepEqual(r.lines, [
    "| 层级编号 | 工作项 | 项目 | 未知列 | 角色 | 类型 | 计划开始 | 计划结束 |",
    "|---|---|---|---|---|---|---|---|",
    ledRow("1", "丙", "", "", "", "", "", ""),
    ledRow("2", "甲", "P1", "", "", "", "", ""),
    emptyRow,
    ledRow("3", "乙", "P2", "", "安全", "", "", ""),
    "    <!-- 人工注释：透明行 -->",
    ledRow("3.1", "乙一", "", "", "", "", "", ""),
    "",
    "## 保留区",
    "自由文字",
  ]);
});

// ---------- regression (blank lines inside the data region: write-back restores the table) ----------
// ---------- 回归（数据区空行剥离：写回复原成表） ----------

// Fixture uses a Chinese ledger table with a trailing blank line before the preservation zone; assertions target block-tail blank-line stripping and padding back.
// 夹具用保留区前带尾随空行的中文台账表格，断言目标是块尾空行剥离与原样垫回。
test("strip block-tail blank lines when the last item moves up and pad them back before the preservation zone", () => {
  const body = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "甲", "P1", "", "", "", ""),
    ledRow("2", "乙", "P2", "", "", "", ""),
    // trailing blank line: template birth residue / padding before a hand-built preservation zone (malformed shape)
    // 尾随空行：模板出生点残留 / 手建保留区前的留白（坏形态）
    "",
    "## 保留区",
    "自由文字",
  ].join("\n");
  // document order: 甲、乙
  // 甲、乙
  const keys = ledgerKeysOf(body);
  // last item 乙 dragged to the front: the block-tail blank line is not dragged into the middle of the table but padded back before "## 保留区" as-is
  // 末位项乙拖到首位：块尾空行不随块拖进表格中间，原样垫回「## 保留区」前
  const r = reorderLedgerRows(body.split("\n"), [keys[1], keys[0]]);
  assert.equal(r.error, undefined);
  assert.equal(r.changed, true);
  assert.deepEqual(r.lines, [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "乙", "P2", "", "", "", ""),
    ledRow("2", "甲", "P1", "", "", "", ""),
    "",
    "## 保留区",
    "自由文字",
  ]);
});

// Fixture uses a Chinese ledger table with blank lines between data rows; assertions target healing on write-back.
// 夹具用数据行间带空行的中文台账表格，断言目标是写回愈合。
test("heal blank lines between data rows on write-back, stripping consecutive blanks together", () => {
  const body = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "甲", "P1", "", "", "", ""),
    "",
    "",
    ledRow("2", "乙", "P2", "", "", "", ""),
    "",
    ledRow("3", "丙", "P3", "", "", "", ""),
    "## 保留区",
  ].join("\n");
  // document order: 甲、乙、丙 (parsing is transparent to blank lines)
  // 甲、乙、丙（解析对空行透明）
  const keys = ledgerKeysOf(body);
  // same-order write-back also heals all blank lines between rows (changed=true: healing counts as a change)
  // 同序写回也把行间空行全部愈合（changed=true：愈合即变化）
  const heal = reorderLedgerRows(body.split("\n"), keys);
  assert.equal(heal.error, undefined);
  assert.equal(heal.changed, true);
  assert.deepEqual(heal.lines, [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "甲", "P1", "", "", "", ""),
    ledRow("2", "乙", "P2", "", "", "", ""),
    ledRow("3", "丙", "P3", "", "", "", ""),
    "## 保留区",
  ]);
  // reordering likewise carries no blank lines between rows; when no padding precedes "## 保留区" (last line flush against regionEnd), none is padded
  // 重排同样不携带行间空行；「## 保留区」紧前无留白（末行紧贴 regionEnd）则不垫
  const r = reorderLedgerRows(body.split("\n"), [keys[2], keys[1], keys[0]]);
  assert.equal(r.error, undefined);
  assert.deepEqual(r.lines, [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "丙", "P3", "", "", "", ""),
    ledRow("2", "乙", "P2", "", "", "", ""),
    ledRow("3", "甲", "P1", "", "", "", ""),
    "## 保留区",
  ]);
});

// Ledger fixture: 24 lines. Line 15 is a pure blank line that truncates the md table; line 16
// "Project Beta" becomes an orphan row outside the table.
//
// 台账夹具：共 24 行。第 15 行纯空行把 md 表格截断，第 16 行「Project Beta」成为表格外的孤儿行。
const LEDGER_BLANK_LINE_SNAPSHOT = `# 台账

工作项由 Prism Log 维护：下表一行 = 一个工作项，列即字段。层级由「层级编号」列表达：点号编号（1、1.1、1.2.3），由插件自动维护；同级顺序随表格行序。项目/角色/类型沿父链继承、子项可覆写；计划开始/计划结束（YYYY-MM-DD）不继承；状态由周记日志自动推导（无状态列）。空单元格 = 未声明；非法值视同缺失、原样保留。表格放不下的未知键行、坏值与自由文字写在表格后的保留区，插件解析时跳过、写回时原样保留。

| 层级编号 | 工作项           | 项目  | 角色         | 类型  | 计划开始       | 计划结束       |
| --- | ------------- | --- | ---------- | --- | ---------- | ---------- |
| 1 | Project Gamma | 项目A | 架构,安全      | 需求型 | 2026-10-27 | 2026-11-20 |
| 2 | Project Alpha          | XXX | 审计,经理 | 专项型 | 2026-11-09 | 2026-11-13 |
| 2.1 | Workstream H         |     | 审计           |     |            |            |
| 2.1.1 | Workstream D       |     |            |     |            | 2026-11-10 |
| 2.2 | Workstream G         | XXX |            | 需求型 |            |            |
| 2.3 | Workstream E         |     | 经理      |     |            |            |
| 2.4 | Sample item 245796    |     |            | 需求型 |            |            |
| 3 | Workstream F        |     |            |     |            | 2026-11-31 |

| 4 | Project Beta        | 项目A | 架构         | 专项型 |            | 2026-11-30 |
## 保留区

表格放不下的未知键行与自由文字（人工维护；插件解析时跳过、写回时原样保留）。

- Workstream F
    - 状态: 瞎写
    - 需求编号: REQ-777
    - 进度: abc
`;

test("ledger snapshot: blank lines transparent to parsing, reorder restores the table", () => {
  // fixture shape self-check: 24 lines + the trailing newline; line 15 is the pure blank line that truncates the table
  // 夹具形态自检：24 行 + 末尾换行；第 15 行纯空行截断表格
  assert.ok(LEDGER_BLANK_LINE_SNAPSHOT.endsWith("- 进度: abc\n"));
  assert.equal(LEDGER_BLANK_LINE_SNAPSHOT.split("\n").length, 25);
  assert.ok(LEDGER_BLANK_LINE_SNAPSHOT.includes("\n\n| 4 | Project Beta"));
  assert.ok(LEDGER_BLANK_LINE_SNAPSHOT.includes("\n| 2.4 | Sample item 245796"));
  const items = parseLedger("Prism Log/台账.md", LEDGER_BLANK_LINE_SNAPSHOT);
  // blank lines are transparent: the orphan row "Project Beta" is still parsed
  // 空行透明：孤儿行「Project Beta」仍被解析
  assert.equal(items.length, 9);
  // field and parent-chain signature (multiset): must be conserved across reorder
  // 字段与父链签名（多重集）：重排前后必须守恒
  const sig = (rows: ReturnType<typeof parseLedger>) =>
    rows
      .map((i) =>
        JSON.stringify([
          i.parentPath.concat(i.title),
          i.level,
          i.fields.project ?? "",
          i.fields.roles,
          i.fields.type ?? "",
          i.fields.planStartDay ?? -1,
          i.fields.planEndDay ?? -1,
        ]),
      )
      .sort()
      .join("\n");
  // Reorder within the same level: drag the "Workstream F" block, which carries the line-15 blank
  // line, away from the last position (Project Beta closes the table) — exactly the table-splitting
  // trigger path
  //
  // 同级内重排：把携带第 15 行空行的「Workstream F」块拖离末位（Project Beta收尾）
  // ——正是断表触发路径
  const keyOf = (t: string) => pathKey(items.find((i) => i.title === t)!.parentPath.concat(t));
  const order = [
    "Project Alpha",
    "Workstream E",
    "Workstream H",
    "Workstream D",
    "Workstream G",
    "Sample item 245796",
    "Project Gamma",
    "Workstream F",
    "Project Beta",
  ].map(keyOf);
  const r = reorderLedgerRows(LEDGER_BLANK_LINE_SNAPSHOT.split("\n"), order);
  assert.equal(r.error, undefined);
  assert.equal(r.changed, true);
  const out = r.lines;
  const keep = out.indexOf("## 保留区");
  assert.ok(keep > 0);
  // first data row in document order: reorder does not touch the header region before it
  // 文档序首个数据行：重排不触碰其前的表头区
  const firstRow = items[0].line;
  for (let k = firstRow; k < keep; k++) {
    assert.notEqual(out[k].trim(), "", "数据区第 " + (k + 1) + " 行不应为空行");
  }
  // preservation zone byte-identical
  // 保留区逐字节不动
  assert.deepEqual(out.slice(keep), LEDGER_BLANK_LINE_SNAPSHOT.split("\n").slice(16));
  const after = parseLedger("Prism Log/台账.md", out.join("\n"));
  // document order = target order
  // 文档序 = 目标序
  assert.deepEqual(after.map((i) => pathKey(i.parentPath.concat(i.title))), order);
  // fields and parent chains conserved
  // 字段与父链守恒
  assert.equal(sig(after), sig(items));
});

test("duplicate outline numbers are reported and block reorder", () => {
  const body = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "甲", "P", "", "", "", ""),
    ledRow("1.1", "同名", "R1", "", "", "", ""),
    ledRow("1.1", "同名二", "R2", "", "", "", ""),
    ledRow("2", "乙", "", "", "", "", ""),
  ].join("\n");
  const detailed = parseLedgerDetailed("f", body);
  assert.ok(detailed.issues.some((i) => i.code === "outlineDuplicate"));
  const r = reorderLedgerRows(body.split("\n"), ledgerKeysOf(body));
  assert.ok(r.error);
  assert.equal(r.changed, false);
  assert.deepEqual(r.lines, body.split("\n"));
});

// Fixture uses a nested Chinese ledger tree; assertions target parent-chain stability under same-level reorder.
// 夹具用嵌套中文台账树，断言目标是同级重排下父链稳定。
test("keep parent chains intact when reordering within a level of a nested tree", () => {
  const body = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "甲", "", "", "", "", ""),
    ledRow("1.1", "孙项", "", "", "", "", ""),
    ledRow("2", "乙", "", "", "", "", ""),
  ].join("\n");
  const keys = ledgerKeysOf(body);
  const r = reorderLedgerRows(body.split("\n"), [keys[2], keys[0], keys[1]]);
  assert.equal(r.error, undefined);
  assert.equal(r.changed, true);
  assert.deepEqual(r.lines.slice(2), [
    ledRow("1", "乙", "", "", "", "", ""),
    ledRow("2", "甲", "", "", "", "", ""),
    ledRow("2.1", "孙项", "", "", "", "", ""),
  ]);
  const items = parseLedger("f", r.lines.join("\n"));
  const sun = items.find((i) => i.title === "孙项")!;
  // parent chain unchanged
  // 父链不变
  assert.deepEqual(sun.parentPath, ["甲"]);
});

// ---------- Entry-insertion edge cases ----------
// ---------- 补行的边界 ----------

test("rule 1: missing middle levels filled in one pass starting from B, no `- ` prewritten", () => {
  const base = [weekNoteHeader(MON), "", "## 20261109（星期一）", "### Project Alpha", "- 启动"];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["Project Alpha", "工作流F", "Workstream D"]);
  assert.deepEqual(r.lines, [
    weekNoteHeader(MON),
    "",
    "## 20261109（星期一）",
    "### Project Alpha",
    "- 启动",
    "#### 工作流F",
    "##### Workstream D",
  ]);
  // last newly inserted heading = target C
  // 最后一条新插标题 = 目标 C
  assert.equal(r.cursorLine, 6);
  // rule 1: end of line
  // 规则①：行末
  assert.equal(r.cursorCh, "##### Workstream D".length);
});

test("upsertDayEntry: tolerant day-heading variant `## 周五` reused unchanged, only headings added", () => {
  const base = [weekNoteHeader(MON), "", "## 周五", "### 旧项", "- x"];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-13"), ["新项"]);
  // read-only, not rewritten
  // 只读不改
  assert.equal(r.lines[2], "## 周五");
  // inserted at the end of that day's section, headings only
  // 插到该日小节末尾，只补标题
  assert.deepEqual(r.lines.slice(3), ["### 旧项", "- x", "### 新项"]);
  // rule 1: end of the target heading line
  // 规则①：目标标题行末
  assert.equal(r.cursorLine, 5);
  assert.equal(r.cursorCh, "### 新项".length);
});

test("rule 3: empty `*` line counts as content, zero-line change, cursor at its EOL", () => {
  const base = [weekNoteHeader(MON), "", "## 20261109（星期一）", "### 项A", "* "];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["项A"]);
  // zero-line change: `* ` is a non-empty content line, cursor naturally at its EOL
  // 零行变更：`* ` 是非空内容行，光标自然落其行末
  assert.deepEqual(r.lines, base);
  assert.equal(r.cursorLine, 4);
  assert.equal(r.cursorCh, "* ".length);
});

test("rule 1: insertion stays inside the day when a later day follows, headings only", () => {
  const base = [
    weekNoteHeader(MON),
    "",
    "## 20261109（星期一）",
    "### 项A",
    "- x",
    "",
    "## 20261110（星期二）",
    "### 项B",
  ];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["项C"]);
  assert.deepEqual(r.lines.slice(4, 8), ["- x", "### 项C", "", "## 20261110（星期二）"]);
  assert.equal(r.lines[8], "### 项B");
  // newly inserted heading line
  // 新插标题行
  assert.equal(r.cursorLine, 5);
  assert.equal(r.cursorCh, "### 项C".length);
});

test("path=[]: missing day creates only the day heading, existing day changes nothing, cursor always at the day-heading EOL", () => {
  // day missing: create only the day heading (never prewrite content lines — the insert-only rule), cursor = end of the day heading line (degenerate case of rule 1)
  // 日缺失：只建日标题（永不补内容行——只补标题规则），光标 = 日标题行末（规则① 的退化情形）
  const r = upsertDayEntry([weekNoteHeader(MON)], MON, parseDay("2026-11-11"), []);
  assert.deepEqual(r.lines, [weekNoteHeader(MON), "", "## 20261111（星期三）"]);
  assert.equal(r.cursorLine, 2);
  assert.equal(r.cursorCh, "## 20261111（星期三）".length);
  // no empty list lines
  // 无空列表行
  assert.ok(!r.lines.some((l) => /^\s*[-*+]\s*$/.test(l)));
  // day exists: zero-line change even with content under it, cursor = end of the day heading line
  // 日已存在：即使名下有内容也零行变更，光标 = 日标题行末
  const base = [weekNoteHeader(MON), "", "## 20261109（星期一）", "### 项A", "- 有内容"];
  const r2 = upsertDayEntry(base, MON, parseDay("2026-11-09"), []);
  assert.deepEqual(r2.lines, base);
  assert.equal(r2.cursorLine, 2);
  assert.equal(r2.cursorCh, "## 20261109（星期一）".length);
});

// ---------- Rename edge cases ----------
// ---------- 改名的边界 ----------

// Fixture uses a Chinese journal with regex-metacharacter titles; assertions target literal replacement.
// 夹具用含正则特殊字符标题的中文周记，断言目标是字面替换。
test("rename titles containing regex metacharacters literally", () => {
  const body = ["### 需求(123)-v1.*", "- x"].join("\n");
  const r = renameTitleInJournal(body, [], "需求(123)-v1.*", "需求(123)-v2.*");
  assert.equal(r.count, 1);
  assert.equal(r.body.split("\n")[0], "### 需求(123)-v2.*");
});

// Fixture uses a Chinese journal with Chinese titles; assertions target literal handling of replacement sequences.
// 夹具用中文标题的中文周记，断言目标是替换序列逐字落地。
test("land $&, $', $`, $1 replacement sequences literally in the new title", () => {
  // A string replacement such as `` `$1 ${to}` `` re-interprets sequences in the replacement text
  // (`$&`/`$'`/`` $` ``/`$1`/`$<x>`) as match/front-context/back-context/group references and silently
  // rewrites the new title, so the title must be supplied through a replacer function and land byte-for-byte identical.
  //
  // 字符串替换 `` `$1 ${to}` `` 会把替换文本里的 `$&`/`$'`/`` $` ``/`$1`/`$<x>` 等序列再解释成
  // 匹配串/前后文/分组引用，新标题被静默改写，因此标题必须经替换函数传入并逐字一致落地。
  const body = ["# 周记", "", "## 20261109（星期一）", "", "### 旧名", "- 记录"].join("\n");
  const targets = ["新$&名", "甲$'乙", "丙$`丁", "戊$1己", "$&$'$1$`", "$100", "$<x>", "已$&完成"];
  for (const to of targets) {
    const r = renameTitleInJournal(body, [], "旧名", to);
    assert.equal(r.count, 1, `to=${to}`);
    const line = r.body.split("\n").find((l) => l.startsWith("###"))!;
    assert.equal(line, `### ${to}`, `标题应逐字等于「${to}」`);
    // other lines untouched
    // 其余行不动
    assert.equal(r.body.split("\n")[5], "- 记录");
  }
});

// Fixture uses a Chinese journal with the same title on two days; assertions target replace-all scope and space normalization.
// 夹具用两日同名标题的中文周记，断言目标是全部替换范围与空格归一。
test("replace same-name titles on all days and normalize extra spaces in headings", () => {
  const body = [
    "## 20261109（星期一）",
    "### 旧名",
    "- a",
    "## 20261110（星期二）",
    "###  旧名  ",
    "- b",
  ].join("\n");
  const r = renameTitleInJournal(body, [], "旧名", "新名");
  assert.equal(r.count, 2);
  const lines = r.body.split("\n");
  assert.equal(lines[1], "### 新名");
  // spaces normalized to one
  // 空格归一为单个
  assert.equal(lines[4], "### 新名");
});

// ---------- Records and aggregation edge cases ----------
// ---------- 记录与聚合的边界 ----------

// Fixture uses Chinese journal days across two weeks; assertions target grouping and day-ascending order.
// 夹具用跨两周的中文周记日，断言目标是分组与按日升序。
test("merge one work item's cross-file records in ascending day order with out-of-order input", () => {
  const mk = (mon: number, body: string) =>
    parseJournalWeek("f" + mon, "k" + mon, mon, body, new Set([pathKey(["X"])]));
  const w2 = mk(parseDay("2026-11-16"), [
    "# t",
    "## 20261117（星期二）",
    "### X",
    "- 周二",
  ].join("\n"));
  const w1 = mk(MON, [
    "# t",
    "## 20261111（星期三）",
    "### X",
    "- 周三",
    "## 20261109（星期一）",
    "### X",
    "- 周一",
  ].join("\n"));
  // files passed out of order
  // 文件乱序传入
  const records = buildWorkRecords([...w2, ...w1]);
  const recs = records.get(pathKey(["X"]))!;
  assert.deepEqual(
    recs.map((r) => dayToString(r.day)),
    ["2026-11-09", "2026-11-11", "2026-11-17"],
  );
});

// Fixture uses Chinese ledger and journal data; assertions target report membership, historical status, and empty summary.
// 夹具用中文台账与周记数据，断言目标是报告收录、历史状态推导与空摘要。
test("include bare-heading check-ins in the report with historically derived status and an empty summary", () => {
  const items = parseLedger(
    "f",
    [LEDGER_HEADER, LEDGER_ALIGN, ledRow("1", "X", "P", "", "", "", "2026-11-20")].join("\n"),
  );
  const days = parseJournalWeek(
    "f",
    "k",
    MON,
    ["## 20261109（星期一）", "### X", "- 启动", "## 20261110（星期二）", "### X"].join("\n"),
    new Set([pathKey(["X"])]),
  );
  const groups = aggregateReport(items, days, parseDay("2026-11-10"), parseDay("2026-11-15"));
  const entry = groups[0].roles[0].statuses.find((s) => s.status === "进行中")!.entries[0];
  assert.equal(entry.title, "X");
  // no content lines in the period
  // 期间内无内容行
  assert.equal(entry.summary, "");
});

// Fixture uses Chinese ledger and journal data; assertions target group ordering with the unclassified fallback.
// 夹具用中文台账与周记数据，断言目标是含未分类兜底的分组排序。
test("sort unclassified projects and unclassified roles last", () => {
  const items = parseLedger("f", [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "B项", "乙", "", "", "", ""),
    ledRow("2", "A项", "", "", "", "", ""),
  ].join("\n"));
  const days = parseJournalWeek(
    "f",
    "k",
    MON,
    ["## 20261109（星期一）", "### A项", "- a", "### B项", "- b"].join("\n"),
    new Set([pathKey(["A项"]), pathKey(["B项"])]),
  );
  const groups = aggregateReport(items, days, MON, MON + 6);
  // unclassified last
  // 未分类最后
  assert.deepEqual(groups.map((g) => g.project), ["乙", "未分类"]);
  const orphan = groups.find((g) => g.project === "未分类")!;
  assert.deepEqual(orphan.roles.map((r) => r.role), ["未分类"]);
});

// ---------- Parser read-only invariants ----------
// ---------- 解析器"只读不改"不变量 ----------

// Fixture uses Chinese journal headings with extra spaces; assertions target byte preservation of raw lines and labels.
// 夹具用带多余空格的中文周记标题，断言目标是原文行与 label 的字节保留。
test("preserve node title-line text and day labels verbatim (read-only parsing)", () => {
  const body = [
    "# 20261109~20261115（2026W46）",
    "## 20261109（星期一）",
    // extra spaces
    // 多余空格
    "###  Project Alpha  ",
    "- 启动",
  ].join("\n");
  const days = parseJournalWeek("f", "k", MON, body, new Set());
  const node = days[0].items[0] as JournalItemNode;
  // logical value trimmed
  // 逻辑值 trim
  assert.equal(node.title, "Project Alpha");
  const lines = body.split("\n");
  // source text untouched (read-only)
  // 原文未动（只读）
  assert.equal(lines[node.titleLine], "###  Project Alpha  ");
  assert.equal(days[0].label, "20261109（星期一）");
});

// ---------- Generic invariants (deterministic assertions) ----------
// ---------- 泛型不变量（确定性断言） ----------

test("invariants over arbitrary record sequences", () => {
  const recs = [
    { day: parseDay("2026-11-02"), text: "启动" },
    { day: parseDay("2026-11-03"), text: "阻塞" },
    { day: parseDay("2026-11-04"), text: "完成" },
    { day: parseDay("2026-11-05"), text: "恢复" },
    { day: parseDay("2026-11-06"), text: "办结" },
  ];
  for (let asOf = parseDay("2026-11-01"); asOf <= parseDay("2026-11-07"); asOf++) {
    const d = deriveStatus(recs, asOf);
    assert.ok(["未开始", "进行中", "阻塞", "已完成"].includes(d.status));
    if (d.firstRecordDay !== undefined) assert.ok(d.firstRecordDay! <= (d.lastRecordDay ?? d.firstRecordDay));
    if (d.status === "已完成") assert.ok(d.completedDay !== undefined && d.completedDay <= asOf);
    if (d.status === "未开始") assert.ok(d.firstRecordDay === undefined);
    if (d.firstRecordDay !== undefined) assert.ok(d.firstRecordDay <= asOf);
  }
  // per-day status sequence: 未开始 → 进行中 → 阻塞 → 已完成 → 进行中 → 已完成
  // 逐日状态序列：未开始 → 进行中 → 阻塞 → 已完成 → 进行中 → 已完成
  const expect = ["未开始", "进行中", "阻塞", "已完成", "进行中", "已完成", "已完成"];
  let i = 0;
  for (let asOf = parseDay("2026-11-01"); asOf <= parseDay("2026-11-07"); asOf++, i++) {
    assert.equal(deriveStatus(recs, asOf).status, expect[i]);
  }
});

// ---------- Role vocabulary in 配置.md edge cases ----------
// ---------- 配置.md 角色词表的边界 ----------

// Fixture uses a Chinese roles table with hand-edit variations; assertions target parse tolerance.
// 夹具用带手改变体的中文角色表格，断言目标是解析容错。
test("tolerate CRLF, colon alignment-row variants, and single-pipe blank rows in the roles table", () => {
  const body = [
    "## 角色",
    "| 名称 | 说明 |",
    "|:---:|:-:|",
    "| 架构 | 方案 |",
    // missing trailing pipe
    // 缺结尾管道
    "| 安全 | 岗位",
    // single pipe: empty name skipped
    // 单管道：空名称跳过
    "|",
  ].join("\r\n");
  assert.deepEqual(parseConfigRoles(body), [
    { name: "架构", desc: "方案" },
    { name: "安全", desc: "岗位" },
  ]);
});

test("pipe-escaped names roundtrip through addRole; removeRole removes every out-of-contract duplicate row", () => {
  const lines = addRole(["## 角色", "| 名称 | 说明 |", "|---|---|"], "a|b", "含|竖线");
  assert.deepEqual(lines, ["## 角色", "| 名称 | 说明 |", "|---|---|", "| a\\|b | 含\\|竖线 |"]);
  assert.deepEqual(parseConfigRoles(lines.join("\n")), [{ name: "a|b", desc: "含|竖线" }]);
  const dup = ["## 角色", "| 名称 | 说明 |", "| 架构 | 一 |", "| 架构 | 二 |"];
  // all hit rows deleted
  // 全部命中行删除
  assert.deepEqual(removeRole(dup, "架构"), ["## 角色", "| 名称 | 说明 |"]);
  // no hit: returned as-is
  // 未命中原样
  assert.deepEqual(removeRole(dup, "没有"), dup);
});

test("out-of-contract duplicates: first hit updated, others verbatim; missing desc header column errors instead of writing blind", () => {
  const dup = ["## 角色", "| 名称 | 说明 |", "| 架构 | 一 |", "| 架构 | 二 |"];
  const out = updateRoleDesc(dup, "架构", "改");
  assert.deepEqual(out, ["## 角色", "| 名称 | 说明 |", "| 架构 | 改 |", "| 架构 | 二 |"]);
  // row shorter than the header (missing desc cell) → padded, then the desc written and readable back
  // 行比表头短（缺说明单元格）→ 补齐后写说明，可回读
  const shortRow = ["## 角色", "| 名称 | 说明 |", "|---|---|", "| 架构 |"];
  const out2 = updateRoleDesc(shortRow, "架构", "补说明");
  assert.deepEqual(out2, ["## 角色", "| 名称 | 说明 |", "|---|---|", "| 架构 | 补说明 |"]);
  assert.deepEqual(parseConfigRoles(out2.join("\n")), [{ name: "架构", desc: "补说明" }]);
  // header hand-edited to drop the desc column → a written desc could not be read back, so it errors
  // 表头被手改掉「说明」列 → 写进行的说明无法回读，报错
  const noDescCol = ["## 角色", "| 名称 |", "|---|", "| 架构 |"];
  assert.throws(() => updateRoleDesc(noDescCol, "架构", "补说明"), /缺少「说明」列/);
});

// Fixture uses a Chinese roles table with regex-metacharacter names; assertions target identity return and literal handling.
// 夹具用含正则特殊字符名称的中文角色表格，断言目标是原样返回与字面处理。
test("return the input unchanged when to equals from after trimming and treat regex metacharacters literally", () => {
  const lines = ["## 角色", "| 名称 | 说明 |", "| 架构(1).* | x |"];
  const same = renameRoleInConfig(lines, "架构(1).*", " 架构(1).* ");
  assert.equal(same.merged, false);
  assert.deepEqual(same.lines, lines);
  const r = renameRoleInConfig(lines, "架构(1).*", "架构(2)+?");
  assert.deepEqual(r.lines, ["## 角色", "| 名称 | 说明 |", "| 架构(2)+? | x |"]);
});

// Fixture uses a Chinese config document with comments, unknown columns, other sections, and free text; assertions target byte conservation outside the target cell.
// 夹具用带注释/未知列/其他分节/表格外文字的中文配置文档，断言目标是目标单元格外的字节守恒。
test("conserve bytes on vocabulary write-back: comments, unknown columns, other sections, and free text untouched", () => {
  const lines = [
    "# 配置",
    "",
    "<!-- 头部注释 -->",
    "## 角色",
    "节内自由文字",
    "| 名称 | 说明 | 附加 |",
    "| 架构 | 旧 | 原样 |",
    "",
    "<!-- 表间注释 -->",
    "| 安全 | 岗 |",
    "",
    "## 项目",
    "| 名称 | 说明 |",
    "| 甲 | 乙 |",
  ];
  const out = updateRoleDesc(lines, "安全", "新岗");
  // byte-identical outside the target row
  // 目标行外逐字节相等
  assert.deepEqual(out.filter((_, i) => i !== 9), lines.filter((_, i) => i !== 9));
  assert.equal(out[9], "| 安全 | 新岗 |");
  const rm = removeRole(lines, "架构");
  assert.deepEqual(rm, lines.filter((l) => l !== "| 架构 | 旧 | 原样 |"));
  // the other section's (项目) table never participates
  // 其他分节「项目」的表格始终不参与
  assert.deepEqual(parseConfigRoles(out.join("\n")), [
    { name: "架构", desc: "旧" },
    { name: "安全", desc: "新岗" },
  ]);
});

// ---------- desc-edit contract ----------
// ---------- 改说明契约 ----------
// UI/data-layer contract: RolePromptModal.submit passes (name, desc) positionally, and the desc-edit
// modal has no name field, so the first argument is always an empty string (see the onConfirm callback
// in src/roleVocab.ts promptDesc). The description is therefore read from the second argument.
// roleVocab.ts depends on obsidian (the npm package ships type declarations only, not importable
// under node), so the contract is asserted at the data layer, on updateRoleDesc (the desc is its
// third argument).
//
// UI 与数据层的契约：RolePromptModal.submit 以 (name, desc) 位置传参，改说明弹窗无名称框，首参恒为空串
// （见 src/roleVocab.ts promptDesc 的 onConfirm 回调）。因此说明取自第二个参数。
// roleVocab.ts 依赖 obsidian（npm 包仅类型声明，node 不可导入），
// 故在数据层对该契约断言，落在 updateRoleDesc 上（说明是其第三个参数）。

test("desc-update snapshot fixture: desc column correct after write-back, only the target row touched, user input persisted", () => {
  // 配置.md fixture: line 11 `| 经理 |  |` is the entry whose desc column is empty
  // 配置.md 夹具：第 11 行 `| 经理 |  |` 即说明列为空的词条
  const lines = [
    "# 配置",
    "",
    "受控词表：按词表分节，表格两列 `| 名称 | 说明 |`。手改友好——直接增删行即改；未知列、其他分节、注释行与表格外文字原样保留。词表是候选与治理入口，角色的事实源仍是台账「角色」列。",
    "",
    "## 角色",
    "",
    "| 名称 | 说明 |",
    "|---|---|",
    "| 架构 | 方案设计与评审 |",
    "| 安全 | 示例说明甲 |",
    "| 经理 |  |",
  ];
  // a newly entered desc → the 配置.md desc column holds that input
  // 输入新说明 → 配置.md 说明列应为输入值
  const out = updateRoleDesc(lines, "经理", "示例说明一");
  assert.equal(out[10], "| 经理 | 示例说明一 |");
  assert.deepEqual(
    out.filter((_, i) => i !== 10),
    lines.filter((_, i) => i !== 10),
  // byte-identical outside the target row
  // 目标行外逐字节相等
  );
  assert.deepEqual(parseConfigRoles(out.join("\n")), [
    { name: "架构", desc: "方案设计与评审" },
    { name: "安全", desc: "示例说明甲" },
    { name: "经理", desc: "示例说明一" },
  ]);
  // surgical: line count unchanged
  // 外科手术式：行数不变
  assert.equal(out.length, lines.length);
  // empty-string path: passing an empty string clears the desc (a legal path); write-back is exactly `| 经理 |  |`
  // 空串路径：传空串 = 清空说明（合法路径），写回恰为 `| 经理 |  |`
  assert.equal(updateRoleDesc(lines, "经理", "")[10], "| 经理 |  |");
});

// Fixture uses a Chinese config document with comments, unknown columns, other sections, and free text; assertions target single-cell conservation.
// 夹具用带注释/未知列/其他分节/表格外文字的中文配置文档，断言目标是单单元格外的字节守恒。
test("conserve every row, unknown column, comment line, and other section outside the single changed desc cell", () => {
  const lines = [
    "# 配置",
    "",
    "<!-- 头部注释 -->",
    "## 角色",
    "| 名称 | 说明 | 附加 |",
    "|---|---|---|",
    "| 架构 | 方案设计与评审 | 保留 |",
    "| 安全 | 示例说明甲 | 保留 |",
    "| 经理 |  | 保留 |",
    "",
    "<!-- 表间注释 -->",
    "",
    "## 项目",
    "| 名称 | 说明 |",
    "| 甲 | 乙 |",
    "",
    "表格外文字也不动",
  ];
  const out = updateRoleDesc(lines, "经理", "示例说明二");
  // byte-identical outside the target row (line 8)
  // 目标行（第 8 行）外逐字节相等
  assert.deepEqual(
    out.filter((_, i) => i !== 8),
    lines.filter((_, i) => i !== 8),
  );
  // target row swaps only the desc cell: the unknown column 附加 stays verbatim
  // 目标行只换说明单元格：未知列「附加」原样保留
  assert.equal(out[8], "| 经理 | 示例说明二 | 保留 |");
  // vocabulary parsing only recognizes the `## 角色` section; other sections unaffected
  // 词表解析只认 `## 角色` 分节，其他分节不受影响
  assert.deepEqual(parseConfigRoles(out.join("\n")), [
    { name: "架构", desc: "方案设计与评审" },
    { name: "安全", desc: "示例说明甲" },
    { name: "经理", desc: "示例说明二" },
  ]);
  assert.equal(out[out.length - 1], "表格外文字也不动");
});

test("sibling snapshot: addRole writes desc, renameRoleInConfig keeps it, removeRole leaves siblings, addRolesToConfig mirror", () => {
  const lines = [
    "# 配置",
    "",
    "## 角色",
    "",
    "| 名称 | 说明 |",
    "|---|---|",
    "| 架构 | 方案设计与评审 |",
  ];
  // add (with desc): the desc column is written correctly, not lost
  // 新增（带说明）：说明列正确写入，不丢
  const added = addRole(lines, "经理", "示例说明三");
  assert.equal(added[7], "| 经理 | 示例说明三 |");
  assert.deepEqual(parseConfigRoles(added.join("\n")), [
    { name: "架构", desc: "方案设计与评审" },
    { name: "经理", desc: "示例说明三" },
  ]);
  // add (no desc by default) = the standard two empty desc cells — a different path from "cleared after edit": this is the designed state
  // 新增（默认无说明）= 标准空说明两格——与「改后为空」是不同路径：这是设计态
  assert.equal(addRole(lines, "新词")[7], "| 新词 |  |");
  // rename: only the name cell swapped, desc preserved byte-for-byte
  // 改名：只换名称单元格，说明逐字节保留
  const renamed = renameRoleInConfig(added, "架构", "值班");
  assert.equal(renamed.merged, false);
  assert.equal(renamed.lines[6], "| 值班 | 方案设计与评审 |");
  // remove: target row removed, all other rows byte-identical
  // 删除：目标行移除，其余行逐字节原样
  assert.deepEqual(removeRole(added, "架构"), [
    "# 配置",
    "",
    "## 角色",
    "",
    "| 名称 | 说明 |",
    "|---|---|",
    "| 经理 | 示例说明三 |",
  ]);
  // addRolesToConfig data-layer mirror (roleVocab.ts depends on the obsidian type package and
  // cannot be imported under node; its mutate body is replicated line by line to lock the
  // contract): existing entries are not added twice; new words are appended with the standard
  // two empty desc cells
  //
  // addRolesToConfig 数据层镜像（roleVocab.ts 依赖 obsidian 类型包，node 不可导入；
  // 逐行复刻其 mutate 体锁定契约）：已存在词条不重复新增，新词追加且说明为标准空两格
  const mutate = (cur: string[], words: string[]): string[] => {
    const known = new Set(parseConfigRoles(cur.join("\n")).map((r) => r.name));
    let out = cur;
    for (const w of words) {
      if (!known.has(w)) out = addRole(out, w);
    }
    return out;
  };
  assert.deepEqual(parseConfigRoles(mutate(lines, ["架构", "安全", "经理"]).join("\n")), [
    { name: "架构", desc: "方案设计与评审" },
    { name: "安全", desc: "" },
    { name: "经理", desc: "" },
  ]);
});

// Fixture uses a Chinese ledger table with a parent-child role pair; assertions target hit scoping to declared rows.
// 夹具用父子角色对声明的中文台账表格，断言目标是命中只计声明行。
test("exclude inherited roles from batch removal: child declaration rows untouched, following the parent automatically", () => {
  const lines = [LEDGER_HEADER, LEDGER_ALIGN, ledRow("1", "父", "", "架构", "", "", ""), ledRow("1.1", "子", "", "安全", "", "", "")];
  const r = batchRemoveRole(lines, "架构");
  assert.equal(r.hits, 1);
  assert.deepEqual(r.lines, [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    // parent's role cell cleared
    // 父项角色单元格清空
    ledRow("1", "父", "", "", "", "", ""),
    // child declaration untouched
    // 子项声明不动
    ledRow("1.1", "子", "", "安全", "", "", ""),
  ]);
  const items = parseLedger("f", r.lines.join("\n"));
  assert.deepEqual(items.find((i) => i.title === "子")!.fields.roles, ["安全"]);
});

test("empty/blank words hit zero; fullwidth-comma declarations still split; exact matching", () => {
  const items = parseLedger("f", [LEDGER_HEADER, LEDGER_ALIGN, ledRow("1", "项", "", "架构 ，安全", "", "", "")].join("\n"));
  assert.deepEqual(items[0].fields.roles, ["架构", "安全"]);
  assert.equal(countRoleHits(items, ""), 0);
  assert.equal(countRoleHits(items, "  "), 0);
  assert.equal(countRoleHits(items, "架构"), 1);
  // exact match, no substring
  // 精确匹配，不做子串
  assert.equal(countRoleHits(items, "安"), 0);
});

// ---------- Scope directory: path normalization, scope membership, rename coupling ----------
// ---------- 作用域目录：路径规整、作用域判定与 rename 联动 ----------

// Fixture uses path strings including a Chinese directory name; assertions target normalization rules.
// 夹具用含中文目录名的路径串，断言目标是规整规则。
test("normalize backslashes, repeated slashes, edge slashes, and whitespace, falling back to the default Prism Log on empty values", () => {
  assert.equal(DEFAULT_SCOPE_DIR, "Prism Log");
  assert.equal(normalizeScopeDir("  笔记/Prism Log  "), "笔记/Prism Log");
  // Windows backslashes normalized
  // Windows 反斜杠归一
  assert.equal(normalizeScopeDir("A\\B\\Prism Log"), "A/B/Prism Log");
  assert.equal(normalizeScopeDir("/A//B/"), "A/B");
  assert.equal(normalizeScopeDir(""), "Prism Log");
  assert.equal(normalizeScopeDir("   "), "Prism Log");
  // slashes only = no path given, fall back to the default
  // 纯斜杠 = 没给路径，回落默认
  assert.equal(normalizeScopeDir("///"), "Prism Log");
});

// Fixture uses path strings with traversal and dot segments; assertions target the default fallback.
// 夹具用含穿越段与点段的路径串，断言目标是回落默认。
test("fall back to the default Prism Log for `..` segments and dot-prefixed segments (path-traversal defense)", () => {
  // normalization must filter `..` segments: input like `../xxx` would otherwise move the ledger/journal read-write range outside the scope directory
  // 规整必须过滤 `..` 段：否则 `../xxx` 这类输入会把台账/周记的读写范围送出作用域目录
  assert.equal(normalizeScopeDir("../xxx"), "Prism Log");
  assert.equal(normalizeScopeDir(".."), "Prism Log");
  assert.equal(normalizeScopeDir("xxx/../yyy"), "Prism Log");
  assert.equal(normalizeScopeDir("a/../../b"), "Prism Log");
  assert.equal(normalizeScopeDir("."), "Prism Log");
  assert.equal(normalizeScopeDir("./x"), "Prism Log");
  // hidden segment starting with `.`
  // `.` 开头的隐藏段
  assert.equal(normalizeScopeDir("笔记/.隐藏"), "Prism Log");
  assert.equal(normalizeScopeDir("..hidden"), "Prism Log");
  // normal values unaffected (consistent with the existing normalization behavior)
  // 正常值不受影响（与既有规整行为一致）
  assert.equal(normalizeScopeDir("笔记/Prism Log"), "笔记/Prism Log");
  assert.equal(normalizeScopeDir("A\\B//Prism Log/"), "A/B/Prism Log");
  assert.equal(normalizeScopeDir("Prism Log"), "Prism Log");
});

// Fixture uses directory and file paths; assertions target scope membership boundaries.
// 夹具用目录与文件路径，断言目标是作用域判定边界。
test("hit the scope directory itself and its descendants without false-hitting prefix-similar names", () => {
  assert.equal(isPathInScope("Prism Log", "Prism Log"), true);
  assert.equal(isPathInScope("Prism Log/台账.md", "Prism Log"), true);
  assert.equal(isPathInScope("Prism Log/周报/周报 2026W46.md", "Prism Log"), true);
  // prefix-similar names must not false-hit
  // 前缀相似的名字不得误命中
  assert.equal(isPathInScope("Prism Log2/台账.md", "Prism Log"), false);
  assert.equal(isPathInScope("Prism Log备份", "Prism Log"), false);
  assert.equal(isPathInScope("Prism Log", "A/Prism Log"), false);
  assert.equal(isPathInScope("A/Prism Log/x.md", "A/Prism Log"), true);
});

// Fixture uses directory paths; assertions target the four rename-coupling cases and null otherwise.
// 夹具用目录路径，断言目标是四类改名联动与其余返回 null。
test("remap the scope through rename, sink, lift, and ancestor renames, returning null otherwise", () => {
  // renamed
  // 改名
  assert.equal(scopeAfterRename("Prism Log", "NOTES", "Prism Log"), "NOTES");
  // sunk one level
  // 下沉一层
  assert.equal(scopeAfterRename("Prism Log", "A/Prism Log", "Prism Log"), "A/Prism Log");
  // lifted to the root level
  // 上提到根层
  assert.equal(scopeAfterRename("A/Prism Log", "Prism Log", "A/Prism Log"), "Prism Log");
  // ancestor renamed
  // 祖先改名
  assert.equal(scopeAfterRename("A", "B", "A/Prism Log"), "B/Prism Log");
  // ancestor moved to a deeper directory
  // 祖先被挪到更深目录
  assert.equal(scopeAfterRename("A", "X/Y", "A/P/C"), "X/Y/P/C");
  // inside the scope
  // 作用域内部
  assert.equal(scopeAfterRename("Prism Log/周报", "Prism Log/归档", "Prism Log"), null);
  // unrelated to the scope
  // 与作用域无关
  assert.equal(scopeAfterRename("别的目录", "其他", "Prism Log"), null);
  // file level
  // 文件级
  assert.equal(scopeAfterRename("Prism Log/台账.md", "Prism Log/旧台账.md", "Prism Log"), null);
});

// Fixture uses directory and file paths; assertions target move-out detection and scope-rename avoidance.
// 夹具用目录与文件路径，断言目标是移出判定与整体搬家不误报。
test("flag moves out of scope only, not renames or moves inside it, and stay silent when the scope itself moved", () => {
  assert.equal(
    movedOutOfScope("Prism Log/20261109-20261115.md", "归档/20261109-20261115.md", "Prism Log"),
    true,
  );
  // directory moved out
  // 目录被挪出
  assert.equal(movedOutOfScope("Prism Log/周报", "周报备份", "Prism Log"), true);
  // renamed inside the scope
  // 作用域内改名
  assert.equal(movedOutOfScope("Prism Log/a.md", "Prism Log/b.md", "Prism Log"), false);
  // moved in
  // 移入
  assert.equal(movedOutOfScope("外部.md", "Prism Log/外部.md", "Prism Log"), false);
  assert.equal(movedOutOfScope("别的/x.md", "别的/y.md", "Prism Log"), false);
  // the whole scope renamed: the caller first converts via scopeAfterRename → judged "not moved out" against the new scope
  // 整个作用域被改名：调用方先 scopeAfterRename 换算 → 以新作用域判定为"未移出"
  const next = scopeAfterRename("Prism Log", "NOTES", "Prism Log");
  assert.ok(next);
  assert.equal(movedOutOfScope("Prism Log", "NOTES", next!), false);
});

// Fixture uses week-note file paths in and around the scope; assertions target top-level name matching.
// 夹具用作用域内外的周记文件路径，断言目标是仅顶层命名命中。
test("match only top-level YYYYMMDD-YYYYMMDD.md week notes in the scope, ignoring subdirectories, legacy naming, and neighbors", () => {
  assert.equal(matchWeekNotePath("Prism Log/20261109-20261115.md", "Prism Log"), "20261109-20261115");
  assert.equal(matchWeekNotePath("笔记/PL/20261228-20270103.md", "笔记/PL"), "20261228-20270103");
  // not top-level
  // 非顶层
  assert.equal(matchWeekNotePath("Prism Log/sub/20261109-20261115.md", "Prism Log"), null);
  // legacy naming not read
  // 旧命名不读取
  assert.equal(matchWeekNotePath("Prism Log/2026-W44.md", "Prism Log"), null);
  assert.equal(matchWeekNotePath("Prism Log/台账.md", "Prism Log"), null);
  assert.equal(matchWeekNotePath("Prism Log2/20261109-20261115.md", "Prism Log"), null);
  assert.equal(matchWeekNotePath("其他/20261109-20261115.md", "Prism Log"), null);
});

// ---------- Hardening: empty ledger / parent-only items / four-level nesting limit / same-parent duplicates / bad-date matrix ----------
// ---------- 加固补强：空台账 / 只父无子 / 四级极限 / 同父重名 / 坏日期矩阵 ----------

test("empty ledger/journal parse to zero items; batch governance no-ops; reorder without a table errors", () => {
  // empty file
  // 空文件
  assert.deepEqual(parseLedger("f", ""), []);
  // whitespace only
  // 纯空白
  assert.deepEqual(parseLedger("f", "   \n\t"), []);
  const headerOnly = [LEDGER_HEADER, LEDGER_ALIGN];
  // table with no data rows
  // 有表无数据行
  assert.deepEqual(parseLedger("f", headerOnly.join("\n")), []);
  assert.deepEqual(resolveLedger([]), []);
  assert.deepEqual(aggregateReport([], [], MON, MON + 6), []);
  assert.equal(countRoleHits([], "架构"), 0);
  assert.deepEqual(buildWorkRecords([]), new Map());
  assert.deepEqual(mergeLedgerJournal([], [], MON), []);
  assert.equal(parseJournalWeek("f", "20261109-20261115", MON, "").length, 0);
  // batch governance: table without data rows / no table at all → zero hits, bytes as-is
  // 批量治理：有表无数据 / 连表都没有 → 零命中、字节原样
  const r = batchRemoveRole(headerOnly, "架构");
  assert.equal(r.hits, 0);
  assert.deepEqual(r.lines, headerOnly);
  const noTable = ["# 台账", "", "自由文字，还没有表格"];
  const rb = batchRemoveRole(noTable, "架构");
  assert.equal(rb.hits, 0);
  assert.deepEqual(rb.lines, noTable);
  assert.match(reorderLedgerRows(noTable, []).error!, /没有工作项表格/);
});

// Fixture uses Chinese ledger rows and a Chinese journal day; assertions target inheritance defaults, gantt depth, and rename scope.
// 夹具用中文台账行与中文周记日，断言目标是继承缺省、甘特深度与改名范围。
test("handle top-level items without descendants: default inheritance, zero gantt depth, one-line rename", () => {
  const body = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "甲", "", "", "", "", ""),
    ledRow("2", "乙", "P1", "架构", "需求型", "", "2026-11-20"),
  ].join("\n");
  const items = parseLedger("Prism Log/台账.md", body);
  assert.ok(items.every((i) => i.parentPath.length === 0 && i.level === 1));
  const resolved = resolveLedger(items);
  // no inheritance chain and no declaration → default project/roles; type is optional (no default) → empty string
  // 无继承链亦无声明 → 项目/角色取缺省；类型可选（无缺省）→ 空串
  assert.equal(resolved[0].project, "未分类");
  assert.deepEqual(resolved[0].roles, []);
  assert.equal(resolved[0].type, "");
  // gantt rows = exactly one per parent item, depth 0; records follow the journal, plan dates taken from the item itself
  // 甘特行 = 每个父项恰好一行，depth 0；记录跟周记走、计划日期只认本项
  const keys = new Set(items.map((i) => pathKey(i.parentPath.concat(i.title))));
  const journalBody = ["## 20261109（星期一）", "### 甲", "- 推进"].join("\n");
  const days = parseJournalWeek("f", "20261109-20261115", MON, journalBody, keys);
  const rows = mergeLedgerJournal(items, days, MON);
  assert.deepEqual(
    rows.map((r) => [r.title, r.depth, r.status]),
    [
      ["甲", 0, "进行中"],
      ["乙", 0, "未开始"],
    ],
  );
  assert.deepEqual(rows[0].touchDays, [MON]);
  assert.equal(rows[0].planEnd, undefined);
  assert.equal(rows[1].planEnd, "2026-11-20");
  assert.deepEqual(rows[1].roles, ["架构"]);
  // rename with no descendants: ledger line count unchanged with one line touched; journal touches only the target heading line
  // 改名无后代：台账行数不变只动一行、周记只动目标标题行
  const lines = body.split("\n");
  const r = upsertLedgerItem(lines, [], "甲", items[0].fields, "甲改");
  assert.equal(r.lines.length, lines.length);
  assert.equal(r.lines[2], ledRow("1", "甲改", "", "", "", "", ""));
  assert.equal(r.lines[3], lines[3]);
  const rj = renameTitleInJournal(journalBody, [], "甲", "甲改");
  assert.equal(rj.count, 1);
  assert.equal(rj.body.split("\n")[1], "### 甲改");
});

// Fixture uses deep Chinese heading chains and outline numbers; assertions target nesting limits and parent-chain integrity.
// 夹具用深层中文标题链与层级编号，断言目标是嵌套极限与父链完整性。
test("parse the full journal ### to ###### chain, keep ####### as prose, and reject five/six-segment outline numbers", () => {
  const body = [
    "## 20261109（星期一）",
    "### L1",
    "- 一",
    "#### L2",
    "- 二",
    "##### L3",
    "- 三",
    "###### L4",
    "- 四",
    "####### 五级不是标题",
  ].join("\n");
  const days = parseJournalWeek("f", "20261109-20261115", MON, body, new Set());
  const l4 = days[0].items[0].children[0].children[0].children[0];
  assert.equal(l4.title, "L4");
  // ###### = the fourth level caps it
  // ###### = 四级封顶
  assert.equal(l4.level, 4);
  assert.deepEqual(l4.path, ["L1", "L2", "L3", "L4"]);
  assert.deepEqual(l4.content, ["四"]);
  // seven hashes match no heading → prose
  // 七井不匹配标题 → 随笔
  assert.deepEqual(days[0].prose, ["####### 五级不是标题"]);
  // only the four nodes L1–L4
  // 只有 L1~L4 四个节点
  assert.equal(collectLogRefs(days).length, 4);
  // ledger: full four-level chain + fifth/sixth-segment numbers (invalid, reported); the following fourth-level item still hangs under C
  // 台账：四级满链 + 五/六段编号（非法、报告），后随四级项照常挂 C
  const ledgerBody = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "A", "", "", "", "", ""),
    ledRow("1.1", "B", "", "", "", "", ""),
    ledRow("1.1.1", "C", "", "", "", "", ""),
    ledRow("1.1.1.1", "D", "", "", "", "", ""),
    ledRow("1.1.1.1.1", "太深", "", "", "", "", ""),
    ledRow("1.1.1.1.1.1", "更深", "", "", "", "", ""),
    ledRow("1.1.1.2", "D二", "", "", "", "", ""),
  ].join("\n");
  const detailed = parseLedgerDetailed("Prism Log/台账.md", ledgerBody);
  assert.deepEqual(
    detailed.items.map((i) => `${i.title}@${i.parentPath.join("/")}`),
    // 太深/更深 are invalid; D二 still hangs under C
    // 太深/更深非法，D二仍挂 C
    ["A@", "B@A", "C@A/B", "D@A/B/C", "D二@A/B/C"],
  );
  assert.equal(detailed.issues.filter((i) => i.code === "outlineInvalid").length, 2);
});

// Fixture uses duplicate same-name rows under one parent; assertions target the strict no-op policy.
// 夹具用同父重名行，断言目标是严格 no-op 策略。
test("same-parent duplicate titles block batch role governance (no-op)", () => {
  const lines = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "父", "", "架构", "", "", ""),
    ledRow("1.1", "同名", "", "架构,安全", "", "", ""),
    ledRow("1.2", "同名", "", "架构", "", "", ""),
  ];
  const detailed = parseLedgerDetailed("f", lines.join("\n"));
  assert.equal(detailed.items.length, 3);
  assert.ok(detailed.issues.some((i) => i.code === "titleDuplicate"));
  const r = batchRemoveRole(lines, "架构");
  assert.equal(r.hits, 0);
  assert.deepEqual(r.lines, lines);
});

// Fixture uses a matrix of invalid and valid date strings in a Chinese ledger table; assertions target date tolerance and cell preservation.
// 夹具用中文台账表格里的非法/合法日期串矩阵，断言目标是日期容错与单元格保留。
test("treat invalid ledger plan dates as missing and keep cells verbatim on unrelated saves; resolve nonexistent days to null", () => {
  const bads = [
    // month 13
    // 月 13
    "2026-13-01",
    // month 0
    // 月 0
    "2026-00-10",
    // day 0
    // 日 0
    "2026-11-00",
    // November has only 30 days
    // 11 月只有 30 天
    "2026-11-31",
    // Feb 29 in a common year
    // 平年 2 月 29
    "2026-02-29",
    // Feb 29 in a common year (another year)
    // 平年 2 月 29（另一年）
    "2023-02-29",
    // not zero-padded
    // 未补零
    "2026-2-03",
    // not zero-padded
    // 未补零
    "2026-11-3",
    // slash form (not recognized in ledger cells)
    // 斜杠式（台账单元格不认）
    "2026/11/09",
    // compact form (not recognized in ledger cells)
    // 紧凑式（台账单元格不认）
    "20261109",
    "abcd-ef-gh",
    "2026-11-4x",
  ];
  // leap day legal
  // 闰日合法
  const rights = ["2024-02-29", "2026-11-09"];
  for (const v of [...bads, ...rights]) {
    const lines = [LEDGER_HEADER, LEDGER_ALIGN, ledRow("1", "项", "P", "", "", v, "")];
    const it = parseLedger("f", lines.join("\n"))[0];
    const ok = rights.includes(v);
    assert.equal(it.fields.planStartDay !== undefined, ok, `坏日期矩阵 ${v}`);
    if (ok) assert.equal(dayToString(it.fields.planStartDay!), v);
    // bad value stays in its cell (no silent sanitizing)
    // 坏值留在单元格（不静默清洗）
    assert.ok(lines[2].includes(v), `单元格原文被改: ${v}`);
    // unrelated save (project only) does not touch the date cell — write-back is targeted
    // 无关保存（只改项目）不动日期单元格——写回定点
    const r = upsertLedgerItem(lines, [], "项", { ...it.fields, project: "Q" });
    assert.equal(r.lines[2], `| 1 | 项 | Q |  |  | ${v} |  |`, `无关保存清洗了 ${v}`);
  }
  // day-heading-side matrix: resolveDayHeading applies the same calendar validation
  // 日标题侧矩阵：resolveDayHeading 同一套日历校验
  assert.equal(resolveDayHeading(MON, "11-31"), null);
  assert.equal(resolveDayHeading(MON, "20261131"), null);
  assert.equal(resolveDayHeading(MON, "13-01"), null);
  assert.equal(resolveDayHeading(MON, "20261301"), null);
  assert.equal(resolveDayHeading(MON, "00-10"), null);
});

// ---------- Hardening: 配置.md and ledger interleaved hand edits ----------
// ---------- 加固补强：配置.md 与台账交错手改 ----------

// Fixture simulates alternating plugin and hand edits on Chinese config and ledger documents; assertions target hand-edit preservation.
// 夹具模拟中文配置与台账文档上插件/手改交错，断言目标是手改内容保留。
test("preserve hand-edited comments, blank lines, and unknown columns across vocabulary and batch-governance write-backs", () => {
  // step 1 (plugin): rename 架构 → 质量 in the vocabulary
  // 第 1 步（插件）：词表改名 架构 → 质量
  let config = [
    "# 配置",
    "",
    "## 角色",
    "",
    "| 名称 | 说明 |",
    "|---|---|",
    "| 架构 | 方案 |",
    "| 安全 | 岗位 |",
  ];
  config = renameRoleInConfig(config, "架构", "质量").lines;
  assert.deepEqual(parseConfigRoles(config.join("\n")), [
    { name: "质量", desc: "方案" },
    { name: "安全", desc: "岗位" },
  ]);
  // step 2 (hand edit): the user adds a comment line to the vocabulary, inserts the unknown column 附加, and fills each cell
  // 第 2 步（手改）：用户给词表加注释行、插未知列「附加」并补齐各单元格
  config = [
    "# 配置",
    "",
    "## 角色",
    "<!-- 手改注释 -->",
    "| 名称 | 附加 | 说明 |",
    "|---|---|---|",
    "| 质量 | z | 方案 |",
    "| 安全 | y | 岗位 |",
  ];
  // step 3 (plugin): desc update touches only the desc cell — comment line / unknown column / other rows byte-identical
  // 第 3 步（插件）：改说明只动说明单元格——注释/未知列/其余行逐字节保留
  const descOut = updateRoleDesc(config, "质量", "主力岗");
  assert.deepEqual(descOut.filter((_, i) => i !== 6), config.filter((_, i) => i !== 6));
  assert.equal(descOut[6], "| 质量 | z | 主力岗 |");
  assert.deepEqual(parseConfigRoles(descOut.join("\n")), [
    { name: "质量", desc: "主力岗" },
    { name: "安全", desc: "岗位" },
  ]);
  // step 4 (hand edit): the ledger gets a blank line, a comment line, the unknown column 备注, and filled values
  // 第 4 步（手改）：台账插空行、注释行、未知列「备注」并填值
  let ledger = [
    "| 层级编号 | 工作项 | 项目 | 角色 | 类型 | 计划开始 | 计划结束 | 备注 |",
    "|---|---|---|---|---|---|---|---|",
    "| 1 | 甲 |  | 架构,安全 |  |  |  | 手写备注 |",
    "",
    "    <!-- 手改注释 -->",
    "| 2 | 乙 |  | 架构 |  |  |  |  |",
  ];
  // step 5 (plugin): ledger-side batch rename coupled with the vocabulary — transparent lines and unknown columns verbatim, only role cells touched
  // 第 5 步（插件）：台账侧批量改名与词表联动——透明行与未知列原样、只动角色单元格
  const r = batchRenameRole(ledger, "架构", "质量");
  assert.equal(r.hits, 2);
  assert.equal(r.merged, false);
  assert.deepEqual(r.lines, [
    "| 层级编号 | 工作项 | 项目 | 角色 | 类型 | 计划开始 | 计划结束 | 备注 |",
    "|---|---|---|---|---|---|---|---|",
    "| 1 | 甲 |  | 质量,安全 |  |  |  | 手写备注 |",
    "",
    "    <!-- 手改注释 -->",
    "| 2 | 乙 |  | 质量 |  |  |  |  |",
  ]);
  // both files converge: the vocabulary holds 质量 and 架构 hits zero in ledger references
  // 两文件终态一致：词表里是 质量，台账引用里架构清零
  const after = parseLedger("f", r.lines.join("\n"));
  assert.equal(countRoleHits(after, "架构"), 0);
  assert.equal(countRoleHits(after, "质量"), 2);
  // Item 甲 still declares "安全" directly, untouched by governance
  // 甲仍直接声明"安全"，不受治理波及
  assert.equal(countRoleHits(after, "安全"), 1);
  assert.deepEqual(parseConfigRoles(descOut.join("\n")).map((x) => x.name), ["质量", "安全"]);
});

// ---------- Hardening: invariants (deterministic closed loops) ----------
// ---------- 加固补强：不变量（确定性闭环） ----------

// Fixture uses a small Chinese config document; assertions target surgical line counts and closed-loop byte identity.
// 夹具用小型中文配置文档，断言目标是外科行数与闭环字节恒等。
test("run the full vocabulary lifecycle (add, desc update, rename, remove) as byte-exact surgery that closes back to the original", () => {
  const base = [
    "# 配置",
    "",
    "## 角色",
    "",
    "| 名称 | 说明 |",
    "|---|---|",
    "| 架构 | 方案 |",
  ];
  const l1 = addRole(base, "质量", "新岗位");
  // exactly one row added
  // 只增一行
  assert.equal(l1.length, base.length + 1);
  const l2 = updateRoleDesc(l1, "质量", "新说明");
  // line count unchanged
  // 行数不变
  assert.equal(l2.length, l1.length);
  const rn = renameRoleInConfig(l2, "质量", "提示词工程");
  assert.equal(rn.merged, false);
  // only cells swapped
  // 只换单元格
  assert.equal(rn.lines.length, l2.length);
  // mid-state read-back: rename keeps the desc
  // 中间态回读：改名保留说明
  assert.deepEqual(parseConfigRoles(rn.lines.join("\n")), [
    { name: "架构", desc: "方案" },
    { name: "提示词工程", desc: "新说明" },
  ]);
  const l4 = removeRole(rn.lines, "提示词工程");
  // closed loop: zero byte change except the added row; after removal identical to the initial bytes
  // 闭环：除新增行外零字节变化，删除后与初始逐字节相同
  assert.deepEqual(l4, base);
  // idempotent second pass = fixed point
  // 幂等二连 = 定点
  assert.deepEqual(removeRole(l4, "提示词工程"), l4);
  assert.deepEqual(updateRoleDesc(l2, "质量", "新说明"), l2);
  // from === to: returned as-is
  // from === to 原样
  assert.deepEqual(renameRoleInConfig(l2, "质量", "质量").lines, l2);
});

// Fixture uses a Chinese ledger table with bad cells, unknown-column shapes, a missing trailing pipe, and an escaped pipe; assertions target whole-document byte fixed points.
// 夹具用带坏单元格/未知列形/缺尾管道/转义竖线的中文台账表格，断言目标是全文档逐字节定点。
test("write parsed values back verbatim as a whole-document byte fixed point, preserving bad cells, unknown columns, missing pipes, and escaped pipes", () => {
  const lines = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "甲", "P", "架构,安全", "需求型", "2026-13-40", "2026-11-20"),
    // escaped-pipe title
    // 转义竖线标题
    "| 2 | 乙\\|b |  | 安全 |  |  |  |",
    // row shorter than the header (hand-edited degraded state)
    // 行比表头短（手改退化态）
    "| 3 | 丙 | Q |",
    "<!-- 注释 -->",
    "",
    "- 保留区：表格外的手写备注",
  ];
  const items = parseLedger("f", lines.join("\n"));
  assert.equal(items.length, 3);
  let out = lines;
  for (const it of items) {
    // parsed values written back
    // 原值写回
    out = upsertLedgerItem(out, it.parentPath, it.title, it.fields).lines;
  }
  // fixed point: no cell was "normalized"
  // 定点：没有任何单元格被"规范化"
  assert.deepEqual(out, lines);
  // bad date verbatim
  // 坏日期原样
  assert.ok(out[2].includes("2026-13-40"));
  // reverse: changing one value touches only its cell; everything else stays byte-identical
  // 反向：改一个值只动对应单元格，其余仍逐字节保留
  const r = upsertLedgerItem(lines, [], "丙", { roles: [], project: "Q2" });
  assert.equal(r.lines[4], "| 3 | 丙 | Q2 |");
  assert.equal(r.lines[2], lines[2]);
  // comment lines / blank lines / preservation zone untouched
  // 注释/空行/保留区不动
  assert.deepEqual(r.lines.slice(5), lines.slice(5));
});

// ---------- Journal maintenance pass edge cases (shell cleanup + sorting + insertion) ----------
// ---------- 周记维护 pass 的边界（清壳 + 排序 + 插位） ----------

// Fixture uses a minimal Chinese journal; assertions target conservative no-op behavior.
// 夹具用最小中文周记，断言目标是保守不清的空操作。
test("clear nothing conservatively on invalid today, empty files, or missing day sections", () => {
  const lines = [weekNoteHeader(MON), "", "## 20261109（星期一）", "### 壳"];
  assert.deepEqual(findBareShells(lines, MON, "abc"), { ranges: [], shellCount: 0 });
  // bad date
  // 坏日期
  assert.deepEqual(findBareShells(lines, MON, "20261340"), { ranges: [], shellCount: 0 });
  assert.deepEqual(findBareShells([], MON, "20261111"), { ranges: [], shellCount: 0 });
  assert.deepEqual(findBareShells([weekNoteHeader(MON), "自由文字"], MON, "20261111"), {
    ranges: [],
    shellCount: 0,
  });
});

// Fixture uses a one-shell Chinese journal; assertions target the exemption window.
// 夹具用单壳中文周记，断言目标是豁免窗口。
test("exempt every section when today precedes all day sections", () => {
  const lines = [weekNoteHeader(MON), "", "## 20261109（星期一）", "### 壳"];
  assert.deepEqual(findBareShells(lines, MON, "20261101"), { ranges: [], shellCount: 0 });
});

// Fixture uses a Chinese journal where a shell owns a blank line; assertions target branch deletion scope.
// 夹具用壳名下带空行的中文周记，断言目标是随枝删除范围。
test("delete blank lines under removed shells along with the branch, leaving no orphan blanks", () => {
  const lines = [
    // Line 0
    // 0
    weekNoteHeader(MON),
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 壳",
    // Line 4: blank line under the shell (stack open → removed with the branch)
    // 4 壳名下空行（栈开 → 随枝）
    "",
    // Line 5
    // 5
    "### 存活",
    // Line 6
    // 6
    "- 内容",
  ];
  const r = findBareShells(lines, MON, "20261111");
  assert.deepEqual(r.ranges, [{ start: 3, end: 5 }]);
  assert.deepEqual(applyShellCleanup(lines, r.ranges).lines, [
    weekNoteHeader(MON),
    "",
    "## 20261109（星期一）",
    "### 存活",
    "- 内容",
  ]);
});

// Fixture uses a Chinese journal with CRLF endings; assertions target byte identity including \r\n.
// 夹具用 CRLF 行尾的中文周记，断言目标是含 \r\n 的逐字节恒等。
test("keep CRLF input byte-identical when nothing changes, with zero line-ending normalization", () => {
  const body = [
    weekNoteHeader(MON),
    "",
    "## 20261109（星期一）",
    "### 甲",
    "- 甲内容",
  ].join("\r\n");
  const r = maintenancePass(body, MON, "20261111", [pathKey(["甲"])]);
  assert.equal(r.changed, false);
  // byte-identical (including \r\n)
  // 逐字节（含 \r\n）恒等
  assert.equal(r.text, body);
});

// Fixture uses a Chinese journal with a duplicated day section; assertions target first-section-only sorting.
// 夹具用同日出现两个小节的中文周记，断言目标是只排第一个小节。
test("sort only the first section when the same day appears twice, matching upsertDayEntry targeting", () => {
  const lines = [
    // Line 0
    // 0
    weekNoteHeader(MON),
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 乙",
    "- 乙1",
    // Line 5
    // 5
    "### 甲",
    "- 甲1",
    // Line 7: second section of the same day
    // 7 同日第二个小节
    "## 20261109（星期一）",
    // Line 8
    // 8
    "### 乙",
    "- 乙2",
    // Line 10
    // 10
    "### 甲",
    "- 甲2",
  ];
  const order = [pathKey(["甲"]), pathKey(["乙"])];
  const r = sortDaySection(lines, MON, parseDay("2026-11-09"), order);
  assert.equal(r.changed, true);
  // first section sorted
  // 第一个小节已排序
  assert.deepEqual(r.lines.slice(3, 6), ["### 甲", "- 甲1", "### 乙"]);
  // second section untouched
  // 第二个小节不动
  assert.deepEqual(r.lines.slice(8), ["### 乙", "- 乙2", "### 甲", "- 甲2"]);
});

// Fixture uses a Chinese journal with a non-day ## section interleaved; assertions target zero changes under it.
// 夹具用夹有非日 ## 小节的中文周记，断言目标是其名下内容零改动。
test("leave a non-day `##` section and its content untouched inside the maintenance pass", () => {
  const lines = [
    // Line 0
    // 0
    weekNoteHeader(MON),
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 乙",
    "- 乙",
    // Line 5
    // 5
    "### 甲",
    "- 甲",
    // Line 7: no date parsed → belongs to no day
    // 7 解析不出日期 → 不属于任何日
    "## 备注小节",
    // Line 8: outside day context, not collected (same rule as the parser)
    // 第 8 行：在日上下文之外，不收集（与 parser 同规则）
    "### 野生标题",
    "- 野生内容",
    // Line 10
    // 10
    "## 20261110（星期二）",
    // Line 11: today → exempt
    // 11 当日 → 豁免
    "### 壳",
  ];
  const order = [pathKey(["甲"]), pathKey(["乙"])];
  const r = maintenancePass(lines.join("\n"), MON, "20261110", order);
  assert.equal(r.cleaned, false);
  assert.equal(r.sorted, true);
  // sorting applied
  // 排序生效
  assert.deepEqual(r.text.split("\n").slice(3, 6), ["### 甲", "- 甲", "### 乙"]);
  assert.deepEqual(r.text.split("\n").slice(7, 10), [
    "## 备注小节",
    "### 野生标题",
    "- 野生内容",
  // non-day section zero changes
  // 非日小节零改动
  ]);
  // today exempt
  // 当日豁免
  assert.ok(r.text.includes("### 壳"));
});

// Fixture uses a minimal Chinese journal; assertions target no-op returns.
// 夹具用最小中文周记，断言目标是空操作返回。
test("return the original lines when the target day is missing or the ledger order is empty (changed=false)", () => {
  const lines = [weekNoteHeader(MON), "", "## 20261109（星期一）", "### 甲", "- x"];
  assert.deepEqual(sortDaySection(lines, MON, parseDay("2026-11-15"), [pathKey(["甲"])]), {
    lines,
    changed: false,
  });
  assert.deepEqual(sortDaySection(lines, MON, parseDay("2026-11-09"), []), {
    lines,
    changed: false,
  });
});

// Fixture uses a Chinese journal with headings outside day context; assertions target collection boundaries (parser-consistent).
// 夹具用带日出上下文标题的中文周记，断言目标是收集边界（与 parser 同口径）。
test("skip headings before the first day heading and after invalid ## sections (parser-consistent)", () => {
  const lines = [
    // Line 0
    // 0
    weekNoteHeader(MON),
    // Line 1: before the first day heading → not collected
    // 1 首个日标题前 → 不收集
    "### 游离标题",
    "- 游离内容",
    // Line 3: invalid ## → outside day context
    // 3 非法 ## → 出日上下文
    "## 备注小节",
    "### 也不收集",
    "",
    // Line 6
    // 6
    "## 20261109（星期一）",
    "### 收集项",
    "- x",
  ];
  const secs = scanJournalDaySections(lines, MON);
  assert.equal(secs.length, 1);
  assert.equal(secs[0].dayLine, 6);
  assert.equal(secs[0].dayEnd, 9);
  assert.equal(secs[0].blocks.length, 1);
  assert.deepEqual(secs[0].blocks[0].path, ["收集项"]);
});

// Fixture uses a Chinese journal with skip-level mixed heading runs; assertions target run-local reordering and structure conservation.
// 夹具用越级混排的中文周记，断言目标是游程内重排与结构守恒。
test("reorder same-level groups only within level runs, keeping the parent-chain structure intact across skip-level mixes", () => {
  const lines = [
    // Line 0
    // 0
    weekNoteHeader(MON),
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 父",
    // Line 4: level 3 (skip-level)
    // 4 level 3（越级）
    "##### 甲1",
    "- 甲1内容",
    // Line 6: level 3 — same level as 甲1 (pops the same-level group)
    // 6 level 3 —— 甲1 的同级（弹出同级）
    "##### 甲2",
    "- 甲2内容",
    // Line 8: level 2 — pops 甲2, also a child of "父"
    // 8 level 2 —— 弹出甲2，同为"父"的孩子
    "#### 乙1",
    "- 乙1内容",
    // Line 10: level 2
    // 10 level 2
    "#### 乙2",
    "- 乙2内容",
  ];
  // same-level group level sequence [3,3,2,2] (non-increasing); the ledger order requires each of the two runs to flip internally
  // 同级组级别序列 [3,3,2,2]（非递增）；台账序要求两个游程内部各自翻转
  const order = [
    pathKey(["父"]),
    pathKey(["父", "甲2"]),
    pathKey(["父", "甲1"]),
    pathKey(["父", "乙2"]),
    pathKey(["父", "乙1"]),
  ];
  const r = sortDaySection(lines, MON, parseDay("2026-11-09"), order);
  assert.equal(r.changed, true);
  assert.deepEqual(r.lines.slice(3), [
    "### 父",
    "##### 甲2",
    "- 甲2内容",
    "##### 甲1",
    "- 甲1内容",
    // relative order within the run untouched (cross-run moves would change the parse tree)
    // 游程相对顺序不动（跨游程搬移会改变解析树）
    "#### 乙2",
    "- 乙2内容",
    "#### 乙1",
    "- 乙1内容",
  ]);
  // re-parse after reorder: the four blocks are still direct children of "父" (parent-chain structure unchanged)
  // 重排后解析：四个块仍是"父"的直接孩子（父链结构不变）
  const days = parseJournalWeek("f", weekFileName(MON), MON, r.lines.join("\n"), new Set(order));
  assert.deepEqual(
    days[0].items[0].children.map((c) => c.title),
    ["甲2", "甲1", "乙2", "乙1"],
  );
});

// Fixture uses a Chinese journal with a skip-level child before a shallower sibling; assertions target structure-conserving rejection.
// 夹具用越级子项先于更浅同级的中文周记，断言目标是结构守恒拒绝。
test("reject cross-run reorder demands to conserve structure, never nesting deeper headings under shallower ones", () => {
  const lines = [
    weekNoteHeader(MON),
    "",
    "## 20261109（星期一）",
    // level 1
    // level 1
    "### 父",
    // level 3 (skip-level, child of 父)
    // level 3（越级，父的孩子）
    "##### 深子",
    "- 深",
    // level 2 (pops 深子, child of 父) — same-level group levels [3,2]
    // level 2（弹出深子，父的孩子）——同级组级别 [3,2]
    "#### 浅子",
    "- 浅",
  ];
  // the ledger order wants 浅子 first — a cross-run move would nest 深子 under 浅子 (structural break) → rejected, original order kept
  // 台账序希望浅子在前——跨游程搬移会让深子嵌进浅子（结构破坏）→ 拒绝，保持原序
  const order = [pathKey(["父"]), pathKey(["父", "浅子"]), pathKey(["父", "深子"])];
  const r = sortDaySection(lines, MON, parseDay("2026-11-09"), order);
  assert.equal(r.changed, false);
  assert.deepEqual(r.lines, lines);
});

test("upsertDayEntry + ledgerOrder boundary: tolerant day-heading variant `## 周五` reused unchanged, insertion position applied as usual", () => {
  const base = [weekNoteHeader(MON), "", "## 周五", "### 乙", "- 乙"];
  const order = [pathKey(["甲"]), pathKey(["乙"])];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-13"), ["甲"], order);
  // read-only, not rewritten
  // 只读不改
  assert.equal(r.lines[2], "## 周五");
  // Item 甲 (ord 0) is inserted before 乙
  // 甲（ord 0）插到乙之前
  assert.deepEqual(r.lines.slice(3), ["### 甲", "### 乙", "- 乙"]);
  assert.equal(r.cursorLine, 3);
  assert.equal(r.cursorCh, "### 甲".length);
});

// Fixture uses a Chinese journal with a deeper sub-block between siblings; assertions target same-level sibling positioning.
// 夹具用同级之间夹深层子块的中文周记，断言目标是同级兄弟定位。
test("exclude deeper headings and tolerant whitespace from same-level sibling positioning", () => {
  const lines = [
    // Line 0
    // 0
    weekNoteHeader(MON),
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 甲",
    // Line 4: the deeper heading is not a same-level sibling
    // 4 深层标题不是同级兄弟
    "#### 深层子块",
    "- x",
    // Line 6
    // 6
    "### 乙",
  ];
  const order = [pathKey(["甲"]), pathKey(["新项"]), pathKey(["乙"])];
  // For 新项 (ord 1): the first same-level block later in ledger order = 乙 (deeper blocks do not join same-level comparison)
  // 新项（ord 1）→ 第一个台账序靠后的同级块 = 乙（深层子块不参与同级比较）
  assert.equal(computeInsertPosition(lines, MON, parseDay("2026-11-09"), [], "新项", order), 6);
});
