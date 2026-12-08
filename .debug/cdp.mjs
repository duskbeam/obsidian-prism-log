// Minimal CDP client: node cdp.mjs "<JS expression>" — runs JS in the Obsidian main window and prints the result.
// Connects to the local debugging port that Obsidian exposes when started with --remote-debugging-port=8123 (http://127.0.0.1:8123)
// and acts on the first Obsidian window it finds there, without checking which vault that window has open.
// Each CDP request has a 30s timeout (override with PL_CDP_TIMEOUT_MS). A disconnect latch keeps the first cause and makes every later
// send() fail at once; onclose/onerror reject all pending requests, so no pending request can hang forever. Failure paths exit non-zero.
// One-shot tool: each run is a single short-lived process that spawns nothing and takes no lock; Ctrl+C simply ends it.
// Runtime output language: English by default, Chinese when PL_LANG/LANG starts with "zh"
// CDP 最小客户端：node cdp.mjs "<JS 表达式>" —— 在 Obsidian 主窗口执行 JS 并打印结果
// 连接 Obsidian 以 --remote-debugging-port=8123 启动时暴露的本机调试端口（http://127.0.0.1:8123），
// 并操作端口上找到的第一个 Obsidian 窗口，不检查该窗口打开的是哪个 vault
// 每个 CDP 请求 30s 超时（可用 PL_CDP_TIMEOUT_MS 覆盖）。断连闩保留首因，并让之后的每个 send() 立即失败；
// onclose/onerror 会拒绝所有 pending 请求，因此不会有 pending 请求永久挂起。失败路径非零退出。
// 单发工具：每次运行都是一个短命的单进程，不派生子进程、不加锁；Ctrl+C 直接结束它
// 运行时输出语言：默认英文，PL_LANG/LANG 以 zh 开头时用中文
const zh = (process.env.PL_LANG ?? process.env.LANG ?? "").toLowerCase().startsWith("zh");
const CDP_TIMEOUT_MS = Number(process.env.PL_CDP_TIMEOUT_MS) > 0
  ? Number(process.env.PL_CDP_TIMEOUT_MS)
  : 30000;
const list = await (await fetch("http://127.0.0.1:8123/json/list")).json();
const page = list.find((t) => t.type === "page" && t.url.startsWith("app://obsidian.md"));
if (!page) {
  console.error(
    zh ? "未找到 Obsidian 页面 target：" : "Obsidian page target not found:",
    list.map((t) => `${t.type}:${t.url}`),
  );
  process.exit(1);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
// Maps a message id to { resolve, reject } (each wrapped to also clear the pending timer)
// mid → { resolve, reject }（resolve/reject 已包清定时器）
const pending = new Map();
// First cause of the disconnect latch: once set, subsequent send calls fail immediately instead of waiting for the timeout
// 断连闩首因：置位后后续 send 立即失败，不再等超时
let disconnectCause = null;
function latch(cause) {
  if (!disconnectCause) disconnectCause = cause;
}
function flushPending() {
  for (const { reject } of pending.values()) {
    reject(new Error(zh ? `CDP 连接已断开（首因: ${disconnectCause}）` : `CDP connection closed (first cause: ${disconnectCause})`));
  }
  pending.clear();
}
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    if (disconnectCause) {
      reject(new Error(zh ? `CDP 已断连（首因: ${disconnectCause}），不再发送 ${method}` : `CDP disconnected (first cause: ${disconnectCause}); not sending ${method}`));
      return;
    }
    const mid = ++id;
    const timer = setTimeout(() => {
      pending.delete(mid);
      latch(zh ? `请求超时: ${method}` : `request timeout: ${method}`);
      /* Already disconnected */
      /* 已断开 */
      try { ws.close(); } catch { }
      reject(new Error(zh ? `CDP 超时(${CDP_TIMEOUT_MS}ms): ${method}` : `CDP timeout (${CDP_TIMEOUT_MS}ms): ${method}`));
    }, CDP_TIMEOUT_MS);
    pending.set(mid, {
      resolve: (v) => { clearTimeout(timer); resolve(v); },
      reject: (e) => { clearTimeout(timer); reject(e); },
    });
    try {
      ws.send(JSON.stringify({ id: mid, method, params }));
    } catch (e) {
      pending.delete(mid);
      clearTimeout(timer);
      latch(zh ? `发送失败: ${e?.message ?? e}` : `send failed: ${e?.message ?? e}`);
      reject(new Error(zh ? `CDP 发送失败: ${method}（${e?.message ?? e}）` : `CDP send failed: ${method} (${e?.message ?? e})`));
    }
  });
}
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  }
};
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = (ev) => {
    latch(ev?.message ? (zh ? `WebSocket 错误: ${ev.message}` : `WebSocket error: ${ev.message}`) : (zh ? "WebSocket 错误" : "WebSocket error"));
    flushPending();
    reject(new Error(zh ? `CDP 连接失败: ${disconnectCause}` : `CDP connection failed: ${disconnectCause}`));
  };
});
ws.onclose = () => { latch(zh ? "连接被关闭" : "connection closed"); flushPending(); };
const expr = process.argv[2] ?? "1+1";
let res;
try {
  res = await send("Runtime.evaluate", {
    expression: expr,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
  });
} catch (e) {
  console.error(zh ? "请求失败:" : "Request failed:", e.message);
  process.exit(1);
}
if (res.exceptionDetails) {
  console.error("EXCEPTION:", JSON.stringify(res.exceptionDetails, null, 2));
  // A page exception = failure, exit with a non-zero code
  // 页面异常 = 失败，非零退出
  process.exit(1);
}
console.log(JSON.stringify(res.result.value, null, 2));
ws.close();
process.exit(0);
