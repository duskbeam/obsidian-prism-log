import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

import {
  MARKER_WORD_ALIASES,
  STATUS_LIST,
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
 * Sample-data regression tests on the checked-in English-dialect fixtures under tests/fixtures/en/: a ledger, four weekly
 * notes and one note with a year-week file name. The files are whole multi-day documents, so these cases pin the end-to-end
 * reading path on realistic input: ledger table hierarchy and inheritance, weekly-note parsing, as-of status derivation,
 * cross-year weeks, weekly-report aggregation and the weekly-note file-name rule.
 * Each fixture is trimmed to what these cases need.
 * The Chinese-dialect counterpart, covering the same scenarios, lives in tests/dialect-samples.test.ts
 * (fixtures: tests/fixtures/zh/).
 *
 * 基于库内自带英文方言夹具（tests/fixtures/en/）的样例数据回归测试：一份台账、四份周记与一份年周式文件名的周记。
 * 这些文件是完整的多日文档，因此这组用例在贴近真实的输入上钉住端到端读取路径：
 * 台账表格层级与继承、周记解析、时点状态推导、
 * 跨年周、周报聚合与周记文件名规则。
 * 每份夹具只保留这些用例需要的内容。
 * 同一组场景的中文方言对照见 tests/dialect-samples.test.ts
 * （夹具：tests/fixtures/zh/）。
 */

const DIR = join(import.meta.dirname ?? ".", "fixtures", "en");
const read = (name: string) => readFileSync(join(DIR, name), "utf8");

const MON46 = parseDay("2026-11-09");

// The canonical status values are Chinese words (the Chinese dialect is covered by tests/dialect-samples.test.ts); this file
// refers to them through the model's tables instead of literals: a plain record yields the in-progress entry of the canonical
// status list, and the English marker words map to the blocked and completed entries.
// 规范状态值是中文词（中文方言由 tests/dialect-samples.test.ts 覆盖）；本文件通过模型的词表引用它们而不写字面量：
// 普通记录得到规范状态表中的"进行中"项，
// 英文标记词则分别对应"阻塞"与"已完成"两项。
const IN_PROGRESS = STATUS_LIST[1];
const BLOCKED = MARKER_WORD_ALIASES.blocked;
const DONE = MARKER_WORD_ALIASES.done;

// The ledger is read first and the weekly notes after it, in the order the plugin's read path uses: the ledger supplies the
// path keys that mark journal work items as linked, and each weekly note is parsed from the Monday of its own file name.
// 先读台账、再读周记，顺序与插件的读取路径一致：台账提供路径键，用来标记周记里的工作项是否已关联；
// 每份周记以自身文件名对应的周一为起点解析。
function loadWorld() {
  const items = parseLedger("Prism Log/Ledger.md", read("Ledger.md"));
  const keys = new Set(items.map((i) => pathKey(i.parentPath.concat(i.title))));
  const days = [];
  for (const name of ["20261102-20261108.md", "20261109-20261115.md", "20261116-20261122.md", "20261228-20270103.md"]) {
    const stem = name.replace(/\.md$/, "");
    const range = parseWeekFileName(stem)!;
    days.push(...parseJournalWeek(`Prism Log/${name}`, stem, range[0], read(name), keys));
  }
  return { items, days };
}

test("sample ledger: table hierarchy and inheritance incl. the level-2 child Workstream G", () => {
  const raw = read("Ledger.md");
  const items = parseLedger("Prism Log/Ledger.md", raw);
  // 11 work items in document order: six top-level rows and five nested rows, three levels deep
  // 文档顺序共 11 个工作项：六个一级行与五个嵌套行，最深三级
  assert.equal(items.length, 11);
  const resolved = resolveLedger(items);
  const byTitle = new Map(resolved.map((r) => [r.title, r]));
  const push = byTitle.get("Workstream D")!;
  // Project and type come from Project Alpha two levels up, roles from the nearer parent Progress follow-up; the plan end is
  // the item's own declaration
  // 项目与类型取自上两级的 Project Alpha，角色取自更近的父项 Progress follow-up；
  // 计划结束是本项自己的声明
  assert.equal(push.project, "Dev Toolkit");
  assert.deepEqual(push.roles, ["Security"]);
  assert.equal(push.type, "Initiative");
  assert.equal(push.planEndDay, parseDay("2026-11-10"));
  const train = byTitle.get("Workstream G")!;
  // A direct child of Project Alpha: the parent chain is derived from the outline-number prefix
  // Project Alpha 的直接子项：父链由层级编号前缀推导
  assert.deepEqual(train.parentPath, ["Project Alpha"]);
  assert.equal(train.project, "Dev Toolkit");
  const bad = byTitle.get("Workstream F")!;
  // November 31 is not a real date → treated as missing
  // 11 月 31 日不是真实日期 → 视同缺失
  assert.equal(bad.planEndDay, undefined);
  // Unknown-key rows (Status / Requirement ID / Progress) stay as-is in the reserved zone outside the table
  // 未知键行（Status / Requirement ID / Progress）在表格外的保留区原样留存
  assert.ok(raw.includes("- Status: pending review"));
  assert.ok(raw.includes("- Requirement ID: REQ-1001"));
  assert.ok(raw.includes("- Progress: half way"));
});

test("sample W46 weekly note: parsing incl. the November 13 section", () => {
  const { items } = loadWorld();
  const keys = new Set(items.map((i) => pathKey(i.parentPath.concat(i.title))));
  const w46 = parseJournalWeek(
    "Prism Log/20261109-20261115.md",
    "20261109-20261115",
    MON46,
    read("20261109-20261115.md"),
    keys,
  );
  // The note's five day sections resolve to these five dates, in file order
  // 周记里的五个日小节按文件顺序解析为这五个日期
  assert.deepEqual(
    w46.map((d) => dayToString(d.day)),
    ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"],
  );
  // November 13 carries the full ancestor chain above Workstream D
  // 11 月 13 日带有 Workstream D 之上的完整祖先链
  const d13 = w46[4];
  const survey = d13.items.find((i) => i.title === "Project Alpha")!;
  const follow = survey.children.find((i) => i.title === "Progress follow-up")!;
  assert.ok(follow.children.some((i) => i.title === "Workstream D"));
  // The ad-hoc item has no ledger row, so it is unlinked
  // 临时条目在台账里没有对应行，因此未关联
  const temp = w46[2].items.find((i) => i.title === "Ad-hoc Task")!;
  assert.equal(temp.linked, false);
});

test("sample data: as-of derivation across the blocked, reopened and weekend-completed progression of Project Beta", () => {
  const { items, days } = loadWorld();
  const asOf = (d: string) => mergeLedgerJournal(items, days, parseDay(d)).find(
    (r) => r.title === "Project Beta",
  )!;
  const msg11 = asOf("2026-11-11");
  // Records from November 12 and 13 are excluded by the as-of point
  // 11 月 12 日与 13 日的记录被时点排除
  assert.equal(msg11.status, BLOCKED);
  assert.equal(msg11.blockedDay, parseDay("2026-11-11"));
  const msg12 = asOf("2026-11-12");
  // The plain November 12 record lifts the block
  // 11 月 12 日的普通记录解除阻塞
  assert.equal(msg12.status, IN_PROGRESS);
  assert.equal(msg12.completedDay, undefined);
  // Through the weekend (the weekly-report cutoff)
  // 截至周末（周报的截止点）
  const msg15 = asOf("2026-11-15");
  // The November 13 `done` takes effect
  // 11 月 13 日的 `done` 生效
  assert.equal(msg15.status, DONE);
  assert.equal(msg15.completedDay, parseDay("2026-11-13"));
  const push12 = mergeLedgerJournal(items, days, parseDay("2026-11-12")).find(
    (r) => r.title === "Workstream D",
  )!;
  assert.equal(push12.status, DONE);
  // First completion day; the later November 13 `done` is still beyond the as-of point
  // 首次完成日；更晚的 11 月 13 日 `done` 仍在时点之后
  assert.equal(push12.completedDay, parseDay("2026-11-10"));
});

test("sample data: W47 future records not yet effective and the W53 cross-year week", () => {
  const { items, days } = loadWorld();
  const req = mergeLedgerJournal(items, days, parseDay("2026-11-12")).find(
    (r) => r.title === "Project Gamma",
  )!;
  // The November 17 `done` sits in the W47 note and has not taken effect yet
  // 11 月 17 日的 `done` 位于 W47 周记，尚未生效
  assert.equal(req.status, IN_PROGRESS);
  const w53 = days.filter((d) => d.weekKey === "20261228-20270103");
  assert.equal(w53.length, 1);
  assert.equal(w53[0].day, parseDay("2026-12-30"));
  // The week starting December 28 runs into January. Its Thursday falls on December 31, so the whole week counts as
  // ISO week 53 of 2026.
  // 12 月 28 日起的一周跨到次年一月。其周四落在 12 月 31 日，
  // 故整周都算作 2026 年的第 53 周。
  assert.equal(isoWeekLabel(w53[0].day), "2026W53");
});

test("sample data: the W46 weekly report aggregated through Sunday", () => {
  const { items, days } = loadWorld();
  const groups = aggregateReport(items, days, MON46, MON46 + 6);
  const project = groups.find((g) => g.project === "Dev Toolkit")!;
  const all = project.roles.flatMap((r) => r.statuses);
  // Workstreams D and E inherit Project Alpha's project, so both are listed as done in that project's group
  // Workstream D 与 E 继承了 Project Alpha 的项目，因此都列在该项目分组的已完成条目里
  assert.ok(all.find((s) => s.status === DONE && s.entries.some((e) => e.title === "Workstream D")));
  assert.ok(all.find((s) => s.status === DONE && s.entries.some((e) => e.title === "Workstream E")));
  const titles = groups.flatMap((g) => g.roles.flatMap((r) => r.statuses.flatMap((s) => s.entries.map((e) => e.title))));
  // An item with no ledger row yields no report entry
  // 台账里没有对应行的条目不产生周报条目
  assert.equal(titles.includes("Ad-hoc Task"), false);
});

// A year-week stem such as 2026-W44 does not match the YYYYMMDD-YYYYMMDD weekly-note file-name rule, so a note named this way
// is not picked up as a weekly note; the fixture set keeps one such file on disk.
// 形如 2026-W44 的年周式文件名主干不符合 YYYYMMDD-YYYYMMDD 的周记文件名规则，
// 按此命名的周记不会被当作周记识别；夹具集在磁盘上保留了这样一份文件。
test("sample: a 2026-W44 stem does not match the weekly-note file-name rule", () => {
  assert.equal(parseWeekFileName("2026-W44"), null);
  // The file itself is part of the fixture set
  // 文件本身属于夹具集
  assert.ok(existsSync(join(DIR, "2026-W44.md")));
});
