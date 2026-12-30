import Foundation
import IntelligentUICore
@testable import IntelligentUISandbox
import Testing

@Test("A burst of short JSC jobs can span several execution budgets without recycling its healthy VM")
func queuedWorkHasOwnBudget() async throws {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.work.budget", watchdogTimeoutSeconds: 0.20)
    let payload = #"__iui.render(()=>__iui.jsx("text",null,"ready"));"#
    let initial = await sandbox.mount(contextId: "retained", code: payload)
    try #require(initial.error == nil)
    let start = Date()
    // Trusted local test harness only. Each job uses a fraction of the
    // configured budget, while their combined service time exceeds it.
    let passed = await withTaskGroup(of: Bool.self) { group in
        for _ in 0..<8 {
            group.addTask {
                let result = await sandbox.evaluateSecurityProbe(
                    "(() => { const until=Date.now()+48; while(Date.now()<until){} })()"
                )
                return result.succeeded
            }
        }
        var count = 0
        for await ok in group where ok { count += 1 }
        return count
    }
    let elapsed = Int(Date().timeIntervalSince(start) * 1000)
    let retained = await sandbox.contextSummary()?.ids.contains("retained") == true
    print("queue-burst jobs=8 workMS=48 watchdogMS=200 ok=\(passed) retained=\(retained) elapsedMS=\(elapsed)")
    #expect(passed == 8)
    #expect(retained)
}

private final class LaneObservations: @unchecked Sendable {
    private let lock = NSLock()
    private var log: [String] = []
    func record(_ message: String) { lock.withLock { log.append(message) } }
    var events: [String] { lock.withLock { log } }
}

@Test("A retired lane rejects every queued request without running it, and has bounded input storage")
func retiredJobsNeverBegin() throws {
    let lane = SandboxWorkQueue(label: "test.worker.retire", maxRequests: 2, maxBytes: 16)
    let entered = DispatchSemaphore(value: 0)
    let release = DispatchSemaphore(value: 0)
    let ended = DispatchSemaphore(value: 0)
    let events = LaneObservations()
    lane.submit(bytes: 2, waitLimit: 2) {
        entered.signal()
        _ = release.wait(timeout: .now() + 2)
        ended.signal()
    } reject: { events.record($0.code) }
    try #require(entered.wait(timeout: .now() + 2) == .success)
    for bytes in [10, 12, 5, 1] {
        lane.submit(bytes: bytes, waitLimit: 2) { events.record("ran") } reject: { events.record($0.code) }
    }
    #expect(lane.queuedCount == 2)
    lane.retire()
    #expect(lane.queuedCount == 0)
    #expect(lane.isRetired)
    release.signal()
    #expect(ended.wait(timeout: .now() + 2) == .success)
    lane.submit(bytes: 1, waitLimit: 1) { events.record("ran") } reject: { events.record($0.code) }
    #expect(events.events == ["SANDBOX_BUSY","SANDBOX_BUSY","SANDBOX_RECYCLED","SANDBOX_RECYCLED","SANDBOX_RECYCLED"])
}

@Test("A real circuit break is terminal even for submissions after retirement")
func circuitRejection() {
    let lane = SandboxWorkQueue(label: "test.worker.circuit")
    let events = LaneObservations()
    lane.retire(circuitOpen: true)
    lane.submit(bytes: 1, waitLimit: 1) { events.record("ran") } reject: { events.record($0.code) }
    #expect(events.events == ["SANDBOX_CIRCUIT_OPEN"])
}

@Test("An expired queue entry cannot execute or recycle a healthy worker")
func expiredRequestsDoNotEnterTheVM() throws {
    let lane = SandboxWorkQueue(label: "test.worker.wait")
    let events = LaneObservations()
    let done = DispatchSemaphore(value: 0)
    lane.submit(bytes: 2, waitLimit: -1) { events.record("ran") } reject: { events.record($0.code) }
    lane.submit(bytes: 2, waitLimit: 2) { events.record("ready"); done.signal() } reject: { events.record($0.code) }
    try #require(done.wait(timeout: .now() + 2) == .success)
    #expect(!lane.isRetired)
    #expect(events.events == ["SANDBOX_QUEUE_TIMEOUT", "ready"])
}

@Test("Queued wait deadlines pause while the active clock is backgrounded")
func queueWaitDeadlinePausesInBackground() throws {
    let watchdog = SandboxWatchdog(observeLifecycle: false)
    let lane = SandboxWorkQueue(label: "test.worker.bgclock", activeClock: { watchdog.activeNow() })
    let entered = DispatchSemaphore(value: 0)
    let release = DispatchSemaphore(value: 0)
    let secondRan = DispatchSemaphore(value: 0)
    let events = LaneObservations()

    lane.submit(bytes: 2, waitLimit: 2) {
        entered.signal()
        _ = release.wait(timeout: .now() + 2)
    } reject: { events.record($0.code) }
    try #require(entered.wait(timeout: .now() + 2) == .success)

    watchdog.setBackgrounded(true)
    lane.submit(bytes: 2, waitLimit: 0.08) {
        events.record("second-ok")
        secondRan.signal()
    } reject: { events.record($0.code) }

    Thread.sleep(forTimeInterval: 0.16)
    watchdog.setBackgrounded(false)
    release.signal()
    try #require(secondRan.wait(timeout: .now() + 2) == .success)
    #expect(events.events == ["second-ok"])
}
