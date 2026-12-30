import {
  type ComponentResultEnvelope,
  type SandboxStepResult,
} from "@intelligent-ui/protocol";
import {
  buildScopedRunnerBody,
  createSandboxHost,
  SANDBOX_SCOPE_PARAM,
} from "@intelligent-ui/sandbox-runtime";
import { CompilerError } from "./ast-guard.js";

interface NodeVmBridge {
  registerPrecompiled(
    runner: (...args: unknown[]) => unknown,
    definitions?: Record<string, (...args: unknown[]) => unknown>
  ): void;
  handleMessage(rawJson: string): string;
}

interface CachedNodeVmRuntime {
  readonly vm: {
    createContext: (sandbox: object, opts?: Record<string, unknown>) => object;
    runInContext: (code: string, ctx: object, opts?: { timeout?: number; filename?: string }) => unknown;
    compileFunction: (
      code: string,
      params?: readonly string[],
      opts?: { parsingContext?: object; filename?: string }
    ) => (...args: unknown[]) => unknown;
    Script: new (code: string, opts?: { filename?: string }) => {
      runInContext: (ctx: object, opts?: { timeout?: number }) => unknown;
    };
  };
  readonly script: { runInContext: (ctx: object, opts?: { timeout?: number }) => unknown };
}

let cachedNodeVmRuntime: CachedNodeVmRuntime | null | undefined;

function getIsolatedNodeVmRuntime(): CachedNodeVmRuntime | null {
  if (cachedNodeVmRuntime !== undefined) return cachedNodeVmRuntime;
  try {
    const proc = (
      globalThis as {
        process?: { getBuiltinModule?: (id: string) => unknown };
      }
    ).process;
    if (!proc || typeof proc.getBuiltinModule !== "function") {
      cachedNodeVmRuntime = null;
      return null;
    }
    const vmMod = proc.getBuiltinModule("node:vm") as CachedNodeVmRuntime["vm"] | undefined;
    const fsMod = proc.getBuiltinModule("node:fs") as { readFileSync: (p: string, enc: string) => string } | undefined;
    const modUtil = proc.getBuiltinModule("node:module") as
      | { createRequire: (url: string) => { resolve: (id: string) => string } }
      | undefined;
    if (!vmMod || !fsMod || !modUtil) {
      cachedNodeVmRuntime = null;
      return null;
    }
    const req = modUtil.createRequire(import.meta.url);
    const bundlePath = req.resolve("@intelligent-ui/sandbox-runtime/bundle");
    const bundleSrc = fsMod.readFileSync(bundlePath, "utf8");
    const script = new vmMod.Script(bundleSrc, { filename: "sandbox-runtime.js" });
    cachedNodeVmRuntime = { vm: vmMod, script };
    return cachedNodeVmRuntime;
  } catch {
    cachedNodeVmRuntime = null;
    return null;
  }
}

const DRY_RUN_TIMEOUT_MS = 1000;

export function runIsolatedDryRun(
  generatedCode: string,
  definitions: Record<string, string> | undefined,
  componentResults: Record<string, ComponentResultEnvelope> | undefined,
  maxSteps: number
): SandboxStepResult {
  const nodeVm = getIsolatedNodeVmRuntime();
  if (nodeVm) {
    const vmCtx = nodeVm.vm.createContext(Object.create(null), {
      codeGeneration: { strings: false, wasm: false },
    });
    const rpcSlot = "__iui_dry_run_rpc__";
    try {
      Object.defineProperty(vmCtx, "__IUI_HOST_OPTIONS__", {
        value: { maxContexts: 1, maxSteps },
        configurable: true,
        enumerable: false,
      });
      nodeVm.script.runInContext(vmCtx, { timeout: DRY_RUN_TIMEOUT_MS });
      const bridge = nodeVm.vm.runInContext(
        "(() => { const b = globalThis.__IUI_SANDBOX__; delete globalThis.__IUI_SANDBOX__; return b; })()",
        vmCtx,
        { timeout: DRY_RUN_TIMEOUT_MS, filename: "dry-run-detach.js" }
      ) as NodeVmBridge;
      const compileScoped = (source: string, filename: string) => {
        nodeVm.vm.compileFunction(`"use strict";\n${source}`, [], { parsingContext: vmCtx, filename });
        return nodeVm.vm.compileFunction(buildScopedRunnerBody(source), [SANDBOX_SCOPE_PARAM], {
          parsingContext: vmCtx,
          filename,
        });
      };
      const runner = compileScoped(generatedCode, "dry-run-program.js");
      const precompiledDefs: Record<string, (...args: unknown[]) => unknown> | undefined =
        definitions && Object.keys(definitions).length > 0 ? Object.create(null) : undefined;
      if (precompiledDefs && definitions) {
        for (const [name, src] of Object.entries(definitions)) {
          precompiledDefs[name] = compileScoped(src, `dry-run-def-${name}.js`);
        }
      }
      bridge.registerPrecompiled(runner, precompiledDefs);
      const reqJson = JSON.stringify({
        method: "mount",
        contextId: "compile-dry-run",
        code: "__precompiled__",
        ...(definitions && Object.keys(definitions).length > 0 ? { definitions } : {}),
        componentResults: componentResults ?? {},
      });
      Object.defineProperty(vmCtx, rpcSlot, {
        value: () => bridge.handleMessage(reqJson),
        configurable: true,
        enumerable: false,
      });
      const rawOut = nodeVm.vm.runInContext(
        `(() => { const fn = globalThis[${JSON.stringify(rpcSlot)}]; delete globalThis[${JSON.stringify(rpcSlot)}]; return fn(); })()`,
        vmCtx,
        { timeout: DRY_RUN_TIMEOUT_MS, filename: "dry-run-mount.js" }
      );
      if (typeof rawOut !== "string") {
        return {
          ops: [],
          error: { code: "SANDBOX_RUNTIME_ERROR", message: "Isolated dry-run returned non-string response" },
        };
      }
      return JSON.parse(rawOut) as SandboxStepResult;
    } catch (err) {
      const e = err as Error & { code?: string };
      if (e?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /timed out/i.test(e?.message ?? "")) {
        throw new CompilerError(
          "SANDBOX_TIMEOUT",
          `Initial render dry-run timed out after ${DRY_RUN_TIMEOUT_MS}ms`
        );
      }
      throw new CompilerError(e?.code ?? "SANDBOX_RUNTIME_ERROR", e?.message ?? String(err));
    } finally {
      try {
        delete (vmCtx as Record<string, unknown>)[rpcSlot];
      } catch {}
    }
  }

  // Non-Node fallback (e.g. Apple JavaScriptCore compiler-bundle.js inside an isolated JSVirtualMachine).
  const evaluator = createSandboxHost({ maxContexts: 1, maxSteps });
  const dryRun = evaluator.mount(
    "compile-dry-run",
    generatedCode,
    definitions,
    componentResults
  );
  evaluator.unmount("compile-dry-run");
  return dryRun;
}
