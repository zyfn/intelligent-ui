import { useSyncExternalStore } from "react";
import type { UIProgramPayload } from "@intelligent-ui/protocol";

// AG-UI assigns its own local message ID. Correlate only the live response
// by thread, then switch to the persisted payload in SessionSync.
const frames = new Map<string, UIProgramPayload>();
const listeners = new Set<() => void>();
export function publishFrame(thread: string, next?: UIProgramPayload) {
  const prior = frames.get(thread);
  if (!next) frames.delete(thread);
  else if (!prior || next.programId !== prior.programId) frames.set(thread, next);
  else frames.set(thread, {
    ...next,
    definitions: { ...prior.definitions, ...next.definitions },
    componentResults: { ...prior.componentResults, ...next.componentResults },
  });
  listeners.forEach(fn => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function useFrame(thread?: string | null) {
  return useSyncExternalStore(subscribe, () => thread ? frames.get(thread) : undefined);
}
