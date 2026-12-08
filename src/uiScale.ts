/**
 * Three-view font-size scaling: the view root font size = the Obsidian body
 * text size (`--font-text-size`) × scale ratio; 100% means the same size as the markdown
 * body by default. The setting stores a percentage; an invalid value (non-numeric/≤0)
 * falls back to 1 without throwing.
 *
 * 三视图字号缩放：视图根字号 = Obsidian 正文 `--font-text-size` × 缩放比，
 * 100% 即默认与 md 正文同大。设置存百分比；非法值（非数字/≤0）回落 1，不抛错。
 */
export function uiScaleRatio(uiScalePercent: number): string {
  const pct = Number(uiScalePercent);
  return Number.isFinite(pct) && pct > 0 ? String(pct / 100) : "1";
}
