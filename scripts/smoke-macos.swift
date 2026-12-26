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

/// Every menu bar icon by window number. Since macOS 26 they belong to the system
/// instead of the app, so ours is the one that appears when the app starts.
func menuBarIcons() -> [Int: CGRect] {
    let all = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as? [[String: Any]] ?? []
    let level = Int(CGWindowLevelForKey(.statusWindow))
    var icons: [Int: CGRect] = [:]
    for window in all where window[kCGWindowLayer as String] as? Int == level {
        let bounds = CGRect(dictionaryRepresentation: window[kCGWindowBounds as String] as! CFDictionary)!
        if bounds.width < 100 { icons[window[kCGWindowNumber as String] as! Int] = bounds }
    }
    return icons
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
    let front = NSWorkspace.shared.frontmostApplication?.bundleIdentifier ?? "none"
    fail("timed out waiting for \(what); front app: \(front); windows: \(windows())")
}

func fail(_ message: String) -> Never {
    print("::error::\(message)")
    screenshot("failed")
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

let othersIcons = Set(menuBarIcons().keys)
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

func type(_ text: String, key: CGKeyCode = 0) {
    for down in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: down)!
        if !text.isEmpty {
            let units = Array(text.utf16)
            event.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
        }
        event.flags = []
        event.post(tap: .cghidEventTap)
        RunLoop.current.run(until: Date().addingTimeInterval(0.05))
    }
}

// The panel under the menu bar icon.
let icon = waitFor("the menu bar icon") { menuBarIcons().first { !othersIcons.contains($0.key) }?.value }
print("menu bar icon: \(icon), all: \(menuBarIcons())")
let panelLevel = Int(CGWindowLevelForKey(.popUpMenuWindow))
func panel() -> Win? { windows().first { $0.layer == panelLevel } }
func clickIcon() { click(CGPoint(x: icon.midX, y: icon.midY)) }
clickIcon()
_ = waitFor("the panel to open") { panel() }
RunLoop.current.run(until: Date().addingTimeInterval(2))
let open = panel()!.bounds
check(open.minY >= icon.maxY && open.minY < icon.maxY + 40 && open.maxX <= screen.frame.maxX, "the panel hangs from the icon: \(open) under \(icon)")
for character in "Typed here" { type(String(character)) }
screenshot("panel")
type("", key: 36)
_ = waitFor("Enter to add the to-do") { text().contains("☐ Typed here") ? true : nil }
check(true, "typing in the panel and pressing Enter adds a to-do")
if text().contains("☑ Tick me") {
    click(CGPoint(x: open.minX + 90, y: open.minY + 70))
    _ = waitFor("the ticked to-do to be cleared") { text().contains("Tick me") ? nil : true }
    check(text().contains("☐ Typed here"), "clearing removes only what is ticked")
    screenshot("cleared")
}
type("", key: 53)
_ = waitFor("Escape to close the panel") { panel() == nil ? true : nil }
_ = waitFor("the app in front to get the keyboard back") { app()!.isActive ? nil : true }
check(windows().contains { $0.layer == noteLevel }, "Escape closes the panel and leaves the note")
clickIcon()
_ = waitFor("the panel to open again") { panel() }
RunLoop.current.run(until: Date().addingTimeInterval(1))
clickIcon()
_ = waitFor("a second click on the icon to close the panel") { panel() == nil ? true : nil }
check(true, "clicking the icon opens and closes the panel")

// The shortcuts that work in any app, pressed like a hand would: Control and Option
// go down first and come up last. Flags on the letter alone stay held afterwards.
func shortcut(_ key: CGKeyCode) {
    let control: CGEventFlags = .maskControl, both: CGEventFlags = [.maskControl, .maskAlternate]
    let steps: [(CGKeyCode, Bool, CGEventFlags)] = [
        (59, true, control), (58, true, both), (key, true, both), (key, false, both), (58, false, control), (59, false, []),
    ]
    for (code, down, flags) in steps {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)!
        event.flags = flags
        event.post(tap: .cghidEventTap)
        RunLoop.current.run(until: Date().addingTimeInterval(0.05))
    }
}
shortcut(17)
_ = waitFor("Control+Option+T to open the panel") { panel() }
RunLoop.current.run(until: Date().addingTimeInterval(1))
for character in "By key" { type(String(character)) }
type("", key: 36)
_ = waitFor("a to-do added without the mouse") { text().contains("☐ By key") ? true : nil }
type("", key: 53)
_ = waitFor("Escape to close the panel again") { panel() == nil ? true : nil }
check(true, "a shortcut opens the panel from any app")

// The preview in the editor should show the same picture as the desktop around it.
let pictures = URL(fileURLWithPath: "/System/Library/Desktop Pictures")
let picture = (try? FileManager.default.contentsOfDirectory(at: pictures, includingPropertiesForKeys: nil))?
    .first { $0.pathExtension == "heic" }
print("wallpaper: \(picture?.path ?? "none")")
if let picture { try? NSWorkspace.shared.setDesktopImageURL(picture, for: screen) }
run("/usr/bin/open", appPath)
_ = waitFor("settings after opening the app again") { windows().first { $0.layer == 0 && $0.bounds.width > 300 } }
check(windows().filter { $0.layer == noteLevel }.count == 1, "opening the app again shows settings, not a second note")
check(app()!.activationPolicy == .accessory, "still no Dock icon with settings open")
RunLoop.current.run(until: Date().addingTimeInterval(4))
screenshot("settings")

app()!.hide()
RunLoop.current.run(until: Date().addingTimeInterval(1))
check(windows().contains { $0.layer == noteLevel }, "the note survives Cmd+H")
app()!.terminate()
