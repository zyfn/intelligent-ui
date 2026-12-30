import { useSyncExternalStore } from "react";
import { mergeUIProgramPayload, type UIProgramPayload } from "@intelligent-ui/protocol";

// AG-UI assigns its own local message ID. Correlate only the live response
// by thread, then switch to the persisted payload in SessionSync.
const frames = new Map<string, UIProgramPayload>();
const listeners = new Set<() => void>();
export function publishFrame(thread: string, next?: UIProgramPayload) {
  if (!next) frames.delete(thread);
  else frames.set(thread, mergeUIProgramPayload(frames.get(thread), next));
  listeners.forEach(fn => fn());
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function useFrame(thread?: string | null) {
  return useSyncExternalStore(subscribe, () => thread ? frames.get(thread) : undefined);
}
