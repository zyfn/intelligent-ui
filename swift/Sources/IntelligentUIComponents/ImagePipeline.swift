import Foundation
import ImageIO
import SwiftUI
#if canImport(UIKit)
import UIKit
typealias IUIPlatformImage = UIImage
#elseif canImport(AppKit)
import AppKit
typealias IUIPlatformImage = NSImage
#endif

@MainActor
public enum IUIImageLoadCoordinator {
    public internal(set) static var inFlightCount: Int = 0
}

/// A URL can return different bytes for different authenticated loaders.
/// Weak object keys avoid retaining a loader after its session ends.
@MainActor
final class IUIImageCache {
    static let shared = IUIImageCache()

    struct Request: Hashable, Sendable {
        let url: URL
        let scope: UUID
        let maxPixel: Int
        fileprivate var key: NSString { "\(scope.uuidString):\(maxPixel):\(url.absoluteString)" as NSString }
    }

    private let scopes = NSMapTable<AnyObject, NSUUID>(
        keyOptions: [.weakMemory, .objectPointerPersonality], valueOptions: .strongMemory
    )
    private let cache: NSCache<NSString, IUIPlatformImage> = {
        let c = NSCache<NSString, IUIPlatformImage>()
        c.countLimit = 96
        c.totalCostLimit = 48 * 1024 * 1024
        return c
    }()

    private struct Flight {
        let task: Task<CGImage, Error>
        var consumers: Set<UUID>
    }
    private var flights: [Request: Flight] = [:]

    func request(for url: URL, loader: any IntelligentUIImageLoader, scope: UUID?, size: CGSize?) -> Request {
        let identity: UUID
        if let scope {
            identity = scope
        } else {
            let key = loader as AnyObject
            if let token = scopes.object(forKey: key) {
                identity = token as UUID
            } else {
                identity = UUID()
                scopes.setObject(identity as NSUUID, forKey: key)
            }
        }
        let limit: Int
        if let size {
            let points = max(size.width, size.height)
            limit = points <= 168 ? 512 : points <= 320 ? 1024 : 1536
        } else {
            limit = 2048
        }
        return Request(url: url, scope: identity, maxPixel: limit)
    }

    func image(for request: Request) -> IUIPlatformImage? {
        cache.object(forKey: request.key)
    }

    func load(_ request: Request, from loader: any IntelligentUIImageLoader) async throws -> IUIPlatformImage {
        if let hit = image(for: request) { return hit }
        let token = UUID()
        let task: Task<CGImage, Error>
        if let active = flights[request] {
            task = active.task
            flights[request]?.consumers.insert(token)
        } else {
            task = Task.detached(priority: .userInitiated) {
                try Task.checkCancellation()
                let data = try await loader.loadImageData(from: request.url)
                try Task.checkCancellation()
                guard let bitmap = Self.downsample(data, limit: request.maxPixel) else { throw URLError(.cannotDecodeContentData) }
                return bitmap
            }
            flights[request] = Flight(task: task, consumers: [token])
        }
        defer { release(token, request) }
        let bitmap = try await withTaskCancellationHandler {
            try await task.value
        } onCancel: {
            Task { @MainActor [weak self] in self?.release(token, request) }
        }
        try Task.checkCancellation()
        if let hit = image(for: request) { return hit }
        let image = Self.platformImage(bitmap)
        cache.setObject(image, forKey: request.key, cost: bitmap.bytesPerRow * bitmap.height)
        return image
    }

    private func release(_ token: UUID, _ request: Request) {
        guard flights[request]?.consumers.remove(token) != nil else { return }
        if flights[request]?.consumers.isEmpty == true { flights.removeValue(forKey: request)?.task.cancel() }
    }

    nonisolated static func downsample(_ data: Data, limit: Int) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache:false] as CFDictionary) else {
            return nil
        }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: limit,
        ]
        return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    }

    nonisolated private static func platformImage(_ bitmap: CGImage) -> IUIPlatformImage {
        #if canImport(UIKit)
        UIImage(cgImage: bitmap)
        #else
        NSImage(cgImage: bitmap, size: .zero)
        #endif
    }

    static func swiftUIImage(_ image: IUIPlatformImage) -> SwiftUI.Image {
        #if canImport(UIKit)
        SwiftUI.Image(uiImage: image)
        #else
        SwiftUI.Image(nsImage: image)
        #endif
    }

    nonisolated static func decode(from data: Data) -> IUIPlatformImage? {
        guard let source = downsample(data, limit: 2048) else { return nil }
        return platformImage(source)
    }

    func store(_ image: IUIPlatformImage, for url: URL, byteCount: Int) {
        let key = request(for:url, loader:DefaultIntelligentUIImageLoader.shared, scope:nil, size:nil)
        let footprint = Int(image.size.width * image.size.height * 4)
        cache.setObject(image, forKey: key.key, cost: max(footprint, byteCount))
    }
}
