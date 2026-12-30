import { createUISession } from "@intelligent-ui/compiler";
import type { ComponentResultEnvelope } from "@intelligent-ui/protocol";
import { AGENT_COMPONENTS } from "../ui/components.mjs";
import { formatClientContext, sanitizeClientContext } from "../ui/prompt.mjs";
import { randomUUID } from "node:crypto";
import type { ChatMessage, ChatStreamEvent } from "@chat-agent/chat-contract";
import { config } from "@chat-agent/config";
import { RequestError, safeErrorMessage } from "../errors";
import { sessionSnapshot, type RuntimeChatSession } from "../sessions/chat-session";
import type { SessionStore } from "../sessions/session-store";
import type { AssistantAgentFactory } from "../agent/create-agent";
import { presentationContext } from "../ui/presentation";
import { extractComponentResults } from "../tools/mcp-tool-bridge.mjs";

/** Runs one conversational turn. It owns no HTTP response or client event format. */
export class ChatService {
  constructor(
    private readonly store: SessionStore,
    private readonly createAgent: AssistantAgentFactory,
    private readonly hasModelCredentials: (session: RuntimeChatSession) => boolean = () => Boolean(config.model.apiKey),
  ) {}

  async run(session: RuntimeChatSession, content: unknown, emit: (event: ChatStreamEvent) => void, signal: AbortSignal, presentation?: unknown, context?: unknown): Promise<void> {
    if (typeof content !== "string" || !content.trim() || content.length > 30_000) throw new RequestError(400, "请输入有效的消息。");
    if (session.busy) throw new RequestError(409, "这段对话正在生成回复。");
    if (!this.hasModelCredentials(session)) throw new RequestError(503, "未配置模型凭据。");

    const state = sanitizeClientContext(context);
    if (state && !state.ok) throw new RequestError(400, state.error!);
    const agent = session.agent ??= this.createAgent({ id: session.id, messages: session.agentMessages, modelId: session.modelId });
    const programId = randomUUID();
    const ui = createUISession({ programId, components: AGENT_COMPONENTS, onlyWhenRichUI: true,
      validateInitialRender: true, failOnRenderAnomaly: true, fallbackOnError: true });
    if (Object.keys(session.componentResults).length > 0) {
      ui.setComponentResults(session.componentResults);
    }
    session.busy = true;
    let settle!: () => void;
    session.settled = new Promise<void>(resolve => { settle = resolve; });
    const previousAgentMessages = [...agent.state.messages];
    const previousMessages = [...session.messages];
    const previousComponentResults = { ...session.componentResults };
    const turnComponentResults: Record<string, ComponentResultEnvelope> = {};
    const input: ChatMessage = { id: randomUUID(), role: "user", content: content.trim(), createdAt: new Date().toISOString() };
    const layout = presentationContext(presentation);
    const question = formatClientContext(input.content, state?.value);
    const prompt = { role: "user" as const,
      content: layout ? [{ type: "text" as const, text: question }, { type: "text" as const, text: layout }] : question,
      timestamp: Date.now() };
    const output: ChatMessage = { id: programId, role: "assistant", content: "", createdAt: new Date().toISOString() };
    session.messages.push(input);
    if (session.title === "新对话") session.title = input.content.slice(0, 30);

    let failure: string | undefined;
    let separateText = false;
    const unsubscribe = agent.subscribe(event => {
      if (event.type === "tool_execution_start") {
        emit({ type: "tool_start", name: event.toolName, toolId: event.toolCallId });
      }
      if (event.type === "tool_execution_end") {
        if (!event.isError) {
          const results = extractComponentResults(event.result);
          if (Object.keys(results).length > 0) {
            ui.setComponentResults(results);
            Object.assign(turnComponentResults, results);
            const dataFrame = ui.pushFrame("");
            if (dataFrame?.type === "ui_program") emit({ type: "ui_program", uiProgram: dataFrame.payload });
          }
        }
        emit({ type: "tool_end", name: event.toolName, toolId: event.toolCallId, ok: !event.isError });
      }
      if (event.type === "message_start" && event.message.role === "assistant") separateText = output.content.length > 0;
      if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
        const text = (separateText ? "\n\n" : "") + event.assistantMessageEvent.delta;
        separateText = false;
        output.content += text;
        const frame = ui.pushFrame(text);
        if (frame?.type === "markdown") emit({ type: "delta", text: frame.delta });
        else if (frame?.type === "ui_program") emit({ type: "ui_program", uiProgram: frame.payload });
      }
      if (event.type === "message_end" && event.message.role === "assistant") {
        if (event.message.stopReason === "error") failure = safeErrorMessage(event.message.errorMessage || "模型请求失败");
        if (event.message.stopReason === "aborted") failure = "生成已停止。";
      }
    });
    const abort = () => agent.abort();
    signal.addEventListener("abort", abort, { once: true });
    try {
      emit({ type: "start", user: input, assistant: output });
      signal.throwIfAborted();
      await agent.prompt(prompt);
      if (failure || signal.aborted) throw new Error(failure || "生成已停止。");
      if (!output.content.trim()) throw new Error("模型没有返回文本内容。");
      const final = ui.finishFrame();
      if (final?.type === "ui_program") {
        output.uiProgram = final.payload;
        emit({ type: "ui_program", uiProgram: final.payload });
      } else if (final?.type === "markdown") {
        if (final.delta) emit({ type: "delta", text: final.delta });
        if (final.fellBack) output.content = final.text;
      }
      if (Object.keys(turnComponentResults).length > 0) {
        session.componentResults = { ...previousComponentResults, ...turnComponentResults };
      }
      session.messages.push(output);
      session.updatedAt = new Date().toISOString();
      await this.store.save(session);
      emit({ type: "done", session: { ...sessionSnapshot(session), busy: false } });
    } catch (error) {
      agent.state.messages = [...previousAgentMessages, prompt];
      session.messages = [...previousMessages, input];
      session.componentResults = previousComponentResults;
      session.updatedAt = new Date().toISOString();
      let message = safeErrorMessage(error);
      try { await this.store.save(session); } catch { message += " 会话未能保存到磁盘。"; }
      emit({ type: "error", message });
    } finally {
      signal.removeEventListener("abort", abort);
      unsubscribe();
      session.busy = false;
      settle();
    }
  }
}
