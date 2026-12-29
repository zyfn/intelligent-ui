import Foundation
import IntelligentUICore

public enum GalleryResourceBundle {
    public static var bundle: Bundle {
        #if SWIFT_PACKAGE
        return Bundle.module
        #else
        return Bundle.main
        #endif
    }

    public static func url(forResource name: String, withExtension ext: String) -> URL? {
        bundle.url(forResource: name, withExtension: ext)
            ?? bundle.url(forResource: name, withExtension: ext, subdirectory: "Resources")
            ?? Bundle.main.url(forResource: name, withExtension: ext)
            ?? Bundle.main.url(forResource: name, withExtension: ext, subdirectory: "Resources")
    }
}

public struct GalleryCatalog: Codable, Sendable, Equatable {
    public let schemaVersion: Int
    public let coveredPrimitives: [String]
    public let sections: [GallerySection]
    public let components: [GalleryComponentDoc]
    public let hostComponents: [GalleryComponentDoc]
    public let items: [GalleryItem]
    public let featured: [GalleryItem]
    public let designSpec: GalleryDesignSpec?

    private enum CodingKeys: String, CodingKey {
        case schemaVersion, coveredPrimitives, sections, components, hostComponents, items, featured, designSpec
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.schemaVersion = try c.decodeIfPresent(Int.self, forKey: .schemaVersion) ?? 2
        self.coveredPrimitives = try c.decodeIfPresent([String].self, forKey: .coveredPrimitives) ?? []
        self.sections = try c.decodeIfPresent([GallerySection].self, forKey: .sections) ?? []
        self.components = try c.decodeIfPresent([GalleryComponentDoc].self, forKey: .components) ?? []
        self.hostComponents = try c.decodeIfPresent([GalleryComponentDoc].self, forKey: .hostComponents) ?? []
        self.items = try c.decodeIfPresent([GalleryItem].self, forKey: .items) ?? []
        self.featured = try c.decodeIfPresent([GalleryItem].self, forKey: .featured) ?? []
        self.designSpec = try? c.decodeIfPresent(GalleryDesignSpec.self, forKey: .designSpec)
    }

    // Keep the original technical fixtures addressable independently of the curated scenes.
    public var scenes: [GalleryItem] { featured + items }

    /// A family ID opens its featured example. An exact variant ID opens that
    /// example's own source and compiled payload, even when it isn't the default.
    public func sceneSelection(for id: String) -> (scene: GalleryItem, index: Int)? {
        for scene in scenes {
            if scene.id == id || scene.indexBadge == id { return (scene, 0) }
            if let index = scene.variants?.firstIndex(where: { $0.id == id }) {
                return (scene, index + 1)
            }
        }
        return nil
    }

    public func items(in sectionId: String) -> [GalleryItem] {
        scenes.filter { $0.sectionId == sectionId }
    }

    public func componentGroups() -> [(id: String, titleZh: String, titleEn: String, items: [GalleryComponentDoc])] {
        groupDocs(components)
    }

    public func hostComponentGroups() -> [(id: String, titleZh: String, titleEn: String, items: [GalleryComponentDoc])] {
        groupDocs(hostComponents)
    }

    private func groupDocs(_ docs: [GalleryComponentDoc]) -> [(id: String, titleZh: String, titleEn: String, items: [GalleryComponentDoc])] {
        var order: [String] = []
        var titles: [String: (String, String)] = [:]
        var buckets: [String: [GalleryComponentDoc]] = [:]
        for doc in docs {
            if buckets[doc.groupId] == nil {
                order.append(doc.groupId)
                titles[doc.groupId] = (doc.groupTitleZh, doc.groupTitleEn)
                buckets[doc.groupId] = []
            }
            buckets[doc.groupId]?.append(doc)
        }
        return order.compactMap { gid in
            guard let t = titles[gid], let list = buckets[gid] else { return nil }
            return (id: gid, titleZh: t.0, titleEn: t.1, items: list)
        }
    }
}

public struct GallerySection: Codable, Sendable, Equatable, Identifiable {
    public let id: String
    public let titleZh: String
    public let titleEn: String

    public func localizedTitle(isEnglish: Bool) -> String {
        isEnglish ? titleEn : titleZh
    }
}

public struct GalleryComponentPreset: Codable, Sendable, Equatable, Identifiable {
    public let id: String
    public let labelZh: String
    public let labelEn: String
    public let mdx: String
    public let payload: UIProgramPayload

    public func localizedLabel(isEnglish: Bool) -> String {
        isEnglish ? labelEn : labelZh
    }
}

public struct GalleryComponentDoc: Codable, Sendable, Equatable, Identifiable {
    public let tag: String
    public let jsxName: String
    public let groupId: String
    public let groupTitleZh: String
    public let groupTitleEn: String
    public let titleZh: String
    public let titleEn: String
    public let signature: String
    public let summaryZh: String
    public let summaryEn: String
    public let allowedProps: [String]
    public let enumProps: [String: [String]]
    public let internalProps: [String]
    public let internalEnumValues: [String: [String]]
    public let presets: [GalleryComponentPreset]

    public var id: String { tag }

    private enum CodingKeys: String, CodingKey {
        case tag, jsxName, groupId, groupTitleZh, groupTitleEn
        case titleZh, titleEn, signature, summaryZh, summaryEn
        case allowedProps, enumProps, internalProps, internalEnumValues, presets
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.tag = try c.decode(String.self, forKey: .tag)
        self.jsxName = try c.decode(String.self, forKey: .jsxName)
        self.groupId = try c.decode(String.self, forKey: .groupId)
        self.groupTitleZh = try c.decode(String.self, forKey: .groupTitleZh)
        self.groupTitleEn = try c.decode(String.self, forKey: .groupTitleEn)
        self.titleZh = try c.decode(String.self, forKey: .titleZh)
        self.titleEn = try c.decode(String.self, forKey: .titleEn)
        self.signature = try c.decode(String.self, forKey: .signature)
        self.summaryZh = try c.decode(String.self, forKey: .summaryZh)
        self.summaryEn = try c.decode(String.self, forKey: .summaryEn)
        self.allowedProps = try c.decodeIfPresent([String].self, forKey: .allowedProps) ?? []
        self.enumProps = try c.decodeIfPresent([String: [String]].self, forKey: .enumProps) ?? [:]
        self.internalProps = try c.decodeIfPresent([String].self, forKey: .internalProps) ?? []
        self.internalEnumValues = try c.decodeIfPresent([String: [String]].self, forKey: .internalEnumValues) ?? [:]
        self.presets = try c.decodeIfPresent([GalleryComponentPreset].self, forKey: .presets) ?? []
    }

    public func localizedTitle(isEnglish: Bool) -> String {
        isEnglish ? titleEn : titleZh
    }

    public func localizedSummary(isEnglish: Bool) -> String {
        isEnglish ? summaryEn : summaryZh
    }

    public var enabledExtendedPrimitives: Set<PrimitiveTag> {
        PrimitiveRegistry.defaultEnabledExtendedTags
    }
}

public struct GalleryItem: Codable, Sendable, Equatable, Identifiable {
    public let id: String
    public let sectionId: String
    public let titleZh: String
    public let titleEn: String
    public let subtitleZh: String
    public let subtitleEn: String
    public let primitives: [String]
    public let mdx: String
    public let payload: UIProgramPayload
    public let labelZh: String?
    public let labelEn: String?
    public let variants: [GalleryComponentPreset]?

    public var presets: [GalleryComponentPreset] {
        let first = GalleryComponentPreset(
            id: id, labelZh: labelZh ?? "默认", labelEn: labelEn ?? "Default", mdx: mdx, payload: payload
        )
        return [first] + (variants ?? [])
    }

    public func localizedTitle(isEnglish: Bool) -> String {
        isEnglish ? titleEn : titleZh
    }

    public func localizedSubtitle(isEnglish: Bool) -> String {
        isEnglish ? subtitleEn : subtitleZh
    }

    public var indexBadge: String {
        let prefix = id.split(separator: "-").first.map(String.init) ?? id
        return prefix.uppercased()
    }

    public var enabledExtendedPrimitives: Set<PrimitiveTag> {
        PrimitiveRegistry.defaultEnabledExtendedTags
    }

    public func modeBadge(for activePayload: UIProgramPayload) -> String {
        if !(activePayload.requiredPrimitives ?? []).isEmpty,
           !PrimitiveRegistry.missingCapabilities(
               requiredPrimitives: activePayload.requiredPrimitives,
               enabledExtended: enabledExtendedPrimitives
           ).isEmpty {
            return "Fallback"
        }
        return "gen \(activePayload.generation)"
    }
}

public struct GalleryDesignSpec: Codable, Sendable, Equatable {
    public let primitiveCount: Int?
    public let coreCount: Int?
    public let extendedCount: Int?
    public let summaryZh: String?
    public let summaryEn: String?
}

public enum GalleryCatalogError: Error, LocalizedError, Sendable {
    case resourceNotFound

    public var errorDescription: String? {
        switch self {
        case .resourceNotFound:
            return "gallery-catalog.json was not found in the resource bundle."
        }
    }
}

public enum GalleryCatalogLoader {
    public static func load(from bundle: Bundle? = nil) throws -> GalleryCatalog {
        let url: URL?
        if let bundle {
            url = bundle.url(forResource: "gallery-catalog", withExtension: "json")
                ?? bundle.url(forResource: "gallery-catalog", withExtension: "json", subdirectory: "Resources")
        } else {
            url = GalleryResourceBundle.url(forResource: "gallery-catalog", withExtension: "json")
        }
        guard let url else {
            throw GalleryCatalogError.resourceNotFound
        }
        let data = try Data(contentsOf: url)
        return try JSONDecoder().decode(GalleryCatalog.self, from: data)
    }
}
