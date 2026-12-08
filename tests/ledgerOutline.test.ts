import assert from "node:assert/strict";
import { test } from "node:test";

import {
  correctLedgerOutline,
  formatLedgerItem,
  normalizeLedgerKey,
  normalizeLedgerOutline,
  parseLedger,
  parseLedgerDetailed,
  parseDay,
  pathKey,
  reorderLedgerRows,
  upsertLedgerItem,
} from "../src/model.ts";

const HEADER = "| 层级编号 | 工作项 | 项目 | 角色 | 类型 | 计划开始 | 计划结束 |";
const ALIGN = "|---|---|---|---|---|---|---|";

function row(outline: string, title: string, ...cols: string[]): string {
  return `| ${outline} | ${title} | ${cols.join(" | ")} |`;
}

function body(rows: string[]): string {
  return [HEADER, ALIGN, ...rows].join("\n");
}

test("outline-number tree: prefix = parent/level; document row order = sibling order", () => {
  const text = body([
    row("1", "A", "", "", "", "", ""),
    row("1.1", "B", "", "", "", "", ""),
    row("1.2", "C", "", "", "", "", ""),
    row("2", "D", "", "", "", "", ""),
  ]);
  const detailed = parseLedgerDetailed("f", text);
  assert.equal(detailed.items.length, 4);
  assert.deepEqual(detailed.issues, []);
  assert.deepEqual(
    detailed.items.map((i) => [i.title, i.level, i.parentPath]),
    [
      ["A", 1, []],
      ["B", 2, ["A"]],
      ["C", 2, ["A"]],
      ["D", 1, []],
    ],
  );
});

test("parsed items expose the stored outline number for display", () => {
  const text = body([
    row("1", "A", "", "", "", "", ""),
    row("1.2", "C", "", "", "", "", ""),
    row("1.1", "B", "", "", "", "", ""),
  ]);
  const items = parseLedger("f", text);
  // Stored spelling, not the canonical rewrite: the parent picker mirrors the ledger as-is.
  // 存储拼写而非规范重写值：父项选择器与台账所见一致。
  assert.deepEqual(items.map((i) => i.outline), ["1", "1.2", "1.1"]);
});

test("stale sibling numbers follow row order; canonical values are recomputed", () => {
  const text = body([
    row("1", "A", "", "", "", "", ""),
    row("1.2", "C", "P", "", "", "", ""),
    row("1.1", "B", "", "", "", "", ""),
  ]);
  const detailed = parseLedgerDetailed("f", text);
  // Same parent (prefix 1), document order C then B -> canonical C=1.1, B=1.2
  // 同一父项（前缀 1），文档顺序 C 在前、B 在后 → 规范值 C=1.1、B=1.2
  assert.deepEqual(detailed.items.map((i) => i.title), ["A", "C", "B"]);
  assert.ok(detailed.issues.some((i) => i.code === "outlineStale" && i.expected === "1.1"));
  const norm = normalizeLedgerOutline(text.split("\n"));
  assert.equal(norm.changed, true);
  assert.deepEqual(norm.lines.slice(2), [
    row("1", "A", "", "", "", "", ""),
    row("1.1", "C", "P", "", "", "", ""),
    row("1.2", "B", "", "", "", "", ""),
  ]);
  // Idempotent
  // 幂等
  assert.equal(normalizeLedgerOutline(norm.lines).changed, false);
});

test("strict outline grammar: leading zeros, empty, and more than four segments are invalid", () => {
  const text = body([
    row("1", "A", "", "", "", "", ""),
    row("1.01", "leading-zero", "", "", "", "", ""),
    row("1..1", "double-dot", "", "", "", "", ""),
    row("1.1.1.1.1", "too-deep", "", "", "", "", ""),
    row("", "missing", "", "", "", "", ""),
    row("0", "zero", "", "", "", "", ""),
  ]);
  const detailed = parseLedgerDetailed("f", text);
  assert.deepEqual(detailed.items.map((i) => i.title), ["A"]);
  const invalid = detailed.issues.filter((i) => i.code === "outlineInvalid");
  assert.equal(invalid.length, 4);
  assert.ok(detailed.issues.some((i) => i.code === "outlineMissing"));
});

test("missing outline column: no work items and one error issue", () => {
  const text = [
    "| 工作项 | 项目 |",
    "|---|---|",
    "| A | P |",
  ].join("\n");
  const detailed = parseLedgerDetailed("f", text);
  assert.equal(detailed.items.length, 0);
  assert.deepEqual(detailed.issues.map((i) => i.code), ["outlineMissingColumn"]);
});

test("duplicate outline numbers and missing parents are ambiguous errors", () => {
  const dup = parseLedgerDetailed(
    "f",
    body([
      row("1", "A", "", "", "", "", ""),
      row("1.1", "X", "", "", "", "", ""),
      row("1.1", "Y", "", "", "", "", ""),
    ]),
  );
  assert.ok(dup.issues.some((i) => i.code === "outlineDuplicate"));
  // A only; the two 1.1 rows are invalid
  // 只保留 A；两行 1.1 均无效
  assert.equal(dup.items.length, 1);

  const missing = parseLedgerDetailed(
    "f",
    body([
      row("1", "A", "", "", "", "", ""),
      row("1.1.1", "orphan", "", "", "", "", ""),
    ]),
  );
  assert.ok(missing.issues.some((i) => i.code === "outlineParentMissing"));
  assert.deepEqual(missing.items.map((i) => i.title), ["A"]);
});

test("same-parent duplicate titles are errors (journal path would be ambiguous)", () => {
  const text = body([
    row("1", "A", "", "", "", "", ""),
    row("1.1", "X", "", "安全", "", "", ""),
    row("1.2", "X", "", "经理", "", "", ""),
  ]);
  const detailed = parseLedgerDetailed("f", text);
  assert.equal(detailed.items.length, 3);
  assert.ok(detailed.issues.some((i) => i.code === "titleDuplicate"));
  const r = upsertLedgerItem(text.split("\n"), [], "A", detailed.items[0].fields, "A改");
  assert.ok(r.issues.some((i) => i.severity === "error"));
  assert.deepEqual(r.lines, text.split("\n"));
});

test("physical order inconsistent with the tree: normalize renumbers only; correction reorders", () => {
  const text = body([
    row("1", "A", "", "", "", "", ""),
    row("2", "B", "", "", "", "", ""),
    row("1.1", "C", "", "", "", "", ""),
  ]);
  const detailed = parseLedgerDetailed("f", text);
  assert.ok(detailed.issues.some((i) => i.code === "outlineOrder"));
  const norm = normalizeLedgerOutline(text.split("\n"));
  // No row moves; the order issue remains.
  // 行序不变；顺序问题仍然存在。
  assert.ok(norm.issues.some((i) => i.code === "outlineOrder"));
  const fixed = correctLedgerOutline(text.split("\n"));
  assert.equal(fixed.error, undefined);
  assert.equal(fixed.changed, true);
  assert.deepEqual(fixed.lines.slice(2), [
    row("1", "A", "", "", "", "", ""),
    row("1.1", "C", "", "", "", "", ""),
    row("2", "B", "", "", "", "", ""),
  ]);
  assert.equal(fixed.issues.length, 0);
});

test("formatLedgerItem roundtrip with an explicit parent", () => {
  const r = formatLedgerItem("1.1", "子项", { project: "P", roles: ["架构"] });
  assert.equal(r, "| 1.1 | 子项 | P | 架构 |  |  |  |");
  const text = body([row("1", "父项", "", "", "", "", ""), r]);
  const items = parseLedger("f", text);
  assert.deepEqual(items[1].parentPath, ["父项"]);
  assert.equal(items[1].level, 2);
  assert.deepEqual(items[1].fields.roles, ["架构"]);
});

test("upsert assigns the next top-level/child number and keeps rename numbers", () => {
  let lines = ["# 台账", ""];
  const first = upsertLedgerItem(lines, [], "A", { roles: [] });
  assert.deepEqual(first.lines.slice(2, 5), [
    HEADER,
    ALIGN,
    row("1", "A", "", "", "", "", ""),
  ]);
  const child1 = upsertLedgerItem(first.lines, ["A"], "A1", { roles: [] });
  const child2 = upsertLedgerItem(child1.lines, ["A"], "A2", { roles: [] });
  const top2 = upsertLedgerItem(child2.lines, [], "B", { roles: [] });
  assert.equal(top2.lines[5], row("1.1", "A1", "", "", "", "", ""));
  assert.equal(top2.lines[6], row("1.2", "A2", "", "", "", "", ""));
  assert.equal(top2.lines[7], row("2", "B", "", "", "", "", ""));
  // Rename only the name cell; the outline number stays.
  // 只改名称单元格；层级编号保持不变。
  const renamed = upsertLedgerItem(top2.lines, ["A"], "A1", { roles: [] }, "A1改");
  assert.equal(renamed.lines[5], row("1.1", "A1改", "", "", "", "", ""));
});

test("reorder rewrites sibling numbers and preserves non-number cells", () => {
  const text = body([
    row("1", "A", "", "", "", "", ""),
    row("1.1", "X", "PX", "", "", "", ""),
    row("1.2", "Y", "PY", "", "", "", ""),
    row("2", "B", "", "", "", "", ""),
  ]);
  const keys = parseLedger("f", text).map((i) => pathKey(i.parentPath.concat(i.title)));
  const r = reorderLedgerRows(text.split("\n"), [keys[0], keys[2], keys[1], keys[3]]);
  assert.equal(r.error, undefined);
  assert.equal(r.changed, true);
  assert.deepEqual(r.lines.slice(2), [
    row("1", "A", "", "", "", "", ""),
    row("1.1", "Y", "PY", "", "", "", ""),
    row("1.2", "X", "PX", "", "", "", ""),
    row("2", "B", "", "", "", "", ""),
  ]);
});

test("outline header aliases normalize to the canonical column", () => {
  assert.equal(normalizeLedgerKey("层级编号"), "层级编号");
  assert.equal(normalizeLedgerKey("Outline Number"), "层级编号");
  assert.equal(normalizeLedgerKey("outline no."), "层级编号");
  assert.equal(normalizeLedgerKey("Outline No"), "层级编号");
});

test("plan dates still parse from the outline-format table", () => {
  const text = body([
    row("1", "A", "", "", "", "2026-11-09", "2026-11-20"),
  ]);
  const item = parseLedger("f", text)[0];
  assert.equal(item.fields.planStartDay, parseDay("2026-11-09"));
  assert.equal(item.fields.planEndDay, parseDay("2026-11-20"));
});
