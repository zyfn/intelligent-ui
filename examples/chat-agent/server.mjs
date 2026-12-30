#!/usr/bin/env node
/**
 * Standalone, zero-extra-dependency full-stack AI Personal Assistant server (IUIChat)
 * powered by intelligent-ui.
 *
 * Reference stateless Agent architecture:
 * - 3-table SQLite persistence (`sessions`, `messages`, `tool_artifacts`) via built-in `node:sqlite`
 * - 4-layer request pipeline: Context Builder -> MCP Tool Bridge -> Streaming UI Compiler -> Snapshot Commit
 * - Provider-agnostic model catalog (`config/models.json` + env / per-request overrides)
 * - 4 zero-key public tools + 4 optional FlyAI travel tools
 * - Built-in calm monochrome Web UI (`GET /`) + backward-compatible `POST /api/chat`
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createUISession } from "@intelligent-ui/compiler";
import { EmbeddedWebSandboxHost, WebProgramSessionController } from "@intelligent-ui/web";
import { AGENT_COMPONENT_NAMES, AGENT_COMPONENTS } from "./components.mjs";
import { buildModelContext } from "./context-builder.mjs";
import { demoPhotoURL } from "./demo-photos.mjs";
import { chunkMdxForStreaming, matchDemoScenario } from "./demo-scenarios.mjs";
import { createFlyaiExecutor, isFlyaiToolName } from "./flyai-tools.mjs";
import {
  createLocalIdAllocator,
  extractComponentResults,
  serializeToolResultForContext,
} from "./mcp-tool-bridge.mjs";
import { loadModelCatalog, resolveModelExecution } from "./model-catalog.mjs";
import { renderDemoMediaSvg, renderPlaygroundHtml } from "./playground-html.mjs";
import { StreamSnapshot, visibleAssistantText } from "./stream-presentation.mjs";
import { PlaygroundCallbacks } from "./playground-callbacks.mjs";
import { renderInteractivePlaygroundHtml } from "./playground-renderer.mjs";
import {
  buildRepairPrompt,
  formatClientContext,
  sanitizeClientContext,
  SYSTEM_PROMPT,
  unwrapMdxFences,
} from "./prompt.mjs";
import {
  DEFAULT_USER_ID,
  sanitizeUserId,
  SessionStore,
  toSessionMeta,
} from "./session-store.mjs";
import {
  AGENT_TOOL_DEFINITIONS,
  executeAgentTool,
  summarizeToolCall,
  summarizeToolResult,
} from "./tools.mjs";

export { unwrapMdxFences };

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_SESSIONS_DIR = join(__dirname, ".data/sessions");

function loadDotEnv(filePath) {
  if (!existsSync(filePath)) return {};
  const out = {};
  const raw = readFileSync(filePath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key) out[key] = val;
  }
  return out;
}

async function readJsonBody(request, maxBytes = 512 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  return text ? JSON.parse(text) : {};
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

async function callChatCompletionsStream({ apiKey, baseUrl, model, messages, tools, toolChoice = "auto", signal }) {
  const url = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const payload = { model, stream: true, messages, ...(tools?.length ? { tools, tool_choice: toolChoice } : {}) };
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal,
  });
  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => "");
    throw new Error(`LLM upstream HTTP ${response.status}: ${errText.slice(0, 240)}`);
  }
  return response.body;
}

async function readUpstreamSseTurn(body, onDelta) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  const toolCallsByIndex = new Map();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl = buffer.indexOf("\n");
      while (nl !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        nl = buffer.indexOf("\n");
        if (!line.startsWith("data: ")) continue;
        const dataStr = line.slice(6).trim();
        if (dataStr === "[DONE]") continue;
        let parsed;
        try {
          parsed = JSON.parse(dataStr);
        } catch {
          continue;
        }
        const delta = parsed?.choices?.[0]?.delta;
        if (!delta) continue;
        if (typeof delta.content === "string" && delta.content.length > 0) {
          content += delta.content;
          onDelta(delta.content);
        }
        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = Number(tc.index ?? 0);
            const entry = toolCallsByIndex.get(idx) ?? {
              id: tc.id || `call_${idx}`,
              type: "function",
              function: { name: "", arguments: "" },
            };
            if (tc.id) entry.id = tc.id;
            if (tc.function?.name) entry.function.name += tc.function.name;
            if (tc.function?.arguments) entry.function.arguments += tc.function.arguments;
            toolCallsByIndex.set(idx, entry);
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return {
    content,
    toolCalls: [...toolCallsByIndex.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v),
  };
}

export function createAgentServer(options = {}) {
  const envFromFile = options.skipDotEnv ? {} : loadDotEnv(join(__dirname, ".env"));
  const env = { ...envFromFile, ...process.env, ...(options.env ?? {}) };
  const catalog = loadModelCatalog(env);
  const flyai = createFlyaiExecutor(env);
  const activeToolDefinitions = [...AGENT_TOOL_DEFINITIONS, ...flyai.toolDefinitions];
  const activeToolNames = activeToolDefinitions.map((t) => t.function.name);
  const systemContent = flyai.enabled
    ? `${SYSTEM_PROMPT}\n\nFlyAI travel tools (${flyai.toolNames.join(", ")}) are enabled; use crs="gcj02" when plotting FlyAI coordinates on <Map>.`
    : SYSTEM_PROMPT;
  const promptHash = createHash("sha256").update(systemContent).digest("hex");
  const storage = options.sessionsDir || env.SESSIONS_DIR || DEFAULT_SESSIONS_DIR;
  const sessionsDir = storage === ":memory:" ? storage : resolve(storage);
  const sessionStore = new SessionStore(sessionsDir);
  const storeReady = sessionStore.load();
  const demoChunkDelayMs = options.demoChunkDelayMs ?? 70;
  const throttleMs = options.throttleMs ?? 150;

  const sharedSandbox = new EmbeddedWebSandboxHost(32, 50_000);
  const controllers = new Map();
  const previewCallbacks = new PlaygroundCallbacks();
  const getController = (programId) => {
    if (controllers.has(programId)) {
      const existing = controllers.get(programId);
      controllers.delete(programId);
      controllers.set(programId, existing);
      return existing;
    }
    const created = new WebProgramSessionController(randomUUID(), sharedSandbox);
    controllers.set(programId, created);
    if (controllers.size > 32) {
      const oldestKey = controllers.keys().next().value;
      const oldest = controllers.get(oldestKey);
      controllers.delete(oldestKey);
      void oldest?.unmount();
    }
    return created;
  };

  const buildHealth = () => {
    const defaultModel = catalog.models.find((m) => m.id === catalog.defaultModelId) ?? catalog.models[0];
    return {
      ok: true,
      mode: defaultModel?.mode === "live" ? "live" : "demo",
      model: defaultModel?.modelName || defaultModel?.id || "demo-stream",
      baseUrl: defaultModel?.defaultBaseUrl || "",
      defaultModelId: catalog.defaultModelId,
      modelCount: catalog.models.length,
      toolCount: activeToolNames.length,
      tools: activeToolNames,
      promptHash,
      components: AGENT_COMPONENT_NAMES,
      sessionsCount: sessionStore.count(),
    };
  };

  const buildModelsResponse = () => ({
    defaultModelId: catalog.defaultModelId,
    models: catalog.models,
  });

  async function runAssistantTurn({
    request,
    response,
    messages,
    execution,
    session,
    userId = DEFAULT_USER_ID,
    assistantMessageId,
  }) {
    response.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    });

    const abortController = new AbortController();
    // IncomingMessage may already be complete when a streaming response
    // is cancelled. The response is the owner of the active connection.
    response.once("close", () => {
      if (!response.writableFinished) abortController.abort();
    });
    const sendEvent = (ev) => {
      if (!response.destroyed && !response.writableEnded) {
        response.write(`data: ${JSON.stringify(ev)}\n\n`);
      }
    };

    if (session) {
      sendEvent({ type: "session", session: toSessionMeta(session) });
    }

    const programId = assistantMessageId || `chat-${randomUUID().slice(0, 8)}`;
    // Layer 3 (Stateless Lazy Hydration): seed this single-turn UISession from persisted
    // `tool_artifacts` so Turn 2+ works across server restarts and multiple pods with ZERO RAM state.
    const persistedArtifacts = session ? sessionStore.getArtifacts(session.id, { userId }) : undefined;
    const uiSession = createUISession({
      programId,
      components: AGENT_COMPONENTS,
      ...(persistedArtifacts && Object.keys(persistedArtifacts).length > 0
        ? { componentResults: persistedArtifacts }
        : {}),
      throttleMs,
      stripDisallowedProps: true,
      validateInitialRender: true,
      failOnRenderAnomaly: true,
      autoGenerateFallbackMarkdown: true,
      onlyWhenRichUI: true,
      fallbackOnError: false,
    });
    let accumulated = "";
    const snapshot = new StreamSnapshot();
    const toolEvents = [];

    const pushDelta = (delta) => {
      accumulated += delta;
      sendEvent({ type: "text_delta", delta });
      const compiled = uiSession.push(delta);
      if (compiled) {
        snapshot.append(compiled);
        sendEvent({
          type: "ui_program",
          ...(assistantMessageId ? { messageId: assistantMessageId } : {}),
          uiProgram: compiled,
        });
      }
    };

    try {
      let liveConversation = null;
      if (execution.mode === "demo") {
        const scenario = matchDemoScenario(messages);
        if (Array.isArray(scenario.demoTools)) {
          for (const dt of scenario.demoTools) {
            if (abortController.signal.aborted) break;
            const toolId = `tool-${randomUUID().slice(0, 8)}`;
            sendEvent({ type: "tool_start", toolId, name: dt.name, summary: dt.startSummary });
            if (demoChunkDelayMs > 0) {
              await new Promise((r) => setTimeout(r, Math.min(180, demoChunkDelayMs * 2)));
            }
            if (abortController.signal.aborted) break;
            const record = { toolId, name: dt.name, ok: dt.ok !== false, summary: dt.endSummary };
            toolEvents.push(record);
            sendEvent({ type: "tool_end", ...record });
          }
        }
        if (scenario.componentResults && Object.keys(scenario.componentResults).length > 0) {
          uiSession.setComponentResults(scenario.componentResults);
          if (session) {
            sessionStore.putArtifacts(session.id, scenario.componentResults, {
              userId,
              toolCallId: "demo_tool",
              toolName: "demo_tool",
            });
          }
        }
        if (!abortController.signal.aborted) {
          sendEvent({ type: "status", text: scenario.status });
          const chunks = chunkMdxForStreaming(scenario.mdx);
          for (const chunk of chunks) {
            if (abortController.signal.aborted) break;
            pushDelta(chunk);
            if (demoChunkDelayMs > 0) {
              await new Promise((r) => setTimeout(r, demoChunkDelayMs));
            }
          }
        }
      } else {
        const conversation = [{ role: "system", content: systemContent }, ...messages];
        liveConversation = conversation;
        const localAllocator = createLocalIdAllocator();
        const allocateIds = session
          ? (prefix, count) => sessionStore.allocateEntityIds(session.id, prefix, count, userId)
          : localAllocator;
        let toolPreambleFallback = "";
        for (let round = 0; round < 5; round++) {
          if (abortController.signal.aborted) break;
          const isFinalRound = round === 4;
          if (isFinalRound) {
            conversation.push({
              role: "user",
              content:
                "You now have all tool results needed. Synthesize the complete intelligent-ui MDX response directly without calling more tools.",
            });
          }
          const upstream = await callChatCompletionsStream({
            apiKey: execution.apiKey,
            baseUrl: execution.baseUrl,
            model: execution.model,
            messages: conversation,
            tools: activeToolDefinitions,
            toolChoice: isFinalRound ? "none" : "auto",
            signal: abortController.signal,
          });
          let resetOnFirstDelta = round > 0 && toolPreambleFallback.length > 0 && accumulated === toolPreambleFallback;
          const turn = await readUpstreamSseTurn(upstream, (delta) => {
            if (resetOnFirstDelta) {
              accumulated = "";
              uiSession.reset();
              snapshot.reset();
              resetOnFirstDelta = false;
            }
            pushDelta(delta);
          });
          if (turn.toolCalls.length === 0 || isFinalRound || abortController.signal.aborted) break;

          if (accumulated.trim()) {
            toolPreambleFallback = accumulated;
          }
          conversation.push({
            role: "assistant",
            content: turn.content || null,
            tool_calls: turn.toolCalls,
          });
          const roundToolCalls = [];
          const roundToolMessages = [];
          for (const tc of turn.toolCalls) {
            if (abortController.signal.aborted) break;
            let parsedArgs = {};
            try {
              parsedArgs = JSON.parse(tc.function.arguments || "{}");
            } catch {}
            const toolId = tc.id || `tool-${randomUUID().slice(0, 8)}`;
            const isFlyai = isFlyaiToolName(tc.function.name);
            const startSummary = isFlyai
              ? flyai.summarizeCall(tc.function.name, parsedArgs)
              : summarizeToolCall(tc.function.name, parsedArgs);
            sendEvent({ type: "tool_start", toolId, name: tc.function.name, summary: startSummary });
            sendEvent({ type: "status", text: startSummary });
            const toolResult = isFlyai
              ? await flyai.execute(tc.function.name, parsedArgs, abortController.signal, { allocateIds })
              : await executeAgentTool(tc.function.name, parsedArgs, { allocateIds });
            const record = {
              toolId,
              name: tc.function.name,
              ok: !toolResult?.isError && toolResult?.structuredContent?.ok !== false,
              summary: isFlyai
                ? flyai.summarizeResult(tc.function.name, toolResult)
                : summarizeToolResult(tc.function.name, toolResult),
            };
            toolEvents.push(record);
            sendEvent({ type: "tool_end", ...record });

            // Layer 2 (MCP Tool Bridge): extract `_meta.componentResults` out-of-band into
            // `tool_artifacts` + `uiSession`, and forward ONLY model-safe content to the LLM.
            const componentResults = extractComponentResults(toolResult);
            if (Object.keys(componentResults).length > 0) {
              uiSession.setComponentResults(componentResults);
              if (session) {
                sessionStore.putArtifacts(session.id, componentResults, {
                  userId,
                  toolCallId: toolId,
                  toolName: tc.function.name,
                });
              }
            }
            const serializedToolContent = serializeToolResultForContext(toolResult);
            roundToolCalls.push(tc);
            roundToolMessages.push({
              toolCallId: tc.id,
              toolName: tc.function.name,
              content: serializedToolContent,
            });
            conversation.push({
              role: "tool",
              tool_call_id: tc.id,
              content: serializedToolContent,
            });
          }
          if (session && roundToolCalls.length > 0 && roundToolMessages.length > 0) {
            sessionStore.appendToolRound(session.id, {
              userId,
              assistantContent: turn.content || "",
              toolCalls: roundToolCalls,
              toolMessages: roundToolMessages,
            });
          }
        }
      }

      let finalPayload = null;
      // A null program alone cannot distinguish intentional prose from failed repair.
      let uiValidation = { repair: "none", diagnosticCodes: [] };
      if (execution.mode === "demo") {
        finalPayload = abortController.signal.aborted ? snapshot.current : uiSession.finish();
      } else if (abortController.signal.aborted) {
        finalPayload = snapshot.current;
      } else {
        let repairedSource = null;
        const repairOutcome = await uiSession.finishWithRepair(async (diagnostics, previousMdx) => {
          if (!liveConversation || abortController.signal.aborted) return null;
          sendEvent({ type: "status", text: "Validating UI output…" });
          const repairMessages = [
            ...liveConversation,
            { role: "assistant", content: previousMdx },
            { role: "user", content: buildRepairPrompt(diagnostics, previousMdx) },
          ];
          const upstream = await callChatCompletionsStream({
            apiKey: execution.apiKey,
            baseUrl: execution.baseUrl,
            model: execution.model,
            messages: repairMessages,
            tools: activeToolDefinitions,
            toolChoice: "none",
            signal: abortController.signal,
          });
          const repairedTurn = await readUpstreamSseTurn(upstream, () => {});
          const candidate = unwrapMdxFences(repairedTurn.content || "");
          if (candidate) repairedSource = candidate;
          return candidate || null;
        });
        if (repairOutcome) {
          uiValidation = {
            repair: repairOutcome.fellBackToMarkdown ? "fallback" : repairOutcome.repaired ? "repaired" : "none",
            diagnosticCodes: (repairOutcome.repairDiagnostics ?? []).map((d) => d.code),
          };
          if (repairOutcome.repaired && repairedSource) {
            accumulated = repairedSource;
          }
          if (repairOutcome.fellBackToMarkdown) accumulated = repairOutcome.payload.fallbackMarkdown;
          finalPayload = repairOutcome.fellBackToMarkdown ? null : repairOutcome.payload;
        }
      }

      if (!finalPayload || abortController.signal.aborted) {
        const visible = visibleAssistantText(accumulated, !abortController.signal.aborted);
        accumulated = visible || finalPayload?.fallbackMarkdown || (abortController.signal.aborted ? "" : "Content could not be rendered.");
      }
      if (session && (accumulated.trim() || finalPayload)) {
        await sessionStore.appendMessage(
          session,
          {
            id: programId,
            role: "assistant",
            content: accumulated,
            createdAt: new Date().toISOString(),
            mode: execution.mode,
            ...(finalPayload ? { uiProgram: finalPayload } : {}),
            ...(toolEvents.length > 0 ? { toolEvents } : {}),
          },
          userId
        );
      }

      if (!abortController.signal.aborted) {
        if (finalPayload) {
          sendEvent({
            type: "ui_program",
            ...(assistantMessageId ? { messageId: assistantMessageId } : {}),
            uiProgram: finalPayload,
          });
        }
        sendEvent({
          type: "done",
          ...(session ? { sessionId: session.id } : {}),
          ...(assistantMessageId ? { messageId: assistantMessageId } : {}),
          content: accumulated,
          uiProgram: finalPayload,
          uiValidation,
          toolEvents,
          mode: execution.mode,
        });
      }
    } catch (error) {
      if (abortController.signal.aborted) {
        const partialPayload = snapshot.current;
        const visible = visibleAssistantText(accumulated) || partialPayload?.fallbackMarkdown || "";
        if (session && (visible || partialPayload)) {
          await sessionStore.appendMessage(
            session,
            {
              id: programId,
              role: "assistant",
              content: visible,
              createdAt: new Date().toISOString(),
              mode: execution.mode,
              ...(partialPayload ? { uiProgram: partialPayload } : {}),
              ...(toolEvents.length > 0 ? { toolEvents } : {}),
            },
            userId
          );
        }
      } else {
        sendEvent({
          type: "error",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      if (!response.writableEnded) response.end();
    }
  }

  const allowedCorsOrigin = String(env.CORS_ORIGIN || "").trim();
  const server = createServer(async (request, response) => {
    if (allowedCorsOrigin) {
      response.setHeader("access-control-allow-origin", allowedCorsOrigin);
      response.setHeader("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
      response.setHeader("access-control-allow-headers", "content-type, x-user-id");
    }

    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }

    await storeReady;
    const url = new URL(request.url || "/", "http://127.0.0.1");
    const userId = sanitizeUserId(request.headers["x-user-id"]);

    if (request.method === "GET" && url.pathname === "/") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(renderPlaygroundHtml(buildHealth(), buildModelsResponse()));
      return;
    }

    if (request.method === "GET" && url.pathname.startsWith("/media/")) {
      const slug = url.pathname.slice("/media/".length);
      const photo = demoPhotoURL(slug);
      if (photo) {
        try {
          const bytes = readFileSync(photo);
          response.writeHead(200, { "content-type": "image/jpeg", "cache-control": "public, max-age=3600" });
          response.end(bytes);
        } catch {
          return sendJson(response, 404, { error: "Demo photo unavailable" });
        }
        return;
      }
      response.writeHead(200, {
        "content-type": "image/svg+xml; charset=utf-8",
        "cache-control": "public, max-age=3600",
      });
      response.end(renderDemoMediaSvg(slug));
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/health") {
      return sendJson(response, 200, buildHealth());
    }

    if (request.method === "GET" && url.pathname === "/api/models") {
      return sendJson(response, 200, buildModelsResponse());
    }

    if (request.method === "GET" && url.pathname === "/api/sessions") {
      return sendJson(response, 200, { sessions: sessionStore.listSummaries(userId) });
    }

    if (request.method === "POST" && url.pathname === "/api/sessions") {
      try {
        const body = await readJsonBody(request);
        const requestedModel = typeof body?.modelId === "string" && catalog.entriesById.has(body.modelId)
          ? body.modelId
          : catalog.defaultModelId;
        const title = typeof body?.title === "string" ? body.title : undefined;
        const session = await sessionStore.create({ modelId: requestedModel, title, userId });
        return sendJson(response, 201, { session });
      } catch (error) {
        return sendJson(response, 400, { error: error instanceof Error ? error.message : "Invalid JSON" });
      }
    }

    const sessionMatch = /^\/api\/sessions\/([a-zA-Z0-9_-]{4,64})(\/messages)?$/.exec(url.pathname);
    if (sessionMatch) {
      const sessionId = sessionMatch[1];
      const isMessages = Boolean(sessionMatch[2]);
      const session = sessionStore.get(sessionId, userId);
      if (!session) {
        return sendJson(response, 404, { error: "Session not found" });
      }

      if (request.method === "GET" && !isMessages) {
        return sendJson(response, 200, { session });
      }

      if (request.method === "DELETE" && !isMessages) {
        await sessionStore.remove(sessionId, userId);
        return sendJson(response, 200, { ok: true, id: sessionId });
      }

      if (request.method === "POST" && isMessages) {
        let body;
        try {
          body = await readJsonBody(request);
        } catch (error) {
          return sendJson(response, 400, { error: error instanceof Error ? error.message : "Invalid JSON" });
        }
        const content = typeof body?.content === "string" ? body.content.trim() : "";
        if (!content || content.length > 30_000) {
          return sendJson(response, 400, { error: "content must be a non-empty string" });
        }

        const effectiveModelId =
          typeof body?.modelId === "string" && body.modelId.trim() ? body.modelId.trim() : session.modelId;
        const execution = resolveModelExecution(catalog, {
          modelId: effectiveModelId,
          apiKey: body?.apiKey,
          baseUrl: body?.baseUrl,
          model: body?.model,
        });
        if (!execution.ok) {
          return sendJson(response, 400, { error: execution.error });
        }

        const rawContext = body?.context;
        const checkedContext = rawContext !== undefined ? sanitizeClientContext(rawContext) : null;
        if (checkedContext && checkedContext.ok === false) {
          return sendJson(response, 400, { error: checkedContext.error });
        }
        const clientContext = checkedContext?.ok ? checkedContext.value : null;

        if (catalog.entriesById.has(effectiveModelId)) {
          session.modelId = effectiveModelId;
          sessionStore.updateModelId(session.id, effectiveModelId, userId);
        }
        const userMessage = {
          id: randomUUID(),
          role: "user",
          content,
          ...(clientContext ? { context: clientContext } : {}),
          createdAt: new Date().toISOString(),
        };
        await sessionStore.appendMessage(session, userMessage, userId);

        // Layer 1 (Context Builder): reconstruct valid multi-turn LLM context including
        // recent sanitized MCP tool turns (`structuredContent`/`content` only; never `_meta`).
        const history = buildModelContext(sessionStore.getTrajectory(session.id, userId));
        const assistantMessageId = randomUUID();
        await runAssistantTurn({
          request,
          response,
          messages: history,
          execution,
          session,
          userId,
          assistantMessageId,
        });
        return;
      }

      return sendJson(response, 405, { error: "Method not allowed" });
    }

    if (request.method === "POST" && url.pathname === "/api/render-html") {
      try {
        const body = await readJsonBody(request);
        const uiProgram = body?.uiProgram;
        if (!uiProgram || typeof uiProgram !== "object" || typeof uiProgram.programId !== "string") {
          return sendJson(response, 400, { error: "Missing uiProgram" });
        }
        const controller = getController(JSON.stringify([userId, uiProgram.programId]));
        const step = await previewCallbacks.render(userId, uiProgram, controller, body, controllers);
        const emittedActions = step.emittedActions ?? [];
        const html = renderInteractivePlaygroundHtml(controller.store, body?.theme === "dark", body?.hostContext?.locale ?? body?.locale ?? request.headers["accept-language"]);
        const programState = await controller.exportProgramState();
        return sendJson(response, 200, {
          html,
          fallbackMarkdown: uiProgram.fallbackMarkdown ?? "",
          ...(step.error ? { error: step.error } : {}),
          emittedActions,
          programState,
        });
      } catch (error) {
        return sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) });
      }
    }

    // Stateless single-turn streaming endpoint for quick curl / external client integration.
    if (request.method === "POST" && url.pathname === "/api/chat") {
      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        return sendJson(response, 400, { error: error instanceof Error ? error.message : "Invalid JSON" });
      }
      const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
      const sanitizedMessages = rawMessages
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
        .map((m) => ({ role: m.role, content: m.content }));
      if (sanitizedMessages.length === 0) {
        return sendJson(response, 400, { error: "messages array must contain at least one message" });
      }
      const rawContext = body?.context;
      const checkedContext = rawContext !== undefined ? sanitizeClientContext(rawContext) : null;
      if (checkedContext && checkedContext.ok === false) {
        return sendJson(response, 400, { error: checkedContext.error });
      }
      if (checkedContext?.ok && sanitizedMessages.length > 0) {
        const lastIdx = sanitizedMessages.length - 1;
        if (sanitizedMessages[lastIdx].role === "user") {
          sanitizedMessages[lastIdx] = {
            ...sanitizedMessages[lastIdx],
            content: formatClientContext(sanitizedMessages[lastIdx].content, checkedContext.value),
          };
        }
      }
      const execution = resolveModelExecution(catalog, {
        modelId: body?.modelId,
        apiKey: body?.apiKey,
        baseUrl: body?.baseUrl,
        model: body?.model,
      });
      if (!execution.ok) {
        return sendJson(response, 400, { error: execution.error });
      }
      await runAssistantTurn({
        request,
        response,
        messages: sanitizedMessages,
        execution,
        session: null,
        assistantMessageId: null,
      });
      return;
    }

    return sendJson(response, 404, { error: "Not found" });
  });

  server.on("close", () => {
    sessionStore.close();
  });

  const resolvedPort = Number(env.PORT ?? 8787) || 8787;
  const resolvedHost = String(env.HOST || "127.0.0.1").trim();

  return {
    server,
    buildHealth,
    buildModelsResponse,
    sessionStore,
    ready: storeReady,
    close: () => sessionStore.close(),
    port: resolvedPort,
    host: resolvedHost,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, buildHealth, ready, close, port, host } = createAgentServer();
  await ready;
  server.listen(port, host, () => {
    const h = buildHealth();
    console.log(
      `[intelligent-ui/chat-agent] Listening on http://${host}:${port} (mode=${h.mode}, defaultModel=${h.defaultModelId}, tools=${h.toolCount}, components=${h.components.length}, sessions=${h.sessionsCount})`
    );
  });
  const shutdown = () => {
    server.closeAllConnections?.();
    server.close(() => {
      close();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
