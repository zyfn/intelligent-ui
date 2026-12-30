import { useSyncExternalStore } from "react";
import type { ComponentResultEnvelope, UIProgramPayload } from "@intelligent-ui/protocol";

function mergeMonotonicResults(
  prior?: Record<string, ComponentResultEnvelope>,
  next?: Record<string, ComponentResultEnvelope>,
): Record<string, ComponentResultEnvelope> | undefined {
  if (!prior && !next) return undefined;
  const merged: Record<string, ComponentResultEnvelope> = { ...(prior ?? {}) };
  if (next) {
    for (const [k, v] of Object.entries(next)) {
      if (v.status === "pending" && merged[k] && merged[k].status !== "pending") continue;
      merged[k] = v;
    }
  }
  return merged;
}

// AG-UI assigns its own local message ID. Correlate only the live response
// by thread, then switch to the persisted payload in SessionSync.
const frames = new Map<string, UIProgramPayload>();
const listeners = new Set<() => void>();
export function publishFrame(thread: string, next?: UIProgramPayload) {
  const prior = frames.get(thread);
  if (!next) frames.delete(thread);
  else if (!prior || next.programId !== prior.programId) frames.set(thread, next);
  else if (next.generation < prior.generation) return;
  else {
    const definitions = prior.definitions || next.definitions
      ? { ...(prior.definitions ?? {}), ...(next.definitions ?? {}) }
      : undefined;
    const componentResults = mergeMonotonicResults(prior.componentResults, next.componentResults);
    frames.set(thread, {
      ...next,
      ...(definitions ? { definitions } : {}),
      ...(componentResults ? { componentResults } : {}),
    });
  }
  listeners.forEach(fn => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function useFrame(thread?: string | null) {
  return useSyncExternalStore(subscribe, () => thread ? frames.get(thread) : undefined);
}
