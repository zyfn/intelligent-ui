import Foundation
import IntelligentUICore

/// A worker owns one serial lane. Only its drain closure is enqueued on GCD.
/// A retired VM may be stuck in JavaScript, so its waiting inputs must be
/// releasable without scheduling more work onto that same DispatchQueue.
final class SandboxWorkQueue: @unchecked Sendable {
    private struct Request: Sendable {
        let bytes: Int
        let deadline: DispatchTime
        let run: @Sendable () -> Void
        let reject: @Sendable (SandboxError) -> Void
    }

    private let queue: DispatchQueue
    private let lock = NSLock()
    private var retired = false
    private var draining = false
    private var waiting: [Request?] = []
    private var head = 0
    private var bytes = 0
    private let maxRequests: Int
    private let maxBytes: Int

    init(label: String, maxRequests: Int = 512, maxBytes: Int = 32 * 1024 * 1024) {
        self.queue = DispatchQueue(label: label, qos: .userInitiated)
        self.maxRequests = maxRequests
        self.maxBytes = maxBytes
    }

    var isRetired: Bool { lock.withLock { retired } }
    var queuedCount: Int { lock.withLock { waiting.count - head } }

    func submit(bytes weight: Int, waitLimit: Double, run: @escaping @Sendable () -> Void,
                reject: @escaping @Sendable (SandboxError) -> Void) {
        lock.lock()
        guard !retired else {
            lock.unlock()
            reject(SandboxError(code: "SANDBOX_CIRCUIT_OPEN", message: "Worker unavailable"))
            return
        }
        guard waiting.count - head < maxRequests, weight >= 0, weight <= maxBytes - bytes else {
            lock.unlock()
            reject(SandboxError(code: "SANDBOX_BUSY", message: "Sandbox queue is at capacity"))
            return
        }
        waiting.append(Request(bytes: weight, deadline: .now() + waitLimit, run: run, reject: reject))
        bytes += weight
        let shouldStart = !draining
        draining = true
        lock.unlock()
        if shouldStart { queue.async { self.drain() } }
    }

    private func next() -> Request? {
        lock.withLock {
            guard !retired, head < waiting.count, let job = waiting[head] else {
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
            if DispatchTime.now() > job.deadline {
                job.reject(SandboxError(code: "SANDBOX_QUEUE_TIMEOUT", message: "Sandbox queue wait expired"))
            } else {
                autoreleasepool { job.run() }
            }
        }
    }

    func retire() {
        let outstanding = lock.withLock {
            retired = true
            let result = waiting
            waiting = []
            head = 0
            bytes = 0
            return result
        }
        for job in outstanding {
            job?.reject(SandboxError(code: "SANDBOX_RECYCLED", message: "Worker retired before execution"))
        }
    }
}
