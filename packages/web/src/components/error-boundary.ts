/**
 * Per-node Web host error boundary factory and failure tracker.
 * Isolates rendering exceptions inside individual rendered primitive nodes so one broken
 * node degrades to empty instead of blanking sibling content, and resets automatically on
 * the next `resetKey` (tree generation).
 */
export interface WebNodeErrorRecord {
  readonly nodeId: number;
  readonly type: string;
  readonly error: unknown;
}

export class NodeFailureTracker {
  private readonly failed = new Map<number, WebNodeErrorRecord>();

  markFailed(nodeId: number, type: string, error: unknown): void {
    this.failed.set(nodeId, { nodeId, type, error });
  }

  clearNode(nodeId: number): void {
    this.failed.delete(nodeId);
  }

  hasFailed(nodeId: number): boolean {
    return this.failed.has(nodeId);
  }

  reset(): void {
    this.failed.clear();
  }
}

interface NodeErrorBoundaryProps {
  readonly nodeId: number;
  readonly nodeType: string;
  readonly resetKey: number;
  readonly failureTracker?: NodeFailureTracker;
  readonly onError?: (record: WebNodeErrorRecord) => void;
  readonly children?: unknown;
}

interface NodeErrorBoundaryState {
  readonly failed: boolean;
  readonly lastResetKey: number;
}

interface ComponentBaseConstructor {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  new (props: any): { props: any; state: any };
}

/**
 * Wraps any React-compatible `Component` base class (e.g. `React.Component` or Preact `Component`)
 * into a per-node ErrorBoundary class without coupling `@intelligent-ui/web` to a specific React copy.
 */
export function createNodeErrorBoundary(ComponentBase: ComponentBaseConstructor): unknown {
  return class WebNodeErrorBoundary extends ComponentBase {
    static getDerivedStateFromError(): Partial<NodeErrorBoundaryState> {
      return { failed: true };
    }

    static getDerivedStateFromProps(
      props: NodeErrorBoundaryProps,
      state: NodeErrorBoundaryState
    ): Partial<NodeErrorBoundaryState> | null {
      if (state.failed && props.resetKey !== state.lastResetKey) {
        return { failed: false, lastResetKey: props.resetKey };
      }
      if (props.resetKey !== state.lastResetKey) {
        return { lastResetKey: props.resetKey };
      }
      return null;
    }

    constructor(props: NodeErrorBoundaryProps) {
      super(props);
      this.state = { failed: false, lastResetKey: props.resetKey } satisfies NodeErrorBoundaryState;
    }

    componentDidUpdate(_prevProps: NodeErrorBoundaryProps, prevState: NodeErrorBoundaryState): void {
      const state = this.state as NodeErrorBoundaryState;
      if (prevState.failed && !state.failed) {
        const props = this.props as NodeErrorBoundaryProps;
        props.failureTracker?.clearNode(props.nodeId);
      }
    }

    componentDidCatch(error: unknown): void {
      const props = this.props as NodeErrorBoundaryProps;
      props.failureTracker?.markFailed(props.nodeId, props.nodeType, error);
      props.onError?.({ nodeId: props.nodeId, type: props.nodeType, error });
    }

    render(): unknown {
      const state = this.state as NodeErrorBoundaryState;
      if (state.failed) return null;
      const props = this.props as NodeErrorBoundaryProps;
      return props.children ?? null;
    }
  };
}
