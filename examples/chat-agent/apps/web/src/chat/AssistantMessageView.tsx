import { createElement, useEffect, useReducer, useState, type ReactNode } from "react";
import { TextContentWrapper } from "@openuidev/react-ui";
import { useThread, useThreadList, type AssistantMessage } from "@openuidev/react-headless";
import { renderStoreToVNode, WebProgramSessionController, WebWorkerSandboxHost } from "@intelligent-ui/web";
import type { ActionEnvelope, UIProgramPayload } from "@intelligent-ui/protocol";
import runtime from "../../../../../../packages/sandbox-runtime/dist/sandbox-runtime.js?raw";
import { MessageActions } from "./MessageActions";
import { useFrame } from "./program-stream";

const sandbox = WebWorkerSandboxHost.fromBundleSource(runtime);

function Program({ payload, onAction }: { payload: UIProgramPayload; onAction: (a: ActionEnvelope) => void }) {
  const [controller] = useState(() => new WebProgramSessionController(crypto.randomUUID(), sandbox));
  const [, redraw] = useReducer(n => n + 1, 0);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => { void controller.unmount(); }, [controller]);
  useEffect(() => {
    let active = true;
    controller.load(payload).then(result => {
      if (!active) return;
      setFailed(Boolean(result.error));
      redraw();
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [controller, payload]);
  if (failed) return <div className="chat-bubble"><TextContentWrapper textMarkdown={payload.fallbackMarkdown} /></div>;
  if (!controller.isMounted) return null;
  return <>{controller.store.getMessageSegments().map(({ index, nodeIds }) => {
    const compact = nodeIds.every(id => {
      const node = controller.store.getNode(id);
      return node?.kind === "text" || (node?.kind === "element" && ["text", "title", "markdown"].includes(node.type));
    });
    return <div key={index} className={compact ? "chat-bubble" : "chat-bubble rich"} data-segment={index}>
      {renderStoreToVNode<ReactNode>(controller.store, createElement, {
        nodeIds, onAction,
        async onCallback(id, args) {
          const result = await controller.dispatchCallback(id, args);
          if (result.error) { setFailed(true); return; }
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
  const [image, setImage] = useState("");
  function onAction({ type, payload }: ActionEnvelope) {
    if (type === "issue_new_turn" && typeof payload?.message === "string") {
      const next = { role: "user" as const, content: payload.message, context: payload.context };
      void processMessage(next);
    }
    if (type === "copy" && typeof payload?.text === "string") {
      void navigator.clipboard?.writeText(payload.text);
    }
    if (type === "open_url" && typeof payload?.url === "string" && /^https?:[/][/]/i.test(payload.url)) {
      window.open(payload.url, "_blank", "noopener,noreferrer");
    }
    if (type === "open_image_lightbox" && typeof payload?.src === "string") setImage(payload.src);
  }
  const program = message.uiProgram ?? frame;
  const source = message.content || "";
  const preview = isStreaming ? source.split(/<[A-Z]|(?:export )?const |\x60\x60\x60mdx/)[0] : source;
  return <div className="openui-agent-thread-message-assistant"><div className="openui-agent-thread-message-assistant__content lab-message">
    {program ? <Program key={program.programId} payload={program} onAction={onAction} />
      : preview && <div className="chat-bubble"><TextContentWrapper textMarkdown={preview} /></div>}
    {!isStreaming && source && <MessageActions content={program?.fallbackMarkdown || source} source={program ? source : ""} />}
    {image && <dialog aria-label="图片预览" ref={d => { if (d && !d.open) d.showModal(); }}
      onClose={() => setImage("")} onClick={() => setImage("")}>
      <button onClick={() => setImage("")}>关闭</button>
      <img src={image} alt="图片预览" style={{display:"block",maxWidth:"85vw",maxHeight:"80vh"}} />
    </dialog>}
  </div></div>;
}
