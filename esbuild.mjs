import esbuild from "esbuild";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

// Output directory defaults to dist/ (override with PL_OUT_DIR); dist/ is a package-ready plugin folder
// 输出目录默认 dist/（可用 PL_OUT_DIR 覆盖）；dist/ 是可直接安装的插件目录
const OUT_DIR = process.env.PL_OUT_DIR ?? path.resolve("dist");
const prod = process.argv[2] === "production";

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", "@codemirror/autocomplete", "@codemirror/collab", "@codemirror/commands", "@codemirror/language", "@codemirror/lint", "@codemirror/search", "@codemirror/state", "@codemirror/view", "@lezer/common", "@lezer/highlight", "@lezer/lr"],
  format: "cjs",
  target: "es2018",
  logLevel: "info",
  sourcemap: prod ? false : "inline",
  treeShaking: true,
  outfile: path.join(OUT_DIR, "main.js"),
  minify: prod,
});

if (prod) {
  await context.rebuild();
  context.dispose();
} else {
  await context.watch();
}

// manifest and styles are synced to the output directory on every run
// manifest 与 styles 每次同步到输出目录
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.copyFileSync("manifest.json", path.join(OUT_DIR, "manifest.json"));
fs.copyFileSync("styles.css", path.join(OUT_DIR, "styles.css"));
// Output message follows PL_LANG/LANG; English by default
// 输出消息跟随 PL_LANG/LANG，默认英文
const zhOut = (process.env.PL_LANG ?? process.env.LANG ?? "").toLowerCase().startsWith("zh");
console.log(zhOut ? `[prism-log] 已输出到 ${OUT_DIR}` : `[prism-log] output written to ${OUT_DIR}`);
