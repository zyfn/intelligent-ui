import type { PropValue } from "@intelligent-ui/protocol";

interface ControlEventEntry {
  latestRevision: number;
  completedRevision: number;
  pendingValue: PropValue | undefined;
}

/**
 * Per-control optimistic event gate (`hasPendingEvent`) for asynchronous Web sandboxes.
 * Tracks monotonic edit revisions per control `sourceId` so local slider drags, text edits,
 * and selections remain responsive and never snap back to stale remote echoes while Worker
 * or iframe callbacks are in flight.
 */
export class WebControlEventStore {
  private readonly entries = new Map<string, ControlEventEntry>();
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  begin(sourceId: string, localValue: PropValue): number {
    let entry = this.entries.get(sourceId);
    if (!entry) {
      entry = { latestRevision: 0, completedRevision: 0, pendingValue: undefined };
      this.entries.set(sourceId, entry);
    }
    entry.latestRevision += 1;
    entry.pendingValue = localValue;
    this.notify();
    return entry.latestRevision;
  }

  complete(sourceId: string, revision: number): void {
    const entry = this.entries.get(sourceId);
    if (!entry) return;
    if (revision > entry.completedRevision) {
      entry.completedRevision = revision;
    }
    if (entry.completedRevision >= entry.latestRevision) {
      entry.pendingValue = undefined;
    }
    this.notify();
  }

  hasPendingEvent(sourceId: string): boolean {
    const entry = this.entries.get(sourceId);
    return Boolean(entry && entry.latestRevision > entry.completedRevision);
  }

  resolveValue(sourceId: string, remoteValue: PropValue | undefined): PropValue | undefined {
    const entry = this.entries.get(sourceId);
    if (entry && entry.latestRevision > entry.completedRevision) {
      return entry.pendingValue;
    }
    return remoteValue;
  }

  reset(): void {
    this.entries.clear();
    this.notify();
  }
}
