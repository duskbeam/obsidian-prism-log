param([string]$Keys = "^+i")
# Maximizes the Obsidian window, brings it to the foreground and sends it keystrokes (default ^+i = Ctrl+Shift+I, which opens the developer tools); $Keys follows SendKeys syntax
# Takes the first Obsidian main window (the first Obsidian process with a main window), without checking which vault it has open
# Runtime output is English-only (developer tooling; not part of the plugin)
# 把 Obsidian 窗口最大化、置前并向它发送按键（默认 ^+i = Ctrl+Shift+I，即打开开发者工具）；$Keys 使用 SendKeys 语法
# 取第一个 Obsidian 主窗口（第一个带主窗口的 Obsidian 进程），不检查它打开的是哪个 vault
# 运行时输出只有英文（开发者工具，不属于插件本体）
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class Win32Key {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
'@
Add-Type -AssemblyName System.Windows.Forms
$p = Get-Process Obsidian -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if ($p) {
  [Win32Key]::ShowWindow($p.MainWindowHandle, 3) | Out-Null
  [Win32Key]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
  Start-Sleep 1
  [System.Windows.Forms.SendKeys]::SendWait($Keys)
  Write-Output "sent $Keys"
} else {
  Write-Output "no obsidian window"
}
