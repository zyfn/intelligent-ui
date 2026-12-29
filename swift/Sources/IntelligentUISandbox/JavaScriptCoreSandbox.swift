import Foundation
import IntelligentUICore
@preconcurrency import JavaScriptCore

public struct SandboxHardenReport: Sendable, Codable, Equatable {
    public let blockedFunctionConstructors: Int
    public let frozenBuiltins: Int
}

public struct SandboxContextSummary: Sendable, Codable, Equatable {
    public let count: Int
    public let ids: [String]
}

private final class OnceContinuation<Value: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var completed = false
    private let continuation: CheckedContinuation<Value, Never>
    private var timeoutWorkItem: DispatchWorkItem?

    init(_ continuation: CheckedContinuation<Value, Never>) {
        self.continuation = continuation
    }

    func attachTimeout(_ workItem: DispatchWorkItem) {
        lock.lock()
        defer { lock.unlock() }
        if completed {
            workItem.cancel()
        } else {
            timeoutWorkItem = workItem
        }
    }

    func resume(_ value: Value) {
        lock.lock()
        guard !completed else {
            lock.unlock()
            return
        }
        completed = true
        let timer = timeoutWorkItem
        timeoutWorkItem = nil
        lock.unlock()
        timer?.cancel()
        continuation.resume(returning: value)
    }
}

/// Encapsulates a single serial DispatchQueue + JSVirtualMachine + JSContext so watchdog
/// timeouts can cleanly detach a hung VM and swap in a fresh healthy worker without deadlocking.
private final class JSCWorker: @unchecked Sendable {
    let id: Int
    let queue: DispatchQueue
    private var vm: JSVirtualMachine?
    private var context: JSContext?
    private var bootError: SandboxError?

    init(id: Int, queueLabel: String) {
        self.id = id
        self.queue = DispatchQueue(label: "\(queueLabel).\(id)", qos: .userInitiated)
    }

    func ensureBootedLocked() -> (JSContext?, SandboxError?) {
        if let context { return (context, nil) }
        if let bootError { return (nil, bootError) }

        guard let url = Bundle.module.url(forResource: "sandbox-runtime", withExtension: "js"),
              let runtimeSource = try? String(contentsOf: url, encoding: .utf8) else {
            let err = SandboxError(
                code: "RUNTIME_BUNDLE_MISSING",
                message: "Embedded sandbox-runtime.js resource could not be loaded"
            )
            bootError = err
            return (nil, err)
        }

        let newVM = JSVirtualMachine()
        guard let ctx = JSContext(virtualMachine: newVM) else {
            let err = SandboxError(code: "JSC_INIT_FAILED", message: "Failed to allocate JSContext")
            bootError = err
            return (nil, err)
        }

        var uncaught: String?
        ctx.exceptionHandler = { _, exception in
            uncaught = exception?.toString() ?? "Unknown JavaScript exception"
        }

        ctx.evaluateScript(runtimeSource, withSourceURL: url)
        if let uncaught {
            let err = SandboxError(code: "RUNTIME_BOOT_ERROR", message: uncaught)
            bootError = err
            return (nil, err)
        }

        self.vm = newVM
        self.context = ctx
        return (ctx, nil)
    }
}

/// Singleton background `JavaScriptCore` sandbox multiplexing isolated UI contexts by `contextId`.
/// Never blocks `@MainActor`, exposes zero native ObjC/Swift bridges, recycles hung VMs cleanly
/// on watchdog timeout, and executes only the bundled hardened `sandbox-runtime.js` RPC bridge.
public final class JavaScriptCoreSandbox: @unchecked Sendable {
    public static let shared = JavaScriptCoreSandbox()
    private static let maxRPCResponseBytes = 2 * 1024 * 1024
    private static let maxRecyclesPerWindow = 8
    private static let recycleWindowSeconds: TimeInterval = 30.0

    private let queueLabel: String
    private let watchdogTimeoutSeconds: Double
    private let workerLock = NSLock()
    private var nextWorkerId = 1
    private var activeWorker: JSCWorker
    private var recentRecycleTimestamps: [Date] = []
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    public init(
        queueLabel: String = "dev.intelligentui.sandbox.jsc",
        watchdogTimeoutSeconds: Double = WidgetStateLimits.watchdogTimeoutSeconds
    ) {
        self.queueLabel = queueLabel
        self.watchdogTimeoutSeconds = watchdogTimeoutSeconds
        self.activeWorker = JSCWorker(id: 0, queueLabel: queueLabel)
    }

    private func currentWorker() -> JSCWorker {
        workerLock.lock()
        defer { workerLock.unlock() }
        return activeWorker
    }

    /// Detaches a hung worker VM/queue and swaps in a fresh worker so subsequent calls never deadlock,
    /// bounded by a sliding-window circuit breaker to prevent unbounded thread exhaustion under DoS.
    @discardableResult
    private func recycleWorkerIfMatching(_ stalled: JSCWorker) -> Bool {
        workerLock.lock()
        defer { workerLock.unlock() }
        guard activeWorker.id == stalled.id else { return true }
        let now = Date()
        recentRecycleTimestamps.removeAll { now.timeIntervalSince($0) > Self.recycleWindowSeconds }
        guard recentRecycleTimestamps.count < Self.maxRecyclesPerWindow else {
            return false
        }
        recentRecycleTimestamps.append(now)
        let id = nextWorkerId
        nextWorkerId &+= 1
        activeWorker = JSCWorker(id: id, queueLabel: queueLabel)
        return true
    }

    private func sendRawRPC(_ reqJson: String) async -> Result<String, SandboxError> {
        let worker = currentWorker()

        return await withCheckedContinuation { continuation in
            let gate = OnceContinuation(continuation)
            let timeoutSeconds = self.watchdogTimeoutSeconds

            let timeoutItem = DispatchWorkItem { [weak self] in
                let recycled = self?.recycleWorkerIfMatching(worker) ?? false
                let code = recycled ? "SANDBOX_TIMEOUT" : "SANDBOX_CIRCUIT_OPEN"
                let message = recycled
                    ? "Sandbox execution exceeded watchdog timeout (\(timeoutSeconds)s)"
                    : "Sandbox recycle rate limit exceeded; refusing to spawn additional worker VMs"
                gate.resume(.failure(SandboxError(code: code, message: message)))
            }
            gate.attachTimeout(timeoutItem)
            DispatchQueue.global(qos: .utility).asyncAfter(
                deadline: .now() + timeoutSeconds,
                execute: timeoutItem
            )

            worker.queue.async { [weak self] in
                guard self != nil else {
                    gate.resume(.failure(SandboxError(code: "SANDBOX_DEALLOCATED", message: "Sandbox released")))
                    return
                }
                let (ctx, bootErr) = worker.ensureBootedLocked()
                guard let ctx else {
                    gate.resume(.failure(bootErr ?? SandboxError(code: "RUNTIME_BOOT_ERROR", message: "Sandbox failed to boot")))
                    return
                }

                var caughtException: String?
                ctx.exceptionHandler = { _, exception in
                    caughtException = exception?.toString() ?? "JavaScript exception"
                }

                guard let bridge = ctx.objectForKeyedSubscript("__IUI_SANDBOX__"),
                      let handleFn = bridge.objectForKeyedSubscript("handleMessage"),
                      !handleFn.isUndefined else {
                    gate.resume(.failure(SandboxError(code: "BRIDGE_MISSING", message: "__IUI_SANDBOX__.handleMessage unavailable")))
                    return
                }

                let rawReturn = handleFn.call(withArguments: [reqJson])
                if let caughtException {
                    gate.resume(.failure(SandboxError(code: "JSC_EXCEPTION", message: caughtException)))
                    return
                }
                guard let rawStr = rawReturn?.toString() else {
                    gate.resume(.failure(SandboxError(code: "RPC_EMPTY_RESPONSE", message: "Sandbox returned empty response")))
                    return
                }
                if rawStr.utf8.count > Self.maxRPCResponseBytes {
                    gate.resume(
                        .failure(
                            SandboxError(
                                code: "RPC_PAYLOAD_TOO_LARGE",
                                message: "Sandbox response exceeded \(Self.maxRPCResponseBytes) bytes"
                            )
                        )
                    )
                    return
                }
                gate.resume(.success(rawStr))
            }
        }
    }

    private func sendRPC<Request: Encodable>(_ request: Request, isUserInteraction: Bool = false) async -> SandboxStepResult {
        guard let reqData = try? encoder.encode(request),
              let reqJson = String(data: reqData, encoding: .utf8) else {
            return SandboxStepResult(
                ops: [],
                error: SandboxError(code: "RPC_ENCODE_FAILED", message: "Failed to encode RPC request")
            )
        }

        let rawOutcome = await sendRawRPC(reqJson)
        let rawStr: String
        switch rawOutcome {
        case let .success(str):
            rawStr = str
        case let .failure(err):
            return SandboxStepResult(ops: [], error: err)
        }

        guard let respData = rawStr.data(using: .utf8) else {
            return SandboxStepResult(ops: [], error: SandboxError(code: "RPC_EMPTY_RESPONSE", message: "Sandbox returned invalid UTF-8 response"))
        }

        // Most numeric patches have no escapes at all. Scan existing bytes
        // first instead of traversing UTF-16 for every high-frequency event.
        if respData.contains(0x5C), WidgetStateValidator.containsLoneSurrogateEscape(in: rawStr) {
            return SandboxStepResult(
                ops: [],
                error: SandboxError(
                    code: "STATE_LONE_SURROGATE",
                    message: "Sandbox response contained unpaired UTF-16 surrogate"
                )
            )
        }

        do {
            let decoded = try self.decoder.decode(SandboxStepResult.self, from: respData)

            // Defense-in-depth Swift-side validation of persisted widget state quota & actions
            if let state = decoded.widgetState {
                _ = try WidgetStateValidator.validate(state)
            }
            if let actions = decoded.emittedActions {
                for action in actions {
                    try ActionValidator.validate(action, isUserInteraction: isUserInteraction)
                }
            }

            return decoded
        } catch let stateErr as StateValidationError {
            return SandboxStepResult(ops: [], error: SandboxError(code: "STATE_QUOTA_REJECTED", message: "\(stateErr)"))
        } catch let actionErr as ActionValidationError {
            return SandboxStepResult(ops: [], error: SandboxError(code: "ACTION_REJECTED", message: "\(actionErr)"))
        } catch {
            return SandboxStepResult(ops: [], error: SandboxError(code: "RPC_DECODE_FAILED", message: error.localizedDescription))
        }
    }

    public func mount(
        contextId: String,
        code: String,
        definitions: [String: String]? = nil,
        componentResults: [String: ComponentResultEnvelope]? = nil,
        widgetState: [String: PropValue]? = nil,
        hostContext: HostContext = HostContext()
    ) async -> SandboxStepResult {
        struct MountReq: Encodable {
            let method = "mount"
            let contextId: String
            let code: String
            let definitions: [String: String]?
            let componentResults: [String: ComponentResultEnvelope]?
            let widgetState: [String: PropValue]?
            let hostContext: HostContext
        }
        return await sendRPC(
            MountReq(
                contextId: contextId,
                code: code,
                definitions: definitions,
                componentResults: componentResults,
                widgetState: widgetState,
                hostContext: hostContext
            ),
            isUserInteraction: false
        )
    }

    public func updateGeneration(
        contextId: String,
        generation: Int,
        code: String,
        definitions: [String: String]? = nil,
        hostContext: HostContext? = nil,
        componentResults: [String: ComponentResultEnvelope]? = nil
    ) async -> SandboxStepResult {
        struct UpdateGenReq: Encodable {
            let method = "updateGeneration"
            let contextId: String
            let generation: Int
            let code: String
            let definitions: [String: String]?
            let hostContext: HostContext?
            let componentResults: [String: ComponentResultEnvelope]?
        }
        return await sendRPC(
            UpdateGenReq(
                contextId: contextId,
                generation: generation,
                code: code,
                definitions: definitions,
                hostContext: hostContext,
                componentResults: componentResults
            ),
            isUserInteraction: false
        )
    }

    public func updateComponentResults(
        contextId: String,
        componentResults: [String: ComponentResultEnvelope]
    ) async -> SandboxStepResult {
        struct UpdateAsyncReq: Encodable {
            let method = "updateComponentResults"
            let contextId: String
            let componentResults: [String: ComponentResultEnvelope]
        }
        return await sendRPC(
            UpdateAsyncReq(contextId: contextId, componentResults: componentResults),
            isUserInteraction: false
        )
    }

    public func updateHostContext(
        contextId: String,
        hostContext: HostContext
    ) async -> SandboxStepResult {
        struct UpdateHostContextReq: Encodable {
            let method = "updateHostContext"
            let contextId: String
            let hostContext: HostContext
        }
        return await sendRPC(
            UpdateHostContextReq(contextId: contextId, hostContext: hostContext),
            isUserInteraction: false
        )
    }

    public func dispatchCallback(
        contextId: String,
        callbackId: Int,
        args: [PropValue] = [],
        isUserInteraction: Bool = true
    ) async -> SandboxStepResult {
        struct DispatchReq: Encodable {
            let method = "dispatchCallback"
            let contextId: String
            let callbackId: Int
            let args: [PropValue]
            let isUserInteraction: Bool
        }
        return await sendRPC(
            DispatchReq(
                contextId: contextId,
                callbackId: callbackId,
                args: args,
                isUserInteraction: isUserInteraction
            ),
            isUserInteraction: isUserInteraction
        )
    }

    public func unmount(contextId: String) async {
        struct UnmountReq: Encodable {
            let method = "unmount"
            let contextId: String
        }
        _ = await sendRPC(UnmountReq(contextId: contextId))
    }

    /// Exports a bounded copy of persisted `mdx-signals` widget state for the given mounted context (watchdog-guarded).
    public func exportWidgetState(contextId: String) async -> [String: PropValue]? {
        struct SnapshotReq: Encodable {
            let method = "exportWidgetState"
            let contextId: String
        }
        struct SnapshotResp: Decodable {
            let state: [String: PropValue]?
        }
        guard let reqData = try? encoder.encode(SnapshotReq(contextId: contextId)),
              let reqJson = String(data: reqData, encoding: .utf8),
              case let .success(raw) = await sendRawRPC(reqJson),
              !WidgetStateValidator.containsLoneSurrogateEscape(in: raw),
              let data = raw.data(using: .utf8),
              let decoded = try? decoder.decode(SnapshotResp.self, from: data),
              let state = decoded.state,
              (try? WidgetStateValidator.validate(state)) != nil else {
            return nil
        }
        return state
    }

    public func hardenReport() async -> SandboxHardenReport? {
        guard case let .success(raw) = await sendRawRPC("{\"method\":\"hardenReport\"}"),
              let data = raw.data(using: .utf8),
              let report = try? decoder.decode(SandboxHardenReport.self, from: data) else {
            return nil
        }
        return report
    }

    public func contextSummary() async -> SandboxContextSummary? {
        guard case let .success(raw) = await sendRawRPC("{\"method\":\"getContextCount\"}"),
              let data = raw.data(using: .utf8),
              let summary = try? decoder.decode(SandboxContextSummary.self, from: data) else {
            return nil
        }
        return summary
    }

    /// Evaluates a raw JS security probe inside the hardened realm (watchdog-guarded, for test verification).
    public func evaluateSecurityProbe(_ script: String) async -> (succeeded: Bool, errorMessage: String?) {
        let worker = currentWorker()
        return await withCheckedContinuation { continuation in
            let gate = OnceContinuation(continuation)
            let timeoutSeconds = self.watchdogTimeoutSeconds
            let timeoutItem = DispatchWorkItem { [weak self] in
                self?.recycleWorkerIfMatching(worker)
                gate.resume((false, "Security probe exceeded watchdog timeout (\(timeoutSeconds)s)"))
            }
            gate.attachTimeout(timeoutItem)
            DispatchQueue.global(qos: .utility).asyncAfter(
                deadline: .now() + timeoutSeconds,
                execute: timeoutItem
            )
            worker.queue.async {
                let (ctx, _) = worker.ensureBootedLocked()
                guard let ctx else {
                    gate.resume((false, "Sandbox failed to boot"))
                    return
                }
                var caught: String?
                ctx.exceptionHandler = { _, exc in
                    caught = exc?.toString() ?? "JS exception"
                }
                _ = ctx.evaluateScript(script)
                if let caught {
                    gate.resume((false, caught))
                } else {
                    gate.resume((true, nil))
                }
            }
        }
    }
}
