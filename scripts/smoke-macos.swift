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

// The one to-do item is in the middle of the screen. AppKit says which window a
// click would go to, leaving out those that ignore the mouse.
func takesClicks(_ at: CGPoint) -> Bool {
    let number = NSWindow.windowNumber(at: NSPoint(x: at.x, y: screen.frame.maxY - at.y), belowWindowWithWindowNumber: 0)
    let info = CGWindowListCopyWindowInfo(.optionIncludingWindow, CGWindowID(number)) as? [[String: Any]]
    return info?.first?[kCGWindowOwnerPID as String] as? Int32 == app()?.processIdentifier
}
func mouse(_ type: CGEventType, _ at: CGPoint) {
    CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: at, mouseButton: .left)!.post(tap: .cghidEventTap)
}
func text() -> String { (try? String(contentsOf: store, encoding: .utf8)) ?? "" }

let item = CGPoint(x: note.bounds.midX, y: note.bounds.midY)
let empty = CGPoint(x: note.bounds.midX, y: note.bounds.midY + 250)
if text().contains("☐ Tick me") {
    mouse(.mouseMoved, empty)
    RunLoop.current.run(until: Date().addingTimeInterval(1))
    check(!takesClicks(empty), "clicks beside the list go to the desktop")
    mouse(.mouseMoved, item)
    _ = waitFor("the item to take clicks") { takesClicks(item) ? true : nil }
    mouse(.leftMouseDown, item)
    mouse(.leftMouseUp, item)
    _ = waitFor("the item to be ticked") { text().contains("☑ Tick me") ? true : nil }
    check(true, "one click on the desktop ticks a to-do item")
    print("info: active after the click: \(app()!.isActive)")
    screenshot("ticked")
    mouse(.mouseMoved, empty)
    _ = waitFor("the desktop to get its clicks back") { takesClicks(empty) ? nil : true }
    check(true, "clicks go to the desktop again")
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
