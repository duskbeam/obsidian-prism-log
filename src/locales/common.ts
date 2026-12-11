/**
 * common locale fragment — the first fragment: cross-domain shared entries.
 * Fragment shape: en is the authoritative key set (the English mainline); zh is
 * compile-time key-aligned via Record<keyof typeof en, string>; the export
 * strings = { en, zh } is merged by the src/i18n.ts facade. Pure module, zero imports.
 *
 * common 词典片 —— 第一片：跨域通用词条。
 * 片形状：en 为权威键集（英文主线），zh 以 Record<keyof typeof en, string> 编译期强制键对齐；
 * 导出 strings = { en, zh }，由 src/i18n.ts 门面合并。纯模块，零 import。
 */
const en = {
  "app.openSettings": "Open Prism Log settings",
  // ＋ is a full-width plus sign, kept as is
  // ＋ 为全角加号，保留
  "action.newWorkItem": "＋ New work item",
  "label.unlinkedLedger": "Not linked to the ledger",
  "filter.all": "All",
  "cal.month.1": "January",
  "cal.month.2": "February",
  "cal.month.3": "March",
  "cal.month.4": "April",
  "cal.month.5": "May",
  "cal.month.6": "June",
  "cal.month.7": "July",
  "cal.month.8": "August",
  "cal.month.9": "September",
  "cal.month.10": "October",
  "cal.month.11": "November",
  "cal.month.12": "December",
  // Shared display-word keys: status and type display names
  // 共享显示词键：状态与类型显示名
  "status.notStarted": "Not Started",
  "status.inProgress": "In Progress",
  "status.blocked": "Blocked",
  "status.completed": "Done",
  "type.requirement": "Requirement",
  "type.initiative": "Initiative",
  // Error-code display words: key = the model.ts ModelError code; the zh value = text
  // semantically consistent with the model canonical message ({name} parameterized; rendering
  // after lookup is verbatim identical to the original message); the display wiring =
  // i18n.ts modelErrorText() (non-ModelError values pass through as is, no translation)
  // 错误码显示词：键 = model.ts ModelError code，zh 值 = model 规范 message 语义一致文本
  // （{name} 参数化，取词后渲染与原 message 逐字一致）；
  // 显示接线 = i18n.ts modelErrorText()（非 ModelError 原样透传，不翻译）
  "error.roleNameEmpty": "Role name cannot be empty",
  "error.roleNameNewline": "Role name cannot contain line breaks",
  "error.roleNameSeparator": "Role name cannot contain commas, enumeration commas or semicolons",
  "error.roleDescNewline": "Role description cannot contain line breaks",
  "error.roleDuplicate": "Vocabulary already has a role \"{name}\"",
  "error.roleMissing": "No role \"{name}\" in the vocabulary",
  "error.roleDescColumnMissing":
    "Vocabulary table header is missing the \"Description\" column; cannot update the description",
  // data.ts anti-duplicate safeguard (existingDataFileBeforeCreate) folded into the
  // error-code pattern: {name} = the on-disk hit path inside the canonical message's 「」
  // (the en/zh two candidate names joined with "/"); the code is thrown by data.ts (not model.ts)
  // data.ts 防另建保险（existingDataFileBeforeCreate）并入错误码模式：{name} = 规范 message
  // 「」内的磁盘命中路径（en/zh 两候选名，"/" 连接）；code 抛自 data.ts（非 model.ts）
  "error.dataFileIndexLag":
    'Data file "{name}" is on disk but missing from the vault index within 1s; creation aborted to avoid a duplicate, retry shortly',
};

const zh: Record<keyof typeof en, string> = {
  "app.openSettings": "打开 Prism Log 设置",
  "action.newWorkItem": "＋ 新建工作项",
  "label.unlinkedLedger": "未关联台账",
  "filter.all": "全部",
  "cal.month.1": "1月",
  "cal.month.2": "2月",
  "cal.month.3": "3月",
  "cal.month.4": "4月",
  "cal.month.5": "5月",
  "cal.month.6": "6月",
  "cal.month.7": "7月",
  "cal.month.8": "8月",
  "cal.month.9": "9月",
  "cal.month.10": "10月",
  "cal.month.11": "11月",
  "cal.month.12": "12月",
  // Shared display-word keys: the zh values = model.ts canonical values verbatim
  // (status/type), for the display mapping
  // 共享显示词键：zh 值 = model.ts 规范值逐字（状态/类型），显示映射用
  "status.notStarted": "未开始",
  "status.inProgress": "进行中",
  "status.blocked": "阻塞",
  "status.completed": "已完成",
  "type.requirement": "需求型",
  "type.initiative": "专项型",
  // Error-code display words: the zh values = the model.ts ModelError canonical
  // message verbatim ({name} = the role name inside the canonical message's 「」); the
  // rendering is byte-for-byte identical to the model message
  // 错误码显示词：zh 值 = model.ts ModelError 规范 message 逐字（{name} = 规范 message
  // 中「」内的角色名），渲染结果与 model message 逐字节一致
  "error.roleNameEmpty": "词表名称不能为空",
  "error.roleNameNewline": "词表名称不能包含换行",
  "error.roleNameSeparator": "词表名称不能包含逗号、顿号或分号",
  "error.roleDescNewline": "词表说明不能包含换行",
  "error.roleDuplicate": "词表中已存在角色「{name}」",
  "error.roleMissing": "词表中没有角色「{name}」",
  "error.roleDescColumnMissing": "词表表头缺少「说明」列，无法更新说明",
  "error.dataFileIndexLag":
    "数据文件「{name}」已在磁盘上但 vault 文件清单 1 秒内未收录，已中止新建以防另建第二份，请稍后重试",
};

export const strings = { en, zh };
