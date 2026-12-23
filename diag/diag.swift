import AppKit
import WebKit
setvbuf(stdout, nil, _IONBF, 0)
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
func wait(_ s: Double) { RunLoop.current.run(until: Date().addingTimeInterval(s)) }
func run(_ t: String, _ a: String...) { let p = Process(); p.executableURL = URL(fileURLWithPath: t); p.arguments = a; p.standardOutput = FileHandle.nullDevice; try! p.run(); p.waitUntilExit() }
let mock = """
(()=>{let id=0;const cb={},ls={};
const base={visible:true,fontFamily:'system-ui',fontSize:90,letterSpacing:0,lineHeight:1.2,color:'#ffffff',fontWeight:'700',italic:false,textAlign:'center',verticalAlign:'center',lineAlign:'auto',padding:40,maxWidth:100,card:false,shadowColor:'#000000',shadowOpacity:.7,shadowOffsetX:3,shadowOffsetY:3,shadowBlur:10,id:'n'};
const doc=(d)=>({hidden:false,notes:[{...base,text:(d?'☑':'☐')+' Tick me\\n☐ Second item'}]});
window.toggle=(d)=>(ls['overlay-update']||[]).forEach(h=>cb[h]({event:'x',id:1,payload:doc(d)}));
window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener(){}};
window.__TAURI_INTERNALS__={transformCallback(f){cb[++id]=f;return id},async invoke(c,a){
 if(c==='plugin:event|listen'){(ls[a.event]??=[]).push(a.handler);return 1}
 if(c==='get_state')return {doc:doc(false)}}};})();
"""
final class Files: NSObject, WKURLSchemeHandler {
    func webView(_ w: WKWebView, start t: WKURLSchemeTask) {
        let u = t.request.url!
        let path = "diag/\(u.host!)\(u.path)"
        let type = path.hasSuffix(".js") ? "text/javascript" : path.hasSuffix(".css") ? "text/css" : "text/html"
        let data = FileManager.default.contents(atPath: path)
        t.didReceive(HTTPURLResponse(url: u, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Access-Control-Allow-Origin": "*"])!)
        t.didReceive(data ?? Data()); t.didFinish()
    }
    func webView(_ w: WKWebView, stop t: WKURLSchemeTask) {}
}
let files = Files()
let screen = NSScreen.screens[0]
for v in ["a", "b"] {
    let w = NSWindow(contentRect: screen.visibleFrame, styleMask: .borderless, backing: .buffered, defer: false)
    w.isOpaque = false; w.backgroundColor = .clear; w.hasShadow = false; w.isReleasedWhenClosed = false
    w.level = NSWindow.Level(Int(CGWindowLevelForKey(.desktopIconWindow)) + 1)
    let c = WKWebViewConfiguration()
    c.userContentController.addUserScript(WKUserScript(source: mock, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    c.setURLSchemeHandler(files, forURLScheme: "app")
    let web = WKWebView(frame: NSRect(origin: .zero, size: screen.visibleFrame.size), configuration: c)
    web.setValue(false, forKey: "drawsBackground")
    w.contentView = web
    w.orderFrontRegardless()
    web.load(URLRequest(url: URL(string: "app://\(v)/index.html")!))
    wait(6)
    web.evaluateJavaScript("document.querySelectorAll('.task').length") { r, e in print("tasks \(v) \(r ?? "-") \(e.map { "\($0)" } ?? "")") }
    wait(0.3)
    for i in 0..<6 {
        if i > 0 { web.evaluateJavaScript("toggle(\(i % 2 == 1))") { _, e in if let e { print("js \(e)") } }; wait(1.2) }
        let m = CGPoint(x: screen.visibleFrame.midX, y: screen.frame.maxY - screen.visibleFrame.midY)
        run("/usr/sbin/screencapture", "-x", "-R\(Int(m.x) - 500),\(Int(m.y) - 160),1000,320", "/tmp/s.png")
        run("/usr/bin/sips", "-Z", "800", "-s", "format", "jpeg", "-s", "formatOptions", "60", "/tmp/s.png", "--out", "/tmp/s.jpg")
        print("SHOT \(v)\(i) " + ((try? Data(contentsOf: URL(fileURLWithPath: "/tmp/s.jpg")))?.base64EncodedString() ?? "none"))
    }
    w.close()
}
exit(0)
