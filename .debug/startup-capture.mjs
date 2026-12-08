// Startup-phase error capture: poll CDP targets → attach → listen for console/exceptions → mid-session disable/enable reproduction → summary output
// Connects to the local debugging port that Obsidian exposes when started with --remote-debugging-port=8123 (http://127.0.0.1:8123)
// and attaches to the first Obsidian window it finds there, without checking which vault that window has open.
// Runtime output language: English by default, Chinese when PL_LANG/LANG starts with "zh"
// 启动期错误捕获：轮询 CDP 目标 → attach → 监听 console/exception → 中段复现 禁用/启用 → 汇总输出
// 连接 Obsidian 以 --remote-debugging-port=8123 启动时暴露的本机调试端口（http://127.0.0.1:8123），
// 并 attach 到端口上找到的第一个 Obsidian 窗口，不检查该窗口打开的是哪个 vault
// 运行时输出语言：默认英文，PL_LANG/LANG 以 zh 开头时用中文
const zh = (process.env.PL_LANG ?? process.env.LANG ?? "").toLowerCase().startsWith("zh");
const PORT = 8123;

// 1. Wait for the Obsidian page target to appear (up to 40s)
// 1. 等待 Obsidian 页面目标出现（最多 40s）
let page = null;
const deadline = Date.now() + 40000;
while (Date.now() < deadline) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    page = list.find((t) => t.type === "page" && t.url.startsWith("app://obsidian.md"));
    if (page) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 100));
}
if (!page) {
  console.error(zh ? "CAPTURE-ABORT: 未找到 Obsidian 页面目标" : "CAPTURE-ABORT: Obsidian page target not found");
  process.exit(1);
}
console.log(zh ? `CAPTURE: 已attach ${page.url}` : `CAPTURE: attached ${page.url}`);

const events = [];
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
}
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    return;
  }
  if (msg.method === "Runtime.consoleAPICalled") {
    const { type, args } = msg.params;
    const text = args
      .map((a) => {
        if (a.value !== undefined) return String(a.value);
        if (a.description) return a.description;
        if (a.preview?.properties) return a.preview.properties.map((p) => `${p.name}:${p.value}`).join(", ");
        return JSON.stringify(a);
      })
      .join(" ");
    events.push({ kind: `console.${type}`, text });
  }
  if (msg.method === "Runtime.exceptionThrown") {
    const d = msg.params.exceptionDetails;
    const text =
      d.exception?.description ?? d.exception?.value ?? d.text ?? (zh ? "(无描述)" : "(no description)");
    const frame = d.stackTrace?.callFrames?.[0];
    events.push({
      kind: "EXCEPTION",
      text: `${text}${frame ? `\n  @ ${frame.url}:${frame.lineNumber + 1}:${frame.columnNumber + 1}` : ""}`,
    });
  }
  if (msg.method === "Log.entryAdded") {
    const e = msg.params.entry;
    events.push({ kind: `log.${e.level}`, text: `${e.source}: ${e.text}` });
  }
};
await new Promise((r) => (ws.onopen = r));
await send("Runtime.enable");
await send("Log.enable");

// 2. Wait for Obsidian to fully start (plugin loaded)
// 2. 等 Obsidian 完全启动（插件加载完毕）
await new Promise((r) => setTimeout(r, 12000));

// 3. Query plugin status + reproduce the disable→enable path, using try/catch to capture full stacks
// 3. 查询插件状态 + 复现 禁用→启用 路径，用 try/catch 拿完整堆栈
const probe = await send("Runtime.evaluate", {
  returnByValue: true,
  awaitPromise: true,
  expression: `(async () => {
    const out = {};
    try {
      out.enabledList = [...app.plugins.enabledPlugins];
      out.loaded = !!app.plugins.plugins['prism-log'];
    } catch (e) { out.statusError = e.stack || e.message; }
    try { await app.plugins.disablePlugin('prism-log'); out.disable = 'ok'; }
    catch (e) { out.disable = 'FAIL: ' + (e.stack || e.message); }
    try { await app.plugins.enablePlugin('prism-log'); out.enable = 'ok'; out.loadedAfter = !!app.plugins.plugins['prism-log']; }
    catch (e) { out.enable = 'FAIL: ' + (e.stack || e.message); }
    return JSON.stringify(out, null, 2);
  })()`,
});
console.log("PROBE-RESULT:", probe.result?.value ?? JSON.stringify(probe));

// 4. Listen for 8 more seconds (errors produced by the enable reproduction), then summarize
// 4. 再监听 8 秒（enable 复现产生的报错）后汇总
await new Promise((r) => setTimeout(r, 8000));
console.log(zh ? `===== 捕获到 ${events.length} 条 =====` : `===== captured ${events.length} events =====`);
for (const e of events) {
  const t = String(e.text).slice(0, 3000);
  console.log(`[${e.kind}] ${t}`);
}
ws.close();
process.exit(0);
