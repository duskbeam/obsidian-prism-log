/**
 * Bilingual-dialect suite for the data format layer:
 * - Canonical values (the Chinese constants) stay byte-identical = source of truth; English always goes through separate alias/normalization/labels parameters;
 * - Parsing accepts both dialects (zh exact + en tolerant), write-back keeps the document's existing dialect and leaves header rows untouched;
 * - zh compatibility regression: zh fixtures run through the parse/write paths and are compared byte-for-byte with fixed expected values.
 *
 * 数据格式层双语方言：
 * - 规范值（中文常量）逐字不动 = 事实源；英文一律走独立别名/归一化/labels 参数；
 * - 解析侧双语双认（zh 精确 + en 容错），写回侧沿用文档既有方言、表头行不动；
 * - 中文兼容回归：zh 夹具走解析/写回路径，与固定的期望值逐字节比对。
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  addRole,
  buildReportText,
  DATA_FILE_NAMES,
  deriveStatus,
  formatDayLabel,
  isDataFilePath,
  LEDGER_HEADER_LABELS_EN,
  LEDGER_KEY_ALIASES,
  LEDGER_KEYS,
  LEDGER_OUTLINE_COL,
  LEDGER_TITLE_COL,
  MARKER_WORD_ALIASES,
  MARKER_WORD_STATUS,
  ModelError,
  normalizeDataFileLanguage,
  normalizeLedgerKey,
  parseConfigRoles,
  parseDay,
  parseDayHeadingText,
  parseJournalWeek,
  parseLedger,
  resolveDayHeading,
  resolveDataFileLanguage,
  resolveLedger,
  ROLE_TABLE_LABELS_EN,
  STATUS_MARKER_WORDS,
  stripMarkerText,
  typeKeyOf,
  updateRoleDesc,
  upsertDayEntry,
  upsertLedgerItem,
  weekNoteHeader,
  weekRangeFromLabel,
  WEEKDAY_NAMES_EN,
  type ReportGroup,
} from "../src/model.ts";

// ---------- ① Ledger column-name normalization (zh exact = canonical values; en aliases only enter the read path) ----------
// ---------- ① 台账列名归一化（zh 精确 = 规范值；en 别名只进读路径） ----------

test("zh exact round-trip = canonical values; en aliases case-insensitive; unknown keys pass through verbatim", () => {
  // Canonical constants themselves stay byte-identical (the data source of truth)
  // 规范常量本体逐字不动（数据事实源）
  assert.deepEqual([...LEDGER_KEYS], ["项目", "角色", "类型", "计划开始", "计划结束"]);
  assert.equal(LEDGER_TITLE_COL, "工作项");
  assert.equal(LEDGER_OUTLINE_COL, "层级编号");
  for (const k of [...LEDGER_KEYS, LEDGER_TITLE_COL, LEDGER_OUTLINE_COL]) {
    // zh exact matches map through unchanged (identity)
    // zh 精确匹配走恒等
    assert.equal(normalizeLedgerKey(k), k);
  }
  assert.equal(normalizeLedgerKey("Work Item"), "工作项");
  assert.equal(normalizeLedgerKey("work item"), "工作项");
  assert.equal(normalizeLedgerKey("WORK ITEM"), "工作项");
  assert.equal(normalizeLedgerKey("Outline Number"), "层级编号");
  assert.equal(normalizeLedgerKey("outline no."), "层级编号");
  assert.equal(normalizeLedgerKey("Project"), "项目");
  assert.equal(normalizeLedgerKey("ROLES"), "角色");
  assert.equal(normalizeLedgerKey("Type"), "类型");
  assert.equal(normalizeLedgerKey("Plan Start"), "计划开始");
  // Leading/trailing padding stripped before mapping
  // 内边距剥除后折算
  assert.equal(normalizeLedgerKey(" plan end "), "计划结束");
  // Unknown columns pass through (kept out of the structure, preserved on write-back)
  // 未知列透传（不进结构、写回保留）
  assert.equal(normalizeLedgerKey("备注"), "备注");
  // Unknown names are not mis-mapped (column names ≠ marker words)
  // 未知名不误折算（列名≠标记词）
  assert.equal(normalizeLedgerKey("done"), "done");
  // Alias targets must all be canonical keys (runtime backstop assertion)
  // 别名目标必须全是规范键（运行期兜底断言）
  for (const [alias, target] of Object.entries(LEDGER_KEY_ALIASES)) {
    assert.ok(
      [...LEDGER_KEYS, LEDGER_TITLE_COL, LEDGER_OUTLINE_COL].includes(target),
      `别名 ${alias} 必须折算到规范键，实际 ${target}`,
    );
  }
});

// Fixture: an English-header ledger body (reordered columns, case variants); asserts parse structure only, no zh data forms.
// 夹具：英文表头（列换序/大小写变体）的台账正文；仅断言解析结构，不涉中文数据形态。
test("parseLedger parses en headers (reordered columns, case variants) isomorphic to zh headers; the title column accepts both languages", () => {
  const enBody = [
    "# Ledger",
    "",
    "| Outline Number | Work Item | Roles | Plan End | TYPE | Project |",
    "|---|---|---|---|---|---|",
    "| 1 | Feat 1 | Core | 2026-11-20 | requirement | Orders |",
    "| 1.1 | Sub 1 |  |  | initiative |  |",
  ].join("\n");
  const items = parseLedger("ledger.md", enBody);
  assert.equal(items.length, 2);
  assert.equal(items[0].title, "Feat 1");
  assert.equal(items[0].level, 1);
  assert.deepEqual(items[0].fields.roles, ["Core"]);
  assert.equal(items[0].fields.project, "Orders");
  assert.equal(items[0].fields.type, "requirement");
  assert.equal(items[0].fields.planEndDay, parseDay("2026-11-20"));
  // Hierarchy is dialect-neutral: the outline prefix nests the row under its parent
  // 层级与方言无关：层级编号前缀决定父项
  assert.deepEqual(items[1].parentPath, ["Feat 1"]);
  assert.equal(items[1].fields.type, "initiative");
});

test("unknown columns are harmless: an en doc with extra+missing columns parses without field shift; the appended column writes back readable", () => {
  const lines = [
    "# Ledger",
    "",
    "| Extra | Plan End | Work Item | Type | Project | Outline Number |",
    "|---|---|---|---|---|---|",
    "| kept | 2026-11-20 | Feat X | requirement | Orders | 1 |",
  ];
  const items = parseLedger("l.md", lines.join("\n"));
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Feat X");
  assert.equal(items[0].fields.planEndDay, parseDay("2026-11-20"));
  assert.equal(items[0].fields.type, "requirement");
  assert.equal(items[0].fields.project, "Orders");
  // Missing 「Roles」 column with a value to write → append the column (new header cell = canonical zh spelling; existing and unknown columns untouched).
  // upsert semantics = full field state: pass the complete field set so only the roles column changes
  // 缺「Roles」列且有值要写 → 补列（新列表头 = 规范 zh 拼写；既有列与未知列不动）。
  // upsert 语义 = 字段全量状态：传完整字段集，只让角色列产生变化
  const r = upsertLedgerItem(lines, [], "Feat X", {
    roles: ["Core"],
    project: "Orders",
    type: "requirement",
    planEndDay: parseDay("2026-11-20"),
  });
  assert.equal(
    r.lines[2],
    "| Extra | Plan End | Work Item | Type | Project | Outline Number | 角色 |",
  );
  assert.equal(r.lines[4], "| kept | 2026-11-20 | Feat X | requirement | Orders | 1 | Core |");
  const back = parseLedger("l.md", r.lines.join("\n"));
  assert.deepEqual(back[0].fields.roles, ["Core"]);
  assert.equal(back[0].fields.project, "Orders");
  assert.equal(back[0].fields.planEndDay, parseDay("2026-11-20"));
});

// ---------- ② Write-back dialect preservation (header rows byte-identical) ----------
// ---------- ② 写回方言保持（表头行逐字节不动） ----------

test("write-back keeps the doc's dialect: zh header rows byte-identical after upsert; same for en headers", () => {
  const zhLines = [
    "# 台账",
    "",
    "| 层级编号 | 工作项 | 项目 | 备注 |",
    "|---|---|---|---|",
    "| 1 | 需求A | 项目甲 | 挂件 |",
  ];
  const r = upsertLedgerItem(zhLines, [], "需求A", { roles: [], project: "项目甲2" });
  assert.equal(r.headingLine, 4);
  // zh header row byte-identical
  // zh 表头逐字节不动
  assert.equal(r.lines[2], "| 层级编号 | 工作项 | 项目 | 备注 |");
  // Only the target cell is replaced; unknown columns preserved
  // 只换目标单元格、未知列保留
  assert.equal(r.lines[4], "| 1 | 需求A | 项目甲2 | 挂件 |");

  const enLines = [
    "# Ledger",
    "",
    "| Outline Number | Work Item | Project | Notes |",
    "|---|---|---|---|",
    "| 1 | Feat A | Orders | note |",
  ];
  const re = upsertLedgerItem(enLines, [], "Feat A", { roles: [], project: "Orders2" });
  assert.equal(re.headingLine, 4);
  // en header row byte-identical
  // en 表头逐字节不动
  assert.equal(re.lines[2], "| Outline Number | Work Item | Project | Notes |");
  assert.equal(re.lines[4], "| 1 | Feat A | Orders2 | note |");
});

test("table creation when absent: default zh header = byte-identical status quo; labels=EN builds the en header", () => {
  const r = upsertLedgerItem(["自由文字"], [], "新项", { roles: [] });
  assert.deepEqual(r.lines, [
    "自由文字",
    "",
    "| 层级编号 | 工作项 | 项目 | 角色 | 类型 | 计划开始 | 计划结束 |",
    "|---|---|---|---|---|---|---|",
    "| 1 | 新项 |  |  |  |  |  |",
  ]);
  const re = upsertLedgerItem(
    ["Notes"],
    [],
    "New item",
    { roles: ["Core"] },
    undefined,
    LEDGER_HEADER_LABELS_EN,
  );
  assert.deepEqual(re.lines, [
    "Notes",
    "",
    "| Outline Number | Work Item | Project | Roles | Type | Plan Start | Plan End |",
    "|---|---|---|---|---|---|---|",
    "| 1 | New item |  | Core |  |  |  |",
  ]);
});

// ---------- ③ Status marker word aliases (separate table, enters the read/match surface only) ----------
// ---------- ③ 状态标记词别名（独立表，只进读匹配面） ----------

test("canonical marker-word table untouched (completion candidates unaffected); aliases live in a separate table, pairwise non-prefix", () => {
  assert.deepEqual(Object.keys(MARKER_WORD_STATUS), ["完成", "办结", "阻塞"]);
  assert.deepEqual(STATUS_MARKER_WORDS, ["完成", "办结", "阻塞"]);
  assert.deepEqual(Object.keys(MARKER_WORD_ALIASES), ["done", "closed", "blocked"]);
  assert.equal(MARKER_WORD_ALIASES["done"], "已完成");
  assert.equal(MARKER_WORD_ALIASES["closed"], "已完成");
  assert.equal(MARKER_WORD_ALIASES["blocked"], "阻塞");
  // Aliases among themselves, and against canonical words, are pairwise non-prefix (required for completion round-trips)
  // 别名之间、别名与规范词之间两两非前缀（补全往返所需）
  const words = [...STATUS_MARKER_WORDS, ...Object.keys(MARKER_WORD_ALIASES)];
  for (const a of words) {
    for (const b of words) {
      if (a !== b) assert.ok(!a.startsWith(b), `词 ${a} 不得以 ${b} 为前缀`);
    }
  }
  assert.deepEqual([...WEEKDAY_NAMES_EN], [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ]);
});

test("en aliases dual-accepted (case / sentence-end punctuation same rules); zh behavior unchanged byte-for-byte", () => {
  assert.equal(stripMarkerText("done"), "已完成");
  assert.equal(stripMarkerText("DONE"), "已完成");
  assert.equal(stripMarkerText("Done."), "已完成");
  assert.equal(stripMarkerText("closed"), "已完成");
  assert.equal(stripMarkerText("Closed!"), "已完成");
  assert.equal(stripMarkerText("blocked"), "阻塞");
  assert.equal(stripMarkerText("Blocked，"), "阻塞");
  // zh canonical-word regression (zh words map to the canonical zh values)
  // zh 规范词回归（中文词映射到中文规范值）
  assert.equal(stripMarkerText("完成"), "已完成");
  assert.equal(stripMarkerText("办结"), "已完成");
  assert.equal(stripMarkerText(" 阻塞 "), "阻塞");
  assert.equal(stripMarkerText("阻塞，"), "阻塞");
  // Non-marker words are not mis-detected (mid-sentence / list marker / substring / prototype-chain key names)
  // 非标记词不误判（句子内/列表符/子串/原型链键名）
  assert.equal(stripMarkerText("done with it"), null);
  assert.equal(stripMarkerText("- done"), null);
  assert.equal(stripMarkerText("blocked on review"), null);
  assert.equal(stripMarkerText("完成了对接"), null);
  assert.equal(stripMarkerText("已完成"), null);
  assert.equal(stripMarkerText(""), null);
  assert.equal(stripMarkerText("toString"), null);
  assert.equal(stripMarkerText("__proto__"), null);
});

test("aliases flow through the same chronological derivation (last entry wins); en/zh word mixes are equivalent", () => {
  const d0 = parseDay("2026-11-09");
  const rec = (day: number, text: string) => ({ day, text });
  assert.equal(deriveStatus([rec(d0, "done")], d0).status, "已完成");
  assert.equal(deriveStatus([rec(d0, "blocked")], d0).status, "阻塞");
  // A plain line after done reopens the item → in progress (same timing rules as the zh words)
  // done 后普通行重开 → 进行中（时序规则与中文词一致）
  const reopened = deriveStatus([rec(d0, "done"), rec(d0 + 1, "继续联调")], d0 + 1);
  assert.equal(reopened.status, "进行中");
  // Completion day still preserved
  // 完成时点仍保留
  assert.ok(reopened.completedDay !== undefined);
  // blocked after a plain line → blocked; nothing typed = not started; future records excluded
  // 普通行后 blocked → 阻塞；未打字 = 未开始；未来记录不计
  assert.equal(deriveStatus([rec(d0, "推进"), rec(d0 + 1, "blocked")], d0 + 1).status, "阻塞");
  assert.equal(deriveStatus([], d0).status, "未开始");
  assert.equal(deriveStatus([rec(d0 + 9, "done")], d0).status, "未开始");
  // zh/en mix: the last entry wins
  // zh/en 混排：最后一条说了算
  assert.equal(deriveStatus([rec(d0, "完成"), rec(d0 + 1, "closed")], d0 + 1).status, "已完成");
  assert.equal(deriveStatus([rec(d0, "closed"), rec(d0 + 1, "办结")], d0 + 1).status, "已完成");
});

// ---------- ④ Type value normalization (pure functions) ----------
// ---------- ④ 类型值归一化（纯函数） ----------

test("zh canonical values and en word forms (case-insensitive) map to the same id; unknown values pass through as undefined", () => {
  assert.equal(typeKeyOf("需求型"), "requirement");
  assert.equal(typeKeyOf(" 专项型 "), "initiative");
  assert.equal(typeKeyOf("requirement"), "requirement");
  assert.equal(typeKeyOf("Requirement"), "requirement");
  assert.equal(typeKeyOf("INITIATIVE"), "initiative");
  assert.equal(typeKeyOf("专项型 "), "initiative");
  // The type column never had a parse whitelist
  // 类型列本无解析白名单
  assert.equal(typeKeyOf("瞎写型"), undefined);
  assert.equal(typeKeyOf(""), undefined);
});

test("custom types pass through as-is; children inherit; no default when absent", () => {
  const lines = [
    "| 层级编号 | 工作项 | 类型 |",
    "|---|---|---|",
    "| 1 | 史诗A | Epic |",
    "| 1.1 | 子项A1 |  |",
    "| 2 | 史诗B |  |",
  ];
  const items = parseLedger("台账.md", lines.join("\n"));
  assert.equal(items[0].fields.type, "Epic");
  assert.equal(typeKeyOf("Epic"), undefined);
  const resolved = resolveLedger(items);
  assert.equal(resolved[0].type, "Epic");
  assert.equal(resolved[1].type, "Epic");
  assert.equal(resolved[2].type, "");
});

// ---------- ⑤ Error codes (canonical zh messages byte-identical + one code each) ----------
// ---------- ⑤ 错误码（message 中文规范文案逐字不动 + code 一一对应） ----------

test("messages byte-identical + codes one-to-one; instanceof Error semantics unchanged", () => {
  const lines = ["## 角色", "| 名称 | 说明 |", "|---|---|", "| 架构 | 一 |"];
  const err = (fn: () => unknown): ModelError => {
    try {
      fn();
    } catch (e) {
      assert.ok(e instanceof ModelError, "应为 ModelError 实例");
      assert.ok(e instanceof Error, "instanceof Error 语义不变");
      return e;
    }
    throw new Error("预期抛错但未抛");
  };
  assert.equal(err(() => addRole(lines, "架构")).code, "roleDuplicate");
  assert.equal(err(() => addRole(lines, "架构")).message, "词表中已存在角色「架构」");
  assert.equal(err(() => addRole(lines, "")).code, "roleNameEmpty");
  assert.equal(err(() => addRole(lines, "")).message, "词表名称不能为空");
  assert.equal(err(() => addRole(lines, "a\nb")).code, "roleNameNewline");
  assert.equal(err(() => addRole(lines, "a\nb")).message, "词表名称不能包含换行");
  // a role name may hold spaces but never a separator: a name with one would be split when the ledger cell is read back
  // 角色名可以含空格但不能含分隔符：含了的话台账单元格读回时会被拆开
  for (const bad of ["Smith, John", "a，b", "a、b", "a;b", "a；b"]) {
    assert.equal(err(() => addRole(lines, bad)).code, "roleNameSeparator", `应拒绝 ${JSON.stringify(bad)}`);
    assert.equal(err(() => addRole(lines, bad)).message, "词表名称不能包含逗号、顿号或分号");
  }
  assert.equal(err(() => addRole(lines, "新", "d\ne")).code, "roleDescNewline");
  assert.equal(err(() => addRole(lines, "新", "d\ne")).message, "词表说明不能包含换行");
  assert.equal(err(() => updateRoleDesc(lines, "没有", "x")).code, "roleMissing");
  assert.equal(err(() => updateRoleDesc(lines, "没有", "x")).message, "词表中没有角色「没有」");
  const noDescCol = ["## 角色", "| 名称 |", "|---|---|", "| 架构 |"];
  assert.equal(err(() => updateRoleDesc(noDescCol, "架构", "x")).code, "roleDescColumnMissing");
  assert.equal(
    err(() => updateRoleDesc(noDescCol, "架构", "x")).message,
    "词表表头缺少「说明」列，无法更新说明",
  );
});

test("default zh auto-table = byte-identical status quo; labels=EN builds the en section and header (readable back via the dual-accept parser)", () => {
  // zh default: same byte-exact baseline as in edge.test
  // zh 缺省：与 edge.test 的逐字节基线相同
  const zh = addRole(["自由文字"], "架构", "评审");
  assert.deepEqual(zh, [
    "自由文字",
    "",
    "## 角色",
    "",
    "| 名称 | 说明 |",
    "|---|---|",
    "| 架构 | 评审 |",
  ]);
  const en = addRole(["Notes"], "Core", "review", ROLE_TABLE_LABELS_EN);
  assert.deepEqual(en, [
    "Notes",
    "",
    "## Roles",
    "",
    "| Name | Description |",
    "|---|---|",
    "| Core | review |",
  ]);
  assert.deepEqual(parseConfigRoles(en.join("\n")), [{ name: "Core", desc: "review" }]);
});

// ---------- ⑥ buildReportText parameterization (default zh output byte-identical to the canonical text; symbols locale-neutral) ----------
// ---------- ⑥ buildReportText 参数化（缺省 zh 输出与规范文案逐字节相同；符号 locale 中立） ----------

test("default zh status words byte-identical; en labels swap display words only, symbols and the outline-number column unchanged", () => {
  const groups: ReportGroup[] = [
    {
      project: "项目A",
      roles: [
        {
          role: "架构",
          statuses: [
            {
              status: "已完成",
              entries: [
                { outline: "1", title: "需求1", roles: ["架构"], depth: 0, summary: "评审完成" },
                { outline: "1.1", title: "子项", roles: [], depth: 1, summary: "" },
              ],
            },
          ],
        },
      ],
    },
  ];
  const zhText = buildReportText("周报 2026W29（2026-07-13 ~ 2026-07-19）", groups);
  // Same expected output as in model.test (default = canonical values)
  // 与 model.test 的期望输出相同（缺省 = 规范值）
  assert.match(zhText, /✅ 已完成/);
  assert.match(zhText, /- 1\u00A0\u00A0\u00A0\u00A0\[架构\] 需求1。评审完成/);
  // Outline-number column is locale-neutral and not parameterized
  // 编号列 locale 中立，不参数化
  assert.match(zhText, /\n- 1\.1\u00A0\u00A0子项/);
  // Default equals explicitly passing the zh canonical labels
  // 缺省与显式传 zh 规范 labels 等价
  assert.equal(
    zhText,
    buildReportText("周报 2026W29（2026-07-13 ~ 2026-07-19）", groups, {
      已完成: "已完成",
      进行中: "进行中",
      阻塞: "阻塞",
      未开始: "未开始",
    }),
  );
  const enText = buildReportText("Weekly 2026W29", groups, {
    已完成: "Done",
    进行中: "In Progress",
    阻塞: "Blocked",
    未开始: "Not Started",
  });
  assert.match(enText, /✅ Done/);
  assert.doesNotMatch(enText, /已完成/);
  // Body text and symbols are locale-neutral
  // 正文与符号 locale 中立
  assert.match(enText, /- 1\u00A0\u00A0\u00A0\u00A0\[架构\] 需求1。评审完成/);
});

// ---------- ⑦ Day/week headings: dual-accept parsing (read-only tolerance) + parameterized creation ----------
// ---------- ⑦ 日/周标题：解析双认（只读容错）+ 创建侧参数化 ----------

test("en weekday words dual-accepted (seven words / case / full-half-width parens / bare headings); zh behavior unchanged", () => {
  // zh regression (zh heading forms resolve to their exact year/month/day/weekday values)
  // zh 回归（中文标题写法解析出确切的年/月/日/星期值）
  assert.deepEqual(parseDayHeadingText("20261111（星期三）"), { year: 2026, month: 11, day: 11 });
  assert.deepEqual(parseDayHeadingText("（星期三）"), { weekday: 2 });
  assert.deepEqual(parseDayHeadingText("周三"), { weekday: 2 });
  assert.deepEqual(parseDayHeadingText("星期日"), { weekday: 6 });
  assert.equal(parseDayHeadingText("2026-11-11（星期三）")?.day, 11);
  // Unrecognized still returns null
  // 认不出仍返回 null
  assert.equal(parseDayHeadingText("13-40"), null);
  // en dual-accept
  // en 双认
  assert.deepEqual(parseDayHeadingText("(Wednesday)"), { weekday: 2 });
  assert.deepEqual(parseDayHeadingText("（Friday）"), { weekday: 4 });
  assert.deepEqual(parseDayHeadingText("sunday"), { weekday: 6 });
  assert.deepEqual(parseDayHeadingText("SUNDAY"), { weekday: 6 });
  assert.equal(parseDayHeadingText("2026-11-11 (Wednesday)")?.day, 11);
  assert.equal(parseDayHeadingText("20261111 (Wednesday)")?.year, 2026);
  assert.equal(parseDayHeadingText("2026-11-11（Wednesday）")?.month, 11);
  assert.equal(parseDayHeadingText("完成了对接"), null);
});

test("en day headings locate dates within the same week; zh parsing semantics unchanged", () => {
  const mon = parseDay("2026-11-09");
  assert.equal(resolveDayHeading(mon, "20261111 (Wednesday)"), parseDay("2026-11-11"));
  assert.equal(resolveDayHeading(mon, "(Sunday)"), parseDay("2026-11-15"));
  assert.equal(resolveDayHeading(mon, "（Monday）"), mon);
  // zh headings resolve the same way: the full-width form locates the date, unrecognized text yields null
  // 中文标题解析方式相同：全角写法定位到日期，无法识别的文字返回 null
  assert.equal(resolveDayHeading(mon, "20261109（星期一）"), mon);
  assert.equal(resolveDayHeading(mon, "认不出"), null);
});

test("creation side: default zh byte-identical status quo; the en dialect uses half-width parens + English weekday words", () => {
  const d = parseDay("2026-11-11");
  // Default = the zh dialect (same as passing "zh")
  // 缺省 = zh 方言（与显式传 "zh" 相同）
  assert.equal(formatDayLabel(d), "20261111（星期三）");
  assert.equal(formatDayLabel(d, "zh"), "20261111（星期三）");
  assert.equal(formatDayLabel(d, "en"), "20261111 (Wednesday)");
  const mon = parseDay("2026-11-09");
  // Same expected output as in model.test
  // 与 model.test 的期望输出相同
  assert.equal(weekNoteHeader(mon), "# 20261109~20261115（2026W46）");
  assert.equal(weekNoteHeader(mon, "zh"), "# 20261109~20261115（2026W46）");
  assert.equal(weekNoteHeader(mon, "en"), "# 20261109~20261115 (2026W46)");
});

test("full/half-width parens dual-accepted (read-only tolerance); bare-label behavior unchanged", () => {
  const bare = weekRangeFromLabel("2026W46");
  assert.ok(bare !== null);
  assert.deepEqual(bare[0], parseDay("2026-11-09"));
  assert.deepEqual(bare[1], parseDay("2026-11-15"));
  assert.deepEqual(weekRangeFromLabel("（2026W46）"), bare);
  assert.deepEqual(weekRangeFromLabel("(2026W46)"), bare);
  assert.deepEqual(weekRangeFromLabel("( 2026-W46 )"), bare);
  assert.deepEqual(weekRangeFromLabel("2026-W46"), bare);
  assert.equal(weekRangeFromLabel("bad"), null);
  assert.equal(weekRangeFromLabel("（bad）"), null);
});

test("default zh byte-identical status quo; dialect=en builds en day/week headings readable back through the parser", () => {
  const mon = parseDay("2026-11-09");
  const d = parseDay("2026-11-11");
  const zh = upsertDayEntry(["自由文字"], mon, d, ["项A"]);
  assert.deepEqual(zh.lines, [
    "# 20261109~20261115（2026W46）",
    "",
    "自由文字",
    "",
    "## 20261111（星期三）",
    "### 项A",
  ]);
  assert.equal(zh.cursorLine, 5);
  const en = upsertDayEntry(["notes"], mon, d, ["Item A"], undefined, "en");
  assert.deepEqual(en.lines, [
    "# 20261109~20261115 (2026W46)",
    "",
    "notes",
    "",
    "## 20261111 (Wednesday)",
    "### Item A",
  ]);
  // en headings read back through the dual-accept parser to the same dates (read-only tolerance closed loop)
  // en 标题经解析面双认可回读同一日期（只读容错闭环）
  const journal = parseJournalWeek("w.md", "2026W46", mon, en.lines.join("\n"), new Set());
  assert.equal(journal.length, 1);
  assert.equal(journal[0].day, d);
  assert.deepEqual(journal[0].items[0].path, ["Item A"]);
});

// ---------- ⑧ zh compatibility regression (zh fixtures through the parse/write paths, byte-compared with fixed expected output) ----------
// ---------- ⑧ 中文兼容回归（zh 夹具走解析/写回路径，与固定的期望输出逐字节比对） ----------

test("zh compatibility regression: normalized parsing keeps fields/inheritance/defaults/hierarchy/reserved zones identical to before", () => {
  const lines = [
    "# 台账",
    "说明文字。",
    "",
    "| 层级编号 | 工作项 | 项目 | 角色 | 类型 | 计划开始 | 计划结束 |",
    "|---|---|---|---|---|---|---|",
    "| 1 | 需求A | 项目甲 | 架构,安全 | 需求型 | 2026-11-09 | 2026-11-30 |",
    "| 1.1 | 子项A1 |  | 安全 | 专项型 |  |  |",
    "| 2 | 需求B |  |  |  |  | 2026-12-01 |",
    "",
    "<!-- 注释行透明 -->",
    "",
    "## 保留区",
    "- 状态: 瞎写",
    "| 工作项 | 项目 |",
  ];
  const items = parseLedger("台账.md", lines.join("\n"));
  assert.equal(items.length, 3);
  assert.deepEqual(items[0].fields.roles, ["架构", "安全"]);
  assert.equal(items[0].fields.planEndDay, parseDay("2026-11-30"));
  assert.deepEqual(items[1].parentPath, ["需求A"]);
  assert.equal(items[1].level, 2);
  assert.equal(items[2].fields.planEndDay, parseDay("2026-12-01"));
  const resolved = resolveLedger(items);
  // Project inherited along the parent chain
  // 项目沿父链继承
  assert.equal(resolved[1].project, "项目甲");
  assert.equal(resolved[1].type, "专项型");
  assert.equal(resolved[2].roles.length, 0);
  // No default (type is optional)
  // 无缺省（类型可选）
  assert.equal(resolved[2].type, "");
  // Default = canonical value
  // 缺省 = 规范值
  assert.equal(resolved[2].project, "未分类");
  // Write-back: update the target cell (upsert = full field state, passing the complete field set changes only the project cell); from the comment line on
  // (including the reserved zone and unknown content outside the table) byte-identical
  // 写回：更新目标单元格（upsert = 字段全量状态，传完整字段集只换项目格），注释行起
  //（含保留区与表格外未知内容）逐字节不动
  const r1 = upsertLedgerItem(lines, [], "需求A", {
    roles: ["架构", "安全"],
    project: "项目甲2",
    type: "需求型",
    planStartDay: parseDay("2026-11-09"),
    planEndDay: parseDay("2026-11-30"),
  });
  assert.equal(
    r1.lines[5],
    "| 1 | 需求A | 项目甲2 | 架构,安全 | 需求型 | 2026-11-09 | 2026-11-30 |",
  );
  // Reserved-zone start = end of the data zone; bytes conserved
  // 保留区起点 = 数据区结束，字节守恒
  assert.deepEqual(r1.lines.slice(11), lines.slice(11));
  // New child item: next sibling outline number, insertion point (after the parent's descendant rows), all other rows untouched
  // 新增子项：下一个同级编号、插位（父项后代行之后）、其余行不动
  const r2 = upsertLedgerItem(lines, ["需求A"], "子项A2", { roles: ["安全"] });
  // Exactly one line added
  // 只增一行
  assert.equal(r2.lines.length, lines.length + 1);
  assert.equal(r2.lines[7], "| 1.2 | 子项A2 |  | 安全 |  |  |  |");
  // Existing rows byte-conserved and in order
  // 原有行逐字节守恒、序不变
  assert.deepEqual(r2.lines.filter((_, i) => i !== 7), lines);
});

// ---------- Data file name language setting: name table / normalization / per-file resolution ----------
// ---------- 数据文件名语言设置：名称表 / 规整 / 逐文件解析 ----------
// Default English file names (Ledger.md / Config.md); existing Chinese data files are still resolved through legacy fallback; pure functions with no model imports.
// 缺省英文文件名（Ledger.md / Config.md）；既有中文数据文件经 legacy 回落照常解析；纯函数，不 import model。

test("all four file names pinned verbatim (default en names + zh legacy names); key surface complete", () => {
  // en = the English names used when creating under the default setting
  // en = 缺省设置下新建用的英文名
  assert.equal(DATA_FILE_NAMES.ledger.en, "Ledger.md");
  assert.equal(DATA_FILE_NAMES.config.en, "Config.md");
  // zh = file names of existing Chinese data (legacy fallback target; these spellings must stay byte-identical so that existing zh data keeps resolving)
  // zh = 既有中文数据的文件名（legacy 回落目标；拼写必须逐字保持，既有中文数据才能照常解析）
  assert.equal(DATA_FILE_NAMES.ledger.zh, "台账.md");
  assert.equal(DATA_FILE_NAMES.config.zh, "配置.md");
  assert.deepEqual(Object.keys(DATA_FILE_NAMES), ["ledger", "config"]);
  assert.deepEqual({ ...DATA_FILE_NAMES.ledger }, { en: "Ledger.md", zh: "台账.md" });
  assert.deepEqual({ ...DATA_FILE_NAMES.config }, { en: "Config.md", zh: "配置.md" });
});

// Pure normalization decision table over the data.json language field; only the exact lowercase string "zh" is special, everything else falls back to en.
// 纯规整判定表：仅小写精确串 "zh" 特判，其余一切输入回落 en。
test("normalizeDataFileLanguage maps only \"zh\" to zh; every other input (missing/null/empty/unknown/case variants/non-string) falls back to en", () => {
  assert.equal(normalizeDataFileLanguage("zh"), "zh");
  assert.equal(normalizeDataFileLanguage("en"), "en");
  // Everything else falls back to en: strict lowercase exact match, no trim or case folding (a hand-edited data.json prefers the default over guessing)
  // 其余一切回落 en：严格小写精确匹配，不做 trim/大小写折叠（手改 data.json 宁取缺省不猜）
  const fallbacks: unknown[] = [
    undefined, null, "", "auto", "AUTO", "EN", "En", "ZH", " zh ", "zh-CN", "english", "中文",
    0, 1, -1, NaN, true, false, {}, { zh: true }, [], ["zh"],
  ];
  for (const v of fallbacks) {
    assert.equal(normalizeDataFileLanguage(v), "en", `输入 ${String(v)} 应回落 en`);
  }
});

/**
 * exists stub that only recognizes the given file names (records every probed bare file name for the "probe order / no extra probes" assertions)
 *
 * 只认给定文件名的 exists 桩（记录每次探查的裸文件名，供"探查顺序/不多探"断言）
 */
function existsOnly(...names: string[]): {
  exists: (fileName: string) => boolean;
  seen: string[];
} {
  const seen: string[] = [];
  const known = new Set(names);
  return {
    seen,
    exists: (fileName) => {
      seen.push(fileName);
      return known.has(fileName);
    },
  };
}

// Decision check over an injected exists stub (no tmpdir, no real fs): asserts which bare file names get probed, how often, and in what order.
// 基于注入 exists 桩的判定检查（无临时目录、不碰真实 fs）：断言探查哪些裸文件名、探几次、按什么序。
test("resolveDataFileLanguage returns the configured language when its file exists (exists probes only that bare name); falls back to the configured language when neither exists", () => {
  for (const kind of ["ledger", "config"] as const) {
    for (const configured of ["en", "zh"] as const) {
      // Configured language's file present → configured language; exists is asked once, for the configured language's bare file name (no directory)
      // 配置语言的文件在 → 配置语言；exists 只被问一次、问的是配置语言的裸文件名（不含目录）
      const only = existsOnly(DATA_FILE_NAMES[kind][configured]);
      assert.equal(resolveDataFileLanguage(kind, configured, only.exists), configured);
      assert.deepEqual(only.seen, [DATA_FILE_NAMES[kind][configured]]);
      // Neither exists → configured language (the file will be created under that name); each name probed once, configured language's name first
      // 都不存在 → 配置语言（将按此名新建）；两名各探一次即止，序 = 配置语言名在前
      const none = existsOnly();
      assert.equal(resolveDataFileLanguage(kind, configured, none.exists), configured);
      const other = configured === "en" ? "zh" : "en";
      assert.deepEqual(none.seen, [DATA_FILE_NAMES[kind][configured], DATA_FILE_NAMES[kind][other]]);
    }
  }
});

// Legacy fallback symmetry checked with injected exists stubs; existing zh file names surface as the zh values of DATA_FILE_NAMES.
// 用注入 exists 桩检查 legacy 回落双向对称；既有中文文件名以 DATA_FILE_NAMES 的 zh 值出现。
test("resolveDataFileLanguage legacy fallback is symmetric in both directions (en config finds an existing zh file; zh config finds an existing en file)", () => {
  // Under the default en setting, existing Chinese files still hit (existing zh data keeps parsing)
  // 缺省 en 设置下既有中文文件照常命中（既有中文数据照常解析）
  assert.equal(resolveDataFileLanguage("ledger", "en", (n) => n === "台账.md"), "zh");
  assert.equal(resolveDataFileLanguage("config", "en", (n) => n === "配置.md"), "zh");
  // Reverse: after switching to zh, existing English files hit the same way
  // 反向：切到 zh 后既有英文文件同样照常命中
  assert.equal(resolveDataFileLanguage("ledger", "zh", (n) => n === "Ledger.md"), "en");
  assert.equal(resolveDataFileLanguage("config", "zh", (n) => n === "Config.md"), "en");
  // Fallback probe order: the configured language's name first, then the other language's (short-circuit order preferring the configured language)
  // 回落探查顺序：先问配置语言名、再问另一语言名（配置语言优先的短路序）
  const order = existsOnly("台账.md");
  assert.equal(resolveDataFileLanguage("ledger", "en", order.exists), "zh");
  assert.deepEqual(order.seen, ["Ledger.md", "台账.md"]);
});

// Both names present at once; asserts the configured language wins regardless of direction and kind (pure decision, injected exists).
// 两名并存场景；断言无论方向与 kind 配置语言都胜出（纯判定，注入 exists）。
test("resolveDataFileLanguage prefers the configured language when both names exist (both directions, both kinds)", () => {
  const both = existsOnly("Ledger.md", "台账.md", "Config.md", "配置.md");
  assert.equal(resolveDataFileLanguage("ledger", "en", both.exists), "en");
  assert.equal(resolveDataFileLanguage("ledger", "zh", both.exists), "zh");
  assert.equal(resolveDataFileLanguage("config", "en", both.exists), "en");
  assert.equal(resolveDataFileLanguage("config", "zh", both.exists), "zh");
});

// Mixed vault state (zh 台账.md + en Config.md) via an injected exists stub; ledger and config resolve independently per file.
// 注入 exists 桩模拟混合库态（中文 台账.md + 英文 Config.md）；台账与配置逐文件独立解析。
test("resolveDataFileLanguage resolves ledger and config independently per file (one zh, one en under the same exists)", () => {
  // Index state: ledger = existing Chinese 台账.md, config = English Config.md
  // 清单现状：台账 = 既有中文 台账.md，配置 = 英文 Config.md
  const mixed = existsOnly("台账.md", "Config.md");
  // Configured language = en: ledger falls back to legacy zh, config = configured language en
  // 配置语言 = en：台账回落 legacy zh，配置 = 配置语言 en
  assert.equal(resolveDataFileLanguage("ledger", "en", mixed.exists), "zh");
  assert.equal(resolveDataFileLanguage("config", "en", mixed.exists), "en");
  // Configured language = zh: ledger = configured language zh, config falls back to en
  // 配置语言 = zh：台账 = 配置语言 zh，配置回落 en
  assert.equal(resolveDataFileLanguage("ledger", "zh", mixed.exists), "zh");
  assert.equal(resolveDataFileLanguage("config", "zh", mixed.exists), "en");
  // Each resolved name matches exactly the copy on disk (reads and writes land on the existing files, no new ones created)
  // 解析出的名字逐个对上磁盘上的那一份（读写都落在既有文件、不另建）
  assert.equal(DATA_FILE_NAMES.ledger[resolveDataFileLanguage("ledger", "en", mixed.exists)], "台账.md");
  assert.equal(DATA_FILE_NAMES.config[resolveDataFileLanguage("config", "en", mixed.exists)], "Config.md");
});

test("existing Chinese data keeps resolving: only the Chinese-named ledger and config exist, setting = en (default) → both kinds resolve to zh", () => {
  // Vault state: only the Chinese-named data files exist (no Ledger.md / Config.md), setting missing → default en
  // 库内现状：只有中文文件名的数据文件（没有 Ledger.md / Config.md），设置缺失 → 缺省 en
  const vault = existsOnly("台账.md", "配置.md");
  // Missing data.json key = default
  // data.json 缺键 = 缺省
  const configured = normalizeDataFileLanguage(undefined);
  assert.equal(configured, "en");
  const ledgerLang = resolveDataFileLanguage("ledger", configured, vault.exists);
  const configLang = resolveDataFileLanguage("config", configured, vault.exists);
  assert.equal(ledgerLang, "zh");
  assert.equal(configLang, "zh");
  // Resolved path names = the existing Chinese file names (keep reading/writing the existing files, do not create Ledger.md / Config.md)
  // 解析出的路径名 = 既有中文文件名（继续读写既有文件，不另建 Ledger.md / Config.md）
  assert.equal(DATA_FILE_NAMES.ledger[ledgerLang], "台账.md");
  assert.equal(DATA_FILE_NAMES.config[configLang], "配置.md");
  // Contrast: a brand-new vault (neither name present) creates English-named files under the default setting
  // 对照：全新库（两名都没有）在缺省设置下按英文名新建
  const fresh = existsOnly();
  assert.equal(resolveDataFileLanguage("ledger", configured, fresh.exists), "en");
  assert.equal(resolveDataFileLanguage("config", configured, fresh.exists), "en");
});

// Exhaustive decision-table sweep over injected exists stubs; asserts the resolution rule cell by cell, no real fs touched.
// 注入 exists 桩穷举判定表；逐格断言解析规则，不碰真实 fs。
test("resolveDataFileLanguage exhaustive truth table (kind x configured language x four existence subsets) matches the rule cell by cell", () => {
  // Rule: configured language present → configured language; else the other language present → the other language; neither → configured language
  // 规则：配置语言在 → 配置语言；否则另一语言在 → 另一语言；都不在 → 配置语言
  const languages = ["en", "zh"] as const;
  const subsets = [[], ["en"], ["zh"], ["en", "zh"]];
  for (const kind of ["ledger", "config"] as const) {
    for (const configured of languages) {
      const other = configured === "en" ? "zh" : "en";
      for (const present of subsets) {
        const known = new Set(present.map((l) => DATA_FILE_NAMES[kind][l]));
        const got = resolveDataFileLanguage(kind, configured, (n) => known.has(n));
        const want = present.includes(configured) ? configured : present.includes(other) ? other : configured;
        assert.equal(got, want, `${kind}/${configured}/存在[${present.join(",")}]`);
      }
    }
  }
});

// ---------- Data file path name-set comparison (event callbacks compare names only, never consult the index) ----------
// ---------- 数据文件路径的名字集合比对（事件回调只比名字、绝不查清单） ----------
// Motivation: after a legacy-fallback file is deleted or moved out, the index-based re-resolution `path === ledgerPath(app)` would flip and stop matching;
// isDataFilePath is independent of whether the file exists right now — the function has no exists parameter at all.
// 动机：legacy 回落文件被删/移出后，走清单重解析的 `path === ledgerPath(app)` 会翻转而不命中；
// isDataFilePath 与文件此刻是否存在无关——函数根本没有 exists 入参。

// Name-set membership over paths built from DATA_FILE_NAMES; asserts acceptance for both en and zh candidate names (no fs touched).
// 基于 DATA_FILE_NAMES 构造路径的名字集合命中检查；断言 en/zh 两套候选名都命中（不碰 fs）。
test("isDataFilePath matches both en/zh candidate paths, sourced item-by-item from DATA_FILE_NAMES", () => {
  for (const kind of ["ledger", "config"] as const) {
    for (const lang of ["en", "zh"] as const) {
      const path = `Prism Log/${DATA_FILE_NAMES[kind][lang]}`;
      assert.equal(isDataFilePath(kind, "Prism Log", path), true, `${kind}/${lang}`);
    }
  }
  assert.equal(isDataFilePath("ledger", "Prism Log", "Prism Log/Ledger.md"), true);
  assert.equal(isDataFilePath("ledger", "Prism Log", "Prism Log/台账.md"), true);
  assert.equal(isDataFilePath("config", "Prism Log", "Prism Log/Config.md"), true);
  assert.equal(isDataFilePath("config", "Prism Log", "Prism Log/配置.md"), true);
  // Names only: no exists parameter (the asserted arity guarantees the contract contains no existence query)
  // 只比名字：不接收 exists（断言参数个数 = 契约里没有任何存在性查询）
  assert.equal(isDataFilePath.length, 3);
});

// Negative matching: the other kind's en/zh file names must never hit (pure name-set logic).
// 反向匹配：另一 kind 的 en/zh 文件名一律不命中（纯名字集合逻辑）。
test("isDataFilePath rejects the other kind's file names (ledger ≠ config, each independent)", () => {
  for (const p of ["Prism Log/Config.md", "Prism Log/配置.md"]) {
    assert.equal(isDataFilePath("ledger", "Prism Log", p), false, p);
  }
  for (const p of ["Prism Log/Ledger.md", "Prism Log/台账.md"]) {
    assert.equal(isDataFilePath("config", "Prism Log", p), false, p);
  }
});

// Near-miss matrix: other scopes, the vault root, sibling prefixes, subdirs, backup suffixes, double extensions, case/full-width variants.
// 近似名矩阵：其他作用域、库根、同前缀兄弟目录、子目录、备份后缀、双后缀、大小写/全半角变体。
test("isDataFilePath rejects same-name files outside the scope plus subdirs, near-miss names and case variants", () => {
  // Out of scope: other directories, the root, sibling directories sharing the prefix
  // 作用域外：别的目录、根目录、前缀相同的兄弟目录
  for (const p of ["OTHER/台账.md", "OTHER/Ledger.md", "台账.md", "Ledger.md", "Prism Log2/台账.md", "Prism LogX/Ledger.md", "notes/Prism Log/台账.md"]) {
    assert.equal(isDataFilePath("ledger", "Prism Log", p), false, p);
  }
  // Near-miss names: subdirectory, backup suffix, no suffix, double suffix, trailing space, case / full-half-width variants
  // 近似名：子目录、备份后缀、无后缀、双后缀、尾随空格、大小写/全半角变体
  for (const p of [
    "Prism Log/sub/台账.md", "Prism Log/sub/Ledger.md", "Prism Log/台账.md.bak", "Prism Log/Ledger.md.bak",
    "Prism Log/台账", "Prism Log/Ledger", "Prism Log/台账.md.md", "Prism Log/Ledger.md ",
    "Prism Log/ledger.md", "Prism Log/LEDGER.md", "Prism Log/台帳.md", "",
  ]) {
    assert.equal(isDataFilePath("ledger", "Prism Log", p), false, p);
  }
  for (const p of ["Prism Log/sub/Config.md", "Prism Log/配置.md.bak", "Prism Log/config.md", ""]) {
    assert.equal(isDataFilePath("config", "Prism Log", p), false, p);
  }
});

// Scope-following: after switching dir, only the new scope's candidate names hit (both en and zh names tried).
// 作用域跟随：换 dir 后只认新作用域下的候选名（en/zh 名都试）。
test("isDataFilePath follows the dir argument: after a scope change only the new scope's candidate names match", () => {
  assert.equal(isDataFilePath("ledger", "WORK", "WORK/台账.md"), true);
  assert.equal(isDataFilePath("ledger", "WORK", "WORK/Ledger.md"), true);
  // The previous scope directory is no longer matched
  // 切换前的作用域目录不再命中
  assert.equal(isDataFilePath("ledger", "WORK", "Prism Log/台账.md"), false);
  assert.equal(isDataFilePath("config", "WORK", "WORK/Config.md"), true);
  assert.equal(isDataFilePath("config", "WORK", "Prism Log/配置.md"), false);
  // Multi-level scopes (configurable scope) agree with the default-directory rule
  // 多级作用域（作用域可配）与默认目录规则一致
  assert.equal(isDataFilePath("ledger", "notes/Prism Log", "notes/Prism Log/台账.md"), true);
  assert.equal(isDataFilePath("ledger", "notes/Prism Log", "Prism Log/台账.md"), false);
});

// Cross-function consistency: every path resolveDataFileLanguage produces must be accepted by isDataFilePath, regardless of file existence.
// 跨函数一致性：resolveDataFileLanguage 解析出的路径必须被 isDataFilePath 命中，与文件是否存在无关。
test("isDataFilePath agrees with resolveDataFileLanguage: the resolved path always matches the name check whether or not the file exists", () => {
  // Legacy fallback scenario: resolution yields the zh name → name check hits (still hits after the file is deleted — no index lookup)
  // legacy 回落场景：解析给出 zh 名 → 名字比对命中（文件随后被删也照样命中——不查清单）
  const legacy = resolveDataFileLanguage("ledger", "en", (n) => n === "台账.md");
  assert.equal(isDataFilePath("ledger", "Prism Log", `Prism Log/${DATA_FILE_NAMES.ledger[legacy]}`), true);
  // The same name still hits when "the index no longer lists the file": isDataFilePath has no exists parameter, its result is index-independent
  // 同一名字在"清单已无此文件"时仍命中：isDataFilePath 没有 exists 入参，结果与清单无关
  assert.equal(isDataFilePath("ledger", "Prism Log", "Prism Log/台账.md"), true);
  // Brand-new vault: both missing → configured language's name → hits the same way (the create event after creation can refresh the cache on this basis)
  // 全新库：都缺 → 配置语言名 → 同样命中（新建后的 create 事件可据此刷新缓存）
  const fresh = resolveDataFileLanguage("ledger", "en", () => false);
  assert.equal(fresh, "en");
  assert.equal(isDataFilePath("ledger", "Prism Log", "Prism Log/Ledger.md"), true);
});
