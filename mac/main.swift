// Sverka for Mac: a floating panel that stays on top of other windows (including a
// full-screen call) and does not take focus from the app the call is running in.
// Inside the panel is the same interface as in the browser (ui/native.html). For now it runs on mock data.
//
//   Sverka                      interface from Contents/Resources/ui
//   Sverka --ui <folder>        interface from the given folder (handy during development)
//   Sverka --material vibrancy  regular translucent material instead of macOS 26 glass

import Cocoa
import WebKit

/// A panel you can select and click in, but which never becomes the main window.
final class FloatingPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { false }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private var panel: FloatingPanel!
    private var webView: WKWebView!
    private var statusItem: NSStatusItem!
    private var onTopItem: NSMenuItem!
    private var showItem: NSMenuItem!

    private func argument(_ name: String) -> String? {
        let args = CommandLine.arguments
        guard let i = args.firstIndex(of: "--\(name)"), i + 1 < args.count else { return nil }
        return args[i + 1]
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        makePanel()
        makeStatusItem()
        makeMainMenu()
        loadInterface()
        panel.orderFrontRegardless()
    }

    // MARK: Window

    private func makePanel() {
        let visible = (NSScreen.main ?? NSScreen.screens[0]).visibleFrame
        let size = NSSize(width: 400, height: min(780, visible.height - 40))
        let frame = NSRect(x: visible.maxX - size.width - 20, y: visible.maxY - size.height - 20, width: size.width, height: size.height)

        panel = FloatingPanel(
            contentRect: frame,
            styleMask: [.titled, .closable, .resizable, .fullSizeContentView, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.title = "Sverka"
        panel.titleVisibility = .hidden
        panel.titlebarAppearsTransparent = true
        panel.isFloatingPanel = true
        panel.level = .floating
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true
        // On all Spaces and on top of full-screen apps.
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.minSize = NSSize(width: 340, height: 420)
        panel.isReleasedWhenClosed = false
        panel.delegate = self
        panel.standardWindowButton(.miniaturizeButton)?.isHidden = true
        panel.standardWindowButton(.zoomButton)?.isHidden = true

        let configuration = WKWebViewConfiguration()
        webView = WKWebView(frame: .zero, configuration: configuration)
        // The page is transparent: the window material is drawn by the system, not by the web page.
        webView.setValue(false, forKey: "drawsBackground")
        webView.allowsBackForwardNavigationGestures = false

        if #available(macOS 26.0, *), argument("material") != "vibrancy" {
            let glass = NSGlassEffectView()
            glass.contentView = webView
            panel.contentView = glass
        } else {
            let effect = NSVisualEffectView()
            effect.material = .popover
            effect.blendingMode = .behindWindow
            effect.state = .active
            webView.frame = effect.bounds
            webView.autoresizingMask = [.width, .height]
            effect.addSubview(webView)
            panel.contentView = effect
        }

        // Remember position and size between launches.
        panel.setFrameAutosaveName("SverkaPanel")
    }

    private func loadInterface() {
        let folder: URL
        if let custom = argument("ui") {
            folder = URL(fileURLWithPath: custom, isDirectory: true)
        } else {
            folder = Bundle.main.resourceURL!.appendingPathComponent("ui", isDirectory: true)
        }
        let page = folder.appendingPathComponent("native.html")
        guard FileManager.default.fileExists(atPath: page.path) else {
            let alert = NSAlert()
            alert.messageText = "Interface not found"
            alert.informativeText = "Missing file \(page.path)"
            alert.runModal()
            NSApp.terminate(nil)
            return
        }
        webView.loadFileURL(page, allowingReadAccessTo: folder)
    }

    func windowWillClose(_ notification: Notification) {
        showItem.title = "Show Window"
    }

    // Launching the app again (for example, from Finder) brings a closed window back on screen.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !panel.isVisible {
            panel.orderFrontRegardless()
            showItem.title = "Hide Window"
        }
        return false
    }

    // MARK: Menu bar icon

    private func makeStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let button = statusItem.button {
            button.image = NSImage(systemSymbolName: "checkmark.seal", accessibilityDescription: "Sverka")
            button.toolTip = "Sverka"
        }
        let menu = NSMenu()
        showItem = menu.addItem(withTitle: "Hide Window", action: #selector(toggleWindow), keyEquivalent: "")
        onTopItem = menu.addItem(withTitle: "Keep on Top", action: #selector(toggleOnTop), keyEquivalent: "")
        onTopItem.state = .on
        menu.addItem(.separator())
        let header = menu.addItem(withTitle: "Demo (recorded meeting)", action: nil, keyEquivalent: "")
        header.isEnabled = false
        menu.addItem(withTitle: "Demo: Pause / Resume", action: #selector(demoToggle), keyEquivalent: "")
        menu.addItem(withTitle: "Demo: Restart", action: #selector(demoRestart), keyEquivalent: "")
        menu.addItem(withTitle: "Demo: Show All", action: #selector(demoShowAll), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit Sverka", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        for item in menu.items where item.action != #selector(NSApplication.terminate(_:)) { item.target = self }
        statusItem.menu = menu
    }

    /// Without a main menu, ⌘C and ⌘A would not work in the window.
    private func makeMainMenu() {
        let main = NSMenu()
        let edit = NSMenuItem()
        edit.submenu = NSMenu(title: "Edit")
        edit.submenu?.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.submenu?.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        main.addItem(edit)
        NSApp.mainMenu = main
    }

    @objc private func toggleWindow() {
        if panel.isVisible {
            panel.orderOut(nil)
            showItem.title = "Show Window"
        } else {
            panel.orderFrontRegardless()
            showItem.title = "Hide Window"
        }
    }

    @objc private func toggleOnTop() {
        let onTop = panel.level != .floating
        panel.level = onTop ? .floating : .normal
        onTopItem.state = onTop ? .on : .off
    }

    private func demo(_ call: String) {
        webView.evaluateJavaScript("window.CallcheckDemo && window.CallcheckDemo.\(call)()", completionHandler: nil)
    }
    @objc private func demoToggle() { demo("toggle") }
    @objc private func demoRestart() { demo("restart") }
    @objc private func demoShowAll() { demo("showAll") }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
// No Dock icon: Sverka is a companion to the call, not a separate working window.
app.setActivationPolicy(.accessory)
app.run()
