import type {
  ActionEnvelope,
  ComponentResultEnvelope,
  LightboxImageItem,
  PropValue,
  StandardAction,
  UIProgramPayload,
} from "./types.js";

export const STATE_LIMITS = {
  maxBytes: 8192,
  maxDepth: 8,
  maxKeys: 128,
  maxExecutionSteps: 50000,
  stepLimitErrorCode: "STEP_LIMIT_EXCEEDED",
  maxActionFallbackDepth: 8,
} as const;

export const GESTURE_REQUIRED_ACTIONS: ReadonlySet<string> = new Set([
  "open_url",
  "share",
]);

export const FORBIDDEN_STATE_KEYS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

export function isAllowedActionUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return false;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//") && !trimmed.startsWith("/\\");
  }
  return /^https?:\/\/\S+$/i.test(trimmed);
}

function isAllowedLightboxImages(raw: unknown): boolean {
  if (raw === undefined || raw === null) return true;
  if (!Array.isArray(raw)) return false;
  for (const item of raw) {
    if (typeof item === "string") {
      if (!isAllowedActionUrl(item)) return false;
    } else if (item && typeof item === "object" && !Array.isArray(item)) {
      if (!isAllowedActionUrl((item as Record<string, unknown>).src)) return false;
    } else {
      return false;
    }
  }
  return true;
}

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
  const rootProto = Object.getPrototypeOf(value);
  if (rootProto !== Object.prototype && rootProto !== null) {
    return { ok: false, code: "STATE_NON_PLAIN_OBJECT", message: "State snapshot root must be a plain object" };
  }

  let totalEntries = 0;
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
      if (Reflect.ownKeys(node).length !== node.length + 1) {
        return { ok: false, code: "STATE_NON_PLAIN_ARRAY", message: "Sparse or expando arrays are forbidden in state" };
      }
      for (let i = 0; i < node.length; i++) {
        totalEntries += 1;
        if (totalEntries > STATE_LIMITS.maxKeys) {
          return { ok: false, code: "STATE_MAX_KEYS", message: `State exceeds max entry count ${STATE_LIMITS.maxKeys}` };
        }
        const desc = Object.getOwnPropertyDescriptor(node, i);
        if (!desc || !desc.enumerable || !("value" in desc)) {
          return {
            ok: false,
            code: desc && !("value" in desc) ? "STATE_ACCESSOR_FORBIDDEN" : "STATE_NON_PLAIN_ARRAY",
            message: "Accessor or sparse array elements are forbidden in state",
          };
        }
        const err = walk(desc.value, depth + 1);
        if (err) return err;
      }
      seen.delete(node);
      return null;
    }

    const proto = Object.getPrototypeOf(node);
    if (proto !== Object.prototype && proto !== null) {
      return { ok: false, code: "STATE_NON_PLAIN_OBJECT", message: "Only plain objects are allowed in state" };
    }

    const keys = Reflect.ownKeys(node);
    for (const key of keys) {
      if (typeof key !== "string") {
        return { ok: false, code: "STATE_FORBIDDEN_KEY", message: "Symbol property keys are forbidden in state" };
      }
      if (FORBIDDEN_STATE_KEYS.has(key)) {
        return { ok: false, code: "STATE_FORBIDDEN_KEY", message: `Forbidden property key "${key}" in state` };
      }
      if (hasLoneSurrogate(key)) {
        return { ok: false, code: "STATE_LONE_SURROGATE", message: "State key contains lone UTF-16 surrogate" };
      }
      totalEntries += 1;
      if (totalEntries > STATE_LIMITS.maxKeys) {
        return { ok: false, code: "STATE_MAX_KEYS", message: `State exceeds max entry count ${STATE_LIMITS.maxKeys}` };
      }
      const desc = Object.getOwnPropertyDescriptor(node, key);
      if (!desc || !("value" in desc)) {
        return { ok: false, code: "STATE_ACCESSOR_FORBIDDEN", message: `Accessor property "${key}" is forbidden` };
      }
      if (!desc.enumerable) {
        return { ok: false, code: "STATE_NON_PLAIN_OBJECT", message: `Non-enumerable property "${key}" is forbidden` };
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
  if (typeof action !== "object" || action === null || Array.isArray(action)) {
    return { ok: false, code: "ACTION_INVALID_TYPE", message: "Action must be a non-null object" };
  }
  // Pass 1: detect cycles & max depth structurally before payload/URL checks.
  const chain: ActionEnvelope[] = [];
  const visited = new Set<ActionEnvelope>();
  let current: ActionEnvelope | undefined = action;
  let depth = 0;

  while (current !== undefined) {
    if (typeof current !== "object" || current === null || Array.isArray(current)) {
      return { ok: false, code: "ACTION_INVALID_TYPE", message: "Action in fallbackAction chain must be a non-null object" };
    }
    if (visited.has(current)) {
      return { ok: false, code: "ACTION_CYCLE", message: "Cyclic fallbackAction chain detected" };
    }
    if (depth > STATE_LIMITS.maxActionFallbackDepth) {
      return { ok: false, code: "ACTION_MAX_DEPTH", message: "fallbackAction chain exceeds maximum depth" };
    }
    visited.add(current);
    chain.push(current);
    current = current.fallbackAction;
    depth++;
  }

  // Pass 2: validate action types and URL schemes on every link first, then check privilege escalation.
  let prevRequiresGesture: boolean | null = null;
  let escalatedType: string | null = null;
  for (const link of chain) {
    if (typeof link.type !== "string" || link.type.trim().length === 0) {
      return { ok: false, code: "ACTION_INVALID_TYPE", message: "Action type must be a non-empty string" };
    }
    const actionType = link.type.trim();
    const requiresGesture = GESTURE_REQUIRED_ACTIONS.has(actionType);
    if (prevRequiresGesture === false && requiresGesture && escalatedType === null) {
      escalatedType = actionType;
    }
    prevRequiresGesture = requiresGesture;
    const payloadObj =
      link.payload && typeof link.payload === "object" && !Array.isArray(link.payload)
        ? (link.payload as Record<string, unknown>)
        : undefined;
    if (actionType === "open_url") {
      if (!isAllowedActionUrl(payloadObj?.url)) {
        return {
          ok: false,
          code: "ACTION_UNSAFE_URL",
          message: "open_url action requires an http://, https://, or single-slash relative URL",
        };
      }
    } else if (actionType === "open_image_lightbox") {
      if (!isAllowedActionUrl(payloadObj?.src) || !isAllowedLightboxImages(payloadObj?.images)) {
        return {
          ok: false,
          code: "ACTION_UNSAFE_URL",
          message: "open_image_lightbox action requires http://, https://, or single-slash relative image URLs",
        };
      }
    } else if (
      actionType === "share" &&
      payloadObj?.url !== undefined &&
      !isAllowedActionUrl(payloadObj.url)
    ) {
      return {
        ok: false,
        code: "ACTION_UNSAFE_URL",
        message: `${actionType} action url must be an http://, https://, or single-slash relative URL`,
      };
    }
  }
  if (escalatedType !== null) {
    return {
      ok: false,
      code: "ACTION_PRIVILEGE_ESCALATION",
      message: `Non-privileged action cannot fall back to gesture-required action "${escalatedType}"`,
    };
  }
  return { ok: true };
}

export function isGestureRequiredAction(actionType: string): boolean {
  return GESTURE_REQUIRED_ACTIONS.has(actionType);
}

/** Parses an `ActionEnvelope` into a strongly-typed `StandardAction` discriminated union. */
export function parseStandardAction(action: ActionEnvelope): StandardAction {
  const payload = action.payload ?? {};
  const str = (key: string): string | undefined => {
    const v = payload[key];
    return typeof v === "string" && v.trim().length > 0 ? v.trim() : undefined;
  };
  switch (action.type) {
    case "open_url": {
      const url = str("url");
      if (url) return { type: "open_url", url };
      break;
    }
    case "open_image_lightbox": {
      const src = str("src");
      if (src) {
        const alt = str("alt");
        let images: LightboxImageItem[] | undefined;
        if (Array.isArray(payload.images)) {
          images = [];
          for (const item of payload.images) {
            if (typeof item === "string" && item.trim()) {
              images.push({ src: item.trim() });
            } else if (item && typeof item === "object" && !Array.isArray(item)) {
              const rec = item as Record<string, PropValue>;
              if (typeof rec.src === "string" && rec.src.trim()) {
                images.push({
                  src: rec.src.trim(),
                  ...(typeof rec.alt === "string" && rec.alt.trim() ? { alt: rec.alt.trim() } : {}),
                });
              }
            }
          }
        }
        return {
          type: "open_image_lightbox",
          src,
          ...(alt ? { alt } : {}),
          ...(images && images.length > 0 ? { images } : {}),
        };
      }
      break;
    }
    case "issue_new_turn": {
      const message = str("message");
      if (message) {
        const ctx =
          payload.context && typeof payload.context === "object" && !Array.isArray(payload.context)
            ? (payload.context as Record<string, PropValue>)
            : undefined;
        return { type: "issue_new_turn", message, ...(ctx ? { context: ctx } : {}) };
      }
      break;
    }
    case "copy": {
      const text = str("text");
      if (text) return { type: "copy", text };
      break;
    }
    case "share": {
      const title = str("title");
      const text = str("text");
      const url = str("url");
      return {
        type: "share",
        ...(title ? { title } : {}),
        ...(text ? { text } : {}),
        ...(url ? { url } : {}),
      };
    }
  }
  return {
    type: "custom",
    actionType: action.type,
    ...(action.payload ? { payload: action.payload } : {}),
  };
}

function isComponentResultEnvelope(value: unknown): value is ComponentResultEnvelope {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (obj.status === "pending") {
    return keys.every((k) => k === "status");
  }
  if (obj.status === "resolved") {
    return (
      typeof obj.state === "object" &&
      obj.state !== null &&
      !Array.isArray(obj.state) &&
      keys.every((k) => k === "status" || k === "state")
    );
  }
  if (obj.status === "failed") {
    return (
      (obj.code === "tool_failed" || obj.code === "unavailable" || obj.code === "invalid_result") &&
      typeof obj.retryable === "boolean" &&
      keys.every((k) => k === "status" || k === "code" || k === "retryable")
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
  if (typeof obj.code !== "string" || obj.code.length === 0) {
    throw new Error("UIProgramPayload.code must be a non-empty string");
  }
  if (obj.definitions !== undefined) {
    if (typeof obj.definitions !== "object" || obj.definitions === null || Array.isArray(obj.definitions)) {
      throw new Error("UIProgramPayload.definitions must be a dictionary of compiled component sources");
    }
    for (const [k, v] of Object.entries(obj.definitions)) {
      if (FORBIDDEN_STATE_KEYS.has(k) || k.trim().length === 0 || typeof v !== "string" || v.length === 0) {
        throw new Error(`Invalid component definition source for "${k}"`);
      }
    }
  }

  if (obj.componentResults !== undefined) {
    if (typeof obj.componentResults !== "object" || obj.componentResults === null || Array.isArray(obj.componentResults)) {
      throw new Error("UIProgramPayload.componentResults must be a dictionary");
    }
    for (const [k, v] of Object.entries(obj.componentResults)) {
      if (FORBIDDEN_STATE_KEYS.has(k) || k.trim().length === 0 || !isComponentResultEnvelope(v)) {
        throw new Error(`Invalid componentResults envelope for key "${k}"`);
      }
    }
  }

  if (obj.requiredPrimitives !== undefined) {
    if (
      !Array.isArray(obj.requiredPrimitives) ||
      !obj.requiredPrimitives.every((x) => typeof x === "string" && x.trim().length > 0)
    ) {
      throw new Error("UIProgramPayload.requiredPrimitives must be non-empty string[]");
    }
  }

  return raw as UIProgramPayload;
}
