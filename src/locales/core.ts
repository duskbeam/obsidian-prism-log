/**
 * core locale fragment — the main-entry domain (main/remind + data UI error texts).
 * Fragment shape: see the src/locales/common.ts header comment.
 * Ownership: the {mark} display word (remind.mark.blocked), the REMIND_PRESETS preset names
 * (remind.preset.*, key = registry entry id) and the settings-page scheme dropdown assembly
 * shells (*.optionTemplate) live in this fragment; {leadText} (model remindLeadText) and the
 * GANTT_SCHEMES/FLASH_SCHEMES name/desc respectively still belong to model.ts / views.ts
 * (gantt.scheme.*) and editor.ts (flash.scheme.*). Pure symbol strings (⏰ N, N%, etc.) stay
 * out of the dictionary.
 *
 * core 词典片 —— 主入口域（main/remind + data 的 UI 报错文本）。
 * 片形状见 src/locales/common.ts 头注释。
 * 归属：{mark} 显示词（remind.mark.blocked）、REMIND_PRESETS 预案名
 * （remind.preset.*，键 = 注册表条目 id）与设置页方案下拉拼接壳（*.optionTemplate）落本片；
 * {leadText}（model remindLeadText）与 GANTT_SCHEMES/FLASH_SCHEMES 的 name/desc 分别仍属
 * model.ts / views.ts（gantt.scheme.*）与 editor.ts（flash.scheme.*）。
 * 纯符号串（⏰ N、N% 等）不入词典。
 */
const en = {
  "main.ribbon.gantt": "Prism Log Gantt",
  "main.cmd.createWorkItem": "New work item",
  "main.cmd.openGanttView": "Open Gantt view",
  "main.cmd.openLogView": "Open work log view",
  "main.cmd.openReportView": "Open weekly report view",
  "main.cmd.jumpToTodaySection": "Jump to today's section",
  "main.cmd.registerHeadingToLedger": "Register a heading into the ledger",
  "main.cmd.cleanupCurrentJournal": "Clean up bare heading shells in the current weekly journal",
  "main.cmd.correctLedgerNumbers": "Correct outline numbers",
  "main.notice.ledgerIssues": "Prism Log: ledger outline-number issues: {issues}",
  "main.notice.ledgerIssuesMore": " (+{count} more)",
  "main.notice.ledgerIssuesHint": ' Run the "{command}" command to fix auto-fixable items.',
  "main.notice.ledgerCorrected": "Prism Log: outline numbers corrected",
  "main.notice.ledgerCorrectNone": "Prism Log: outline numbers are already correct",
  "main.notice.ledgerCorrectFailed":
    "Prism Log: could not correct outline numbers automatically ({msg})",
  "ledger.issue.outlineMissingColumn": "The ledger is missing the Outline Number column",
  "ledger.issue.outlineMissing": "Line {line}: the work item is missing an Outline Number",
  "ledger.issue.outlineInvalid": 'Line {line}: invalid Outline Number "{outline}"',
  "ledger.issue.outlineDuplicate": 'Line {line}: duplicate Outline Number "{outline}"',
  "ledger.issue.outlineParentMissing":
    'Line {line}: Outline Number "{outline}" has no parent "{parent}"',
  "ledger.issue.outlineStale":
    'Line {line}: Outline Number "{outline}" should be "{expected}"',
  "ledger.issue.outlineOrder": "From line {line}: table row order does not match the outline numbers",
  "ledger.issue.titleDuplicate":
    'Line {line}: another work item with the same title exists under the same parent ("{title}")',
  "ledger.issue.outlineReparent":
    '"{title}" changed parent ({oldPath} -> {newPath}); historical journal entries may become unlinked',
  "main.notice.cleanupNotJournal":
    "Prism Log: The active file is not an in-scope journal (nothing to clean)",
  "main.notice.cleanupFailed": "Prism Log: Failed to clean bare heading shells in the journal ({msg})",
  // {name} = the config file name actually operated on: main.ts passes the file-name part of
  // the path resolved by configPath(app) (the resolution includes the legacy fallback and
  // describes the copy really being operated on); the entry does not hard-code a file name;
  // both sides have the same placeholder set ({name}/{msg})
  // {name} = 实际操作的配置文件名：main.ts 传 configPath(app) 解析出的路径的文件名部分（解析含
  // legacy 回落，描述的是真正被操作的那份），词条不写死文件名；两侧占位符集合一致（{name}/{msg}）
  "main.notice.configInitFailed":
    "Prism Log: Failed to initialize {name} ({msg}); the role vocabulary is unavailable for now",
  "main.notice.scopeFollowRenamed": 'Scope folder updated to "{next}/" after rename',
  "main.notice.movedOutOfScope":
    'Prism Log: "{oldPath}" moved out of the scope folder "{scopeDir}/"; its data is no longer read by the plugin (files were not deleted; move it back to restore)',
  "main.notice.registerNoParentContext":
    "Prism Log: Could not determine the parent-chain context of this heading; place the cursor on a work-item heading line and try again",
  "main.notice.prefixWrapper": "Prism Log: {notice}",
  "main.notice.openSettingsFail":
    "Could not open settings; go to Settings → Community plugins → Prism Log",
  "main.cmd.openSetupGuide": "Open welcome guide",
  // First-run welcome / setup dialog (setupModal.ts). The language option reuses
  // main.setting.dataFileLanguage.opt.*; the preview names the actual files.
  // 首启欢迎 / 初始化弹窗（setupModal.ts）。语言选项复用
  // main.setting.dataFileLanguage.opt.*；预览显示实际文件名。
  "setup.title": "Welcome to Prism Log",
  "setup.intro":
    "Prism Log turns a folder of plain Markdown files into a work-item ledger, weekly journals and a Gantt chart. A one-step setup is all it takes; everything stays local in your vault.",
  "setup.language.name": "Data file language",
  "setup.language.desc":
    "Decides the file names and template language of the ledger and config files. Existing files are never renamed or translated; you can change this later in settings for new files only.",
  "setup.files.preview": "Will create: {ledger} + {config}",
  "setup.step.files.title": "Your data stays as Markdown",
  "setup.step.files.desc":
    "The ledger holds one row per work item; the config file holds the role vocabulary. Both are created in the scope folder. Weekly journals are created on demand when you open the work log or Gantt view.",
  "setup.step.views.title": "Three views, one data source",
  "setup.step.views.desc":
    "Gantt for the plan and actual progress, work log for the current week, weekly report for summaries. All three read the same ledger and journals, so edits in one place show up everywhere.",
  "setup.step.start.title": "Start here",
  "setup.step.start.desc":
    "Open the Gantt view from the ribbon or the command palette. For quicker access, bind hotkeys in Settings → Hotkeys. Everything stays local and offline.",
  "setup.openGantt.name": "Open the Gantt view when done",
  "setup.openGantt.desc": "A quick look at the main workspace after setup.",
  "setup.start": "Get started",
  "setup.dismissHint": "Closing this window cancels setup; no files will be created. You can reopen the guide from the command palette or the next time you use the plugin.",
  "setup.notice.later": "Prism Log is not set up yet; no data files have been created.",
  "setup.guide.current": "Current data files: {files}",
  "setup.guide.openGantt": "Open Gantt view",
  "setup.guide.close": "Close",
  "setup.guide.open": "Open welcome guide",
  "setup.notice.done": "Prism Log is ready: {ledger} and {config} created under {scope}/",
  "setup.notice.failed": "Prism Log: setup could not finish ({msg})",
  "main.setting.helpTitle": "Installation & data storage (offline machines)",
  "main.setting.helpLocalData":
    "All data stays local: the plugin only reads/writes Markdown files under the scope folder (default Prism Log/) and never goes online.",
  "main.setting.helpInstall":
    "On a new machine: copy main.js, manifest.json and styles.css to plugins/prism-log/ inside the vault's configuration folder (create the folder if missing); no Node/npm needed on offline machines.",
  "main.setting.helpEnable":
    "Enable: Obsidian Settings → Community plugins → turn off Restricted mode → enable Prism Log.",
  "main.setting.scopeDir.name": "Scope folder",
  "main.setting.scopeDir.desc":
    "The folder Prism Log reads and writes (ledger, journals, config and report exports live under it). Default: Prism Log. Changes apply immediately but files are not migrated; if the folder is renamed/moved in Obsidian the plugin follows automatically. A missing folder is created on first write.",
  // data-file-name language setting: file names belong to the data layer and are not
  // translated — in the option display words each file name speaks its own language. The
  // desc's five points: file names + new-file template language / default English / automatic
  // recognition of existing files with either set of names (no migration on upgrade) / never
  // renames existing files / when both names coexist, this setting decides
  // 数据文件名语言设置项：文件名属数据面、不翻译——选项显示词里
  // 两种文件名各自语言自称。desc 五点语义：文件名 + 新建模板语言 / 默认英文 / 两种文件名的
  // 既有文件自动识别（升级无需迁移）/ 不给既有文件改名 / 两名并存以本设置为准
  "main.setting.dataFileLanguage.name": "Data file language",
  "main.setting.dataFileLanguage.opt.en": "English (Ledger.md / Config.md)",
  "main.setting.dataFileLanguage.opt.zh": "Chinese (台账.md / 配置.md)",
  "main.setting.dataFileLanguage.desc":
    "The file names of the ledger and config files under the scope folder, and the template language the plugin uses when it creates them. Default: English. Existing files with either set of names are recognized automatically, so upgrading needs no migration; this setting never renames existing files. When both names exist, the file matching this setting is used.",
  "main.setting.ganttScheme.name": "Gantt: plan/actual display scheme",
  "main.setting.ganttScheme.desc":
    "Display only; data untouched. Schemes differ in how the plan window and actual work are drawn, as summarized in each option's description.",
  "main.setting.dailyWorkHours.name": "Gantt: daily work-hour target",
  "main.setting.dailyWorkHours.desc":
    "Daily target for the work-hour heatmap scheme (a day's hours ÷ target → cell intensity). 1–24, default 8; applies only to that scheme.",
  // Registry keying: the settings-page scheme dropdown option assembly shells (full-/
  // half-width parentheses follow the language); {name}/{desc} receive the gantt.scheme.* /
  // flash.scheme.* display words (registry id → dictionary key; key names match registry entry ids)
  // 注册表键化：设置页方案下拉选项拼接壳（全角/半角括号随语言）；{name}/{desc} 传
  // gantt.scheme.* / flash.scheme.* 显示词（注册表 id → 词典键，键名与注册表条目 id 一致）
  "main.setting.ganttScheme.optionTemplate": "{name} ({desc})",
  "main.setting.flashScheme.optionTemplate": "{name} ({desc})",
  "main.setting.uiScale.name": "Three-view font scale",
  "main.setting.uiScale.desc":
    "Default 100% = same as md body text size (--font-text-size); applies to Gantt / work log / weekly report.",
  "main.setting.orphanDecor.name": "Ledger existence decoration (journal editing)",
  "main.setting.orphanDecor.desc":
    "Amber wavy underline on journal work-item headings not registered in the ledger — a spell-checker between journal and ledger; registered headings get zero marks; inactive outside the scope and on the ledger/config files.",
  "main.setting.journalFlatHeadings.name": "Flatten heading sizes when editing journals",
  "main.setting.journalFlatHeadings.desc":
    "While editing a journal, all headings (#~######) drop to body size and line height, structure carried by indentation with bold kept (both source mode and live preview look close to a code editor); turning it off restores Obsidian's default heading ladder. Reading view unaffected; in-scope journals only.",
  "main.setting.flashScheme.name": "Jump target flash scheme",
  "main.setting.flashScheme.desc":
    "Highlight animation on the target line after Gantt/log jumps into a journal. Read at each jump dispatch, so changes take effect immediately.",
  "main.setting.journalMaintenance.name": "Journal maintenance",
  "main.setting.journalMaintenance.desc":
    "Auto-maintain in-scope journals on open/jump-in (800ms debounce): clean bare heading shells + order day sections chronologically + reorder work items to ledger order. Past days only (today's section never touched), silent with no popups, zero writes when nothing changed; prose stays pinned in place while sorting, day headings are ordered by date. Manually inserted headings (click-to-add) always go in ledger order regardless of this switch; the explicit cleanup command ignores it too.",
  "main.setting.journalShellCleanup.name": "Clean bare heading shells of past days",
  "main.setting.journalShellCleanup.desc":
    'During maintenance, silently delete bare heading shells from past days that have no content lines under them (parents reduced to bare shells are pruned recursively in the same pass); headings with any content line (including empty `- ` lines) are not shells, and prose lines under a heading are never deleted or moved. Safety net = the Obsidian core plugin "File recovery" (on by default, can roll back recent whole-file snapshots).',
  "main.setting.journalSortOnOpen.name": "Sort day sections and work items on open",
  "main.setting.journalSortOnOpen.desc":
    "During maintenance, order day sections chronologically (Monday to Sunday), then reorder work-item blocks in each day section to ledger order (same as Gantt row order): linked items first in ledger order, unlinked ones last keeping their relative order; line order inside a block is kept, free lines without headings stay put, a day's content moves with its day.",
  "main.setting.remindEnabled.name": "Enable due reminders",
  "main.setting.remindEnabled.desc":
    "Scans the ledger's \"Plan End\" + statuses derived from journals: due-today / due-soon / overdue reminders (Done items exempt, Blocked items flagged). Each item reminds at most once a day; the ⏰ status-bar badge always shows the due count, click it to open the Gantt view.",
  "main.setting.remindLeadPreset.name": "Lead time preset",
  "main.setting.remindLeadPreset.desc":
    "Which days before the due date to remind (multiple tiers allowed); today and overdue always remind for unfinished items, no config needed.",
  "main.setting.remindLeadPreset.custom": "Custom (use the input below)",
  // Registry keying: REMIND_PRESETS (model.ts registry) id → preset display name; key
  // names exactly match registry entry ids (lead-5-3-1 / lead-8-4-2-1 / due-only); the zh
  // values = the registry name originals verbatim
  // 注册表键化：REMIND_PRESETS（model.ts 注册表）id → 预案显示名；键名与注册表条目 id
  // 完全一致（lead-5-3-1 / lead-8-4-2-1 / due-only），zh 值 = 注册表 name 原文逐字
  "remind.preset.lead-5-3-1": "5/3/1 days ahead",
  "remind.preset.lead-8-4-2-1": "8/4/2/1 days ahead",
  "remind.preset.due-only": "Due day + overdue only",
  "main.setting.remindLeadDays.name": "Custom lead days",
  "main.setting.remindLeadDays.desc":
    "Comma-separated days, e.g. 5,3,1 (invalid parts ignored, deduped, stored descending); empty = today + overdue only.",
  // {mark} = remind.mark.blocked (display word: the ⛔ symbol is locale-neutral; the status
  // word/punctuation follows the language); {leadText} remains the model remindLeadText
  // original value (model.ts is not translated here)
  // {mark} = remind.mark.blocked（显示词：符号 ⛔ locale 中立，状态词/标点随语言）；
  // {leadText} 仍为 model remindLeadText 原值（model.ts 不在本片翻译）
  "remind.targetLine": '"{path}"{mark}{leadText} (plan end {planEnd})',
  "remind.mark.blocked": "Blocked, ",
  "remind.badgeTooltip": "Prism Log due reminders (click to open the Gantt view):\n{lines}",
  "remind.noticeHead": "Prism Log due reminders ({n} due, each item reminded at most once a day):",
  "remind.noticeSummary":
    "Prism Log due reminders: {total} due/overdue (first {limit}: {titles}…), click the ⏰ status-bar badge to see all",
  "data.err.parentNotFound": 'Parent not found in the ledger: "{path}"',
  "data.err.whereUnder": 'under "{path}"',
  "data.err.whereInLedger": "in the ledger",
  "data.err.duplicate": '"{title}" already exists {where}',
  "data.err.itemNotFound": 'Not found in the ledger: "{path}"',
  "data.err.reparentIntoSelf": 'Cannot move "{title}" under itself or its descendants',
  "data.err.reparentTooDeep": "The move would exceed the {max}-level work-item limit",
  "data.err.reparentFailed": "Reparent failed: {msg}",
  "data.err.ledgerInvalid": "Ledger outline-number issues; nothing written: {msg}",
  // Interface-language setting (key names follow the setting.language.* convention)
  // 界面语言设置项（键名遵循 setting.language.* 约定）
  "setting.language.name": "Interface language",
  "setting.language.desc":
    "Interface display language: follow the Obsidian host language by default, or force English/中文. After switching, command names, this settings page and the three open views update immediately (a Gantt in sort mode is left alone and redraws when sorting ends), and transient notices appear in the new language next time.",
  "setting.language.auto": "Follow Obsidian host language",
  "setting.language.en": "English",
  // Note: the bare 中文 in the en desc and the bare English in the zh desc are the mirror
  // image of the "each option's display name speaks its own language" convention, not an
  // omission (same family as main.setting.dataFileLanguage.opt.*).
  // 注记：en desc 里的裸「中文」与 zh desc 里的裸 "English" 是「选项显示名各自语言自称」
  // 约定的镜像，非疏漏（与 main.setting.dataFileLanguage.opt.* 同族）。
  "setting.language.zh": "中文(Chinese)",
};

const zh: Record<keyof typeof en, string> = {
  "main.ribbon.gantt": "Prism Log 甘特图",
  "main.cmd.createWorkItem": "新建工作项",
  "main.cmd.openGanttView": "打开甘特图视图",
  "main.cmd.openLogView": "打开工作日志视图",
  "main.cmd.openReportView": "打开周报视图",
  "main.cmd.jumpToTodaySection": "跳到今天小节",
  "main.cmd.registerHeadingToLedger": "登记标题到台账",
  "main.cmd.cleanupCurrentJournal": "清理当前周记空标题壳",
  "main.cmd.correctLedgerNumbers": "校正层级编号",
  "main.notice.ledgerIssues": "Prism Log：台账层级编号有问题：{issues}",
  "main.notice.ledgerIssuesMore": "（另有 {count} 项）",
  "main.notice.ledgerIssuesHint": " 可运行「{command}」处理可自动修复项。",
  "main.notice.ledgerCorrected": "Prism Log：层级编号已校正",
  "main.notice.ledgerCorrectNone": "Prism Log：层级编号无需校正",
  "main.notice.ledgerCorrectFailed": "Prism Log：无法自动校正层级编号（{msg}）",
  "ledger.issue.outlineMissingColumn": "台账缺少「层级编号」列",
  "ledger.issue.outlineMissing": "第 {line} 行：工作项缺少层级编号",
  "ledger.issue.outlineInvalid": "第 {line} 行：层级编号「{outline}」不合法",
  "ledger.issue.outlineDuplicate": "第 {line} 行：层级编号「{outline}」重复",
  "ledger.issue.outlineParentMissing": "第 {line} 行：层级编号「{outline}」找不到父项「{parent}」",
  "ledger.issue.outlineStale": "第 {line} 行：层级编号「{outline}」应为「{expected}」",
  "ledger.issue.outlineOrder": "第 {line} 行起：表格行序与层级编号不一致",
  "ledger.issue.titleDuplicate": "第 {line} 行：同一父项下已存在同名工作项「{title}」",
  "ledger.issue.outlineReparent":
    "「{title}」的父级已变化（{oldPath} → {newPath}），历史周记可能失联",
  "main.notice.cleanupNotJournal": "Prism Log：当前活动文件不是作用域内的周记（无需清理）",
  "main.notice.cleanupFailed": "Prism Log：清理周记空标题壳失败（{msg}）",
  "main.notice.configInitFailed": "Prism Log：{name} 初始化失败（{msg}），词表功能暂不可用",
  "main.notice.scopeFollowRenamed": "作用域目录已随重命名更新为「{next}/」",
  "main.notice.movedOutOfScope":
    "Prism Log：「{oldPath}」已移出作用域目录「{scopeDir}/」，其中数据不再被插件读取（文件未删除，移回作用域即恢复）",
  "main.notice.registerNoParentContext":
    "Prism Log：未能识别该标题的父链上下文，请把光标放在工作项标题行上重试",
  "main.notice.prefixWrapper": "Prism Log：{notice}",
  "main.notice.openSettingsFail": "未能打开设置页，请从「设置 → 第三方插件 → Prism Log」进入",
  "main.cmd.openSetupGuide": "打开欢迎向导",
  // 首启欢迎 / 初始化弹窗（setupModal.ts）。语言选项复用
  // main.setting.dataFileLanguage.opt.*；预览显示实际文件名。
  "setup.title": "欢迎使用 Prism Log",
  "setup.intro":
    "Prism Log 把一个普通文件夹变成工作项台账、周记和甘特图。初始化只有一步；所有数据都以 Markdown 留在你的库里。",
  "setup.language.name": "数据文件语言",
  "setup.language.desc":
    "决定台账与配置文件的文件名和新建模板语言。既有文件不会被改名或翻译；之后可在设置里修改，只影响新建文件。",
  "setup.files.preview": "将创建：{ledger} + {config}",
  "setup.step.files.title": "数据就是 Markdown",
  "setup.step.files.desc":
    "台账一行一个工作项，配置放角色词表，两者都建在作用域目录下。周记在你打开工作日志或甘特图时按需创建。",
  "setup.step.views.title": "三个视图，同一份数据",
  "setup.step.views.desc":
    "甘特图看计划与实际进度，工作日志看本周，周报做汇总。三者读同一份台账与周记，任何一处改动都会同步反映。",
  "setup.step.start.title": "从这里开始",
  "setup.step.start.desc":
    "点左侧 ribbon 或命令面板打开甘特图；想更顺手，可在 设置 → 热键 里绑定快捷键。全部数据留在本机、插件不联网。",
  "setup.openGantt.name": "完成后打开甘特图",
  "setup.openGantt.desc": "初始化完成后直接看一眼主工作区。",
  "setup.start": "开始使用",
  "setup.dismissHint": "直接关闭窗口 = 取消初始化，不会创建任何文件；之后可从命令面板重开，或下次使用插件功能时再次出现。",
  "setup.notice.later": "Prism Log 尚未初始化，未创建任何数据文件。",
  "setup.guide.current": "当前数据文件：{files}",
  "setup.guide.openGantt": "打开甘特图",
  "setup.guide.close": "关闭",
  "setup.guide.open": "打开欢迎向导",
  "setup.notice.done": "Prism Log 已就绪：已在 {scope}/ 下创建 {ledger} 与 {config}",
  "setup.notice.failed": "Prism Log：初始化未完成（{msg}）",
  "main.setting.helpTitle": "安装与数据存放（离线机器）",
  "main.setting.helpLocalData":
    "数据全在本机：插件只读写「作用域目录」（默认 Prism Log/）下的 Markdown 文件，不联网。",
  "main.setting.helpInstall":
    "新机器安装：把构建产物 main.js、manifest.json、styles.css 三个文件拷贝到仓库「配置目录」下的 plugins/prism-log/（目录不存在就手动新建）；离线机器不需要 Node/npm。",
  "main.setting.helpEnable":
    "启用：Obsidian「设置 → 第三方插件」→ 关闭受限模式 → 打开 Prism Log。",
  "main.setting.scopeDir.name": "作用域目录",
  "main.setting.scopeDir.desc":
    "Prism Log 读写数据的目录（台账、周记、配置、周报导出都在其下），默认 Prism Log。改动即时生效，但不迁移旧目录里的文件；目录在 Obsidian 中被重命名/移动时插件会自动跟随更新。目录不存在时，首次写入会自动创建。",
  "main.setting.dataFileLanguage.name": "数据文件语言",
  "main.setting.dataFileLanguage.opt.en": "英文（Ledger.md / Config.md）",
  "main.setting.dataFileLanguage.opt.zh": "中文（台账.md / 配置.md）",
  "main.setting.dataFileLanguage.desc":
    "作用域目录下台账与配置两个文件的文件名，以及插件新建它们时使用的模板语言。默认英文；两种文件名的既有文件都会被自动识别，升级无需迁移；本设置不会给既有文件改名；两种文件并存时，以本设置对应的那份为准。",
  "main.setting.ganttScheme.name": "甘特图：计划/实际显示方案",
  "main.setting.ganttScheme.desc": "只改变展示，不改数据。各方案在计划窗口与实际工作的画法上有差别，具体见各选项说明。",
  "main.setting.dailyWorkHours.name": "甘特图：每日工作时长",
  "main.setting.dailyWorkHours.desc":
    "工时热力方案的每日目标（当日工时 ÷ 目标 → 格子深浅）。1–24，默认 8；只作用于该方案。",
  // Registry keying: the zh assembly shell = the original template string verbatim
  // (full-width parentheses)
  // 注册表键化：zh 拼接壳 = 原模板串逐字（全角括号）
  "main.setting.ganttScheme.optionTemplate": "{name}（{desc}）",
  "main.setting.flashScheme.optionTemplate": "{name}（{desc}）",
  "main.setting.uiScale.name": "三视图字号缩放",
  "main.setting.uiScale.desc":
    "默认 100% = 与 md 正文同大（读 Obsidian 正文字号 --font-text-size）；作用于甘特图/工作日志/周报。",
  "main.setting.orphanDecor.name": "台账存在性装饰（周记编辑态）",
  "main.setting.orphanDecor.desc":
    "周记里未登记台账的工作项标题画琥珀波浪线，相当于台账与周记之间的拼写检查核对；正常标题零标记；作用域外与台账/配置文件不生效。",
  "main.setting.journalFlatHeadings.name": "周记编辑态字号压平",
  "main.setting.journalFlatHeadings.desc":
    "编辑周记时全部标题（#~######）压回正文字号与行距，结构只靠缩进扛、加粗保留（源码模式与实时预览都生效，观感接近源代码编辑器）；关掉即恢复 Obsidian 默认字号阶梯。阅读态不受影响；仅作用域内周记生效。",
  "main.setting.flashScheme.name": "跳转落点闪烁方案",
  "main.setting.flashScheme.desc":
    "甘特/日志跳转进周记后目标行的高亮动画。读取发生在每次跳转派发时，改了立即生效。",
  "main.setting.journalMaintenance.name": "周记维护",
  "main.setting.journalMaintenance.desc":
    "打开/跳入作用域内周记时自动维护（800ms 防抖）：清理裸标题壳 + 日小节按日期排序 + 按台账序重排工作项。只清既往日（当日小节永不动）、静默零弹窗、无变化零写回；排序搬标题块时随笔钉原位、日标题按日期归位。补行（点击补标题）始终按台账序/日期插位，不受本开关影响；显式清理命令也不受本开关约束。",
  "main.setting.journalShellCleanup.name": "清理既往日裸标题壳",
  "main.setting.journalShellCleanup.desc":
    "维护时静默删除既往日名下没有任何内容行的裸标题壳（清完子项变裸的父项同轮递归整枝）；名下有内容行（含空 `- ` 行）的标题不是壳，标题下的散文行不删、留原位。误删兜底 = Obsidian 核心插件「文件恢复」（默认开启，可整文件回滚近期快照）。",
  "main.setting.journalSortOnOpen.name": "打开时按日期与台账序排序",
  "main.setting.journalSortOnOpen.desc":
    "维护时先把日小节按日期排序（周一至周日），再把各日小节的工作项块重排到台账顺序（与甘特行序同序）：已关联按台账序、未关联殿后且保持原相对顺序；块内行相对顺序不动、无标题自由行钉原位、日内容随日移动。",
  "main.setting.remindEnabled.name": "启用到期提醒",
  "main.setting.remindEnabled.desc":
    "扫台账「计划结束」+ 日志推导状态：临期/当天/逾期提醒（已完成豁免，阻塞标注）。同一条每天最多提醒一次；状态栏 ⏰ 徽标常驻显示临期计数，点击打开甘特图。",
  "main.setting.remindLeadPreset.name": "提前量预案",
  "main.setting.remindLeadPreset.desc":
    "到期前第几天提醒（可多档组合）；当天与逾期对未完成项始终提醒，无需配置。",
  "main.setting.remindLeadPreset.custom": "自定义（用下方输入框）",
  // Registry keying: the zh values = the REMIND_PRESETS registry name originals
  // verbatim
  // 注册表键化：zh 值 = REMIND_PRESETS 注册表 name 原文逐字
  "remind.preset.lead-5-3-1": "提前 5/3/1 天",
  "remind.preset.lead-8-4-2-1": "提前 8/4/2/1 天",
  "remind.preset.due-only": "仅当天+逾期",
  "main.setting.remindLeadDays.name": "自定义提前量（天）",
  "main.setting.remindLeadDays.desc":
    "逗号分隔天数，如 5,3,1（非法片段忽略、去重后按降序存）；留空 = 仅当天+逾期。",
  // The zh template = the original assembled string verbatim; {mark} = the remind.mark.blocked
  // display word (the zh value = the original
  // "⛔阻塞，" verbatim); {leadText} remains the model remindLeadText original value (not
  // translated here)
  // zh 模板 = 原拼接串逐字；{mark} = remind.mark.blocked 显示词（zh 值
  // = 原 "⛔阻塞，" 逐字），{leadText} 仍为 model remindLeadText 原值（不在本片翻译）
  "remind.targetLine": "「{path}」{mark}{leadText}（计划结束 {planEnd}）",
  "remind.mark.blocked": "⛔阻塞，",
  "remind.badgeTooltip": "Prism Log 到期提醒（点击打开甘特图）：\n{lines}",
  "remind.noticeHead": "Prism Log 到期提醒（{n} 项，每条每天至多提醒一次）：",
  "remind.noticeSummary":
    "Prism Log 到期提醒：{total} 项临期/逾期（前 {limit} 项：{titles}…），点状态栏 ⏰ 徽标查看全部",
  "data.err.parentNotFound": "台账中找不到父项「{path}」",
  "data.err.whereUnder": "「{path}」下",
  "data.err.whereInLedger": "台账中",
  "data.err.duplicate": "{where}已存在「{title}」",
  "data.err.itemNotFound": "台账中找不到「{path}」",
  "data.err.reparentIntoSelf": "不能把「{title}」移动到自身或其子孙项下",
  "data.err.reparentTooDeep": "移动后层级超过 {max} 级上限",
  "data.err.reparentFailed": "调整上级失败：{msg}",
  "data.err.ledgerInvalid": "台账层级编号有问题，未写入：{msg}",
  // Interface-language setting (the zh values are verbatim; each option's display name
  // speaks its own language)
  // 界面语言设置项（zh 值逐字，选项显示名各自语言自称）
  "setting.language.name": "界面语言",
  "setting.language.desc":
    "界面显示语言：默认跟随 Obsidian 宿主语言，也可强制 English 或中文。切换后命令名、设置页与开着的三视图即时换新语言（甘特图排序模式下不打断，待其退出排序时重绘），瞬态提示下次出现即新语言。",
  "setting.language.auto": "跟随 Obsidian 宿主",
  "setting.language.en": "English",
  "setting.language.zh": "中文",
};

export const strings = { en, zh };
