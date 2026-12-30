import {
  GESTURE_REQUIRED_ACTIONS,
  PRIMITIVES,
  SVG_ALLOWED_ATTRS,
  SVG_ALLOWED_TAGS,
  isAllowedActionUrl,
  type ActionEnvelope,
  type ComponentResultEnvelope,
  type PropValue,
} from "@intelligent-ui/protocol";

export const COMPONENT_NAME_RE = /^[A-Z][A-Za-z0-9_]*$/;
export const FORBIDDEN_ACCESS_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const FORBIDDEN_PROP_KEYS = new Set(["__proto__", "constructor", "prototype", "$cb"]);
export const ALLOWED_PRIMITIVE_TAGS = new Set<string>(PRIMITIVES.map((p) => p.tag));

const ALLOWED_PROPS_ALL = new Map<string, ReadonlySet<string>>(
  PRIMITIVES.map((p) => [p.tag, new Set<string>(p.allowedProps)])
);
const ALLOWED_PROPS_LLM = new Map<string, ReadonlySet<string>>(
  PRIMITIVES.map((p) => {
    const internal = new Set<string>(p.internalProps ?? []);
    return [p.tag, new Set<string>(p.allowedProps.filter((prop) => !internal.has(prop)))];
  })
);

/**
 * Positive allowlist of pure ECMAScript intrinsic globals exposed inside the sandbox scope.
 * Matches the 55-intrinsic whitelist model: every host, browser, worker, or Node global
 * (`fetch`, `XMLHttpRequest`, `WebSocket`, `window`, `self`, `globalThis`, `document`,
 * `navigator`, `location`, `localStorage`, `indexedDB`, `crypto`, `Worker`, `Function`,
 * `eval`, `setTimeout`, `process`, etc.) is absent and throws on lookup.
 */
export const ALLOWED_INTRINSIC_GLOBALS: readonly string[] = [
  "AggregateError",
  "Array",
  "ArrayBuffer",
  "Atomics",
  "BigInt",
  "BigInt64Array",
  "BigUint64Array",
  "Boolean",
  "DataView",
  "Date",
  "Error",
  "EvalError",
  "FinalizationRegistry",
  "Float32Array",
  "Float64Array",
  "Infinity",
  "Int16Array",
  "Int32Array",
  "Int8Array",
  "Intl",
  "Iterator",
  "JSON",
  "Map",
  "Math",
  "NaN",
  "Number",
  "Object",
  "Promise",
  "Proxy",
  "RangeError",
  "ReferenceError",
  "Reflect",
  "RegExp",
  "Set",
  "String",
  "Symbol",
  "SyntaxError",
  "TypeError",
  "URIError",
  "Uint16Array",
  "Uint32Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "WeakMap",
  "WeakRef",
  "WeakSet",
  "decodeURI",
  "decodeURIComponent",
  "encodeURI",
  "encodeURIComponent",
  "isFinite",
  "isNaN",
  "parseFloat",
  "parseInt",
  "undefined",
];

const DANGEROUS_HOST_GLOBALS = new Set<string>([
  "globalThis",
  "global",
  "window",
  "self",
  "document",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "Worker",
  "SharedWorker",
  "Function",
  "eval",
  "process",
  "Buffer",
  "require",
  "module",
  "exports",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "navigator",
  "location",
  "crypto",
  "postMessage",
  "importScripts",
  "EventSource",
  "BroadcastChannel",
  "caches",
  "top",
  "parent",
  "frames",
  "opener",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "setImmediate",
  "clearImmediate",
  "queueMicrotask",
  "MessageChannel",
  "__IUI_SANDBOX__",
]);

export const SANDBOX_SCOPE_PARAM = "__scope";
export const SANDBOX_RUNNER_PARAMS: readonly string[] = [SANDBOX_SCOPE_PARAM];

export function buildScopedRunnerBody(source: string): string {
  return `with (${SANDBOX_SCOPE_PARAM}) {\nreturn (function () {\n"use strict";\n${source}\n}).call(undefined);\n}`;
}

export function createSandboxedScopeProxy(runtimeGlobals: Record<string, unknown>): object {
  const allowed = new Map<string, unknown>();
  const realmGlobal = globalThis as unknown as Record<string, unknown>;
  for (const name of ALLOWED_INTRINSIC_GLOBALS) {
    if (name === "undefined") {
      allowed.set(name, undefined);
    } else if (name === "NaN") {
      allowed.set(name, Number.NaN);
    } else if (name === "Infinity") {
      allowed.set(name, Number.POSITIVE_INFINITY);
    } else if (name in realmGlobal) {
      allowed.set(name, realmGlobal[name]);
    }
  }
  for (const [k, v] of Object.entries(runtimeGlobals)) {
    allowed.set(k, v);
  }

  return new Proxy(Object.create(null), {
    has: () => true,
    get(_target, prop) {
      if (prop === Symbol.unscopables) return undefined;
      if (typeof prop === "string") {
        if (allowed.has(prop)) return allowed.get(prop);
        const err = new ReferenceError(`Global "${prop}" is not available in sandbox`);
        if (DANGEROUS_HOST_GLOBALS.has(prop)) {
          throw Object.assign(err, { code: "SANDBOX_SECURITY_VIOLATION" });
        }
        throw err;
      }
      return undefined;
    },
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop === "string" && allowed.has(prop)) {
        return { configurable: true, enumerable: true, value: allowed.get(prop) };
      }
      return undefined;
    },
    ownKeys: () => [...allowed.keys()],
    set() {
      throw Object.assign(new TypeError("Sandbox global scope is read-only"), {
        code: "SANDBOX_SECURITY_VIOLATION",
      });
    },
    defineProperty() {
      throw Object.assign(new TypeError("Sandbox global scope is read-only"), {
        code: "SANDBOX_SECURITY_VIOLATION",
      });
    },
    deleteProperty() {
      throw Object.assign(new TypeError("Sandbox global scope is read-only"), {
        code: "SANDBOX_SECURITY_VIOLATION",
      });
    },
  });
}

export interface InteractionCapability {
  consumed: boolean;
}

const FATAL_ERROR_CODES = new Set([
  "STEP_LIMIT_EXCEEDED",
  "EFFECT_LOOP_EXCEEDED",
  "SANDBOX_SECURITY_VIOLATION",
  "FORBIDDEN_PROPERTY_ACCESS",
  "UNKNOWN_PRIMITIVE",
  "INTERNAL_ACTION_DISALLOWED",
  "ACTION_GESTURE_REQUIRED",
  "ACTION_PRIVILEGE_ESCALATION",
  "ACTION_UNSAFE_URL",
  "ACTION_INVALID",
  "ACTION_CYCLE",
  "ACTION_MAX_DEPTH",
]);

export function isEffectLoopError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; message?: unknown };
  if (e.code === "EFFECT_LOOP_EXCEEDED") return true;
  if (typeof e.message === "string") {
    if (
      e.message.includes("Maximum update depth exceeded") ||
      e.message.includes("Minified React error #185") ||
      e.message.includes("react.dev/errors/185")
    ) {
      return true;
    }
  }
  return false;
}

export function isFatalSandboxError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  if (isEffectLoopError(err)) return true;
  const e = err as { code?: unknown; message?: unknown };
  if (typeof e.code === "string") {
    if (FATAL_ERROR_CODES.has(e.code) || e.code.startsWith("STATE_")) return true;
  }
  if (typeof e.message === "string") {
    if (e.message === "STEP_LIMIT_EXCEEDED") return true;
    if (e.message.includes("blocked inside intelligent-ui sandbox")) return true;
  }
  return false;
}

export function safeKey(key: unknown): string | number {
  if (typeof key === "symbol") {
    throw Object.assign(new TypeError("Symbol property access is forbidden inside intelligent-ui sandbox"), {
      code: "FORBIDDEN_PROPERTY_ACCESS",
    });
  }
  if (typeof key === "number") return key;
  const strKey = String(key);
  if (FORBIDDEN_ACCESS_KEYS.has(strKey)) {
    throw Object.assign(new TypeError(`Property access "${strKey}" is forbidden inside intelligent-ui sandbox`), {
      code: "FORBIDDEN_PROPERTY_ACCESS",
    });
  }
  return strKey;
}

export function clonePlainJsonValue(val: unknown, depth = 0, seen?: Set<object>): PropValue {
  if (depth > 16 || val === null || val === undefined) return null;
  if (typeof val === "boolean" || typeof val === "string") return val;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val !== "object") return null;
  const tracker = seen ?? new Set<object>();
  if (tracker.has(val)) return null;
  tracker.add(val);
  try {
    if (Array.isArray(val)) {
      const arr: PropValue[] = [];
      for (let i = 0; i < val.length; i++) {
        arr.push(clonePlainJsonValue(val[i], depth + 1, tracker));
      }
      return arr;
    }
    const out: Record<string, PropValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (FORBIDDEN_PROP_KEYS.has(k) || v === undefined || typeof v === "function") continue;
      Object.defineProperty(out, k, {
        value: clonePlainJsonValue(v, depth + 1, tracker),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  } finally {
    tracker.delete(val);
  }
}

export function deepFreezeValue<T>(val: T, seen = new Set<object>()): T {
  if (!val || typeof val !== "object") return val;
  if (seen.has(val as object)) return val;
  seen.add(val as object);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) deepFreezeValue(val[i], seen);
  } else {
    for (const k of Object.keys(val as Record<string, unknown>)) {
      deepFreezeValue((val as Record<string, unknown>)[k], seen);
    }
  }
  try {
    Object.freeze(val);
  } catch {
    // Best-effort freeze
  }
  return val;
}

export function validateAndCloneActionChain(
  action: ActionEnvelope,
  interactionCapability: InteractionCapability | null,
  allowOpenUrl: boolean
): { ok: true; cloned: ActionEnvelope } | { ok: false; code: string; message: string } {
  if (typeof action !== "object" || action === null || Array.isArray(action)) {
    return { ok: false, code: "ACTION_INVALID", message: "Action must be a non-null object" };
  }
  const rawChain: Record<string, unknown>[] = [];
  const seen = new Set<object>();
  let cur: unknown = action;
  let depth = 0;
  while (cur !== undefined && cur !== null) {
    if (typeof cur !== "object" || Array.isArray(cur)) {
      return { ok: false, code: "ACTION_INVALID", message: "Action must be a non-null object" };
    }
    if (seen.has(cur)) {
      return { ok: false, code: "ACTION_CYCLE", message: "Cyclic fallbackAction chain detected" };
    }
    if (depth > 8) {
      return { ok: false, code: "ACTION_MAX_DEPTH", message: "Action fallback chain exceeded max depth" };
    }
    seen.add(cur);
    const rec = cur as Record<string, unknown>;
    rawChain.push(rec);
    cur = rec.fallbackAction;
    depth++;
  }

  let chainRequiresGesture = false;
  let escalatedType: string | null = null;
  let prevRequiresGesture: boolean | null = null;
  for (let i = 0; i < rawChain.length; i++) {
    const rawType = rawChain[i]!.type;
    if (typeof rawType !== "string" || rawType.trim().length === 0) {
      return { ok: false, code: "ACTION_INVALID", message: "Action type must be non-empty" };
    }
    const actionType = rawType.trim();
    const requiresGesture = GESTURE_REQUIRED_ACTIONS.has(actionType);
    if (prevRequiresGesture === false && requiresGesture && escalatedType === null) {
      escalatedType = actionType;
    }
    prevRequiresGesture = requiresGesture;
    if (requiresGesture) chainRequiresGesture = true;
  }

  let nextFallback: ActionEnvelope | undefined;
  for (let i = rawChain.length - 1; i >= 0; i--) {
    const rec = rawChain[i]!;
    const actionType = String(rec.type).trim();

    if (!allowOpenUrl && actionType === "open_url") {
      return {
        ok: false,
        code: "INTERNAL_ACTION_DISALLOWED",
        message: 'Action "open_url" is reserved for host-registered components and cannot be authored directly by LLM output.',
      };
    }

    let clonedPayload: Record<string, PropValue> | undefined;
    if (rec.payload !== undefined && rec.payload !== null) {
      if (typeof rec.payload !== "object" || Array.isArray(rec.payload)) {
        return { ok: false, code: "ACTION_INVALID", message: "Action payload must be a plain object" };
      }
      clonedPayload = clonePlainJsonValue(rec.payload) as Record<string, PropValue>;
    }

    if (actionType === "open_url") {
      if (!isAllowedActionUrl(clonedPayload?.url)) {
        return {
          ok: false,
          code: "ACTION_UNSAFE_URL",
          message: "open_url action requires an http://, https://, or single-slash relative URL",
        };
      }
    } else if (actionType === "open_image_lightbox") {
      const images = clonedPayload?.images;
      const imagesValid =
        images === undefined ||
        images === null ||
        (Array.isArray(images) &&
          images.every((item) =>
            typeof item === "string"
              ? isAllowedActionUrl(item)
              : Boolean(
                  item &&
                    typeof item === "object" &&
                    !Array.isArray(item) &&
                    isAllowedActionUrl((item as Record<string, unknown>).src)
                )
          ));
      if (!isAllowedActionUrl(clonedPayload?.src) || !imagesValid) {
        return {
          ok: false,
          code: "ACTION_UNSAFE_URL",
          message: "open_image_lightbox action requires http://, https://, or single-slash relative image URLs",
        };
      }
    } else if (
      actionType === "share" &&
      clonedPayload?.url !== undefined &&
      !isAllowedActionUrl(clonedPayload.url)
    ) {
      return {
        ok: false,
        code: "ACTION_UNSAFE_URL",
        message: `${actionType} action url must be an http://, https://, or single-slash relative URL`,
      };
    }

    nextFallback = Object.freeze({
      type: actionType,
      ...(clonedPayload ? { payload: deepFreezeValue(clonedPayload) } : {}),
      ...(nextFallback ? { fallbackAction: nextFallback } : {}),
    });
  }

  if (chainRequiresGesture && (!interactionCapability || interactionCapability.consumed)) {
    const offending = rawChain.find((r) => GESTURE_REQUIRED_ACTIONS.has(String(r.type).trim()));
    return {
      ok: false,
      code: "ACTION_GESTURE_REQUIRED",
      message: `Action "${String(offending?.type ?? "privileged").trim()}" requires an unconsumed direct user interaction gesture`,
    };
  }

  if (escalatedType !== null) {
    return {
      ok: false,
      code: "ACTION_PRIVILEGE_ESCALATION",
      message: `Non-privileged action cannot fall back to gesture-required action "${escalatedType}"`,
    };
  }

  if (chainRequiresGesture && interactionCapability) {
    interactionCapability.consumed = true;
  }

  return { ok: true, cloned: nextFallback! };
}

export function mergeSafeDefinitions(
  target: Record<string, string>,
  incoming: Record<string, string> | undefined
): void {
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return;
  for (const [name, src] of Object.entries(incoming)) {
    if (
      !FORBIDDEN_ACCESS_KEYS.has(name) &&
      COMPONENT_NAME_RE.test(name) &&
      typeof src === "string" &&
      src.length > 0
    ) {
      target[name] = src;
    }
  }
}

/** Monotonic merge: a stale "pending" envelope never downgrades an already resolved/failed entry. */
export function mergeComponentResults(
  existing: Record<string, ComponentResultEnvelope>,
  incoming: Record<string, ComponentResultEnvelope> | undefined
): Record<string, ComponentResultEnvelope> {
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return existing;
  const merged: Record<string, ComponentResultEnvelope> = { ...existing };
  for (const [k, v] of Object.entries(incoming)) {
    if (FORBIDDEN_ACCESS_KEYS.has(k) || !v || typeof v !== "object") continue;
    if (v.status === "pending" && merged[k] && merged[k]!.status !== "pending") {
      continue;
    }
    merged[k] = v;
  }
  return merged;
}

function parseFiniteCoord(raw: unknown, min: number, max: number): number | undefined {
  if (raw === null || raw === undefined || raw === "") return undefined;
  const n = typeof raw === "number" ? raw : Number(String(raw).trim());
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

function nonEmptyString(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function allowedUrl(raw: unknown): string | undefined {
  const s = nonEmptyString(raw);
  return s && isAllowedActionUrl(s) ? s : undefined;
}

export interface HydrationContext {
  readonly componentResults: Record<string, ComponentResultEnvelope>;
  readonly accessedComponentResultIds: Set<string>;
}

export function sanitizeAndHydrateJsx(
  ctx: HydrationContext,
  type: string,
  rawProps: Record<string, unknown> | null,
  isLlm: boolean
): Record<string, unknown> | null {
  const isPrimitive = ALLOWED_PRIMITIVE_TAGS.has(type);
  const isSvgChild = SVG_ALLOWED_TAGS.has(type);
  if (!isPrimitive && !isSvgChild) {
    throw Object.assign(
      new Error(`Unknown or disallowed element tag "${type}" inside intelligent-ui sandbox`),
      { code: "UNKNOWN_PRIMITIVE" }
    );
  }

  let props: Record<string, unknown> | null = rawProps;
  if (props) {
    const allowedSet = isPrimitive
      ? (isLlm ? ALLOWED_PROPS_LLM.get(type) : ALLOWED_PROPS_ALL.get(type))
      : SVG_ALLOWED_ATTRS;
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(props)) {
      if (FORBIDDEN_PROP_KEYS.has(k)) continue;
      if (k === "ref") {
        if (!isLlm) cleaned[k] = v;
        continue;
      }
      if (k !== "children" && k !== "key" && (!allowedSet || !allowedSet.has(k))) {
        continue;
      }
      cleaned[k] = v;
    }
    props = cleaned;
  }

  if (props && type === "map") {
    return hydrateMapProps(ctx, props, isLlm);
  }
  if (props && type === "image") {
    return hydrateImageProps(ctx, props);
  }
  return props;
}

function hydrateMapProps(
  ctx: HydrationContext,
  props: Record<string, unknown>,
  stripUntrustedMarkerUrls: boolean
): Record<string, unknown> {
  if (!Array.isArray(props.markers)) return props;
  const hydratedMarkers = props.markers.map((rawMarker) => {
    if (!rawMarker || typeof rawMarker !== "object" || Array.isArray(rawMarker)) return rawMarker;
    const marker = rawMarker as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(marker)) {
      if (FORBIDDEN_PROP_KEYS.has(k)) continue;
      if (stripUntrustedMarkerUrls && (k === "url" || k === "image" || k === "imageUrl")) continue;
      if ((k === "url" || k === "image" || k === "imageUrl") && !allowedUrl(v)) continue;
      next[k] = v;
    }

    const id = nonEmptyString(marker.id);
    if (!id || !Object.prototype.hasOwnProperty.call(ctx.componentResults, id)) return next;
    ctx.accessedComponentResultIds.add(id);
    const env = ctx.componentResults[id];
    if (!env || env.status !== "resolved" || !env.state || typeof env.state !== "object" || Array.isArray(env.state)) {
      return next;
    }
    const s = env.state as Record<string, unknown>;
    const stateLat = parseFiniteCoord(s.lat ?? s.latitude, -90, 90);
    const stateLng = parseFiniteCoord(s.lng ?? s.lon ?? s.longitude, -180, 180);
    if (stateLat !== undefined && stateLng !== undefined) {
      next.lat = stateLat;
      next.lng = stateLng;
    }
    const stateTitle = nonEmptyString(s.title) ?? nonEmptyString(s.name);
    const stateSubtitle = nonEmptyString(s.subtitle) ?? nonEmptyString(s.address);
    const stateCrs = nonEmptyString(s.crs);
    const rawImg = s.imageUrl ?? s.image;
    const stateImage =
      allowedUrl(rawImg) ??
      (rawImg && typeof rawImg === "object" && !Array.isArray(rawImg)
        ? allowedUrl((rawImg as Record<string, unknown>).src) ?? allowedUrl((rawImg as Record<string, unknown>).url)
        : undefined);
    const rawAction =
      s.action && typeof s.action === "object" && !Array.isArray(s.action)
        ? (s.action as Record<string, unknown>)
        : null;
    const stateUrl =
      allowedUrl(s.bookingUrl) ??
      allowedUrl(s.url) ??
      (rawAction ? allowedUrl(rawAction.url) : undefined);

    if (!nonEmptyString(next.title) && stateTitle) next.title = stateTitle;
    if (!nonEmptyString(next.subtitle) && stateSubtitle) next.subtitle = stateSubtitle;
    if (!nonEmptyString(next.crs) && stateCrs) next.crs = stateCrs;
    if (!allowedUrl(next.imageUrl) && !allowedUrl(next.image) && stateImage) next.imageUrl = stateImage;
    if (!allowedUrl(next.url) && stateUrl) next.url = stateUrl;
    return next;
  });
  return { ...props, markers: hydratedMarkers };
}

function hydrateImageProps(ctx: HydrationContext, props: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...props };
  if (next.src !== undefined && !allowedUrl(next.src)) {
    delete next.src;
  }
  const id = nonEmptyString(next.id);
  if (!id || !Object.prototype.hasOwnProperty.call(ctx.componentResults, id)) return next;
  ctx.accessedComponentResultIds.add(id);
  const env = ctx.componentResults[id];
  if (!env || env.status !== "resolved" || !env.state || typeof env.state !== "object" || Array.isArray(env.state)) {
    return next;
  }
  const s = env.state as Record<string, unknown>;
  const rawImg = s.imageUrl ?? s.src ?? s.image;
  const stateSrc =
    allowedUrl(rawImg) ??
    (rawImg && typeof rawImg === "object" && !Array.isArray(rawImg)
      ? allowedUrl((rawImg as Record<string, unknown>).src) ?? allowedUrl((rawImg as Record<string, unknown>).url)
      : undefined);
  const stateAlt = nonEmptyString(s.alt) ?? nonEmptyString(s.title) ?? nonEmptyString(s.name);
  if (stateSrc) next.src = stateSrc;
  if (!nonEmptyString(next.alt) && stateAlt) next.alt = stateAlt;
  return next;
}
