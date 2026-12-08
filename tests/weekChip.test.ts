import assert from "node:assert/strict";
import { test } from "node:test";

import { weekChipLabel } from "../src/weekChip.ts";

// ---------- Weekly-note chip label (month-day slicing of the week stem) ----------
// ---------- 周记 chip 标签（周文件名主干的月日切片） ----------

// Pure string slicing over week stems; no language-dependent data.
// 周记文件名主干上的纯字符串切片；不涉语言相关数据。
test("weekChipLabel renders the regular week 20261109-20261115 as 11-09~11-15", () => {
  assert.equal(weekChipLabel("20261109-20261115"), "11-09~11-15");
});

// Same slicing across a year boundary; asserts month/day reformatting only.
// 跨年场景的同款切片；仅断言月日重排。
test("weekChipLabel renders the cross-year week 20261228-20270103 as 12-28~01-03", () => {
  assert.equal(weekChipLabel("20261228-20270103"), "12-28~01-03");
});

// Malformed stems pass through unchanged; asserts no-throw passthrough behavior.
// 非法主干原样透传；断言不抛错的透传行为。
test("weekChipLabel returns invalid input as-is without throwing (wrong length / non-digits)", () => {
  // Wrong length
  // 长度不对
  assert.equal(weekChipLabel("20261109-2026111"), "20261109-2026111");
  // Non-digits
  // 非数字
  assert.equal(weekChipLabel("20261l09-20261115"), "20261l09-20261115");
});
