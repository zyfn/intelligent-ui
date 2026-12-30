import { captureFunctionConstructor, hardenRealm } from "./harden.js";
import {
  createSandboxHost,
  type CompiledDefinitionRunner,
  type CompiledProgramRunner,
} from "./runtime.js";
import { utf8ByteLength } from "./state-guard.js";

const MAX_RPC_RESPONSE_BYTES = 2 * 1024 * 1024;

/**
 * Embedded single-file bundle entry executed inside JavaScriptCore, QuickJS, Node VM, or Web Workers.
 * Order is security-critical:
 * 1. Capture private Function constructor closure for module compilation.
 * 2. Construct the singleton SandboxHost.
 * 3. Harden the entire JS realm (block 4 function constructors + freeze built-ins & hidden intrinsics).
 * 4. Expose ONLY the controlled `__IUI_SANDBOX__` RPC bridge on globalThis.
 */
captureFunctionConstructor();
const host = createSandboxHost();
const hardenReport = hardenRealm(globalThis as unknown as Record<string, unknown>);

const bridge = Object.freeze({
  mount: host.mount,
  updateGeneration: host.updateGeneration,
  updateComponentResults: host.updateComponentResults,
  updateHostContext: host.updateHostContext,
  dispatchCallback: host.dispatchCallback,
  unmount: host.unmount,
  getContextCount: host.getContextCount,
  getContextIds: host.getContextIds,
  inspectState: host.inspectState,
  exportProgramState: host.exportProgramState,
  registerPrecompiled: (
    runner: CompiledProgramRunner,
    definitions?: Record<string, CompiledDefinitionRunner>
  ): void => {
    host.registerPrecompiledRunner?.(runner, definitions);
  },
  hardenReport: Object.freeze(hardenReport),
  handleMessage(rawJson: string): string {
    try {
      const req = JSON.parse(rawJson) as {
        method: string;
        contextId?: string;
        code?: string;
        definitions?: Record<string, string>;
        componentResults?: Record<string, unknown>;
        programState?: Record<string, unknown>;
        hostContext?: { theme?: "light" | "dark"; breakpoint?: "compact" | "regular" | "expanded"; locale?: string };
        generation?: number;
        callbackId?: number;
        args?: unknown[];
        isUserInteraction?: boolean;
      };
      if (!req || typeof req !== "object" || Array.isArray(req)) {
        return JSON.stringify({
          ops: [],
          error: { code: "INVALID_RPC_REQUEST", message: "RPC request must be a JSON object" },
        });
      }
      let result: unknown;
      switch (req.method) {
        case "mount":
          result = host.mount(
            req.contextId ?? "",
            req.code ?? "",
            req.definitions,
            req.componentResults as never,
            req.programState,
            req.hostContext
              ? {
                  theme: req.hostContext.theme ?? "light",
                  breakpoint: req.hostContext.breakpoint ?? "compact",
                  locale: req.hostContext.locale ?? "en-US",
                }
              : undefined
          );
          break;
        case "updateGeneration":
          result = host.updateGeneration(
            req.contextId ?? "",
            req.generation ?? 0,
            req.code ?? "",
            req.definitions,
            req.hostContext
              ? {
                  theme: req.hostContext.theme ?? "light",
                  breakpoint: req.hostContext.breakpoint ?? "compact",
                  locale: req.hostContext.locale ?? "en-US",
                }
              : undefined,
            req.componentResults as never
          );
          break;
        case "updateComponentResults":
          result = host.updateComponentResults(req.contextId ?? "", (req.componentResults ?? {}) as never);
          break;
        case "updateHostContext":
          result = host.updateHostContext(req.contextId ?? "", req.hostContext ?? {});
          break;
        case "dispatchCallback":
          result = host.dispatchCallback(
            req.contextId ?? "",
            req.callbackId ?? 0,
            (req.args ?? []) as never,
            req.isUserInteraction ?? true
          );
          break;
        case "unmount":
          result = host.unmount(req.contextId ?? "");
          break;
        case "getContextCount":
          result = { count: host.getContextCount(), ids: host.getContextIds() };
          break;
        case "inspectState":
          result = { state: host.inspectState(req.contextId ?? "") };
          break;
        case "exportProgramState":
          result = { state: host.exportProgramState(req.contextId ?? "") };
          break;
        case "hardenReport":
          result = hardenReport;
          break;
        default:
          result = { ops: [], error: { code: "UNKNOWN_METHOD", message: `Unknown method: ${String(req.method)}` } };
          break;
      }
      const serialized = JSON.stringify(result);
      if (utf8ByteLength(serialized) > MAX_RPC_RESPONSE_BYTES) {
        return JSON.stringify({
          ops: [],
          error: {
            code: "RPC_PAYLOAD_TOO_LARGE",
            message: `Sandbox response exceeded ${MAX_RPC_RESPONSE_BYTES} byte limit`,
          },
        });
      }
      return serialized;
    } catch (err) {
      const e = err as Error & { code?: string };
      return JSON.stringify({
        ops: [],
        error: {
          code: e?.code ?? "SANDBOX_RPC_ERROR",
          message: e?.message ?? String(err),
        },
      });
    }
  },
});

Object.defineProperty(globalThis, "__IUI_SANDBOX__", {
  value: bridge,
  writable: false,
  configurable: false,
  enumerable: false,
});
