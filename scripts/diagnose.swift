import AppKit
setvbuf(stdout, nil, _IONBF, 0)
func run(_ t: String, _ a: String...) { let p = Process(); p.executableURL = URL(fileURLWithPath: t); p.arguments = a; p.standardOutput = FileHandle.nullDevice; try! p.run(); p.waitUntilExit() }
func wait(_ s: Double) { RunLoop.current.run(until: Date().addingTimeInterval(s)) }
let store = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/com.fuuji9.textwidget/.widget-settings.json")
try! FileManager.default.createDirectory(at: store.deletingLastPathComponent(), withIntermediateDirectories: true)
try! #"{"doc":{"notes":[{"text":"☐ Tick me","fontSize":90,"textAlign":"center","verticalAlign":"center"}]}}"#.write(to: store, atomically: true, encoding: .utf8)
run("/usr/bin/open", CommandLine.arguments[1])
wait(8)
let s = NSScreen.screens[0]
let c = CGPoint(x: s.visibleFrame.midX, y: s.frame.maxY - s.visibleFrame.midY)
func post(_ t: CGEventType, _ p: CGPoint) { CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: .left)!.post(tap: .cghidEventTap) }
func ticked() -> Bool { ((try? String(contentsOf: store, encoding: .utf8)) ?? "").contains("☑ Tick me") }
let beside = CGPoint(x: c.x, y: c.y + 250)
func front() -> String { NSWorkspace.shared.frontmostApplication?.localizedName ?? "-" }
for way in ["jump", "glide", "jump-then-nudge", "glide-quick"] {
    for n in 0..<5 {
        post(.mouseMoved, beside); wait(0.5); post(.leftMouseDown, beside); post(.leftMouseUp, beside); wait(1)
        let before = ticked(), was = front()
        switch way {
        case "jump": post(.mouseMoved, c); wait(0.5)
        case "jump-then-nudge": post(.mouseMoved, c); wait(0.3); post(.mouseMoved, CGPoint(x: c.x + 2, y: c.y)); wait(0.1)
        default:
            // A hand moving to the item: 250 px in about a third of a second.
            for k in 1...30 { post(.mouseMoved, CGPoint(x: c.x, y: beside.y - 250 * Double(k) / 30)); wait(0.011) }
            wait(way == "glide" ? 0.2 : 0.03)
        }
        post(.leftMouseDown, c); wait(0.06); post(.leftMouseUp, c); wait(1.2)
        print("RESULT \(way) \(n): \(before != ticked() ? "worked" : "MISSED") front before \(was), after \(front())")
    }
}
