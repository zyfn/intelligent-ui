/**
 * Browser one-shot user-interaction capability gate.
 * Captures trusted DOM gestures (`event.isTrusted && navigator.userActivation?.isActive`),
 * enforces single consumption, auto-revokes unclaimed capabilities on the next macrotask,
 * and revokes all capabilities immediately when the document becomes hidden.
 */
export interface WebInteractionToken {
  readonly id: string;
}

interface CapabilityRecord {
  consumed: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

export interface BrowserGestureEventLike {
  readonly isTrusted?: boolean;
  readonly nativeEvent?: { readonly isTrusted?: boolean };
}

function makeTokenId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `cap_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
}

export class WebInteractionCapabilityGate {
  private readonly records = new WeakMap<WebInteractionToken, CapabilityRecord>();
  private readonly activeTokens = new Set<WebInteractionToken>();
  private readonly onVisibilityChange: (() => void) | null;
  private listenerAttached = false;

  constructor() {
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      this.onVisibilityChange = () => {
        if (document.hidden) {
          this.revokeAll();
        }
      };
      this.attachVisibilityListener();
    } else {
      this.onVisibilityChange = null;
    }
  }

  private attachVisibilityListener(): void {
    if (
      !this.listenerAttached &&
      this.onVisibilityChange &&
      typeof document !== "undefined" &&
      typeof document.addEventListener === "function"
    ) {
      document.addEventListener("visibilitychange", this.onVisibilityChange);
      this.listenerAttached = true;
    }
  }

  /**
   * Mints a single-use capability token only when the DOM event is trusted (`isTrusted === true`)
   * and (when available) browser `navigator.userActivation.isActive` is true while visible.
   */
  captureFromEvent(event?: BrowserGestureEventLike | null): WebInteractionToken | null {
    this.attachVisibilityListener();
    if (typeof document !== "undefined" && document.hidden) {
      return null;
    }
    const native = event?.nativeEvent ?? event;
    if (!native || native.isTrusted !== true) {
      return null;
    }
    const nav = typeof navigator !== "undefined"
      ? (navigator as Navigator & { userActivation?: { readonly isActive?: boolean } })
      : undefined;
    if (nav?.userActivation && nav.userActivation.isActive === false) {
      return null;
    }

    const token: WebInteractionToken = Object.freeze({ id: makeTokenId() });
    const record: CapabilityRecord = {
      consumed: false,
      timer: setTimeout(() => {
        this.revoke(token);
      }, 0),
    };
    this.records.set(token, record);
    this.activeTokens.add(token);
    return token;
  }

  /** Consumes a previously captured capability at most once. Returns `true` only on first use. */
  consume(token: WebInteractionToken | null | undefined): boolean {
    if (!token) return false;
    const record = this.records.get(token);
    if (!record || record.consumed) return false;
    record.consumed = true;
    if (record.timer !== null) {
      clearTimeout(record.timer);
      record.timer = null;
    }
    this.activeTokens.delete(token);
    return true;
  }

  revoke(token: WebInteractionToken | null | undefined): void {
    if (!token) return;
    const record = this.records.get(token);
    if (record) {
      record.consumed = true;
      if (record.timer !== null) {
        clearTimeout(record.timer);
        record.timer = null;
      }
    }
    this.activeTokens.delete(token);
  }

  revokeAll(): void {
    for (const token of [...this.activeTokens]) {
      this.revoke(token);
    }
  }

  dispose(): void {
    this.revokeAll();
    if (
      this.listenerAttached &&
      this.onVisibilityChange &&
      typeof document !== "undefined" &&
      typeof document.removeEventListener === "function"
    ) {
      document.removeEventListener("visibilitychange", this.onVisibilityChange);
      this.listenerAttached = false;
    }
  }
}
