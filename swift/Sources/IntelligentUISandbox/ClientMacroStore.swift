import CryptoKit
import Foundation
import IntelligentUICore

/// Actor-isolated hybrid macro distribution store for iOS/macOS hosts.
///
/// Supports:
/// 1. Pre-bundled client macros (`registerPrebundled`) — zero network, optional `client-latest`
///    evolution so historical messages upgrade seamlessly when the client updates.
/// 2. Verified hash-addressed macro cache (`cacheVerified`) — in-memory + optional atomic disk cache
///    with SHA-256 re-verification on read.
/// 3. Capability advertisement (`advertisedCapabilities`) sent to the server compiler so it can omit
///    macro source for pre-bundled/cached hits and automatically fall back to inlining for misses.
/// 4. Fail-closed remote fetch (`resolve`) with `CryptoKit` SHA-256 verification.
public actor ClientMacroStore {
    public typealias RemoteMacroFetcher = @Sendable (URL) async throws -> String

    public struct PrebundledMacro: Sendable, Equatable {
        public let name: String
        public let version: String?
        public let hash: String
        public let source: String

        public init(name: String, version: String?, hash: String, source: String) {
            self.name = name
            self.version = version
            self.hash = hash
            self.source = source
        }
    }

    private let cacheDirectory: URL?
    private var prebundledByName: [String: PrebundledMacro] = [:]
    private var prebundledSourceByHash: [String: String] = [:]
    private var cachedSourceByHash: [String: String] = [:]
    private var latestCachedHashByName: [String: String] = [:]

    public init(cacheDirectory: URL? = nil) {
        self.cacheDirectory = cacheDirectory
        if let cacheDirectory {
            let indexURL = cacheDirectory.appendingPathComponent("index.json")
            if let data = try? Data(contentsOf: indexURL),
               let index = try? JSONDecoder().decode([String: String].self, from: data) {
                self.latestCachedHashByName = index
            }
        }
    }

    /// Registers a client pre-bundled macro and returns its computed lowercase SHA-256 hex digest.
    @discardableResult
    public func registerPrebundled(name: String, version: String? = nil, source: String) -> String {
        let hash = Self.sha256Hex(source)
        let entry = PrebundledMacro(name: name, version: version, hash: hash, source: source)
        prebundledByName[name] = entry
        prebundledSourceByHash[hash] = source
        return hash
    }

    /// Verifies `source` against `hash` (`CryptoKit` SHA-256) and persists it in memory + optional disk cache.
    @discardableResult
    public func cacheVerified(name: String, hash: String, source: String) throws -> String {
        let expectedHex = Self.normalizedHash(hash)
        guard !expectedHex.isEmpty else {
            throw SandboxError(
                code: "COMPONENT_REF_HASH_INVALID",
                message: "Component ref '\(name)' is missing a SHA-256 hash"
            )
        }
        let actualHex = Self.sha256Hex(source)
        guard actualHex == expectedHex else {
            throw SandboxError(
                code: "COMPONENT_REF_HASH_MISMATCH",
                message: "SHA-256 mismatch while caching macro '\(name)'"
            )
        }
        cachedSourceByHash[expectedHex] = source
        latestCachedHashByName[name] = expectedHex
        persistToDisk(hash: expectedHex, source: source)
        return expectedHex
    }

    /// Builds `ClientMacroCapabilities` to send in server compile requests for hybrid distribution negotiation.
    public func advertisedCapabilities(
        supportsRemoteRefs: Bool = false,
        maxInlineBytes: Int = 8192
    ) -> ClientMacroCapabilities {
        let prebundled = prebundledByName.keys.sorted()
        let cached = latestCachedHashByName
        return ClientMacroCapabilities(
            cachedHashes: cached.isEmpty ? nil : cached,
            prebundledMacros: prebundled.isEmpty ? nil : prebundled,
            supportsRemoteRefs: supportsRemoteRefs,
            maxInlineBytes: maxInlineBytes
        )
    }

    /// Resolves a `ComponentRef` in priority order:
    /// 1. `.clientLatest` pre-bundled hit -> latest local source (historical message evolution, 0 network).
    /// 2. Exact SHA-256 match in pre-bundled or in-memory/disk cache -> 0 network.
    /// 3. Remote fetch via `remoteFetcher` + SHA-256 verification + cache persistence.
    /// 4. Fail closed (`COMPONENT_REF_HASH_INVALID` / `COMPONENT_REF_HASH_MISMATCH` / `COMPONENT_REF_UNRESOLVED`).
    public func resolve(
        name: String,
        ref: ComponentRef,
        remoteFetcher: RemoteMacroFetcher? = nil
    ) async -> Result<String, SandboxError> {
        let expectedHex = Self.normalizedHash(ref.hash)

        // 1. Pre-bundled client-latest hit: enables seamless evolution of historical messages.
        if ref.resolution == .clientLatest, let prebundled = prebundledByName[name] {
            return .success(prebundled.source)
        }

        guard !expectedHex.isEmpty else {
            return .failure(SandboxError(
                code: "COMPONENT_REF_HASH_INVALID",
                message: "Component ref '\(name)' is missing a SHA-256 hash"
            ))
        }

        // 2. Exact SHA-256 match in pre-bundled or memory/disk cache (0 network).
        if let prebundled = prebundledByName[name], prebundled.hash == expectedHex {
            return .success(prebundled.source)
        }
        if let cached = cachedSourceByHash[expectedHex] {
            return .success(cached)
        }
        if let prebundledByHash = prebundledSourceByHash[expectedHex] {
            return .success(prebundledByHash)
        }
        if let diskSource = loadVerifiedFromDisk(expectedHex: expectedHex) {
            cachedSourceByHash[expectedHex] = diskSource
            latestCachedHashByName[name] = expectedHex
            return .success(diskSource)
        }

        // 3. Remote fetch + SHA-256 verify + persist to cache.
        if let urlString = ref.url?.trimmingCharacters(in: .whitespacesAndNewlines),
           !urlString.isEmpty,
           let url = URL(string: urlString),
           let remoteFetcher {
            let loaded: String
            do {
                loaded = try await remoteFetcher(url)
            } catch {
                return .failure(SandboxError(
                    code: "COMPONENT_REF_LOAD_FAILED",
                    message: "Failed to load component ref '\(name)': \(error.localizedDescription)"
                ))
            }
            let actualHex = Self.sha256Hex(loaded)
            guard actualHex == expectedHex else {
                return .failure(SandboxError(
                    code: "COMPONENT_REF_HASH_MISMATCH",
                    message: "SHA-256 mismatch for component ref '\(name)'"
                ))
            }
            cachedSourceByHash[expectedHex] = loaded
            latestCachedHashByName[name] = expectedHex
            persistToDisk(hash: expectedHex, source: loaded)
            return .success(loaded)
        }

        // 4. Fail closed.
        return .failure(SandboxError(
            code: "COMPONENT_REF_UNRESOLVED",
            message: "Component ref '\(name)' could not be resolved locally or remotely"
        ))
    }

    public static func normalizedHash(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if trimmed.hasPrefix("sha256:") {
            return String(trimmed.dropFirst("sha256:".count))
        }
        if trimmed.hasPrefix("sha256-") {
            return String(trimmed.dropFirst("sha256-".count))
        }
        return trimmed
    }

    public static func sha256Hex(_ text: String) -> String {
        let digest = SHA256.hash(data: Data(text.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    private func persistToDisk(hash: String, source: String) {
        guard let cacheDirectory, Self.isSafeHexFilename(hash) else { return }
        let fm = FileManager.default
        try? fm.createDirectory(at: cacheDirectory, withIntermediateDirectories: true)
        let sourceURL = cacheDirectory.appendingPathComponent("\(hash).js")
        if let data = source.data(using: .utf8) {
            try? data.write(to: sourceURL, options: .atomic)
        }
        let indexURL = cacheDirectory.appendingPathComponent("index.json")
        if let indexData = try? JSONEncoder().encode(latestCachedHashByName) {
            try? indexData.write(to: indexURL, options: .atomic)
        }
    }

    private func loadVerifiedFromDisk(expectedHex: String) -> String? {
        guard let cacheDirectory, Self.isSafeHexFilename(expectedHex) else { return nil }
        let sourceURL = cacheDirectory.appendingPathComponent("\(expectedHex).js")
        guard let data = try? Data(contentsOf: sourceURL),
              let text = String(data: data, encoding: .utf8) else {
            return nil
        }
        guard Self.sha256Hex(text) == expectedHex else {
            try? FileManager.default.removeItem(at: sourceURL)
            return nil
        }
        return text
    }

    private static func isSafeHexFilename(_ hex: String) -> Bool {
        !hex.isEmpty && hex.allSatisfy { ($0 >= "0" && $0 <= "9") || ($0 >= "a" && $0 <= "f") }
    }
}
