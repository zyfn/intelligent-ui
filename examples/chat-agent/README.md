# IUIChat — Full-Stack Reference Agent Architecture

A standalone, zero-extra-dependency full-stack AI Personal Assistant built on `intelligent-ui` — designed as a **production blueprint** for stateless multi-turn Generative UI backends:

- **3-Table SQLite Agent Store** ([`session-store.mjs`](session-store.mjs), built-in `node:sqlite` WAL mode, zero third-party deps):
  1. `sessions` — tenant-scoped (`user_id`) conversation roots + atomic monotonic entity ID counters (`h1..h10`, next call `h11..h20`).
  2. `messages` — full ordered multi-turn Agent trajectory (`user`, `assistant(tool_calls)` + sanitized `role='tool'` `structuredContent` rows, and final visible `assistant` replies carrying pruned, self-contained `ui_program_json`).
  3. `tool_artifacts` — out-of-band trusted UI entity snapshots keyed by `(session_id, entity_id)` with `user_id` isolation and TTL (`expires_at`). Never exposed to client history APIs and never injected into LLM prompts.
- **4-Layer Stateless Request Pipeline**:
  1. **Context Builder** ([`context-builder.mjs`](context-builder.mjs)) — reconstructs valid multi-turn LLM `messages[]` with recent sanitized tool exchanges (`structuredContent` only, `_meta` stripped) so Turn 2+ remembers every candidate without re-calling tools.
  2. **MCP Tool Bridge** ([`mcp-tool-bridge.mjs`](mcp-tool-bridge.mjs)) — consumes standard MCP `CallToolResult` (`content`, `structuredContent`, `_meta.componentResults`, `isError`), persists trusted `_meta.componentResults` in `tool_artifacts`, updates `uiSession.setComponentResults(...)`, and forwards only model-safe content to the LLM.
  3. **Streaming UI Compiler + Lazy Hydration** ([`server.mjs`](server.mjs)) — creates a request-scoped ephemeral `UISession` seeded from persisted `tool_artifacts`; streaming frames deduplicate `definitions` and lazily transmit only the entities actually referenced by the current MDX.
  4. **Commit & Self-Contained Snapshot** — prunes `componentResults` using exact runtime `accessedComponentResultIds` and persists `uiProgram` permanently into `messages(role='assistant')`, completely decoupling historical rendering from `tool_artifacts` TTL expiry.
- **Built-in Monochrome Web App** (`GET /` on `http://127.0.0.1:8787`) & **Standalone Native Apple App** (`apple/IUIChat.xcodeproj`, `IUIChat` iOS 17+ / `IUIChatMac` macOS 14+).

## Local personal examples

In Demo mode, choose **中文示例** in the Web or Apple starter view. Six [self-contained answers](../shared/personal-examples.mjs) cover a packing list, two-room comparison, dinner budget, delayed meeting, a day/night reading exercise and a cash-flow explanation. The room totals, checklist, calendar and illustration respond to local input and have no transaction or calendar side effects. The [eight original study images](../gallery/Tests/Craft/photography.md) are bundled in both Apple targets and served by the local Playground. Prices and inventories in the demo are fictional.

## Mapping to Production Infrastructure (Redis / PostgreSQL / MySQL)

| Reference Store (`session-store.mjs`) | Production Equivalent | Notes |
| --- | --- | --- |
| `sessions` + `messages` | Existing conversation & message tables (MySQL / PostgreSQL) | Client history API filters `role = 'user' OR (role = 'assistant' AND tool_calls_json IS NULL)`; `assistant.ui_program_json` is self-contained forever. |
| `tool_artifacts` (`putArtifacts` / `getArtifacts`) | Redis Hash `iui:artifacts:{sessionId}` + `EXPIRE` (or `session_tool_artifacts` SQL table with TTL) | Hot candidate cache (e.g. 24h TTL). Expiring rows never breaks historical messages. |
| `allocateEntityIds(sessionId, prefix, n)` | Redis `HINCRBY iui:seq:{sessionId} {prefix} {n}` (or reuse stable short business IDs directly) | Prevents cross-turn ID collisions across stateless pods. |

## Quick Start (Zero API Key Required)

```bash
npm install && npm run build
npm run agent
# Open http://127.0.0.1:8787 in your browser
```

### Launch the Native iOS & macOS App (`IUIChat`)

```bash
open examples/chat-agent/apple/IUIChat.xcodeproj
# Select IUIChat (iOS Simulator) or IUIChatMac (macOS) and press ⌘R
# Or verify the iOS Simulator build from the command line:
npm run agent:ios
```

## Enable Live Models

Copy `.env.example` to `.env` (gitignored) to enable live Chat Completions endpoints, or enter a temporary in-memory `API Key / Base URL / Model` override inside the Settings popover (never persisted or logged):

```bash
cp examples/chat-agent/.env.example examples/chat-agent/.env
# Configure LLM_API_KEY / LLM_BASE_URL / LLM_MODEL (or OLLAMA_MODEL for local Ollama)
# Optionally set FLYAI_API_KEY (and FLYAI_TIMEOUT_MS=15000) to unlock 4 live travel tools
npm run agent
```

## HTTP / SSE API Contract

All `/api/sessions*` endpoints accept an optional `x-user-id` header (defaults to `"default"`) to isolate sessions, messages, and `tool_artifacts` per user.

- `GET /` — Full monochrome Web Chat app
- `GET /api/health` — `{ ok, mode, model, baseUrl, defaultModelId, modelCount, toolCount, tools, components, promptHash, sessionsCount }`. The hash covers the assembled live system prompt including any travel tool instructions.
- `GET /api/models` — `{ defaultModelId, models }`
- `GET /api/sessions` — `{ sessions }` (newest `updatedAt` first, scoped to `x-user-id`)
- `POST /api/sessions` — `{ modelId?, title? }` -> `{ session }`
- `GET /api/sessions/:id` — `{ session }` (visible `user`/`assistant` messages with self-contained `uiProgram` & `toolEvents`; never exposes `tool_artifacts`)
- `DELETE /api/sessions/:id` — `{ ok: true, id }` (cascades to `messages` and `tool_artifacts`)
- `POST /api/sessions/:id/messages` — Streams `session`, `tool_start`, `tool_end`, `status`, `text_delta`, progressive & final `ui_program`, `done`, `error`. The `done.uiValidation` field reports `repair` (`none`, `repaired` or `fallback`) and `diagnosticCodes`. See the [evaluation guide](../../docs/evaluation.md).
- `POST /api/chat` — Stateless single-turn SSE streaming endpoint for quick CLI or external client integration
- `POST /api/render-html` — Server-side `@intelligent-ui/web` HTML renderer & callback dispatcher

## Tests

```bash
npm run test:agent
```

### End-to-end iOS demo

Run `npm run test:agent:ios -- --simulator <UDID> [--out <new-directory>]` on a Mac with an iOS simulator. The harness creates an in-memory demo server on a private loopback port without loading the project's .env. It launches the real IUIChat app and uses XCTest gestures to change nights and reserves, drag the budget thumb, switch paired illustrations, read individual chart values, and add, check and validate a packing item without losing a chat draft. The gates read the accessibility tree and export full-screen PNG attachments and the result bundle. Without `--out`, each run is saved below `.derived-iui-chat-ui`. The development server is neither needed nor affected.
