import { captureFunctionConstructor, hardenRealm } from "./harden.js";
import { createSandboxHost } from "./runtime.js";

/**
 * Embedded single-file bundle entry executed inside JavaScriptCore, QuickJS, or Web Workers.
 * Order is security-critical:
 * 1. Capture private Function constructor closure for module compilation.
 * 2. Construct the singleton SandboxHost.
 * 3. Harden the entire JS realm (block 4 function constructors + freeze 33 built-ins).
 * 4. Expose ONLY the controlled `__IUI_SANDBOX__` RPC bridge on globalThis.
 */
captureFunctionConstructor();
const host = createSandboxHost();
const hardenReport = hardenRealm(globalThis as unknown as Record<string, unknown>);

const bridge = Object.freeze({
  mount: host.mount,
  updateGeneration: host.updateGeneration,
  updateAsyncData: host.updateAsyncData,
  updateHostContext: host.updateHostContext,
  dispatchCallback: host.dispatchCallback,
  unmount: host.unmount,
  getContextCount: host.getContextCount,
  getContextIds: host.getContextIds,
  inspectState: host.inspectState,
  exportStateSnapshot: host.exportStateSnapshot,
  hardenReport: Object.freeze(hardenReport),
  handleMessage(rawJson: string): string {
    const req = JSON.parse(rawJson) as {
      method: string;
      contextId?: string;
      code?: string;
      constants?: Record<string, unknown>;
      asyncData?: Record<string, unknown>;
      savedState?: Record<string, unknown>;
      hostContext?: { theme?: "light" | "dark"; breakpoint?: "compact" | "regular" | "expanded"; locale?: string };
      generation?: number;
      callbackId?: number;
      args?: unknown[];
      isUserInteraction?: boolean;
    };
    let result: unknown;
    switch (req.method) {
      case "mount":
        result = host.mount(
          req.contextId ?? "",
          req.code ?? "",
          req.constants,
          req.asyncData as never,
          req.savedState,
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
          req.constants,
          req.hostContext
            ? {
                theme: req.hostContext.theme ?? "light",
                breakpoint: req.hostContext.breakpoint ?? "compact",
                locale: req.hostContext.locale ?? "en-US",
              }
            : undefined
        );
        break;
      case "updateAsyncData":
        result = host.updateAsyncData(req.contextId ?? "", (req.asyncData ?? {}) as never);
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
      case "exportStateSnapshot":
        result = { state: host.exportStateSnapshot(req.contextId ?? "") };
        break;
      case "hardenReport":
        result = hardenReport;
        break;
      default:
        result = { ops: [], error: { code: "UNKNOWN_METHOD", message: `Unknown method: ${req.method}` } };
        break;
    }
    return JSON.stringify(result);
  },
});

Object.defineProperty(globalThis, "__IUI_SANDBOX__", {
  value: bridge,
  writable: false,
  enumerable: false,
  configurable: false,
});
