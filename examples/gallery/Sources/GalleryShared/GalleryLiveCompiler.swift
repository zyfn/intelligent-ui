import Foundation
import IntelligentUICore
import JavaScriptCore

public struct LiveCompileSuccess: Sendable, Equatable {
    public let payload: UIProgramPayload
    public let wasAutoClosed: Bool
    public let elapsedMs: Double

    public init(payload: UIProgramPayload, wasAutoClosed: Bool, elapsedMs: Double) {
        self.payload = payload
        self.wasAutoClosed = wasAutoClosed
        self.elapsedMs = elapsedMs
    }
}

public struct LiveCompileError: Error, Sendable, Equatable, Codable {
    public let code: String
    public let message: String
    public let line: Int?
    public let column: Int?

    public init(code: String, message: String, line: Int? = nil, column: Int? = nil) {
        self.code = code
        self.message = message
        self.line = line
        self.column = column
    }

    public var formattedDiagnostic: String {
        if let line, let column {
            return "[\(code)] Line \(line), Col \(column): \(message)"
        }
        if let line {
            return "[\(code)] Line \(line): \(message)"
        }
        return "[\(code)] \(message)"
    }
}

/// In-process JavaScriptCore wrapper around `Resources/compiler-bundle.js`.
///
/// Compiles edited Restricted MDX and progressive streaming chunks directly inside the native app
/// (~10ms, zero Node.js subprocess) and returns either a real `UIProgramPayload` or a pinpoint
/// `(line, column)` `LiveCompileError`.
public actor GalleryLiveCompiler {
    public static let shared = GalleryLiveCompiler()

    private struct CompileOptions: Encodable {
        let programId: String
        let generation: Int
        let streaming: Bool
        let constants: [String: PropValue]?
        let componentResults: [String: ComponentResultEnvelope]?
    }

    private struct CompileEnvelope: Decodable {
        let ok: Bool
        let payload: UIProgramPayload?
        let wasAutoClosed: Bool?
        let error: LiveCompileError?
    }

    private var vm: JSVirtualMachine?
    private var context: JSContext?
    private var lastInitError: LiveCompileError?

    public init() {}

    public func compile(
        mdx: String,
        programId: String = "gallery-live",
        generation: Int = 1,
        streaming: Bool = false,
        constants: [String: PropValue]? = nil,
        componentResults: [String: ComponentResultEnvelope]? = nil
    ) -> Result<LiveCompileSuccess, LiveCompileError> {
        let started = ContinuousClock.now
        guard let ctx = ensureContext() else {
            return .failure(
                lastInitError ?? LiveCompileError(
                    code: "COMPILER_BUNDLE_MISSING",
                    message: "compiler-bundle.js could not be loaded from the app bundle"
                )
            )
        }

        var lastException: String?
        ctx.exceptionHandler = { _, exc in
            lastException = exc?.toString()
        }

        guard let compilerObj = ctx.objectForKeyedSubscript("__IUI_GALLERY_COMPILER__"),
              !compilerObj.isUndefined,
              let compileFn = compilerObj.objectForKeyedSubscript("compile"),
              !compileFn.isUndefined else {
            return .failure(LiveCompileError(
                code: "COMPILER_API_MISSING",
                message: "globalThis.__IUI_GALLERY_COMPILER__.compile is missing from compiler-bundle.js"
            ))
        }

        let encodedOptions: String
        do {
            let optData = try JSONEncoder().encode(
                CompileOptions(
                    programId: programId,
                    generation: generation,
                    streaming: streaming,
                    constants: constants,
                    componentResults: componentResults
                )
            )
            encodedOptions = String(data: optData, encoding: .utf8) ?? "{}"
        } catch {
            return .failure(LiveCompileError(
                code: "COMPILER_OPTIONS_ERROR",
                message: "Failed to encode compiler options: \(error.localizedDescription)"
            ))
        }
        guard let resultVal = compileFn.call(withArguments: [mdx, encodedOptions]),
              let jsonString = resultVal.toString(),
              !jsonString.isEmpty else {
            return .failure(LiveCompileError(
                code: "COMPILER_RUNTIME_ERROR",
                message: lastException ?? "Compiler returned an empty result"
            ))
        }

        if let exc = lastException {
            return .failure(LiveCompileError(code: "COMPILER_EXCEPTION", message: exc))
        }

        guard let data = jsonString.data(using: .utf8) else {
            return .failure(LiveCompileError(code: "COMPILER_INVALID_UTF8", message: "Compiler output was not valid UTF-8"))
        }

        let elapsed = ContinuousClock.now - started
        let elapsedMs = Double(elapsed.components.seconds) * 1000.0
            + Double(elapsed.components.attoseconds) / 1_000_000_000_000_000.0

        do {
            let envelope = try JSONDecoder().decode(CompileEnvelope.self, from: data)
            if envelope.ok, let payload = envelope.payload {
                return .success(LiveCompileSuccess(
                    payload: payload,
                    wasAutoClosed: envelope.wasAutoClosed ?? false,
                    elapsedMs: elapsedMs
                ))
            }
            return .failure(envelope.error ?? LiveCompileError(code: "COMPILE_FAILED", message: "Unknown compile error"))
        } catch {
            return .failure(LiveCompileError(
                code: "COMPILER_DECODE_ERROR",
                message: "Failed to decode compiler payload: \(error.localizedDescription)"
            ))
        }
    }

    private func ensureContext() -> JSContext? {
        if let context { return context }
        guard let url = GalleryResourceBundle.url(forResource: "compiler-bundle", withExtension: "js"),
              let source = try? String(contentsOf: url, encoding: .utf8) else {
            lastInitError = LiveCompileError(
                code: "COMPILER_BUNDLE_MISSING",
                message: "compiler-bundle.js was not found in Resources"
            )
            return nil
        }

        let newVM = JSVirtualMachine()
        guard let newCtx = JSContext(virtualMachine: newVM) else {
            lastInitError = LiveCompileError(code: "JSC_INIT_FAILED", message: "Failed to allocate JSContext")
            return nil
        }

        var bootException: String?
        newCtx.exceptionHandler = { _, exc in
            bootException = exc?.toString()
        }
        newCtx.evaluateScript(source, withSourceURL: url)
        if let bootException {
            lastInitError = LiveCompileError(code: "COMPILER_BOOT_ERROR", message: bootException)
            return nil
        }
        self.vm = newVM
        self.context = newCtx
        return newCtx
    }
}
