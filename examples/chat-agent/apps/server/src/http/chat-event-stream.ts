import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import type { ChatStreamEvent } from "@open-ui-pi/chat-contract";

export type ChatStreamProtocol = "native-sse" | "ag-ui";

/** HTTP transport only. Agent execution emits the same application events for both clients. */
export function createChatEventStream(response: ServerResponse, sessionId: string, protocol: ChatStreamProtocol) {
  const controller = new AbortController();
  const runId = randomUUID();
  let messageId: string;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  const stopHeartbeat = () => { clearInterval(heartbeat); heartbeat = undefined; };
  const onClose = () => {
    stopHeartbeat();
    if (!response.writableFinished) controller.abort();
  };
  response.on("close", onClose);
  const write = (value: unknown) => response.write(`data: ${JSON.stringify(value)}\n\n`);

  return {
    signal: controller.signal,
    emit(event: ChatStreamEvent): void {
      if (response.destroyed) return;
      if (!response.headersSent) response.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive",
      });
      // SSE comments keep the transport alive while the model thinks or tools run.
      // Clients ignore comments; only real application events enter the reply.
      heartbeat ??= setInterval(() => {
        if (!response.destroyed && !response.writableEnded) response.write(": keep-alive\n\n");
      }, 15_000);
      heartbeat.unref();
      if (protocol === "native-sse") { write(event); return; }
      switch (event.type) {
        case "start":
          messageId = event.assistant.id;
          write({ type: "RUN_STARTED", threadId: sessionId, runId });
          write({ type: "TEXT_MESSAGE_START", messageId, role: "assistant" });
          break;
        case "delta": write({ type: "TEXT_MESSAGE_CONTENT", messageId, delta: event.text }); break;
        case "ui_program": write({ type: "CUSTOM", name: "ui_program", value: { messageId, uiProgram: event.uiProgram } }); break;
        case "tool_start":
        case "tool_end": write({ type: "CUSTOM", name: event.type, value: event }); break;
        case "done":
          write({ type: "TEXT_MESSAGE_END", messageId });
          write({ type: "RUN_FINISHED", threadId: sessionId, runId });
          break;
        case "error": write({ type: "RUN_ERROR", message: event.message }); break;
      }
    },
    close(): void {
      stopHeartbeat();
      response.removeListener("close", onClose);
      if (!response.writableEnded) response.end();
    },
  };
}
