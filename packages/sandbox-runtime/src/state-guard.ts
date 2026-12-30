/**
 * Standalone state quota & sanitization guard.
 * Uses pure JS UTF-8 byte counting so it works identically in V8, JavaScriptCore, and QuickJS.
 */

export const RUNTIME_STATE_LIMITS = {
  maxBytes: 8192,
  maxDepth: 8,
  maxKeys: 128,
} as const;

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

const FORBIDDEN_STATE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export interface GuardedStateResult {
  readonly ok: boolean;
  readonly snapshot?: Record<string, unknown>;
  readonly bytes?: number;
  readonly code?: string;
  readonly message?: string;
}

export function validateAndCloneState(value: unknown): GuardedStateResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, code: "STATE_ROOT_NOT_OBJECT", message: "State root must be a plain object" };
  }
  const rootProto = Object.getPrototypeOf(value);
  if (rootProto !== Object.prototype && rootProto !== null) {
    return { ok: false, code: "STATE_NON_PLAIN_OBJECT", message: "State root must be a plain object" };
  }

  let totalEntries = 0;
  const seen = new Set<object>();

  const cloneChecked = (node: unknown, depth: number): { ok: true; value: unknown } | GuardedStateResult => {
    if (depth > RUNTIME_STATE_LIMITS.maxDepth) {
      return { ok: false, code: "STATE_MAX_DEPTH", message: `State exceeds max depth ${RUNTIME_STATE_LIMITS.maxDepth}` };
    }
    if (node === null || typeof node === "boolean") {
      return { ok: true, value: node };
    }
    if (typeof node === "number") {
      if (!Number.isFinite(node)) {
        return { ok: false, code: "STATE_NON_FINITE", message: "Non-finite number forbidden in state" };
      }
      return { ok: true, value: node };
    }
    if (typeof node === "string") {
      if (hasLoneSurrogate(node)) {
        return { ok: false, code: "STATE_LONE_SURROGATE", message: "Lone UTF-16 surrogate forbidden in state" };
      }
      return { ok: true, value: node };
    }
    if (typeof node !== "object") {
      return { ok: false, code: "STATE_UNSUPPORTED_TYPE", message: `Unsupported type in state: ${typeof node}` };
    }
    if (seen.has(node)) {
      return { ok: false, code: "STATE_CYCLE", message: "Cyclic reference forbidden in state" };
    }
    seen.add(node);

    if (Array.isArray(node)) {
      if (Object.getPrototypeOf(node) !== Array.prototype) {
        return { ok: false, code: "STATE_NON_PLAIN_ARRAY", message: "Only plain arrays allowed in state" };
      }
      if (Reflect.ownKeys(node).length !== node.length + 1) {
        return {
          ok: false,
          code: "STATE_NON_PLAIN_ARRAY",
          message: "Sparse or expando arrays are forbidden in state",
        };
      }
      const out: unknown[] = [];
      for (let i = 0; i < node.length; i++) {
        totalEntries += 1;
        if (totalEntries > RUNTIME_STATE_LIMITS.maxKeys) {
          return { ok: false, code: "STATE_MAX_KEYS", message: `State exceeds max entry count ${RUNTIME_STATE_LIMITS.maxKeys}` };
        }
        const desc = Object.getOwnPropertyDescriptor(node, i);
        if (!desc || !desc.enumerable || !("value" in desc)) {
          return {
            ok: false,
            code: desc && !("value" in desc) ? "STATE_ACCESSOR_FORBIDDEN" : "STATE_NON_PLAIN_ARRAY",
            message: "Accessor or sparse array element forbidden in state",
          };
        }
        const child = cloneChecked(desc.value, depth + 1);
        if (!child.ok) return child;
        out.push((child as { ok: true; value: unknown }).value);
      }
      seen.delete(node);
      return { ok: true, value: out };
    }

    const proto = Object.getPrototypeOf(node);
    if (proto !== Object.prototype && proto !== null) {
      return { ok: false, code: "STATE_NON_PLAIN_OBJECT", message: "Only plain objects allowed in state" };
    }

    const out: Record<string, unknown> = {};
    const keys = Reflect.ownKeys(node);
    for (const key of keys) {
      if (typeof key !== "string") {
        return { ok: false, code: "STATE_FORBIDDEN_KEY", message: "Symbol keys are forbidden in state" };
      }
      if (FORBIDDEN_STATE_KEYS.has(key)) {
        return { ok: false, code: "STATE_FORBIDDEN_KEY", message: `Forbidden property key "${key}" in state` };
      }
      if (hasLoneSurrogate(key)) {
        return { ok: false, code: "STATE_LONE_SURROGATE", message: "Lone UTF-16 surrogate forbidden in key" };
      }
      totalEntries += 1;
      if (totalEntries > RUNTIME_STATE_LIMITS.maxKeys) {
        return { ok: false, code: "STATE_MAX_KEYS", message: `State exceeds max entry count ${RUNTIME_STATE_LIMITS.maxKeys}` };
      }
      const desc = Object.getOwnPropertyDescriptor(node, key);
      if (!desc || !("value" in desc)) {
        return { ok: false, code: "STATE_ACCESSOR_FORBIDDEN", message: `Accessor "${key}" forbidden in state` };
      }
      if (!desc.enumerable) {
        return { ok: false, code: "STATE_NON_PLAIN_OBJECT", message: `Non-enumerable property "${key}" forbidden in state` };
      }
      const child = cloneChecked(desc.value, depth + 1);
      if (!child.ok) return child;
      Object.defineProperty(out, key, {
        value: (child as { ok: true; value: unknown }).value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    seen.delete(node);
    return { ok: true, value: out };
  };

  const checked = cloneChecked(value, 0);
  if (!checked.ok) return checked;

  const snapshot = (checked as { ok: true; value: Record<string, unknown> }).value;
  const bytes = utf8ByteLength(JSON.stringify(snapshot));
  if (bytes > RUNTIME_STATE_LIMITS.maxBytes) {
    return {
      ok: false,
      code: "STATE_MAX_BYTES",
      message: `State byte size ${bytes} exceeds limit ${RUNTIME_STATE_LIMITS.maxBytes}`,
    };
  }
  return { ok: true, snapshot, bytes };
}
