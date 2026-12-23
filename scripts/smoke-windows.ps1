# Launches the debug build and checks that a to-do item on the desktop can be
# ticked with one click, while clicks beside it still reach the desktop.
# Run "npm run build" and "cargo build" first. Meant for CI: it replaces the
# saved notes of whoever runs it.
$ErrorActionPreference = "Stop"
if (-not $env:CI) { throw "This replaces your saved notes, so it only runs in CI." }

Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class Mouse {
    [StructLayout(LayoutKind.Sequential)] public struct Point { public int X, Y; }
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    // The process a click here would go to.
    public static uint Owner(int x, int y) {
        uint pid;
        GetWindowThreadProcessId(GetAncestor(WindowFromPoint(new Point { X = x, Y = y }), 2), out pid);
        return pid;
    }
}
"@
Add-Type -AssemblyName System.Windows.Forms
[Mouse]::SetProcessDPIAware() | Out-Null

function Wait-For($what, [scriptblock]$test) {
    foreach ($i in 1..80) {
        if (& $test) { Write-Host "ok: $what"; return }
        Start-Sleep -Milliseconds 500
    }
    throw "timed out waiting for: $what"
}

$store = "$env:APPDATA\com.fuuji9.textwidget\.widget-settings.json"
New-Item -ItemType Directory -Force (Split-Path $store) | Out-Null
'{"doc":{"notes":[{"text":"\u2610 Tick me","fontSize":90,"textAlign":"center","verticalAlign":"center"}]}}' |
    Set-Content $store -Encoding ascii
$ticked = [string][char]0x2611 + " Tick me"

(New-Object -ComObject Shell.Application).MinimizeAll()
# A debug build loads its pages from the dev server's address.
$server = Start-Process node -ArgumentList "node_modules/vite/bin/vite.js", "preview", "--port", "1420" -PassThru -NoNewWindow
Start-Sleep 3
$app = Start-Process src-tauri/target/debug/float-notes.exe -PassThru
try {
    $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $x = [int]($area.X + $area.Width / 2)
    $y = [int]($area.Y + $area.Height / 2)
    $beside = $y + 200

    [Mouse]::SetCursorPos($x, $y) | Out-Null
    Wait-For "the item takes clicks" { [Mouse]::Owner($x, $y) -eq $app.Id }
    [Mouse]::SetCursorPos($x, $beside) | Out-Null
    Wait-For "clicks beside the item go to the desktop" { [Mouse]::Owner($x, $beside) -ne $app.Id }

    [Mouse]::SetCursorPos($x, $y) | Out-Null
    Wait-For "the item takes clicks again" { [Mouse]::Owner($x, $y) -eq $app.Id }
    $before = [Mouse]::GetForegroundWindow()
    [Mouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    [Mouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    Wait-For "one click ticks the item" { (Get-Content $store -Raw -Encoding utf8).Contains($ticked) }
    if ([Mouse]::GetForegroundWindow() -ne $before) { throw "the click took focus from another window" }
    Write-Host "ok: the click did not take focus"
} finally {
    Stop-Process $app, $server -ErrorAction SilentlyContinue
}
