import assert from "node:assert/strict";
import { test } from "node:test";

import {
  aggregateReport,
  buildWorkRecords,
  dayToString,
  mergeLedgerJournal,
  parseDay,
  parseJournalWeek,
  parseLedger,
  pathKey,
  resolveLedger,
} from "../src/model.ts";

/**
 * Scale/performance test (a single view holds at most 500 work items).
 * Generates a 500-item ledger + 20 weekly files (5 days x mixed records each) and asserts the full
 * data-layer pipeline finishes within 3 seconds (local Node 24, safe margin on CI), printing the actual timings.
 *
 * 规模/性能测试（单视图最多 500 个工作项）。
 * 生成 500 项台账 + 20 个周文件（每周 5 天 × 混合记录），断言数据层全链路
 * 在 3 秒内完成（本地 Node 24，CI 安全余量），并输出实际耗时供观察。
 */

const MON = parseDay("2026-11-09");

function buildBigLedger(): string {
  const lines: string[] = [
    "# 台账",
    "",
    "| 层级编号 | 工作项 | 项目 | 角色 | 类型 | 计划开始 | 计划结束 |",
    "|---|---|---|---|---|---|---|",
  ];
  let n = 0;
  for (let p = 0; p < 10; p++) {
    lines.push(
      `| ${p + 1} | 项目族${p} | 项目${p} | 架构,安全 | ${p % 2 ? "专项型" : "需求型"} |  |  |`,
    );
    for (let c = 0; c < 10; c++) {
      lines.push(`| ${p + 1}.${c + 1} | 子项${p}-${c} |  |  |  |  |  |`);
      for (let g = 0; g < 4; g++) {
        n++;
        lines.push(
          `| ${p + 1}.${c + 1}.${g + 1} | 叶项${p}-${c}-${g} |  |  |  | ${dayToString(MON - 30 + ((p * 10 + c + g) % 60))} | ${dayToString(MON + (n % 45))} |`,
        );
      }
    }
  }
  // 10 top-level + 100 children + 400 leaves = 510 items (the outline number is the hierarchy)
  // 10 顶级 + 100 子项 + 400 叶项 = 510 项（层级编号即层级）
  return lines.join("\n");
}

function buildBigJournal(): string[] {
  const bodies: string[] = [];
  for (let w = 0; w < 20; w++) {
    const mon = MON + w * 7;
    const lines: string[] = [`# ${dayToString(mon).replace(/-/g, "")}~${dayToString(mon + 6).replace(/-/g, "")}`, ""];
    for (let d = 0; d < 5; d++) {
      const day = mon + d;
      const dow = ["一", "二", "三", "四", "五"][d];
      lines.push(`## ${dayToString(day).replace(/-/g, "")}（星期${dow}）`);
      for (let k = 0; k < 6; k++) {
        const p = (w + d + k) % 10;
        const c = (d + k) % 10;
        const g = (w + k) % 4;
        // Three-level ancestor chain (mirroring the ledger hierarchy); leaf items carry real records, parents are bare check-ins
        // 三层祖先链（镜像台账层级），叶项带实际记录，父项为裸打卡
        lines.push(`### 项目族${p}`);
        lines.push(`#### 子项${p}-${c}`);
        lines.push(`##### 叶项${p}-${c}-${g}`);
        lines.push(`- ${k % 3 === 0 ? "完成推进" : k % 3 === 1 ? "阻塞等待" : "常规推进"}`);
      }
      lines.push("当日随笔一行。");
    }
    bodies.push(lines.join("\n"));
  }
  return bodies;
}

// Generated zh fixtures (synthetic ledger + weekly notes); asserts stage counts and the 3s budget, timings printed for observation.
// 生成的中文夹具（合成台账 + 周记）；断言各阶段数量与 3 秒预算，并打印耗时供观察。
test("perf: 510 items x 20 weekly notes complete the full pipeline in under 3s", () => {
  const ledgerBody = buildBigLedger();
  const journals = buildBigJournal();

  const t0 = performance.now();
  const items = parseLedger("Prism Log/台账.md", ledgerBody);
  const t1 = performance.now();
  assert.equal(items.length, 510);

  const resolved = resolveLedger(items);
  const t2 = performance.now();
  assert.equal(resolved.length, 510);

  const keys = new Set(items.map((i) => pathKey(i.parentPath.concat(i.title))));
  const days = [];
  const t3 = performance.now();
  journals.forEach((b, w) => {
    const mon = MON + w * 7;
    days.push(...parseJournalWeek(`Prism Log/w${w}.md`, `w${w}`, mon, b, keys));
  });
  const t4 = performance.now();
  assert.equal(days.length, 100);

  const records = buildWorkRecords(days);
  const t5 = performance.now();
  assert.ok(records.size > 0);

  const rows = mergeLedgerJournal(items, days, parseDay("2026-11-11"));
  const t6 = performance.now();
  assert.equal(rows.length, 510);

  const groups = aggregateReport(items, days, MON, MON + 6);
  const t7 = performance.now();
  assert.ok(groups.length > 0);

  const parseMs = t1 - t0, resolveMs = t2 - t1, journalMs = t4 - t3, recMs = t5 - t4,
    mergeMs = t6 - t5, reportMs = t7 - t6;
  const total = t7 - t0;
  console.log(
    `[perf] parse=${parseMs.toFixed(1)}ms resolve=${resolveMs.toFixed(1)}ms journal=${journalMs.toFixed(1)}ms ` +
    `records=${recMs.toFixed(1)}ms merge=${mergeMs.toFixed(1)}ms report=${reportMs.toFixed(1)}ms TOTAL=${total.toFixed(1)}ms`,
  );
  assert.ok(total < 3000, `全链路 ${total.toFixed(0)}ms 超出 3s 预算`);
});
