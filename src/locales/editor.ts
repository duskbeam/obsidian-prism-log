/**
 * editor locale fragment — the editor-enhancement domain (roleVocab/editorDecor/editorSuggest).
 * Fragment shape: see the src/locales/common.ts header comment.
 * Note: all three roleVocab.gov.risk* values must start with ⚠️ in both zh and en —
 * roleVocab.ts decides the risk-row style via startsWith("⚠️"). FLASH_SCHEMES scheme
 * names/descriptions are keyed into this fragment (flash.scheme.*, key = registry entry id);
 * editorSuggest candidate words (written values keep the canonical spelling) are not in
 * this fragment.
 *
 * editor 词典片 —— 编辑器增强域（roleVocab/editorDecor/editorSuggest）。
 * 片形状见 src/locales/common.ts 头注释。
 * 注意：roleVocab.gov.risk* 三条 zh/en 值都必须以 ⚠️ 开头——roleVocab.ts 以 startsWith("⚠️") 判定风险行样式。
 * FLASH_SCHEMES 方案名/描述已键化入本片（flash.scheme.*，键 = 注册表条目 id）；
 * editorSuggest 候选词（写入值保持规范拼写）不在本片。
 */
const en = {
  // ---------- roleVocab.gov: the trio of confirm dialogs (hit count / expand / handling / risk warning) ----------
  // ---------- roleVocab.gov：三件套确认框（命中数常驻 / 展开 / 处理方式 / 风险警示） ----------
  "roleVocab.gov.viewHits": "View {n} hits",
  "roleVocab.gov.collapseHits": "Collapse hit list",
  "roleVocab.gov.confirmDelete": "Confirm delete",
  "roleVocab.gov.confirmMerge": "Confirm merge",
  "roleVocab.gov.confirmRename": "Confirm rename",
  "roleVocab.gov.titleMerge": "Merge role \"{role}\" into \"{to}\"",
  "roleVocab.gov.titleRename": "Rename role \"{role}\" to \"{to}\"",
  "roleVocab.gov.titleRemove": "Delete role \"{role}\"",
  "roleVocab.gov.hitsLineMerge": "Ledger hits: \"{role}\" ×{n}; \"{to}\" already has {m}",
  // (s): n cannot use listing-style word order (the subject is the count itself); use the simple
  // s rule
  // (s)：n 无法改列举式语序（主语即计数），用简单 s 规则
  "roleVocab.gov.hitsLineRemove": "{n} work item(s) use this role; their declarations will be removed too",
  "roleVocab.gov.hitsLineReplace": "Work items directly declaring \"{role}\" in the ledger: {n}",
  "roleVocab.gov.hitsLineReplaceSuffix": "; \"{to}\" already has {m}",
  "roleVocab.gov.overlapNote": "({k} item(s) declare both words; their references will be merged into one)",
  "roleVocab.gov.handlingMerge1": "The two vocabulary rows merge into one (the \"{to}\" row is kept);",
  "roleVocab.gov.handlingMerge2": "The {n} \"{role}\" declarations in the ledger merge into \"{to}\"{overlapNote}.",
  "roleVocab.gov.handlingReplace1": "The vocabulary row is renamed;",
  "roleVocab.gov.handlingReplace2": "All {n} \"{role}\" declarations in the ledger are rewritten to \"{to}\"{overlapNote}.",
  "roleVocab.gov.handlingRemove1": "The vocabulary entry is deleted; \"{role}\" is removed from all {n} declarations in the ledger",
  "roleVocab.gov.handlingRemove2": "(only that word in the \"roles\" cell is touched: exact word match, not full-text search; a cell left empty by the removal is cleared).",
  // The ⚠️ prefix is relied on by roleVocab.ts's startsWith("⚠️") style check — both values must start with ⚠️
  // ⚠️ 前缀被 roleVocab.ts startsWith("⚠️") 样式判定依赖——两条值都必须以 ⚠️ 开头
  "roleVocab.gov.riskMerge": "⚠️ After merging, \"{role}\" and \"{to}\" can no longer be told apart.",
  "roleVocab.gov.riskReplace": "⚠️ After rewriting, records that were originally \"{role}\" can no longer be identified.",
  "roleVocab.gov.riskRemove": "⚠️ After removal, these records become indistinguishable from ones that never had this role (irreversibility).",

  // ---------- roleVocab.action / notice / prompt / import / section: vocabulary dialog and settings-page section ----------
  // ---------- roleVocab.action / notice / prompt / import / section：词表弹窗与设置页区块 ----------
  "roleVocab.action.cancel": "Cancel",
  "roleVocab.action.ok": "OK",
  "roleVocab.notice.operationFailed": "Operation failed: {msg}",
  "roleVocab.notice.added": "Added to vocabulary: {name}",
  "roleVocab.notice.nameEmpty": "Name cannot be empty",
  "roleVocab.notice.nameUnchanged": "Name unchanged",
  "roleVocab.notice.mergedVocabOnly": "Merged: \"{role}\" folded into \"{to}\" in the vocabulary",
  "roleVocab.notice.renamedVocabOnly": "Renamed: \"{role}\" → \"{to}\"",
  // (s): same as hitsLineRemove, the simple s rule
  // (s)：同 hitsLineRemove，简单 s 规则
  "roleVocab.notice.overlapNote": ", {k} item(s) with both words merged into one",
  "roleVocab.notice.mergedWithLedger": "Merged: \"{role}\" → \"{to}\" (vocabulary rows merged, {n} ledger references folded in{overlapNote})",
  "roleVocab.notice.renamedWithLedger": "Renamed: \"{role}\" → \"{to}\" ({n} ledger references rewritten{overlapNote})",
  "roleVocab.notice.descUpdated": "Description updated: {name}",
  "roleVocab.notice.removedVocabOnly": "Removed \"{role}\" from the vocabulary",
  "roleVocab.notice.deleted": "Deleted \"{role}\": vocabulary entry removed, {n} ledger declarations cleared",
  "roleVocab.prompt.name": "Name",
  "roleVocab.prompt.desc": "Description",
  "roleVocab.prompt.namePlaceholder": "e.g. Architecture",
  "roleVocab.prompt.descPlaceholder": "What it's for (optional)",
  "roleVocab.prompt.renameTitle": "Rename role \"{role}\"",
  "roleVocab.prompt.renamePlaceholder": "New name (same as an existing role = merge)",
  "roleVocab.prompt.descTitle": "Edit description: {name}",
  "roleVocab.prompt.confirmAdd": "Add to vocabulary",
  "roleVocab.prompt.confirmDesc": "Save description",
  "roleVocab.import.title": "Add new roles to the vocabulary?",
  "roleVocab.import.wordList": "These new words are not in the role vocabulary: {words}",
  "roleVocab.import.desc": "Adding them to {configPath} makes them selectable candidates; skipping writes them to the ledger only (lenient entry; add or merge them later in settings).",
  "roleVocab.import.addAndSave": "Add to vocabulary and save",
  "roleVocab.import.skip": "Skip, save only",
  "roleVocab.import.addFailed": "Failed to add to the vocabulary: {msg} (saving the ledger anyway)",
  "roleVocab.import.saveFailed": "Save failed: {msg}",
  "roleVocab.section.title": "Role vocabulary",
  "roleVocab.section.intro": "Controlled role candidates (stored in {configPath}; editing the table by hand works too). Add/description edits touch the vocabulary only; rename/delete may affect ledger declarations — a confirm dialog pops when hits ≥ 1; renaming onto an existing vocabulary name = merge.",
  "roleVocab.section.readFailed": "Failed to read the vocabulary: {msg}",
  "roleVocab.section.empty": "The vocabulary is empty: click \"{addBtn}\" below, or just type a new word in the work item dialog (you'll be prompted to add it on save).",
  "roleVocab.section.noDesc": "(no description)",
  "roleVocab.section.rename": "Rename",
  "roleVocab.section.editDesc": "Edit description",
  "roleVocab.section.delete": "Delete",
  "roleVocab.section.add": "Add role",
  "roleVocab.section.addDesc": "Once added, the role becomes checkable in the work item dialog.",

  // ---------- editorDecor: orphan-heading hover (hover.none's {cmd} shares the source with main.cmd.registerHeadingToLedger) ----------
  // ---------- editorDecor：孤儿标题悬停（hover.none 的 {cmd} 与 main.cmd.registerHeadingToLedger 同源） ----------
  "editorDecor.hover.orphanTitle": "No matching ledger entry for this work item (orphan heading)",
  "editorDecor.hover.similarLabel": "Closest ledger items:",
  "editorDecor.hover.none": "No similar work items in the ledger (use the \"{cmd}\" command)",

  // ---------- editorSuggest: completion popup instruction line + status note shell ({status} via the statusLabel display mapping) ----------
  // ---------- editorSuggest：补全浮层指令行 + 状态注记外壳（{status} 经 statusLabel 显示映射） ----------
  "editorSuggest.titleInstruction": "Complete with exact ledger title",
  "editorSuggest.statusInstruction": "Complete with exact status word",
  "editorSuggest.statusNote": "→ marks this item {status}",

  // ---------- registry keying: FLASH_SCHEMES (editorDecor.ts registry) id → display words ----------
  // Key names exactly match registry entry ids (pulse/bar/fade); the zh values = the registry
  // name/desc originals verbatim; the registry's own fields stay untouched; display point =
  // the main.ts settings-page dropdown (keys constructed in a controlled way via flashSchemeLabel())
  // ---------- 注册表键化：FLASH_SCHEMES（editorDecor.ts 注册表）id → 显示词 ----------
  // 键名与注册表条目 id 完全一致（pulse/bar/fade），zh 值 = 注册表 name/desc 原文逐字，
  // 注册表本体字段不动；显示点 = main.ts 设置页下拉（经 flashSchemeLabel() 受控构造键）
  "flash.scheme.pulse.name": "Double pulse",
  "flash.scheme.pulse.desc": "Two bright-dim pulses then fade out (most eye-catching)",
  "flash.scheme.bar.name": "Amber bar",
  "flash.scheme.bar.desc": "Amber edge bar on the left with a moderately strong background fade",
  "flash.scheme.fade.name": "Strong fade",
  "flash.scheme.fade.desc": "Single fade, intensified (stronger and longer)",
};

const zh: Record<keyof typeof en, string> = {
  // ---------- roleVocab.gov: the trio of confirm dialogs ----------
  // ---------- roleVocab.gov：三件套确认框 ----------
  "roleVocab.gov.viewHits": "查看 {n} 处命中",
  "roleVocab.gov.collapseHits": "收起命中列表",
  "roleVocab.gov.confirmDelete": "确认删除",
  "roleVocab.gov.confirmMerge": "确认合并",
  "roleVocab.gov.confirmRename": "确认改名",
  "roleVocab.gov.titleMerge": "合并角色「{role}」→「{to}」",
  "roleVocab.gov.titleRename": "改名角色「{role}」→「{to}」",
  "roleVocab.gov.titleRemove": "删除角色「{role}」",
  "roleVocab.gov.hitsLineMerge": "台账命中：「{role}」{n} 处；「{to}」已有 {m} 处",
  "roleVocab.gov.hitsLineRemove": "有 {n} 条工作项使用本角色，删除后将一并清除",
  "roleVocab.gov.hitsLineReplace": "台账中直接声明「{role}」的工作项：{n} 处",
  "roleVocab.gov.hitsLineReplaceSuffix": "；新词「{to}」已有 {m} 处",
  "roleVocab.gov.overlapNote": "（其中 {k} 项同时声明两词，引用并为一处）",
  "roleVocab.gov.handlingMerge1": "词表两行并为一行（「{to}」原行保留）；",
  "roleVocab.gov.handlingMerge2": "台账中「{role}」的 {n} 处声明并入「{to}」{overlapNote}。",
  "roleVocab.gov.handlingReplace1": "词表行改名；",
  "roleVocab.gov.handlingReplace2": "台账中这 {n} 处声明的「{role}」全部改写为「{to}」{overlapNote}。",
  "roleVocab.gov.handlingRemove1": "词表条目删除；台账中这 {n} 处声明里的「{role}」一并去掉",
  "roleVocab.gov.handlingRemove2": "（只动「角色」列中的该词：词级精确匹配、非全文搜索；声明去空则该单元格清空）。",
  "roleVocab.gov.riskMerge": "⚠️ 合并后「{role}」与「{to}」无法再区分。",
  "roleVocab.gov.riskReplace": "⚠️ 改写后无法分辨哪些记录原为「{role}」。",
  "roleVocab.gov.riskRemove": "⚠️ 清除后，这些记录与「原本未设置该词条」的记录无法区分（不可逆区分性）。",

  // ---------- roleVocab.action / notice / prompt / import / section (vocabulary dialog & settings-page section) ----------
  // ---------- roleVocab.action / notice / prompt / import / section：词表弹窗与设置页区块 ----------
  "roleVocab.action.cancel": "取消",
  "roleVocab.action.ok": "确定",
  "roleVocab.notice.operationFailed": "操作失败：{msg}",
  "roleVocab.notice.added": "已加入词表：{name}",
  "roleVocab.notice.nameEmpty": "名称不能为空",
  "roleVocab.notice.nameUnchanged": "名称未变化",
  "roleVocab.notice.mergedVocabOnly": "已合并：词表中「{role}」并入「{to}」",
  "roleVocab.notice.renamedVocabOnly": "已改名：「{role}」→「{to}」",
  "roleVocab.notice.overlapNote": "，其中 {k} 项双词引用并为一处",
  "roleVocab.notice.mergedWithLedger": "已合并：「{role}」→「{to}」（词表并一行，台账 {n} 处引用归入{overlapNote}）",
  "roleVocab.notice.renamedWithLedger": "已改名：「{role}」→「{to}」（台账 {n} 处引用已改写{overlapNote}）",
  "roleVocab.notice.descUpdated": "已更新说明：{name}",
  "roleVocab.notice.removedVocabOnly": "已从词表移除「{role}」",
  "roleVocab.notice.deleted": "已删除「{role}」：词表条目删除，台账 {n} 处声明已清除",
  "roleVocab.prompt.name": "名称",
  "roleVocab.prompt.desc": "说明",
  "roleVocab.prompt.namePlaceholder": "如：架构",
  "roleVocab.prompt.descPlaceholder": "用途说明（可空）",
  "roleVocab.prompt.renameTitle": "改名角色「{role}」",
  "roleVocab.prompt.renamePlaceholder": "新名称（与词表内现有角色重名 = 合并）",
  "roleVocab.prompt.descTitle": "改说明：{name}",
  "roleVocab.prompt.confirmAdd": "加入词表",
  "roleVocab.prompt.confirmDesc": "保存说明",
  "roleVocab.import.title": "新角色是否加入词表？",
  "roleVocab.import.wordList": "以下新词不在角色词表中：{words}",
  "roleVocab.import.desc": "加入 {configPath} 后可作为候选勾选；跳过则只写入台账（宽进，日后可在设置页补录或改名归并）。",
  "roleVocab.import.addAndSave": "加入词表并保存",
  "roleVocab.import.skip": "跳过，仅保存",
  "roleVocab.import.addFailed": "加入词表失败：{msg}（继续保存台账）",
  "roleVocab.import.saveFailed": "保存失败：{msg}",
  "roleVocab.section.title": "角色词表",
  "roleVocab.section.intro": "受控角色候选（存储于 {configPath}，手改表格同样生效）。新增/改说明只动词表；改名/删除可能涉及台账声明——命中 ≥1 处时先弹确认框，词表内重名的改名 = 合并。",
  "roleVocab.section.readFailed": "词表读取失败：{msg}",
  "roleVocab.section.empty": "词表为空：点下方「{addBtn}」，或在工作项弹窗直接手打新词（保存时会引导入库）。",
  "roleVocab.section.noDesc": "（无说明）",
  "roleVocab.section.rename": "改名",
  "roleVocab.section.editDesc": "改说明",
  "roleVocab.section.delete": "删除",
  "roleVocab.section.add": "新增角色",
  "roleVocab.section.addDesc": "加入词表后，工作项弹窗的角色字段可勾选。",

  // ---------- editorDecor: orphan-heading hover ----------
  // ---------- editorDecor：孤儿标题悬停 ----------
  "editorDecor.hover.orphanTitle": "台账中未找到此工作项（孤儿标题）",
  "editorDecor.hover.similarLabel": "最相近的台账项：",
  "editorDecor.hover.none": "台账中没有相近的工作项（命令「{cmd}」可入账）",

  // ---------- editorSuggest: completion popup ----------
  // ---------- editorSuggest：补全浮层 ----------
  "editorSuggest.titleInstruction": "补全为台账精确名",
  "editorSuggest.statusInstruction": "补全为精确状态词",
  "editorSuggest.statusNote": "→ 本项标记{status}",

  // ---------- registry keying: the zh values = the FLASH_SCHEMES registry name/desc originals verbatim ----------
  // ---------- 注册表键化：zh 值 = FLASH_SCHEMES 注册表 name/desc 原文逐字 ----------
  "flash.scheme.pulse.name": "双脉冲",
  "flash.scheme.pulse.desc": "两下亮-暗脉冲再淡出（最抓眼）",
  "flash.scheme.bar.name": "琥珀竖条",
  "flash.scheme.bar.desc": "左侧琥珀条+中浓背景同步淡出",
  "flash.scheme.fade.name": "加浓渐隐",
  "flash.scheme.fade.desc": "单次渐隐加强版（更浓更久）",
};

export const strings = { en, zh };
