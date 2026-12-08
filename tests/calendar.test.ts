import assert from "node:assert/strict";
import { test } from "node:test";

import { monthGrid, parseDay, weekStartDay } from "../src/model.ts";

// ---------- month-grid pure function (first weekday Monday=0 + days in month) ----------
// ---------- 月历网格纯函数（首日星期周一=0 + 当月天数） ----------

/**
 * Independent yardstick: convert directly from the UTC weekday number (Sunday=0) to Monday=0, without going through weekStartDay/parseDay
 *
 * 独立口径：直接由 UTC 星期数（周日=0）换算周一=0，不经过 weekStartDay/parseDay
 */
function mondayIndex(iso: string): number {
  const d = new Date(`${iso}T00:00:00Z`);
  return (d.getUTCDay() + 6) % 7;
}

// Pure calendar math on monthGrid; asserts first weekday and day count against known dates, no language-dependent data.
// monthGrid 纯月历数学；对照已知日期断言首日星期与天数，不涉语言相关数据。
test("monthGrid: regular month 2026-11 gives first weekday Sunday (6) and 30 days", () => {
  const g = monthGrid(2026, 11);
  assert.ok(g);
  assert.equal(g.year, 2026);
  assert.equal(g.month, 11);
  // 2026-11-01 is a Sunday (11-09 is a Monday)
  // 2026-11-01 是周日（11-09 为周一）
  assert.equal(g.firstWeekday, 6);
  assert.equal(g.daysInMonth, 30);
});

// Same pure math, January 2024 anchor; asserts Monday start and 31 days.
// 同样的纯数学，以 2024 年 1 月为锚；断言周一起始与 31 天。
test("monthGrid: regular month 2024-01 gives first weekday Monday (0) and 31 days", () => {
  const g = monthGrid(2024, 1);
  assert.ok(g);
  // 2024-01-01 is a Monday
  // 2024-01-01 周一
  assert.equal(g.firstWeekday, 0);
  assert.equal(g.daysInMonth, 31);
});

// Same pure math, January 2026 anchor; asserts Thursday start and 31 days.
// 同样的纯数学，以 2026 年 1 月为锚；断言周四起始与 31 天。
test("monthGrid: regular month 2026-01 gives first weekday Thursday (3) and 31 days", () => {
  const g = monthGrid(2026, 1);
  assert.ok(g);
  // 2026-01-01 is a Thursday
  // 2026-01-01 周四
  assert.equal(g.firstWeekday, 3);
  assert.equal(g.daysInMonth, 31);
});

// Leap-year math (4-year and 400-year cycles); asserts February lengths and first weekdays.
// 闰年数学（4 年与 400 年周期）；断言二月天数与首日星期。
test("monthGrid: leap Februaries give 29 days for 2024 and 2000", () => {
  // Divisible by 4 → leap
  // 4 年周期闰
  assert.equal(monthGrid(2024, 2)?.daysInMonth, 29);
  // 2024-02-01 is a Thursday
  // 2024-02-01 周四
  assert.equal(monthGrid(2024, 2)?.firstWeekday, 3);
  // Divisible by 400 → leap
  // 400 年周期闰
  assert.equal(monthGrid(2000, 2)?.daysInMonth, 29);
  // 2000-02-01 is a Tuesday
  // 2000-02-01 周二
  assert.equal(monthGrid(2000, 2)?.firstWeekday, 1);
});

// Century non-leap math; asserts 1900/2100 February lengths plus a plain-year control.
// 世纪非闰数学；断言 1900/2100 二月天数与普通平年对照。
test("monthGrid: non-leap century Februaries give 28 days for 1900 and 2100", () => {
  assert.equal(monthGrid(1900, 2)?.daysInMonth, 28);
  // 1900-02-01 is a Thursday
  // 1900-02-01 周四
  assert.equal(monthGrid(1900, 2)?.firstWeekday, 3);
  assert.equal(monthGrid(2100, 2)?.daysInMonth, 28);
  // Plain non-leap year control
  // 普通平年对照
  assert.equal(monthGrid(2023, 2)?.daysInMonth, 28);
});

// Boundary years cross-checked against the independent UTC yardstick (mondayIndex); no language data.
// 边界年份用独立 UTC 口径（mondayIndex）交叉验证；不涉语言数据。
test("monthGrid: boundary years 1000/9999 and December stay in range", () => {
  const lo = monthGrid(1000, 1);
  assert.ok(lo);
  assert.equal(lo.daysInMonth, 31);
  // Independent-yardstick cross-check: the weekStartDay subtraction equals the UTC weekday conversion
  // 独立口径交叉验证：weekStartDay 减法 == UTC 星期数换算
  assert.equal(lo.firstWeekday, mondayIndex("1000-01-01"));
  const hi = monthGrid(9999, 12);
  assert.ok(hi);
  assert.equal(hi.daysInMonth, 31);
  assert.equal(hi.firstWeekday, mondayIndex("9999-12-01"));
  assert.equal(monthGrid(2024, 12)?.daysInMonth, 31);
});

// All 12 months of 2026 spot-checked against parseDay/weekStartDay arithmetic; pure alignment math.
// 2026 年 12 个月逐月抽查，对照 parseDay/weekStartDay 运算；纯对齐数学。
test("monthGrid: first weekday agrees with the Monday-start yardstick across a monthly spot check", () => {
  for (let m = 1; m <= 12; m++) {
    const g = monthGrid(2026, m);
    assert.ok(g);
    const first = parseDay(`2026-${String(m).padStart(2, "0")}-01`);
    // Monday=0 … Sunday=6
    // 周一=0…周日=6
    assert.equal(g.firstWeekday, first - weekStartDay(first));
    assert.ok(g.firstWeekday >= 0 && g.firstWeekday <= 6);
  }
});

// Invalid-input decision table: month/year bounds, NaN, non-integers; asserts null without throwing.
// 非法输入判定表：月/年越界、NaN、非整数；断言返回 null 且不抛错。
test("monthGrid: invalid input returns null (month/year out of range, non-integers)", () => {
  // Month below the lower bound
  // 月下界外
  assert.equal(monthGrid(2026, 0), null);
  // Month above the upper bound
  // 月上界外
  assert.equal(monthGrid(2026, 13), null);
  // Year below the lower bound (avoiding the Date.UTC <100 year-offset compensation)
  // 年下界外（避开 Date.UTC <100 年份补偿）
  assert.equal(monthGrid(999, 1), null);
  // Two-digit-year trap: must reject rather than become 1999
  // 两位年陷阱：必须拒绝而非落 1999
  assert.equal(monthGrid(99, 12), null);
  // Year above the upper bound
  // 年上界外
  assert.equal(monthGrid(10000, 1), null);
  assert.equal(monthGrid(NaN, 6), null);
  assert.equal(monthGrid(2026, NaN), null);
  // Non-integer year
  // 非整数年
  assert.equal(monthGrid(2026.5, 3), null);
  // Non-integer month
  // 非整数月
  assert.equal(monthGrid(2026, 3.5), null);
});
