import Foundation

/// Background-aware watchdog timer for `JavaScriptCoreSandbox`.
/// Suspends active execution timers while the host application is backgrounded and resumes
/// them with their remaining budget upon foregrounding so app suspension never false-kills
/// healthy sandbox executions. Observes iOS lifecycle notifications by raw name without
/// importing UIKit to preserve the `IntelligentUISandbox` layer boundary.
final class SandboxWatchdog: @unchecked Sendable {
    private final class Entry {
        var remainingSeconds: Double
        var startedAt: Date?
        var workItem: DispatchWorkItem?
        let onTimeout: @Sendable () -> Void

        init(remainingSeconds: Double, onTimeout: @escaping @Sendable () -> Void) {
            self.remainingSeconds = remainingSeconds
            self.onTimeout = onTimeout
        }
    }

    private let lock = NSLock()
    private var nextId: UInt64 = 1
    private var entries: [UInt64: Entry] = [:]
    private var backgrounded = false
    private var pausedAt: Date?
    private var accumulatedPausedSeconds: Double = 0
    private var observers: [NSObjectProtocol] = []

    init(observeLifecycle: Bool = true) {
        if observeLifecycle {
            let center = NotificationCenter.default
            let bgName = Notification.Name("UIApplicationDidEnterBackgroundNotification")
            let fgName = Notification.Name("UIApplicationWillEnterForegroundNotification")
            let bgObs = center.addObserver(forName: bgName, object: nil, queue: nil) { [weak self] _ in
                self?.setBackgrounded(true)
            }
            let fgObs = center.addObserver(forName: fgName, object: nil, queue: nil) { [weak self] _ in
                self?.setBackgrounded(false)
            }
            observers = [bgObs, fgObs]
        }
    }

    deinit {
        let center = NotificationCenter.default
        for obs in observers {
            center.removeObserver(obs)
        }
        cancelAll()
    }

    /// Foreground-only monotonic clock (seconds) frozen while the app is backgrounded.
    func activeNow() -> Double {
        lock.withLock {
            let ref = (pausedAt ?? Date()).timeIntervalSinceReferenceDate
            return ref - accumulatedPausedSeconds
        }
    }

    func setBackgrounded(_ isBackgrounded: Bool) {
        var itemsToCancel: [DispatchWorkItem] = []
        var itemsToArm: [(Double, DispatchWorkItem)] = []

        lock.lock()
        if backgrounded == isBackgrounded {
            lock.unlock()
            return
        }
        backgrounded = isBackgrounded
        let now = Date()
        if isBackgrounded {
            pausedAt = now
            for entry in entries.values {
                if let item = entry.workItem {
                    itemsToCancel.append(item)
                    entry.workItem = nil
                }
                if let startedAt = entry.startedAt {
                    let elapsed = max(0, now.timeIntervalSince(startedAt))
                    entry.remainingSeconds = max(0, entry.remainingSeconds - elapsed)
                    entry.startedAt = nil
                }
            }
        } else {
            if let pausedAt {
                accumulatedPausedSeconds += max(0, now.timeIntervalSince(pausedAt))
                self.pausedAt = nil
            }
            for (id, entry) in entries {
                let item = makeWorkItemLocked(id: id, entry: entry)
                entry.startedAt = now
                entry.workItem = item
                itemsToArm.append((entry.remainingSeconds, item))
            }
        }
        lock.unlock()

        for item in itemsToCancel {
            item.cancel()
        }
        let globalQueue = DispatchQueue.global(qos: .userInitiated)
        for (delay, item) in itemsToArm {
            globalQueue.asyncAfter(deadline: .now() + delay, execute: item)
        }
    }

    @discardableResult
    func schedule(seconds: Double, onTimeout: @escaping @Sendable () -> Void) -> UInt64 {
        let clamped = seconds.isFinite ? max(0, seconds) : 5.0
        lock.lock()
        let id = nextId
        nextId &+= 1
        let entry = Entry(remainingSeconds: clamped, onTimeout: onTimeout)
        entries[id] = entry
        let scheduledItem: DispatchWorkItem?
        if !backgrounded {
            let item = makeWorkItemLocked(id: id, entry: entry)
            entry.startedAt = Date()
            entry.workItem = item
            scheduledItem = item
        } else {
            scheduledItem = nil
        }
        lock.unlock()

        if let scheduledItem {
            DispatchQueue.global(qos: .userInitiated).asyncAfter(deadline: .now() + clamped, execute: scheduledItem)
        }
        return id
    }

    func cancel(_ id: UInt64) {
        let item: DispatchWorkItem? = lock.withLock {
            guard let entry = entries.removeValue(forKey: id) else { return nil }
            let existing = entry.workItem
            entry.workItem = nil
            return existing
        }
        item?.cancel()
    }

    func cancelAll() {
        let items: [DispatchWorkItem] = lock.withLock {
            let list = entries.values.compactMap(\.workItem)
            entries.removeAll()
            return list
        }
        for item in items {
            item.cancel()
        }
    }

    private func makeWorkItemLocked(id: UInt64, entry: Entry) -> DispatchWorkItem {
        DispatchWorkItem { [weak self] in
            guard let self else { return }
            let callback: (@Sendable () -> Void)? = self.lock.withLock {
                guard !self.backgrounded, let current = self.entries.removeValue(forKey: id) else {
                    return nil
                }
                current.workItem = nil
                return current.onTimeout
            }
            callback?()
        }
    }
}
