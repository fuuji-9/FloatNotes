import AppKit
setvbuf(stdout, nil, _IONBF, 0)
func run(_ t: String, _ a: String...) { let p = Process(); p.executableURL = URL(fileURLWithPath: t); p.arguments = a; try! p.run(); p.waitUntilExit() }
func wait(_ s: Double) { RunLoop.current.run(until: Date().addingTimeInterval(s)) }
func shot(_ n: String) {
    run("/usr/sbin/screencapture", "-x", "/tmp/s.png")
    run("/usr/bin/sips", "-Z", "900", "-s", "format", "jpeg", "-s", "formatOptions", "50", "/tmp/s.png", "--out", "/tmp/s.jpg")
    print("SHOT \(n) " + ((try? Data(contentsOf: URL(fileURLWithPath: "/tmp/s.jpg")))?.base64EncodedString() ?? "none"))
}
let id = "com.fuuji9.textwidget"
let store = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/\(id)/.widget-settings.json")
try! FileManager.default.createDirectory(at: store.deletingLastPathComponent(), withIntermediateDirectories: true)
try! #"{"doc":{"notes":[{"text":"☐ Tick me","fontSize":90,"textAlign":"center","verticalAlign":"center"}]}}"#.write(to: store, atomically: true, encoding: .utf8)
FileManager.default.createFile(atPath: "/tmp/app.log", contents: nil)
run("/usr/bin/open", "--stderr", "/tmp/app.log", CommandLine.arguments[1])
wait(8)
let screen = NSScreen.screens[0]
print("screen \(screen.frame) work \(screen.visibleFrame) scale \(screen.backingScaleFactor) canPost \(CGPreflightPostEventAccess())")
let c = CGPoint(x: screen.visibleFrame.midX, y: screen.frame.maxY - screen.visibleFrame.midY)
let pid = NSRunningApplication.runningApplications(withBundleIdentifier: id).first!.processIdentifier
func post(_ t: CGEventType, _ p: CGPoint) { CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: .left)!.post(tap: .cghidEventTap) }
func at(_ p: CGPoint) -> String {
    let n = NSWindow.windowNumber(at: NSPoint(x: p.x, y: screen.frame.maxY - p.y), belowWindowWithWindowNumber: 0)
    let i = (CGWindowListCopyWindowInfo(.optionIncludingWindow, CGWindowID(n)) as? [[String: Any]])?.first
    return "\(n) \(i?[kCGWindowOwnerName as String] ?? "-") layer \(i?[kCGWindowLayer as String] ?? "-")"
}
func state(_ what: String) {
    wait(1)
    print("== \(what): pointer \(CGEvent(source: nil)!.location) pid \(pid)")
    for dx in stride(from: -240.0, through: 240, by: 60) { print("  dx \(dx): \(at(CGPoint(x: c.x + dx, y: c.y)))") }
    print("  text \((try? String(contentsOf: store, encoding: .utf8))?.prefix(120) ?? "")")
}
state("start"); shot("start")
post(.mouseMoved, c); state("posted move")
CGWarpMouseCursorPosition(c); state("warped")
post(.leftMouseDown, c); post(.leftMouseUp, c); state("posted click"); shot("clicked")
let box = CGPoint(x: c.x - 205, y: c.y)
CGWarpMouseCursorPosition(box); post(.mouseMoved, box); state("over box")
post(.leftMouseDown, box); post(.leftMouseUp, box); state("clicked box"); shot("box")
print("active \(NSRunningApplication(processIdentifier: pid)!.isActive) front \(NSWorkspace.shared.frontmostApplication?.localizedName ?? "-")")
for w in CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID) as! [[String: Any]] { print("win \(w[kCGWindowOwnerName as String] ?? "") \(w[kCGWindowNumber as String] ?? "") \(w[kCGWindowLayer as String] ?? "") \((w[kCGWindowBounds as String] as? [String: Any]) ?? [:])") }
print(try! String(contentsOfFile: "/tmp/app.log", encoding: .utf8))
