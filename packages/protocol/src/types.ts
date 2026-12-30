export type ComponentResultEnvelope =
  | { readonly status: "pending" }
  | {
      readonly status: "resolved";
      readonly state: Record<string, unknown>;
      readonly meta?: Record<string, unknown>;
    }
  | {
      readonly status: "failed";
      readonly code: "tool_failed" | "unavailable" | "invalid_result";
      readonly retryable: boolean;
    };

/**
 * Standard Model Context Protocol (MCP) `CallToolResult` envelope:
 * - `content`: model-readable text blocks (compact facts and short IDs).
 * - `structuredContent`: structured JSON consumed by host / UI components (e.g. `componentResults`).
 * - `_meta`: protocol/technical metadata only.
 */
export interface ToolTextContent {
  readonly type: "text";
  readonly text: string;
}

export interface CallToolResult {
  readonly content: readonly ToolTextContent[];
  readonly structuredContent?: {
    readonly componentResults?: Record<string, ComponentResultEnvelope>;
    readonly [key: string]: unknown;
  };
  readonly _meta?: Record<string, unknown>;
  readonly isError?: boolean;
}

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

/** Wire opcodes for the 6 flat incremental virtual-tree mutations (`spec/schema/patch-ops.schema.json`). */
export const PatchOpCode = {
  CreateElement: 1,
  CreateText: 2,
  DestroyNode: 3,
  MoveNode: 4,
  SetProp: 5,
  SetText: 6,
} as const;

export type PatchOpCodeValue = (typeof PatchOpCode)[keyof typeof PatchOpCode];

export type PatchOp =
  | readonly [typeof PatchOpCode.CreateElement, number, string]
  | readonly [typeof PatchOpCode.CreateText, number, string]
  | readonly [typeof PatchOpCode.DestroyNode, number]
  | readonly [typeof PatchOpCode.MoveNode, number, number, number]
  | readonly [typeof PatchOpCode.SetProp, number, string, PropValue]
  | readonly [typeof PatchOpCode.SetText, number, string];

export const patchOp = {
  createElement: (id: number, type: string): PatchOp => [PatchOpCode.CreateElement, id, type],
  createText: (id: number, text: string): PatchOp => [PatchOpCode.CreateText, id, text],
  destroyNode: (id: number): PatchOp => [PatchOpCode.DestroyNode, id],
  moveNode: (id: number, parentId: number, index: number): PatchOp => [PatchOpCode.MoveNode, id, parentId, index],
  setProp: (id: number, name: string, value: PropValue): PatchOp => [PatchOpCode.SetProp, id, name, value],
  setText: (id: number, text: string): PatchOp => [PatchOpCode.SetText, id, text],
} as const;

export interface UIProgramPayload {
  readonly version: 1;
  readonly programId: string;
  readonly generation: number;
  readonly code: string;
  /** Deduplicated compiled host component definitions referenced by `code`. */
  readonly definitions?: Record<string, string>;
  /** Out-of-band server-resolved data envelopes keyed by short resource ID. */
  readonly componentResults?: Record<string, ComponentResultEnvelope>;
  readonly requiredPrimitives?: readonly string[];
  readonly fallbackMarkdown: string;
}

export type BuiltInActionType =
  | "open_url"
  | "open_citation"
  | "open_image_lightbox"
  | "continue_conversation"
  | "copy_text"
  | "share"
  | "request_permission"
  | "voice_input"
  | "payment";

export interface ActionEnvelope {
  readonly type: string;
  readonly payload?: Record<string, PropValue>;
  readonly fallbackAction?: ActionEnvelope;
}

export interface LightboxImageItem {
  readonly src: string;
  readonly alt?: string;
}

export type StandardAction =
  | { readonly type: "open_url"; readonly url: string }
  | { readonly type: "open_citation"; readonly index: string; readonly url?: string }
  | {
      readonly type: "open_image_lightbox";
      readonly src: string;
      readonly alt?: string;
      readonly images?: readonly LightboxImageItem[];
    }
  | {
      readonly type: "continue_conversation";
      readonly message: string;
      readonly context?: Record<string, PropValue>;
    }
  | { readonly type: "copy_text"; readonly text: string }
  | { readonly type: "share"; readonly title?: string; readonly text?: string; readonly url?: string }
  | { readonly type: "request_permission"; readonly permission: string }
  | { readonly type: "voice_input" }
  | { readonly type: "payment" }
  | { readonly type: "custom"; readonly actionType: string; readonly payload?: Record<string, PropValue> };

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

export type RenderAnomalyPattern = "NaN" | "Infinity" | "[object Object]" | "undefined" | "raw_jsx_leak";

export interface RenderAnomaly {
  readonly nodeId: number;
  readonly prop?: string;
  readonly value: string;
  readonly pattern: RenderAnomalyPattern;
}

export interface SandboxStepResult {
  readonly ops: readonly PatchOp[];
  readonly programState?: Record<string, unknown>;
  /** Exact resource IDs read via `useComponentResult(id)` during this render pass. */
  readonly accessedComponentResultIds?: readonly string[];
  readonly emittedActions?: readonly ActionEnvelope[];
  readonly error?: SandboxError;
  readonly nodeErrors?: readonly { readonly component: string; readonly message: string }[];
  readonly anomalies?: readonly RenderAnomaly[];
}

export function isCallbackHandle(value: unknown): value is CallbackHandle {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const keys = Object.keys(value);
  return keys.length === 1 && keys[0] === "$cb" && typeof (value as CallbackHandle).$cb === "number";
}
