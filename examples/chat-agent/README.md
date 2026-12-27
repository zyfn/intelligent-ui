# IUIChat — Full-Stack Personal Assistant Example

A standalone, zero-extra-dependency open-source full-stack AI Personal Assistant built on `intelligent-ui`:

- **Node.js Server** (`server.mjs`): multi-session disk persistence (`session-store.mjs`), provider-agnostic model catalog (`config/models.json`), 4 zero-key public tools (`get_weather`, `search_places`, `search_images`, `search_wikipedia`) plus 4 optional public FlyAI travel tools (`flyai_search_poi`, `flyai_search_hotels`, `flyai_search_flight`, `flyai_search_domestic_train` via `@fly-ai/flyai-cli` when `FLYAI_API_KEY` is set), 7 Tier-2 macros (`composites.mjs`), Zero-Key Demo streaming mode, and clean Stop-Generating abort handling.
- **Built-in Monochrome Web App** (`GET /` on `http://127.0.0.1:8787`): collapsible Session History sidebar, Model Picker, Stop Generating, collapsible Tool Activity Pills, in-memory Settings popover, and live interactive `@intelligent-ui/web` rendering.
- **Standalone Native Apple App** (`apple/IUIChat.xcodeproj`): universal SwiftUI personal assistant with **`IUIChat`** (iOS 17+) and **`IUIChatMac`** (macOS 14+) targets referencing the local root SwiftPM package (`IntelligentUICore`, `IntelligentUISandbox`, `IntelligentUIComponents`).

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

- `GET /` — Full monochrome Web Chat app
- `GET /api/health` — `{ ok, mode, model, baseUrl, defaultModelId, modelCount, toolCount, tools, macros, sessionsCount }`
- `GET /api/models` — `{ defaultModelId, models }`
- `GET /api/sessions` — `{ sessions }` (newest `updatedAt` first)
- `POST /api/sessions` — `{ modelId?, title? }` -> `{ session }`
- `GET /api/sessions/:id` — `{ session }` (with persisted `uiProgram` & `toolEvents`)
- `DELETE /api/sessions/:id` — `{ ok: true, id }`
- `POST /api/sessions/:id/messages` — Streams `session`, `tool_start`, `tool_end`, `status`, `text_delta`, progressive & final `ui_program`, `done`, `error`
- `POST /api/chat` — Stateless single-turn SSE streaming endpoint for quick CLI or external client integration
- `POST /api/render-html` — Server-side `@intelligent-ui/web` HTML renderer & callback dispatcher

## Tests

```bash
npm run test:agent
```
