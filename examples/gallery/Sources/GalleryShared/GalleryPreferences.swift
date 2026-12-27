import Foundation
import IntelligentUIComponents
import IntelligentUICore
import IntelligentUISandbox
import Observation
import SwiftUI

public enum GallerySidebarMode: String, CaseIterable, Sendable, Identifiable {
    case scenes
    case components
    case macros
    case designSpec

    public var id: String { rawValue }
}

public enum GalleryViewportWidth: String, CaseIterable, Sendable, Identifiable {
    case w320 = "320"
    case w390 = "390"
    case w430 = "430"
    case w600 = "600"
    case auto = "auto"

    public var id: String { rawValue }

    public var points: CGFloat? {
        switch self {
        case .w320: return 320
        case .w390: return 390
        case .w430: return 430
        case .w600: return 600
        case .auto: return nil
        }
    }

    public var label: String {
        switch self {
        case .w320: return "320 pt"
        case .w390: return "390 pt"
        case .w430: return "430 pt"
        case .w600: return "600 pt"
        case .auto: return "自适应"
        }
    }

    public func localizedLabel(isEnglish: Bool) -> String {
        if self == .auto {
            return isEnglish ? "Auto" : "自适应"
        }
        return label
    }

    public var hostBreakpoint: HostBreakpoint {
        switch self {
        case .w320, .w390, .w430: return .compact
        case .w600, .auto: return .regular
        }
    }
}

public enum GalleryPlaybackSpeed: Double, CaseIterable, Sendable, Identifiable {
    case half = 0.5
    case normal = 1.0
    case fast = 2.0

    public var id: Double { rawValue }

    public var label: String {
        switch self {
        case .half: return "0.5×"
        case .normal: return "1×"
        case .fast: return "2×"
        }
    }

    public var chunkDelayNanoseconds: UInt64 {
        switch self {
        case .half: return 110_000_000
        case .normal: return 55_000_000
        case .fast: return 26_000_000
        }
    }
}

public enum GalleryDynamicTypePreset: String, CaseIterable, Sendable, Identifiable {
    case medium = "M"
    case large = "L"
    case extraLarge = "XL"

    public var id: String { rawValue }

    public var dynamicTypeSize: DynamicTypeSize {
        switch self {
        case .medium: return .medium
        case .large: return .large
        case .extraLarge: return .xxLarge
        }
    }
}

@Observable
@MainActor
public final class GalleryPreferences {
    public var isDarkMode: Bool = false
    public var isEnglish: Bool = true
    public var viewportWidth: GalleryViewportWidth = .w390
    public var showUsage: Bool = true
    public var showInspector: Bool = true
    public var playbackSpeed: GalleryPlaybackSpeed = .normal
    public var dynamicTypePreset: GalleryDynamicTypePreset = .large

    public init(
        isDarkMode: Bool = false,
        isEnglish: Bool = true,
        viewportWidth: GalleryViewportWidth = .w390,
        showUsage: Bool = true,
        showInspector: Bool = true,
        playbackSpeed: GalleryPlaybackSpeed = .normal,
        dynamicTypePreset: GalleryDynamicTypePreset = .large
    ) {
        self.isDarkMode = isDarkMode
        self.isEnglish = isEnglish
        self.viewportWidth = viewportWidth
        self.showUsage = showUsage
        self.showInspector = showInspector
        self.playbackSpeed = playbackSpeed
        self.dynamicTypePreset = dynamicTypePreset
    }

    public var colorScheme: ColorScheme {
        isDarkMode ? .dark : .light
    }

    public var strings: IntelligentUIStrings {
        isEnglish ? .english : .chinese
    }

    public var localeIdentifier: String {
        isEnglish ? "en-US" : "zh-CN"
    }

    public func hostContext(breakpointOverride: HostBreakpoint? = nil) -> HostContext {
        HostContext(
            theme: isDarkMode ? .dark : .light,
            breakpoint: breakpointOverride ?? viewportWidth.hostBreakpoint,
            locale: localeIdentifier
        )
    }
}

public enum GalleryMacroStoreFactory {
    public static func makeStore(for catalog: GalleryCatalog) async -> ClientMacroStore {
        let store = ClientMacroStore()
        for (name, macro) in catalog.prebundledMacros {
            await store.registerPrebundled(name: name, version: macro.version, source: macro.source)
        }
        return store
    }
}
