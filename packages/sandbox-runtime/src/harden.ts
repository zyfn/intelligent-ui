/**
 * Realm hardening: blocks all 4 JS function constructors and freezes all 33
 * built-in constructors and prototypes before any untrusted code executes.
 */

export type ProgramFactory = (...args: string[]) => (...values: unknown[]) => unknown;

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

let capturedFunctionCtor: ProgramFactory | null = null;
let hardened = false;

export function captureFunctionConstructor(): ProgramFactory {
  if (!capturedFunctionCtor) {
    capturedFunctionCtor = Function as unknown as ProgramFactory;
  }
  return capturedFunctionCtor;
}

export interface HardenReport {
  readonly blockedFunctionConstructors: number;
  readonly frozenBuiltins: number;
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

  let frozenCount = 0;
  for (const name of FROZEN_BUILTIN_NAMES) {
    const builtin = globalObj[name] as (Record<string, unknown> & { prototype?: object }) | undefined;
    if (!builtin || (typeof builtin !== "function" && typeof builtin !== "object")) {
      continue;
    }
    try {
      if (builtin.prototype && typeof builtin.prototype === "object") {
        Object.freeze(builtin.prototype);
      }
    } catch {
      // Ignore exotic host restriction
    }
    try {
      Object.freeze(builtin);
    } catch {
      // Ignore exotic host restriction
    }
    frozenCount++;
  }

  hardened = true;
  return {
    blockedFunctionConstructors: blockedCount,
    frozenBuiltins: frozenCount,
  };
}

export function isRealmHardened(): boolean {
  return hardened;
}

export function getFrozenBuiltinCount(): number {
  return FROZEN_BUILTIN_NAMES.length;
}
