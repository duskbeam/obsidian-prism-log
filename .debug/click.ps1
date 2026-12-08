param([int]$X = 0, [int]$Y = 0, [string]$Type = "")
# Desktop click: moves the mouse to screen coordinates (X, Y), brings the window under that point to the foreground, left-clicks once, then sends $Type as keystrokes when given (SendKeys syntax)
# Runtime output is English-only (developer tooling; not part of the plugin)
# 桌面点击：把鼠标移到屏幕坐标 (X, Y)，将该点所在的窗口置前并左键单击一次；给了 $Type 时再把它作为按键发送（SendKeys 语法）
# 运行时输出只有英文（开发者工具，不属于插件本体）
Add-Type @'
using System;
using System.Runtime.InteropServices;
public struct NativePoint { public int X; public int Y; }
public class Win32Click2 {
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(NativePoint p);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint cButtons, UIntPtr dwExtraInfo);
}
'@
Add-Type -AssemblyName System.Windows.Forms

[Win32Click2]::SetCursorPos($X, $Y) | Out-Null
Start-Sleep -Milliseconds 200
$pt = New-Object NativePoint
$pt.X = $X; $pt.Y = $Y
$hwnd = [Win32Click2]::WindowFromPoint($pt)
[Win32Click2]::SetForegroundWindow($hwnd) | Out-Null
Start-Sleep -Milliseconds 300
[Win32Click2]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
[Win32Click2]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
Start-Sleep -Milliseconds 200
if ($Type -ne "") {
  [System.Windows.Forms.SendKeys]::SendWait($Type)
}
Write-Output "clicked $X,$Y hwnd=$hwnd typed='$Type'"
