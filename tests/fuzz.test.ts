import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addRole,
  aggregateReport,
  batchRenameRole,
  batchReplaceRole,
  buildWorkRecords,
  countRoleHits,
  dayToString,
  deriveStatus,
  findLedgerItem,
  maintenancePass,
  parseConfigRoles,
  parseDay,
  parseJournalWeek,
  parseLedger,
  parseWeekFileName,
  pathKey,
  removeRole,
  renameRoleInConfig,
  renameTitleInJournal,
  resolveLedger,
  scanJournalDaySections,
  SHELL_EXEMPT_DAYS,
  updateRoleDesc,
  upsertDayEntry,
  upsertLedgerItem,
  weekFileName,
  weekStartDay,
  type ConfigRoleEntry,
  type DaySectionBlockScan,
  type JournalDay,
  type JournalItemNode,
  type LedgerFields,
  type LedgerItem,
} from "../src/model.ts";

// ---------- Seeded randomness (reproducible) ----------
// ---------- 种子化随机（可复现） ----------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TITLES = [
  "Project Alpha", "工作流F", "Workstream D", "Workstream E", "需求(123)-v1.*", "架构评审",
  "完成", "办结", "阻塞", "巡检 上/下午", "A:B", "带空格 标题", "跨年验证", "x", "带|竖线",
  "Project Gamma", "临时事项", "Workstream G", "Project Beta", "Workstream F",
];

const CONTENT_TEXTS = [
  "上午沟通", "完成", "办结。", "阻塞", "完成了对接", "发出通知模板", "评审通过", "", "  ",
];

const WEEKDAY_CHARS = ["一", "二", "三", "四", "五", "六", "日"];

interface Rng {
  next: () => number;
  int: (maxExclusive: number) => number;
  pick: <T>(arr: T[]) => T;
  chance: (p: number) => boolean;
}

function makeRng(seed: number): Rng {
  const next = mulberry32(seed);
  const int = (maxExclusive: number) => Math.floor(next() * maxExclusive);
  return { next, int, pick: <T,>(arr: T[]) => arr[int(arr.length)], chance: (p) => next() < p };
}

function cleanTitle(rng: Rng): string {
  // titles must not contain: leading-hash semantics, newlines, the path-separator placeholder \u001f; edge spaces are trimmed by the parser
  // 标题不允许：井号开头语义、换行、路径分隔占位符 \u001f；首尾空格会被解析 trim
  let t = rng.pick(TITLES);
  if (rng.chance(0.3)) t = t + rng.int(10);
  return t.replace(/[\u001f\r\n#]/g, "").trim();
}

/**
 * Generate a ledger document (md-table storage): one row = one work item (dotted outline-number
 * levels) plus hand-edit variants (missing alignment row / missing trailing pipe / unknown
 * column / comment line / bad date); titles unique within one parent (data contract).
 * Returns the line array and the set of data-row line numbers (for preservation-zone and
 * surgical conservation assertions).
 *
 * 生成台账文档（表格存储）：一行 = 一个工作项（点号层级编号）+ 手改变体（缺对齐行/缺结尾管道/未知列/注释行/坏日期）；同父项内标题唯一（数据契约）。返回行数组与数据行行号集合（保留区/外科手术守恒断言用）
 */
function genLedger(rng: Rng): { lines: string[]; rowLines: Set<number> } {
  const lines: string[] = ["# 台账", ""];
  const rowLines = new Set<number>();
  const esc = (s: string) => s.replace(/\|/g, "\\|");
  const unknownCol = rng.chance(0.3);
  const cols = ["层级编号", "工作项", "项目", "角色", "类型", "计划开始", "计划结束"];
  if (unknownCol) cols.push("附加");
  lines.push(`| ${cols.join(" | ")} |`);
  // otherwise the alignment row is missing (tolerated)
  // 其余缺对齐行（容错）
  if (rng.chance(0.85)) lines.push(`|${cols.map(() => "---").join("|")}|`);
  let prevLevel = 0;
  const counters: number[] = [];
  const used = new Set<string>();
  const count = 2 + rng.int(8);
  for (let k = 0; k < count; k++) {
    let level = Math.max(1, Math.min(4, prevLevel + (rng.chance(0.6) ? 1 : -rng.int(2))));
    if (rng.chance(0.1)) level = 1 + rng.int(4);
    // A level can only exist if its parent level exists; clamp jumps to the next child level.
    // 层级必须有其父级存在；跳跃时钳到下一个子级。
    level = Math.max(1, Math.min(level, counters.length + 1));
    prevLevel = level;
    counters[level - 1] = (counters[level - 1] ?? 0) + 1;
    counters.length = level;
    const outline = counters.join(".");
    // the generator honors the "unique within one parent" contract: on a repeat it re-rolls (the model's tolerance of duplicates is pinned separately by the edge suite)
    // 生成器遵守"同父项内唯一"契约：重复则换号（模型对重复的宽容行为由 edge 套件单独钉死）
    let title = cleanTitle(rng);
    let guard = 0;
    while (used.has(title) && guard++ < 5) title = cleanTitle(rng) + guard;
    used.add(title);
    const date = () =>
      rng.chance(0.15) ? "2026-13-40" : `2026-11-${String(1 + rng.int(28)).padStart(2, "0")}`;
    const cells = [
      rng.chance(0.4) ? `项目${rng.int(3)}` : "",
      rng.chance(0.4) ? `架构,安全${rng.chance(0.5) ? "，质量" : ""}` : "",
      rng.chance(0.3) ? rng.pick(["需求型", "专项型", "瞎写型"]) : "",
      rng.chance(0.35) ? date() : "",
      rng.chance(0.35) ? date() : "",
    ];
    if (unknownCol) cells.push(rng.chance(0.5) ? `附${rng.int(9)}` : "");
    const core = `| ${outline} | ${esc(title)} | ${cells.map(esc).join(" | ")} `;
    // 10%: missing trailing pipe (tolerated)
    // 10% 缺结尾管道（容错）
    lines.push(rng.chance(0.1) ? core : `${core}|`);
    rowLines.add(lines.length - 1);
    // transparent line
    // 透明行
    if (rng.chance(0.1)) lines.push(`<!-- 注释${rng.int(9)} -->`);
    // blank line transparent
    // 空行透明
    if (rng.chance(0.1)) lines.push("");
  }
  // preservation zone after the table: the first non-table row truncates the data region; everything after it is never parsed and preserved verbatim on write-back
  // 表格后的保留区：首个非表格行截断数据区，其后内容一律不解析、写回原样保留
  if (rng.chance(0.4)) lines.push(`自由文字垃圾行${rng.int(9)}`);
  // legacy key row → preservation zone
  // 旧键行 → 保留区
  if (rng.chance(0.3)) lines.push("- 状态: 瞎写");
  // legacy key row → preservation zone
  // 旧键行 → 保留区
  if (rng.chance(0.3)) lines.push("- 进度: abc");
  if (rng.chance(0.2)) lines.push("######  不构成工作项");
  // A non-table marker ends the ledger data region so the second table stays in the preservation zone.
  // 非表格行结束台账数据区，第二张表留在保留区。
  if (rng.chance(0.3)) {
    lines.push("## 保留区", "", "| 名称 | 说明 |", "|---|---|", "| 别的表 | 不算工作项 |");
  }
  return { lines, rowLines };
}

/**
 * Generate a journal document: legal day-heading variants + illegal day headings + a work-item
 * tree (including skip-level) + content lines / prose / blank lines
 *
 * 生成周记文档：合法日标题变体 + 非法日标题 + 工作项树（含越级）+ 内容/随笔/空行
 */
function genJournal(rng: Rng, mon: number): string[] {
  const lines: string[] = [`# ${weekFileName(mon).replace("-", "~")}（2026W46）`, ""];
  const dayCount = 1 + rng.int(4);
  for (let d = 0; d < dayCount; d++) {
    // may go out of bounds (±1 day)
    // 可能越界（±1 天）
    const day = mon + rng.int(9) - 1;
    const roll = rng.int(10);
    const dow = ((day - mon) + 7) % 7;
    if (roll < 4) lines.push(`## ${dayToString(day).replace(/-/g, "")}（星期${WEEKDAY_CHARS[dow]}）`);
    else if (roll < 6) lines.push(`## ${dayToString(day).slice(5)} 周${WEEKDAY_CHARS[dow]}`);
    else if (roll < 7) lines.push(`## ${dayToString(day)}`);
    else if (roll < 8) lines.push(`## 周${WEEKDAY_CHARS[dow]}`);
    else if (roll < 9) lines.push("## 备注小节");
    // may be out of bounds or illegal
    // 可能越界或非法
    else lines.push(`## 11-2${rng.int(10)}`);
    let prevLevel = 0;
    const itemCount = rng.int(5);
    for (let k = 0; k < itemCount; k++) {
      let level = Math.max(1, Math.min(4, prevLevel + (rng.chance(0.55) ? 1 : -rng.int(2))));
      prevLevel = level;
      if (rng.chance(0.08)) level = 1 + rng.int(4);
      lines.push(`${"#".repeat(level + 2)} ${cleanTitle(rng)}`);
      const contentCount = rng.int(3);
      for (let j = 0; j < contentCount; j++) {
        const text = rng.pick(CONTENT_TEXTS);
        const style = rng.int(4);
        if (style === 0) lines.push(`- ${text}`);
        else if (style === 1) lines.push(`* ${text}`);
        else if (style === 2) lines.push(`+ ${text}`);
        else lines.push(`  ${text}`);
      }
      if (rng.chance(0.3)) lines.push("这是一段当日随笔。");
      if (rng.chance(0.4)) lines.push("");
    }
  }
  return lines;
}

function collectNodes(days: JournalDay[]): JournalItemNode[] {
  const out: JournalItemNode[] = [];
  const visit = (n: JournalItemNode) => {
    out.push(n);
    n.children.forEach(visit);
  };
  for (const d of days) for (const it of d.items) visit(it);
  return out;
}

function findNode(days: JournalDay[], day: number, path: string[]): JournalItemNode | null {
  const d = days.find((x) => x.day === day);
  if (!d) return null;
  let list = d.items;
  for (let i = 0; i < path.length; i++) {
    const hit = list.find((n) => n.title === path[i] && n.level === i + 1);
    if (!hit) return null;
    if (i === path.length - 1) return hit;
    list = hit.children;
  }
  return null;
}

function runIteration(seed: number): void {
  const rng = makeRng(seed);
  // the Monday of W45/W46/W47
  // W45/W46/W47 的周一
  const mon = weekStartDay(parseDay("2026-11-09") + rng.int(3) * 7);

  // ---- Generate and parse ----
  // ---- 生成并解析 ----
  const gen = genLedger(rng);
  const ledgerLines = gen.lines;
  const ledgerRowLines = gen.rowLines;
  const items: LedgerItem[] = parseLedger("Prism Log/台账.md", ledgerLines.join("\n"));
  const journalLines = genJournal(rng, mon);
  const body = journalLines.join("\n");
  const keys = new Set(items.map((i) => pathKey(i.parentPath.concat(i.title))));
  const days = parseJournalWeek("f", weekFileName(mon), mon, body, keys);

  // parsing does not crash + structural invariant: the last path segment = the node's own
  // title; linked ⇔ the ledger contains that key (under skip-level nesting path.length may be
  // < level — path matching does not depend on levels; see the skip-level mutual-recognition
  // case in the edge suite)
  //
  // 解析不崩 + 结构不变量：path 末位 = 自身标题；linked ⇔ 台账有该键
  // （越级嵌套时 path.length 可 < level——路径匹配不依赖级别，见 edge 套件的越级互认用例）
  for (const n of collectNodes(days)) {
    assert.equal(n.path[n.path.length - 1], n.title, `seed=${seed} path 末位与标题不符`);
    assert.ok(n.level >= 1 && n.level <= 4, `seed=${seed} 级别越界`);
    assert.equal(n.linked, keys.has(pathKey(n.path)), `seed=${seed} linked 不一致`);
  }
  // read-only: source bytes untouched by parsing (parsing is a pure read)
  // 只读：原文字节未被解析行为改动（解析是纯读）
  for (const n of collectNodes(days)) {
    const raw = body.split("\n")[n.titleLine];
    assert.ok(raw.startsWith("#"), `seed=${seed} titleLine 指向非标题行`);
    assert.equal(raw.replace(/^#+\s+/, "").trim(), n.title);
  }

  // inheritance invariant (type is optional: empty is legal; a non-empty value must be declared by
  // the item itself or inherited from the nearest ancestor that declares one; whitelist validation
  // belongs to the display layer)
  // 继承不变量（类型可选：空合法；非空必须由自身声明或继承自最近声明该字段的祖先；白名单校验属展示层）
  const resolved = resolveLedger(items);
  const resolvedByKey = new Map(resolved.map((r) => [r.key, r]));
  const expectedType = (r: (typeof resolved)[number]): string => {
    if (r.fields.type !== undefined) return r.fields.type;
    for (let j = r.parentPath.length - 1; j >= 0; j--) {
      const anc = resolvedByKey.get(pathKey(r.parentPath.slice(0, j + 1)));
      if (anc?.fields.type !== undefined) return anc.fields.type;
    }
    return "";
  };
  for (const r of resolved) {
    assert.ok(r.project.length > 0, `seed=${seed} 项目为空`);
    assert.equal(r.type, expectedType(r), `seed=${seed} 类型继承不一致`);
    if (r.fields.roles.length) assert.deepEqual(r.roles, r.fields.roles);
    if (r.fields.type) assert.equal(r.type, r.fields.type);
    if (r.fields.project) assert.equal(r.project, r.fields.project);
  }

  // ---- entry-insertion idempotence: random ledger work-item path + random day ----
  // (idempotent under the current semantics: existing target = zero-line change;
  // missing target = headings only, no `- ` prewritten)
  //
  // ---- 补行幂等性：随机取一个台账工作项路径 + 随机日 ----
  // （现行语义下依然幂等：目标已存在 = 零行变更，缺失 = 只补标题不写 `- `）
  if (items.length) {
    const it = rng.pick(items);
    const path = it.parentPath.concat(it.title);
    const day = mon + rng.int(7);
    const first = upsertDayEntry(journalLines, mon, day, path);
    const second = upsertDayEntry(first.lines, mon, day, path);
    const third = upsertDayEntry(second.lines, mon, day, path);
    assert.deepEqual(second.lines, first.lines, `seed=${seed} 补行非幂等(2)`);
    assert.deepEqual(third.lines, second.lines, `seed=${seed} 补行非幂等(3)`);
    assert.deepEqual(third.cursorLine, second.cursorLine, `seed=${seed} 光标不固定`);

    // after insertion the target node parses out, and insertion adds no content lines
    // (weekly-note editing: headings only, no `- ` prewritten — the count of lines
    // that are "a single list marker with no text" is unchanged across the call; click-to-create
    // without typing = the zero-record rule)
    //
    // 补行后可解析出目标节点，且补行不新增内容行（周记编辑态：
    // 只补标题不预写 `- `——调用前后"仅一个列表符、无文字"的行数不变，
    // 点击建行不打字 = 零记录）
    const emptyListLineCount = (ls: string[]) =>
      ls.filter((l) => /^\s*[-*+]\s*$/.test(l)).length;
    assert.equal(
      emptyListLineCount(first.lines),
      emptyListLineCount(journalLines),
      `seed=${seed} 补行新增了内容行`,
    );
    const reparsed = parseJournalWeek("f", weekFileName(mon), mon, first.lines.join("\n"), keys);
    const node = findNode(reparsed, day, path);
    assert.ok(node, `seed=${seed} 补行后节点缺失: ${path.join("/")}`);
  }

  // ---- ledger update: rename + child preservation + surgical byte conservation ----
  // ---- 台账更新：改名 + 子项保留 + 外科手术式字节守恒 ----
  if (items.length) {
    const target = rng.pick(items);
    // The new title must stay unique within the same parent (the strict data contract).
    // 新标题必须仍在同一父项内唯一（严格数据契约）。
    let newTitle = cleanTitle(rng) + "改";
    let titleGuard = 0;
    while (
      items.some(
        (i) =>
          i !== target &&
          pathKey(i.parentPath) === pathKey(target.parentPath) &&
          i.title === newTitle,
      ) &&
      titleGuard++ < 5
    ) {
      newTitle = cleanTitle(rng) + "改" + titleGuard;
    }
    const updated = upsertLedgerItem(ledgerLines, target.parentPath, target.title, target.fields, newTitle);
    // surgical invariant: rename touches only the target row — all other rows (including the preservation zone) byte-identical, line count unchanged
    // 外科手术不变量：改名只改目标行——其余行（含保留区）逐字节不动，行数不变
    assert.equal(updated.lines.length, ledgerLines.length, `seed=${seed} 改名行数变化`);
    for (let i = 0; i < ledgerLines.length; i++) {
      if (i === target.line) continue;
      assert.equal(updated.lines[i], ledgerLines[i], `seed=${seed} 改名波及第 ${i} 行`);
    }
    const reparsed = parseLedger("Prism Log/台账.md", updated.lines.join("\n"));
    // item-set multiset conservation: group by "final full path" (descendants' parent-chain prefixes
    // follow the rename; unrelated items as-is), compare groups by sorted (level|fields) — duplicate
    // same-name items are included in the group comparison, not dependent on find-first order
    //
    // 项集多重集守恒：按"最终完整路径"分组（后代父链前缀随改名延续，无关项原样），
    // 组内 (level|fields) 排序后全等——重复同名项也纳入组比较，不依赖 find-first 顺序
    const oldFull = target.parentPath.concat(target.title);
    const newFull = target.parentPath.concat(newTitle);
    const finalPathOf = (i: LedgerItem): string[] => {
      if (i === target) return newFull;
      const isDescendant =
        i.parentPath.length >= oldFull.length &&
        pathKey(i.parentPath.slice(0, oldFull.length)) === pathKey(oldFull);
      const parent = isDescendant
        ? newFull.concat(i.parentPath.slice(oldFull.length))
        : i.parentPath;
      return parent.concat(i.title);
    };
    const sig = (i: LedgerItem) =>
      `${i.level}|${JSON.stringify(i.fields, Object.keys(i.fields).sort())}`;
    const groupOf = (list: LedgerItem[], pathOf: (i: LedgerItem) => string[]) => {
      const map = new Map<string, string[]>();
      for (const i of list) {
        const k = pathKey(pathOf(i));
        const arr = map.get(k) ?? [];
        arr.push(sig(i));
        map.set(k, arr);
      }
      for (const [k, arr] of map) map.set(k, arr.sort());
      return map;
    };
    const beforeGroups = groupOf(items, finalPathOf);
    const afterGroups = groupOf(reparsed, (i) => i.parentPath.concat(i.title));
    assert.equal(afterGroups.size, beforeGroups.size, `seed=${seed} 项组数量变化`);
    for (const [k, arr] of beforeGroups) {
      assert.deepEqual(afterGroups.get(k), arr, `seed=${seed} 项组内容变化: ${k.replace(/\u001f/g, "/")}`);
    }

    // journal rename coupling (exact positional assertions):
    // 1) every in-day node on an old path → same level + new title; 2) every other node's title line
    // untouched; 3) after the rename the old path is gone. Count rule: rename covers the whole file
    // (including orphan titles outside day sections) ≥ the in-day match count
    //
    // 周记改名联动（位置精确断言）：
    // 1) 日内每个旧路径节点所在行 → 同级别 + 新标题；2) 其余节点标题行分毫不动；
    // 3) 改名后旧路径清零。计数口径：rename 覆盖全文件（含日小节外孤儿标题）≥ 日内匹配数
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const oldPath = target.parentPath.concat(target.title);
    const beforeNodes = collectNodes(days);
    const beforeLines = body.split("\n");
    const renamed = renameTitleInJournal(body, target.parentPath, target.title, newTitle);
    const afterLines = renamed.body.split("\n");
    let inDayMatched = 0;
    for (const n of beforeNodes) {
      const hashes = "#".repeat(n.level + 2);
      if (pathKey(n.path) === pathKey(oldPath)) {
        inDayMatched++;
        assert.match(
          afterLines[n.titleLine],
          new RegExp(`^${hashes} ${esc(newTitle)}$`),
          `seed=${seed} 匹配节点行未按新标题落盘`,
        );
      } else {
        assert.equal(afterLines[n.titleLine], beforeLines[n.titleLine], `seed=${seed} 无关节点行被改动`);
      }
    }
    assert.ok(renamed.count >= inDayMatched, `seed=${seed} 改名计数少于日内匹配`);
    const rawMatches = beforeLines.filter((l) => {
      const m = /^#{3,6}\s+(.*)$/.exec(l);
      return m && m[1].trim() === target.title;
    }).length;
    assert.ok(renamed.count <= rawMatches, `seed=${seed} 改名计数超过同名标题行总数`);
    const afterDays = parseJournalWeek("f", weekFileName(mon), mon, renamed.body, new Set(
      reparsed.map((i) => pathKey(i.parentPath.concat(i.title))),
    ));
    for (const n of collectNodes(afterDays)) {
      assert.notEqual(pathKey(n.path), pathKey(oldPath), `seed=${seed} 改名后旧路径仍在`);
    }
  }

  // status-derivation invariant (random record sequences)
  // 状态推导不变量（随机记录序列）
  const recCount = rng.int(6);
  const recs = [];
  for (let k = 0; k < recCount; k++) {
    recs.push({ day: mon + rng.int(7), text: rng.pick(CONTENT_TEXTS) });
  }
  recs.sort((a, b) => a.day - b.day);
  for (let asOf = mon; asOf <= mon + 7; asOf++) {
    const d = deriveStatus(recs, asOf);
    assert.ok(["未开始", "进行中", "阻塞", "已完成"].includes(d.status));
    if (d.firstRecordDay !== undefined) {
      assert.ok(d.firstRecordDay <= (d.lastRecordDay as number));
      assert.ok(d.firstRecordDay <= asOf);
      assert.ok(d.lastRecordDay! <= asOf);
    } else {
      assert.equal(d.status, "未开始");
    }
    if (d.status === "已完成") assert.ok(d.completedDay !== undefined);
    if (d.status === "阻塞") assert.ok(d.blockedDay !== undefined);
  }

  // week file name roundtrip
  // 周文件名 roundtrip
  assert.deepEqual(parseWeekFileName(weekFileName(mon)), [mon, mon + 6]);

  // ledger upsert idempotence: updating twice after a field change = fixed point (surgical — the second pass changes no cells)
  // 台账 upsert 幂等：改字段后更新两次 = 定点（外科手术式——第二次不再有单元格变化）
  if (items.length) {
    const t = rng.pick(items);
    const fields2: LedgerFields = { ...t.fields, project: (t.fields.project ?? "P") + "X" };
    const once = upsertLedgerItem(ledgerLines, t.parentPath, t.title, fields2);
    const twice = upsertLedgerItem(once.lines, t.parentPath, t.title, fields2);
    assert.deepEqual(twice.lines, once.lines, `seed=${seed} 台账更新非幂等`);
    // only the target row changed: all other rows (including the preservation zone) byte-identical
    // 只改目标行：其余行（含保留区）逐字节不动
    assert.equal(once.lines.length, ledgerLines.length, `seed=${seed} 更新行数变化`);
    for (let i = 0; i < ledgerLines.length; i++) {
      if (i === t.line) continue;
      assert.equal(once.lines[i], ledgerLines[i], `seed=${seed} 更新波及第 ${i} 行`);
    }
    // rename second pass: after the rename the old path no longer exists (findLedgerItem returns -1)
    // 改名二连：改名后旧路径已不存在（findLedgerItem 归零）
    const nt = cleanTitle(rng) + "再改";
    const renamed = upsertLedgerItem(once.lines, t.parentPath, t.title, t.fields, nt);
    assert.equal(findLedgerItem(renamed.lines, t.parentPath, t.title), -1, `seed=${seed} 旧名改名后仍可命中`);
  }

  // report aggregation: entries all come from the ledger, depth = parent-chain depth
  // 报告聚合：条目都来自台账、depth = 父链深度
  if (items.length) {
    const groups = aggregateReport(items, days, mon, mon + 6);
    const titleSet = new Set(items.map((i) => i.title));
    for (const g of groups) {
      for (const r of g.roles) {
        for (const s of r.statuses) {
          for (const e of s.entries) {
            assert.ok(titleSet.has(e.title), `seed=${seed} 报告条目不在台账: ${e.title}`);
          }
        }
      }
    }
    // depth assertions (need the resolved ledger for comparison)
    // depth 断言（需要台账对象比对）
    const byKey = new Map(resolveLedger(items).map((r) => [r.key, r]));
    const all = groups.flatMap((g) => g.roles.flatMap((r) => r.statuses.flatMap((s) => s.entries)));
    for (const e of all) {
      const r = [...byKey.values()].find((x) => x.title === e.title);
      assert.ok(r, `seed=${seed} 报告条目无台账对应`);
      assert.equal(e.depth, r!.parentPath.length, `seed=${seed} depth 不一致`);
    }
  }

  // record grouping: keys must come from node paths
  // 记录分组：键必须来自节点路径
  const records = buildWorkRecords(days);
  for (const key of records.keys()) {
    assert.ok(collectNodes(days).some((n) => pathKey(n.path) === key), `seed=${seed} 记录键无对应节点`);
  }
}

function runWithDiag(seed: number): void {
  try {
    runIteration(seed);
  } catch (e) {
    // on failure print the reproducible raw documents (the seed already reproduces the generators; printed here for human debugging)
    // 失败时打印可复现的原始文档（种子已可复现生成器，此处直接人读排障）
    const rng = makeRng(seed);
    const mon = weekStartDay(parseDay("2026-11-09") + rng.int(3) * 7);
    const ledgerLines = genLedger(rng).lines;
    const journalLines = genJournal(rng, mon);
    console.error(`--- seed=${seed} 周一=${dayToString(mon)} ---`);
    console.error("[ledger]\n" + ledgerLines.join("\n"));
    console.error("[journal]\n" + journalLines.join("\n"));
    throw e;
  }
}

// Fixture: seeded generators produce randomized dirty Chinese ledger and journal documents; assertions target the full invariant battery.
// 夹具：种子化生成器产出随机脏中文台账/周记文档，断言目标为全部不变量。
test("fuzz: run all invariants over 400 randomized dirty documents", () => {
  for (let seed = 1; seed <= 400; seed++) {
    runWithDiag(seed);
  }
});

// Fixture: the same generators replayed on fixed hard seeds; assertions identical to the randomized sweep.
// 夹具：同一生成器按固定疑难种子重放，断言与随机扫描一致。
test("fuzz: regression over fixed hard seeds (anti-regression)", () => {
  for (const seed of [7, 42, 99, 123, 150, 777, 2026, 888, 20261113]) {
    runWithDiag(seed);
  }
});

// ---------- Config-vocabulary and ledger batch-governance fuzz invariants ----------
// ---------- 配置.md 角色词表与台账批量治理的 fuzz 不变量 ----------

const ROLE_NAMES = ["架构", "安全", "质量", "经理", "a|b", "需求(123)-v1.*"];
const ROLE_DESCS = ["方案设计与评审", "", "含|竖线的说明", "带 空格 的说明", "x"];

/**
 * Generate a 配置.md document: random combinations of missing alignment row / unknown column /
 * comment line / illegal row / other sections / free text outside the table
 *
 * 生成配置.md 文档：缺对齐行 / 未知列 / 注释行 / 非法行 / 其他分节 / 表格外文字 随机组合
 */
function genConfig(rng: Rng): { lines: string[]; expected: ConfigRoleEntry[] } {
  const lines: string[] = ["# 配置", ""];
  const expected: ConfigRoleEntry[] = [];
  if (rng.chance(0.15)) lines.push(`说明文字${rng.int(99)}。`, "");
  // no section → empty vocabulary
  // 无分节 → 空词表
  if (rng.chance(0.1)) return { lines, expected };
  lines.push("## 角色", "");
  if (rng.chance(0.2)) lines.push(`<!-- 注释${rng.int(9)} -->`);
  const unknownCol = rng.chance(0.3);
  lines.push(unknownCol ? "| 名称 | 说明 | 附加 |" : "| 名称 | 说明 |");
  // otherwise the alignment row is missing
  // 其余缺对齐行
  if (rng.chance(0.85)) lines.push(unknownCol ? "|---|---|---|" : "|---|---|");
  const roles = ROLE_NAMES.filter(() => rng.chance(0.55));
  if (!roles.length) roles.push(ROLE_NAMES[0]);
  const esc = (s: string) => s.replace(/\|/g, "\\|");
  for (const name of roles) {
    const desc = rng.pick(ROLE_DESCS);
    expected.push({ name, desc });
    lines.push(`| ${esc(name)} | ${esc(desc)} |${unknownCol ? ` 附${rng.int(9)} |` : ""}`);
  }
  // illegal row → skipped
  // 非法行 → 跳过
  if (rng.chance(0.3)) lines.push(rng.chance(0.5) ? "| | 空名行 |" : "|  ");
  if (rng.chance(0.3)) lines.push("", "表格后的自由文字。");
  if (rng.chance(0.4)) {
    lines.push("", "## 其他分节", "", "| 名称 | 说明 |", "|---|---|", "| 不是角色 | 忽略 |");
  }
  return { lines, expected };
}

function runConfigIteration(seed: number): void {
  const rng = makeRng(seed);
  const { lines, expected } = genConfig(rng);
  // consumes rng right after genConfig so failure diagnostics replay in the same order reproducibly
  // 紧随 genConfig 消耗 rng，失败诊断按同序重放可复现
  const gen = genLedger(rng);
  const ledgerLines = gen.lines;
  const ledgerRowLines = gen.rowLines;
  const body = () => lines.join("\n");

  // C1 parsing does not crash + content conservation: parse results match the generator's expectations one by one (order/name/desc)
  // C1 解析不崩 + 内容守恒：解析结果与生成器预期逐条一致（顺序/名称/说明）
  assert.deepEqual(parseConfigRoles(body()), expected, `seed=${seed} 词表解析不符`);

  // C2 addRole: new words can be added and read back equal; duplicates error
  // C2 addRole：新词可加且回读一致；重复报错
  const fresh = `新词${seed}`;
  const added = addRole(lines, fresh, `说明${seed}`);
  assert.deepEqual(
    parseConfigRoles(added.join("\n")),
    [...expected, { name: fresh, desc: `说明${seed}` }],
    `seed=${seed} addRole 后词表不符`,
  );

  // C3 removeRole conservation: result = the original with exactly one row (the target) removed in order; no hit / empty word returned as-is
  // C3 removeRole 守恒：结果 = 原文按序剔除恰好一行（目标行）；未命中/空词原样
  if (!expected.length) {
    assert.deepEqual(removeRole(added, ""), added, `seed=${seed} 空词删除应原样`);
    return;
  }
  assert.throws(() => addRole(lines, expected[0].name), /已存在/, `seed=${seed} 重名未报错`);
  const victim = rng.pick(expected).name;
  const removed = removeRole(added, victim);
  let spliced = false;
  for (let k = 0; k < added.length; k++) {
    if (
      JSON.stringify([...added.slice(0, k), ...added.slice(k + 1)]) === JSON.stringify(removed)
    ) {
      spliced = true;
      break;
    }
  }
  assert.ok(spliced, `seed=${seed} removeRole 非单行剔除`);
  assert.deepEqual(
    parseConfigRoles(removed.join("\n")),
    [...expected.filter((r) => r.name !== victim), { name: fresh, desc: `说明${seed}` }],
    `seed=${seed} removeRole 后词表不符`,
  );
  assert.deepEqual(removeRole(removed, `不存在的词${seed}`), removed, `seed=${seed} 幂等删除失败`);

  // updateRoleDesc: line count unchanged, exactly one row differs, desc reads back equal, other entries as-is
  // updateRoleDesc：行数不变、恰好一行不同、说明回读一致、其余条目原样
  const target = rng.pick(expected).name;
  const newDesc = `新说明|${seed}`;
  const updated = updateRoleDesc(lines, target, newDesc);
  assert.equal(updated.length, lines.length, `seed=${seed} updateRoleDesc 行数变化`);
  let diff = 0;
  for (let k = 0; k < lines.length; k++) if (lines[k] !== updated[k]) diff++;
  assert.equal(diff, 1, `seed=${seed} updateRoleDesc 改动超过一行`);
  const reparsed = parseConfigRoles(updated.join("\n"));
  assert.equal(reparsed.find((r) => r.name === target)!.desc, newDesc, `seed=${seed} 说明回读不符`);
  assert.deepEqual(
    reparsed.filter((r) => r.name !== target),
    expected.filter((r) => r.name !== target),
    `seed=${seed} 无关条目被改动`,
  );
  assert.throws(() => updateRoleDesc(lines, `没有的词${seed}`, "x"), /没有角色/);

  // C5 rename: ordinary renames keep the desc; merging into an existing word = one row fewer (merged)
  // C5 rename：普通改名保留说明；并入已有词 = 并一行（merged）
  const fromRole = expected[0].name;
  const toNew = `改名${seed}`;
  const renamed = renameRoleInConfig(lines, fromRole, toNew);
  assert.equal(renamed.merged, false, `seed=${seed} 普通改名误报合并`);
  assert.deepEqual(
    parseConfigRoles(renamed.lines.join("\n")),
    expected.map((r) => (r.name === fromRole ? { name: toNew, desc: r.desc } : r)),
    `seed=${seed} 改名后词表不符`,
  );
  if (expected.length >= 2) {
    const mergeTarget = expected[expected.length - 1].name;
    const mergedDoc = renameRoleInConfig(lines, fromRole, mergeTarget);
    assert.equal(mergedDoc.merged, true, `seed=${seed} 合并未标记`);
    assert.deepEqual(
      parseConfigRoles(mergedDoc.lines.join("\n")),
      expected.filter((r) => r.name !== fromRole),
      `seed=${seed} 合并后词表不符`,
    );
  }

  // ledger batch-governance conservation: per-role hit counts before/after replace (direct-declaration rule) + surgical byte/field conservation
  // 台账批量治理守恒：替换前后各角色命中计数（直接声明口径）+ 外科手术式字节/字段守恒
  const items = parseLedger("Prism Log/台账.md", ledgerLines.join("\n"));
  const declared = [...new Set(items.flatMap((i) => i.fields.roles))];
  const from = declared.length ? rng.pick(declared) : "架构";
  const others = declared.filter((w) => w !== from);
  const to = others.length && rng.chance(0.5) ? rng.pick(others) : `治理新词${seed % 7}`;
  const universe = new Set<string>(declared.concat([from, to]));
  const before = new Map<string, number>();
  for (const w of universe) before.set(w, countRoleHits(items, w));
  const overlap = items.filter(
    (i) => i.fields.roles.includes(from) && i.fields.roles.includes(to),
  // dual-word on one item: references merge into one, hits counted per item instead of summed (merge rule)
  // 同项双词：引用并为一处，命中按项计数不再相加（合并口径）
  ).length;
  const mergedExpected = overlap > 0;
  const r = batchReplaceRole(ledgerLines, from, to);
  assert.equal(r.hits, before.get(from), `seed=${seed} 命中数不符`);
  // surgical invariant: line count unchanged; the preservation zone (outside table data rows) byte-identical; changed row count = hit count
  // 外科手术不变量：行数不变；保留区（表格数据行之外）逐字节不动；改动行数 = 命中数
  assert.equal(r.lines.length, ledgerLines.length, `seed=${seed} 批量替换行数变化`);
  let changedRows = 0;
  for (let i = 0; i < ledgerLines.length; i++) {
    if (ledgerRowLines.has(i)) {
      if (r.lines[i] !== ledgerLines[i]) changedRows++;
    } else {
      assert.equal(r.lines[i], ledgerLines[i], `seed=${seed} 保留区第 ${i} 行被改动`);
    }
  }
  assert.equal(changedRows, r.hits, `seed=${seed} 改动行数与命中数不符`);
  const reparsedLedger = parseLedger("Prism Log/台账.md", r.lines.join("\n"));
  for (const w of universe) {
    const expectW =
      w === from
        ? 0
        : w === to
          ? (before.get(from) ?? 0) + (before.get(to) ?? 0) - overlap
          : before.get(w);
    assert.equal(countRoleHits(reparsedLedger, w), expectW, `seed=${seed} 「${w}」命中计数不守恒`);
  }
  const rr = batchRenameRole(ledgerLines, from, to);
  assert.deepEqual(rr.lines, r.lines, `seed=${seed} batchRename 与 replace 写回不一致`);
  assert.equal(rr.merged, mergedExpected, `seed=${seed} merged 标记不符`);
  const again = batchReplaceRole(r.lines, from, to);
  assert.equal(again.hits, 0, `seed=${seed} 替换非定点（二连未清零）`);
  assert.deepEqual(again.lines, r.lines, `seed=${seed} 替换非幂等`);
  // non-role field multiset conservation: grouped by final path, groups equal after sorting (level|project|type|plan dates)
  // 非角色字段的多重集守恒：按最终路径分组，组内 (level|project|type|计划日期) 排序后全等
  const groupSig = (list: LedgerItem[]) => {
    const map = new Map<string, string[]>();
    for (const i of list) {
      const k = pathKey(i.parentPath.concat(i.title));
      const arr = map.get(k) ?? [];
      arr.push(
        `${i.level}|${JSON.stringify(i.fields.project ?? null)}|${JSON.stringify(i.fields.type ?? null)}|` +
          `${JSON.stringify(i.fields.planStartDay ?? null)}|${JSON.stringify(i.fields.planEndDay ?? null)}`,
      );
      map.set(k, arr);
    }
    for (const [k, arr] of map) map.set(k, arr.sort());
    return map;
  };
  const beforeSig = groupSig(items);
  const afterSig = groupSig(reparsedLedger);
  assert.equal(afterSig.size, beforeSig.size, `seed=${seed} 项组数量变化`);
  for (const [k, arr] of beforeSig) {
    assert.deepEqual(
      afterSig.get(k),
      arr,
      `seed=${seed} 非角色字段变化: ${k.replace(/\u001f/g, "/")}`,
    );
  }
}

function runConfigWithDiag(seed: number): void {
  try {
    runConfigIteration(seed);
  } catch (e) {
    const rng = makeRng(seed);
    const gen = genConfig(rng);
    const ledger = genLedger(rng);
    console.error(`--- seed=${seed} ---`);
    console.error("[config]\n" + gen.lines.join("\n"));
    console.error("[expected]\n" + JSON.stringify(gen.expected));
    console.error("[ledger]\n" + ledger.lines.join("\n"));
    throw e;
  }
}

// Fixture: seeded generators produce randomized Chinese config and ledger documents; assertions target vocabulary parse/write-back and batch-governance invariants.
// 夹具：种子化生成器产出随机中文配置与台账文档，断言目标为词表解析/写回与批量治理不变量。
test("fuzz: run vocabulary parse/write-back and batch-governance invariants over 300 randomized config documents", () => {
  for (let seed = 1; seed <= 300; seed++) {
    runConfigWithDiag(seed);
  }
});

// Fixture: the same generators replayed on fixed hard seeds; assertions identical to the randomized sweep.
// 夹具：同一生成器按固定疑难种子重放，断言与随机扫描一致。
test("fuzz: config-vocabulary regression over fixed hard seeds (anti-regression)", () => {
  for (const seed of [7, 42, 99, 123, 150, 777, 2026, 888, 20261113]) {
    runConfigWithDiag(seed);
  }
});

// ---------- Journal maintenance pass fuzz invariants (shell cleanup + sorting) ----------
// ---------- 周记维护 pass 的 fuzz 不变量（清壳 + 排序） ----------

/**
 * Randomized maintenance-pass iteration : reuses genJournal/genLedger to generate dirty
 * documents (random combinations of out-of-order / shells / skip-level / prose / blank lines /
 * note sections), random today (possibly before the whole week = fully exempt), ledger order
 * produced by ledger parsing (naturally containing skip-level mutual-recognition paths). The
 * rng consumption order is fixed, so failure diagnostics replay in the same order reproducibly.
 *
 * 维护 pass 随机迭代：复用 genJournal/genLedger 生成脏文档（乱序/壳/越级/随笔/
 * 空行/备注节随机组合），today 随机（可早于全周 = 全豁免），台账序由台账解析产出
 * （天然含越级互认路径）。rng 消耗顺序固定，失败诊断按同序重放可复现。
 */
function runMaintenanceIteration(seed: number): void {
  const rng = makeRng(seed);
  // the Monday of W45/W46/W47
  // W45/W46/W47 的周一
  const mon = weekStartDay(parseDay("2026-11-09") + rng.int(3) * 7);
  const gen = genLedger(rng);
  const items: LedgerItem[] = parseLedger("Prism Log/台账.md", gen.lines.join("\n"));
  const ledgerOrder = items.map((i) => pathKey(i.parentPath.concat(i.title)));
  const journalLines = genJournal(rng, mon);
  const body = journalLines.join("\n");
  // mon-1 to mon+7 (before the whole week → fully exempt)
  // mon-1 ~ mon+7（早于全周 → 全豁免）
  const today = mon + rng.int(9) - 1;
  const todayCompact = dayToString(today).replace(/-/g, "");
  const keys = new Set(ledgerOrder);

  // Expected shells (independent replay: heading scan + shell predicate — the predicate rule is pinned by test cases in the model/edge suites)
  // 期望壳（独立重放：标题扫描 + 壳谓词——谓词口径由 model/edge 套件的测试用例钉死）
  const threshold = today - SHELL_EXEMPT_DAYS;
  // `${day}\u001f${pathKey}` → expected removal count
  // `${day}\u001f${pathKey}` → 期望删除数
  const expectedShells = new Map<string, number>();
  let expectedShellCount = 0;
  const isShell = (b: DaySectionBlockScan): boolean =>
    b.contentLines.length === 0 && b.children.every(isShell);
  for (const sec of scanJournalDaySections(journalLines, mon)) {
    // exempt: later than today − exemption window (default today only)
    // 豁免：晚于 today − 豁免期（默认仅当日）
    if (sec.day > threshold) continue;
    const visit = (b: DaySectionBlockScan): void => {
      if (isShell(b)) {
        // tally every shell title in the whole branch (same rule as removedShellCount: parents/middle levels merged in by the recursive whole-branch pass also count)
        // 整枝内全部壳标题计数（与 removedShellCount 口径一致：递归整枝并入的父/中间层也算）
        const tally = (bb: DaySectionBlockScan): void => {
          const k = `${sec.day}\u001f${pathKey(bb.path)}`;
          expectedShells.set(k, (expectedShells.get(k) ?? 0) + 1);
          expectedShellCount++;
          bb.children.forEach(tally);
        };
        tally(b);
        return;
      }
      b.children.forEach(visit);
    };
    sec.blocks.forEach(visit);
  }

  // Input arguments not rewritten
  // 输入参数未被改写
  const r1 = maintenancePass(body, mon, todayCompact, ledgerOrder);
  assert.equal(body, journalLines.join("\n"), `seed=${seed} 输入串被改写`);
  assert.deepEqual(
    ledgerOrder,
    items.map((i) => pathKey(i.parentPath.concat(i.title))),
    `seed=${seed} ledgerOrder 被改写`,
  );
  assert.equal(r1.cleaned, expectedShellCount > 0, `seed=${seed} cleaned 标志与期望壳不符`);
  assert.equal(r1.removedShellCount, expectedShellCount, `seed=${seed} 壳计数与期望不符`);

  // Work-item multiset conservation: the decrease is exactly past-day pure shells (counted by (day, pathKey)); zero out-of-thin-air additions
  // 工作项多重集守恒：减少的恰为既往日纯壳（按 (day, pathKey) 计数）、零凭空新增
  const before = parseJournalWeek("f", weekFileName(mon), mon, body, keys);
  const after = parseJournalWeek("f", weekFileName(mon), mon, r1.text, keys);
  const multisetOf = (ds: JournalDay[]): Map<string, number> => {
    const m = new Map<string, number>();
    const visit = (d: JournalDay, n: JournalItemNode) => {
      const k = `${d.day}\u001f${pathKey(n.path)}`;
      m.set(k, (m.get(k) ?? 0) + 1);
      n.children.forEach((c) => visit(d, c));
    };
    for (const d of ds) d.items.forEach((it) => visit(d, it));
    return m;
  };
  const beforeMs = multisetOf(before);
  const afterMs = multisetOf(after);
  for (const k of new Set([...beforeMs.keys(), ...afterMs.keys()])) {
    const beforeN = beforeMs.get(k) ?? 0;
    const afterN = afterMs.get(k) ?? 0;
    if (afterN === beforeN) continue;
    assert.ok(afterN < beforeN, `seed=${seed} 工作项凭空新增: ${k.replace(/\u001f/g, "/")}`);
    assert.ok(
      Number(k.slice(0, k.indexOf("\u001f"))) <= threshold,
      `seed=${seed} 豁免期小节被清壳: ${k.replace(/\u001f/g, "/")}`,
    );
    assert.equal(
      beforeN - afterN,
      expectedShells.get(k) ?? 0,
      `seed=${seed} 删除量与期望纯壳不符: ${k.replace(/\u001f/g, "/")}`,
    );
  }

  // Content-line multiset conservation (including empty `- ` lines — the full-scope rule protecting pseudo-shells)
  // 内容行多重集守恒（含空 `- ` 行——假壳保护的全量口径）
  const contentOf = (ds: JournalDay[]): Map<string, number> => {
    const m = new Map<string, number>();
    const visit = (d: JournalDay, n: JournalItemNode) => {
      for (const c of n.content) {
        const k = `${d.day}\u001f${pathKey(n.path)}\u001f${c}`;
        m.set(k, (m.get(k) ?? 0) + 1);
      }
      n.children.forEach((ch) => visit(d, ch));
    };
    for (const d of ds) d.items.forEach((it) => visit(d, it));
    return m;
  };
  assert.deepEqual(contentOf(after), contentOf(before), `seed=${seed} 内容行多重集被破坏`);

  // Prose conservation (pinned in place → each day's prose list unchanged)
  // 随笔守恒（钉原位 → 每日随笔清单不变）
  const proseOf = (ds: JournalDay[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const d of ds) {
      for (const p of d.prose) {
        const k = `${d.day}\u001f${p}`;
        m.set(k, (m.get(k) ?? 0) + 1);
      }
    }
    return m;
  };
  assert.deepEqual(proseOf(after), proseOf(before), `seed=${seed} 随笔被改动`);

  // Idempotent three-pass fixed point + changed-flag self-consistency; no-change runs byte-identical
  // 幂等三连定点 + changed 自洽；无变化字节恒等
  const r2 = maintenancePass(r1.text, mon, todayCompact, ledgerOrder);
  const r3 = maintenancePass(r2.text, mon, todayCompact, ledgerOrder);
  assert.equal(r2.changed, false, `seed=${seed} 维护 pass 非幂等(2)`);
  assert.equal(r3.changed, false, `seed=${seed} 维护 pass 非幂等(3)`);
  assert.equal(r2.text, r1.text, `seed=${seed} 二连文本漂移`);
  assert.equal(r3.text, r2.text, `seed=${seed} 三连文本漂移`);
  assert.equal(r2.removedShellCount, 0, `seed=${seed} 幂等轮仍计壳`);
  assert.equal(r1.changed, r1.cleaned || r1.sorted, `seed=${seed} changed 标志不自洽`);
  if (!r1.changed) assert.equal(r1.text, body, `seed=${seed} 无变化却改写文本`);
}

function runMaintenanceDiag(seed: number): void {
  try {
    runMaintenanceIteration(seed);
  } catch (e) {
    // on failure print the reproducible raw documents (generators replayed from the seed in the same order, for human debugging)
    // 失败时打印可复现的原始文档（种子按同序重放生成器，人读排障）
    const rng = makeRng(seed);
    const mon = weekStartDay(parseDay("2026-11-09") + rng.int(3) * 7);
    const ledger = genLedger(rng);
    const journalLines = genJournal(rng, mon);
    console.error(`--- seed=${seed} 周一=${dayToString(mon)} ---`);
    console.error("[ledger]\n" + ledger.lines.join("\n"));
    console.error("[journal]\n" + journalLines.join("\n"));
    throw e;
  }
}

// Fixture: seeded generators produce randomized dirty Chinese journal and ledger documents; assertions target shell-cleanup and sorting invariants.
// 夹具：种子化生成器产出随机脏中文周记与台账文档，断言目标为清壳与排序不变量。
test("fuzz: run shell-cleanup and sorting invariants over 300 randomized dirty documents", () => {
  for (let seed = 1; seed <= 300; seed++) {
    runMaintenanceDiag(seed);
  }
});

// Fixture: the same generators replayed on fixed hard seeds; assertions identical to the randomized sweep.
// 夹具：同一生成器按固定疑难种子重放，断言与随机扫描一致。
test("fuzz: maintenance-pass regression over fixed hard seeds (anti-regression)", () => {
  for (const seed of [7, 42, 99, 123, 777, 2026, 888, 20261116]) {
    runMaintenanceDiag(seed);
  }
});
