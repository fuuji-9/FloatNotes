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
    [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr window, System.Text.StringBuilder name, int size);
    [DllImport("user32.dll")] static extern int GetWindowLongW(IntPtr window, int index);
    [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr parent);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint which);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, int[] rect);
    static string Describe(IntPtr window) {
        uint pid;
        GetWindowThreadProcessId(window, out pid);
        var name = new System.Text.StringBuilder(100);
        GetClassNameW(window, name, 100);
        var r = new int[4];
        GetWindowRect(window, r);
        return string.Format("{0} pid {1} style {2:X} at {3}", name, pid, GetWindowLongW(window, -20), string.Join(",", r));
    }
    // What is on screen, front to back, for working out a failure.
    public static void Dump(int x, int y) {
        var hit = WindowFromPoint(new Point { X = x, Y = y });
        Console.WriteLine("at " + x + "," + y + ": " + Describe(hit) + " in " + Describe(GetAncestor(hit, 2)));
        for (var w = GetTopWindow(IntPtr.Zero); w != IntPtr.Zero; w = GetWindow(w, 2))
            if (IsWindowVisible(w)) Console.WriteLine("  " + Describe(w));
    }
    // The process a click here would go to.
    public static uint Owner(int x, int y) {
        uint pid;
        GetWindowThreadProcessId(GetAncestor(WindowFromPoint(new Point { X = x, Y = y }), 2), out pid);
        return pid;
    }
}
"@
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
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
'{"doc":{"notes":[{"text":"\u2610 Tick me","fontSize":90,"textAlign":"left","verticalAlign":"flex-start"}]}}' |
    Set-Content $store -Encoding ascii
$ticked = [string][char]0x2611 + " Tick me"

(New-Object -ComObject Shell.Application).MinimizeAll()
# Sharing this console keeps the debug build from opening one over the desktop.
# A debug build loads its pages from the dev server's address.
$server = Start-Process node -ArgumentList "node_modules/vite/bin/vite.js", "preview", "--port", "1420" -PassThru -NoNewWindow
Start-Sleep 3
$app = Start-Process src-tauri/target/debug/float-notes.exe -PassThru -NoNewWindow
try {
    $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    # In the top left corner, clear of any dialog the machine itself is showing.
    $x = $area.X + 80
    $y = $area.Y + 80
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

    # Ctrl+Alt+P, where 2 means letting go.
    foreach ($key in 0x11, 0x12, 0x50) { [Mouse]::keybd_event($key, 0, 0, [UIntPtr]::Zero) }
    foreach ($key in 0x50, 0x12, 0x11) { [Mouse]::keybd_event($key, 0, 2, [UIntPtr]::Zero) }
    [Mouse]::SetCursorPos($x, $beside) | Out-Null
    Wait-For "the shortcut brings the notes to the front" { [Mouse]::Owner($x, $beside) -eq $app.Id }
    [Mouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    [Mouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    Wait-For "a click beside them puts them back" { [Mouse]::Owner($x, $beside) -ne $app.Id }
} catch {
    Write-Host "app $($app.Id) running: $(-not $app.HasExited)"
    [Mouse]::Dump($x, $y)
    Get-Content $store -Raw -Encoding utf8 | Write-Host
    throw
} finally {
    New-Item -ItemType Directory -Force shots | Out-Null
    $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $shot = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
    [System.Drawing.Graphics]::FromImage($shot).CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
    $shot.Save("$PWD/shots/desktop.png")
    Stop-Process $app, $server -ErrorAction SilentlyContinue
}
