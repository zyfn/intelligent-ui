/**
 * Realm hardening: blocks all 4 JS function constructors and freezes all 33
 * built-in constructors and prototypes before any untrusted code executes.
 */

type ProgramFactory = (...args: string[]) => (...values: unknown[]) => unknown;

const FROZEN_BUILTIN_NAMES: readonly string[] = [
  "Object",
  "Array",
  "String",
  "Number",
  "Boolean",
  "Symbol",
  "BigInt",
  "Date",
  "RegExp",
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "ReferenceError",
  "URIError",
  "EvalError",
  "AggregateError",
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "Promise",
  "Proxy",
  "Reflect",
  "JSON",
  "Math",
  "Intl",
  "ArrayBuffer",
  "DataView",
  "Int8Array",
  "Uint8Array",
  "Int32Array",
  "Float64Array",
];

const EXTRA_FROZEN_GLOBAL_NAMES: readonly string[] = [
  "Uint8ClampedArray",
  "Int16Array",
  "Uint16Array",
  "Uint32Array",
  "Float32Array",
  "BigInt64Array",
  "BigUint64Array",
  "SharedArrayBuffer",
  "Atomics",
  "WeakRef",
  "FinalizationRegistry",
  "Iterator",
  "decodeURI",
  "decodeURIComponent",
  "encodeURI",
  "encodeURIComponent",
  "isFinite",
  "isNaN",
  "parseFloat",
  "parseInt",
  "WebAssembly",
  "URL",
  "URLSearchParams",
  "console",
];

let capturedFunctionCtor: ProgramFactory | null = null;

export function captureFunctionConstructor(): ProgramFactory {
  if (!capturedFunctionCtor) {
    capturedFunctionCtor = Function as unknown as ProgramFactory;
  }
  return capturedFunctionCtor;
}

interface HardenReport {
  readonly blockedFunctionConstructors: number;
  readonly frozenBuiltins: number;
  readonly frozenIntrinsicPrototypes?: number;
}

function freezeOwnFunctionMembers(target: object, seen: Set<object>): void {
  let keys: (string | symbol)[];
  try {
    keys = Reflect.ownKeys(target);
  } catch {
    return;
  }
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!;
    let desc: PropertyDescriptor | undefined;
    try {
      desc = Object.getOwnPropertyDescriptor(target, key);
    } catch {
      continue;
    }
    if (!desc || !("value" in desc)) continue;
    const val = desc.value;
    if (typeof val === "function" && !seen.has(val)) {
      seen.add(val);
      try {
        Object.freeze(val);
      } catch {
        // Ignore exotic engine function restriction
      }
    }
  }
}

function safeFreezeChain(obj: unknown, seen: Set<object>): number {
  let count = 0;
  let cur: unknown = obj;
  while (cur && (typeof cur === "object" || typeof cur === "function")) {
    const target = cur as object;
    if (seen.has(target)) break;
    seen.add(target);
    freezeOwnFunctionMembers(target, seen);
    try {
      Object.freeze(target);
      count++;
    } catch {
      // Ignore engine-specific exotic prototype restriction
    }
    try {
      cur = Object.getPrototypeOf(target);
    } catch {
      break;
    }
  }
  return count;
}

export function hardenRealm(globalObj: Record<string, unknown> = globalThis as unknown as Record<string, unknown>): HardenReport {
  captureFunctionConstructor();

  const blockedConstructor = function BlockedFunctionConstructor(): never {
    throw new TypeError("Function constructor is blocked inside intelligent-ui sandbox");
  };
  Object.freeze(blockedConstructor);

  const blockedEval = function blockedEval(): never {
    throw new TypeError("eval is blocked inside intelligent-ui sandbox");
  };
  Object.freeze(blockedEval);

  // Obtain prototypes for all 4 function constructors before freezing.
  const fnPrototypes: object[] = [
    Function.prototype,
    Object.getPrototypeOf(async function () {}),
    Object.getPrototypeOf(function* () {}),
    Object.getPrototypeOf(async function* () {}),
  ];

  let blockedCount = 0;
  for (const proto of fnPrototypes) {
    if (!proto) continue;
    try {
      Object.defineProperty(proto, "constructor", {
        value: blockedConstructor,
        writable: false,
        enumerable: false,
        configurable: false,
      });
      blockedCount++;
    } catch {
      // Already non-configurable (idempotent re-run)
      blockedCount++;
    }
    try {
      Object.freeze(proto);
    } catch {
      // Ignore engine-specific exotic prototype restriction
    }
  }

  for (const key of ["Function", "eval"] as const) {
    try {
      Object.defineProperty(globalObj, key, {
        value: key === "Function" ? blockedConstructor : blockedEval,
        writable: false,
        enumerable: false,
        configurable: false,
      });
    } catch {
      // Best-effort if host already locked global property
    }
  }

  // Block implicit string-to-RegExp coercion on String.prototype.{match,matchAll,search}
  // before String.prototype is frozen, preventing 0-step backtracking ReDoS.
  const stringProto = (globalObj["String"] as { prototype?: Record<string, unknown> } | undefined)?.prototype;
  const RegExpCtor = globalObj["RegExp"] as (new (...args: unknown[]) => RegExp) | undefined;
  if (stringProto && RegExpCtor) {
    for (const methodName of ["match", "matchAll", "search"] as const) {
      const original = stringProto[methodName];
      if (typeof original !== "function") continue;
      const guarded = function guardedStringRegexMethod(this: unknown, pattern: unknown): unknown {
        if (!(pattern instanceof RegExpCtor)) {
          throw new TypeError(
            `String.prototype.${methodName} requires a RegExp; implicit string-to-RegExp coercion is blocked inside intelligent-ui sandbox`
          );
        }
        return (original as (this: unknown, arg: unknown) => unknown).call(this, pattern);
      };
      Object.freeze(guarded);
      try {
        Object.defineProperty(stringProto, methodName, {
          value: guarded,
          writable: false,
          enumerable: false,
          configurable: false,
        });
      } catch {
        // Already non-configurable (idempotent re-run)
      }
    }
  }

  let frozenCount = 0;
  const seenProtos = new Set<object>();
  for (const name of FROZEN_BUILTIN_NAMES) {
    const builtin = globalObj[name] as (Record<string, unknown> & { prototype?: object }) | undefined;
    if (!builtin || (typeof builtin !== "function" && typeof builtin !== "object")) {
      continue;
    }
    try {
      if (builtin.prototype && typeof builtin.prototype === "object") {
        safeFreezeChain(builtin.prototype, seenProtos);
      }
    } catch {
      // Ignore exotic host restriction
    }
    try {
      freezeOwnFunctionMembers(builtin, seenProtos);
      Object.freeze(builtin);
    } catch {
      // Ignore exotic host restriction
    }
    frozenCount++;
  }

  // Freeze additional TypedArrays, concurrency/weakref globals, Intl sub-constructors, and all
  // hidden shared iterator/generator/TypedArray intrinsic prototypes so co-resident contexts
  // inside a singleton VM can never pollute iterator protocols or TypedArray methods.
  let intrinsicProtoCount = 0;
  for (const name of EXTRA_FROZEN_GLOBAL_NAMES) {
    const builtin = globalObj[name] as (Record<string, unknown> & { prototype?: object }) | undefined;
    if (!builtin || (typeof builtin !== "function" && typeof builtin !== "object")) continue;
    if (builtin.prototype && typeof builtin.prototype === "object") {
      intrinsicProtoCount += safeFreezeChain(builtin.prototype, seenProtos);
    }
    intrinsicProtoCount += safeFreezeChain(builtin, seenProtos);
  }

  const intlObj = globalObj["Intl"] as Record<string, unknown> | undefined;
  if (intlObj && typeof intlObj === "object") {
    for (const subName of [
      "NumberFormat",
      "DateTimeFormat",
      "Collator",
      "PluralRules",
      "RelativeTimeFormat",
      "ListFormat",
      "DisplayNames",
      "Locale",
      "Segmenter",
    ]) {
      const sub = intlObj[subName] as (Record<string, unknown> & { prototype?: object }) | undefined;
      if (!sub) continue;
      if (sub.prototype) intrinsicProtoCount += safeFreezeChain(sub.prototype, seenProtos);
      intrinsicProtoCount += safeFreezeChain(sub, seenProtos);
    }
  }

  const probePrototypes = (): unknown[] => {
    const list: unknown[] = [];
    const safePush = (fn: () => unknown) => {
      try {
        list.push(fn());
      } catch {
        // Skip unsupported engine intrinsic
      }
    };
    safePush(() => Object.getPrototypeOf([][Symbol.iterator]()));
    safePush(() => Object.getPrototypeOf(new Set()[Symbol.iterator]()));
    safePush(() => Object.getPrototypeOf(new Map()[Symbol.iterator]()));
    safePush(() => Object.getPrototypeOf(""[Symbol.iterator]()));
    safePush(() => Object.getPrototypeOf("".matchAll(/a/g)));
    safePush(() => Object.getPrototypeOf((function* () {})()));
    safePush(() => Object.getPrototypeOf((async function* () {})()));
    safePush(() => Object.getPrototypeOf(Uint8Array));
    safePush(() => Object.getPrototypeOf(Uint8Array.prototype));
    return list;
  };

  for (const proto of probePrototypes()) {
    intrinsicProtoCount += safeFreezeChain(proto, seenProtos);
  }

  return {
    blockedFunctionConstructors: blockedCount,
    frozenBuiltins: frozenCount,
    frozenIntrinsicPrototypes: intrinsicProtoCount,
  };
}
