import Foundation
import Testing
import IntelligentUICore
import SwiftUI
@testable import IntelligentUIComponents

private actor PictureSource: IntelligentUIImageLoader {
    let bytes: Data
    private(set) var loads = 0
    init(_ bytes: Data) { self.bytes = bytes }

    func loadImageData(from url: URL) async throws -> Data {
        loads += 1
        try await Task.sleep(for: .milliseconds(25))
        return bytes
    }
}

private struct ValuePictureSource: IntelligentUIImageLoader {
    var imageCacheScope: UUID? = nil
    func loadImageData(from url: URL) async throws -> Data { throw URLError(.badURL) }
}

@Test("Concurrent thumbnails share decode work, but loaders, full-size images and value scopes never share private bytes")
@MainActor
func imageScopesAndCoalescing() async throws {
    let url = try #require(URL(string: "https://example.org/room.jpg"))
    let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("examples/gallery/Resources/Photography/lakeside.jpg")
    let bytes = try Data(contentsOf: file)
    let cache = IUIImageCache()
    let source = PictureSource(bytes)
    let other = PictureSource(bytes)
    let tile = CGSize(width: 104, height: 156)
    let thumb = cache.request(for: url, loader: source, scope: nil, size: tile)
    let full = cache.request(for: url, loader: source, scope: nil, size: nil)
    let second = cache.request(for: url, loader: other, scope: nil, size: tile)
    #expect(thumb != full && thumb != second)
    #expect(thumb == cache.request(for: url, loader: source, scope: nil, size: tile))
    let consumers = (0..<10).map { _ in
        Task { @MainActor in ObjectIdentifier(try await cache.load(thumb, from: source)) }
    }
    await Task.yield()
    consumers[0].cancel()
    let image = try await consumers[1].value
    for consumer in consumers.dropFirst(2) {
        let identity = try await consumer.value
        #expect(identity == image)
    }
    let count = await source.loads
    #expect(count == 1)
    #expect(cache.image(for: full) == nil && cache.image(for: second) == nil)
    let bitmap = try #require(cache.image(for: thumb))
    #expect(bitmap.size.width <= 512 && bitmap.size.height <= 512)
    let large = try await cache.load(full, from: source)
    #expect(large.size.width > 512)
    let config = IntelligentUIRenderConfig(imageLoader: ValuePictureSource())
    let dark = config.resolved(for: .dark)
    let otherValue = IntelligentUIRenderConfig(imageLoader: ValuePictureSource())
    #expect(config.imageLoaderScope != nil)
    #expect(config.imageLoaderScope == dark.imageLoaderScope)
    #expect(config.imageLoaderScope != otherValue.imageLoaderScope)
    let scope = UUID()
    let rebuilt = (0..<2).map { _ in
        IntelligentUIRenderConfig(imageLoader: ValuePictureSource(imageCacheScope: scope)).imageLoaderScope
    }
    #expect(rebuilt == [scope, scope])
    #expect(rebuilt[0] != IntelligentUIRenderConfig(imageLoader: ValuePictureSource(imageCacheScope: UUID())).imageLoaderScope)
}

@Test("A decoding error is not cached as a success and releases its flight")
@MainActor
func imageFailureCanRetry() async throws {
    let source = PictureSource(Data([1,2,3]))
    let cache = IUIImageCache()
    let url = try #require(URL(string: "https://example.org/bad"))
    let key = cache.request(for: url, loader: source, scope: nil, size: nil)
    for _ in 0..<2 {
        do {
            _ = try await cache.load(key, from: source)
            Issue.record("Expected a decoding failure")
        } catch let failure as URLError {
            #expect(failure.code == .cannotDecodeContentData)
        }
    }
    let tries = await source.loads
    #expect(tries == 2)
    #expect(cache.image(for: key) == nil)
}
