#!/usr/bin/env node
/**
 * Standalone, zero-extra-dependency full-stack AI Personal Assistant server (IUIChat)
 * powered by intelligent-ui.
 *
 * - Multi-session atomic JSON persistence (`examples/chat-agent/.data/sessions/`)
 * - Provider-agnostic model catalog (`config/models.json` + env / per-request overrides)
 * - 4 zero-key public tools (Open-Meteo, Nominatim, Wikimedia Commons, Wikipedia)
 * - Zero-Key Demo Mode with realistic tool activity & progressive streaming compilation
 * - Built-in calm monochrome Web UI (`GET /`) + backward-compatible `POST /api/chat`
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileMdx, generateSystemPromptSchema } from "@intelligent-ui/compiler";
import { isCallbackHandle } from "@intelligent-ui/protocol";
import {
  DARK_WEB_THEME_TOKENS,
  DEFAULT_WEB_THEME_TOKENS,
  WebProgramSessionController,
  renderStoreToVNode,
} from "@intelligent-ui/web";
import { AGENT_COMPOSITES, AGENT_MACRO_NAMES } from "./composites.mjs";
import { chunkMdxForStreaming, matchDemoScenario } from "./demo-scenarios.mjs";
import { createFlyaiExecutor, isFlyaiToolName } from "./flyai-tools.mjs";
import { loadModelCatalog, resolveModelExecution } from "./model-catalog.mjs";
import { renderDemoMediaSvg, renderPlaygroundHtml } from "./playground-html.mjs";
import { SessionStore, toSessionMeta } from "./session-store.mjs";
import {
  AGENT_TOOL_DEFINITIONS,
  executeAgentTool,
  summarizeToolCall,
  summarizeToolResult,
} from "./tools.mjs";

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

const SYSTEM_PROMPT = `You are a concise, thoughtful personal assistant powered by intelligent-ui.
Write natural Markdown interleaved directly with allowed semantic JSX primitives and the 7 host composite macros below.
CRITICAL MDX FORMATTING RULES:
- NEVER wrap \`export const ... = signal(...)\`, \`computed(...)\`, or any UI JSX tags (\`<Col>\`, \`<Card>\`, \`<Slider>\`, \`<RadioGroup>\`, \`<ProductCard>\`, \`<TransportCard>\`, etc.) inside \`\`\`jsx, \`\`\`mdx, or \`\`\` code fences — emit them directly as top-level MDX! Only use fenced code blocks for non-UI programming snippets (Python, bash, JSON, SQL).
- \`<RadioGroup>\` uses \`direction="row"\` or \`direction="col"\` (NEVER \`"horizontal"\` or \`"vertical"\`).
- \`<Tabs>\` is self-closing: \`<Tabs options={[{ value, label }]} value={tab.value} onChange={(v) => tab.set(v)} />\` (there is NO \`<Tab>\` child tag).
- Do NOT call external tools (\`get_weather\`, \`search_wikipedia\`, \`search_images\`, \`search_places\`, etc.) for self-contained interactive calculators, converters, or tools (mortgage calculator, budget estimator, coffee brew ratio, unit converters) — go straight to top-level \`export const ... = signal(...)\` + interactive MDX.
- Use calm monochrome editorial hierarchy: flat prose/tables/charts/maps without outer \`<Card>\`, neutral secondary badges unless conveying real status, and append 2-3 helpful \`<FollowUpBar items={[...]} />\` suggestions when natural.
- KPI & card layout discipline: place 4 KPI metrics in a balanced 2-column \`<Grid columns="lg">\` (never leave a lone 4th metric dangling on row 2), use \`variant="number-md"\` for long currency figures (e.g. \`¥1,233,122\`) so columns never collide, and keep card tags to at most 3 short labels.
- When live weather, geographic coordinates, verified public images, or factual summaries are genuinely needed, call \`get_weather\`, \`search_places\`, \`search_images\`, or \`search_wikipedia\` and ground your UI strictly in returned results.

${generateSystemPromptSchema({
  enabledExtendedPrimitives: ["chart", "map", "svg", "math"],
  registeredComposites: AGENT_COMPOSITES,
})}`;

const JSX_OR_SIGNAL_RE =
  /<[A-Z][A-Za-z0-9]*(?=[\s/>])|(?:^|\n)[ \t]*export\s+const\s+[A-Za-z_$][\w$]*\s*=\s*(?:signal|computed)\s*\(|\$\$[\s\S]+?\$\$|(?:^|\n)[ \t]*\|.+\|[ \t]*\n[ \t]*\|[ \t:|-]+\|/;
const INLINE_UI_JSX_TAG_RE =
  /<(?:Col|Row|Card|Grid|Carousel|Stack|StackItem|Spacer|Divider|Title|Text|Markdown|Badge|Icon|Image|Table|Button|Pressable|Input|TextArea|Checkbox|RadioGroup|Select|Switch|Slider|Tabs|DatePicker|Popover|PopoverTrigger|PopoverContent|Loading|Chart|Map|Svg|Math|Accordion|Price|ProductCard|TransportCard|Timeline|WeatherCard|Progress|FollowUpBar)(?=[\s/>])/;
const INLINE_SIGNAL_RE =
  /(?:^|\n)[ \t]*(?:export\s+)?const\s+[A-Za-z_$][\w$]*\s*=\s*(?:signal|computed)\s*\(/;
const PRESERVED_NON_UI_LANG_RE =
  /^(?:python|py|swift|bash|sh|zsh|shell|json|sql|go|rust|java|kotlin|c|cpp|csharp|ruby|php|yaml|yml|toml|ini|diff|mermaid|csv|plaintext|text|css|html)$/i;

/**
 * Unwraps outer OR inline ```jsx / ```mdx / ```tsx / unlabeled fences whenever their body
 * contains intelligent-ui signals or registered UI/macro JSX tags, while preserving genuine
 * non-UI programming snippets (Python, bash, JSON, plain JS examples, etc.).
 */
export function unwrapMdxFences(text) {
  const lines = String(text || "").trim().split("\n");
  const dropLines = new Set();
  let openIdx = -1;
  let openChar = "";
  let openLen = 0;
  let openLang = "";

  const isUiBody = (inner) => INLINE_SIGNAL_RE.test(inner) || INLINE_UI_JSX_TAG_RE.test(inner);

  for (let i = 0; i < lines.length; i++) {
    const match = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(.*)$/.exec(lines[i]);
    if (!match) continue;
    const marker = match[1];
    const info = (match[2] ?? "").trim();

    if (openIdx === -1) {
      openIdx = i;
      openChar = marker[0];
      openLen = marker.length;
      openLang = (info.split(/\s+/)[0] ?? "").toLowerCase();
    } else if (marker[0] === openChar && marker.length >= openLen && info === "") {
      const inner = lines.slice(openIdx + 1, i).join("\n");
      const allowedLang =
        openLang === "" ||
        openLang === "mdx" ||
        openLang === "jsx" ||
        openLang === "tsx" ||
        openLang === "mx" ||
        ((openLang === "js" || openLang === "javascript" || openLang === "ts" || openLang === "typescript") &&
          isUiBody(inner));
      if (allowedLang && !PRESERVED_NON_UI_LANG_RE.test(openLang) && isUiBody(inner)) {
        dropLines.add(openIdx);
        dropLines.add(i);
      }
      openIdx = -1;
      openChar = "";
      openLen = 0;
      openLang = "";
    }
  }

  // Handle streaming/unclosed UI fences at EOF cleanly.
  if (openIdx !== -1 && !PRESERVED_NON_UI_LANG_RE.test(openLang)) {
    const tail = lines.slice(openIdx + 1).join("\n");
    if (
      openLang === "mdx" ||
      openLang === "jsx" ||
      openLang === "tsx" ||
      isUiBody(tail)
    ) {
      dropLines.add(openIdx);
    }
  }

  return (dropLines.size > 0 ? lines.filter((_, idx) => !dropLines.has(idx)) : lines).join("\n").trim();
}

function tryCompileMdx(text, { programId, generation, streaming }) {
  const source = unwrapMdxFences(text);
  if (!source || !JSX_OR_SIGNAL_RE.test(source)) return null;
  try {
    const { payload } = compileMdx(source, {
      programId,
      generation,
      streaming,
      fallbackMarkdown: source,
      composites: AGENT_COMPOSITES,
      stripDisallowedProps: true,
      validateInitialRender: !streaming,
      autoGenerateFallbackMarkdown: true,
    });
    return payload;
  } catch {
    return null;
  }
}

function escapeHtml(raw) {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInteractivePlaygroundHtml(store, isDark = false) {
  const createNode = (tag, props, ...children) => {
    const attrs = [];
    if (props) {
      for (const [key, val] of Object.entries(props)) {
        if (val === undefined || val === null || val === false || key === "key" || key.startsWith("on")) continue;
        if (key === "style" && typeof val === "object") {
          const css = Object.entries(val)
            .filter(([, v]) => v !== undefined && v !== null)
            .map(([k, v]) => `${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${String(v)}`)
            .join(";");
          if (css) attrs.push(`style="${escapeHtml(css)}"`);
        } else if (key === "src" && typeof val === "string") {
          const rewritten = val.replace(/^https:\/\/gallery\.intelligent-ui\.local\/media\/([a-z0-9-]+)$/i, "/media/$1.svg");
          attrs.push(`src="${escapeHtml(rewritten)}"`);
        } else if (val === true) {
          attrs.push(escapeHtml(key));
        } else {
          attrs.push(`${escapeHtml(key)}="${escapeHtml(String(val))}"`);
        }
      }
    }
    const inner = children
      .flat(Infinity)
      .filter((c) => c !== null && c !== undefined)
      .map((c) => (typeof c === "string" ? escapeHtml(c) : c.html))
      .join("");
    const attrStr = attrs.length > 0 ? " " + attrs.join(" ") : "";
    if (tag === "img" || tag === "input" || tag === "hr") {
      return { html: `<${tag}${attrStr} />` };
    }
    return { html: `<${tag}${attrStr}>${inner}</${tag}>` };
  };

  const baseHtml = renderStoreToVNode(
    store,
    (tag, props, ...children) => createNode(tag, props, ...children),
    { tokens: isDark ? DARK_WEB_THEME_TOKENS : DEFAULT_WEB_THEME_TOKENS }
  ).html;
  const buttonAnnotations = [];
  const inputAnnotations = [];

  const walk = (id) => {
    const node = store.getNode(id);
    if (!node || node.kind !== "element") return;
    if (node.type === "button") {
      const cb = isCallbackHandle(node.props.onClick) ? node.props.onClick.$cb : undefined;
      const action = node.props.action && typeof node.props.action === "object" ? node.props.action : undefined;
      buttonAnnotations.push({ cb, action });
    } else if (node.type === "tabs" || node.type === "radio-group") {
      const cb = isCallbackHandle(node.props.onChange) ? node.props.onChange.$cb : undefined;
      const opts = Array.isArray(node.props.options) ? node.props.options : [];
      for (const opt of opts) {
        buttonAnnotations.push({ cb, args: [String(opt?.value ?? "")] });
      }
    } else if (
      node.type === "slider" ||
      node.type === "input" ||
      node.type === "checkbox" ||
      node.type === "date-picker"
    ) {
      const cb = isCallbackHandle(node.props.onChange) ? node.props.onChange.$cb : undefined;
      inputAnnotations.push({ cb });
    }
    for (const cid of node.children) walk(cid);
  };
  for (const rid of store.rootIds) walk(rid);

  let btnIdx = 0;
  let inpIdx = 0;
  return baseHtml
    .replace(/<button\b/g, (match) => {
      const meta = buttonAnnotations[btnIdx++];
      if (!meta) return match;
      let extra = "";
      if (meta.cb !== undefined) {
        extra += ` data-iui-cb="${meta.cb}"`;
        if (meta.args) extra += ` data-iui-args="${escapeHtml(JSON.stringify(meta.args))}"`;
      } else if (meta.action) {
        extra += ` data-iui-action="${escapeHtml(JSON.stringify(meta.action))}"`;
      }
      return match + extra;
    })
    .replace(/<input\b/g, (match) => {
      const meta = inputAnnotations[inpIdx++];
      if (!meta || meta.cb === undefined) return match;
      return `${match} data-iui-cb="${meta.cb}"`;
    });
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
  const sessionsDir = resolve(options.sessionsDir || env.SESSIONS_DIR || DEFAULT_SESSIONS_DIR);
  const sessionStore = new SessionStore(sessionsDir);
  const storeReady = sessionStore.load();
  const demoChunkDelayMs = options.demoChunkDelayMs ?? 70;
  const throttleMs = options.throttleMs ?? 150;

  const controllers = new Map();
  const getController = (programId) => {
    if (controllers.has(programId)) {
      const existing = controllers.get(programId);
      controllers.delete(programId);
      controllers.set(programId, existing);
      return existing;
    }
    const created = new WebProgramSessionController(programId);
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
      macros: AGENT_MACRO_NAMES,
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
    assistantMessageId,
  }) {
    response.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    });

    const abortController = new AbortController();
    request.on("close", () => {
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
    let generation = 0;
    let lastCompileAt = 0;
    let accumulated = "";
    const toolEvents = [];

    const emitProgressiveUi = () => {
      const now = Date.now();
      if (now - lastCompileAt < throttleMs) return;
      const nextGen = generation + 1;
      const compiled = tryCompileMdx(accumulated, { programId, generation: nextGen, streaming: true });
      if (compiled) {
        generation = nextGen;
        lastCompileAt = now;
        sendEvent({
          type: "ui_program",
          ...(assistantMessageId ? { messageId: assistantMessageId } : {}),
          uiProgram: compiled,
        });
      }
    };

    try {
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
        if (!abortController.signal.aborted) {
          sendEvent({ type: "status", text: scenario.status });
          const chunks = chunkMdxForStreaming(scenario.mdx);
          for (const chunk of chunks) {
            if (abortController.signal.aborted) break;
            accumulated += chunk;
            sendEvent({ type: "text_delta", delta: chunk });
            emitProgressiveUi();
            if (demoChunkDelayMs > 0) {
              await new Promise((r) => setTimeout(r, demoChunkDelayMs));
            }
          }
        }
      } else {
        const systemContent = flyai.enabled
          ? `${SYSTEM_PROMPT}\n\nFlyAI travel tools (${flyai.toolNames.join(", ")}) are enabled for real-time hotels, attractions, flights, and domestic trains. Use returned imageUrl/bookingUrl verbatim and crs="gcj02" for FlyAI coordinates.`
          : SYSTEM_PROMPT;
        const conversation = [{ role: "system", content: systemContent }, ...messages];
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
              resetOnFirstDelta = false;
            }
            accumulated += delta;
            sendEvent({ type: "text_delta", delta });
            emitProgressiveUi();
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
            const result = isFlyai
              ? await flyai.execute(tc.function.name, parsedArgs, abortController.signal)
              : await executeAgentTool(tc.function.name, parsedArgs);
            const record = {
              toolId,
              name: tc.function.name,
              ok: Boolean(result?.ok),
              summary: isFlyai
                ? flyai.summarizeResult(tc.function.name, result)
                : summarizeToolResult(tc.function.name, result),
            };
            toolEvents.push(record);
            sendEvent({ type: "tool_end", ...record });
            conversation.push({
              role: "tool",
              tool_call_id: tc.id,
              content: JSON.stringify(result),
            });
          }
        }
      }

      const finalGen = generation + 1;
      const finalPayload = accumulated.trim()
        ? tryCompileMdx(accumulated, {
            programId,
            generation: finalGen,
            streaming: abortController.signal.aborted,
          })
        : null;

      if (session && accumulated.trim()) {
        await sessionStore.appendMessage(session, {
          id: programId,
          role: "assistant",
          content: accumulated,
          createdAt: new Date().toISOString(),
          mode: execution.mode,
          ...(finalPayload ? { uiProgram: finalPayload } : {}),
          ...(toolEvents.length > 0 ? { toolEvents } : {}),
        });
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
          toolEvents,
          mode: execution.mode,
        });
      }
    } catch (error) {
      if (abortController.signal.aborted) {
        if (session && accumulated.trim()) {
          const partialPayload = tryCompileMdx(accumulated, {
            programId,
            generation: generation + 1,
            streaming: true,
          });
          await sessionStore.appendMessage(session, {
            id: programId,
            role: "assistant",
            content: accumulated,
            createdAt: new Date().toISOString(),
            mode: execution.mode,
            ...(partialPayload ? { uiProgram: partialPayload } : {}),
            ...(toolEvents.length > 0 ? { toolEvents } : {}),
          });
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

  const server = createServer(async (request, response) => {
    response.setHeader("access-control-allow-origin", "*");
    response.setHeader("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
    response.setHeader("access-control-allow-headers", "content-type");

    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }

    await storeReady;
    const url = new URL(request.url || "/", "http://127.0.0.1");

    if (request.method === "GET" && url.pathname === "/") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(renderPlaygroundHtml(buildHealth(), buildModelsResponse()));
      return;
    }

    if (request.method === "GET" && url.pathname.startsWith("/media/")) {
      const slug = url.pathname.slice("/media/".length);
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
      return sendJson(response, 200, { sessions: sessionStore.listSummaries() });
    }

    if (request.method === "POST" && url.pathname === "/api/sessions") {
      try {
        const body = await readJsonBody(request);
        const requestedModel = typeof body?.modelId === "string" && catalog.entriesById.has(body.modelId)
          ? body.modelId
          : catalog.defaultModelId;
        const title = typeof body?.title === "string" ? body.title : undefined;
        const session = await sessionStore.create({ modelId: requestedModel, title });
        return sendJson(response, 201, { session });
      } catch (error) {
        return sendJson(response, 400, { error: error instanceof Error ? error.message : "Invalid JSON" });
      }
    }

    const sessionMatch = /^\/api\/sessions\/([a-zA-Z0-9_-]{4,64})(\/messages)?$/.exec(url.pathname);
    if (sessionMatch) {
      const sessionId = sessionMatch[1];
      const isMessages = Boolean(sessionMatch[2]);
      const session = sessionStore.get(sessionId);
      if (!session) {
        return sendJson(response, 404, { error: "Session not found" });
      }

      if (request.method === "GET" && !isMessages) {
        return sendJson(response, 200, { session });
      }

      if (request.method === "DELETE" && !isMessages) {
        await sessionStore.remove(sessionId);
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

        if (catalog.entriesById.has(effectiveModelId)) {
          session.modelId = effectiveModelId;
        }
        const userMessage = {
          id: randomUUID(),
          role: "user",
          content,
          createdAt: new Date().toISOString(),
        };
        await sessionStore.appendMessage(session, userMessage);

        const history = session.messages.map((m) => ({ role: m.role, content: m.content }));
        const assistantMessageId = randomUUID();
        await runAssistantTurn({
          request,
          response,
          messages: history,
          execution,
          session,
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
        const controller = getController(uiProgram.programId);
        let emittedActions = [];
        if (typeof body.callbackId === "number") {
          const step = await controller.dispatchCallback(body.callbackId, Array.isArray(body.args) ? body.args : []);
          emittedActions = step.emittedActions ?? [];
        } else {
          const step = await controller.load(uiProgram);
          emittedActions = step.emittedActions ?? [];
        }
        const html = renderInteractivePlaygroundHtml(controller.store, body?.theme === "dark");
        return sendJson(response, 200, { html, fallbackMarkdown: uiProgram.fallbackMarkdown ?? "", emittedActions });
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

  const resolvedPort = Number(env.PORT ?? 8787) || 8787;
  const resolvedHost = String(env.HOST || "127.0.0.1").trim();

  return { server, buildHealth, buildModelsResponse, sessionStore, ready: storeReady, port: resolvedPort, host: resolvedHost };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { server, buildHealth, ready, port, host } = createAgentServer();
  await ready;
  server.listen(port, host, () => {
    const h = buildHealth();
    console.log(
      `[intelligent-ui/chat-agent] Listening on http://${host}:${port} (mode=${h.mode}, defaultModel=${h.defaultModelId}, tools=${h.toolCount}, macros=${h.macros.length}, sessions=${h.sessionsCount})`
    );
  });
}
