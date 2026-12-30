/**
 * Visibility-aware watchdog timer for browser sandbox hosts (`WebWorkerSandboxHost`,
 * `IframeSandboxHost`). Pauses active timers while the document is hidden (`document.hidden`)
 * and resumes them with their remaining budget upon returning to foreground so background tab
 * throttling never false-kills healthy sandboxes.
 */
interface TrackedTimer {
  remainingMs: number;
  startedAt: number | null;
  handle: ReturnType<typeof setTimeout> | null;
  readonly onTimeout: () => void;
}

export class VisibilityAwareWatchdog {
  private readonly timers = new Map<number, TrackedTimer>();
  private nextId = 1;
  private paused = false;
  private disposed = false;
  private readonly onVisibilityChange: (() => void) | null;

  constructor(private readonly now: () => number = () => Date.now()) {
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      this.paused = Boolean(document.hidden);
      this.onVisibilityChange = () => {
        if (document.hidden) {
          this.pauseAll();
        } else {
          this.resumeAll();
        }
      };
      document.addEventListener("visibilitychange", this.onVisibilityChange);
    } else {
      this.onVisibilityChange = null;
    }
  }

  get isPaused(): boolean {
    return this.paused;
  }

  schedule(timeoutMs: number, onTimeout: () => void): number {
    const id = this.nextId++;
    const safeMs = Number.isFinite(timeoutMs) ? Math.max(0, timeoutMs) : 5000;
    const entry: TrackedTimer = {
      remainingMs: safeMs,
      startedAt: null,
      handle: null,
      onTimeout,
    };
    this.timers.set(id, entry);
    if (!this.paused && !this.disposed) {
      this.arm(id, entry);
    }
    return id;
  }

  cancel(id: number): void {
    const entry = this.timers.get(id);
    if (!entry) return;
    if (entry.handle !== null) {
      clearTimeout(entry.handle);
      entry.handle = null;
    }
    this.timers.delete(id);
  }

  clearAll(): void {
    for (const entry of this.timers.values()) {
      if (entry.handle !== null) {
        clearTimeout(entry.handle);
        entry.handle = null;
      }
    }
    this.timers.clear();
  }

  pauseAll(): void {
    if (this.paused) return;
    this.paused = true;
    const current = this.now();
    for (const entry of this.timers.values()) {
      if (entry.handle !== null) {
        clearTimeout(entry.handle);
        entry.handle = null;
      }
      if (entry.startedAt !== null) {
        const elapsed = Math.max(0, current - entry.startedAt);
        entry.remainingMs = Math.max(0, entry.remainingMs - elapsed);
        entry.startedAt = null;
      }
    }
  }

  resumeAll(): void {
    if (!this.paused || this.disposed) return;
    this.paused = false;
    for (const [id, entry] of [...this.timers.entries()]) {
      this.arm(id, entry);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearAll();
    if (this.onVisibilityChange && typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
    }
  }

  private arm(id: number, entry: TrackedTimer): void {
    entry.startedAt = this.now();
    entry.handle = setTimeout(() => {
      this.timers.delete(id);
      entry.handle = null;
      entry.onTimeout();
    }, entry.remainingMs);
  }
}
