import type { ActionEnvelope, AsyncDataEnvelope, PatchOp, UIProgramPayload } from "./types.js";

export const STATE_LIMITS = {
  maxBytes: 8192,
  maxDepth: 8,
  maxKeys: 128,
  signalStorageKey: "mdx-signals",
  maxExecutionSteps: 50000,
  stepLimitErrorCode: "STEP_LIMIT_EXCEEDED",
  maxActionFallbackDepth: 8,
} as const;

export const GESTURE_REQUIRED_ACTIONS: ReadonlySet<string> = new Set([
  "open_url",
  "request_permission",
  "share",
  "voice_input",
  "payment",
]);

export function hasLoneSurrogate(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 >= text.length) return true;
      const next = text.charCodeAt(i + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      i++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
        continue;
      }
      bytes += 3;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export interface StateValidationResult {
  readonly ok: boolean;
  readonly code?: string;
  readonly message?: string;
  readonly bytes?: number;
}

export function validateStateSnapshot(value: unknown): StateValidationResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, code: "STATE_ROOT_NOT_OBJECT", message: "State snapshot root must be a plain object" };
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    return { ok: false, code: "STATE_NON_PLAIN_OBJECT", message: "State snapshot root must have Object.prototype" };
  }

  let totalKeys = 0;
  const seen = new Set<object>();

  const walk = (node: unknown, depth: number): StateValidationResult | null => {
    if (depth > STATE_LIMITS.maxDepth) {
      return { ok: false, code: "STATE_MAX_DEPTH", message: `State exceeds max depth ${STATE_LIMITS.maxDepth}` };
    }
    if (node === null || typeof node === "boolean") {
      return null;
    }
    if (typeof node === "number") {
      if (!Number.isFinite(node)) {
        return { ok: false, code: "STATE_NON_FINITE", message: "State cannot contain NaN or Infinity" };
      }
      return null;
    }
    if (typeof node === "string") {
      if (hasLoneSurrogate(node)) {
        return { ok: false, code: "STATE_LONE_SURROGATE", message: "State string contains lone UTF-16 surrogate" };
      }
      return null;
    }
    if (typeof node !== "object") {
      return { ok: false, code: "STATE_UNSUPPORTED_TYPE", message: `Unsupported state value type: ${typeof node}` };
    }
    if (seen.has(node)) {
      return { ok: false, code: "STATE_CYCLE", message: "State contains cyclic reference" };
    }
    seen.add(node);

    if (Array.isArray(node)) {
      if (Object.getPrototypeOf(node) !== Array.prototype) {
        return { ok: false, code: "STATE_NON_PLAIN_ARRAY", message: "State array must have Array.prototype" };
      }
      for (let i = 0; i < node.length; i++) {
        const desc = Object.getOwnPropertyDescriptor(node, i);
        if (desc && (desc.get !== undefined || desc.set !== undefined)) {
          return { ok: false, code: "STATE_ACCESSOR_FORBIDDEN", message: "Accessor properties are forbidden in state" };
        }
        const err = walk(node[i], depth + 1);
        if (err) return err;
      }
      seen.delete(node);
      return null;
    }

    if (Object.getPrototypeOf(node) !== Object.prototype) {
      return { ok: false, code: "STATE_NON_PLAIN_OBJECT", message: "Only plain objects are allowed in state" };
    }

    const keys = Object.keys(node);
    for (const key of keys) {
      if (hasLoneSurrogate(key)) {
        return { ok: false, code: "STATE_LONE_SURROGATE", message: "State key contains lone UTF-16 surrogate" };
      }
      totalKeys += 1;
      if (totalKeys > STATE_LIMITS.maxKeys) {
        return { ok: false, code: "STATE_MAX_KEYS", message: `State exceeds max key count ${STATE_LIMITS.maxKeys}` };
      }
      const desc = Object.getOwnPropertyDescriptor(node, key);
      if (!desc || desc.get !== undefined || desc.set !== undefined) {
        return { ok: false, code: "STATE_ACCESSOR_FORBIDDEN", message: `Accessor property "${key}" is forbidden` };
      }
      const err = walk(desc.value, depth + 1);
      if (err) return err;
    }
    seen.delete(node);
    return null;
  };

  const err = walk(value, 0);
  if (err) return err;

  const serialized = JSON.stringify(value);
  const bytes = utf8ByteLength(serialized);
  if (bytes > STATE_LIMITS.maxBytes) {
    return {
      ok: false,
      code: "STATE_MAX_BYTES",
      message: `Serialized state is ${bytes} bytes (limit ${STATE_LIMITS.maxBytes})`,
    };
  }
  return { ok: true, bytes };
}

export function validateActionEnvelope(action: ActionEnvelope): { ok: boolean; code?: string; message?: string } {
  const visited = new Set<ActionEnvelope>();
  let current: ActionEnvelope | undefined = action;
  let depth = 0;

  while (current !== undefined) {
    if (visited.has(current)) {
      return { ok: false, code: "ACTION_CYCLE", message: "Cyclic fallbackAction chain detected" };
    }
    if (depth > STATE_LIMITS.maxActionFallbackDepth) {
      return { ok: false, code: "ACTION_MAX_DEPTH", message: "fallbackAction chain exceeds maximum depth" };
    }
    if (typeof current.type !== "string" || current.type.length === 0) {
      return { ok: false, code: "ACTION_INVALID_TYPE", message: "Action type must be a non-empty string" };
    }
    visited.add(current);
    current = current.fallbackAction;
    depth++;
  }
  return { ok: true };
}

export function isGestureRequiredAction(actionType: string): boolean {
  return GESTURE_REQUIRED_ACTIONS.has(actionType);
}

function isPatchOp(value: unknown): value is PatchOp {
  if (!Array.isArray(value) || value.length < 2 || typeof value[0] !== "number") return false;
  const op = value[0];
  if (op === 1) return value.length === 3 && typeof value[1] === "number" && typeof value[2] === "string";
  if (op === 2) return value.length === 3 && typeof value[1] === "number" && typeof value[2] === "string";
  if (op === 3) return value.length === 2 && typeof value[1] === "number";
  if (op === 4) {
    return (
      value.length === 4 &&
      typeof value[1] === "number" &&
      typeof value[2] === "number" &&
      typeof value[3] === "number"
    );
  }
  if (op === 5) return value.length === 4 && typeof value[1] === "number" && typeof value[2] === "string";
  if (op === 6) return value.length === 3 && typeof value[1] === "number" && typeof value[2] === "string";
  return false;
}

function isAsyncDataEnvelope(value: unknown): value is AsyncDataEnvelope {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  if (obj.status === "pending") return true;
  if (obj.status === "resolved") return typeof obj.state === "object" && obj.state !== null && !Array.isArray(obj.state);
  if (obj.status === "failed") {
    return (
      (obj.code === "tool_failed" || obj.code === "unavailable" || obj.code === "invalid_result") &&
      typeof obj.retryable === "boolean"
    );
  }
  return false;
}

export function parseUIProgramPayload(raw: unknown): UIProgramPayload {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("UIProgramPayload must be an object");
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) throw new Error("UIProgramPayload.version must be 1");
  if (typeof obj.programId !== "string" || obj.programId.length === 0) {
    throw new Error("UIProgramPayload.programId must be a non-empty string");
  }
  if (typeof obj.generation !== "number" || !Number.isInteger(obj.generation) || obj.generation < 0) {
    throw new Error("UIProgramPayload.generation must be a non-negative integer");
  }
  if (typeof obj.fallbackMarkdown !== "string") {
    throw new Error("UIProgramPayload.fallbackMarkdown must be a string");
  }
  if (typeof obj.body !== "object" || obj.body === null || Array.isArray(obj.body)) {
    throw new Error("UIProgramPayload.body must be an object");
  }
  const body = obj.body as Record<string, unknown>;
  if (body.mode === "interactive") {
    if (typeof body.code !== "string" || body.code.length === 0) {
      throw new Error("Interactive body must provide non-empty code");
    }
    if (body.componentRefs !== undefined) {
      if (typeof body.componentRefs !== "object" || body.componentRefs === null || Array.isArray(body.componentRefs)) {
        throw new Error("UIProgramPayload.body.componentRefs must be a dictionary");
      }
      for (const [name, refVal] of Object.entries(body.componentRefs as Record<string, unknown>)) {
        if (typeof refVal !== "object" || refVal === null || Array.isArray(refVal)) {
          throw new Error(`Invalid componentRef for "${name}"`);
        }
        const refObj = refVal as Record<string, unknown>;
        if (typeof refObj.hash !== "string" || refObj.hash.length === 0) {
          throw new Error(`componentRef "${name}" must provide a non-empty hash`);
        }
        if (refObj.url !== undefined && (typeof refObj.url !== "string" || refObj.url.length === 0)) {
          throw new Error(`componentRef "${name}".url must be a non-empty string when provided`);
        }
        if (
          refObj.resolution !== undefined &&
          refObj.resolution !== "exact-hash" &&
          refObj.resolution !== "client-latest"
        ) {
          throw new Error(`componentRef "${name}".resolution must be "exact-hash" or "client-latest"`);
        }
      }
    }
  } else if (body.mode === "static") {
    if (!Array.isArray(body.ops) || !body.ops.every(isPatchOp)) {
      throw new Error("Static body must provide valid PatchOp[]");
    }
  } else {
    throw new Error(`Unsupported body.mode: ${String(body.mode)}`);
  }

  if (obj.asyncData !== undefined) {
    if (typeof obj.asyncData !== "object" || obj.asyncData === null || Array.isArray(obj.asyncData)) {
      throw new Error("UIProgramPayload.asyncData must be a dictionary");
    }
    for (const [k, v] of Object.entries(obj.asyncData)) {
      if (!isAsyncDataEnvelope(v)) {
        throw new Error(`Invalid asyncData envelope for key "${k}"`);
      }
    }
  }

  if (obj.requiredPrimitives !== undefined) {
    if (!Array.isArray(obj.requiredPrimitives) || !obj.requiredPrimitives.every((x) => typeof x === "string")) {
      throw new Error("UIProgramPayload.requiredPrimitives must be string[]");
    }
  }

  return raw as UIProgramPayload;
}
