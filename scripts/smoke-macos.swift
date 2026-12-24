// Launches a built Float Notes.app and checks the overlay really behaves on macOS.
// Usage: swift scripts/smoke-macos.swift "path/to/Float Notes.app" [screenshot folder]
import AppKit

let appPath = CommandLine.arguments[1]
let shots = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : nil
let bundleId = "com.fuuji9.textwidget"

struct Win { let layer: Int; let bounds: CGRect }

func run(_ tool: String, _ args: String...) {
    let p = Process()
    p.executableURL = URL(fileURLWithPath: tool)
    p.arguments = args
    try! p.run()
    p.waitUntilExit()
}

func app() -> NSRunningApplication? {
    NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).first
}

func windows() -> [Win] {
    guard let pid = app()?.processIdentifier else { return [] }
    let all = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] ?? []
    return all.filter { $0[kCGWindowOwnerPID as String] as? Int32 == pid }.map {
        Win(layer: $0[kCGWindowLayer as String] as! Int,
            bounds: CGRect(dictionaryRepresentation: $0[kCGWindowBounds as String] as! CFDictionary)!)
    }
}

func waitFor<T>(_ what: String, _ find: () -> T?) -> T {
    for _ in 0..<60 {
        if let found = find() { return found }
        RunLoop.current.run(until: Date().addingTimeInterval(0.5))
    }
    fail("timed out waiting for \(what); windows: \(windows())")
}

func fail(_ message: String) -> Never {
    print("::error::\(message)")
    app()?.terminate()
    exit(1)
}

func check(_ ok: Bool, _ what: String) {
    if !ok { fail("failed: \(what)") }
    print("ok: \(what)")
}

func screenshot(_ name: String) {
    guard let shots else { return }
    RunLoop.current.run(until: Date().addingTimeInterval(2))
    run("/usr/sbin/screencapture", "-x", "\(shots)/\(name).png")
}

let noteLevel = Int(CGWindowLevelForKey(.desktopIconWindow)) + 1

// A first launch opens the editor too, so start as someone who already has a note.
let store = FileManager.default.homeDirectoryForCurrentUser
    .appendingPathComponent("Library/Application Support/\(bundleId)/.widget-settings.json")
if !FileManager.default.fileExists(atPath: store.path) {
    try! FileManager.default.createDirectory(at: store.deletingLastPathComponent(), withIntermediateDirectories: true)
    try! #"{"doc":{"notes":[{"text":"☐ Tick me","fontSize":90,"textAlign":"center","verticalAlign":"center"}]}}"#.write(to: store, atomically: true, encoding: .utf8)
}

run("/usr/bin/open", appPath)
let note = waitFor("the note") { windows().first { $0.layer == noteLevel } }
check(true, "the note sits just above the desktop icons")

// Window bounds count down from the top of the primary screen, AppKit's up from the bottom.
let screen = NSScreen.screens[0]
let work = screen.visibleFrame
let expected = CGRect(x: work.minX, y: screen.frame.maxY - work.maxY, width: work.width, height: work.height)
check(note.bounds == expected, "the note fills the work area: \(note.bounds) vs \(expected)")
check(app()!.activationPolicy == .accessory, "no Dock icon")
check(!app()!.isActive, "the note did not take focus")
screenshot("note")

// The one to-do item is in the middle of the screen.
func mouse(_ type: CGEventType, _ at: CGPoint, then pause: Double) {
    CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: at, mouseButton: .left)!.post(tap: .cghidEventTap)
    RunLoop.current.run(until: Date().addingTimeInterval(pause))
}
func click(_ at: CGPoint) {
    // Glide in like a hand would. After a single jump, macOS can still send the
    // click to the window that was under the pointer before.
    for left in stride(from: 100.0, through: 0, by: -5) {
        mouse(.mouseMoved, CGPoint(x: at.x, y: at.y + left), then: 0.015)
    }
    mouse(.leftMouseDown, at, then: 0.05)
    mouse(.leftMouseUp, at, then: 0.05)
}
func text() -> String { (try? String(contentsOf: store, encoding: .utf8)) ?? "" }

let item = CGPoint(x: note.bounds.midX, y: note.bounds.midY)
let beside = CGPoint(x: item.x, y: item.y + 250)
if text().contains("☐ Tick me") {
    // The page may still be loading, so try more than once. A click only ever
    // lands while the box is empty, so it can't untick it again.
    _ = waitFor("a click on the desktop to tick the item") { () -> Bool? in
        if text().contains("☑ Tick me") { return true }
        click(item)
        RunLoop.current.run(until: Date().addingTimeInterval(1))
        return text().contains("☑ Tick me") ? true : nil
    }
    check(true, "a click on the desktop ticks a to-do item")
    screenshot("ticked")
    // Finder owns the desktop, so it comes to the front when a click reaches it.
    click(beside)
    _ = waitFor("a click beside the item to reach the desktop") {
        NSWorkspace.shared.frontmostApplication?.bundleIdentifier == "com.apple.finder" ? true : nil
    }
    check(text().contains("☑ Tick me"), "a click beside the item goes to the desktop")
}

run("/usr/bin/open", appPath)
_ = waitFor("settings after opening the app again") { windows().first { $0.layer == 0 && $0.bounds.width > 300 } }
check(windows().filter { $0.layer == noteLevel }.count == 1, "opening the app again shows settings, not a second note")
check(app()!.activationPolicy == .accessory, "still no Dock icon with settings open")
screenshot("settings")

app()!.hide()
RunLoop.current.run(until: Date().addingTimeInterval(1))
check(windows().contains { $0.layer == noteLevel }, "the note survives Cmd+H")
app()!.terminate()
