import type {
  ComponentResultEnvelope,
  PartialHostContext,
  PropValue,
} from "@intelligent-ui/protocol";
import type { WebSandboxHostContract, WebSandboxStepResult } from "./index.js";
import { VisibilityAwareWatchdog } from "./watchdog.js";

export interface IframeSandboxHostOptions {
  readonly timeoutMs?: number;
  readonly container?: HTMLElement;
}

function makeNonce(): string {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

function escapeInlineScript(source: string): string {
  return source.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
}

function buildIsolatedSrcdoc(runtimeSource: string, nonce: string, handshakeToken: string): string {
  const safeRuntime = escapeInlineScript(runtimeSource);
  const glue = `
(function () {
  var TOKEN = ${JSON.stringify(handshakeToken)};
  var bridge = globalThis.__IUI_SANDBOX__;
  try { delete globalThis.__IUI_SANDBOX__; } catch (e) {}
  window.addEventListener("message", function onConnect(ev) {
    var d = ev.data;
    if (!d || d.type !== "iui:connect" || d.token !== TOKEN || !ev.ports || !ev.ports[0]) return;
    window.removeEventListener("message", onConnect);
    var port = ev.ports[0];
    port.onmessage = function (m) {
      var req = m.data || {};
      var out = bridge.handleMessage(req.json || "{}");
      port.postMessage({ id: req.id, json: out });
    };
    port.postMessage({ type: "iui:ready", token: TOKEN });
  });
  window.parent.postMessage({ type: "iui:boot", token: TOKEN }, "*");
})();`;

  return [
    "<!doctype html>",
    "<html><head><meta charset=\"utf-8\">",
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}' 'unsafe-eval'; base-uri 'none'; form-action 'none'; connect-src 'none'; img-src 'none'; style-src 'none'; object-src 'none'">`,
    "</head><body>",
    `<script nonce="${nonce}">${safeRuntime}\n${glue}</script>`,
    "</body></html>",
  ].join("");
}

type IframeMode =
  | { readonly kind: "srcdoc"; readonly runtimeSource: string }
  | { readonly kind: "url"; readonly runnerUrl: string; readonly expectedOrigin: string };

/**
 * Isolated browser `<iframe>` sandbox host with `sandbox="allow-scripts"` (explicitly omitting
 * `allow-same-origin`) and `MessageChannel` RPC. Supports both cross-origin remote runner URLs
 * (`fromRunnerUrl`, refusing same-origin URLs) and zero-CDN opaque-origin `srcdoc` CSP sandboxes
 * (`fromBundleSource`).
 */
export class IframeSandboxHost implements WebSandboxHostContract {
  private readonly mode: IframeMode;
  private readonly timeoutMs: number;
  private readonly container?: HTMLElement;
  private readonly watchdog = new VisibilityAwareWatchdog();
  private iframe: HTMLIFrameElement | null = null;
  private port: MessagePort | null = null;
  private pendingBootPort: MessagePort | null = null;
  private bootListener: ((ev: MessageEvent) => void) | null = null;
  private activeBootAbort: ((err: Error) => void) | null = null;
  private readyPromise: Promise<MessagePort> | null = null;
  private disposed = false;
  private nextReqId = 1;
  private retriedPreReady = false;
  private pending = new Map<number, { resolve: (val: unknown) => void; timerId: number }>();

  private constructor(mode: IframeMode, options: IframeSandboxHostOptions = {}) {
    this.mode = mode;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.container = options.container;
  }

  /**
   * Creates a cross-origin isolated iframe host backed by a remote runner HTML page.
   * Refuses same-origin URLs so sandboxed code can never share the host app's origin.
   */
  static fromRunnerUrl(runnerUrl: string, options: IframeSandboxHostOptions = {}): IframeSandboxHost {
    const parsed = new URL(runnerUrl);
    if (typeof window !== "undefined" && parsed.origin === window.location.origin) {
      throw new Error("IframeSandboxHost runnerUrl must use a different origin from the host window");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error(`Unsupported runnerUrl protocol "${parsed.protocol}"`);
    }
    return new IframeSandboxHost(
      { kind: "url", runnerUrl: parsed.toString(), expectedOrigin: parsed.origin },
      options
    );
  }

  /**
   * Creates an opaque-origin (`null` origin) isolated iframe host from bundled `sandbox-runtime.js`
   * using `sandbox="allow-scripts"` (without `allow-same-origin`) and strict nonce CSP.
   */
  static fromBundleSource(runtimeSource: string, options: IframeSandboxHostOptions = {}): IframeSandboxHost {
    return new IframeSandboxHost({ kind: "srcdoc", runtimeSource }, options);
  }

  async prewarm(): Promise<void> {
    if (this.disposed) return;
    await this.ensureReadyPort();
  }

  dispose(): void {
    this.disposed = true;
    this.recycleFrame({
      ops: [],
      error: { code: "SANDBOX_DISPOSED", message: "Iframe sandbox host was disposed" },
    });
    this.watchdog.dispose();
  }

  private ensureReadyPort(): Promise<MessagePort> {
    if (this.port) return Promise.resolve(this.port);
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = this.bootFrame().catch((err) => {
      if (!this.retriedPreReady && !this.disposed) {
        this.retriedPreReady = true;
        this.teardownFrameOnly();
        this.readyPromise = this.bootFrame();
        return this.readyPromise;
      }
      this.readyPromise = null;
      throw err;
    });
    return this.readyPromise;
  }

  private bootFrame(): Promise<MessagePort> {
    if (typeof document === "undefined" || typeof window === "undefined") {
      return Promise.reject(new Error("IframeSandboxHost requires a browser DOM environment"));
    }
    return new Promise<MessagePort>((resolve, reject) => {
      const handshakeToken = makeNonce();
      const nonce = makeNonce();
      const iframe = document.createElement("iframe");
      iframe.hidden = true;
      iframe.setAttribute("referrerpolicy", "no-referrer");
      iframe.setAttribute("sandbox", "allow-scripts");
      iframe.style.display = "none";

      let settled = false;
      const bootTimerId = this.watchdog.schedule(this.timeoutMs, () => {
        if (settled) return;
        settled = true;
        this.activeBootAbort = null;
        this.teardownFrameOnly();
        reject(new Error(`Iframe sandbox failed to boot within ${this.timeoutMs}ms`));
      });

      const finishError = (message: string) => {
        if (settled) return;
        settled = true;
        this.activeBootAbort = null;
        this.watchdog.cancel(bootTimerId);
        this.teardownFrameOnly();
        reject(new Error(message));
      };

      this.activeBootAbort = (err: Error) => {
        if (settled) return;
        settled = true;
        this.activeBootAbort = null;
        this.watchdog.cancel(bootTimerId);
        reject(err);
      };

      const onBootMessage = (ev: MessageEvent) => {
        if (ev.source !== iframe.contentWindow) return;
        if (this.mode.kind === "url" && ev.origin !== this.mode.expectedOrigin && ev.origin !== "null") return;
        const data = ev.data as { type?: string; token?: string } | undefined;
        if (!data || data.type !== "iui:boot") return;
        if (this.mode.kind === "srcdoc" && data.token !== handshakeToken) return;

        window.removeEventListener("message", onBootMessage);
        this.bootListener = null;

        const channel = new MessageChannel();
        const port = channel.port1;
        this.pendingBootPort = port;
        port.onmessage = (m: MessageEvent) => {
          const payload = m.data as { type?: string; token?: string; id?: number; json?: string } | undefined;
          if (!payload) return;
          if (payload.type === "iui:ready") {
            if (this.mode.kind === "srcdoc" && payload.token !== handshakeToken) return;
            if (settled) return;
            settled = true;
            this.activeBootAbort = null;
            this.watchdog.cancel(bootTimerId);
            if (this.pendingBootPort === port) this.pendingBootPort = null;
            this.port = port;
            this.retriedPreReady = false;
            resolve(port);
            return;
          }
          if (typeof payload.id !== "number") return;
          const entry = this.pending.get(payload.id);
          if (!entry) return;
          this.watchdog.cancel(entry.timerId);
          this.pending.delete(payload.id);
          try {
            entry.resolve(JSON.parse(payload.json || "{}"));
          } catch {
            entry.resolve({
              ops: [],
              error: { code: "RPC_DECODE_FAILED", message: "Invalid JSON from iframe sandbox" },
            });
          }
        };
        port.start?.();
        // sandbox="allow-scripts" without allow-same-origin produces an opaque "null" origin;
        // ev.source === iframe.contentWindow + per-frame handshakeToken + private MessageChannel locks delivery.
        iframe.contentWindow?.postMessage(
          { type: "iui:connect", token: handshakeToken },
          "*",
          [channel.port2]
        );
      };

      this.bootListener = onBootMessage;
      window.addEventListener("message", onBootMessage);
      iframe.onerror = () => finishError("Iframe sandbox failed to load");

      if (this.mode.kind === "srcdoc") {
        iframe.srcdoc = buildIsolatedSrcdoc(this.mode.runtimeSource, nonce, handshakeToken);
      } else {
        iframe.src = this.mode.runnerUrl;
      }

      this.iframe = iframe;
      (this.container ?? document.body ?? document.documentElement).appendChild(iframe);
    });
  }

  private teardownFrameOnly(): void {
    const abortBoot = this.activeBootAbort;
    this.activeBootAbort = null;
    if (this.bootListener && typeof window !== "undefined") {
      window.removeEventListener("message", this.bootListener);
      this.bootListener = null;
    }
    try {
      this.pendingBootPort?.close();
    } catch {}
    this.pendingBootPort = null;
    try {
      this.port?.close();
    } catch {}
    this.port = null;
    this.readyPromise = null;
    try {
      this.iframe?.remove();
    } catch {}
    this.iframe = null;
    if (abortBoot) {
      abortBoot(new Error(this.disposed ? "Iframe sandbox host was disposed" : "Iframe sandbox frame was recycled"));
    }
  }

  private recycleFrame(failurePayload: WebSandboxStepResult): void {
    this.teardownFrameOnly();
    for (const [, entry] of this.pending) {
      this.watchdog.cancel(entry.timerId);
      entry.resolve(failurePayload);
    }
    this.pending.clear();
  }

  private async sendRpc<T = WebSandboxStepResult>(payload: Record<string, unknown>): Promise<T> {
    if (this.disposed) {
      return {
        ops: [],
        error: { code: "SANDBOX_DISPOSED", message: "Iframe sandbox host was disposed" },
      } as T;
    }
    let json: string;
    try {
      json = JSON.stringify(payload);
    } catch (err) {
      return {
        ops: [],
        error: {
          code: "RPC_ENCODE_FAILED",
          message: err instanceof Error ? err.message : String(err),
        },
      } as T;
    }
    let port: MessagePort;
    try {
      port = await this.ensureReadyPort();
    } catch (err) {
      return {
        ops: [],
        error: {
          code: this.disposed ? "SANDBOX_DISPOSED" : "SANDBOX_BOOT_FAILED",
          message: err instanceof Error ? err.message : String(err),
        },
      } as T;
    }
    if (this.disposed || port !== this.port) {
      return {
        ops: [],
        error: {
          code: this.disposed ? "SANDBOX_DISPOSED" : "SANDBOX_RECYCLED",
          message: this.disposed ? "Iframe sandbox host was disposed" : "Iframe sandbox port was recycled before send",
        },
      } as T;
    }

    return new Promise<T>((resolve) => {
      const id = this.nextReqId++;
      const timerId = this.watchdog.schedule(this.timeoutMs, () => {
        this.recycleFrame({
          ops: [],
          error: { code: "SANDBOX_TIMEOUT", message: `Iframe sandbox timed out after ${this.timeoutMs}ms` },
        });
      });
      this.pending.set(id, { resolve: resolve as (val: unknown) => void, timerId });
      try {
        port.postMessage({ id, json });
      } catch (err) {
        this.watchdog.cancel(timerId);
        this.pending.delete(id);
        resolve({
          ops: [],
          error: {
            code: "SANDBOX_RPC_FAILED",
            message: err instanceof Error ? err.message : String(err),
          },
        } as T);
      }
    });
  }

  async mount(
    contextId: string,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>,
    programState?: Record<string, unknown>,
    hostContext?: PartialHostContext
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "mount", contextId, code, definitions, componentResults, programState, hostContext });
  }

  async updateGeneration(
    contextId: string,
    generation: number,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "updateGeneration", contextId, generation, code, definitions, componentResults });
  }

  async updateComponentResults(
    contextId: string,
    componentResults: Record<string, ComponentResultEnvelope>
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "updateComponentResults", contextId, componentResults });
  }

  async updateHostContext(
    contextId: string,
    hostContext: PartialHostContext
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "updateHostContext", contextId, hostContext });
  }

  async updateProgramState(
    contextId: string,
    programState: Record<string, unknown>
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "updateProgramState", contextId, programState });
  }

  async dispatchCallback(
    contextId: string,
    callbackId: number,
    args: readonly PropValue[],
    isUserInteraction = true
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "dispatchCallback", contextId, callbackId, args, isUserInteraction });
  }

  async exportProgramState(contextId: string): Promise<Record<string, unknown> | null> {
    const res = await this.sendRpc<{ state?: Record<string, unknown> | null }>({
      method: "exportProgramState",
      contextId,
    });
    return res?.state && typeof res.state === "object" ? res.state : null;
  }

  async unmount(contextId: string): Promise<void> {
    await this.sendRpc({ method: "unmount", contextId });
  }
}
