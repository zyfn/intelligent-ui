import Foundation
import IntelligentUICore

/// A worker owns one serial lane. Only its drain closure is enqueued on GCD.
/// A retired VM may be stuck in JavaScript, so its waiting inputs must be
/// releasable without scheduling more work onto that same DispatchQueue.
final class SandboxWorkQueue: @unchecked Sendable {
    private struct Request: Sendable {
        let bytes: Int
        let deadline: Double
        let run: @Sendable () -> Void
        let reject: @Sendable (SandboxError) -> Void
    }

    private let queue: DispatchQueue
    private let activeClock: @Sendable () -> Double
    private let lock = NSLock()
    private var retirement: SandboxError?
    private var draining = false
    private var waiting: [Request?] = []
    private var head = 0
    private var bytes = 0
    private let maxRequests: Int
    private let maxBytes: Int

    init(
        label: String,
        maxRequests: Int = 512,
        maxBytes: Int = 32 * 1024 * 1024,
        activeClock: @escaping @Sendable () -> Double = { Date().timeIntervalSinceReferenceDate }
    ) {
        self.queue = DispatchQueue(label: label, qos: .userInitiated)
        self.maxRequests = maxRequests
        self.maxBytes = maxBytes
        self.activeClock = activeClock
    }

    var isRetired: Bool { lock.withLock { retirement != nil } }
    var queuedCount: Int { lock.withLock { waiting.count - head } }

    func submit(bytes weight: Int, waitLimit: Double, run: @escaping @Sendable () -> Void,
                reject: @escaping @Sendable (SandboxError) -> Void) {
        lock.lock()
        if let retirement {
            lock.unlock()
            reject(retirement)
            return
        }
        guard waiting.count - head < maxRequests, weight >= 0, weight <= maxBytes - bytes else {
            lock.unlock()
            reject(SandboxError(code: "SANDBOX_BUSY", message: "Sandbox queue is at capacity"))
            return
        }
        waiting.append(Request(bytes: weight, deadline: activeClock() + waitLimit, run: run, reject: reject))
        bytes += weight
        let shouldStart = !draining
        draining = true
        lock.unlock()
        if shouldStart { queue.async { self.drain() } }
    }

    private func next() -> Request? {
        lock.withLock {
            guard retirement == nil, head < waiting.count, let job = waiting[head] else {
                draining = false
                return nil
            }
            bytes -= job.bytes
            waiting[head] = nil
            head += 1
            if head == waiting.count || (head >= 64 && head * 2 >= waiting.count) {
                waiting.removeFirst(head)
                head = 0
            }
            return job
        }
    }

    private func drain() {
        while let job = next() {
            if activeClock() > job.deadline {
                job.reject(SandboxError(code: "SANDBOX_QUEUE_TIMEOUT", message: "Sandbox queue wait expired"))
            } else {
                autoreleasepool { job.run() }
            }
        }
    }

    func retire(circuitOpen: Bool = false) {
        let reason = circuitOpen
            ? SandboxError(code: "SANDBOX_CIRCUIT_OPEN", message: "Sandbox recycle rate limit exceeded")
            : SandboxError(code: "SANDBOX_RECYCLED", message: "Worker retired before execution")
        let outstanding = lock.withLock {
            retirement = reason
            let result = waiting
            waiting = []
            head = 0
            bytes = 0
            return result
        }
        for job in outstanding {
            job?.reject(reason)
        }
    }
}
