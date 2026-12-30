/**
 * Minimal private timer shim for bare JS engines (Apple JavaScriptCore, Node VM)
 * that lack `setTimeout` / `clearTimeout` required by React's `scheduler` at import time.
 *
 * Must be imported FIRST before `react-reconciler` / `scheduler`.
 * Call `uninstallJscTimerShim()` after reconciler initialization (before `hardenRealm()`)
 * so untrusted program code never sees `setTimeout` / `clearTimeout` on `globalThis`.
 */

type TimerCallback = () => void;

const g = globalThis as Record<string, unknown>;
let installedTimerShim = false;
let nextTimerId = 1;
const pendingTimers = new Map<number, TimerCallback>();

if (typeof g.setTimeout !== "function") {
  installedTimerShim = true;

  const shimSetTimeout = (fn: TimerCallback, _delay?: number): number => {
    const id = nextTimerId++;
    if (typeof fn === "function") {
      pendingTimers.set(id, fn);
    }
    return id;
  };

  const shimClearTimeout = (id?: number): void => {
    if (typeof id === "number") {
      pendingTimers.delete(id);
    }
  };

  Object.defineProperty(g, "setTimeout", {
    value: shimSetTimeout,
    writable: true,
    configurable: true,
    enumerable: false,
  });
  Object.defineProperty(g, "clearTimeout", {
    value: shimClearTimeout,
    writable: true,
    configurable: true,
    enumerable: false,
  });
}

/**
 * Removes the temporary timer globals once `scheduler` has captured its private closures.
 */
export function uninstallJscTimerShim(): void {
  if (!installedTimerShim) return;
  installedTimerShim = false;
  try {
    delete g.setTimeout;
  } catch {
    // Ignore non-configurable host global
  }
  try {
    delete g.clearTimeout;
  } catch {
    // Ignore non-configurable host global
  }
}

/**
 * Synchronously drains any queued scheduler callbacks (e.g. post-commit passive effect
 * notifications already flushed synchronously by `flushPassiveEffects`) so the private
 * timer map stays empty and scheduler state resets cleanly between RPC calls.
 */
export function drainJscShimTimers(maxTicks = 32): void {
  let ticks = 0;
  while (pendingTimers.size > 0 && ticks < maxTicks) {
    ticks += 1;
    const batch = Array.from(pendingTimers.values());
    pendingTimers.clear();
    for (let i = 0; i < batch.length; i++) {
      try {
        batch[i]!();
      } catch {
        // React reconciler handles errors through onUncaughtError / onCaughtError
      }
    }
  }
  pendingTimers.clear();
}
