import Foundation
import IntelligentUIComponents
import IntelligentUICore
import IntelligentUISandbox
import SwiftUI
import UIKit
import XCTest
@testable import IUIGalleryiOS

struct EvaluationImageLoader: IntelligentUIImageLoader {
    let media: [String: Data]

    func loadImageData(from url: URL) async throws -> Data {
        if let bytes = media[url.absoluteString] { return bytes }
        return try await GalleryDemoImageLoader.shared.loadImageData(from: url)
    }
}

@MainActor
final class IUIGallerySnapshotTests: XCTestCase {
    private struct CapabilityInput: Decodable {
        struct Step: Decodable {
            let tag: String
            let event: String
            let args: [PropValue]
        }
        struct Case: Decodable {
            let id: String
            let payload: UIProgramPayload
            let steps: [Step]?
        }
        let media: [String: Data]?
        let cases: [Case]
        let allowPartial: Bool?
        let lightOnly: Bool?
    }

    private struct CapabilityCapture: Encodable {
        struct Entry: Encodable {
            let id: String
            let lightHeightPt: Double
            let darkHeightPt: Double?
            let nodeCount: Int
            let darkNodeCount: Int?
            let steps: [String: Int]
            let interactionErrors: [String: String]
        }
        let width: Int
        let entries: [Entry]
        let failures: [String: String]
    }

    func testExportCapabilitySnapshots() async throws {
        let environment = ProcessInfo.processInfo.environment
        let directory = (environment["IUI_EVAL_RUN_DIR"] ?? environment["TEST_RUNNER_IUI_EVAL_RUN_DIR"])?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard let directory, !directory.isEmpty else {
            throw XCTSkip("IUI_EVAL_RUN_DIR is not set")
        }
        let outDir = URL(fileURLWithPath: directory, isDirectory: true)
        let input = try JSONDecoder().decode(CapabilityInput.self, from: Data(contentsOf: outDir.appendingPathComponent("input.json")))
        let loader = EvaluationImageLoader(media: input.media ?? [:])
        guard !input.cases.isEmpty else {
            throw NSError(domain: "CapabilityCapture", code: 5, userInfo: [NSLocalizedDescriptionKey: "No evaluation cases provided"])
        }
        let screenshots = outDir.appendingPathComponent("screenshots", isDirectory: true)
        try FileManager.default.createDirectory(at: screenshots, withIntermediateDirectories: true)
        let captureURL = outDir.appendingPathComponent("capture.json")
        if FileManager.default.fileExists(atPath: captureURL.path) { try FileManager.default.removeItem(at: captureURL) }
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.windowLevel = .normal + 1
        window.frame = CGRect(x: 0, y: 0, width: 393, height: 852)
        window.makeKeyAndVisible()
        defer { window.rootViewController = nil; window.isHidden = true }

        var entries: [CapabilityCapture.Entry] = []
        var failures: [String: String] = [:]
        var ids = Set<String>()
        for item in input.cases {
            guard !item.id.isEmpty, item.id.range(of: "^[A-Za-z0-9_-]+$", options: .regularExpression) != nil,
                  ids.insert(item.id).inserted else {
                throw NSError(domain: "CapabilityCapture", code: 1, userInfo: [NSLocalizedDescriptionKey: "Invalid or duplicate case ID: \(item.id)"])
            }
            do {
                var heights: [CGFloat] = []
                var counts: [Int] = []
                var completed: [String: Int] = [:]
                var interactionErrors: [String: String] = [:]
                for dark in (input.lightOnly == true ? [false] : [false, true]) {
                    let theme = dark ? "dark" : "light"
                    let controller = ProgramSessionController(
                        contextId: "eval::\(item.id)::\(dark ? "dark" : "light")",
                        sandbox: .shared,
                        enabledExtended: PrimitiveRegistry.extendedTags
                    )
                    let store = await controller.load(payload: item.payload, hostContext: HostContext(theme: dark ? .dark : .light, breakpoint: .compact, locale: "zh-CN"))
                    let fallback = await controller.fallbackMarkdown
                    guard store.hasValidTree, store.nodeCount > 0,
                          !store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) else {
                        await controller.unmount()
                        throw NSError(domain: "CapabilityCapture", code: 2, userInfo: [NSLocalizedDescriptionKey: "Empty tree or fallback for \(item.id), dark=\(dark)"])
                    }
                    do {
                        let height = try await captureCapabilityScene(store: store, fallback: fallback, dark: dark,
                            window: window, loader: loader, outputURL: screenshots.appendingPathComponent("\(item.id)-\(theme).png"))
                        heights.append(height)
                    } catch {
                        await controller.unmount()
                        throw error
                    }
                    counts.append(store.nodeCount)
                    // Resolve the live callback every time. Never assume a Web handle is valid in JSC.
                    // Keep the first screenshot even if a later state cannot be captured.
                    if let steps = item.steps, !steps.isEmpty {
                        var current = store
                        completed[theme] = 0
                        do {
                            for (index, step) in steps.enumerated() {
                                let handle = try callback(for: step, in: current)
                                current = await controller.dispatchCallback(callbackId: handle, args: step.args)
                                guard current.hasValidTree, current.surfaceState.lastError == nil,
                                      current.surfaceState.nodeErrors.isEmpty, current.surfaceState.anomalies.isEmpty else {
                                    throw NSError(domain: "CapabilityCapture", code: 7, userInfo: [NSLocalizedDescriptionKey: "Invalid state after step \(index + 1)"])
                                }
                                let filename = "\(item.id)-\(theme)-step\(index + 1).png"
                                _ = try await captureCapabilityScene(store: current, fallback: fallback, dark: dark,
                                    window: window, loader: loader, outputURL: screenshots.appendingPathComponent(filename))
                                completed[theme] = index + 1
                            }
                        } catch {
                            interactionErrors[theme] = error.localizedDescription
                        }
                    }
                    await controller.unmount()
                }
                entries.append(.init(id: item.id, lightHeightPt: Double(heights[0]),
                    darkHeightPt: heights.dropFirst().first.map { Double($0) },
                    nodeCount: counts[0], darkNodeCount: counts.dropFirst().first,
                    steps: completed, interactionErrors: interactionErrors))
            } catch {
                guard input.allowPartial == true else { throw error }
                failures[item.id] = error.localizedDescription
            }
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        try encoder.encode(CapabilityCapture(width: 393, entries: entries, failures: failures)).write(to: captureURL, options: .atomic)
    }

    private func callback(for step: CapabilityInput.Step, in store: VirtualNodeStore) throws -> Int {
        var matches: [Int] = []
        func visit(_ id: Int) {
            guard let node = store.element(for: id) else { return }
            if node.type == step.tag, node.props["disabled"]?.boolValue != true,
               node.props["loading"]?.boolValue != true, let handle = node.props[step.event]?.callbackId {
                matches.append(handle)
            }
            node.children.forEach(visit)
        }
        store.rootIds.forEach(visit)
        guard matches.count == 1, let handle = matches.first else {
            throw NSError(domain: "CapabilityCapture", code: 6, userInfo: [NSLocalizedDescriptionKey: "Missing or ambiguous \(step.tag).\(step.event)"])
        }
        return handle
    }

    func captureCapabilityScene(store: VirtualNodeStore, fallback: String, dark: Bool, window: UIWindow,
                                loader: EvaluationImageLoader, outputURL: URL, width: CGFloat = 393,
                                scale: DynamicTypeSize? = nil,
                                prepare: (@MainActor (UIView) throws -> Void)? = nil) async throws -> CGFloat {
        let maxHeight: CGFloat = 6800
        let maxTileHeight: CGFloat = 2400
        let bg = dark ? UIColor(red: 0.067, green: 0.067, blue: 0.075, alpha: 1) : UIColor.white
        let config = IntelligentUIRenderConfig(theme: .standard, strings: .chinese, imageLoader: loader,
            mediaUrlPolicy: DefaultMediaUrlPolicy(allowExternalMedia: true), enabledExtendedPrimitives: PrimitiveRegistry.extendedTags)
        let surface = IntelligentUISurfaceView(store: store, fallbackMarkdown: fallback, config: config)
            .padding(.horizontal, 16).padding(.vertical, 16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(uiColor: bg))
            .environment(\.colorScheme, dark ? .dark : .light)
            .environment(\.locale, Locale(identifier: "zh_CN"))
        let root = Group {
            if let scale { surface.dynamicTypeSize(scale) }
            else { surface }
        }
        let container = UIViewController()
        container.overrideUserInterfaceStyle = dark ? .dark : .light
        container.view.backgroundColor = bg
        container.view.clipsToBounds = true
        let hosting = UIHostingController(rootView: root)
        hosting.overrideUserInterfaceStyle = dark ? .dark : .light
        hosting.safeAreaRegions = []
        hosting.view.backgroundColor = bg
        container.addChild(hosting)
        container.view.addSubview(hosting.view)
        hosting.didMove(toParent: container)
        window.overrideUserInterfaceStyle = dark ? .dark : .light
        window.backgroundColor = bg
        window.rootViewController = container
        window.frame = CGRect(x: 0, y: 0, width: width, height: 1200)
        container.view.frame = window.bounds
        hosting.view.frame = window.bounds

        func fitHeight() throws -> CGFloat {
            let measured = ceil(hosting.sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height)
            guard measured.isFinite, measured > 32, measured <= maxHeight else {
                throw NSError(domain: "CapabilityCapture", code: 3, userInfo: [NSLocalizedDescriptionKey: "Invalid or clipped capture height \(measured) for \(outputURL.lastPathComponent)"])
            }
            // Capture just the reply, including its 16 pt insets. The Gallery's
            // minimum canvas height artificially centers short one-line answers.
            let height = measured
            window.frame = CGRect(x: 0, y: 0, width: width, height: min(height, maxTileHeight))
            container.view.frame = window.bounds
            hosting.view.frame = CGRect(x: 0, y: 0, width: width, height: height)
            hosting.view.setNeedsLayout()
            window.setNeedsLayout()
            window.layoutIfNeeded()
            return height
        }
        _ = try fitHeight()
        try await settle(milliseconds: 160, window: window)
        await waitForImagesIdle(timeoutSeconds: 4, window: window)
        func containsMap(_ id: Int) -> Bool {
            guard let element = store.element(for: id) else { return false }
            return element.type == "map" || element.children.contains(where: containsMap)
        }
        try await settle(milliseconds: store.rootIds.contains(where: containsMap) ? 1400 : 200, window: window)
        let height = try fitHeight()
        try await settle(milliseconds: 100, window: window)
        if let prepare {
            try prepare(hosting.view)
            try await settle(milliseconds: 220, window: window)
        }
        let tileHeight = min(height, maxTileHeight)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 2
        format.opaque = true
        let image = UIGraphicsImageRenderer(size: CGSize(width: width, height: height), format: format).image { _ in
            var offset: CGFloat = 0
            while offset < height {
                hosting.view.frame = CGRect(x: 0, y: -offset, width: width, height: height)
                window.layoutIfNeeded()
                window.drawHierarchy(in: CGRect(x: 0, y: offset, width: width, height: tileHeight), afterScreenUpdates: true)
                offset += tileHeight
            }
        }
        let png = try XCTUnwrap(image.pngData())
        guard png.count > 1_000 else { throw NSError(domain: "CapabilityCapture", code: 4, userInfo: [NSLocalizedDescriptionKey: "Blank snapshot: \(outputURL.lastPathComponent)"]) }
        try png.write(to: outputURL, options: .atomic)
        return height
    }
    private struct SnapshotManifestEntry: Encodable {
        let id: String
        let variant: String
        let lightPng: String
        let darkPng: String
        let lightHeightPt: Double
        let darkHeightPt: Double
        let mode: String
        let nodeCount: Int
        let fallbackActive: Bool
    }

    private struct SnapshotManifest: Encodable {
        let schemaVersion: Int
        let coveredPrimitivesCount: Int
        let componentsCount: Int
        let homeLightPng: String
        let homeDarkPng: String
        let entries: [SnapshotManifestEntry]
    }

    func testExportAllGallerySnapshots() async throws {
        let catalog = try GalleryCatalogLoader.load(from: .main)
        let expectedTags = PrimitiveTag.allCases.map(\.rawValue).sorted()
        XCTAssertEqual(catalog.coveredPrimitives.sorted(), expectedTags)
        XCTAssertEqual(catalog.components.map(\.tag).sorted(), expectedTags)
        XCTAssertEqual(catalog.hostComponents.map(\.jsxName).sorted(), ["FollowUp", "ProductCard", "Timeline", "TransportCard", "WeatherCard"])
        XCTAssertEqual(catalog.items.count, 18)
        XCTAssertEqual(catalog.featured.count, 12)

        let envDir = ProcessInfo.processInfo.environment["GALLERY_SNAPSHOT_DIR"]?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let outDir: URL
        if let envDir, !envDir.isEmpty {
            outDir = URL(fileURLWithPath: envDir, isDirectory: true)
        } else {
            outDir = FileManager.default.temporaryDirectory
                .appendingPathComponent("intelligent-ui-gallery-snapshots", isDirectory: true)
        }
        try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

        guard let scene = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .first else {
            XCTFail("No active UIWindowScene available for Gallery snapshot rendering")
            return
        }

        let width: CGFloat = 393
        let window = UIWindow(windowScene: scene)
        window.windowLevel = .normal + 1
        window.frame = CGRect(x: 0, y: 0, width: width, height: 852)
        window.makeKeyAndVisible()
        defer {
            window.rootViewController = nil
            window.isHidden = true
        }

        // 1. Export iOS Home screen in Light & Dark
        try await captureFixedViewport(
            view: GalleryiOSHomeView(catalog: catalog, preferences: GalleryPreferences(isDarkMode: false, isEnglish: true))
                .preferredColorScheme(.light)
                .environment(\.colorScheme, .light),
            isDark: false,
            size: CGSize(width: width, height: 852),
            window: window,
            outputURL: outDir.appendingPathComponent("app-home-light.png")
        )
        try await captureFixedViewport(
            view: GalleryiOSHomeView(catalog: catalog, preferences: GalleryPreferences(isDarkMode: true, isEnglish: true))
                .preferredColorScheme(.dark)
                .environment(\.colorScheme, .dark),
            isDark: true,
            size: CGSize(width: width, height: 852),
            window: window,
            outputURL: outDir.appendingPathComponent("app-home-dark.png")
        )

        // 2. Export each scene's default presentation. Browse variants in the native Gallery.
        var entries: [SnapshotManifestEntry] = []

        for item in catalog.scenes {
            let entry = try await captureScenePair(
                item: item,
                payload: item.payload,
                variant: "default",
                filePrefix: item.id,
                width: width,
                window: window,
                outDir: outDir
            )
            entries.append(entry)
        }

        let manifest = SnapshotManifest(
            schemaVersion: catalog.schemaVersion,
            coveredPrimitivesCount: catalog.coveredPrimitives.count,
            componentsCount: catalog.components.count,
            homeLightPng: "app-home-light.png",
            homeDarkPng: "app-home-dark.png",
            entries: entries
        )
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        let manifestData = try encoder.encode(manifest)
        try manifestData.write(to: outDir.appendingPathComponent("manifest.json"), options: .atomic)
    }

    private func captureScenePair(
        item: GalleryItem,
        payload: UIProgramPayload,
        variant: String,
        filePrefix: String,
        width: CGFloat,
        window: UIWindow,
        outDir: URL
    ) async throws -> SnapshotManifestEntry {
        let lightResult = await mountStore(
            item: item,
            payload: payload,
            variant: "\(variant)-light",
            hostContext: HostContext(theme: .light, breakpoint: .compact, locale: "en-US")
        )
        let lightPng = "\(filePrefix)-light.png"
        let lightH = try await captureFullHeightScene(
            item: item,
            payload: payload,
            variantLabel: item.labelEn,
            store: lightResult.store,
            fallbackMarkdown: lightResult.fallbackMarkdown,
            isDark: false,
            width: width,
            window: window,
            outputURL: outDir.appendingPathComponent(lightPng)
        )

        let darkResult = await mountStore(
            item: item,
            payload: payload,
            variant: "\(variant)-dark",
            hostContext: HostContext(theme: .dark, breakpoint: .compact, locale: "en-US")
        )
        let darkPng = "\(filePrefix)-dark.png"
        // Only the deliberately unsupported capability scene should fall back.
        let expectsFallback = item.id == "18-fallback-resilience"
        for (theme, result) in [("light", lightResult), ("dark", darkResult)] {
            let store = result.store
            let fallback = store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree)
            XCTAssertEqual(fallback, expectsFallback, "\(item.id) in \(theme) · \(store.surfaceState.lastError?.message ?? "no error")")
            if expectsFallback {
                XCTAssertFalse(result.fallbackMarkdown.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            } else {
                XCTAssertTrue(store.hasValidTree, "\(item.id) in \(theme)")
            }
        }
        let darkH = try await captureFullHeightScene(
            item: item,
            payload: payload,
            variantLabel: item.labelEn,
            store: darkResult.store,
            fallbackMarkdown: darkResult.fallbackMarkdown,
            isDark: true,
            width: width,
            window: window,
            outputURL: outDir.appendingPathComponent(darkPng)
        )

        return SnapshotManifestEntry(
            id: item.id,
            variant: variant,
            lightPng: lightPng,
            darkPng: darkPng,
            lightHeightPt: Double(lightH),
            darkHeightPt: Double(darkH),
            mode: item.modeBadge(for: payload),
            nodeCount: lightResult.store.nodeCount,
            fallbackActive: lightResult.store.surfaceState.shouldFallbackToMarkdown(hasValidTree: lightResult.store.hasValidTree)
        )
    }

    private func mountStore(
        item: GalleryItem,
        payload: UIProgramPayload,
        variant: String,
        hostContext: HostContext
    ) async -> (store: VirtualNodeStore, fallbackMarkdown: String) {
        let missing = PrimitiveRegistry.missingCapabilities(
            requiredPrimitives: payload.requiredPrimitives,
            enabledExtended: item.enabledExtendedPrimitives
        )
        if !missing.isEmpty {
            var failed = VirtualNodeStore()
            failed.recordError(
                SandboxError(code: "MISSING_CAPABILITY", message: "Missing required primitives: \(missing.joined(separator: ", "))"),
                fatal: true
            )
            return (failed, payload.fallbackMarkdown)
        }

        let controller = ProgramSessionController(
            contextId: "snapshot::\(item.id)::\(variant)",
            sandbox: .shared,
            enabledExtended: item.enabledExtendedPrimitives
        )
        let store = await controller.load(payload: payload, hostContext: hostContext)
        let fallback = await controller.fallbackMarkdown
        await controller.unmount()
        return (store, fallback)
    }

    private func captureFixedViewport<V: View>(
        view: V,
        isDark: Bool,
        size: CGSize,
        window: UIWindow,
        outputURL: URL
    ) async throws {
        let bg = isDark
            ? UIColor(red: 0.067, green: 0.067, blue: 0.075, alpha: 1)
            : UIColor.white
        let hosting = UIHostingController(rootView: view)
        hosting.overrideUserInterfaceStyle = isDark ? .dark : .light
        hosting.view.backgroundColor = bg
        window.overrideUserInterfaceStyle = isDark ? .dark : .light
        window.backgroundColor = bg
        window.rootViewController = hosting
        window.frame = CGRect(origin: .zero, size: size)
        hosting.view.frame = window.bounds
        window.setNeedsLayout()
        window.layoutIfNeeded()
        try await settle(milliseconds: 280, window: window)

        let format = UIGraphicsImageRendererFormat()
        format.scale = 2.0
        format.opaque = true
        let image = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            window.drawHierarchy(in: CGRect(origin: .zero, size: size), afterScreenUpdates: true)
        }
        let png = try XCTUnwrap(image.pngData())
        XCTAssertGreaterThan(png.count, 10_000, "Fixed viewport snapshot appeared blank: \(outputURL.lastPathComponent)")
        try png.write(to: outputURL, options: .atomic)
    }

    private func captureFullHeightScene(
        item: GalleryItem,
        payload: UIProgramPayload,
        variantLabel: String?,
        store: VirtualNodeStore,
        fallbackMarkdown: String,
        isDark: Bool,
        width: CGFloat,
        window: UIWindow,
        outputURL: URL
    ) async throws -> CGFloat {
        let bg = isDark
            ? UIColor(red: 0.067, green: 0.067, blue: 0.075, alpha: 1)
            : UIColor.white

        let rootView = GallerySnapshotCanvasView(
            item: item,
            modeBadge: item.modeBadge(for: payload),
            variantLabel: variantLabel,
            store: store,
            fallbackMarkdown: fallbackMarkdown,
            isDark: isDark
        )
        .environment(\.colorScheme, isDark ? .dark : .light)

        let containerVC = UIViewController()
        containerVC.overrideUserInterfaceStyle = isDark ? .dark : .light
        containerVC.view.backgroundColor = bg
        containerVC.view.clipsToBounds = true

        let hosting = UIHostingController(rootView: rootView)
        hosting.overrideUserInterfaceStyle = isDark ? .dark : .light
        hosting.safeAreaRegions = []
        hosting.view.backgroundColor = bg

        containerVC.addChild(hosting)
        containerVC.view.addSubview(hosting.view)
        hosting.didMove(toParent: containerVC)

        window.overrideUserInterfaceStyle = isDark ? .dark : .light
        window.backgroundColor = bg
        window.rootViewController = containerVC
        window.frame = CGRect(x: 0, y: 0, width: width, height: 1200)
        containerVC.view.frame = window.bounds
        hosting.view.frame = window.bounds
        window.setNeedsLayout()
        window.layoutIfNeeded()

        let maxHeight: CGFloat = 6800
        let maxTileHeight: CGFloat = 2400

        func fitHeight() -> CGFloat {
            let measured = hosting.sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
            let fullH = min(max(ceil(measured), 280), maxHeight)
            let winH = min(fullH, maxTileHeight)
            window.frame = CGRect(x: 0, y: 0, width: width, height: winH)
            containerVC.view.frame = window.bounds
            hosting.view.frame = CGRect(x: 0, y: 0, width: width, height: fullH)
            hosting.view.setNeedsLayout()
            window.setNeedsLayout()
            window.layoutIfNeeded()
            return fullH
        }

        _ = fitHeight()
        try await settle(milliseconds: 160, window: window)
        await waitForImagesIdle(timeoutSeconds: 4.0, window: window)

        if item.primitives.contains("map") {
            try await settle(milliseconds: 1400, window: window)
        } else {
            try await settle(milliseconds: 180, window: window)
        }

        let finalHeight = fitHeight()
        try await settle(milliseconds: 100, window: window)

        let tileH = min(finalHeight, maxTileHeight)
        window.frame = CGRect(x: 0, y: 0, width: width, height: tileH)
        containerVC.view.frame = window.bounds

        let format = UIGraphicsImageRendererFormat()
        format.scale = 2.0
        format.opaque = true
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: width, height: finalHeight), format: format)
        let image = renderer.image { _ in
            var yOffset: CGFloat = 0
            while yOffset < finalHeight {
                hosting.view.frame = CGRect(x: 0, y: -yOffset, width: width, height: finalHeight)
                window.layoutIfNeeded()
                window.drawHierarchy(
                    in: CGRect(x: 0, y: yOffset, width: width, height: tileH),
                    afterScreenUpdates: true
                )
                yOffset += tileH
            }
        }

        let png = try XCTUnwrap(image.pngData())
        XCTAssertGreaterThan(png.count, 8_000, "Snapshot appeared blank for \(outputURL.lastPathComponent)")
        try png.write(to: outputURL, options: .atomic)
        return finalHeight
    }

    private func settle(milliseconds: Int, window: UIWindow) async throws {
        window.setNeedsLayout()
        window.layoutIfNeeded()
        try await Task.sleep(nanoseconds: UInt64(milliseconds) * 1_000_000)
        window.setNeedsLayout()
        window.layoutIfNeeded()
    }

    private func waitForImagesIdle(timeoutSeconds: Double, window: UIWindow) async {
        let deadline = ContinuousClock.now + .seconds(timeoutSeconds)
        while IUIImageLoadCoordinator.inFlightCount > 0 && ContinuousClock.now < deadline {
            window.layoutIfNeeded()
            try? await Task.sleep(nanoseconds: 50_000_000)
        }
        window.setNeedsLayout()
        window.layoutIfNeeded()
    }
}

private struct GallerySnapshotCanvasView: View {
    let item: GalleryItem
    let modeBadge: String
    let variantLabel: String?
    let store: VirtualNodeStore
    let fallbackMarkdown: String
    let isDark: Bool

    var body: some View {
        let config = IntelligentUIRenderConfig(
            theme: .standard,
            strings: .english,
            imageLoader: GalleryDemoImageLoader.shared,
            mediaUrlPolicy: DefaultMediaUrlPolicy(allowExternalMedia: true),
            enabledExtendedPrimitives: item.enabledExtendedPrimitives
        )

        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Text("#\(item.indexBadge)")
                    .font(.caption2.monospacedDigit().weight(.bold))
                    .foregroundStyle(.secondary)
                Text(item.titleEn)
                    .font(.caption.weight(.semibold))
                    .lineLimit(1)
                Spacer(minLength: 4)
                Text(variantLabel ?? modeBadge)
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2.5)
                    .background(
                        (isDark ? Color.white.opacity(0.09) : Color.black.opacity(0.06)),
                        in: Capsule()
                    )
            }

            IntelligentUISurfaceView(
                store: store,
                fallbackMarkdown: fallbackMarkdown,
                config: config
            )
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            isDark
                ? Color(red: 0.067, green: 0.067, blue: 0.075)
                : Color.white
        )
    }
}
