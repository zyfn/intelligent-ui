export type AsyncDataEnvelope =
  | { readonly status: "pending" }
  | { readonly status: "resolved"; readonly state: Record<string, unknown> }
  | {
      readonly status: "failed";
      readonly code: "tool_failed" | "unavailable" | "invalid_result";
      readonly retryable: boolean;
    };

export interface CallbackHandle {
  readonly $cb: number;
}

export type PropValue =
  | null
  | boolean
  | number
  | string
  | CallbackHandle
  | readonly PropValue[]
  | { readonly [key: string]: PropValue };

export type PatchOp =
  | readonly [1, number, string] // CreateElement
  | readonly [2, number, string] // CreateText
  | readonly [3, number] // DestroyNode
  | readonly [4, number, number, number] // MoveNode(nodeId, parentId, index)
  | readonly [5, number, string, PropValue] // SetProp(nodeId, propName, value)
  | readonly [6, number, string]; // SetText(nodeId, text)

export type ComponentRefResolution = "exact-hash" | "client-latest";

export interface ComponentRef {
  readonly hash: string;
  readonly url?: string;
  readonly version?: string;
  readonly resolution?: ComponentRefResolution;
}

export interface ClientMacroCapabilities {
  readonly cachedHashes?: Readonly<Record<string, string>> | readonly string[];
  readonly prebundledMacros?: readonly string[];
  readonly supportsRemoteRefs?: boolean;
  readonly maxInlineBytes?: number;
}

export type UIProgramBody =
  | {
      readonly mode: "interactive";
      readonly code: string;
      readonly constants?: Record<string, unknown>;
      readonly componentRefs?: Record<string, ComponentRef>;
    }
  | {
      readonly mode: "static";
      readonly ops: readonly PatchOp[];
    };

export interface UIProgramPayload {
  readonly version: 1;
  readonly programId: string;
  readonly generation: number;
  readonly body: UIProgramBody;
  readonly asyncData?: Record<string, AsyncDataEnvelope>;
  readonly requiredPrimitives?: readonly string[];
  readonly fallbackMarkdown: string;
}

export interface ActionEnvelope {
  readonly type: string;
  readonly handler?: string;
  readonly payload?: Record<string, PropValue>;
  readonly fallbackAction?: ActionEnvelope;
}

export type HostThemeMode = "light" | "dark";
export type HostBreakpoint = "compact" | "regular" | "expanded";

export interface HostContext {
  readonly theme: HostThemeMode;
  readonly breakpoint: HostBreakpoint;
  readonly locale?: string;
}

export interface PartialHostContext {
  readonly theme?: HostThemeMode;
  readonly breakpoint?: HostBreakpoint;
  readonly locale?: string;
}

export interface SandboxError {
  readonly code: string;
  readonly message: string;
}

export interface SandboxStepResult {
  readonly ops: readonly PatchOp[];
  readonly stateSnapshot?: Record<string, unknown>;
  readonly emittedActions?: readonly ActionEnvelope[];
  readonly error?: SandboxError;
  readonly nodeErrors?: readonly { readonly component: string; readonly message: string }[];
}

export function isCallbackHandle(value: unknown): value is CallbackHandle {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const keys = Object.keys(value);
  return keys.length === 1 && keys[0] === "$cb" && typeof (value as CallbackHandle).$cb === "number";
}
