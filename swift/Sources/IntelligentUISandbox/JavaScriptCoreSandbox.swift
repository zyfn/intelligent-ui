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
    private var cancelTimeout: (@Sendable () -> Void)?

    init(_ continuation: CheckedContinuation<Value, Never>) {
        self.continuation = continuation
    }

    func attachTimeoutCancel(_ cancel: @escaping @Sendable () -> Void) {
        lock.lock()
        if completed {
            lock.unlock()
            cancel()
        } else {
            cancelTimeout = cancel
            lock.unlock()
        }
    }

    // Claim completion *before* any timeout side effects. A timer already
    // dequeued by GCD can race cancellation after a successful return.
    func finish(_ result: () -> Value) {
        lock.lock()
        guard !completed else {
            lock.unlock()
            return
        }
        completed = true
        let cancel = cancelTimeout
        cancelTimeout = nil
        // If the watchdog wins, retire the lane before the execution
        // thread is allowed to dequeue another request.
        let value = result()
        lock.unlock()
        cancel?()
        continuation.resume(returning: value)
    }
}

/// Encapsulates a single serial DispatchQueue + JSVirtualMachine + JSContext so watchdog
/// timeouts can cleanly detach a hung VM and swap in a fresh healthy worker without deadlocking.
private final class JSCWorker: @unchecked Sendable {
    let id: Int
    let queue: SandboxWorkQueue
    private var vm: JSVirtualMachine?
    private var context: JSContext?
    private var bridge: JSValue?
    private var bootError: SandboxError?

    init(id: Int, queueLabel: String, activeClock: @escaping @Sendable () -> Double) {
        self.id = id
        self.queue = SandboxWorkQueue(label: "\(queueLabel).\(id)", activeClock: activeClock)
    }

    func ensureBootedLocked() -> (JSContext?, JSValue?, SandboxError?) {
        if let context, let bridge { return (context, bridge, nil) }
        if let bootError { return (nil, nil, bootError) }

        guard let url = Bundle.module.url(forResource: "sandbox-runtime", withExtension: "js"),
              let runtimeSource = try? String(contentsOf: url, encoding: .utf8) else {
            let err = SandboxError(
                code: "RUNTIME_BUNDLE_MISSING",
                message: "Embedded sandbox-runtime.js resource could not be loaded"
            )
            bootError = err
            return (nil, nil, err)
        }

        let newVM = JSVirtualMachine()
        guard let ctx = JSContext(virtualMachine: newVM) else {
            let err = SandboxError(code: "JSC_INIT_FAILED", message: "Failed to allocate JSContext")
            bootError = err
            return (nil, nil, err)
        }

        var uncaught: String?
        ctx.exceptionHandler = { _, exception in
            uncaught = exception?.toString() ?? "Unknown JavaScript exception"
        }

        ctx.evaluateScript(runtimeSource, withSourceURL: url)
        if let uncaught {
            let err = SandboxError(code: "RUNTIME_BOOT_ERROR", message: uncaught)
            bootError = err
            return (nil, nil, err)
        }

        guard let capturedBridge = ctx.objectForKeyedSubscript("__IUI_SANDBOX__"),
              !capturedBridge.isUndefined, !capturedBridge.isNull else {
            let err = SandboxError(code: "BRIDGE_MISSING", message: "__IUI_SANDBOX__ unavailable after boot")
            bootError = err
            return (nil, nil, err)
        }
        // Detach bridge from globalThis so untrusted code cannot see or invoke other contexts.
        _ = ctx.evaluateScript("delete globalThis.__IUI_SANDBOX__;")

        self.vm = newVM
        self.context = ctx
        self.bridge = capturedBridge
        return (ctx, capturedBridge, nil)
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
    private let watchdog = SandboxWatchdog()
    private let workerLock = NSLock()
    private var nextWorkerId = 1
    private var activeWorker: JSCWorker
    private var recentRecycleTimestamps: [Date] = []

    public init(
        queueLabel: String = "dev.intelligentui.sandbox.jsc",
        watchdogTimeoutSeconds: Double = ProgramStateLimits.watchdogTimeoutSeconds
    ) {
        self.queueLabel = queueLabel
        self.watchdogTimeoutSeconds = watchdogTimeoutSeconds.isFinite
            ? max(0, watchdogTimeoutSeconds) : ProgramStateLimits.watchdogTimeoutSeconds
        let clock: @Sendable () -> Double = { [weak watchdog] in
            watchdog?.activeNow() ?? Date().timeIntervalSinceReferenceDate
        }
        self.activeWorker = JSCWorker(id: 0, queueLabel: queueLabel, activeClock: clock)
    }

    /// Eagerly boots the active `JSVirtualMachine` and evaluates `sandbox-runtime.js` before the first render.
    public func prewarm() async {
        _ = await execute(bytes: 0, failure: { _ in false }) { worker in
            let (ctx, bridge, _) = worker.ensureBootedLocked()
            return ctx != nil && bridge != nil
        }
    }

    private func currentWorker() -> JSCWorker {
        let current = workerLock.withLock { activeWorker }
        guard current.queue.isRetired else { return current }
        // An open circuit can recover after its original sliding window.
        _ = recycleWorkerIfMatching(current)
        return workerLock.withLock { activeWorker }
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
        let clock: @Sendable () -> Double = { [weak watchdog] in
            watchdog?.activeNow() ?? Date().timeIntervalSinceReferenceDate
        }
        activeWorker = JSCWorker(id: id, queueLabel: queueLabel, activeClock: clock)
        return true
    }

    private func execute<Value: Sendable>(
        bytes: Int,
        failure: @escaping @Sendable (SandboxError) -> Value,
        run: @escaping @Sendable (JSCWorker) -> Value
    ) async -> Value {
        // Only a request rejected before execution is safe to retry. Never
        // repeat a timed-out command or an error returned by the VM.
        var result = await enqueue(worker: currentWorker(), bytes: bytes, run: run)
        if case .failure(let error) = result, error.code == "SANDBOX_RECYCLED" {
            result = await enqueue(worker: currentWorker(), bytes: bytes, run: run)
        }
        switch result {
        case .success(let value): return value
        case .failure(let error): return failure(error)
        }
    }

    private func enqueue<Value: Sendable>(
        worker: JSCWorker, bytes: Int,
        run: @escaping @Sendable (JSCWorker) -> Value
    ) async -> Result<Value, SandboxError> {
        let seconds = watchdogTimeoutSeconds
        return await withCheckedContinuation { continuation in
            let gate = OnceContinuation(continuation)
            worker.queue.submit(bytes: bytes, waitLimit: max(1, seconds), run: { [weak self] in
                // Start the background-aware execution watchdog only after the worker has
                // actually acquired the request. Waiting has its own limit.
                if let watchdog = self?.watchdog {
                    let timerId = watchdog.schedule(seconds: seconds) { [weak self, weak gate, weak worker] in
                        guard let gate, let worker else { return }
                        gate.finish {
                            let recycled = self?.recycleWorkerIfMatching(worker) ?? false
                            worker.queue.retire(circuitOpen: !recycled)
                            let error = recycled
                                ? SandboxError(code: "SANDBOX_TIMEOUT", message: "Sandbox execution exceeded watchdog timeout (\(seconds)s)")
                                : SandboxError(code: "SANDBOX_CIRCUIT_OPEN", message: "Sandbox recycle rate limit exceeded")
                            return .failure(error)
                        }
                    }
                    gate.attachTimeoutCancel { watchdog.cancel(timerId) }
                }
                let value = run(worker)
                gate.finish { .success(value) }
            }, reject: { error in gate.finish { .failure(error) } })
        }
    }

    private func sendRawRPC(_ reqJson: String) async -> Result<String, SandboxError> {
        await execute(bytes: reqJson.utf8.count, failure: { .failure($0) }) { worker in
            let (ctx, bridge, bootErr) = worker.ensureBootedLocked()
            guard let ctx, let bridge else {
                return .failure(bootErr ?? SandboxError(code: "RUNTIME_BOOT_ERROR", message: "Sandbox failed to boot"))
            }
            var caught: String?
            ctx.exceptionHandler = { _, exception in caught = exception?.toString() ?? "JavaScript exception" }
            defer { ctx.exceptionHandler = nil }
            let rawReturn = bridge.invokeMethod("handleMessage", withArguments: [reqJson])
            if let caught { return .failure(SandboxError(code: "JSC_EXCEPTION", message: caught)) }
            guard let raw = rawReturn?.toString() else {
                return .failure(SandboxError(code: "RPC_EMPTY_RESPONSE", message: "Sandbox returned empty response"))
            }
            if raw.utf8.count > Self.maxRPCResponseBytes {
                return .failure(SandboxError(code: "RPC_PAYLOAD_TOO_LARGE", message: "Sandbox response exceeded \(Self.maxRPCResponseBytes) bytes"))
            }
            return .success(raw)
        }
    }

    private func sendRPC<Request: Encodable>(_ request: Request, isUserInteraction: Bool = false) async -> SandboxStepResult {
        guard let reqData = try? JSONEncoder().encode(request),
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
        if respData.contains(0x5C), ProgramStateValidator.containsLoneSurrogateEscape(in: rawStr) {
            return SandboxStepResult(
                ops: [],
                error: SandboxError(
                    code: "STATE_LONE_SURROGATE",
                    message: "Sandbox response contained unpaired UTF-16 surrogate"
                )
            )
        }

        do {
            let decoded = try JSONDecoder().decode(SandboxStepResult.self, from: respData)

            // Defense-in-depth Swift-side validation of persisted program state quota & actions
            if let state = decoded.programState {
                _ = try ProgramStateValidator.validate(state)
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
        programState: [String: PropValue]? = nil,
        hostContext: HostContext = HostContext()
    ) async -> SandboxStepResult {
        struct MountReq: Encodable {
            let method = "mount"
            let contextId: String
            let code: String
            let definitions: [String: String]?
            let componentResults: [String: ComponentResultEnvelope]?
            let programState: [String: PropValue]?
            let hostContext: HostContext
        }
        return await sendRPC(
            MountReq(
                contextId: contextId,
                code: code,
                definitions: definitions,
                componentResults: componentResults,
                programState: programState,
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
        struct UpdateComponentResultsReq: Encodable {
            let method = "updateComponentResults"
            let contextId: String
            let componentResults: [String: ComponentResultEnvelope]
        }
        return await sendRPC(
            UpdateComponentResultsReq(contextId: contextId, componentResults: componentResults),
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

    public func updateProgramState(
        contextId: String,
        programState: [String: PropValue]
    ) async -> SandboxStepResult {
        do {
            _ = try ProgramStateValidator.validate(programState)
        } catch let stateErr as StateValidationError {
            return SandboxStepResult(ops: [], error: SandboxError(code: "STATE_QUOTA_REJECTED", message: "\(stateErr)"))
        } catch {
            return SandboxStepResult(ops: [], error: SandboxError(code: "STATE_VALIDATION_FAILED", message: error.localizedDescription))
        }
        struct UpdateProgramStateReq: Encodable {
            let method = "updateProgramState"
            let contextId: String
            let programState: [String: PropValue]
        }
        return await sendRPC(
            UpdateProgramStateReq(contextId: contextId, programState: programState),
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

    /// Exports a bounded copy of persisted flat `programState` for the given mounted context (watchdog-guarded).
    public func exportProgramState(contextId: String) async -> [String: PropValue]? {
        struct SnapshotReq: Encodable {
            let method = "exportProgramState"
            let contextId: String
        }
        struct SnapshotResp: Decodable {
            let state: [String: PropValue]?
        }
        guard let reqData = try? JSONEncoder().encode(SnapshotReq(contextId: contextId)),
              let reqJson = String(data: reqData, encoding: .utf8),
              case let .success(raw) = await sendRawRPC(reqJson),
              !ProgramStateValidator.containsLoneSurrogateEscape(in: raw),
              let data = raw.data(using: .utf8),
              let decoded = try? JSONDecoder().decode(SnapshotResp.self, from: data),
              let state = decoded.state,
              (try? ProgramStateValidator.validate(state)) != nil else {
            return nil
        }
        return state
    }

    public func hardenReport() async -> SandboxHardenReport? {
        guard case let .success(raw) = await sendRawRPC("{\"method\":\"hardenReport\"}"),
              let data = raw.data(using: .utf8),
              let report = try? JSONDecoder().decode(SandboxHardenReport.self, from: data) else {
            return nil
        }
        return report
    }

    public func contextSummary() async -> SandboxContextSummary? {
        guard case let .success(raw) = await sendRawRPC("{\"method\":\"getContextCount\"}"),
              let data = raw.data(using: .utf8),
              let summary = try? JSONDecoder().decode(SandboxContextSummary.self, from: data) else {
            return nil
        }
        return summary
    }

    /// Evaluates a raw JS security probe inside the hardened realm (watchdog-guarded, for test verification).
    public func evaluateSecurityProbe(_ script: String) async -> (succeeded: Bool, errorMessage: String?) {
        await execute(bytes: script.utf8.count, failure: { (false, $0.message) }) { worker in
            let (ctx, _, _) = worker.ensureBootedLocked()
            guard let ctx else { return (false, "Sandbox failed to boot") }
            var caught: String?
            ctx.exceptionHandler = { _, exception in caught = exception?.toString() ?? "JS exception" }
            defer { ctx.exceptionHandler = nil }
            _ = ctx.evaluateScript(script)
            return (caught == nil, caught)
        }
    }
}
