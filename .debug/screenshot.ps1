# Full-desktop screenshot: maximizes the Obsidian window, brings it to the foreground, waits 2s, then saves the whole primary screen to $OutPath
# Takes the first Obsidian main window (the first Obsidian process with a main window), without checking which vault it has open
# The default output path is resolved relative to this script's own directory (.screenshot.png in its parent directory), so the script embeds no absolute path
# Runtime output is English-only (developer tooling; not part of the plugin)
# 全桌面截图：把 Obsidian 窗口最大化并置前，等 2 秒后把整个主屏幕保存到 $OutPath
# 取第一个 Obsidian 主窗口（第一个带主窗口的 Obsidian 进程），不检查它打开的是哪个 vault
# 默认输出路径相对本脚本所在目录解析（上一级目录中的 .screenshot.png），因此脚本内不含任何绝对路径
# 运行时输出只有英文（开发者工具，不属于插件本体）
param([string]$OutPath = (Join-Path $PSScriptRoot "..\.screenshot.png"))
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class Win32 {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
'@
$p = Get-Process Obsidian -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if ($p) {
  [Win32]::ShowWindow($p.MainWindowHandle, 3) | Out-Null
  [Win32]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
  Start-Sleep 2
}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$bmp.Save($OutPath)
$g.Dispose()
$bmp.Dispose()
Write-Output "done -> $OutPath"
