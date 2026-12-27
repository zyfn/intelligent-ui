#if os(macOS)
import AppKit
import SwiftUI

@MainActor
final class IUIChatMacDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApplication.shared.setActivationPolicy(.regular)
        NSApplication.shared.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }
}

@main
struct IUIChatMacApp: App {
    @NSApplicationDelegateAdaptor(IUIChatMacDelegate.self) private var delegate

    var body: some Scene {
        WindowGroup("IUIChat") {
            ChatRootView()
                .frame(minWidth: 820, minHeight: 580)
        }
        .defaultSize(width: 1120, height: 780)
    }
}
#endif
