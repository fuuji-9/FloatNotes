import AppKit
setvbuf(stdout, nil, _IONBF, 0)
func run(_ t: String, _ a: String...) { let p = Process(); p.executableURL = URL(fileURLWithPath: t); p.arguments = a; p.standardOutput = FileHandle.nullDevice; try! p.run(); p.waitUntilExit() }
func wait(_ s: Double) { RunLoop.current.run(until: Date().addingTimeInterval(s)) }
let store = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/com.fuuji9.textwidget/.widget-settings.json")
try! #"{"doc":{"notes":[{"text":"☐ Tick me","fontSize":90,"textAlign":"center","verticalAlign":"center"}]}}"#.write(to: store, atomically: true, encoding: .utf8)
run("/usr/bin/open", CommandLine.arguments[1])
wait(8)
let s = NSScreen.screens[0]
let c = CGPoint(x: s.visibleFrame.midX, y: s.frame.maxY - s.visibleFrame.midY)
func post(_ t: CGEventType) { CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: c, mouseButton: .left)!.post(tap: .cghidEventTap) }
for i in 0..<6 {
    if i > 0 { post(.mouseMoved); wait(0.5); post(.leftMouseDown); post(.leftMouseUp); wait(1.5) }
    run("/usr/sbin/screencapture", "-x", "-R\(Int(c.x) - 500),\(Int(c.y) - 160),1000,320", "/tmp/s.png")
    run("/usr/bin/sips", "-Z", "800", "-s", "format", "jpeg", "-s", "formatOptions", "60", "/tmp/s.png", "--out", "/tmp/s.jpg")
    print("SHOT b\(i) " + ((try? Data(contentsOf: URL(fileURLWithPath: "/tmp/s.jpg")))?.base64EncodedString() ?? "none"))
}
