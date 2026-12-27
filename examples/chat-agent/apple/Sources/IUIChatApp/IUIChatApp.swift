#if os(iOS)
import SwiftUI

@main
struct IUIChatApp: App {
    var body: some Scene {
        WindowGroup {
            ChatRootView()
        }
    }
}
#endif
