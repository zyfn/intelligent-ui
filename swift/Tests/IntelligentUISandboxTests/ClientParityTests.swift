import Foundation
import IntelligentUICore
@testable import IntelligentUISandbox
import XCTest

final class ClientParityTests: XCTestCase {
    func testG2ActionFallbackPrivilegeEscalationBlocked() {
        let escalated = ActionEnvelope(
            type: "copy",
            payload: ["text": .string("hello")],
            fallbackAction: ActionEnvelope(
                type: "open_url",
                payload: ["url": .string("https://example.com")]
            )
        )
        XCTAssertThrowsError(try ActionValidator.validate(escalated, isUserInteraction: true)) { error in
            XCTAssertEqual(
                error as? ActionValidationError,
                .fallbackPrivilegeEscalation(from: "copy", to: "open_url")
            )
        }

        // Privileged -> non-privileged downgrade remains allowed
        let downgrade = ActionEnvelope(
            type: "open_url",
            payload: ["url": .string("https://example.com")],
            fallbackAction: ActionEnvelope(
                type: "copy",
                payload: ["text": .string("https://example.com")]
            )
        )
        XCTAssertNoThrow(try ActionValidator.validate(downgrade, isUserInteraction: true))
    }

    func testG5ProgramStateValidatorCountsArrayElementsTowardMaxKeys() {
        let items = (0..<128).map { PropValue.number(Double($0)) }
        // 1 object key ("items") + 128 array elements = 129 entries > 128
        let oversized: [String: PropValue] = ["items": .array(items)]
        XCTAssertThrowsError(try ProgramStateValidator.validate(oversized)) { error in
            XCTAssertEqual(error as? StateValidationError, .maxKeysExceeded(limit: 128))
        }

        let boundary: [String: PropValue] = ["items": .array(Array(items.prefix(127)))]
        XCTAssertNoThrow(try ProgramStateValidator.validate(boundary))
    }

    func testG7SandboxWatchdogPausesWhileBackgroundedAndResumesOnForeground() async {
        let watchdog = SandboxWatchdog(observeLifecycle: false)
        let fired = OSAllocatedLockedFlag()
        _ = watchdog.schedule(seconds: 0.08) {
            fired.setTrue()
        }

        // Background immediately before deadline
        watchdog.setBackgrounded(true)
        try? await Task.sleep(for: .milliseconds(160))
        XCTAssertFalse(fired.value, "Watchdog must not fire while application is backgrounded")

        // Foreground resumes remaining budget
        watchdog.setBackgrounded(false)
        try? await Task.sleep(for: .milliseconds(160))
        XCTAssertTrue(fired.value, "Watchdog must fire after foregrounding resumes remaining budget")
    }

    func testG7AndG9PrewarmTimeoutQuarantineAndQueueCoalescing() async {
        let sandbox = JavaScriptCoreSandbox(
            queueLabel: "test.parity.quarantine.\(UUID().uuidString)",
            watchdogTimeoutSeconds: 0.15
        )
        await sandbox.prewarm()

        // 1. Trigger a real JS hang (no __budget loop) to trip watchdog timeout on controller A
        let badCtrl = ProgramSessionController(contextId: "bad-\(UUID().uuidString)", sandbox: sandbox)
        let hangPayload = UIProgramPayload(
            programId: "hang-prog",
            generation: 1,
            code: "while(true){}",
            fallbackMarkdown: "hang fallback"
        )
        let badStore = await badCtrl.load(payload: hangPayload)
        XCTAssertEqual(badStore.surfaceState.lastError?.code, "SANDBOX_TIMEOUT")
        let quarantined = await badCtrl.isPermanentlyFailed
        XCTAssertTrue(quarantined, "Timed-out controller must enter permanent quarantine")

        // Repeated loads for the same programId short-circuit instantaneously without re-hanging
        let start = Date()
        _ = await badCtrl.load(payload: UIProgramPayload(
            programId: "hang-prog",
            generation: 2,
            code: "while(true){}",
            fallbackMarkdown: "hang fallback"
        ))
        XCTAssertLessThan(Date().timeIntervalSince(start), 0.1)

        // 2. Healthy sibling controller on the same sandbox still works cleanly and coalesces bursts
        let healthyCtrl = ProgramSessionController(contextId: "ok-\(UUID().uuidString)", sandbox: sandbox)
        async let r1 = healthyCtrl.load(payload: UIProgramPayload(
            programId: "stream-prog",
            generation: 1,
            code: #"__iui.render(() => __iui.jsx("text", null, "gen1"));"#,
            fallbackMarkdown: "gen1"
        ))
        async let r2 = healthyCtrl.load(payload: UIProgramPayload(
            programId: "stream-prog",
            generation: 2,
            code: #"__iui.render(() => __iui.jsx("text", null, "gen2"));"#,
            fallbackMarkdown: "gen2"
        ))
        async let r3 = healthyCtrl.load(payload: UIProgramPayload(
            programId: "stream-prog",
            generation: 3,
            code: #"__iui.render(() => __iui.jsx("text", null, "gen3"));"#,
            fallbackMarkdown: "gen3"
        ))
        _ = await (r1, r2, r3)
        let finalStore = await healthyCtrl.store
        XCTAssertEqual(finalStore.exportMarkdown(), "gen3")
        await healthyCtrl.unmount()
    }

    func testG10LiveUpdateProgramStateSyncsAndResetsWithoutRemount() async {
        let sandbox = JavaScriptCoreSandbox(queueLabel: "test.parity.g10.\(UUID().uuidString)")
        let ctrl = ProgramSessionController(contextId: "g10-\(UUID().uuidString)", sandbox: sandbox)
        let payload = UIProgramPayload(
            programId: "g10-prog",
            generation: 1,
            code: """
            let renders = 0;
            __iui.render(() => {
              renders += 1;
              const id = __iui.useId();
              const [count] = __iui.useState(10, { key: "count" });
              return __iui.jsx("text", null, count + "|" + renders + "|" + (typeof id === "string" && id.length > 0));
            });
            """,
            fallbackMarkdown: "g10 fallback"
        )

        let s1 = await ctrl.load(payload: payload)
        XCTAssertEqual(s1.exportMarkdown(), "10|1|true")

        // 1. Live external state push updates mounted tree in place
        let s2 = await ctrl.updateProgramState(["count": .number(77)])
        XCTAssertEqual(s2.exportMarkdown(), "77|2|true")

        // 2. Identical state skips re-render
        let s3 = await ctrl.updateProgramState(["count": .number(77)])
        XCTAssertEqual(s3.exportMarkdown(), "77|2|true")

        // 3. Empty external snapshot resets active keyed state back to default (10)
        let s4 = await ctrl.updateProgramState([:])
        XCTAssertEqual(s4.exportMarkdown(), "10|3|true")

        // 4. Oversized state is rejected cleanly on Swift side without corrupting live state
        let oversizedItems = (0..<128).map { PropValue.number(Double($0)) }
        let bad = await sandbox.updateProgramState(contextId: ctrl.contextId, programState: ["items": .array(oversizedItems)])
        XCTAssertEqual(bad.error?.code, "STATE_QUOTA_REJECTED")
        let exported = await ctrl.exportProgramState()
        XCTAssertEqual(exported["count"], .number(10))

        await ctrl.unmount()
    }

    func testAuditUnmountFullResetAndStaleWhileErrorDefinitionRetention() async {
        let sandbox = JavaScriptCoreSandbox(queueLabel: "test.parity.audit.\(UUID().uuidString)")
        let ctrl = ProgramSessionController(contextId: "audit-\(UUID().uuidString)", sandbox: sandbox)

        // 1. Mount gen 5 with a definition, unmount, then mount gen 1 -> must NOT be dropped as stale & must resend definition
        let defCode = #"return function Greet(p) { return __iui.jsx("text", null, "hi:" + p.name); };"#
        let gen5 = UIProgramPayload(
            programId: "prog-reset",
            generation: 5,
            code: #"__iui.render(() => __iui.jsx(__iui.components.Greet, { name: "A" }));"#,
            definitions: ["Greet": defCode],
            fallbackMarkdown: "fb"
        )
        let s5 = await ctrl.load(payload: gen5)
        XCTAssertEqual(s5.exportMarkdown(), "hi:A")

        await ctrl.unmount()

        let gen1 = UIProgramPayload(
            programId: "prog-reset",
            generation: 1,
            code: #"__iui.render(() => __iui.jsx(__iui.components.Greet, { name: "B" }));"#,
            definitions: ["Greet": defCode],
            fallbackMarkdown: "fb"
        )
        let s1 = await ctrl.load(payload: gen1)
        XCTAssertEqual(s1.exportMarkdown(), "hi:B", "After unmount(), same programId at lower generation must mount fresh with resent definitions")

        // 2. Failed streaming frame carrying a new definition retains that definition for the subsequent frame
        let badGen2 = UIProgramPayload(
            programId: "prog-reset",
            generation: 2,
            code: #"__iui.render(() => { throw new Error("transient-stream-err"); });"#,
            definitions: ["BadgeBox": #"return function BadgeBox() { return __iui.jsx("text", null, "retained-def"); };"#],
            fallbackMarkdown: "fb"
        )
        let sBad = await ctrl.load(payload: badGen2)
        XCTAssertEqual(sBad.exportMarkdown(), "hi:B", "Stale-while-error preserves previous valid tree")

        // Gen 3 uses BadgeBox without resending definitions (simulating server deduplication)
        let goodGen3 = UIProgramPayload(
            programId: "prog-reset",
            generation: 3,
            code: #"__iui.render(() => __iui.jsx(__iui.components.BadgeBox, null));"#,
            fallbackMarkdown: "fb"
        )
        let sGood = await ctrl.load(payload: goodGen3)
        XCTAssertEqual(sGood.exportMarkdown(), "retained-def", "Definitions from failed frame must be retained and forwarded")

        await ctrl.unmount()
    }
}

private final class OSAllocatedLockedFlag: @unchecked Sendable {
    private let lock = NSLock()
    private var flag = false

    var value: Bool {
        lock.withLock { flag }
    }

    func setTrue() {
        lock.withLock { flag = true }
    }
}
