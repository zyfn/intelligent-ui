import { Component, createElement, useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { TextContentWrapper } from "@openuidev/react-ui";
import { useThread, useThreadList, type AssistantMessage } from "@openuidev/react-headless";
import {
  createNodeErrorBoundary,
  IframeSandboxHost,
  renderStoreToVNode,
  WebControlEventStore,
  WebInteractionCapabilityGate,
  WebProgramSessionController,
} from "@intelligent-ui/web";
import type { ActionEnvelope, HostContext, UIProgramPayload } from "@intelligent-ui/protocol";
import runtime from "../../../../../../packages/sandbox-runtime/dist/sandbox-runtime.js?raw";
import { MessageActions } from "./MessageActions";
import { useFrame } from "./program-stream";

const sandbox = IframeSandboxHost.fromBundleSource(runtime);
if (typeof document !== "undefined") {
  void sandbox.prewarm().catch(() => {});
}
const NodeErrorBoundary = createNodeErrorBoundary(Component);
const FATAL_ERROR_CODES = new Set(["STEP_LIMIT_EXCEEDED", "EFFECT_LOOP_EXCEEDED", "SANDBOX_TIMEOUT"]);

function readHostContext(): HostContext {
  const dark = typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const width = typeof window !== "undefined" ? window.innerWidth : 1024;
  return {
    theme: dark ? "dark" : "light",
    breakpoint: width >= 768 ? "regular" : "compact",
    locale: typeof navigator !== "undefined" && navigator.language ? navigator.language : "zh-CN",
  };
}

function Program({ payload, onAction }: { payload: UIProgramPayload; onAction: (a: ActionEnvelope) => void }) {
  const [controller] = useState(() => new WebProgramSessionController(crypto.randomUUID(), sandbox));
  const [controlEvents] = useState(() => new WebControlEventStore());
  const [gestureGate] = useState(() => new WebInteractionCapabilityGate());
  const activeGestureRef = useRef<ReturnType<WebInteractionCapabilityGate["captureFromEvent"]>>(null);
  const [, redraw] = useReducer(n => n + 1, 0);
  const [failed, setFailed] = useState(false);
  useEffect(() => controlEvents.subscribe(() => redraw()), [controlEvents]);
  useEffect(() => () => {
    gestureGate.dispose();
    void controller.unmount();
  }, [controller, gestureGate]);
  useEffect(() => {
    let active = true;
    void controller.updateHostContext(readHostContext());
    controller.load(payload).then(result => {
      if (!active) return;
      const hasTree = controller.store.rootIds.length > 0;
      const fatal = Boolean(result.error && (FATAL_ERROR_CODES.has(result.error.code) || !hasTree));
      setFailed(fatal);
      redraw();
    }).catch(() => { if (active && controller.store.rootIds.length === 0) setFailed(true); });
    return () => { active = false; };
  }, [controller, payload]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const syncHost = () => {
      if (!controller.isMounted) return;
      void controller.updateHostContext(readHostContext()).then(() => redraw()).catch(() => {});
    };
    window.addEventListener("resize", syncHost);
    media?.addEventListener?.("change", syncHost);
    return () => {
      window.removeEventListener("resize", syncHost);
      media?.removeEventListener?.("change", syncHost);
    };
  }, [controller]);
  const captureGesture = (ev: { nativeEvent?: { isTrusted?: boolean }; isTrusted?: boolean }) => {
    if (activeGestureRef.current) gestureGate.revoke(activeGestureRef.current);
    activeGestureRef.current = gestureGate.captureFromEvent(ev);
  };
  if (failed) return <div className="chat-bubble"><TextContentWrapper textMarkdown={payload.fallbackMarkdown} /></div>;
  if (!controller.isMounted) return null;
  return <>{controller.store.getMessageSegments().map(({ index, nodeIds }) => {
    const compact = nodeIds.every(id => {
      const node = controller.store.getNode(id);
      return node?.kind === "text" || (node?.kind === "element" && ["text", "title", "markdown"].includes(node.type));
    });
    return <div
      key={index}
      className={compact ? "chat-bubble" : "chat-bubble rich"}
      data-segment={index}
      onClickCapture={captureGesture}
      onChangeCapture={captureGesture}
      onKeyDownCapture={captureGesture}
      onPointerUpCapture={captureGesture}
    >
      {renderStoreToVNode<ReactNode>(controller.store, createElement, {
        nodeIds,
        onAction,
        controlEventStore: controlEvents,
        nodeErrorBoundary: NodeErrorBoundary,
        async onCallback(id, args) {
          const isTrustedGesture = gestureGate.consume(activeGestureRef.current);
          activeGestureRef.current = null;
          const result = await controller.dispatchCallback(id, args, isTrustedGesture);
          if (result.error) {
            if (FATAL_ERROR_CODES.has(result.error.code) || controller.store.rootIds.length === 0) {
              setFailed(true);
              return;
            }
            redraw();
            return;
          }
          redraw();
          result.emittedActions?.forEach(onAction);
        },
      })}
    </div>;
  })}</>;
}

export function AssistantMessageView({ message, isStreaming }: {
  message: AssistantMessage & { uiProgram?: UIProgramPayload }; isStreaming: boolean
}) {
  const processMessage = useThread(s => s.processMessage);
  const selected = useThreadList(s => s.selectedThreadId);
  const last = useThread(s => s.messages.at(-1)?.id === message.id);
  const frame = useFrame(last ? selected : null);
  const [image, setImage] = useState<{ src: string; alt: string } | null>(null);
  function onAction(action: ActionEnvelope, depth = 0) {
    if (depth > 8) return;
    const { type, payload, fallbackAction } = action;
    if (type === "issue_new_turn" && typeof payload?.message === "string") {
      const next = { role: "user" as const, content: payload.message, context: payload.context };
      void processMessage(next);
      return;
    }
    if (type === "copy" && typeof payload?.text === "string") {
      void navigator.clipboard?.writeText(payload.text).catch(() => {});
      return;
    }
    if (type === "share") {
      const shareData = {
        ...(typeof payload?.title === "string" ? { title: payload.title } : {}),
        ...(typeof payload?.text === "string" ? { text: payload.text } : {}),
        ...(typeof payload?.url === "string" && /^https?:[/][/]/i.test(payload.url) ? { url: payload.url } : {}),
      };
      if (typeof navigator !== "undefined" && typeof navigator.share === "function" && Object.keys(shareData).length > 0) {
        void navigator.share(shareData).catch(() => {});
        return;
      }
      const fallbackText = [shareData.title, shareData.text, shareData.url].filter(Boolean).join("\n");
      if (fallbackText) {
        void navigator.clipboard?.writeText(fallbackText).catch(() => {});
        return;
      }
    }
    if (type === "open_citation") {
      const directUrl = typeof payload?.url === "string" && /^https?:[/][/]/i.test(payload.url) ? payload.url : "";
      if (directUrl) {
        window.open(directUrl, "_blank", "noopener,noreferrer");
        return;
      }
      const rawRef = typeof payload?.ref === "string" ? payload.ref : (typeof payload?.index === "string" ? payload.index : "");
      const idx = Number.parseInt(rawRef.split(",")[0] ?? "", 10);
      if (Number.isInteger(idx) && idx >= 1) {
        const text = (message.uiProgram ?? frame)?.fallbackMarkdown || message.content || "";
        const unique: string[] = [];
        for (const m of text.matchAll(/https?:\/\/[^\s)\]>"]+/gi)) {
          if (!unique.includes(m[0])) unique.push(m[0]);
        }
        const target = unique[idx - 1];
        if (target) {
          window.open(target, "_blank", "noopener,noreferrer");
          return;
        }
      }
    }
    if (type === "open_url" && typeof payload?.url === "string" && /^https?:[/][/]/i.test(payload.url)) {
      window.open(payload.url, "_blank", "noopener,noreferrer");
      return;
    }
    if (type === "open_image_lightbox" && typeof payload?.src === "string") {
      setImage({ src: payload.src, alt: typeof payload?.alt === "string" ? payload.alt : "" });
      return;
    }
    if (fallbackAction) onAction(fallbackAction, depth + 1);
  }
  const program = message.uiProgram ?? frame;
  const source = message.content || "";
  const preview = isStreaming
    ? source.split(/(?:^|\n)\s*(?:<[A-Z]|(?:export\s+)?(?:const|let|var|function)\s+|\x60\x60\x60(?:mdx|jsx|tsx)\b)/)[0]
    : source;
  return <div className="openui-agent-thread-message-assistant"><div className="openui-agent-thread-message-assistant__content lab-message">
    {program ? <Program key={program.programId} payload={program} onAction={onAction} />
      : preview && <div className="chat-bubble"><TextContentWrapper textMarkdown={preview} /></div>}
    {!isStreaming && source && <MessageActions content={program?.fallbackMarkdown || source} source={program ? source : ""} />}
    {image && <dialog aria-label={image.alt || "图片预览"} ref={d => { if (d && !d.open) d.showModal(); }}
      onClose={() => setImage(null)} onClick={() => setImage(null)}>
      <button onClick={() => setImage(null)}>关闭</button>
      <img src={image.src} alt={image.alt || "图片预览"} style={{display:"block",maxWidth:"85vw",maxHeight:"80vh"}} />
    </dialog>}
  </div></div>;
}
