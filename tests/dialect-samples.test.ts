import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

import {
  DATA_FILE_NAMES,
  aggregateReport,
  dayToString,
  isoWeekLabel,
  mergeLedgerJournal,
  parseDay,
  parseJournalWeek,
  parseLedger,
  parseWeekFileName,
  pathKey,
  resolveLedger,
} from "../src/model.ts";

/**
 * Chinese-dialect sample-data regression on the checked-in fixtures under tests/fixtures/zh/ (ASCII file names, zh content):
 * zh ledger headers, full-width parentheses in the week and day headings, Chinese status marker words and Chinese role names.
 * The six scenarios mirror tests/samples.test.ts case by case, with the same ledger rows, days and records, and guard that
 * existing Chinese data keeps parsing, inheriting and deriving status exactly like the English sample set. Expected values
 * are the canonical Chinese values themselves.
 *
 * 中文方言样例数据回归：读取库内自带夹具 tests/fixtures/zh/（ASCII 文件名、中文内容）：
 * 中文台账表头、周标题与日标题的全角括号、中文状态标记词与中文角色名。
 * 六个场景与 tests/samples.test.ts 逐条对应（台账行、日期与记录一一相同），
 * 用于守住既有中文数据的解析、继承与状态推导和英文样例集完全一致。
 * 期望值直接使用中文规范值。
 */

const DIR = join(import.meta.dirname ?? ".", "fixtures", "zh");
const read = (name: string) => readFileSync(join(DIR, name), "utf8");
// The paths handed to the parsers are the Chinese-dialect ones of existing data: the ledger file name comes from the model's
// name table, and the weekly-note names consist of digits and hyphens only.
// 传给解析函数的路径是既有中文数据所用的中文方言路径：
// 台账文件名取自模型的文件名表，周记文件名只含数字与连字符。
const LEDGER_PATH = `Prism Log/${DATA_FILE_NAMES.ledger.zh}`;

const MON46 = parseDay("2026-11-09");

// The ledger is read first and the weekly notes after it, in the order the plugin's read path uses: the ledger supplies the
// path keys that mark journal work items as linked, and each weekly note is parsed from the Monday of its own file name.
// 先读台账、再读周记，顺序与插件的读取路径一致：台账提供路径键，用来标记周记里的工作项是否已关联；
// 每份周记以自身文件名对应的周一为起点解析。
function loadWorld() {
  const items = parseLedger(LEDGER_PATH, read("ledger.md"));
  const keys = new Set(items.map((i) => pathKey(i.parentPath.concat(i.title))));
  const days = [];
  for (const name of ["20261102-20261108.md", "20261109-20261115.md", "20261116-20261122.md", "20261228-20270103.md"]) {
    const stem = name.replace(/\.md$/, "");
    const range = parseWeekFileName(stem)!;
    days.push(...parseJournalWeek(`Prism Log/${name}`, stem, range[0], read(name), keys));
  }
  return { items, days };
}

test("zh sample ledger: table hierarchy and inheritance incl. the level-2 child workstream G", () => {
  const raw = read("ledger.md");
  const items = parseLedger(LEDGER_PATH, raw);
  // Chinese headers are matched exactly in their canonical spelling; 11 work items come out in document order: six top-level
  // rows and five nested rows, three levels deep
  // 中文表头按规范拼写精确匹配；解析出文档顺序共 11 个工作项：
  // 六个一级行与五个嵌套行，最深三级
  assert.equal(items.length, 11);
  const resolved = resolveLedger(items);
  const byTitle = new Map(resolved.map((r) => [r.title, r]));
  const push = byTitle.get("工作流D")!;
  // Project and type come from the top-level item two levels up, roles from the nearer parent; the plan end is the item's
  // own declaration
  // 项目与类型取自上两级的一级条目，角色取自更近的父项；
  // 计划结束是本项自己的声明
  assert.equal(push.project, "开发工具箱");
  assert.deepEqual(push.roles, ["安全"]);
  assert.equal(push.type, "专项型");
  assert.equal(push.planEndDay, parseDay("2026-11-10"));
  const train = byTitle.get("工作流G")!;
  // A direct child of the top-level item: the parent chain is derived from the outline-number prefix
  // 一级条目的直接子项：父链由层级编号前缀推导
  assert.deepEqual(train.parentPath, ["项目甲"]);
  assert.equal(train.project, "开发工具箱");
  const bad = byTitle.get("工作流F")!;
  // November 31 is not a real date → treated as missing
  // 11 月 31 日不是真实日期 → 视同缺失
  assert.equal(bad.planEndDay, undefined);
  // Unknown-key rows for status, requirement id and progress stay as-is in the reserved zone outside the table
  // 未知键行（状态 / 需求编号 / 进度）在表格外的保留区原样留存
  assert.ok(raw.includes("- 状态: 待评审"));
  assert.ok(raw.includes("- 需求编号: REQ-1001"));
  assert.ok(raw.includes("- 进度: 过半"));
});

test("zh sample W46 weekly note: parsing incl. the November 13 section", () => {
  const { items } = loadWorld();
  const keys = new Set(items.map((i) => pathKey(i.parentPath.concat(i.title))));
  const w46 = parseJournalWeek(
    "Prism Log/20261109-20261115.md",
    "20261109-20261115",
    MON46,
    read("20261109-20261115.md"),
    keys,
  );
  // Day headings use the full-width parenthesized weekday suffix; the note's five day sections resolve to these
  // five dates, in file order
  // 日标题使用全角括号的星期后缀；周记里的五个日小节
  // 按文件顺序解析为这五个日期
  assert.deepEqual(
    w46.map((d) => dayToString(d.day)),
    ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"],
  );
  // November 13 carries the full ancestor chain above workstream D
  // 11 月 13 日带有 工作流D 之上的完整祖先链
  const d13 = w46[4];
  const survey = d13.items.find((i) => i.title === "项目甲")!;
  const follow = survey.children.find((i) => i.title === "示例跟进")!;
  assert.ok(follow.children.some((i) => i.title === "工作流D"));
  // The ad-hoc item has no ledger row, so it is unlinked
  // 临时任务在台账里没有对应行，因此未关联
  const temp = w46[2].items.find((i) => i.title === "临时任务")!;
  assert.equal(temp.linked, false);
});

test("zh sample data: as-of derivation across the blocked, reopened and weekend-completed progression of Project Beta", () => {
  const { items, days } = loadWorld();
  const asOf = (d: string) => mergeLedgerJournal(items, days, parseDay(d)).find(
    (r) => r.title === "项目乙",
  )!;
  const msg11 = asOf("2026-11-11");
  // Records from November 12 and 13 are excluded by the as-of point
  // 11 月 12 日与 13 日的记录被时点排除
  assert.equal(msg11.status, "阻塞");
  assert.equal(msg11.blockedDay, parseDay("2026-11-11"));
  const msg12 = asOf("2026-11-12");
  // The plain November 12 record lifts the block
  // 11 月 12 日的普通记录解除阻塞
  assert.equal(msg12.status, "进行中");
  assert.equal(msg12.completedDay, undefined);
  // Through the weekend (the weekly-report cutoff)
  // 截至周末（周报的截止点）
  const msg15 = asOf("2026-11-15");
  // The November 13 done marker takes effect
  // 11 月 13 日的 `完成` 生效
  assert.equal(msg15.status, "已完成");
  assert.equal(msg15.completedDay, parseDay("2026-11-13"));
  const push12 = mergeLedgerJournal(items, days, parseDay("2026-11-12")).find(
    (r) => r.title === "工作流D",
  )!;
  assert.equal(push12.status, "已完成");
  // First completion day; the later November 13 done marker is still beyond the as-of point
  // 首次完成日；更晚的 11 月 13 日 `完成` 仍在时点之后
  assert.equal(push12.completedDay, parseDay("2026-11-10"));
});

test("zh sample data: W47 future records not yet effective and the W53 cross-year week", () => {
  const { items, days } = loadWorld();
  const req = mergeLedgerJournal(items, days, parseDay("2026-11-12")).find(
    (r) => r.title === "项目丙",
  )!;
  // The November 17 done marker sits in the W47 note and has not taken effect yet
  // 11 月 17 日的 `完成` 位于 W47 周记，尚未生效
  assert.equal(req.status, "进行中");
  const w53 = days.filter((d) => d.weekKey === "20261228-20270103");
  assert.equal(w53.length, 1);
  assert.equal(w53[0].day, parseDay("2026-12-30"));
  // The week starting December 28 runs into January. Its Thursday falls on December 31, so the whole week counts as
  // ISO week 53 of 2026.
  // 12 月 28 日起的一周跨到次年一月。其周四落在 12 月 31 日，
  // 故整周都算作 2026 年的第 53 周。
  assert.equal(isoWeekLabel(w53[0].day), "2026W53");
});

test("zh sample data: the W46 weekly report aggregated through Sunday", () => {
  const { items, days } = loadWorld();
  const groups = aggregateReport(items, days, MON46, MON46 + 6);
  const project = groups.find((g) => g.project === "开发工具箱")!;
  const all = project.roles.flatMap((r) => r.statuses);
  // Workstreams D and E inherit the top-level item's project and carry the two Chinese done marker words, so both are listed
  // as done in that project's group
  // 工作流D 与 工作流E 继承了 项目甲 的项目，且分别写了两个中文完成标记词，
  // 因此都列在该项目分组的已完成条目里
  assert.ok(all.find((s) => s.status === "已完成" && s.entries.some((e) => e.title === "工作流D")));
  assert.ok(all.find((s) => s.status === "已完成" && s.entries.some((e) => e.title === "工作流E")));
  const titles = groups.flatMap((g) => g.roles.flatMap((r) => r.statuses.flatMap((s) => s.entries.map((e) => e.title))));
  // An item with no ledger row yields no report entry
  // 台账里没有对应行的条目不产生周报条目
  assert.equal(titles.includes("临时任务"), false);
});

// A year-week stem such as 2026-W44 does not match the YYYYMMDD-YYYYMMDD weekly-note file-name rule, so a note named this way
// is not picked up as a weekly note; the fixture set keeps one such file on disk.
// 形如 2026-W44 的年周式文件名主干不符合 YYYYMMDD-YYYYMMDD 的周记文件名规则，
// 按此命名的周记不会被当作周记识别；夹具集在磁盘上保留了这样一份文件。
test("zh sample: a 2026-W44 stem does not match the weekly-note file-name rule", () => {
  assert.equal(parseWeekFileName("2026-W44"), null);
  // The file itself is part of the fixture set
  // 文件本身属于夹具集
  assert.ok(existsSync(join(DIR, "2026-W44.md")));
});
