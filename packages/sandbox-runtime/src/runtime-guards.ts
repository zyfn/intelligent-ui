import {
  FORBIDDEN_OBJECT_KEYS,
  FORBIDDEN_PROP_KEYS,
  PRIMITIVES,
  SVG_ALLOWED_ATTRS,
  SVG_ALLOWED_TAGS,
  isAllowedActionUrl,
  type ComponentResultEnvelope,
} from "@intelligent-ui/protocol";

const COMPONENT_NAME_RE = /^[A-Z][A-Za-z0-9_]*$/;
const ALLOWED_PRIMITIVE_TAGS = new Set<string>(PRIMITIVES.map((p) => p.tag));

const ALLOWED_PROPS_ALL = new Map<string, ReadonlySet<string>>(
  PRIMITIVES.map((p) => [p.tag, new Set<string>(p.allowedProps)])
);
const ALLOWED_PROPS_LLM = new Map<string, ReadonlySet<string>>(
  PRIMITIVES.map((p) => {
    const internal = new Set<string>(p.internalProps ?? []);
    return [p.tag, new Set<string>(p.allowedProps.filter((prop) => !internal.has(prop)))];
  })
);
const TEXT_OR_SVG_PROPS: ReadonlySet<string> = new Set([
  ...(ALLOWED_PROPS_ALL.get("text") ?? []),
  ...SVG_ALLOWED_ATTRS,
]);

/**
 * Positive allowlist of synchronous pure ECMAScript intrinsic globals exposed inside the sandbox scope.
 * Async microtask / GC-callback primitives (`Promise`, `FinalizationRegistry`) and every host,
 * browser, worker, or Node global (`fetch`, `window`, `globalThis`, `document`, `Function`, `eval`,
 * `setTimeout`, `process`, etc.) are blocked.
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
  "Promise",
  "FinalizationRegistry",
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
        if (DANGEROUS_HOST_GLOBALS.has(prop) || prop === SANDBOX_SCOPE_PARAM || prop in realmGlobal) {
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
  "ACTION_INVALID_TYPE",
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
  if (FORBIDDEN_OBJECT_KEYS.has(strKey)) {
    throw Object.assign(new TypeError(`Property access "${strKey}" is forbidden inside intelligent-ui sandbox`), {
      code: "FORBIDDEN_PROPERTY_ACCESS",
    });
  }
  return strKey;
}

export function mergeSafeDefinitions(
  target: Record<string, string>,
  incoming: Record<string, string> | undefined
): void {
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return;
  for (const [name, src] of Object.entries(incoming)) {
    if (
      !FORBIDDEN_OBJECT_KEYS.has(name) &&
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
    if (FORBIDDEN_OBJECT_KEYS.has(k) || !v || typeof v !== "object") continue;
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

interface HydrationContext {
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
    // `"text"` exists as both a UI primitive (`<Text>`) and an SVG child (`<Svg><text>`).
    // Allow their disjoint prop sets here and enforce exact context-aware filtering in `react-host.ts`
    // via React Reconciler's top-down `hostContext.inSvg`.
    const allowedSet =
      type === "text"
        ? TEXT_OR_SVG_PROPS
        : isPrimitive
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
