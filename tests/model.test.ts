import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_REMIND_LEAD_DAYS,
  REMIND_PRESETS,
  SHELL_EXEMPT_DAYS,
  addRole,
  aggregateReport,
  applyShellCleanup,
  attachWorkHours,
  batchRemoveRole,
  batchRenameRole,
  batchReplaceRole,
  buildReportText,
  buildWorkHours,
  buildWorkRecords,
  collectDueReminders,
  collectLogRefs,
  computeInsertPosition,
  countRoleHits,
  dayHourTotals,
  dayToString,
  deriveStatus,
  filterRemindedToday,
  findBareShells,
  findLedgerItem,
  findRoleHits,
  firstParagraphSummary,
  formatDayLabel,
  formatLedgerItem,
  insertContentLineAfter,
  isoWeekLabel,
  keepKeysHidingCompleted,
  maintenancePass,
  mergeLedgerJournal,
  monthRangeFromLabel,
  moveLedgerSubtree,
  normalizeRoles,
  parseConfigRoles,
  parseDay,
  parseDayHeadingText,
  parseJournalWeek,
  parseLedger,
  parseLedgerDetailed,
  parseRemindLeadDays,
  parseWeekFileName,
  parseWorkHours,
  pathKey,
  pruneRemindState,
  removeRole,
  remindLeadHit,
  remindLeadText,
  renameRoleInConfig,
  renameTitleInJournal,
  reorderLedgerRows,
  reparentSubtreeInJournal,
  resolveDayHeading,
  resolveLedger,
  scanJournalDaySections,
  sortDaySection,
  splitRoleNames,
  stripMarkerText,
  stripWikiLinks,
  updateRoleDesc,
  upsertDayEntry,
  upsertLedgerItem,
  weekFileName,
  weekNoteHeader,
  weekRangeFromLabel,
  weekStartDay,
  workHourLevel,
  type GanttRow,
  type RemindState,
} from "../src/model.ts";

// ---------- General utilities ----------
// ---------- 通用工具 ----------

test("arrays, delimited strings, dedup", () => {
  assert.deepEqual(normalizeRoles(["架构", " 安全 "]), ["架构", "安全"]);
  assert.deepEqual(normalizeRoles("架构,安全、质量"), ["架构", "安全", "质量"]);
  assert.deepEqual(normalizeRoles(undefined), []);
  assert.deepEqual(normalizeRoles(["架构", "架构"]), ["架构"]);
});

test("splitRoleNames: commas, enumeration commas and semicolons separate roles (zh and en alike); whitespace never does", () => {
  // every separator, zh and en mixed
  // 五种分隔符中英文混排
  assert.deepEqual(splitRoleNames("a,b，c、d;e；f"), ["a", "b", "c", "d", "e", "f"]);
  // spaces, tabs and non-breaking spaces stay inside the name
  // 半角空格、制表符、不换行空格都留在名字里
  assert.deepEqual(splitRoleNames("Security officer"), ["Security officer"]);
  assert.deepEqual(splitRoleNames("A B,C\u00A0D\tE"), ["A B", "C\u00A0D\tE"]);
  // padding around separators is dropped, empty items are dropped, duplicates are kept
  // 分隔符两侧空白去掉、空项去掉、重复项保留
  assert.deepEqual(splitRoleNames("  a , b ,, c  "), ["a", "b", "c"]);
  assert.deepEqual(splitRoleNames("a,a"), ["a", "a"]);
  // separators only / empty input
  // 只有分隔符 / 空输入
  assert.deepEqual(splitRoleNames(" , , "), []);
  assert.deepEqual(splitRoleNames(""), []);
});

// Fixture uses mixed zh/en role text; assertions target spaces staying inside role names.
// 夹具用中英混排的角色文本，断言目标是空格留在角色名内。
test("normalizeRoles: a space is part of the role name, never a separator", () => {
  assert.deepEqual(normalizeRoles("Security officer"), ["Security officer"]);
  assert.deepEqual(normalizeRoles("架构 安全"), ["架构 安全"]);
  assert.deepEqual(normalizeRoles("架构 Security officer,安全、质量"), [
    "架构 Security officer",
    "安全",
    "质量",
  ]);
  // whitespace around a separator is padding, not part of a name
  // 分隔符两侧的空白是内边距，不进角色名
  assert.deepEqual(normalizeRoles(" 架构 , 安全 "), ["架构", "安全"]);
  assert.deepEqual(normalizeRoles("Security officer\t,安全"), ["Security officer", "安全"]);
  // other separators and dedupe hold for spaced names too
  // 其余分隔符与去重对带空格的角色同样成立
  assert.deepEqual(normalizeRoles("Security officer；安全 officer;Security officer"), [
    "Security officer",
    "安全 officer",
  ]);
  // the array branch never splits: one element = one role
  // 数组分支不切分：一个元素 = 一个角色
  assert.deepEqual(
    normalizeRoles(["Security officer", " 架构 安全 ", "Security officer"]),
    ["Security officer", "架构 安全"],
  );
});

// ---------- Week/month utilities (basic form) ----------
// ---------- 周/月工具（基本式） ----------

// Pure week-label math on ISO date strings; no Chinese-shaped data under test.
// 纯周标签计算，ISO 日期串，不涉及中文形态数据。
test("compute ISO week labels in basic form: 2026W01 / 2026W46 / cross-year 2026W53 (Thursday anchor)", () => {
  assert.equal(isoWeekLabel(parseDay("2026-01-01")), "2026W01");
  assert.equal(isoWeekLabel(parseDay("2026-11-09")), "2026W46");
  // Thursday 2026-12-31
  // 周四 2026-12-31
  assert.equal(isoWeekLabel(parseDay("2026-12-28")), "2026W53");
  assert.equal(isoWeekLabel(parseDay("2027-01-02")), "2026W53");
});

// Pure week-range math on week labels; no Chinese-shaped data under test.
// 纯周区间计算，不涉及中文形态数据。
test("expand week ranges from labels: accept basic and extended forms; 2026W46 = 11-09~11-15", () => {
  const [s, e] = weekRangeFromLabel("2026W46")!;
  assert.equal(dayToString(s), "2026-11-09");
  assert.equal(dayToString(e), "2026-11-15");
  const [s2] = weekRangeFromLabel("2026-W46")!;
  assert.equal(dayToString(s2), "2026-11-09");
  const [s3, e3] = weekRangeFromLabel("2026W53")!;
  assert.equal(dayToString(s3), "2026-12-28");
  assert.equal(dayToString(e3), "2027-01-03");
  assert.equal(weekRangeFromLabel("bad"), null);
});

// Pure month-range math on month labels; no Chinese-shaped data under test.
// 纯月区间计算，不涉及中文形态数据。
test("compute month ranges from labels: 2026-11 = 11-01 to 11-30", () => {
  const [s, e] = monthRangeFromLabel("2026-11")!;
  assert.equal(dayToString(s), "2026-11-01");
  assert.equal(dayToString(e), "2026-11-30");
});

// Pure week-anchor math on ISO dates; no Chinese-shaped data under test.
// 纯周锚点计算，不涉及中文形态数据。
test("anchor weeks on Monday via weekStartDay", () => {
  assert.equal(dayToString(weekStartDay(parseDay("2026-11-06"))), "2026-11-02");
});

test("weekFileName / weekNoteHeader / parseWeekFileName（week file names, note headers, and file-name parsing）", () => {
  const mon = parseDay("2026-11-09");
  assert.equal(weekFileName(mon), "20261109-20261115");
  assert.equal(weekNoteHeader(mon), "# 20261109~20261115（2026W46）");
  assert.deepEqual(parseWeekFileName("20261109-20261115"), [mon, mon + 6]);
  // invalid date
  // 坏日期
  assert.equal(parseWeekFileName("20261301-20261307"), null);
  // legacy naming does not match
  // 旧命名不匹配
  assert.equal(parseWeekFileName("2026-W46"), null);
});

// ---------- Day headings ----------
// ---------- 日标题 ----------

test("standard and tolerant day-heading variants", () => {
  assert.deepEqual(parseDayHeadingText("20261111（星期三）"), { year: 2026, month: 11, day: 11 });
  assert.deepEqual(parseDayHeadingText("20261109"), { year: 2026, month: 11, day: 9 });
  assert.deepEqual(parseDayHeadingText("2026-11-09"), { year: 2026, month: 11, day: 9 });
  assert.deepEqual(parseDayHeadingText("11-09 周一"), { month: 11, day: 9 });
  assert.deepEqual(parseDayHeadingText("11/11"), { month: 11, day: 11 });
  assert.deepEqual(parseDayHeadingText("周三"), { weekday: 2 });
  assert.deepEqual(parseDayHeadingText("（星期日）"), { weekday: 6 });
  assert.equal(parseDayHeadingText("需求评审"), null);
  assert.equal(parseDayHeadingText("13-40"), null);
});

test("valid only within the week; bare weekday anchored to Monday; cross-year week", () => {
  const mon = parseDay("2026-11-09");
  assert.equal(resolveDayHeading(mon, "20261111（星期三）"), parseDay("2026-11-11"));
  assert.equal(resolveDayHeading(mon, "11/11"), parseDay("2026-11-11"));
  assert.equal(resolveDayHeading(mon, "周三"), parseDay("2026-11-11"));
  // next Monday → outside this week
  // 下周一 → 不属于本周
  assert.equal(resolveDayHeading(mon, "11-16"), null);
  assert.equal(resolveDayHeading(mon, "需求评审"), null);
  // 2026W53 = 2026-12-28 to 2027-01-03: writing 01-02 should resolve into 2027
  // 2026W53 = 2026-12-28 ~ 2027-01-03：写 01-02 应解析为 2027 年
  assert.equal(resolveDayHeading(parseDay("2026-12-28"), "01-02"), parseDay("2027-01-02"));
});

test("YYYYMMDD with Chinese weekday", () => {
  assert.equal(formatDayLabel(parseDay("2026-11-11")), "20261111（星期三）");
  assert.equal(formatDayLabel(parseDay("2026-11-15")), "20261115（星期日）");
});

// ---------- Ledger parsing (md-table storage: one row = one work item, hierarchy = outline-number column) ----------
// ---------- 台账解析（md 表格存储：一行 = 一个工作项，层级 = 层级编号列） ----------

const LEDGER_HEADER =
  "| 层级编号 | 工作项 | 项目 | 角色 | 类型 | 计划开始 | 计划结束 |";
const LEDGER_ALIGN = "|---|---|---|---|---|---|---|";
/**
 * Standard data row: outline = dotted level number; cols follow column order (project / roles / type / plan start / plan end)
 *
 * 标准数据行：outline = 点号层级编号；cols 按列序（项目/角色/类型/计划开始/计划结束）
 */
function ledRow(outline: string, title: string, ...cols: string[]): string {
  return `| ${outline} | ${title} | ${cols.join(" | ")} |`;
}

const LEDGER_BODY = [
  "# 台账",
  "",
  LEDGER_HEADER,
  LEDGER_ALIGN,
  ledRow("1", "Project Gamma", "项目A", "架构,安全", "需求型", "2026-10-27", "2026-11-20"),
  ledRow("2", "Project Alpha", "XXX", "审计,经理", "专项型", "2026-11-09", "2026-11-13"),
  ledRow("2.1", "工作流F", "", "审计", "", "", ""),
  ledRow("2.1.1", "Workstream D", "", "", "", "", "2026-11-10"),
  ledRow("2.2", "Workstream E", "", "经理", "", "", ""),
  ledRow("3", "Project Beta", "项目A", "", "专项型", "", "2026-11-30"),
  ledRow("4", "Workstream F", "", "", "", "", "2026-11-31"),
  "",
  "## 保留区",
  "",
  "表格放不下的未知键行与自由文字（人工维护；插件解析时跳过、写回时原样保留）。",
  "",
  "- Workstream F",
  "    - 状态: 瞎写",
  "    - 需求编号: REQ-777",
  "    - 进度: abc",
].join("\n");

function ledgerItems() {
  return parseLedger("Prism Log/台账.md", LEDGER_BODY);
}

test("outline-number levels, parent paths, fields, line numbers", () => {
  const items = ledgerItems();
  assert.equal(items.length, 7);
  const root = items[0];
  assert.equal(root.title, "Project Gamma");
  assert.equal(root.level, 1);
  assert.deepEqual(root.parentPath, []);
  // first data row after the header + alignment rows
  // 表头+对齐行之后的第一条数据行
  assert.equal(root.line, 4);
  assert.equal(root.fields.project, "项目A");
  assert.deepEqual(root.fields.roles, ["架构", "安全"]);
  assert.equal(root.fields.planStartDay, parseDay("2026-10-27"));
  assert.equal(root.fields.planEndDay, parseDay("2026-11-20"));

  const gen2 = items.find((i) => i.title === "工作流F")!;
  // outline 2.1 = level 2
  // 层级编号 2.1 = 二级
  assert.equal(gen2.level, 2);
  assert.deepEqual(gen2.parentPath, ["Project Alpha"]);
  assert.equal(gen2.fields.roles.join(","), "审计");
  // empty cell = undeclared
  // 空单元格 = 未声明
  assert.equal(gen2.fields.project, undefined);

  const gen3 = items.find((i) => i.title === "Workstream D")!;
  // outline 2.1.1 = level 3
  // 层级编号 2.1.1 = 三级
  assert.equal(gen3.level, 3);
  assert.deepEqual(gen3.parentPath, ["Project Alpha", "工作流F"]);
  assert.equal(gen3.fields.planEndDay, parseDay("2026-11-10"));
});

// Fixture uses a Chinese ledger table; assertions target field tolerance and preservation-zone routing.
// 夹具用中文台账表格，断言目标是字段容错与保留区归属。
test("treat known-column bad dates as missing, keep cells verbatim, and route unknown-key rows to the preservation zone", () => {
  const bad = ledgerItems().find((i) => i.title === "Workstream F")!;
  // 2026-11-31 is invalid
  // 2026-11-31 非法
  assert.equal(bad.fields.planEndDay, undefined);
  // bad values stay in their table cells (write-back never sanitizes); unknown-key rows (status / requirement no. / progress) live in the preservation zone outside the table
  // 坏值就留在表格单元格里（写回不清洗）；未知键行（状态/需求编号/进度）在表格外的保留区
  assert.ok(LEDGER_BODY.split("\n")[10].includes("2026-11-31"));
  assert.ok(LEDGER_BODY.includes("- 状态: 瞎写"));
  assert.ok(LEDGER_BODY.includes("- 需求编号: REQ-777"));
});

test("empty-name rows form no work item; a five-segment outline is invalid and reported", () => {
  const body = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("", "", "空名称不算"),
    ledRow("1.1.1.1.1", "太深"),
    ledRow("1", "真项", "X"),
  ].join("\n");
  const detailed = parseLedgerDetailed("Prism Log/台账.md", body);
  assert.equal(detailed.items.length, 1);
  assert.equal(detailed.items[0].title, "真项");
  assert.equal(detailed.items[0].level, 1);
  assert.deepEqual(detailed.items[0].fields.project, "X");
  assert.ok(detailed.issues.some((i) => i.code === "outlineInvalid"));
});

test("inherit + override; plan dates not inherited", () => {
  const resolved = resolveLedger(ledgerItems());
  const byTitle = new Map(resolved.map((r) => [r.title, r]));
  const follow = byTitle.get("工作流F")!;
  // inherited from parent
  // 继承父项
  assert.equal(follow.project, "XXX");
  // overridden locally
  // 自己覆写
  assert.deepEqual(follow.roles, ["审计"]);
  // inherited from parent
  // 继承父项
  assert.equal(follow.type, "专项型");
  // not inherited
  // 不继承
  assert.equal(follow.planStartDay, undefined);
  // not inherited
  // 不继承
  assert.equal(follow.planEndDay, undefined);

  const personal = byTitle.get("Workstream E")!;
  assert.deepEqual(personal.roles, ["经理"]);
  assert.equal(personal.project, "XXX");

  const parent = byTitle.get("Project Alpha")!;
  // dual-hat: appears under both roles
  // 双帽两边都出现
  assert.deepEqual(parent.roles, ["审计", "经理"]);

  const gen3 = byTitle.get("Workstream D")!;
  assert.equal(gen3.project, "XXX");
  // from the nearest ancestor (工作流F)
  // 沿最近祖先（工作流F）
  assert.deepEqual(gen3.roles, ["审计"]);
  // only its own declared value counts
  // 只认自己声明的
  assert.equal(gen3.planEndDay, parseDay("2026-11-10"));

  const orphan = byTitle.get("Workstream F")!;
  // no inheritance chain → default project/roles; type is optional (no default) → empty string
  // 无继承链 → 项目/角色取缺省；类型可选（无缺省）→ 空串
  assert.equal(orphan.project, "未分类");
  assert.equal(orphan.type, "");
  assert.deepEqual(orphan.roles, []);

  const msg = byTitle.get("Project Beta")!;
  assert.equal(msg.type, "专项型");
  assert.deepEqual(msg.roles, []);
});

test("formatLedgerItem + parseLedger roundtrip（format → parse roundtrip）", () => {
  const row = formatLedgerItem("1.1", "工作流F", {
    project: "XXX",
    roles: ["安全"],
    planEndDay: parseDay("2026-11-10"),
  });
  assert.equal(row, "| 1.1 | 工作流F | XXX | 安全 |  |  | 2026-11-10 |");
  const parent = ledRow("1", "父项");
  const item = parseLedger(
    "Prism Log/台账.md",
    [LEDGER_HEADER, LEDGER_ALIGN, parent, row].join("\n"),
  )[1];
  assert.equal(item.title, "工作流F");
  assert.equal(item.level, 2);
  assert.deepEqual(item.parentPath, ["父项"]);
  assert.equal(item.fields.planEndDay, parseDay("2026-11-10"));
});

// Fixture uses a Chinese ledger table with zh and en spaced role names; assertions target the write → re-parse round trip.
// 夹具用中文台账表格与中英文带空格角色名，断言目标是写入 → 再解析的往返。
test("spaced role names survive the ledger round trip: written as one comma-joined cell, read back as the same roles", () => {
  const roles = ["Security officer", "架构 安全", "安全"];
  // formatLedgerItem writes the standard row (2.1 = one child level): one cell, names joined by commas, spaces kept
  // formatLedgerItem 写出标准行（2.1 = 一个子级）：一个单元格、名字以逗号相连、空格保留
  const row = formatLedgerItem("2.1", "工作流F", { roles });
  assert.equal(row, "| 2.1 | 工作流F |  | Security officer,架构 安全,安全 |  |  |  |");
  const parent = ledRow("2", "父项");
  const parsed = parseLedger(
    "Prism Log/台账.md",
    [LEDGER_HEADER, LEDGER_ALIGN, parent, row].join("\n"),
  )[1];
  assert.equal(parsed.level, 2);
  assert.deepEqual(parsed.fields.roles, roles);
  // upsertLedgerItem (the real write channel): create, then update
  // upsertLedgerItem（真实写入通道）：先新建、再更新
  const created = upsertLedgerItem(["# 台账", ""], [], "新项", { roles: [roles[0]] });
  assert.deepEqual(parseLedger("f", created.lines.join("\n"))[0].fields.roles, ["Security officer"]);
  const updated = upsertLedgerItem(created.lines, [], "新项", { roles });
  assert.equal(updated.lines[created.headingLine], "| 1 | 新项 |  | Security officer,架构 安全,安全 |  |  |  |");
  assert.deepEqual(parseLedger("f", updated.lines.join("\n"))[0].fields.roles, roles);
  // hit counting treats a spaced name as one whole role: no half of it matches on its own
  // 命中计数把带空格的名字当成一个完整角色：任何半个名字都不单独命中
  const items = parseLedger("f", updated.lines.join("\n"));
  assert.equal(countRoleHits(items, "Security officer"), 1);
  assert.equal(countRoleHits(items, "架构 安全"), 1);
  assert.equal(countRoleHits(items, "Security"), 0);
  assert.equal(countRoleHits(items, "officer"), 0);
  assert.equal(countRoleHits(items, "架构"), 0);
});

// Fixture uses Chinese ledger lines; assertions target the line indexes returned by lookup.
// 夹具用中文台账行，断言目标是定位返回的行号。
test("locate ledger items by parent path and title, unique within one parent", () => {
  const lines = LEDGER_BODY.split("\n");
  assert.equal(findLedgerItem(lines, [], "Project Alpha"), 5);
  assert.equal(findLedgerItem(lines, ["Project Alpha"], "工作流F"), 6);
  // wrong parent
  // 挂错父项
  assert.equal(findLedgerItem(lines, [], "工作流F"), -1);
  assert.equal(findLedgerItem(lines, ["Project Alpha", "工作流F"], "Workstream D"), 7);
});

test("create the table at EOF when absent; append new top-level rows at the table end", () => {
  const lines = ["# 台账", ""];
  const r = upsertLedgerItem(lines, [], "新项", { roles: [], project: "项目Z" });
  assert.equal(r.headingLine, 4);
  assert.deepEqual(r.lines, [
    "# 台账",
    "",
    LEDGER_HEADER,
    LEDGER_ALIGN,
    "| 1 | 新项 | 项目Z |  |  |  |  |",
  ]);

  const r2 = upsertLedgerItem(LEDGER_BODY.split("\n"), [], "尾部新项", { roles: [] });
  // after the last data row (Workstream F, line 10)
  // 最后一个数据行（Workstream F，行 10）之后
  assert.equal(r2.headingLine, 11);
  assert.equal(r2.lines[11], "| 5 | 尾部新项 |  |  |  |  |  |");
  // preservation zone shifted down byte-for-byte
  // 保留区逐字节后移
  assert.equal(r2.lines[12], "");
  assert.equal(r2.lines[13], "## 保留区");
});

// Fixture uses Chinese ledger rows; assertions target insert position and row conservation.
// 夹具用中文台账行，断言目标是插入位置与行守恒。
test("insert child items after the parent's descendants, keeping the table contiguous", () => {
  const r = upsertLedgerItem(LEDGER_BODY.split("\n"), ["Project Alpha"], "Workstream G", {
    roles: [],
    type: "专项型",
  });
  // inserted after the parent's last descendant (Workstream E, line 8) and before Project Beta
  // 插在父项最后一个后代（Workstream E，行 8）之后、Project Beta之前
  const at = findLedgerItem(r.lines, ["Project Alpha"], "Workstream G");
  assert.equal(at, 9);
  assert.equal(r.lines[9], "| 2.3 | Workstream G |  |  | 专项型 |  |  |");
  assert.equal(r.lines[10], ledRow("3", "Project Beta", "项目A", "", "专项型", "", "2026-11-30"));
});

// Fixture uses Chinese ledger rows; assertions target which cells change on update.
// 夹具用中文台账行，断言目标是更新时哪些单元格发生变化。
test("update only the changed cells: rename keeps the outline number, child paths follow the renamed parent", () => {
  const lines = LEDGER_BODY.split("\n");
  const r = upsertLedgerItem(
    lines,
    ["Project Alpha"],
    "工作流F",
    { roles: [], project: "XXX" },
    "示例跟进",
  );
  const at = findLedgerItem(r.lines, ["Project Alpha"], "示例跟进");
  assert.equal(at, 6);
  assert.equal(findLedgerItem(r.lines, ["Project Alpha"], "工作流F"), -1);
  // only three cells change (name / project / roles): project written, roles cleared, all other cells untouched
  // 只改名称/项目/角色三个单元格：项目写入、角色清空、其余单元格保持原样
  assert.equal(r.lines[6], "| 2.1 | 示例跟进 | XXX |  |  |  |  |");
  assert.equal(r.lines[5], ledRow("2", "Project Alpha", "XXX", "审计,经理", "专项型", "2026-11-09", "2026-11-13"));
  // child row Workstream D stays byte-identical; its parent chain follows the new parent name naturally
  // 子项Workstream D行字节不动，父链随新父名自然延续
  const childAt = findLedgerItem(r.lines, ["Project Alpha", "示例跟进"], "Workstream D");
  assert.equal(childAt, 7);
  assert.equal(r.lines[7], ledRow("2.1.1", "Workstream D", "", "", "", "", "2026-11-10"));
});

// Fixture uses Chinese ledger rows with bad values; assertions target byte-level conservation.
// 夹具用含坏值的中文台账行，断言目标是字节级守恒。
test("preserve bad cell values, unknown columns, and the preservation zone byte-for-byte on unrelated saves", () => {
  const lines = LEDGER_BODY.split("\n");
  const r = upsertLedgerItem(lines, [], "Workstream F", { roles: [], project: "P" });
  // bad-date cell kept verbatim
  // 坏日期单元格原样
  assert.equal(r.lines[10], "| 4 | Workstream F | P |  |  |  | 2026-11-31 |");
  // all other rows byte-identical
  // 其余行字节不动
  assert.deepEqual(r.lines.slice(0, 10), lines.slice(0, 10));
  // preservation zone byte-identical
  // 保留区逐字节不动
  assert.deepEqual(r.lines.slice(11), lines.slice(11));
});

// ---------- Row reordering (gantt sort mode: reorder within the same level, ledger row order written back in one pass) ----------
// ---------- 行序重排（甘特排序模式：同级内重排，台账行序一次写回） ----------

const LEDGER_TITLES = [
  "Project Gamma",
  "Project Alpha",
  "工作流F",
  "Workstream D",
  "Workstream E",
  "Project Beta",
  "Workstream F",
];

/**
 * Work-item key order of LEDGER_BODY (document order), reordered to the given title sequence
 *
 * LEDGER_BODY 的工作项键序（文档序），按给定标题顺序重排
 */
function reorderedKeys(titles: string[]): string[] {
  const items = ledgerItems();
  return titles.map((t) => {
    const it = items.find((i) => i.title === t)!;
    return pathKey(it.parentPath.concat(it.title));
  });
}

// Fixture uses Chinese ledger rows; assertions target row order and byte conservation.
// 夹具用中文台账行，断言目标是行序与字节守恒。
test("reorder top-level and same-level rows in one pass, moving subtrees whole with cell bytes intact", () => {
  const lines = LEDGER_BODY.split("\n");
  const r = reorderLedgerRows(
    lines,
    reorderedKeys([
      "Project Beta",
      "Project Alpha",
      "Workstream E",
      "工作流F",
      "Workstream D",
      "Project Gamma",
      "Workstream F",
    ]),
  );
  assert.equal(r.error, undefined);
  assert.equal(r.changed, true);
  // header rows + reordered data rows (Project Alpha's two children swap; grandchild Workstream D follows 工作流F)
  // 表头前 + 重排后的数据区（Project Alpha的两个子项互换，孙项Workstream D跟随工作流F）
  assert.deepEqual(r.lines.slice(0, 11), [
    "# 台账",
    "",
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "Project Beta", "项目A", "", "专项型", "", "2026-11-30"),
    ledRow("2", "Project Alpha", "XXX", "审计,经理", "专项型", "2026-11-09", "2026-11-13"),
    ledRow("2.1", "Workstream E", "", "经理", "", "", ""),
    ledRow("2.2", "工作流F", "", "审计", "", "", ""),
    ledRow("2.2.1", "Workstream D", "", "", "", "", "2026-11-10"),
    ledRow("3", "Project Gamma", "项目A", "架构,安全", "需求型", "2026-10-27", "2026-11-20"),
    ledRow("4", "Workstream F", "", "", "", "", "2026-11-31"),
  ]);
  // preservation zone byte-identical
  // 保留区逐字节不动
  assert.deepEqual(r.lines.slice(11), lines.slice(11));
});

// Fixture uses Chinese ledger data; assertions target parsed-field conservation after reorder.
// 夹具用中文台账数据，断言目标是重排后解析字段守恒。
test("conserve parsed fields and parent chains across reorder (roundtrip)", () => {
  const lines = LEDGER_BODY.split("\n");
  const r = reorderLedgerRows(
    lines,
    reorderedKeys(["Project Alpha", "Workstream E", "工作流F", "Workstream D", "Project Beta", "Project Gamma", "Workstream F"]),
  );
  assert.equal(r.error, undefined);
  const after = parseLedger("Prism Log/台账.md", r.lines.join("\n"));
  const before = ledgerItems();
  // same work-item set (multiset equality) with fields intact; document order = target order
  // 同一工作项集合（多重集相等），字段原样；文档序 = 目标序
  assert.deepEqual(after.map((i) => i.title).sort(), before.map((i) => i.title).sort());
  assert.deepEqual(
    after.map((i) => [i.title, i.parentPath, i.fields]),
    [
      ["Project Alpha", [], before[1].fields],
      ["Workstream E", ["Project Alpha"], before[4].fields],
      ["工作流F", ["Project Alpha"], before[2].fields],
      ["Workstream D", ["Project Alpha", "工作流F"], before[3].fields],
      ["Project Beta", [], before[5].fields],
      ["Project Gamma", [], before[0].fields],
      ["Workstream F", [], before[6].fields],
    ],
  );
});

// Fixture uses Chinese ledger data; assertions target idempotence and byte identity.
// 夹具用中文台账数据，断言目标是幂等与字节恒等。
test("return the input unchanged for identical order, empty key lists, and empty tables", () => {
  const lines = LEDGER_BODY.split("\n");
  const same = reorderLedgerRows(lines, reorderedKeys(LEDGER_TITLES));
  assert.equal(same.error, undefined);
  assert.equal(same.changed, false);
  assert.deepEqual(same.lines, lines);
  // empty table (no data rows) + empty key list: returned unchanged
  // 空表（无数据行）+ 空清单：原样返回
  const empty = reorderLedgerRows([LEDGER_HEADER, LEDGER_ALIGN].join("\n").split("\n"), []);
  assert.equal(empty.error, undefined);
  assert.equal(empty.changed, false);
});

test("reject cross-level or chain-breaking orders, return unchanged", () => {
  const lines = LEDGER_BODY.split("\n");
  // grandchild Workstream D moved before its parent 工作流F → parent chain breaks under the new order
  // 孙项Workstream D提到父项工作流F之前 → 新序下父链断裂
  const r1 = reorderLedgerRows(
    lines,
    reorderedKeys(["Project Gamma", "Project Alpha", "Workstream D", "工作流F", "Workstream E", "Project Beta", "Workstream F"]),
  );
  assert.match(r1.error!, /同级/);
  assert.equal(r1.changed, false);
  assert.deepEqual(r1.lines, lines);
// Control: a legal same-level order is writable. r2 is exactly the trigger path — the
// trailing blank line at the end of the last original item's block (Workstream F) gets dragged to a
// non-final position (Project Beta closes the table): write-back strips pure blank lines and pads
// one back before "## 保留区". Line-by-line output assertions guard against regression.
  // 对照：合法同级序可写。r2 正是触发路径——末位原始项（Workstream F）块尾的
  // 尾随空行随块被拖到非末位（Project Beta收尾）：写回剥离纯空行、空行原样垫回
  // 「## 保留区」前。补逐行输出断言防回归。
  const r2 = reorderLedgerRows(
    lines,
    reorderedKeys(["Project Alpha", "Workstream E", "工作流F", "Workstream D", "Project Gamma", "Workstream F", "Project Beta"]),
  );
  assert.equal(r2.error, undefined);
  assert.equal(r2.changed, true);
  assert.deepEqual(r2.lines.slice(0, 12), [
    "# 台账",
    "",
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "Project Alpha", "XXX", "审计,经理", "专项型", "2026-11-09", "2026-11-13"),
    ledRow("1.1", "Workstream E", "", "经理", "", "", ""),
    ledRow("1.2", "工作流F", "", "审计", "", "", ""),
    ledRow("1.2.1", "Workstream D", "", "", "", "", "2026-11-10"),
    ledRow("2", "Project Gamma", "项目A", "架构,安全", "需求型", "2026-10-27", "2026-11-20"),
    ledRow("3", "Workstream F", "", "", "", "", "2026-11-31"),
    ledRow("4", "Project Beta", "项目A", "", "专项型", "", "2026-11-30"),
    // trailing blank line padded back before "## 保留区", not dragged into the table with Workstream F
    // 尾随空行原样垫回「## 保留区」前，不随Workstream F进表格中间
    "",
  ]);
  // preservation zone byte-identical
  // 保留区逐字节不动
  assert.deepEqual(r2.lines.slice(12), lines.slice(12));
});

test("reject key-list/ledger mismatch against concurrent external edits", () => {
  const lines = LEDGER_BODY.split("\n");
  const keys = reorderedKeys(LEDGER_TITLES);
  // one item missing
  // 少一项
  const missing = reorderLedgerRows(lines, keys.slice(1));
  assert.match(missing.error!, /不一致/);
  assert.deepEqual(missing.lines, lines);
  // one extra item
  // 多一项
  const extra = reorderLedgerRows(lines, [...keys, pathKey(["不存在的项"])]);
  assert.match(extra.error!, /不一致/);
  assert.deepEqual(extra.lines, lines);
});

// ---------- Weekly journal parsing (heading-level scheme) ----------
// ---------- 周记解析（标题级别制） ----------

const MON = parseDay("2026-11-09");

function journalKeys(items = ledgerItems()) {
  return new Set(items.map((i) => pathKey(i.parentPath.concat(i.title))));
}

const W46_BODY = [
  "# 20261109~20261115（2026W46）",
  "",
  "## 20261109（星期一）",
  "Project Alpha kickoff: scope and responsibilities agreed.",
  "### Project Gamma",
  "- Confirm the Example service refactor plan",
  "### Project Alpha",
  "- 示例启动会",
  "#### 工作流F",
  "- 发出通知模板",
  "",
  "## 20261110（星期二）",
  "### Project Alpha",
  "#### 工作流F",
  "##### Workstream D",
  "- 完成",
  "",
  "## 20261111（星期三）",
  "下午参加示例会议，无项目推进。",
  "### Project Gamma",
  "* 示例初稿发出",
  "### Project Beta",
  "+ 阻塞",
  "### 临时事项",
  "- 示例事项",
].join("\n");

function parseW46(body = W46_BODY) {
  return parseJournalWeek("Prism Log/20261109-20261115.md", "20261109-20261115", MON, body, journalKeys());
}

// Fixture uses a Chinese weekly journal; assertions target the parsed day/item structure.
// 夹具用中文周记，断言目标是解析出的日/工作项结构。
test("split journal days, build the work-item tree, and assign content lines and prose", () => {
  const days = parseW46();
  assert.equal(days.length, 3);

  const d1 = days[0];
  assert.equal(d1.day, parseDay("2026-11-09"));
  assert.equal(d1.line, 2);
  assert.equal(d1.weekKey, "20261109-20261115");
  assert.deepEqual(d1.prose, ["Project Alpha kickoff: scope and responsibilities agreed."]);
  assert.equal(d1.items.length, 2);
  const req = d1.items[0];
  assert.equal(req.title, "Project Gamma");
  assert.equal(req.level, 1);
  assert.deepEqual(req.path, ["Project Gamma"]);
  assert.equal(req.linked, true);
  assert.deepEqual(req.content, ["Confirm the Example service refactor plan"]);
  const survey = d1.items[1];
  assert.equal(survey.title, "Project Alpha");
  assert.deepEqual(survey.content, ["示例启动会"]);
  assert.equal(survey.children.length, 1);
  const follow = survey.children[0];
  assert.equal(follow.title, "工作流F");
  assert.equal(follow.level, 2);
  assert.deepEqual(follow.path, ["Project Alpha", "工作流F"]);
  assert.equal(follow.linked, true);
  assert.deepEqual(follow.content, ["发出通知模板"]);
});

// Fixture uses a Chinese weekly journal; assertions target nesting, bullet variants, and linked flags.
// 夹具用中文周记，断言目标是嵌套、列表符变体与关联标记。
test("parse three-level nesting, bare-heading check-ins, `*`/`+` bullets, and unlinked paths", () => {
  const days = parseW46();
  const d2 = days[1];
  assert.equal(d2.day, parseDay("2026-11-10"));
  const survey = d2.items[0];
  // Project Alpha on 11-10 is a bare heading (no content lines)
  // Project Alpha 11-10 是裸标题（无内容行）
  assert.deepEqual(survey.content, []);
  const follow = survey.children[0];
  const push = follow.children[0];
  assert.equal(push.title, "Workstream D");
  assert.equal(push.level, 3);
  assert.deepEqual(push.path, ["Project Alpha", "工作流F", "Workstream D"]);
  assert.equal(push.linked, true);
  assert.deepEqual(push.content, ["完成"]);

  const d3 = days[2];
  // `* ` bullet variant
  // `* ` 变体
  assert.equal(d3.items[0].content.join(","), "示例初稿发出");
  assert.equal(d3.items[1].title, "Project Beta");
  // `+ ` bullet variant
  // `+ ` 变体
  assert.equal(d3.items[1].content.join(","), "阻塞");
  const temp = d3.items[2];
  assert.equal(temp.title, "临时事项");
  // absent from the ledger → unlinked
  // 台账里没有 → 未关联
  assert.equal(temp.linked, false);
  assert.deepEqual(d3.prose, ["下午参加示例会议，无项目推进。"]);
});

test("wrong parent = unlinked; non-day headings section off; bare weekday as a day heading", () => {
  const body = [
    "# 20261109~20261115（2026W46）",
    "",
    "## 20261109（星期一）",
    "### Project Alpha",
    "- 启动",
    "",
    // non-day heading → sections off; content after it belongs to no day
    // 非日标题 → 分节关闭，其后内容不属于任何日
    "## 备注",
    "### 工作流F",
    "- 挂错父项",
    "",
    "## 周五",
    "### Project Alpha",
    "- 周五推进",
  ].join("\n");
  const days = parseW46(body);
  // "备注" is not a day
  // "备注" 不是日
  assert.equal(days.length, 2);
  assert.equal(days[0].day, parseDay("2026-11-09"));
  // Friday
  // 周五
  assert.equal(days[1].day, parseDay("2026-11-13"));
  // "### 工作流F" sits in the notes section, not under 11-09
  // "### 工作流F" 在备注小节里，不属于 11-09
  assert.equal(days[0].items.length, 1);
  assert.equal(days[1].items[0].linked, true);
});

// Fixture uses a Chinese weekly journal; assertions target content before the first day heading.
// 夹具用中文周记，断言目标是首个日标题之前的内容处理。
test("ignore content before the first day heading", () => {
  const body = [
    "# 20261109~20261115（2026W46）",
    "Weekly meeting discussed the schedule.",
    "### 孤儿标题",
    "- 不算数",
    "",
    "## 20261109（星期一）",
    "### Project Alpha",
    "- 启动",
  ].join("\n");
  const days = parseW46(body);
  assert.equal(days.length, 1);
  assert.deepEqual(days[0].prose, []);
  assert.equal(days[0].items.length, 1);
});

// ---------- Actual records and status derivation ----------
// ---------- 实际记录与状态推导 ----------

test("marker word matches only as a whole line", () => {
  assert.equal(stripMarkerText("完成"), "已完成");
  assert.equal(stripMarkerText("办结"), "已完成");
  assert.equal(stripMarkerText("完成。"), "已完成");
  assert.equal(stripMarkerText(" 阻塞 "), "阻塞");
  assert.equal(stripMarkerText("阻塞，"), "阻塞");
  // mid-sentence does not count
  // 句中不算
  assert.equal(stripMarkerText("完成了对接"), null);
  // not a marker word → plain record
  // 非标记词 → 普通记录
  assert.equal(stripMarkerText("已完成"), null);
  assert.equal(stripMarkerText("上午联调"), null);
});

test("no records = not started; records = in progress; marker word sets status", () => {
  const empty = deriveStatus([], parseDay("2026-11-11"));
  assert.equal(empty.status, "未开始");

  const recs = [
    { day: parseDay("2026-11-02"), text: "启动" },
    { day: parseDay("2026-11-04"), text: "完成" },
    { day: parseDay("2026-11-06"), text: "上午联调" },
  ];
  const d = deriveStatus(recs, parseDay("2026-11-06"));
  // a plain record pushes 已完成 back to 进行中 (reopen)
  // 普通记录把已完成推回进行中（重开）
  assert.equal(d.status, "进行中");
  assert.equal(d.firstRecordDay, parseDay("2026-11-02"));
  assert.equal(d.lastRecordDay, parseDay("2026-11-06"));
  // the completion marker remains on record
  // 完成标记仍有据可查
  assert.equal(d.completedDay, parseDay("2026-11-04"));
});

test("blocked and unblocked; the as-of point excludes later records", () => {
  const recs = [
    { day: parseDay("2026-11-02"), text: "阻塞" },
    { day: parseDay("2026-11-05"), text: "恢复推进" },
    { day: parseDay("2026-11-09"), text: "办结。" },
  ];
  const asOf5 = deriveStatus(recs, parseDay("2026-11-05"));
  // blocked cleared by a plain record
  // 阻塞被普通记录解除
  assert.equal(asOf5.status, "进行中");
  assert.equal(asOf5.blockedDay, parseDay("2026-11-02"));

  const asOf4 = deriveStatus(recs, parseDay("2026-11-04"));
  // as of 11-04: still blocked (historical semantics)
  // 截至 11-04：阻塞中（历史语义）
  assert.equal(asOf4.status, "阻塞");

  const asOfAll = deriveStatus(recs, parseDay("2026-11-11"));
  assert.equal(asOfAll.status, "已完成");
  assert.equal(asOfAll.completedDay, parseDay("2026-11-09"));
});

// Fixture uses parsed Chinese journal days; assertions target grouping and ordering.
// 夹具用解析后的中文周记日，断言目标是分组与排序。
test("group work records by path in ascending day order, skipping empty content lines", () => {
  const days = parseW46();
  const records = buildWorkRecords(days);
  const survey = records.get(pathKey(["Project Alpha"]))!;
  // the bare heading on 11-10 does not count
  // 11-10 裸标题不算
  assert.deepEqual(survey, [{ day: parseDay("2026-11-09"), text: "示例启动会" }]);
  const push = records.get(pathKey(["Project Alpha", "工作流F", "Workstream D"]))!;
  assert.deepEqual(push, [{ day: parseDay("2026-11-10"), text: "完成" }]);
  assert.equal(records.has(pathKey(["临时事项"])), true);
});

// ---------- Click-to-append entry (upsertDayEntry) ----------
// ---------- 点击补行（upsertDayEntry） ----------

const W46_HEADER = weekNoteHeader(MON);

test("rule 1: new day appended at EOF, whole ancestor chain added at once, cursor at the target heading EOL", () => {
  const r = upsertDayEntry([W46_HEADER], MON, parseDay("2026-11-13"), ["Project Alpha", "工作流F"]);
  assert.deepEqual(r.lines, [
    W46_HEADER,
    "",
    "## 20261113（星期五）",
    "### Project Alpha",
    "#### 工作流F",
  ]);
  // the target heading line (the last newly inserted heading)
  // 目标标题（最后一条新插标题）行
  assert.equal(r.cursorLine, 4);
  // rule 1: end of line
  // 规则①：行末
  assert.equal(r.cursorCh, "#### 工作流F".length);
  // no pre-written `- `
  // 不预写 `- `
  assert.ok(!r.lines.some((l) => /^\s*[-*+]\s*$/.test(l)));
});

test("rule 1: a missing earlier day is inserted before the first later day, existing sections untouched", () => {
  const base = [
    W46_HEADER,
    "",
    "## 20261110（星期二）",
    "### 项B",
    "- b",
    "",
    "## 20261111（星期三）",
    "### 项C",
    "- c",
  ];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["项A"]);
  assert.deepEqual(r.lines, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 项A",
    "",
    "## 20261110（星期二）",
    "### 项B",
    "- b",
    "",
    "## 20261111（星期三）",
    "### 项C",
    "- c",
  ]);
  // the target heading line (the last newly inserted heading)
  // 目标标题（最后一条新插标题）行
  assert.equal(r.cursorLine, 3);
  assert.equal(r.cursorCh, "### 项A".length);
});

test("rule 1: path=[] inserts a missing earlier day heading chronologically, cursor at the day heading EOL", () => {
  const base = [W46_HEADER, "", "## 20261110（星期二）", "### 项B", "- b"];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), []);
  assert.deepEqual(r.lines, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "",
    "## 20261110（星期二）",
    "### 项B",
    "- b",
  ]);
  assert.equal(r.cursorLine, 2);
  assert.equal(r.cursorCh, "## 20261109（星期一）".length);
});

test("rule 1: chronological insert adds a blank separator only when the preceding line is not blank", () => {
  const base = [W46_HEADER, "", "## 20261110（星期二）", "### 项B", "- b", "## 20261112（星期四）"];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-11"), ["项A"]);
  assert.deepEqual(r.lines, [
    W46_HEADER,
    "",
    "## 20261110（星期二）",
    "### 项B",
    "- b",
    "",
    "## 20261111（星期三）",
    "### 项A",
    "",
    "## 20261112（星期四）",
  ]);
  assert.equal(r.cursorLine, 7);
  assert.equal(r.cursorCh, "### 项A".length);
});

test("rule 1: day and ancestors exist → only missing heading levels added, cursor at the last inserted heading EOL", () => {
  const base = [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### Project Alpha",
    "- 示例启动会",
    "#### 工作流F",
    "- 发出通知模板",
    "",
  ];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), [
    "Project Alpha",
    "工作流F",
    "Workstream D",
  ]);
  assert.deepEqual(r.lines, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### Project Alpha",
    "- 示例启动会",
    "#### 工作流F",
    "- 发出通知模板",
    "##### Workstream D",
    "",
  ]);
  // the last newly inserted heading = the target heading
  // 最后一条新插标题 = 目标标题
  assert.equal(r.cursorLine, 7);
  // rule 1: end of line
  // 规则①：行末
  assert.equal(r.cursorCh, "##### Workstream D".length);
});

test("rule 2: target exists without direct content → zero-line change, cursor at the target heading EOL", () => {
  const base = [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### Project Alpha",
    "#### 工作流F",
    "- 发出通知模板",
    "#### Workstream E",
    "- 自己填",
  ];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["Project Alpha"]);
  // zero-line change: nothing appended or inserted
  // 零行变更：不追加、不插行
  assert.deepEqual(r.lines, base);
  // no direct content under it → end of heading line (rule 2)
  // 名下无直属内容 → 标题行末（规则②）
  assert.equal(r.cursorLine, 3);
  assert.equal(r.cursorCh, "### Project Alpha".length);
});

test("rule 3: target exists with content → zero-line change, cursor at the true last content line EOL", () => {
  const base = [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### Feature A",
    "- 第一条",
    "",
    "- 第二条",
    "",
  ];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["Feature A"]);
  // zero-line change (trailing blank lines kept verbatim)
  // 零行变更（块尾空行原样保留）
  assert.deepEqual(r.lines, base);
  // skip trailing blank lines to the true last content line ("- 第二条")
  // 跳过块尾纯空行取真末条内容行（"- 第二条"）
  assert.equal(r.cursorLine, 6);
  // rule 3: end of the last content line
  // 规则③：内容最后一行的行末
  assert.equal(r.cursorCh, "- 第二条".length);
  // clicking again: still zero changes, cursor unmoved
  // 再点一次同样零变更、光标不动
  const r2 = upsertDayEntry(r.lines, MON, parseDay("2026-11-09"), ["Feature A"]);
  assert.deepEqual(r2.lines, base);
  assert.equal(r2.cursorLine, 6);
});

test("rule 3: existing empty `- ` line counts as content → zero-line change, cursor at its EOL, reused not re-appended", () => {
  const base = [W46_HEADER, "", "## 20261109（星期一）", "### Feature A", "- "];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["Feature A"]);
  // no duplicate `- ` appended
  // 不重复追加 `- `
  assert.deepEqual(r.lines, base);
  assert.equal(r.cursorLine, 4);
  // the existing empty `- ` line is a non-empty line ("- " has length 2); rule 3 lands at its end naturally
  // 既有空 `- ` 行是非空行（"- " 长 2），规则③自然落其行末
  assert.equal(r.cursorCh, 2);
  // clicking again reuses it the same way
  // 再点一次同样复用
  const r2 = upsertDayEntry(r.lines, MON, parseDay("2026-11-09"), ["Feature A"]);
  assert.deepEqual(r2.lines, base);
});

test("prepend the week header when the first line is not one; tolerant legacy day headings read-only", () => {
  const r = upsertDayEntry(["随手记"], MON, parseDay("2026-11-11"), ["新项"]);
  assert.equal(r.lines[0], W46_HEADER);
  assert.equal(r.lines[2], "随手记");
  assert.equal(r.lines[4], "## 20261111（星期三）");
  // headings only, no `- ` written
  // 只补标题不写 `- `
  assert.equal(r.lines[5], "### 新项");
  // rule 1: end of the target heading line
  // 规则①：目标标题行末
  assert.equal(r.cursorLine, 5);
  assert.equal(r.cursorCh, "### 新项".length);
  // the existing day heading uses a tolerant variant (weekday missing): recognized as-is, not corrected
  // 既有日标题写的是容错变体（缺星期），照样识别且不纠正
  const base = [W46_HEADER, "", "## 2026-11-11", "### 旧项", "- x"];
  const r2 = upsertDayEntry(base, MON, parseDay("2026-11-11"), ["旧项"]);
  // kept verbatim
  // 原样保留
  assert.equal(r2.lines[3], "### 旧项");
  // target exists → zero-line change
  // 目标已存在 → 零行变更
  assert.deepEqual(r2.lines, base);
  // rule 3: end of the existing content line
  // 规则③：既有内容行行末
  assert.equal(r2.cursorLine, 4);
  assert.equal(r2.cursorCh, "- x".length);
});

// ---------- Rename sync (replace heading lines by parent path) ----------
// ---------- 改名同步（按父链路径替换标题行） ----------

// Fixture uses Chinese journal headings; assertions target which lines get replaced.
// 夹具用中文周记标题，断言目标是替换命中的行。
test("rename heading lines by path scope, keeping levels and same-title-different-path lines untouched", () => {
  const body = [
    "# 20261109~20261115（2026W46）",
    "",
    "## 20261109（星期一）",
    "### 旧名",
    "- 内容里提到 旧名 两个字",
    "#### 工作流F",
    "- x",
    "### Project Alpha",
    "#### 工作流F",
    "- y",
  ].join("\n");
  // top-level 旧名 → 新名: only the line without a parent is replaced
  // 顶级「旧名」→「新名」：只替换无父项的那一行
  const r = renameTitleInJournal(body, [], "旧名", "新名");
  assert.equal(r.count, 1);
  const lines = r.body.split("\n");
  assert.equal(lines[3], "### 新名");
  assert.equal(lines[4], "- 内容里提到 旧名 两个字");
  // 工作流F appears under two parents: only the specified path is replaced
  // 「工作流F」在两个父项下都出现：只替换指定的那条路径
  const r2 = renameTitleInJournal(body, ["Project Alpha"], "工作流F", "示例跟进");
  assert.equal(r2.count, 1);
  const lines2 = r2.body.split("\n");
  // the one under 旧名 stays untouched
  // 挂在「旧名」下的不动
  assert.equal(lines2[5], "#### 工作流F");
  // the one under Project Alpha is replaced
  // 「Project Alpha」下的替换
  assert.equal(lines2[8], "#### 示例跟进");
});

// Fixture uses Chinese journal headings; assertions target descendant stability after rename.
// 夹具用中文周记标题，断言目标是改名后后代的稳定性。
test("carry descendants along after an ancestor rename", () => {
  const body = ["### Project Alpha", "#### 工作流F", "- x"].join("\n");
  const r = renameTitleInJournal(body, [], "Project Alpha", "Project Alpha2");
  assert.equal(r.count, 1);
  const lines = r.body.split("\n");
  assert.equal(lines[0], "### Project Alpha2");
  // descendant text untouched; its path follows the renamed parent automatically
  // 后代文本不动，路径随父链自动更新
  assert.equal(lines[1], "#### 工作流F");
});

// ---------- Gantt rows (source of truth) ----------
// ---------- 甘特行（事实源） ----------

const W45_BODY = [
  "# 20261102~20261108（2026W45）",
  "",
  "## 20261104（星期三）",
  "### Project Gamma",
  "- 完成示例功能评审",
  "",
  "## 20261106（星期五）",
  "### Project Alpha",
  "#### 工作流F",
  "- 阻塞",
].join("\n");

function parseW45() {
  return parseJournalWeek(
    "Prism Log/20261102-20261108.md",
    "20261102-20261108",
    parseDay("2026-11-02"),
    W45_BODY,
    journalKeys(),
  );
}

function ganttRows(today = parseDay("2026-11-11")) {
  return mergeLedgerJournal(ledgerItems(), [...parseW45(), ...parseW46()], today);
}

// Fixture uses Chinese ledger + journal data; assertions target the row set and document order.
// 夹具用中文台账与周记，断言目标是行集合与文档顺序。
test("build gantt rows for every ledger level in document order, excluding unlinked items", () => {
  const rows = ganttRows();
  assert.equal(rows.length, 7);
  assert.deepEqual(
    rows.map((r) => r.title),
    [
      "Project Gamma",
      "Project Alpha",
      "工作流F",
      "Workstream D",
      "Workstream E",
      "Project Beta",
      "Workstream F",
    ],
  );
  assert.deepEqual(rows[2].path, ["Project Alpha", "工作流F"]);
  assert.equal(rows[2].depth, 1);
  assert.equal(rows.find((r) => r.title === "临时事项"), undefined);
});

test("status derived as of today; start follows the first record; plan dates taken from the item itself", () => {
  const byTitle = new Map(ganttRows().map((r) => [r.title, r]));

  const req = byTitle.get("Project Gamma")!;
  assert.equal(req.status, "进行中");
  assert.equal(req.firstRecordDay, parseDay("2026-11-04"));
  assert.equal(req.planStart, "2026-10-27");
  assert.equal(req.planEnd, "2026-11-20");
  assert.deepEqual(req.weeks, ["2026W45", "2026W46"]);
  assert.deepEqual(req.touchDays, [
    parseDay("2026-11-04"),
    parseDay("2026-11-09"),
    parseDay("2026-11-11"),
  ]);

  const survey = byTitle.get("Project Alpha")!;
  assert.equal(survey.status, "进行中");
  // its own first record (not a child's)
  // 自己的首记录（非子项）
  assert.equal(survey.firstRecordDay, parseDay("2026-11-09"));
  assert.equal(survey.planStart, "2026-11-09");
  assert.equal(survey.project, "XXX");

  const follow = byTitle.get("工作流F")!;
  // blocked on 11-06 → cleared by a plain record on 11-09
  // 11-06 阻塞 → 11-09 普通记录解除
  assert.equal(follow.status, "进行中");
  assert.equal(follow.blockedDay, parseDay("2026-11-06"));
  assert.equal(follow.firstRecordDay, parseDay("2026-11-06"));
  // plan dates not inherited
  // 计划日期不继承
  assert.equal(follow.planStart, undefined);
  assert.equal(follow.planEnd, undefined);
  assert.deepEqual(follow.roles, ["审计"]);
  assert.equal(follow.project, "XXX");

  const push = byTitle.get("Workstream D")!;
  assert.equal(push.status, "已完成");
  assert.equal(push.completedDay, parseDay("2026-11-10"));
  assert.equal(push.planEnd, "2026-11-10");

  const personal = byTitle.get("Workstream E")!;
  // no records
  // 零记录
  assert.equal(personal.status, "未开始");
  assert.equal(personal.planStart, undefined);

  const msg = byTitle.get("Project Beta")!;
  assert.equal(msg.status, "阻塞");
  assert.equal(msg.blockedDay, parseDay("2026-11-11"));
  assert.equal(msg.planEnd, "2026-11-30");

  const bad = byTitle.get("Workstream F")!;
  assert.equal(bad.status, "未开始");
  assert.equal(bad.project, "未分类");
  assert.equal(bad.planEnd, undefined);
});

// ---------- Work log ----------
// ---------- 工作日志 ----------

// Fixture uses parsed Chinese journal days; assertions target flatten order and depth.
// 夹具用解析后的中文周记日，断言目标是展平顺序与层级深度。
test("flatten log refs preorder with depth, days descending, same-day by line ascending", () => {
  const refs = collectLogRefs([...parseW45(), ...parseW46()]);
  // W45: 1+2, W46: 3+3+3
  // W45: 1+2，W46: 3+3+3
  assert.equal(refs.length, 12);
  // the most recent day
  // 最新一天
  assert.equal(refs[0].day, parseDay("2026-11-11"));
  assert.equal(refs[0].depth, 0);
  const w45 = refs.filter((r) => r.weekKey === "20261102-20261108");
  assert.equal(w45.length, 3);
  const surveyPush = refs.find(
    (r) => r.path.join("/") === "Project Alpha/工作流F" && r.day === parseDay("2026-11-06"),
  );
  assert.ok(surveyPush);
  assert.equal(surveyPush!.depth, 1);
  assert.equal(surveyPush!.linked, true);
});

// ---------- Weekly / monthly reports (as-of derivation) ----------
// ---------- 周报 / 月报（时点推导） ----------

test("statuses recomputed as of the period end", () => {
  const [start, end] = [parseDay("2026-11-02"), parseDay("2026-11-08")];
  const groups = aggregateReport(ledgerItems(), [...parseW45(), ...parseW46()], start, end);
  const projA = groups.find((g) => g.project === "项目A")!;
  assert.ok(projA);
  const req = projA.roles.flatMap((r) => r.statuses).flatMap((s) => s.entries);
  assert.ok(req.some((e) => e.title === "Project Gamma"));

  const xxx = groups.find((g) => g.project === "XXX")!;
  assert.ok(xxx);
  const all = xxx.roles.flatMap((r) => r.statuses);
  const blocked = all.find((s) => s.status === "阻塞")!;
  assert.ok(blocked);
  assert.deepEqual(
    blocked.entries.map((e) => e.title),
    // as of 11-08: still blocked (historical semantics)
    // 截至 11-08：阻塞中（历史语义）
    ["工作流F"],
  );
  // level-2 work item
  // 二级工作项
  assert.equal(blocked.entries[0].depth, 1);
});

test("inheritance in effect; children in document order with depth", () => {
  const [start, end] = [parseDay("2026-11-09"), parseDay("2026-11-15")];
  const groups = aggregateReport(ledgerItems(), [...parseW45(), ...parseW46()], start, end);
  const xxx = groups.find((g) => g.project === "XXX")!;
  const roleNames = xxx.roles.map((r) => r.role).sort();
  assert.deepEqual(roleNames, ["审计", "经理"]);
  const audit = xxx.roles.find((r) => r.role === "审计")!;
  const done = audit.statuses.find((s) => s.status === "已完成")!;
  assert.deepEqual(
    done.entries.map((e) => e.title),
    ["Workstream D"],
  );
  const doing = audit.statuses.find((s) => s.status === "进行中")!;
  assert.deepEqual(
    doing.entries.map((e) => e.title),
    // ledger document order: parent before child
    // 台账文档顺序：父先子后
    ["Project Alpha", "工作流F"],
  );
  assert.deepEqual(
    doing.entries.map((e) => e.depth),
    [0, 1],
  );
  const personal = xxx.roles.find((r) => r.role === "经理")!;
  assert.equal(
    personal.statuses.flatMap((s) => s.entries).some((e) => e.title === "Project Alpha"),
    true,
  );
});

// Fixture uses Chinese ledger + journal data; assertions target report membership and summary source.
// 夹具用中文台账与周记，断言目标是报告收录范围与摘要来源。
test("exclude unlinked titles from the report and summarize from in-period content", () => {
  const [start, end] = [parseDay("2026-11-09"), parseDay("2026-11-15")];
  const groups = aggregateReport(ledgerItems(), [...parseW45(), ...parseW46()], start, end);
  const titles = groups.flatMap((g) => g.roles.flatMap((r) => r.statuses.flatMap((s) => s.entries.map((e) => e.title))));
  assert.equal(titles.includes("临时事项"), false);
  const projA = groups.find((g) => g.project === "项目A")!;
  const reqEntry = projA.roles
    .flatMap((r) => r.statuses)
    .flatMap((s) => s.entries)
    .find((e) => e.title === "Project Gamma")!;
  assert.match(reqEntry.summary, /示例初稿发出/);
});

// Fixture uses Chinese markdown prose; assertions target paragraph selection and truncation length.
// 夹具用中文 markdown 文本，断言目标是段落选取与截断长度。
test("take the first non-empty paragraph and truncate it", () => {
  const md = [
    "---",
    "title: x",
    "---",
    "",
    "## 背景",
    "Example service architecture change review; reports affected",
    "",
    "## 检查",
    "- [ ] 待办",
  ].join("\n");
  assert.equal(firstParagraphSummary(md), "Example service architecture change review; reports affected");
  const long = "一".repeat(80);
  // 60 chars + ellipsis
  // 60 字 + 省略号
  assert.equal(firstParagraphSummary(long).length, 61);
  assert.equal(firstParagraphSummary("---\ntitle: x\n---\n"), "");
});

// ---------- Regression (backtrack-free wiki-link scan: very long `[` runs do not degrade to O(n^2)) ----------
// ---------- 回归（wiki 链接无回溯扫描：超长 `[` 连排行不会退化到 O(n²)） ----------

// Fixture uses Chinese text around ASCII wiki-link syntax; assertions target link replacement behavior.
// 夹具用 ASCII wiki 链接语法加中文文本，断言目标是链接替换行为。
test("keep wiki-link replacement behavior unchanged (regression)", () => {
  assert.equal(
    firstParagraphSummary("开头 [[链接|别名]] 中段 [[另一链接]] 结尾"),
    "开头 链接 中段 另一链接 结尾",
  );
  // the `[[` in a leading `- [[` is swallowed together by the prefix-strip character class — a known edge behavior of the scan, asserted here as-is
  // 行首 `- [[` 的 `[[` 会被前缀清洗字符类一并吃掉——扫描的已知边缘行为，此处按现状断言
  assert.equal(firstParagraphSummary("- [[项目A|项目甲]] 推进"), "项目A|项目甲]] 推进");
  assert.equal(firstParagraphSummary("多级别名 [[a|b|c]] 只留链接文本"), "多级别名 a 只留链接文本");
  assert.equal(firstParagraphSummary("无别名 [[链接]] 照样替换"), "无别名 链接 照样替换");
  assert.equal(firstParagraphSummary("不成对 [[开放 括号原样保留"), "不成对 [[开放 括号原样保留");
});

// Fixture mixes ASCII brackets with Chinese text; assertions compare against the legacy regex baseline point by point.
// 夹具混合 ASCII 括号与中文文本，断言与 legacy 正则基准逐点对照。
test("match the legacy regex point-for-point across edge shapes and a seeded fuzz corpus", () => {
  // legacy = the reference regex kept inline here as the semantic baseline; quadratic on long `[` runs, so run only on small inputs
  // legacy = 此处内联的参考正则，作为语义基准；在超长 `[` 连排上为平方级，故只在小输入上跑
  const legacy = /\[\[([^\]|]*)(\|([^\]]*))?\]\]/g;
  const cases = [
    "",
    "纯文本",
    "[[a]]",
    "[[a|b]]",
    "[[|b]]",
    "[[a|]]",
    "[[]]",
    "[[|]]",
    "[[a|b|c]]",
    "[[a[b]]",
    "[[a]b]]",
    "[[a]]]",
    "[[[a]]",
    "[[[[a]]",
    "[[a]]]]",
    "[[a\\|b]]",
    "[[a]]b[[c]]",
    "[[a|b]c[[d]]",
    "x[[a]]y[[b|c]]z",
    "记[[链接|别名]]尾",
    "[[a",
    "[[a|b",
    "q[[[[[[[[[[a",
  ];
  for (const c of cases) {
    assert.equal(stripWikiLinks(c), c.replace(legacy, "$1"), `形态 ${JSON.stringify(c)}`);
  }
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const alphabet = ["[", "]", "|", "a"];
  for (let t = 0; t < 5000; t++) {
    let s = "";
    for (let i = 0, n = 1 + Math.floor(rnd() * 20); i < n; i++) {
      s += alphabet[Math.floor(rnd() * alphabet.length)];
    }
    assert.equal(stripWikiLinks(s), s.replace(legacy, "$1"), `模糊 ${JSON.stringify(s)}`);
  }
});

// Fixture is a synthetic 100KB run of "["; assertions target the timing budget and output validity.
// 夹具是合成的 100KB "[" 连排行，断言目标是耗时预算与输出合法性。
test("scan a 100KB run of `[` in linear time with valid output", () => {
  // the scan is backtrack-free: on this input it should finish far below 500ms (a backtracking regex would be O(n^2) on it)
  // 扫描无回溯：在该输入上应远小于 500ms 完成（回溯式正则在其上为 O(n²)）
  const huge = "[".repeat(100 * 1024);
  let t0 = performance.now();
  // no `]]` → returned as-is
  // 无 `]]` → 原样返回
  assert.equal(stripWikiLinks(huge), huge);
  const scanMs = performance.now() - t0;
  assert.ok(scanMs < 500, `stripWikiLinks 100KB 耗时 ${scanMs.toFixed(0)}ms 超出预算`);

  // the leading "记" dodges prefix stripping (the `[#>*-…` class would eat a leading `[`), so the scanner really consumes the whole line
  // 行首 "记" 避开前缀清洗（`[#>*-…` 字符类会吃掉行首的 `[`），让扫描器真正吃到整行
  t0 = performance.now();
  const out = firstParagraphSummary("记" + huge);
  const fpsMs = performance.now() - t0;
  assert.ok(fpsMs < 500, `firstParagraphSummary 100KB 耗时 ${fpsMs.toFixed(0)}ms 超出预算`);
  // no links → original text truncated to 60 chars + ellipsis
  // 无链接 → 原文截断 60 字 + 省略号
  assert.equal(out, "记" + "[".repeat(59) + "…");

  // mixed shape with a trailing link: one match inside the 100KB line then a linear finish; output equally valid
  // 带结尾链接的混合形态：100KB 行内一次匹配后线性收尾，输出同样合法
  t0 = performance.now();
  const mixed = firstParagraphSummary("记" + "[".repeat(100 * 1024 - 8) + "[[目标|别名]]");
  const mixMs = performance.now() - t0;
  assert.ok(mixMs < 500, `混合形态 100KB 耗时 ${mixMs.toFixed(0)}ms 超出预算`);
  // 100KB overlong → truncated to the first 60 chars (the link lies beyond the cut)
  // 100KB 超长 → 截断头 60 字（链接在截断点之外）
  assert.equal(mixed, "记" + "[".repeat(59) + "…");
});

test("three-level report structure with an aligned outline-number column", () => {
  const text = buildReportText("周报 2026W29（2026-07-13 ~ 2026-07-19）", [
    {
      project: "项目A",
      roles: [
        {
          role: "架构",
          statuses: [
            {
              status: "已完成",
              entries: [
                { outline: "1", title: "Project Gamma", roles: ["架构", "安全"], summary: "评审完成", depth: 0 },
                { outline: "1.1", title: "工作流F", roles: ["架构"], summary: "", depth: 1 },
              ],
            },
          ],
        },
      ],
    },
  ]);
  assert.match(text, /## 项目A/);
  assert.match(text, /\*\*架构\*\*/);
  assert.match(text, /✅ 已完成/);
  // Max outline width = 3 ("1.1"), padding = width + 2 = 5: "1" + 4 NBSP, "1.1" + 2 NBSP
  // 最长编号 3 位（"1.1"），补齐宽 = 3 + 2 = 5："1" + 4 NBSP，"1.1" + 2 NBSP
  assert.match(text, /- 1\u00A0\u00A0\u00A0\u00A0\[架构\/安全\] Project Gamma。评审完成/);
  assert.match(text, /\n- 1\.1\u00A0\u00A0\[架构\] 工作流F/);
  // Text column starts at the same index for every entry.
  // 所有条目的文字列从同一索引开始。
  const entryLines = text.split("\n").filter((l) => l.startsWith("- "));
  assert.deepEqual(entryLines.map((l) => l.indexOf("[")), [7, 7]);
});

// ---------- Role vocabulary in 配置.md ----------
// ---------- 配置.md 角色词表 ----------

const CONFIG_BODY = [
  "# 配置",
  "",
  "词表说明文字（表格外文字）。",
  "",
  "## 角色",
  "",
  "| 名称 | 说明 |",
  "|---|---|",
  "| 架构 | 方案设计与评审 |",
  "| 安全 | 安全岗 |",
  "",
  "## 其他分节",
  "",
  "| 名称 | 说明 |",
  "|---|---|",
  "| 不是角色 | 别处的表格 |",
].join("\n");

test("parse the standard roles table; other sections ignored", () => {
  assert.deepEqual(parseConfigRoles(CONFIG_BODY), [
    { name: "架构", desc: "方案设计与评审" },
    { name: "安全", desc: "安全岗" },
  ]);
});

// Fixture uses a zh role table with zh and en spaced names; assertions target names read back with their spaces.
// 夹具用含中英文带空格名称的中文角色表，断言目标是名称连空格一起读回。
test("parseConfigRoles: a name with spaces is one name, spaces kept; addRole writes it back the same way", () => {
  const body = [
    "## 角色",
    "| 名称 | 说明 |",
    "|---|---|",
    "| Security officer | 门禁与巡查 |",
    "| 架构 安全 | 双岗 |",
    // cell padding is not part of the name
    // 单元格内边距不属于名称
    "|  Quality Assurance  | 流程 |",
  ].join("\n");
  assert.deepEqual(parseConfigRoles(body), [
    { name: "Security officer", desc: "门禁与巡查" },
    { name: "架构 安全", desc: "双岗" },
    { name: "Quality Assurance", desc: "流程" },
  ]);
  // written through addRole (the vocabulary's own write path), read back with the space
  // 经 addRole（词表自身的写入通道）写入，连空格读回
  const out = addRole(["## 角色", "| 名称 | 说明 |", "|---|---|"], "Security officer", "门禁与巡查");
  assert.deepEqual(parseConfigRoles(out.join("\n")), [{ name: "Security officer", desc: "门禁与巡查" }]);
});

// Fixture uses hand-edited Chinese role tables; assertions target parsed output under malformations.
// 夹具用手改过的中文角色表，断言目标是畸形输入下的解析结果。
test("tolerate hand-edited role tables: missing align rows, unknown columns, comment lines, missing pipes, blank rows", () => {
  const body = [
    "# 配置",
    "## 角色",
    "<!-- 手写注释行，原样保留 -->",
    // unknown column
    // 未知列
    "| 名称 | 说明 | 备注 |",
    "| 架构 | 方案 | 挂备注 |",
    // blank line does not cut the table
    // 空行不截断表格
    "",
    // missing description cell
    // 缺说明单元格
    "| 安全 |",
    "自由文字行",
    // a late alignment row is not taken as data
    // 迟到的对齐行不当数据
    "| --- | --- | --- |",
    // missing trailing pipe
    // 缺结尾管道
    "| 安全 | 岗位",
  ].join("\n");
  assert.deepEqual(parseConfigRoles(body), [
    { name: "架构", desc: "方案" },
    { name: "安全", desc: "" },
    { name: "安全", desc: "岗位" },
  ]);
});

test("columns located by header name, order-independent", () => {
  const body = ["## 角色", "| 说明 | 名称 |", "| 示例说明 | 安全2 |"].join("\n");
  assert.deepEqual(parseConfigRoles(body), [{ name: "安全2", desc: "示例说明" }]);
});

test("parseConfigRoles: invalid values treated as missing; empty-name rows skipped; no name header means no guessing", () => {
  const body = [
    "## 角色",
    "| 名称 | 说明 |",
    "|---|---|",
    "| | 空名称不算 |",
    "|  ",
    "| 架构 | 方案 |",
  ].join("\n");
  assert.deepEqual(parseConfigRoles(body), [{ name: "架构", desc: "方案" }]);
  // hand-edited header (no 名称 cell) → the whole table is not parsed, to avoid guessing
  // 表头被手改（无「名称」单元格）→ 整表不解析，避免瞎猜
  assert.deepEqual(parseConfigRoles(["## 角色", "| 角色名 | 描述 |", "| A | B |"].join("\n")), []);
  // no section → empty vocabulary
  // 无分节 → 空词表
  assert.deepEqual(parseConfigRoles("# 配置\n随手写写"), []);
});

test("append at the table end with other bytes intact; duplicates rejected", () => {
  const lines = CONFIG_BODY.split("\n");
  const out = addRole(lines, "质量", "示例说明乙");
  // inserted after the 安全 row (index 9) and before 其他分节
  // 插在「安全」行（下标 9）之后、「其他分节」之前
  // bytes before the target row untouched
  // 目标行之前字节不动
  assert.deepEqual(out.slice(0, 10), lines.slice(0, 10));
  assert.equal(out[10], "| 质量 | 示例说明乙 |");
  // everything else byte-identical (including 其他分节 and its table)
  // 其余全部字节不动（含其他分节与其表格）
  assert.deepEqual(out.slice(11), lines.slice(10));
  assert.deepEqual(parseConfigRoles(out.join("\n")).map((r) => r.name), [
    "架构",
    "安全",
    "质量",
  ]);
  assert.throws(() => addRole(lines, "安全"), /已存在/);
  assert.throws(() => addRole(lines, "a\nb"), /换行/);
});

test("create the table inside the section when the header is missing; create the section at EOF", () => {
  const onlySection = ["# 配置", "", "## 角色", "", "备注文字"].join("\n");
  const out = addRole(onlySection.split("\n"), "架构", "方案");
  assert.deepEqual(out, [
    "# 配置",
    "",
    "## 角色",
    "",
    "| 名称 | 说明 |",
    "|---|---|",
    "| 架构 | 方案 |",
    "",
    "备注文字",
  ]);
  const noSection = ["# 配置", "随手记"].join("\n");
  const out2 = addRole(noSection.split("\n"), "架构");
  assert.deepEqual(out2, [
    "# 配置",
    "随手记",
    "",
    "## 角色",
    "",
    "| 名称 | 说明 |",
    "|---|---|",
    "| 架构 |  |",
  ]);
  assert.deepEqual(parseConfigRoles(out2.join("\n")), [{ name: "架构", desc: "" }]);
});

// Fixture uses Chinese config rows; assertions target row removal and idempotence.
// 夹具用中文配置行，断言目标是删行行为与幂等。
test("remove only the target role row, returning the input unchanged for unknown roles (idempotent)", () => {
  const lines = CONFIG_BODY.split("\n");
  const out = removeRole(lines, "架构");
  assert.deepEqual(out, lines.filter((l) => l !== "| 架构 | 方案设计与评审 |"));
  assert.deepEqual(removeRole(lines, "不存在"), lines);
});

test("desc cell only; unknown columns and other rows byte-identical; pipes escaped and roundtripped", () => {
  const lines = [
    "## 角色",
    "| 名称 | 说明 | 备注 |",
    "|---|---|---|",
    "| 架构 | 旧说明 |  别的列 |",
    "| 安全 | 安全岗 |",
  ].join("\n");
  const out = updateRoleDesc(lines.split("\n"), "架构", "新|说明");
  assert.deepEqual(out, [
    "## 角色",
    "| 名称 | 说明 | 备注 |",
    "|---|---|---|",
    // description cell written escaped; unknown column with surrounding spaces kept verbatim
    // 说明单元格转义写入，未知列首尾空格原样保留
    "| 架构 | 新\\|说明 |  别的列 |",
    "| 安全 | 安全岗 |",
  ]);
  assert.equal(parseConfigRoles(out.join("\n"))[0].desc, "新|说明");
  assert.throws(() => updateRoleDesc(lines.split("\n"), "没有", "x"), /没有角色/);
  assert.throws(() => updateRoleDesc(lines.split("\n"), "架构", "a\nb"), /换行/);
});

test("rename keeps desc and unknown columns; in-vocabulary collision merges into one row", () => {
  const lines = [
    "## 角色",
    "| 名称 | 说明 | 备注 |",
    "|---|---|---|",
    "| 架构 | 方案 | 挂件 |",
    "| 安全 | 安全岗 |",
  ].join("\n").split("\n");
  const r = renameRoleInConfig(lines, "架构", "值班");
  assert.equal(r.merged, false);
  assert.deepEqual(r.lines, [
    "## 角色",
    "| 名称 | 说明 | 备注 |",
    "|---|---|---|",
    // only the name cell changes
    // 只换名称单元格
    "| 值班 | 方案 | 挂件 |",
    "| 安全 | 安全岗 |",
  ]);
  // merge: 架构 folds into the existing 安全 — the 安全 row stays byte-identical and the 架构 row disappears
  // 合并：架构 并入已存在的 安全 —— 安全 行逐字节原样、架构 行消失
  const m = renameRoleInConfig(lines, "架构", "安全");
  assert.equal(m.merged, true);
  assert.deepEqual(m.lines, [
    "## 角色",
    "| 名称 | 说明 | 备注 |",
    "|---|---|---|",
    "| 安全 | 安全岗 |",
  ]);
  assert.deepEqual(parseConfigRoles(m.lines.join("\n")), [{ name: "安全", desc: "安全岗" }]);
  assert.throws(() => renameRoleInConfig(lines, "没有", "x"), /没有角色/);
  assert.throws(() => renameRoleInConfig(lines, "架构", ""), /不能为空/);
});

// Fixture uses Chinese ledger items; assertions target the declaration-only counting rule.
// 夹具用中文台账项，断言目标是只计声明行的口径。
test("count only directly declared role rows, excluding inherited items", () => {
  const items = ledgerItems();
  // declared directly by Feature A
  // Feature A 直接声明
  assert.equal(countRoleHits(items, "架构"), 1);
  // Project Alpha + its level-2 child
  // Project Alpha + 工作流F
  assert.equal(countRoleHits(items, "审计"), 2);
  // Project Alpha + Workstream E
  // Project Alpha + 自报
  assert.equal(countRoleHits(items, "经理"), 2);
  // Workstream D carries 审计 via inheritance but has no declaring row → not counted (still 2)
  // Workstream D经继承带「审计」，但无声明行 → 不计（仍只 2）
  assert.equal(resolveLedger(items).find((i) => i.title === "Workstream D")!.roles.join(","), "审计");
  assert.equal(countRoleHits(items, "审计"), 2);
  assert.equal(countRoleHits(items, "值班"), 0);
  assert.deepEqual(findRoleHits(items, "架构").map((i) => i.title), ["Project Gamma"]);
});

// Fixture uses Chinese ledger rows; assertions target hit-cell rewriting and byte conservation.
// 夹具用中文台账行，断言目标是命中单元格改写与字节守恒。
test("strip a role from hit rows only, preserving the preservation zone and non-hit rows byte-for-byte", () => {
  const lines = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "父项", "", "架构,安全", "", "", ""),
    ledRow("1.1", "子项", "XXX", "", "", "", ""),
    ledRow("2", "只有一词", "", "架构", "", "", ""),
    ledRow("3", "无关项", "P", "", "", "", ""),
    "",
    "- 父项的旧状态行（保留区原样）",
  ];
  const r = batchRemoveRole(lines, "架构");
  assert.equal(r.hits, 2);
  assert.deepEqual(r.lines, [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    // only 架构 removed
    // 只去掉 架构
    ledRow("1", "父项", "", "安全", "", "", ""),
    // child (inheriting item) untouched
    // 子项（继承项）不动
    ledRow("1.1", "子项", "XXX", "", "", "", ""),
    // single role → roles cell emptied
    // 单一角色 → 角色单元格清空
    ledRow("2", "只有一词", "", "", "", "", ""),
    ledRow("3", "无关项", "P", "", "", "", ""),
    "",
    "- 父项的旧状态行（保留区原样）",
  ]);
  const after = parseLedger("f", r.lines.join("\n"));
  assert.equal(countRoleHits(after, "架构"), 0);
  assert.equal(countRoleHits(after, "安全"), 1);
  // preservation zone byte-identical
  // 保留区逐字节不动
  assert.deepEqual(r.lines.slice(6), lines.slice(6));
});

// Fixture uses Chinese ledger rows; assertions target merge-on-rename semantics.
// 夹具用中文台账行，断言目标是改名并词的合并语义。
test("fold two-word references into the new name, deduplicating dual roles per item", () => {
  const lines = [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "A", "", "架构,安全", "", "", ""),
    ledRow("2", "B", "", "安全", "", "", ""),
    ledRow("3", "C", "", "架构", "", "", ""),
  ];
  const r = batchRenameRole(lines, "架构", "安全");
  // A and C hit
  // A、C 命中
  assert.equal(r.hits, 2);
  // A declares both words → references merged into one
  // A 同时声明两词 → 引用并为一处
  assert.equal(r.merged, true);
  assert.deepEqual(r.lines, [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "A", "", "安全", "", "", ""),
    ledRow("2", "B", "", "安全", "", "", ""),
    ledRow("3", "C", "", "安全", "", "", ""),
  ]);
  const items = parseLedger("f", r.lines.join("\n"));
  assert.equal(countRoleHits(items, "安全"), 3);
  assert.equal(countRoleHits(items, "架构"), 0);
  // plain rename without a co-occurring word: merged=false
  // 无并存词的普通改名：merged=false
  const r2 = batchRenameRole(lines, "安全", "质量");
  // A and B hit
  // A、B 命中
  assert.equal(r2.hits, 2);
  assert.equal(r2.merged, false);
  assert.deepEqual(r2.lines, [
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "A", "", "架构,质量", "", "", ""),
    ledRow("2", "B", "", "质量", "", "", ""),
    ledRow("3", "C", "", "架构", "", "", ""),
  ]);
});

// Fixture uses Chinese ledger data; assertions target hit-count conservation across replace.
// 夹具用中文台账数据，断言目标是替换前后命中计数守恒。
test("conserve per-role hit counts across replace, keeping the preservation zone and non-hit rows", () => {
  const lines = LEDGER_BODY.split("\n");
  const items = parseLedger("f", LEDGER_BODY);
  const universe = new Set<string>(["经理", "值班", "质量"]);
  for (const it of items) for (const x of it.fields.roles) universe.add(x);
  const before = new Map<string, number>();
  for (const w of universe) before.set(w, countRoleHits(items, w));
  const r = batchReplaceRole(lines, "安全", "审计");
  const after = parseLedger("f", r.lines.join("\n"));
  assert.equal(r.hits, before.get("安全"));
  for (const w of universe) {
    const expect =
      w === "安全"
        ? 0
        : w === "审计"
          ? (before.get("安全") ?? 0) + (before.get("审计") ?? 0)
          : before.get(w);
    assert.equal(countRoleHits(after, w), expect, `角色「${w}」命中计数不守恒`);
  }
  // preservation zone outside the table byte-identical (the bad-field tolerance sample survives)
  // 表格外的保留区逐字节不动（坏字段容错样例不丢）
  assert.deepEqual(r.lines.slice(11), lines.slice(11));
  assert.equal(after.find((i) => i.title === "Workstream F")!.fields.planEndDay, undefined);
  // no hits → returned unchanged
  // 无命中 → 原样返回
  assert.deepEqual(batchReplaceRole(lines, "不存在", "x"), { lines, hits: 0 });
});

// Fixture uses a Chinese ledger body and a zh role table; assertions target the error code raised for separator-bearing names.
// 夹具用中文台账正文与中文角色表，断言目标是含分隔符的角色名抛出的错误码。
test("a role name holding a separator is rejected on every entry point, while spaces stay allowed", () => {
  const code = (fn: () => unknown): string => {
    try {
      fn();
    } catch (e) {
      return (e as { code?: string }).code ?? "no-code";
    }
    return "no-throw";
  };
  const ledger = LEDGER_BODY.split("\n");
  const vocab = ["## 角色", "| 名称 | 说明 |", "|---|---|", "| 架构 | 一 |"];
  for (const bad of ["Smith, John", "a，b", "a、b", "a;b", "a；b"]) {
    assert.equal(code(() => addRole(vocab, bad)), "roleNameSeparator", `addRole 应拒绝 ${bad}`);
    assert.equal(code(() => renameRoleInConfig(vocab, "架构", bad)), "roleNameSeparator", `renameRoleInConfig 应拒绝 ${bad}`);
    assert.equal(code(() => batchReplaceRole(ledger, "安全", bad)), "roleNameSeparator", `batchReplaceRole 应拒绝 ${bad}`);
    assert.equal(code(() => batchRenameRole(ledger, "安全", bad)), "roleNameSeparator", `batchRenameRole 应拒绝 ${bad}`);
  }
  // rejected up front: the caller's lines are not touched
  // 前置拒绝：调用方的行不被改动
  const snapshot = JSON.stringify(vocab);
  code(() => addRole(vocab, "Smith, John"));
  assert.equal(JSON.stringify(vocab), snapshot);
  // spaces are part of the name and stay legal
  // 空格属于角色名，照旧合法
  assert.deepEqual(parseConfigRoles(addRole(vocab, "Security officer", "x").join("\n")).map((r) => r.name), [
    "架构",
    "Security officer",
  ]);
});

// ---------- Due-date lead reminders (scan scope / lead-day hits / anti-nag; pure functions) ----------
// ---------- 到期提前提醒（扫描口径/提前量命中/防骚扰，纯函数） ----------

/**
 * Reminder fixture: three items — 示例排查 (plan end 11-10, journal sets blocked), 整改 (11-20, no records), and an item with no plan
 *
 * 提醒夹具：三项——示例排查（计划结束 11-10，日志置阻塞）、整改（11-20 无记录）、无计划项
 */
const REMIND_LEDGER = [
  "# 台账",
  "",
  LEDGER_HEADER,
  LEDGER_ALIGN,
  ledRow("1", "示例排查", "XXX", "安全", "", "2026-11-01", "2026-11-10"),
  ledRow("2", "整改", "", "", "", "", "2026-11-20"),
  ledRow("3", "旧账", "", "", "", "", "2026-11-05"),
  ledRow("4", "无计划项", "", "", "", "", ""),
].join("\n");

const REMIND_JOURNAL = [
  "# 20261109~20261115（2026W46）",
  "",
  "## 20261110（星期二）",
  "### 示例排查",
  "- 阻塞",
].join("\n");

function remindWorld() {
  const items = parseLedger("Prism Log/台账.md", REMIND_LEDGER);
  const keys = new Set(items.map((i) => pathKey(i.parentPath.concat(i.title))));
  const days = parseJournalWeek(
    "Prism Log/20261109-20261115.md",
    "20261109-20261115",
    parseDay("2026-11-09"),
    REMIND_JOURNAL,
    keys,
  );
  return { resolved: resolveLedger(items), records: buildWorkRecords(days) };
}

// Pure preset invariants over numbers and id strings; no Chinese-shaped data under test.
// 纯预设不变式（数字与 id 串），不涉及中文形态数据。
test("keep REMIND_PRESETS ids unique, days descending positive integers, and text echo roundtrips consistent", () => {
  const ids = new Set(REMIND_PRESETS.map((p) => p.id));
  assert.equal(ids.size, REMIND_PRESETS.length);
  for (const p of REMIND_PRESETS) {
    assert.deepEqual(p.days, [...p.days].sort((a, b) => b - a));
    for (const d of p.days) assert.ok(Number.isInteger(d) && d > 0);
    assert.deepEqual(parseRemindLeadDays(p.days.join(",")), p.days);
  }
  assert.deepEqual(DEFAULT_REMIND_LEAD_DAYS, REMIND_PRESETS[0].days);
});

test("CJK and ASCII separators, dedup, descending normalization, invalid tokens ignored", () => {
  assert.deepEqual(parseRemindLeadDays("5,3,1"), [5, 3, 1]);
  assert.deepEqual(parseRemindLeadDays("1，3、5 7"), [7, 5, 3, 1]);
  // everything but non-negative integers is ignored
  // 非负整数以外全忽略
  assert.deepEqual(parseRemindLeadDays("5,5,abc,-2,3.5"), [5]);
  // 0 (due today) is allowed; the hit rule is trivially true for it anyway
  // 0（当天）允许，命中规则里本就恒真
  assert.deepEqual(parseRemindLeadDays("0"), [0]);
  assert.deepEqual(parseRemindLeadDays(""), []);
  assert.deepEqual(parseRemindLeadDays("abc"), []);
});

// Pure lead-day hit math on dates; no Chinese-shaped data under test.
// 纯提前量命中计算，不涉及中文形态数据。
test("always hit overdue and due-today; hit lead days only when listed", () => {
  const end = parseDay("2026-11-10");
  // overdue (independent of the lead-day list)
  // 逾期（与提前量列表无关）
  assert.equal(remindLeadHit(end, parseDay("2026-11-12"), []), -2);
  // due today
  // 当天
  assert.equal(remindLeadHit(end, parseDay("2026-11-10"), []), 0);
  assert.equal(remindLeadHit(end, parseDay("2026-11-05"), [5, 3, 1]), 5);
  // 4 days out is not in the preset
  // 4 天不在预案
  assert.equal(remindLeadHit(end, parseDay("2026-11-06"), [5, 3, 1]), null);
  // 6 days out has not reached the window
  // 6 天未到窗口
  assert.equal(remindLeadHit(end, parseDay("2026-11-04"), [5, 3, 1]), null);
});

test("overdue / due-today / lead-time copy", () => {
  assert.equal(remindLeadText(-2), "已逾期 2 天");
  assert.equal(remindLeadText(0), "今天到期");
  assert.equal(remindLeadText(3), "还有 3 天到期");
});

test("scan = plan end + derived status; blocked flagged, no plan excluded, not-yet-due silent, overdue first", () => {
  const { resolved, records } = remindWorld();
  // with lead days [5,3,1]: 整改 (11-20) lead=7 no hit; 示例排查 lead=-3 overdue hit, flagged blocked; 旧账 lead=-8 sorted first
  // 提前量 [5,3,1]：整改(11-20) lead=7 未命中；示例排查 lead=-3 逾期命中且标注阻塞；旧账 lead=-8 排最前
  const targets = collectDueReminders(resolved, records, parseDay("2026-11-13"), [5, 3, 1]);
  assert.deepEqual(
    targets.map((t) => [t.title, t.lead, t.blocked]),
    [
      ["旧账", -8, false],
      ["示例排查", -3, true],
    ],
  );
  // no plan end → not included
  // 无计划结束不参与
  assert.ok(!targets.some((t) => t.title === "无计划项"));
  // lead days widened to 7 → 整改 enters (reminded even when not started); overdue still sorted first
  // 提前量扩到 7 → 整改进入（未开始也提醒）；逾期仍排最前
  const wide = collectDueReminders(resolved, records, parseDay("2026-11-13"), [7, 3, 1]);
  assert.deepEqual(
    wide.map((t) => [t.title, t.lead]),
    [
      ["旧账", -8],
      ["示例排查", -3],
      ["整改", 7],
    ],
  );
  assert.deepEqual(wide.find((t) => t.title === "整改")!.path, ["整改"]);
  assert.equal(wide.find((t) => t.title === "整改")!.status, "未开始");
  assert.equal(wide.find((t) => t.title === "示例排查")!.planEnd, "2026-11-10");
  // due today (0) and overdue always hit — an empty lead list (the due-today + overdue preset) still reminds (the other two are already overdue by 11-20)
  // 当天到期(0)与逾期始终命中——空提前量（仅当天+逾期预案）也提醒（其余两项在 11-20 已逾期）
  const dueOnly = collectDueReminders(resolved, records, parseDay("2026-11-20"), []);
  assert.deepEqual(
    dueOnly.map((t) => [t.title, t.lead]),
    [
      ["旧账", -15],
      ["示例排查", -10],
      ["整改", 0],
    ],
  );
});

test("completed/done exempt; reopening restores reminders", () => {
  const ledger = [LEDGER_HEADER, LEDGER_ALIGN, ledRow("1", "乙", "", "", "", "", "2026-11-08")].join("\n");
  const worldOf = (marker: string, extra: string[] = []) => {
    const items = parseLedger("Prism Log/台账.md", ledger);
    const keys = new Set(items.map((i) => pathKey(i.parentPath.concat(i.title))));
    const lines = [
      "# 20261102~20261108（2026W45）",
      "",
      "## 20261105（星期四）",
      "### 乙",
      `- ${marker}`,
      ...extra,
    ];
    const days = parseJournalWeek(
      "Prism Log/20261102-20261108.md",
      "20261102-20261108",
      parseDay("2026-11-02"),
      lines.join("\n"),
      keys,
    );
    return { resolved: resolveLedger(items), records: buildWorkRecords(days) };
  };
  const dueDay = parseDay("2026-11-08");
  // due today but completed → exempt (完成/办结 treated alike)
  // 当天到期但已完成 → 豁免（完成/办结同词）
  const done = worldOf("完成");
  assert.equal(collectDueReminders(done.resolved, done.records, dueDay, [5, 3, 1]).length, 0);
  const closed = worldOf("办结");
  assert.equal(collectDueReminders(closed.resolved, closed.records, dueDay, [5, 3, 1]).length, 0);
  // a plain record after completion = reopen → reminders resume (in progress, lead=0)
  // 完成后再写普通记录 = 重开 → 恢复提醒（进行中，lead=0）
  const reopened = worldOf("完成", ["## 20261107（星期六）", "### 乙", "- 重开推进"]);
  const targets = collectDueReminders(reopened.resolved, reopened.records, dueDay, [5, 3, 1]);
  assert.equal(targets.length, 1);
  assert.equal(targets[0].status, "进行中");
  assert.equal(targets[0].lead, 0);
});

// Fixture uses Chinese ledger keys; assertions target once-per-day filtering and key pruning.
// 夹具用中文台账键，断言目标是一天一次的过滤与残留键清理。
test("remind at most once per day and prune stale remind-state keys", () => {
  const { resolved, records } = remindWorld();
  const today = parseDay("2026-11-13");
  const targets = collectDueReminders(resolved, records, today, [5, 3, 1]);
  assert.equal(targets.length, 2);
  // all reminded today → the Notice channel is fully silenced; the badge channel (raw collect) is unaffected by anti-nag
  // 今天全提醒过 → Notice 口径全静默；徽标口径（collect 原样）不受防骚扰影响
  const allToday: RemindState = {};
  for (const t of targets) allToday[t.key] = "2026-11-13";
  assert.equal(filterRemindedToday(targets, allToday, today).length, 0);
  assert.equal(collectDueReminders(resolved, records, today, [5, 3, 1]).length, targets.length);
  // reminded yesterday → reminded again today as usual
  // 昨天提醒过 → 今天照常提醒
  const yesterday: RemindState = {};
  for (const t of targets) yesterday[t.key] = "2026-11-12";
  assert.equal(filterRemindedToday(targets, yesterday, today).length, targets.length);
  // partly reminded → only the rest are reminded
  // 部分提醒过 → 只提醒剩下的
  const partial: RemindState = {};
  partial[targets[0].key] = "2026-11-13";
  assert.deepEqual(
    filterRemindedToday(targets, partial, today).map((t) => t.key),
    targets.slice(1).map((t) => t.key),
  );
  // pruning: keys no longer present in the ledger (renamed/removed items) are dropped
  // 残留清理：台账里已不存在的键（改名/删项）不再保留
  const pruned = pruneRemindState({ ...allToday, "不存在的项": "2026-11-13" }, resolved.map((i) => i.key));
  assert.deepEqual(
    Object.keys(pruned).sort(),
    targets.map((t) => t.key).sort(),
  );
});

// ---------- Weekly journal maintenance pass (heading scan / shell cleanup / sort / insert / compose) ----------
// ---------- 周记维护 pass（标题扫描 / 清壳 / 排序 / 插位 / 组合） ----------

/**
 * "Today" for the maintenance-pass tests = 2026-11-11 (Wednesday, inside W46)
 *
 * 维护 pass 用例的"今天" = 2026-11-11（周三，W46 周内）
 */
const SHELL_TODAY = "20261111";

// Asserts a numeric constant; no fixture data involved.
// 断言数值常量，不涉及夹具数据。
test("default SHELL_EXEMPT_DAYS to 1 (only today exempt; yesterday and earlier in cleanup scope), constant centralized", () => {
  assert.equal(SHELL_EXEMPT_DAYS, 1);
});

// Fixture uses a Chinese journal body; assertions target line classification and region indexes.
// 夹具用中文周记正文，断言目标是行分类与区间行号。
test("classify day sections into heading blocks, owned lines, free lines, and blanks with skip-level path recognition", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3: ownerless free line
    // 3 无主自由行
    "开日先写一段散文",
    // Line 4: ownerless blank line
    // 4 无主空行
    "",
    // Line 5
    // 5
    "### 项A",
    // Line 6
    // 6
    "- 内容1",
    // Line 7: free line under 项A (prose-anchored)
    // 7 项A 名下自由行（散文锚定）
    "块内夹缝散文",
    // Line 8: skip-level (### → #####), parent = 项A
    // 8 越级（### → #####），父 = 项A
    "##### 项A子",
    // Line 9
    // 9
    "- 子内容",
    // Line 10: blank line under 项A子
    // 10 项A子 名下空行
    "",
    // Line 11
    // 11
    "### 项B",
    // Line 12
    // 12
    "- 内容2",
    // Line 13: blank line under 项B
    // 13 项B 名下空行
    "",
    // Line 14
    // 14
    "## 20261110（星期二）",
    // Line 15
    // 15
    "### 项C",
  ];
  const secs = scanJournalDaySections(lines, MON);
  assert.equal(secs.length, 2);
  const d1 = secs[0];
  assert.equal(d1.day, parseDay("2026-11-09"));
  assert.equal(d1.dayLine, 2);
  assert.equal(d1.dayEnd, 14);
  assert.equal(d1.blocks.length, 2);
  const a = d1.blocks[0];
  assert.deepEqual(a.path, ["项A"]);
  assert.equal(a.titleLine, 5);
  assert.equal(a.level, 1);
  // "owned" region ends at the next heading
  // "名下"到下一标题为止
  assert.equal(a.regionEnd, 8);
  assert.deepEqual(a.contentLines, [6]);
  assert.deepEqual(a.freeLines, [7]);
  assert.deepEqual(a.blankLines, []);
  assert.equal(a.children.length, 1);
  const aChild = a.children[0];
  // skip-level recognition: the parent chain follows stack semantics (path matching ignores levels)
  // 越级互认：父链按栈语义（路径匹配不依赖级别）
  assert.deepEqual(aChild.path, ["项A", "项A子"]);
  assert.equal(aChild.regionEnd, 11);
  assert.deepEqual(aChild.contentLines, [9]);
  assert.deepEqual(aChild.blankLines, [10]);
  const b = d1.blocks[1];
  assert.equal(b.titleLine, 11);
  // the last block's owned region runs to the end of the day section
  // 末块名下到日小节尾
  assert.equal(b.regionEnd, 14);
  assert.deepEqual(b.contentLines, [12]);
  assert.deepEqual(b.blankLines, [13]);
  // ownerless free lines + in-block prose = the full category-3 list
  // 无主自由行 + 块内散文 = 三分类③全清单
  assert.deepEqual(d1.freeLines, [3, 7]);
  // ownerless blank lines (pinned in place)
  // 无主空行（钉原位）
  assert.deepEqual(d1.looseBlanks, [4]);
  const d2 = secs[1];
  assert.equal(d2.dayLine, 14);
  assert.equal(d2.dayEnd, 16);
  assert.equal(d2.blocks.length, 1);
});

// Fixture uses Chinese journal lines; assertions target removal ranges and byte conservation.
// 夹具用中文周记行，断言目标是删除区间与字节守恒。
test("remove past-day shells, exempt the current day, and keep every other line byte-identical", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3: past-day shell → removed
    // 3 既往日壳 → 删
    "### 昨天的壳",
    // Line 4: today
    // 4 当日
    "## 20261111（星期三）",
    // Line 5: today's shell → exempt, not removed (anti-flap rule)
    // 5 当日壳 → 豁免不删（防抖动规则）
    "### 今天的壳",
  ];
  const r = findBareShells(lines, MON, SHELL_TODAY);
  assert.deepEqual(r.ranges, [{ start: 3, end: 4 }]);
  assert.equal(r.shellCount, 1);
  const applied = applyShellCleanup(lines, r.ranges);
  assert.equal(applied.changed, true);
  assert.deepEqual(applied.lines, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "## 20261111（星期三）",
    "### 今天的壳",
  ]);
  // no shells to remove → input returned as-is (byte-level identity)
  // 无壳可删 → 原文返回（字节级恒等）
  const none = applyShellCleanup(lines, []);
  assert.equal(none.changed, false);
  assert.deepEqual(none.lines, lines);
});

// Fixture uses Chinese journal headings; assertions target recursive branch pruning.
// 夹具用中文周记标题，断言目标是递归整枝。
test("prune shell branches recursively, merging a parent that turns bare in the same pass", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 父壳",
    // Line 4
    // 4
    "#### 子壳1",
    // Line 5
    // 5
    "#### 子壳2",
    // Line 6
    // 6
    "### 存活块",
    // Line 7
    // 7
    "- 有内容",
  ];
  const r = findBareShells(lines, MON, SHELL_TODAY);
  // one contiguous range for the whole branch (parent + two children)
  // 整枝一个连续区间（父 + 两子）
  assert.deepEqual(r.ranges, [{ start: 3, end: 6 }]);
  // three shell headings
  // 三个壳标题
  assert.equal(r.shellCount, 3);
  assert.deepEqual(applyShellCleanup(lines, r.ranges).lines, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 存活块",
    "- 有内容",
  ]);
});

// Fixture uses Chinese journal headings with empty `- ` lines; assertions target false-shell protection.
// 夹具用带空 `- ` 行的中文周记标题，断言目标是假壳保护。
test("protect headings owning only an empty `- ` line from shell cleanup", () => {
  const lines = [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 假壳",
    // an empty `- ` line also counts as a content line
    // 空 `- ` 行也是内容行
    "- ",
    "### 真壳",
  ];
  const r = findBareShells(lines, MON, SHELL_TODAY);
  // only the true shell enters the branch
  // 只有真壳入枝
  assert.deepEqual(r.ranges, [{ start: 5, end: 6 }]);
  assert.equal(r.shellCount, 1);
  assert.deepEqual(applyShellCleanup(lines, r.ranges).lines, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 假壳",
    "- ",
  ]);
});

// Fixture uses Chinese prose between shells; assertions target prose conservation and range split.
// 夹具用夹在壳之间的中文随笔，断言目标是随笔守恒与区间划分。
test("keep prose byte-identical while removing headings that own prose but no content", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 有散文的标题",
    // Line 4: prose → day miscellany, not work-item content (scope)
    // 4 散文 → 当日随笔，不构成工作项内容（口径）
    "这是一段随笔。",
    // Line 5
    // 5
    "### 纯壳",
  ];
  const r = findBareShells(lines, MON, SHELL_TODAY);
  assert.deepEqual(r.ranges, [
    { start: 3, end: 4 },
    { start: 5, end: 6 },
  // prose sandwiched between two shells → two contiguous ranges; the prose line is inside neither
  // 散文夹在两壳之间 → 两个连续区间，散文行不在任何区间内
  ]);
  assert.equal(r.shellCount, 2);
  const applied = applyShellCleanup(lines, r.ranges).lines;
  assert.deepEqual(applied, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "这是一段随笔。",
  ]);
  // prose preserved byte-for-byte (pinned in place)
  // 随笔逐字节守恒（钉原位）
  assert.ok(applied.includes("这是一段随笔。"));
});

// Fixture uses Chinese journal lines across days; assertions target exemption-window shifts.
// 夹具用跨多日的中文周记行，断言目标是豁免窗平移。
test("leave day headings alone and shift the exemption window with today", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2: today-2 → cleaned
    // 2 today-2 → 清
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 壳1",
    // Line 4: today-1 (yesterday) → cleaned (only today exempt, "clean the next day")
    // 4 today-1（昨日）→ 清（仅当日豁免，"次日清"）
    "## 20261110（星期二）",
    // Line 5
    // 5
    "### 壳2",
    // Line 6: today → exempt
    // 6 today → 豁免
    "## 20261111（星期三）",
    // Line 7
    // 7
    "### 壳3",
  ];
  const r = findBareShells(lines, MON, SHELL_TODAY);
  assert.deepEqual(r.ranges, [
    { start: 3, end: 4 },
    { start: 5, end: 6 },
  ]);
  assert.equal(r.shellCount, 2);
  const applied = applyShellCleanup(lines, r.ranges).lines;
  assert.deepEqual(applied, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "## 20261110（星期二）",
    "## 20261111（星期三）",
    "### 壳3",
  ]);
  // all three day-heading lines kept verbatim (day headings never enter a branch)
  // 三个日标题行全部原样保留（日标题永不入枝）
  assert.deepEqual(
    applied.filter((l) => /^## /.test(l)),
    ["## 20261109（星期一）", "## 20261110（星期二）", "## 20261111（星期三）"],
  );
  // the exemption window shifts with today (the midnight crossing is explicit): with today = 11-12, yesterday 11-11 also enters cleanup scope
  // 豁免窗随 today 平移（跨零点明示）：today = 11-12 时昨日 11-11 也入清壳范围
  const r2 = findBareShells(lines, MON, "20261112");
  assert.deepEqual(r2.ranges, [
    { start: 3, end: 4 },
    { start: 5, end: 6 },
    { start: 7, end: 8 },
  ]);
  assert.equal(r2.shellCount, 3);
});

// Fixture uses Chinese journal blocks; assertions target subtree moves and line-order conservation.
// 夹具用中文周记块，断言目标是子树搬移与行序守恒。
test("sort a day section by ledger order, moving subtrees whole with intra-block line order intact", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 甲",
    // Line 4
    // 4
    "- 甲内容",
    // Line 5
    // 5
    "#### 甲子",
    // Line 6
    // 6
    "- 甲子内容",
    // Line 7
    // 7
    "### 乙",
    // Line 8
    // 8
    "- 乙内容",
    // Line 9
    // 9
    "#### 乙子",
    // Line 10
    // 10
    "- 乙子内容",
  ];
  const order = [pathKey(["乙"]), pathKey(["乙", "乙子"]), pathKey(["甲"]), pathKey(["甲", "甲子"])];
  const r = sortDaySection(lines, MON, parseDay("2026-11-09"), order);
  assert.equal(r.changed, true);
  assert.deepEqual(r.lines, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 乙",
    "- 乙内容",
    "#### 乙子",
    "- 乙子内容",
    "### 甲",
    "- 甲内容",
    "#### 甲子",
    "- 甲子内容",
  ]);
});

// Fixture uses Chinese journal headings; assertions target stable orphan ordering.
// 夹具用中文周记标题，断言目标是孤儿的稳定排序。
test("send orphans to the end in stable original order", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 孤儿甲",
    "- 甲",
    // Line 5
    // 5
    "### 已关联",
    "- 关",
    // Line 7
    // 7
    "### 孤儿乙",
    "- 乙",
    // Line 9
    // 9
    "### 排头",
    "- 头",
  ];
  const order = [pathKey(["排头"]), pathKey(["已关联"])];
  const r = sortDaySection(lines, MON, parseDay("2026-11-09"), order);
  assert.equal(r.changed, true);
  assert.deepEqual(
    r.lines.filter((l) => /^### /.test(l)),
    // linked items first, orphans last in their original relative order
    // 已关联在前、孤儿殿后保原序
    ["### 排头", "### 已关联", "### 孤儿甲", "### 孤儿乙"],
  );
  // empty ledger order = all orphans → already relatively ordered → input returned as-is
  // 空台账序 = 全孤儿 → 已相对有序 → 原文返回
  assert.deepEqual(sortDaySection(lines, MON, parseDay("2026-11-09"), []), {
    lines,
    changed: false,
  });
});

// Fixture uses Chinese journal blocks with prose; assertions target pinned absolute line numbers.
// 夹具用夹随笔的中文周记块，断言目标是随笔绝对行号钉死。
test("pin prose lines between blocks in place while sorting around them", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 丙",
    // Line 4
    // 4
    "- 丙内容",
    // Line 5: free line
    // 5 自由行
    "随笔钉在这里",
    // Line 6
    // 6
    "### 丁",
    // Line 7
    // 7
    "- 丁内容",
  ];
  const order = [pathKey(["丁"]), pathKey(["丙"])];
  const r = sortDaySection(lines, MON, parseDay("2026-11-09"), order);
  assert.equal(r.changed, true);
  assert.deepEqual(r.lines, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 丁",
    "- 丁内容",
    // line 5 stays put
    // 行号 5 不动
    "随笔钉在这里",
    "### 丙",
    "- 丙内容",
  ]);
  // re-parsing after the sort: the prose still belongs to the day (under no work item)
  // 排序后解析：随笔仍归当日（不进任何工作项名下）
  const days = parseJournalWeek("f", weekFileName(MON), MON, r.lines.join("\n"), new Set(order));
  assert.deepEqual(days[0].prose, ["随笔钉在这里"]);
});

// Fixture uses Chinese journal lines; assertions target untouched adjacent day sections.
// 夹具用中文周记行，断言目标是相邻日小节零改动。
test("leave day headings and adjacent days untouched while sorting", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2: adjacent day — untouched
    // 2 相邻日——不动
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 甲",
    "- 甲",
    // Line 5
    // 5
    "",
    // Line 6: target day
    // 6 目标日
    "## 20261110（星期二）",
    // Line 7
    // 7
    "### 乙",
    "- 乙",
    // Line 9
    // 9
    "### 丙",
    "- 丙",
  ];
  const order = [pathKey(["甲"]), pathKey(["丙"]), pathKey(["乙"])];
  const r = sortDaySection(lines, MON, parseDay("2026-11-10"), order);
  assert.equal(r.changed, true);
  // the leading section and the target day heading byte-identical
  // 前段与目标日标题逐字节不动
  assert.deepEqual(r.lines.slice(0, 7), lines.slice(0, 7));
  assert.deepEqual(r.lines.slice(7), ["### 丙", "- 丙", "### 乙", "- 乙"]);
  assert.equal(r.lines[2], "## 20261109（星期一）");
  assert.equal(r.lines[6], "## 20261110（星期二）");
});

// Fixture uses Chinese journal blocks; assertions target intra-block line conservation.
// 夹具用中文周记块，断言目标是块内行守恒。
test("keep intra-block line order intact, moving interleaved blank lines with the block", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 甲",
    // Line 4
    // 4
    "- 第一条",
    // Line 5
    // 5
    "",
    // Line 6
    // 6
    "- 第二条",
    // Line 7
    // 7
    "### 乙",
    // Line 8
    // 8
    "- 乙一",
  ];
  const order = [pathKey(["乙"]), pathKey(["甲"])];
  const r = sortDaySection(lines, MON, parseDay("2026-11-09"), order);
  assert.equal(r.changed, true);
  assert.deepEqual(r.lines, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 乙",
    "- 乙一",
    "### 甲",
    "- 第一条",
    "",
    // the blank line travels with its block; the two content lines keep their relative order
    // 空行随块走，两条内容相对顺序不动
    "- 第二条",
  ]);
});

// Fixture uses a valid nested ledger and journal headings; assertions target cross-recognition by path.
// 夹具用合法嵌套的台账与周记标题，断言目标是按路径互认。
test("recognize nested paths, matching ordinals by ledger-resolved full path", () => {
  const ledgerBody = [
    "# 台账",
    "",
    "| 层级编号 | 工作项 | 项目 | 角色 | 类型 | 计划开始 | 计划结束 |",
    "|---|---|---|---|---|---|---|",
    "| 1 | 其他 | 项目A |  |  |  |  |",
    "| 2 | Project Alpha | XXX |  |  |  |  |",
    "| 2.1 | 工作流F |  |  |  |  |  |",
  ].join("\n");
  const items = parseLedger("Prism Log/台账.md", ledgerBody);
  const order = items.map((i) => pathKey(i.parentPath.concat(i.title)));
  assert.deepEqual(items[2].parentPath, ["Project Alpha"]);

  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### Project Alpha",
    // Line 4
    // 4
    "- 示例内容甲",
    // Line 5: journal-side skip-level (### → #####), path = [Project Alpha, 工作流F]
    // 5 周记侧越级（### → #####），路径 = [Project Alpha, 工作流F]
    "##### 工作流F",
    // Line 6
    // 6
    "- 示例内容乙",
    // Line 7
    // 7
    "### 其他",
    // Line 8
    // 8
    "- 其他内容",
  ];
  const r = sortDaySection(lines, MON, parseDay("2026-11-09"), order);
  assert.equal(r.changed, true);
  assert.deepEqual(r.lines.slice(3), [
    "### 其他",
    "- 其他内容",
    // ordinals matched by the recognized path
    // 序数按互认路径匹配
    "### Project Alpha",
    "- 示例内容甲",
    // the skip-level child block moves with its parent as one piece
    // 越级子块随父整块搬移
    "##### 工作流F",
    "- 示例内容乙",
  ]);
});

// Fixture uses Chinese journal headings; assertions target ledger-order insert position.
// 夹具用中文周记标题，断言目标是按台账序的插位。
test("insert new headings before the first same-level item later in ledger order, not at EOF", () => {
  const base = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3: clicked item 5 first (content written)
    // 3 先点 5（写了内容）
    "### 需求5",
    // Line 4
    // 4
    "- 五的内容",
  ];
  const order = [
    pathKey(["需求1"]),
    pathKey(["需求2"]),
    pathKey(["需求3"]),
    pathKey(["需求4"]),
    pathKey(["需求5"]),
  ];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["需求2"], order);
  assert.deepEqual(r.lines, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    // clicking item 2 (ledger order 2) inserts its heading right before item 5
    // 点击台账序为 2 的项，其标题就插在项 5 之前
    "### 需求2",
    "### 需求5",
    "- 五的内容",
  ]);
  // rule 1: end of the newly inserted target heading
  // 规则①：新插目标标题行末
  assert.equal(r.cursorLine, 3);
  assert.equal(r.cursorCh, "### 需求2".length);
});

// Fixture uses Chinese journal lines; assertions target group-end insertion past blanks.
// 夹具用中文周记行，断言目标是越过空行的组末插位。
test("insert at the group end past trailing blank lines when no later sibling exists", () => {
  const base = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 需求1",
    // Line 4
    // 4
    "- 一的内容",
    // Line 5: section-trailing blank line
    // 5 小节尾空行
    "",
    // Line 6
    // 6
    "## 20261110（星期二）",
    // Line 7
    // 7
    "### 项B",
  ];
  const order = [pathKey(["需求1"]), pathKey(["需求5"])];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["需求5"], order);
  assert.deepEqual(r.lines.slice(3, 8), [
    "### 需求1",
    "- 一的内容",
    // inserted before the trailing blank line (group end = the same point as the default)
    // 插在尾部空行之前（组末尾 = 缺省同点）
    "### 需求5",
    "",
    "## 20261110（星期二）",
  ]);
  assert.equal(r.cursorLine, 5);
  assert.equal(r.cursorCh, "### 需求5".length);
});

// Fixture uses Chinese journal headings; assertions target orphan sentinel ordering.
// 夹具用中文周记标题，断言目标是孤儿哨兵序。
test("treat orphans as maximal order: linked items insert before them, new orphans go last", () => {
  const base = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 孤儿A",
    // Line 4
    // 4
    "- A",
  ];
  const order = [pathKey(["已关联"])];
  // linked (ord 0) < orphan (sentinel) → inserted before the orphan
  // 已关联（ord 0）< 孤儿（哨兵）→ 插到孤儿之前
  const r1 = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["已关联"], order);
  assert.deepEqual(r1.lines.slice(3), ["### 已关联", "### 孤儿A", "- A"]);
  assert.equal(r1.cursorLine, 3);
  // a new orphan (sentinel) → nothing later → group end (after 孤儿A, relative order preserved)
  // 新孤儿（哨兵）→ 无更靠后者 → 组末尾（孤儿A 之后，彼此保相对序）
  const r2 = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["孤儿B"], order);
  assert.deepEqual(r2.lines.slice(3), ["### 孤儿A", "- A", "### 孤儿B"]);
  assert.equal(r2.cursorLine, 5);
});

// Fixture uses Chinese journal headings; assertions target ancestor-chain insertion.
// 夹具用中文周记标题，断言目标是祖先链逐级插位。
test("insert missing ancestor levels one by one: parent by its own order, child under it", () => {
  const base = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 父乙",
    // Line 4
    // 4
    "- 乙内容",
    // Line 5
    // 5
    "### 父甲",
    // Line 6
    // 6
    "- 甲内容",
  ];
  const order = [
    pathKey(["父乙"]),
    pathKey(["父丙"]),
    pathKey(["父丙", "子小"]),
    pathKey(["父甲"]),
  ];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["父丙", "子小"], order);
  assert.deepEqual(r.lines, [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 父乙",
    "- 乙内容",
    // 父丙 (ord 1) inserted before 父甲 (ord 3)
    // 父丙（ord 1）插到父甲（ord 3）之前
    "### 父丙",
    // 子小 inserted under the just-inserted 父丙 (empty group → right after the parent heading)
    // 子小插在刚插的父丙名下（组空 → 紧随父标题）
    "#### 子小",
    "### 父甲",
    "- 甲内容",
  ]);
  // target heading = 子小 (rule 1)
  // 目标标题 = 子小（规则①）
  assert.equal(r.cursorLine, 6);
  assert.equal(r.cursorCh, "#### 子小".length);
});

// Fixture uses Chinese journal headings; assertions target cursor line/ch positions.
// 夹具用中文周记标题，断言目标是光标行/列位置。
test("regression-test the cursor rules: rule 2 heading EOL, rule 3 last content line EOL", () => {
  const order = [pathKey(["项A"]), pathKey(["项B"])];
  // rule 1 (end of the newly inserted target) is covered by the previous test; rule 2: target exists with no direct content → zero-line change
  // 规则①（新插目标行末）已由上一用例覆盖；②目标已存在且名下无直属内容 → 零行变更
  const base2 = [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 项A",
    "#### 项A子",
    "- 子内容",
  ];
  const r2 = upsertDayEntry(base2, MON, parseDay("2026-11-09"), ["项A"], order);
  // zero-line change (no reordering just because an order was passed — sorting belongs to the maintenance pass)
  // 零行变更（不因传序而重排——排序是维护 pass 的事）
  assert.deepEqual(r2.lines, base2);
  // rule 2: end of the heading line
  // 规则②：标题行末
  assert.equal(r2.cursorLine, 3);
  assert.equal(r2.cursorCh, "### 项A".length);
  // rule 3: target exists with content → zero-line change; cursor = end of the last content line (skipping trailing blank lines)
  // ③目标已存在且名下有内容 → 零行变更，光标 = 内容最后一行行末（跳过块尾空行）
  const base3 = [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 项A",
    "- 第一条",
    "",
    "- 第二条",
    "",
  ];
  const r3 = upsertDayEntry(base3, MON, parseDay("2026-11-09"), ["项A"], order);
  assert.deepEqual(r3.lines, base3);
  // rule 3: end of the true last content line
  // 规则③：真末条内容行行末
  assert.equal(r3.cursorLine, 6);
  assert.equal(r3.cursorCh, "- 第二条".length);
});

// Fixture uses Chinese journal lines; assertions target computed insert positions.
// 夹具用中文周记行，断言目标是计算的插位行号。
test("computeInsertPosition: mid-group insert, group end past blanks, -1 on missing day or broken chain", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 甲",
    "- 甲",
    // Line 5
    // 5
    "",
    // Line 6
    // 6
    "### 乙",
    "- 乙",
    // Line 8
    // 8
    "",
    // Line 9
    // 9
    "## 20261110（星期二）",
  ];
  const order = [pathKey(["甲"]), pathKey(["新项"]), pathKey(["乙"])];
  // 新项 (ord 1): the first same-level item with a later ledger order = 乙 (ord 2) → inserted before its heading line
  // 新项（ord 1）：同级第一个台账序靠后 = 乙（ord 2）→ 插其标题行之前
  assert.equal(computeInsertPosition(lines, MON, parseDay("2026-11-09"), [], "新项", order), 6);
  // 新项 has the maximal order → group end, past the section-trailing blank line (line 8)
  // 新项为最大序 → 组末尾，越过小节尾部空行（行 8）
  assert.equal(
    computeInsertPosition(lines, MON, parseDay("2026-11-09"), [], "最大序新项", order),
    8,
  );
  // empty ledger order = all orphans → group end
  // 空台账序 = 全孤儿 → 组末尾
  assert.equal(computeInsertPosition(lines, MON, parseDay("2026-11-09"), [], "任一项", []), 8);
  // day missing / parent chain broken → -1 (the caller is responsible for up-front validation)
  // 日缺失 / 父链断裂 → -1（调用方负责前置校验）
  assert.equal(computeInsertPosition(lines, MON, parseDay("2026-11-15"), [], "x", order), -1);
  assert.equal(
    computeInsertPosition(lines, MON, parseDay("2026-11-09"), ["不存在的父"], "子", order),
    -1,
  );
  // parent container exists: the child is inserted at the matching position within the parent's same-level group
  // 父容器存在：子插到父块名下同级组的对应位置
  const withParent = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3
    // 3
    "### 父",
    // Line 4
    // 4
    "#### 子1",
    "- s1",
    // Line 6
    // 6
    "#### 子2",
  ];
  const order2 = [
    pathKey(["父"]),
    pathKey(["父", "子1"]),
    pathKey(["父", "子1.5"]),
    pathKey(["父", "子2"]),
  ];
  assert.equal(
    computeInsertPosition(withParent, MON, parseDay("2026-11-09"), ["父"], "子1.5", order2),
    // 子2 (ord 3) is the first same-level block with a later ledger order → inserted before its heading line
    // 子2（ord 3）是第一个台账序靠后的同级块 → 插其标题行之前
    6,
  );
  assert.equal(
    computeInsertPosition(withParent, MON, parseDay("2026-11-09"), ["父"], "子3", order2),
    // 子3 has the maximal order → group end (end of the parent block = EOF)
    // 子3 为最大序 → 组末尾（父块名下末尾 = EOF）
    7,
  );
});

// Fixture uses Chinese journal lines; assertions target default vs empty-order equivalence.
// 夹具用中文周记行，断言目标是缺省与空序行为一致。
test("treat ledgerOrder=[] (all orphans) byte-identically to the default path", () => {
  const base = [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 旧项",
    "- x",
    "",
  ];
  const withDefault = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["新项"]);
  const withEmpty = upsertDayEntry(base, MON, parseDay("2026-11-09"), ["新项"], []);
  // lines and cursor exactly equal
  // 行与光标完全一致
  assert.deepEqual(withEmpty, withDefault);
});

// Fixture uses Chinese journal lines; assertions target the path=[] jump-to-today behavior.
// 夹具用中文周记行，断言目标是 path=[] 跳到今天小节的行为。
test("keep the path=[] jump-to-today behavior unchanged when an order is supplied", () => {
  const base = [W46_HEADER, "", "## 20261109（星期一）", "### 项A", "- x"];
  const r = upsertDayEntry(base, MON, parseDay("2026-11-09"), [], [pathKey(["项A"])]);
  // zero-line change
  // 零行变更
  assert.deepEqual(r.lines, base);
  // cursor = end of the day heading line
  // 光标 = 日标题行末
  assert.equal(r.cursorLine, 2);
  assert.equal(r.cursorCh, "## 20261109（星期一）".length);
});

// Fixture uses Chinese journal lines; assertions target composed-pass flags and output.
// 夹具用中文周记行，断言目标是组合 pass 的标记与输出。
test("run shell cleanup then sorting in one pass with correct changed/removedShellCount", () => {
  const lines = [
    // Line 0
    // 0
    W46_HEADER,
    // Line 1
    // 1
    "",
    // Line 2
    // 2
    "## 20261109（星期一）",
    // Line 3: past-day shell → removed
    // 3 既往日壳 → 删
    "### 壳",
    // Line 4
    // 4
    "## 20261110（星期二）",
    // Line 5: out of order
    // 5 乱序
    "### 乙",
    "- 乙内容",
    // Line 7
    // 7
    "### 甲",
    "- 甲内容",
  ];
  const order = [pathKey(["甲"]), pathKey(["乙"])];
  const body = lines.join("\n");
  const r = maintenancePass(body, MON, SHELL_TODAY, order);
  assert.equal(r.changed, true);
  assert.equal(r.cleaned, true);
  assert.equal(r.sorted, true);
  assert.equal(r.removedShellCount, 1);
  assert.deepEqual(r.text.split("\n"), [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "## 20261110（星期二）",
    "### 甲",
    "- 甲内容",
    "### 乙",
    "- 乙内容",
  ]);
});

test("maintenance: order day sections chronologically before sorting work items", () => {
  const lines = [
    W46_HEADER,
    "",
    "## 20261110（星期二）",
    "### 乙",
    "- 乙内容",
    "",
    "## 20261109（星期一）",
    "### 甲",
    "- 甲内容",
  ];
  const order = [pathKey(["甲"]), pathKey(["乙"])];
  const r = maintenancePass(lines.join("\n"), MON, SHELL_TODAY, order);
  assert.equal(r.changed, true);
  assert.equal(r.sorted, true);
  assert.deepEqual(r.text.split("\n"), [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 甲",
    "- 甲内容",
    "",
    "## 20261110（星期二）",
    "### 乙",
    "- 乙内容",
  ]);
  // idempotent: second pass is byte-identical and reports no change
  // 幂等：第二遍字节恒等且无变化
  const r2 = maintenancePass(r.text, MON, SHELL_TODAY, order);
  assert.equal(r2.changed, false);
  assert.equal(r2.text, r.text);
});

test("maintenance: leave day sections untouched when a non-day H2 cuts between them", () => {
  const lines = [
    W46_HEADER,
    "",
    "## 20261110（星期二）",
    "### 乙",
    "- 乙内容",
    "",
    "## 备注",
    "说明文字",
    "",
    "## 20261109（星期一）",
    "### 甲",
    "- 甲内容",
  ];
  const body = lines.join("\n");
  const r = maintenancePass(body, MON, SHELL_TODAY, [pathKey(["甲"]), pathKey(["乙"])]);
  assert.equal(r.changed, false);
  assert.equal(r.text, body);
});

// Fixture uses Chinese journal lines; assertions target idempotence and byte identity.
// 夹具用中文周记行，断言目标是幂等与字节恒等。
test("converge shell cleanup in three passes with idempotent changed flags and byte identity", () => {
  const lines = [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 壳",
    "### 甲",
    "- 甲内容",
  ];
  const order = [pathKey(["甲"])];
  const body = lines.join("\n");
  const r1 = maintenancePass(body, MON, SHELL_TODAY, order);
  assert.equal(r1.changed, true);
  assert.equal(r1.cleaned, true);
  // 甲 already in order
  // 甲已有序
  assert.equal(r1.sorted, false);
  assert.equal(r1.removedShellCount, 1);
  const r2 = maintenancePass(r1.text, MON, SHELL_TODAY, order);
  assert.equal(r2.changed, false);
  assert.equal(r2.removedShellCount, 0);
  // byte-identical
  // 字节恒等
  assert.equal(r2.text, r1.text);
  const r3 = maintenancePass(r2.text, MON, SHELL_TODAY, order);
  assert.equal(r3.changed, false);
  // three passes converge to the same result
  // 三连定点
  assert.equal(r3.text, r1.text);
  // with no changes the output equals the input byte-for-byte (the original string returned as-is, zero normalization)
  // 无变化时输出与输入逐字节相等（原字符串原样返回，零归一化）
  const clean = [W46_HEADER, "", "## 20261109（星期一）", "### 甲", "- 甲内容", ""].join("\n");
  const rClean = maintenancePass(clean, MON, SHELL_TODAY, order);
  assert.equal(rClean.changed, false);
  assert.equal(rClean.text, clean);
});

// Fixture uses Chinese journal lines; assertions target sort idempotence.
// 夹具用中文周记行，断言目标是排序幂等。
test("make sorting idempotent: the second pass returns changed=false byte-identically", () => {
  const lines = [
    W46_HEADER,
    "",
    "## 20261109（星期一）",
    "### 乙",
    "- 乙",
    "### 甲",
    "- 甲",
  ];
  const order = [pathKey(["甲"]), pathKey(["乙"])];
  const r1 = sortDaySection(lines, MON, parseDay("2026-11-09"), order);
  assert.equal(r1.changed, true);
  const r2 = sortDaySection(r1.lines, MON, parseDay("2026-11-09"), order);
  assert.equal(r2.changed, false);
  assert.deepEqual(r2.lines, r1.lines);
});

// ---------- Gantt hide-completed filter + status-line insertion ----------
// ---------- 甘特隐藏已完成过滤 + 状态行插入 ----------

function ganttRow(path: string[], status: GanttRow["status"]): GanttRow {
  return {
    key: pathKey(path),
    path,
    title: path[path.length - 1],
    depth: path.length - 1,
    project: "",
    roles: [],
    type: "",
    status,
    weeks: [],
    touchDays: [],
    ledgerFile: "Ledger.md",
    ledgerLine: 1,
    fields: { roles: [] },
  };
}

test("hide completed: active rows kept; completed leaf hidden; completed parent of an active child kept; completed-only subtree hidden", () => {
  const rows = [
    ganttRow(["A"], "进行中"),
    ganttRow(["A", "A1"], "已完成"),
    ganttRow(["A", "A2"], "进行中"),
    ganttRow(["B"], "已完成"),
    ganttRow(["B", "B1"], "已完成"),
    ganttRow(["C"], "已完成"),
    ganttRow(["C", "C1"], "未开始"),
  ];
  const kept = keepKeysHidingCompleted(rows);
  // A1 hidden (completed leaf); A stays as ancestor of A and A2; B/B1 both hidden (completed-only
  // subtree); C stays as the ancestor chain of active C1.
  // A1 隐藏（已完成叶子）；A 因自身与 A2 活跃保留；B/B1 纯已完成子树整体隐藏；
  // C 作为活跃 C1 的祖先链保留。
  assert.deepEqual(
    [...kept].sort(),
    [
      pathKey(["A"]),
      pathKey(["A", "A2"]),
      pathKey(["C"]),
      pathKey(["C", "C1"]),
    ].sort(),
  );
});

test("hide completed: all-active keeps every key; all-completed keeps none", () => {
  const active = [ganttRow(["A"], "进行中"), ganttRow(["A", "A1"], "未开始")];
  assert.equal(keepKeysHidingCompleted(active).size, 2);
  const done = [ganttRow(["B"], "已完成"), ganttRow(["B", "B1"], "已完成")];
  assert.equal(keepKeysHidingCompleted(done).size, 0);
});

test("insertContentLineAfter: inserts after the cursor line, dedupes identical text, replaces an empty bullet, never mutates the input", () => {
  const lines = ["# W46", "", "## 20261109（星期一）", "### 甲", "- 旧记录"];
  const r = insertContentLineAfter(lines, 4, "- 完成");
  assert.equal(r?.line, 5);
  assert.deepEqual(r?.lines, [
    "# W46",
    "",
    "## 20261109（星期一）",
    "### 甲",
    "- 旧记录",
    "- 完成",
  ]);
  // Input array untouched
  // 输入数组未被原地修改
  assert.deepEqual(lines, ["# W46", "", "## 20261109（星期一）", "### 甲", "- 旧记录"]);

  // Identical text already at the cursor -> zero change
  // 光标行已有同文 -> 零变化
  const dup = insertContentLineAfter(["- 完成"], 0, "- 完成");
  assert.equal(dup?.line, 0);
  assert.deepEqual(dup?.lines, ["- 完成"]);

  // Empty list bullet at the cursor -> replace rather than stack another bullet
  // 光标行是空列表项 -> 替换而不是再叠一条
  const replaced = insertContentLineAfter(["### 甲", "- "], 1, "- 完成");
  assert.equal(replaced?.line, 1);
  assert.deepEqual(replaced?.lines, ["### 甲", "- 完成"]);

  // Out-of-range cursor / blank content -> null
  // 光标越界 / 内容为空 -> null
  assert.equal(insertContentLineAfter(["- 旧"], 1, "- 完成"), null);
  assert.equal(insertContentLineAfter(["- 旧"], -1, "- 完成"), null);
  assert.equal(insertContentLineAfter(["- 旧"], 0, "   "), null);
});

// ---------- Work hours (per-day fill-in, fourth Gantt scheme) ----------
// ---------- 工时（按天填报，甘特第四方案） ----------

test("work-hour token: trailing, space-separated, h/小时, accepted range 0-24", () => {
  const cases: Array<[string, number | undefined]> = [
    ["整理接口方案 2.5h", 2.5],
    ["整理接口方案 2.5H", 2.5],
    ["整理接口方案 2.5小时", 2.5],
    ["整理接口方案 2h", 2],
    ["整理接口方案 2.5 h", 2.5],
    ["整理接口方案 2.5h。", 2.5],
    ["整理接口方案 2.5h！", 2.5],
    ["2.5h", 2.5],
    ["整理接口方案　2.5h", 2.5],
    ["整理接口方案 0h", 0],
    ["整理接口方案 0.5h", 0.5],
    ["整理接口方案 24h", 24],
    ["整理接口方案 25h", undefined],
    ["整理接口方案 -1h", undefined],
    ["整理接口方案2.5h", undefined],
    ["2.5h 后再说", undefined],
    ["整理接口方案 2.5hours", undefined],
    ["完成", undefined],
    ["", undefined],
  ];
  for (const [text, expected] of cases) assert.equal(parseWorkHours(text), expected, text);
});

const HOURS_BODY = [
  "# 20261109~20261115（2026W46）",
  "",
  "## 20261109（星期一）",
  "### Project Alpha",
  "#### 工作流F",
  "- 设计接口 2.5h",
  "- 评审 1.5h",
  "##### Workstream D",
  "- 子任务 2h",
  "### Project Gamma",
  "- 方案讨论 1h",
  "",
  "## 20261110（星期二）",
  "### Project Alpha",
  "#### 工作流F",
  "- 联调 3h",
  "- 完成",
  "",
  "## 20261111（星期三）",
  "### Project Alpha",
  "- 周会 1小时",
].join("\n");

function parseHoursWeek() {
  return parseJournalWeek(
    "Prism Log/20261109-20261115.md",
    "20261109-20261115",
    MON,
    HOURS_BODY,
    journalKeys(),
  );
}

test("work hours: sum trailing tokens per item/day; token-less lines add nothing", () => {
  const map = buildWorkHours(parseHoursWeek());
  const wf = pathKey(["Project Alpha", "工作流F"]);
  const wd = pathKey(["Project Alpha", "工作流F", "Workstream D"]);
  const alpha = pathKey(["Project Alpha"]);
  const gamma = pathKey(["Project Gamma"]);
  assert.equal(map.get(wf)?.get(MON), 4);
  assert.equal(map.get(wf)?.get(MON + 1), 3);
  assert.equal(map.get(wd)?.get(MON), 2);
  assert.equal(map.get(alpha)?.get(MON), undefined);
  assert.equal(map.get(alpha)?.get(MON + 2), 1);
  assert.equal(map.get(gamma)?.get(MON), 1);
  assert.equal(map.has(pathKey(["Project Alpha", "Workstream E"])), false);
});

test("work hours roll up level by level: row = own + direct children (child heat already contains its subtree)", () => {
  const days = parseHoursWeek();
  const base = mergeLedgerJournal(ledgerItems(), days, parseDay("2026-11-11"));
  const rows = attachWorkHours(base, days);
  const find = (title: string) => rows.find((r) => r.title === title)!;
  assert.equal(find("工作流F").hoursByDay?.get(MON), 6);
  assert.equal(find("工作流F").hoursByDay?.get(MON + 1), 3);
  assert.equal(find("Project Alpha").hoursByDay?.get(MON), 6);
  assert.equal(find("Project Alpha").hoursByDay?.get(MON + 1), 3);
  assert.equal(find("Project Alpha").hoursByDay?.get(MON + 2), 1);
  assert.equal(find("Workstream D").hoursByDay?.get(MON), 2);
  assert.equal(find("Project Gamma").hoursByDay?.get(MON), 1);
  assert.equal(find("Workstream E").hoursByDay?.size, 0);
  // Attachment returns new rows; merge output stays untouched
  // 附加操作返回新行；合并输出保持不动
  assert.equal(base.find((r) => r.title === "工作流F")?.hoursByDay, undefined);
  assert.notEqual(rows, base);
});

const UNTIMED_CHILD_BODY = [
  "# 20261109~20261115（2026W46）",
  "",
  "## 20261109（星期一）",
  "### Project Alpha",
  "#### 工作流F",
  "- 只写了进展，没有填工时",
].join("\n");

test("subtree touch days roll up: a parent keeps a child's recorded-but-untimed day", () => {
  const days = parseJournalWeek(
    "Prism Log/20261109-20261115.md",
    "20261109-20261115",
    MON,
    UNTIMED_CHILD_BODY,
    journalKeys(),
  );
  const rows = attachWorkHours(mergeLedgerJournal(ledgerItems(), days, parseDay("2026-11-09")), days);
  const find = (title: string) => rows.find((r) => r.title === title)!;
  // No hour token anywhere: the heat layer has no hours, but the day is still "touched"
  // 全周无工时 token：热力层没有工时，但这一天仍算「出现过」
  assert.equal(find("工作流F").hoursByDay?.size, 0);
  assert.deepEqual(find("工作流F").subtreeTouchDays, [MON]);
  assert.equal(find("Project Alpha").hoursByDay?.size, 0);
  assert.deepEqual(find("Project Alpha").subtreeTouchDays, [MON]);
  // A root that never appears in the journal stays untouched
  // 周记里从未出现的根项保持空
  assert.deepEqual(find("Project Gamma").subtreeTouchDays, []);
  // Own + descendants union on the hours fixture (parent covers all child days)
  // 工时夹具上的自身 + 后代并集（父项覆盖全部子项日）
  const hoursDays = parseHoursWeek();
  const hoursRows = attachWorkHours(
    mergeLedgerJournal(ledgerItems(), hoursDays, parseDay("2026-11-11")),
    hoursDays,
  );
  const findHours = (title: string) => hoursRows.find((r) => r.title === title)!;
  assert.deepEqual(findHours("工作流F").subtreeTouchDays, [MON, MON + 1]);
  assert.deepEqual(findHours("Project Alpha").subtreeTouchDays, [MON, MON + 1, MON + 2]);
  assert.deepEqual(findHours("Workstream D").subtreeTouchDays, [MON]);
});

test("day hour totals sum depth-0 rows only (descendants are already rolled up)", () => {
  const days = parseHoursWeek();
  const rows = attachWorkHours(
    mergeLedgerJournal(ledgerItems(), days, parseDay("2026-11-11")),
    days,
  );
  const totals = dayHourTotals(rows);
  // MON: Project Alpha 6 (0 own + 工作流F 4 + Workstream D 2) + Project Gamma 1 = 7
  // MON：Project Alpha 6（自身 0 + 工作流F 4 + Workstream D 2）+ Project Gamma 1 = 7
  assert.equal(totals.get(MON), 7);
  // TUE: Project Alpha 3 (工作流F) / WED: Project Alpha 1 (own line)
  // 周二：Project Alpha 3（工作流F）/ 周三：Project Alpha 1（自身行）
  assert.equal(totals.get(MON + 1), 3);
  assert.equal(totals.get(MON + 2), 1);
  // Adding the child rows separately would give 13 on MON; depth-0 only keeps every hour once.
  // 若把子行也加进去，MON 会是 13；只加第一层则每小时只计一次。
  assert.notEqual(totals.get(MON), 13);
  // Days without any token are absent (not zero-filled)
  // 无任何 token 的日子不出现（不补 0）
  assert.equal(totals.has(MON + 3), false);
});

test("work hours do not alter status derivation (marker words still decide)", () => {
  const days = parseHoursWeek();
  const rows = mergeLedgerJournal(ledgerItems(), days, parseDay("2026-11-11"));
  const wf = rows.find((r) => r.title === "工作流F")!;
  assert.equal(wf.status, "已完成");
  assert.equal(wf.completedDay, MON + 1);
  assert.equal(rows.find((r) => r.title === "Project Alpha")!.status, "进行中");
});

test("a plain hours line after 完成 still reopens (existing last-record-wins rule)", () => {
  const body = [
    "## 20261109（星期一）",
    "### 项目丙",
    "- 完成",
    "- 收尾 1h",
  ].join("\n");
  const days = parseJournalWeek("f.md", "20261109-20261115", MON, body, new Set());
  const records = buildWorkRecords(days).get(pathKey(["项目丙"]))!;
  assert.equal(deriveStatus(records, MON).status, "进行中");
  assert.equal(parseWorkHours("收尾 1h"), 1);
});

test("work-hour level: five equal steps; boundary values go to the higher level", () => {
  // 8h target: 25% = 2h, 50% = 4h, 75% = 6h, 100% = 8h
  // 8 小时目标：25% = 2h，50% = 4h，75% = 6h，100% = 8h
  assert.equal(workHourLevel(0, 8), 1);
  assert.equal(workHourLevel(1.99, 8), 1);
  assert.equal(workHourLevel(2, 8), 2);
  assert.equal(workHourLevel(3.99, 8), 2);
  assert.equal(workHourLevel(4, 8), 3);
  assert.equal(workHourLevel(5.99, 8), 3);
  assert.equal(workHourLevel(6, 8), 4);
  assert.equal(workHourLevel(7.99, 8), 4);
  assert.equal(workHourLevel(8, 8), 5);
  assert.equal(workHourLevel(12, 8), 5);
  // A different target rescales the same boundaries
  // 目标改为 4 小时时，同一组边界按比例重算
  assert.equal(workHourLevel(1, 4), 2);
  assert.equal(workHourLevel(2, 4), 3);
  assert.equal(workHourLevel(3, 4), 4);
  assert.equal(workHourLevel(4, 4), 5);
  // Invalid inputs fall back to the lowest level
  // 非法输入回落到最低档
  assert.equal(workHourLevel(2, 0), 1);
  assert.equal(workHourLevel(Number.NaN, 8), 1);
});

// ---------- 改上级：台账子树移动 ----------
// ---------- Reparent: ledger subtree move ----------

function ledgerShape(lines: string[]): Array<[string, string, string]> {
  return parseLedger("f", lines.join("\n")).map((i) => [
    i.title,
    i.outline,
    i.parentPath.join("/"),
  ]);
}

test("moveLedgerSubtree: a leaf becomes the last child of another parent, fields and reserved region intact", () => {
  const lines = LEDGER_BODY.split("\n");
  const r = moveLedgerSubtree(lines, ["Project Beta"], ["Project Alpha"]);
  assert.equal(r.error, undefined);
  assert.deepEqual(ledgerShape(r.lines), [
    ["Project Gamma", "1", ""],
    ["Project Alpha", "2", ""],
    ["工作流F", "2.1", "Project Alpha"],
    ["Workstream D", "2.1.1", "Project Alpha/工作流F"],
    ["Workstream E", "2.2", "Project Alpha"],
    ["Project Beta", "2.3", "Project Alpha"],
    ["Workstream F", "3", ""],
  ]);
  const beta = parseLedger("f", r.lines.join("\n")).find((i) => i.title === "Project Beta")!;
  assert.equal(beta.fields.project, "项目A");
  assert.deepEqual(beta.fields.roles, []);
  assert.equal(beta.fields.type, "专项型");
  assert.equal(beta.fields.planEndDay, parseDay("2026-11-30"));
  assert.equal(r.headingLine, findLedgerItem(r.lines, ["Project Alpha"], "Project Beta"));
  // Reserved region is byte-for-byte identical
  // 保留区逐字节一致
  assert.deepEqual(r.lines.slice(r.lines.indexOf("## 保留区")), lines.slice(lines.indexOf("## 保留区")));
});

test("moveLedgerSubtree: moving a subtree to the top level carries descendants and renumbers them", () => {
  const lines = LEDGER_BODY.split("\n");
  const r = moveLedgerSubtree(lines, ["Project Alpha", "工作流F"], []);
  assert.equal(r.error, undefined);
  assert.deepEqual(ledgerShape(r.lines), [
    ["Project Gamma", "1", ""],
    ["Project Alpha", "2", ""],
    ["Workstream E", "2.1", "Project Alpha"],
    ["Project Beta", "3", ""],
    ["Workstream F", "4", ""],
    ["工作流F", "5", ""],
    ["Workstream D", "5.1", "工作流F"],
  ]);
  const freed = parseLedger("f", r.lines.join("\n")).find((i) => i.title === "工作流F")!;
  assert.equal(freed.fields.roles.join(","), "审计");
  assert.equal(r.headingLine, findLedgerItem(r.lines, [], "工作流F"));
});

test("moveLedgerSubtree: same parent is a no-op and returns the input array untouched", () => {
  const lines = LEDGER_BODY.split("\n");
  const r = moveLedgerSubtree(lines, ["Project Alpha", "工作流F"], ["Project Alpha"]);
  assert.equal(r.error, undefined);
  assert.equal(r.lines, lines);
  assert.equal(r.headingLine, findLedgerItem(lines, ["Project Alpha"], "工作流F"));
});

test("moveLedgerSubtree: cycle, missing parent and missing item are rejected", () => {
  const lines = LEDGER_BODY.split("\n");
  assert.equal(moveLedgerSubtree(lines, ["Project Alpha"], ["Project Alpha"]).error, "moveIntoSelf");
  assert.equal(
    moveLedgerSubtree(lines, ["Project Alpha"], ["Project Alpha", "工作流F"]).error,
    "moveIntoSelf",
  );
  assert.equal(moveLedgerSubtree(lines, ["Project Alpha"], ["Nope"]).error, "parentNotFound");
  assert.equal(moveLedgerSubtree(lines, ["Nope"], []).error, "itemNotFound");
});

test("moveLedgerSubtree: same-title child under the target and depth overflow are rejected", () => {
  const dup = [
    "# 台账",
    "",
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "A"),
    ledRow("1.1", "X"),
    ledRow("2", "B"),
    ledRow("2.1", "X"),
  ].join("\n");
  assert.equal(moveLedgerSubtree(dup.split("\n"), ["A", "X"], ["B"]).error, "moveTitleDuplicate");

  const deep = [
    "# 台账",
    "",
    LEDGER_HEADER,
    LEDGER_ALIGN,
    ledRow("1", "A"),
    ledRow("1.1", "B"),
    ledRow("1.1.1", "C"),
    ledRow("2", "D"),
    ledRow("2.1", "E"),
    ledRow("2.1.1", "F"),
  ].join("\n");
  // B carries C (height 1); hanging it under F (level 3) would make C level 5
  // B 携带 C（高度 1）；把它挂到 F（第 3 级）下会让 C 到第 5 级
  assert.equal(
    moveLedgerSubtree(deep.split("\n"), ["A", "B"], ["D", "E", "F"]).error,
    "moveTooDeep",
  );
});

test("moveLedgerSubtree: starts from a canonical table (stale sibling numbers are repaired)", () => {
  const lines = LEDGER_BODY.split("\n").map((l) =>
    l.startsWith("| 2.2 | Workstream E") ? ledRow("2.9", "Workstream E", "", "经理", "", "", "") : l,
  );
  const r = moveLedgerSubtree(lines, ["Project Beta"], ["Project Alpha"]);
  assert.equal(r.error, undefined);
  const e = parseLedger("f", r.lines.join("\n")).find((i) => i.title === "Workstream E")!;
  assert.equal(e.outline, "2.2");
});

// ---------- 改上级：周记标题块迁移 ----------
// ---------- Reparent: weekly-note heading-block migration ----------

const JOURNAL_MON = parseDay("2026-11-09");

const REPARENT_JOURNAL = [
  "# 20261109~20261115（2026W46）",
  "",
  "## 20261109（星期一）",
  "### 项目甲",
  "#### 工作流D",
  "- d 1",
  "##### 子项X",
  "- x 1",
  "#### 工作流E",
  "- e 1",
  "",
  "## 20261110（星期二）",
  "### 项目甲",
  "#### 工作流D",
  "- d 2",
  "#### 工作流E",
  "- e 2",
].join("\n");

test("reparentSubtreeInJournal: subtree moves to the day end at the new level; sibling branches stay intact", () => {
  const r = reparentSubtreeInJournal(
    REPARENT_JOURNAL,
    JOURNAL_MON,
    ["项目甲", "工作流D"],
    [],
  );
  assert.equal(r.count, 2);
  assert.equal(r.error, undefined);
  const days = parseJournalWeek("f.md", "20261109-20261115", JOURNAL_MON, r.body, new Set());
  // Day 1: 项目甲 keeps 工作流E; moved 工作流D is top level with its child
  // 第 1 天：项目甲保留工作流E；移动后的工作流D 为顶级并带子项
  assert.deepEqual(days[0].items.map((n) => n.title), ["项目甲", "工作流D"]);
  assert.deepEqual(days[0].items[0].children.map((n) => n.title), ["工作流E"]);
  assert.deepEqual(days[0].items[1].children.map((n) => n.title), ["子项X"]);
  assert.deepEqual(days[0].items[1].content, ["d 1"]);
  assert.deepEqual(days[0].items[1].children[0].content, ["x 1"]);
  assert.deepEqual(days[0].items[0].children[0].content, ["e 1"]);
  // Day 2: same shape, content preserved
  // 第 2 天：结构相同，内容保留
  assert.deepEqual(days[1].items.map((n) => n.title), ["项目甲", "工作流D"]);
  assert.deepEqual(days[1].items[1].content, ["d 2"]);
  assert.deepEqual(days[1].items[0].children[0].content, ["e 2"]);
});

test("reparentSubtreeInJournal: a parent existing only on some days is created on the others", () => {
  const body = [
    "## 20261109（星期一）",
    "### 项目甲",
    "#### 工作流D",
    "- d 1",
    "",
    "## 20261110（星期二）",
    "### 项目甲",
    "#### 工作流D",
    "- d 2",
    "### 项目乙",
    "- note",
  ].join("\n");
  const r = reparentSubtreeInJournal(body, JOURNAL_MON, ["项目甲", "工作流D"], ["项目乙"]);
  assert.equal(r.count, 2);
  const days = parseJournalWeek("f.md", "20261109-20261115", JOURNAL_MON, r.body, new Set());
  assert.deepEqual(days[0].items.map((n) => n.title), ["项目甲", "项目乙"]);
  assert.deepEqual(days[0].items[1].children.map((n) => n.title), ["工作流D"]);
  assert.deepEqual(days[0].items[1].children[0].content, ["d 1"]);
  assert.deepEqual(days[1].items.map((n) => n.title), ["项目甲", "项目乙"]);
  assert.deepEqual(days[1].items[1].children.map((n) => n.title), ["工作流D"]);
  assert.deepEqual(days[1].items[1].children[0].content, ["d 2"]);
  // Existing parent content is untouched, the moved block lands after it
  // 既有父项内容不动，移动块落在其后
  assert.deepEqual(days[1].items[1].content, ["note"]);
});

test("reparentSubtreeInJournal: moving down shifts the whole block one level deeper", () => {
  const body = [
    "## 20261109（星期一）",
    "### 项目甲",
    "#### 工作流D",
    "- d 1",
    "",
    "## 20261110（星期二）",
    "### 项目甲",
    "#### 工作流D",
    "- d 2",
    "#### 工作流E",
    "- e 2",
  ].join("\n");
  const r = reparentSubtreeInJournal(
    body,
    JOURNAL_MON,
    ["项目甲", "工作流D"],
    ["项目甲", "工作流E"],
  );
  assert.equal(r.count, 2);
  const days = parseJournalWeek("f.md", "20261109-20261115", JOURNAL_MON, r.body, new Set());
  // Day 1 has no 工作流E: the missing ancestor is created, D lands at level 3
  // 第 1 天没有工作流E：补写缺失祖先，D 落到第 3 级
  const e1 = days[0].items[0].children[0];
  assert.equal(e1.title, "工作流E");
  assert.equal(e1.children[0].title, "工作流D");
  assert.equal(e1.children[0].level, 3);
  assert.deepEqual(e1.children[0].content, ["d 1"]);
  // Day 2 has 工作流E already: D nests under it after the existing content
  // 第 2 天已有工作流E：D 嵌在其既有内容之后
  const e2 = days[1].items[0].children[0];
  assert.equal(e2.title, "工作流E");
  assert.deepEqual(e2.content, ["e 2"]);
  assert.equal(e2.children[0].title, "工作流D");
  assert.deepEqual(e2.children[0].content, ["d 2"]);
});

test("reparentSubtreeInJournal: no match / same parent return the original body (CRLF intact)", () => {
  const crlf = "# t\r\n\r\n## 20261109（星期一）\r\n### X\r\n- y";
  const none = reparentSubtreeInJournal(crlf, JOURNAL_MON, ["A", "B"], []);
  assert.equal(none.count, 0);
  assert.equal(none.body, crlf);
  const same = reparentSubtreeInJournal(crlf, JOURNAL_MON, ["X"], []);
  assert.equal(same.count, 0);
  assert.equal(same.body, crlf);
});

test("reparentSubtreeInJournal: a block that would leave the 3-6 hash range aborts untouched", () => {
  const body = [
    "## 20261109（星期一）",
    "### A",
    "#### B",
    "##### C",
    "###### D",
    "- d",
    "###### E",
    "- e",
  ].join("\n");
  const r = reparentSubtreeInJournal(body, JOURNAL_MON, ["A", "B", "C", "D"], ["A", "B", "C", "E"]);
  assert.equal(r.error, "headingLevelOutOfRange");
  assert.equal(r.body, body);
});

test("reparentSubtreeInJournal + renameTitleInJournal: move then rename lands on the new path", () => {
  const moved = reparentSubtreeInJournal(
    REPARENT_JOURNAL,
    JOURNAL_MON,
    ["项目甲", "工作流D"],
    ["项目乙"],
  );
  const renamed = renameTitleInJournal(moved.body, ["项目乙"], "工作流D", "工作流D2");
  assert.ok(renamed.count > 0);
  const keys = new Set([pathKey(["项目乙", "工作流D2"])]);
  const days = parseJournalWeek("f.md", "20261109-20261115", JOURNAL_MON, renamed.body, keys);
  const d1 = days[0].items.find((n) => n.title === "项目乙")!;
  assert.equal(d1.children[0].title, "工作流D2");
  assert.equal(d1.children[0].linked, true);
  assert.deepEqual(d1.children[0].content, ["d 1"]);
});
