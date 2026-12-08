/**
 * Compact display for the weekly-journal chip: 20261109-20261115 → 11-09~11-15.
 * Input is the weekly-journal file name stem `YYYYMMDD-YYYYMMDD` (weekFileName);
 * invalid input (wrong length/non-numeric) is returned as is, no throwing.
 *
 * 周记 chip 的紧凑显示：20261109-20261115 → 11-09~11-15。
 * 输入为周记文件名主干 `YYYYMMDD-YYYYMMDD`（weekFileName）；
 * 非法输入（长度不对/非数字）原样返回，不抛错。
 */
export function weekChipLabel(weekKey: string): string {
  if (!/^\d{8}-\d{8}$/.test(weekKey)) return weekKey;
  return `${weekKey.slice(4, 6)}-${weekKey.slice(6, 8)}~${weekKey.slice(13, 15)}-${weekKey.slice(15, 17)}`;
}
