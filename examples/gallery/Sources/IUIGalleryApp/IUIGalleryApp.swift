#if os(macOS)
import AppKit
#if canImport(GalleryShared)
import GalleryShared
#endif
import SwiftUI

@MainActor
final class GalleryAppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApplication.shared.setActivationPolicy(.regular)
        NSApplication.shared.activate(ignoringOtherApps: true)
        DispatchQueue.main.async {
            let isDark = ProcessInfo.processInfo.environment["IUI_GALLERY_INITIAL_THEME"]?.lowercased() == "dark"
            for window in NSApplication.shared.windows {
                window.appearance = NSAppearance(named: isDark ? .darkAqua : .aqua)
                window.makeKeyAndOrderFront(nil)
                window.orderFrontRegardless()
            }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }
}

@main
struct IUIGalleryApp: App {
    @NSApplicationDelegateAdaptor(GalleryAppDelegate.self) private var appDelegate
    @State private var preferences: GalleryPreferences
    private let catalogResult: Result<GalleryCatalog, Error>

    init() {
        let env = ProcessInfo.processInfo.environment
        let initialDark = env["IUI_GALLERY_INITIAL_THEME"]?.lowercased() == "dark"
        let initialEnglish = env["IUI_GALLERY_INITIAL_LANG"]?.lowercased() != "zh"
        _preferences = State(initialValue: GalleryPreferences(
            isDarkMode: initialDark,
            isEnglish: initialEnglish
        ))
        do {
            self.catalogResult = .success(try GalleryCatalogLoader.load())
        } catch {
            self.catalogResult = .failure(error)
        }
    }

    var body: some Scene {
        WindowGroup("IUIGallery") {
            Group {
                switch catalogResult {
                case let .success(catalog):
                    WorkbenchRootView(catalog: catalog, preferences: preferences)
                case let .failure(error):
                    ContentUnavailableView(
                        "Catalog Unavailable",
                        systemImage: "exclamationmark.triangle",
                        description: Text(error.localizedDescription)
                    )
                }
            }
            .frame(minWidth: 980, minHeight: 640)
            .preferredColorScheme(preferences.colorScheme)
        }
        .defaultSize(width: 1280, height: 820)
        .windowStyle(.hiddenTitleBar)
    }
}
#endif
