/**
 * views locale fragment — the views-and-dialogs domain (createModal/ganttView/logView/reportView).
 * Fragment shape and provenance: see the src/locales/common.ts header comment. Keys are
 * grouped in comments by source file (strings shared across files go into the first group
 * that uses them, with a note); en is the authoritative key set, zh mirrors it in full.
 * Also in this fragment: the GANTT_SCHEMES registry display words
 * (gantt.scheme.*, key = registry entry id) and the reorder error-string mapping
 * (gantt.reorderError.*). The display mapping of status/type
 * data words is not in this fragment — i18n.ts statusLabel/typeLabel fetches them via
 * the common fragment's status.* and type.* keys.
 *
 * views 词典片 —— 视图与弹窗域（createModal/ganttView/logView/reportView）。
 * 片形状与出处见 src/locales/common.ts 头注释。
 * 键按来源文件分注释组（跨文件共用串归入首见组并注明）；en 为权威键集，zh 全量对照。
 * 片内另含：GANTT_SCHEMES 注册表显示词（gantt.scheme.*，
 * 键 = 注册表条目 id）与 reorder 错误串映射（gantt.reorderError.*）。状态/类型数据词的
 * 显示映射不在本片——经 common 片 status.* 与 type.* 键由 i18n.ts statusLabel/typeLabel 取词。
 */

const en = {
  // ---------- Shared across files within the view domain (ganttView/logView filter sentinel display words; createModal references the same key for its placeholder) ----------
  // ---------- 视图域内跨文件共享（ganttView/logView 筛选哨兵显示词；createModal 占位引用同键） ----------
  "filter.uncategorized": "Uncategorized",

  // ---------- createModal (new/edit work item dialog) ----------
  // ---------- createModal（新建/编辑工作项弹窗） ----------
  "modal.cal.weekday.1": "Mon",
  "modal.cal.weekday.2": "Tue",
  "modal.cal.weekday.3": "Wed",
  "modal.cal.weekday.4": "Thu",
  "modal.cal.weekday.5": "Fri",
  "modal.cal.weekday.6": "Sat",
  "modal.cal.weekday.7": "Sun",
  "modal.title.edit": "Edit work item",
  "modal.title.new": "New work item",
  // * is the required-field marker, kept as is
  // * 为必填标记，保留
  "modal.label.title": "Title *",
  "modal.placeholder.title": "e.g. Requirement - example domain change",
  "modal.parent.topLevel": "(Top level)",
  "modal.hint.parentMovable":
    "Changing the parent moves the whole subtree; heading levels and parent chains in all weekly journals are migrated with it. Renaming still updates same-title headings under this parent chain",
  "modal.label.parent": "Parent",
  "modal.placeholder.project.inherit": "Leave empty to inherit \"{project}\"",
  "modal.placeholder.project": "e.g. Project A (leave empty to file under {uncategorized})",
  "modal.label.project": "Project",
  "modal.label.type": "Type",
  "modal.type.placeholder": "e.g. Requirement",
  "modal.type.inheritHint": "Leave empty to inherit {type}",
  "modal.type.optionalHint": "Optional; leave empty for no type",
  "modal.label.planStart": "Plan start",
  "modal.label.planEnd": "Plan end",
  "modal.btn.save": "Save changes",
  "modal.btn.create": "Create in ledger",
  "modal.btn.cancel": "Cancel",
  "modal.placeholder.roles.inherit": "Leave empty to inherit \"{roles}\"",
  "modal.placeholder.roles": "Type a new word, press Enter to add",
  "modal.roles.nameHint": "Spaces allowed; commas separate roles",
  "modal.label.roles": "Roles",
  "modal.role.tooltip": "{name}: {desc}",
  // The trailing space = the gap before the first chip (zh's full-width colon carries its own spacing)
  // 尾随空格 = 与首个 chip 的间距（zh 全角冒号自带间隔）
  "modal.roles.selectedLabel": "Selected: ",
  "modal.role.remove": "Remove {name}",
  "modal.date.invalidHint": "Cannot parse; treated as empty on save",
  "modal.date.openAria": "Open calendar picker",
  "modal.cal.prevMonth": "Previous month",
  "modal.cal.nextMonth": "Next month",
  // Word-order-coupled string: zh uses {year}年{monthNum}月, with monthName passed along via monthLabel()
  // 语序耦合串：zh 用 {year}年{monthNum}月，monthName 经 monthLabel() 同传
  "modal.cal.title": "{monthName} {year}",
  "notice.titleRequired": "Title cannot be empty",
  "notice.saveFailed": "Save failed: {message}",
  "notice.ledgerUpdated": "Ledger updated",
  "notice.ledgerReparented": "Moved in the ledger: {title}",
  "notice.reparentWeeklyFailed":
    "Ledger moved, but {count} weekly note(s) could not be migrated: {files}",
  "notice.ledgerCreated": "Written to ledger: {path}",

  // ---------- ganttView (gantt view) ----------
  // ---------- ganttView（甘特图视图） ----------
  "view.gantt.name": "Prism Log Gantt",
  "gantt.hover.planEnd": "Plan end: {planEnd}",
  "gantt.hover.planStart": "Plan start: {planStart}",
  "gantt.hover.planWindow": "Plan window: {start} ~ {end}",
  "gantt.hover.overdueInline": " (bar crossed: overdue)",
  "gantt.hover.overdueBandNote": " (actual has crossed plan end)",
  "gantt.hover.daysUntilPlanEnd": "Days until plan end: {days}",
  "gantt.hover.planEndPast": "Days past plan end: {days}",
  "gantt.hover.daysLeft": "Days left: {days}",
  "gantt.hover.overdue": "Days overdue: {days}",
  "gantt.hover.startToToday": "{date} ~ today",
  "gantt.hover.blockedSince": "Blocked since {date}",
  "gantt.hover.completedOn": "Completed on {date}",
  "gantt.hover.finishedEarly": "Days ahead of plan: {days}",
  "gantt.hover.finishedLate": "Days past plan: {days}",
  "gantt.hover.onTime": "On time",
  "gantt.hours.cell": "{date} · {hours}h / {target}h ({percent}%)",
  "gantt.hours.cellNoHours": "{date} · logged, no hours filled in",
  "gantt.hours.dayTotal": "{date} · day total {hours}h / target {target}h",
  "gantt.hours.dayWeekendTotal": "{date} · day total {hours}h",
  "gantt.scale.week": "Scale: Week",
  "gantt.scale.month": "Scale: Month",
  // {role} receives the sentinel display word or a role name (value/label separation)
  // {role} 传哨兵显示词或角色名（值/标签分离）
  "gantt.filter.role": "Roles: {role}",
  "gantt.filter.hideCompleted": "Hide completed",
  // Row status action (hover button on the work-item row)
  // 行状态操作（工作项行悬停按钮）
  "gantt.row.markDone": "Mark done (writes today's done marker into the journal)",
  "gantt.row.reopen": "Reopen (writes a plain record for today)",
  "gantt.notice.markedDone": "Prism Log: \"{title}\" marked done",
  "gantt.notice.reopened": "Prism Log: \"{title}\" reopened",
  "gantt.notice.statusWriteFailed": "Prism Log: could not write the status line ({msg})",
  // {name} receives the gantt.scheme.* display word
  // {name} 传 gantt.scheme.* 显示词
  "gantt.filter.scheme": "Plan/Actual: {name}",
  // registry keying: GANTT_SCHEMES (ganttView.ts registry) id → display words; key
  // names exactly match registry entry ids (diamond/dual/band); the zh values = the registry
  // name/desc originals verbatim; the registry's own fields stay untouched
  // 注册表键化：GANTT_SCHEMES（ganttView.ts 注册表）id → 显示词；键名与注册表条目 id
  // 完全一致（diamond/dual/band），zh 值 = 注册表 name/desc 原文逐字，注册表本体字段不动
  "gantt.scheme.diamond.name": "Milestone diamond",
  "gantt.scheme.diamond.desc": "Actual bar + plan-end milestone diamond (the original scheme)",
  "gantt.scheme.dual.name": "Dual-track",
  "gantt.scheme.dual.desc": "Upper outlined bar = plan window, lower solid bar = actual; deviation visible at a glance",
  "gantt.scheme.band.name": "Plan background band",
  "gantt.scheme.band.desc": "Plan window drawn as a track background band with the actual bar on top; the band edge turns red when crossed",
  "gantt.scheme.hours.name": "Work-hour heatmap",
  "gantt.scheme.hours.desc":
    "Per-day hours ÷ daily target drives cell intensity (4 steps); a thin baseline shows the active span; days with no recorded hours stay blank (touched days get a faint marker)",
  "gantt.btn.today": "Today",
  "gantt.btn.openLedger": "Open ledger",
  "gantt.btn.sortDone": "Finish sorting",
  "gantt.btn.sort": "Reorder",
  "gantt.sort.tooltip":
    "Drag the handle at row start to reorder work items (same-parent rows only; moving across levels is not supported); the row order is written back to the ledger when sort mode exits",
  "gantt.sort.handleTooltip": "Drag to reorder (same-parent rows only)",
  "gantt.empty.noItems":
    "No work items in the ledger yet. Click \"{newBtn}\" to create one, or edit {ledger} directly (one row per work item; hierarchy goes in the \"Outline Number\" (\"层级编号\") column).",
  "gantt.header.workItems": "Work items",
  "gantt.header.resizeHint": "Drag to resize the work-item column",
  "gantt.title.planInfo": " · Plan {start} ~ {end}",
  "gantt.title.noPlan": " · No plan dates",
  "gantt.title.recordedIn": " · Recorded in {weeks}",
  // {sortDone} shares the source with gantt.btn.sortDone
  // {sortDone} 与 gantt.btn.sortDone 同源
  "gantt.title.sortModeHint":
    "\nSort mode: drag the handle at row start to reorder, then click \"{sortDone}\" to write the order back to the ledger",
  "gantt.title.clickHint": "\nClick the title to edit; click the timeline on the right to write the work item into that day's log",
  "notice.sortWriteFailed": "Sort order write-back failed; view restored: {message}",
  // reorder error-string mapping (ganttView's sort write-back rejection texts): the key
  // = the error string returned by model.reorderLedgerRows (referenced verbatim by ganttView's
  // mapping table); the zh value = the original string verbatim; unmatched keys pass through as is
  // reorder 错误串映射（ganttView 排序写回拒绝文案）：键值对 = model.reorderLedgerRows
  // 返回的 error 串（ganttView 映射表逐字引用），zh 值 = 原串逐字；未命中映射的原样透传
  "gantt.reorderError.noTable": "No work-item table in the ledger",
  "gantt.reorderError.mismatch":
    "The sorted result does not match the current ledger content (the ledger may have been changed externally); nothing written back",
  "gantt.reorderError.notSameLevel":
    "Reordering is only allowed within the same level (moving across levels is not supported); nothing written back",
  "gantt.reorderError.ledgerInvalid":
    "The ledger outline numbers have issues; nothing written back (run \"Correct outline numbers\" first)",
  "notice.logWriteFailed": "Failed to write to the log: {message}",

  // ---------- logView (work log view) ----------
  // ---------- logView（工作日志视图） ----------
  "view.log.name": "Prism Log Work Log",
  "log.search.placeholder": "Search titles and content…",
  "log.filter.from": "Start date",
  "log.filter.to": "End date",
  "log.filter.allOption": "{label}: All",
  // {option} receives the sentinel display word or a data word (status words, passed through as is)
  // {option} 传哨兵显示词或数据词（状态词原样透传）
  "log.filter.option": "{label}: {option}",
  "log.filter.project": "Project",
  "log.filter.role": "Roles",
  "log.filter.status": "Status",
  // Listing-style word order, sidestepping the English plural
  // 列举式语序，避开英文复数
  "log.count": "Work items: {items} · Log entries: {entries}",
  "log.empty.noMatch": "No log entries match the current filters.",
  "log.section.unlinked": "Unlinked",
  "log.meta.planEnd": "Plan end: {date}",

  // ---------- reportView (weekly/monthly report view) ----------
  // ---------- reportView（周报/月报视图） ----------
  "view.report.name": "Prism Log Report",
  "report.mode.week": "Weekly report",
  "report.mode.month": "Monthly report",
  // The kind word: one source for three touchpoints (copy notice/body header/export file
  // name; follows the UI language)
  // kind 词：复制提示/正文头/导出文件名三触点同源（随 UI 语言）
  "report.kind.week": "Weekly report",
  "report.kind.month": "Monthly report",
  "notice.weekLabelInvalid": "Invalid week label (example: 2026W46)",
  "report.btn.copy": "Copy text",
  // {kind} shares the source with report.kind.*
  // {kind} 与 report.kind.* 同源
  "notice.reportCopied": "{kind} copied to clipboard",
  "report.btn.export": "Export as Markdown",
  "report.invalidPeriod": "Invalid period (example: 2026W46 or 2026-11)",
  "report.header": "{kind} {label} ({range})",
  "report.empty.noRecords": "No work records in this period (based on work items appearing in the logs).",
  "report.btn.createWeekFile": "Create this week's journal",
  "notice.reportUpdated": "Updated: {path}",
  "notice.reportExported": "Exported: {path}",
};

const zh: Record<keyof typeof en, string> = {
  // ---------- Shared across files within the view domain ----------
  // ---------- 视图域内跨文件共享 ----------
  "filter.uncategorized": "未分类",

  // ---------- createModal (new/edit work item dialog) ----------
  // ---------- createModal（新建/编辑工作项弹窗） ----------
  "modal.cal.weekday.1": "一",
  "modal.cal.weekday.2": "二",
  "modal.cal.weekday.3": "三",
  "modal.cal.weekday.4": "四",
  "modal.cal.weekday.5": "五",
  "modal.cal.weekday.6": "六",
  "modal.cal.weekday.7": "日",
  "modal.title.edit": "编辑工作项",
  "modal.title.new": "新建工作项",
  "modal.label.title": "标题 *",
  "modal.placeholder.title": "如：Project Gamma",
  "modal.parent.topLevel": "（顶级）",
  "modal.hint.parentMovable":
    "修改上级会移动整棵子树，并在全部周记中同步迁移其标题层级与父链；改名仍会同步替换同父链下的同名标题行",
  "modal.label.parent": "父项",
  "modal.placeholder.project.inherit": "留空则继承「{project}」",
  "modal.placeholder.project": "如：项目A（留空归入{uncategorized}）",
  "modal.label.project": "项目",
  "modal.label.type": "类型",
  "modal.type.placeholder": "例如：需求型",
  "modal.type.inheritHint": "留空则继承 {type}",
  "modal.type.optionalHint": "可选；留空则不设类型",
  "modal.label.planStart": "计划开始",
  "modal.label.planEnd": "计划结束",
  "modal.btn.save": "保存修改",
  "modal.btn.create": "创建到台账",
  "modal.btn.cancel": "取消",
  "modal.placeholder.roles.inherit": "留空则继承「{roles}」",
  "modal.placeholder.roles": "添加新词，回车加入",
  "modal.roles.nameHint": "角色名可含空格；逗号分隔多个角色",
  "modal.label.roles": "角色",
  "modal.role.tooltip": "{name}：{desc}",
  "modal.roles.selectedLabel": "已选：",
  "modal.role.remove": "移除「{name}」",
  "modal.date.invalidHint": "无法解析，保存时视为未填写",
  "modal.date.openAria": "打开日历选择",
  "modal.cal.prevMonth": "上一个月",
  "modal.cal.nextMonth": "下一个月",
  "modal.cal.title": "{year}年{monthNum}月",
  "notice.titleRequired": "标题不能为空",
  "notice.saveFailed": "保存失败：{message}",
  "notice.ledgerUpdated": "台账已更新",
  "notice.ledgerReparented": "已移动工作项：{title}",
  "notice.reparentWeeklyFailed": "台账已移动，但有 {count} 份周记同步失败：{files}",
  "notice.ledgerCreated": "已写入台账：{path}",

  // ---------- ganttView (gantt view) ----------
  // ---------- ganttView（甘特图视图） ----------
  "view.gantt.name": "Prism Log 甘特图",
  "gantt.hover.planEnd": "计划结束 {planEnd}",
  "gantt.hover.planStart": "计划开始 {planStart}",
  "gantt.hover.planWindow": "计划窗口 {start} ~ {end}",
  "gantt.hover.overdueInline": "（横条已越过：逾期）",
  "gantt.hover.overdueBandNote": "（实际已越过计划结束）",
  "gantt.hover.daysUntilPlanEnd": "距计划结束 {days} 天",
  "gantt.hover.planEndPast": "计划结束已过 {days} 天",
  "gantt.hover.daysLeft": "剩余 {days} 天",
  "gantt.hover.overdue": "已逾期 {days} 天",
  "gantt.hover.startToToday": "{date} ~ 今天",
  "gantt.hover.blockedSince": "阻塞于 {date} 至今",
  "gantt.hover.completedOn": "完成于 {date}",
  "gantt.hover.finishedEarly": "提前 {days} 天完成",
  "gantt.hover.finishedLate": "逾期 {days} 天完成",
  "gantt.hover.onTime": "按期完成",
  "gantt.hours.cell": "{date} · {hours}h / {target}h（{percent}%）",
  "gantt.hours.cellNoHours": "{date} · 有记录，未填工时",
  "gantt.hours.dayTotal": "{date} · 当日合计 {hours}h / 目标 {target}h",
  "gantt.hours.dayWeekendTotal": "{date} · 当日合计 {hours}h",
  "gantt.scale.week": "刻度：周",
  "gantt.scale.month": "刻度：月",
  "gantt.filter.role": "角色：{role}",
  "gantt.filter.hideCompleted": "隐藏已完成",
  "gantt.row.markDone": "标记完成（把今天的完成标记写入周记）",
  "gantt.row.reopen": "重开（把今天的普通记录写入周记）",
  "gantt.notice.markedDone": "Prism Log：「{title}」已标记完成",
  "gantt.notice.reopened": "Prism Log：「{title}」已重开",
  "gantt.notice.statusWriteFailed": "Prism Log：写入状态行失败（{msg}）",
  "gantt.filter.scheme": "计划/实际：{name}",
  // registry keying: the zh values = the GANTT_SCHEMES registry name/desc originals
  // verbatim
  // 注册表键化：zh 值 = GANTT_SCHEMES 注册表 name/desc 原文逐字
  "gantt.scheme.diamond.name": "里程碑菱形",
  "gantt.scheme.diamond.desc": "实际横条 + 计划结束菱形（原方案）",
  "gantt.scheme.dual.name": "双轨对照",
  "gantt.scheme.dual.desc": "上道细框 = 计划窗口，下道实条 = 实际，偏离一眼可见",
  "gantt.scheme.band.name": "计划背景带",
  "gantt.scheme.band.desc": "计划窗口为轨道背景带，实际条叠上；越过带尾描边变红",
  "gantt.scheme.hours.name": "工时热力",
  "gantt.scheme.hours.desc":
    "按天工时 ÷ 每日目标 决定格子深浅（4 档）；细基线表示活跃跨度；未填工时的日子留空（有记录的日子画极淡标记）",
  "gantt.btn.today": "定位今天",
  "gantt.btn.openLedger": "打开台账",
  "gantt.btn.sortDone": "完成排序",
  "gantt.btn.sort": "调整顺序",
  "gantt.sort.tooltip":
    "拖动行首手柄调整工作项顺序（限同级内重排，跨级不支持）；退出排序模式时把行序写回台账",
  "gantt.sort.handleTooltip": "拖动调整顺序（限同级内重排）",
  "gantt.empty.noItems":
    "台账中还没有工作项。点击「{newBtn}」创建，或直接编辑 {ledger}（表格一行 = 一个工作项，层级写在「层级编号」（Outline Number）列）。",
  "gantt.header.workItems": "工作项",
  "gantt.header.resizeHint": "拖动调整工作项列宽",
  "gantt.title.planInfo": " · 计划 {start} ~ {end}",
  "gantt.title.noPlan": " · 无计划日期",
  "gantt.title.recordedIn": " · 记录于 {weeks}",
  "gantt.title.sortModeHint": "\n排序模式中：拖动行首手柄调整顺序，完成后点「{sortDone}」写回台账",
  "gantt.title.clickHint": "\n点击标题编辑；点击右侧时间轴把工作项写进当天的日志",
  "notice.sortWriteFailed": "排序写回失败，界面已还原：{message}",
  // reorder error-string mapping: the zh values = the reorderLedgerRows-returned error
  // originals verbatim
  // reorder 错误串映射：zh 值 = reorderLedgerRows 返回的 error 原串逐字
  "gantt.reorderError.noTable": "台账中没有工作项表格",
  "gantt.reorderError.mismatch": "排序结果与台账当前内容不一致（台账可能已被外部修改），未写回",
  "gantt.reorderError.notSameLevel": "排序只能在工作项的同级内进行（不允许跨级移动），未写回",
  "gantt.reorderError.ledgerInvalid":
    "台账层级编号存在问题，未写回（请先运行「校正层级编号」）",
  "notice.logWriteFailed": "写入日志失败：{message}",

  // ---------- logView (work log view) ----------
  // ---------- logView（工作日志视图） ----------
  "view.log.name": "Prism Log 工作日志",
  "log.search.placeholder": "搜索标题与内容…",
  "log.filter.from": "开始日期",
  "log.filter.to": "结束日期",
  "log.filter.allOption": "{label}：全部",
  "log.filter.option": "{label}：{option}",
  "log.filter.project": "项目",
  "log.filter.role": "角色",
  "log.filter.status": "状态",
  "log.count": "共 {items} 个工作项 · {entries} 条日志",
  "log.empty.noMatch": "没有符合条件的日志记录。",
  "log.section.unlinked": "未关联",
  "log.meta.planEnd": "计划结束 {date}",

  // ---------- reportView (weekly/monthly report view) ----------
  // ---------- reportView（周报/月报视图） ----------
  "view.report.name": "Prism Log 周报",
  "report.mode.week": "周报",
  "report.mode.month": "月报",
  "report.kind.week": "周报",
  "report.kind.month": "月报",
  "notice.weekLabelInvalid": "周标签格式无效（示例：2026W46）",
  "report.btn.copy": "复制文本",
  "notice.reportCopied": "{kind}已复制到剪贴板",
  "report.btn.export": "导出为 md",
  "report.invalidPeriod": "期间格式无效（示例：2026W46 或 2026-11）",
  "report.header": "{kind} {label}（{range}）",
  "report.empty.noRecords": "该期间没有工作记录（以日志中出现的工作项为准）。",
  "report.btn.createWeekFile": "创建本周周记",
  "notice.reportUpdated": "已更新：{path}",
  "notice.reportExported": "已导出：{path}",
};

export const strings = { en, zh };
