<div align="center">

# intelligent-ui

**Open-source Generative UI infrastructure inspired by OpenAI's Declarative Interface Language (DIL).**  
Compile streaming Restricted MDX into native, locally interactive **SwiftUI** & **Web** interfaces—shipping new vertical domain cards from the server with **zero mobile app releases**.

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-171717?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Swift_6-iOS_17%2B_%7C_macOS_14%2B-27272A?style=flat-square" alt="Swift 6 iOS 17+ and macOS 14+" />
  <img src="https://img.shields.io/badge/TypeScript-Node_22%2B-3F3F46?style=flat-square" alt="TypeScript Node 22+" />
  <img src="https://img.shields.io/badge/Primitives-32_Core_%2B_6_Extended-52525B?style=flat-square" alt="38 Pure Native Primitives" />
  <img src="https://img.shields.io/badge/Data_Separation-Zero_URL_Hallucination-171717?style=flat-square" alt="Server-Side Data Separation" />
  <img src="https://img.shields.io/badge/Streaming-100%25_Incremental_Tree_Diff-171717?style=flat-square" alt="100% Incremental Tree Diff" />
  <img src="https://img.shields.io/badge/Sandbox-Hardened_ES2020-27272A?style=flat-square" alt="Hardened ES2020 Sandbox" />
</p>

<p>
  <a href="#real-llm-live-showcase">Showcase</a> ·
  <a href="#why-intelligent-ui">Why Two-Tier DIL?</a> ·
  <a href="#try-it-in-30-seconds">Quick Start</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#try-it-in-30-seconds">IUIChat</a> ·
  <a href="#interactive-workbench-iuigallery">IUIGallery</a> ·
  <a href="#documentation">Docs</a>
</p>

<br />

<img src="docs/assets/hero-showcase.png" alt="intelligent-ui showcase: Local Reactive Sandbox, Multi-Leg Transit Macro, Native Apple MapKit, and Adaptive Dark Mode rendered natively in SwiftUI" width="100%" />

</div>

---

## Why `intelligent-ui`?

Generative UI teams usually hit a trilemma: **JSON schemas** break on rich layouts and local interactivity, **WebViews in chat** destroy mobile scroll performance and native fidelity, and **hardcoded native card registries** trap every product tweak behind an App Store release cycle.

`intelligent-ui` resolves the trilemma with a **strict two-tier architecture** plus **out-of-band server data separation**:

1. **Tier 1 — 38 Pure Native Semantic Primitives (`32 Core + 6 Extended`)**: ship once in native SwiftUI & Web with renderer-owned auto-spacing, adaptive WCAG AA Light/Dark tokens, Dynamic Type, zero WebViews, and zero business coupling.
2. **Tier 2 — Server-Compiled Composite Macros (`defineComposite`)**: author vertical domain cards (`ProductCard`, `TransportCard`, `Price`, `WeatherCard`, `FollowUpBar`, calculators) once on the server as JSX compositions over the 38 primitives. Every compiled payload flows through a **single unified pipeline** (aligned 1:1 with OpenAI's DIL `model_dil_v2`—zero `static`/`interactive` mode branching) into one pre-warmed singleton ES2020 sandbox that computes **100% incremental Tree Diff `PatchOp[]`** on every streaming update and local interaction.
3. **Server-Side Data Separation (`content` + `structuredContent` + `_meta`)**: aligned 1:1 with OpenAI's three-channel tool contract, `UISession.bindToolResult()` strips `_meta` before results reach the LLM and routes long signed image URLs, checkout links, and opaque transaction parameters out-of-band via `constants` / `asyncData`. Models only reference short IDs (`<ProductCard id="h1" reason="..." />`), eliminating URL hallucination, cutting prompt/output token burn, avoiding per-frame streaming data retransmission, and pruning unused candidates on persistence.

| Dimension | `intelligent-ui` (Two-Tier DIL) | JSON-UI Schemas | HTML / WebView-in-Chat | Hardcoded Native Cards |
| --- | --- | --- | --- | --- |
| **Streaming Resilience** | Code-fence-aware MDX closure + **100% incremental Tree Diff** + Stale-While-Error | Brittle partial-JSON repair | Blank flashes & reflow jumps | Wait for full structured tool JSON |
| **Data &amp; URL Integrity** | **3-channel data separation (`_meta` hidden from LLM)** — short `id` hydration, sent once during stream, pruned on persist (**0 URL hallucination**) | LLM echoes raw URLs in JSON (token bloat &amp; hallucination) | LLM writes raw `src`/`href` (broken links &amp; XSS surface) | Custom per-card backend glue |
| **Client Footprint** | **38 pure native primitives** (0 WebViews, 0 domain coupling) | Rigid schema per card type | Heavy WebView/iframe per bubble | Unbounded card sprawl per domain |
| **Vertical Extensibility** | **Server-side macros** (0 app releases, 0 client macro store) | Needs client schema updates | Server-driven HTML | App Store release for every card |
| **Integration Effort** | **3-line server (`createUISession`) + 1-line SwiftUI (`IntelligentUIView`)** | Boilerplate per card | Bridge + CSP + sizing glue | Custom Swift/Kotlin per card |
| **Local Interactivity** | **60 fps local signals** in pre-warmed singleton `JavaScriptCore` / Web runtime | Server roundtrip or custom glue | Isolated DOM per frame | Custom Swift/Kotlin per widget |
| **Security Sandbox** | **33 frozen built-ins + hidden intrinsics**, isolated `node:vm` / Web Worker / JSC, 50k step budget, strict AST/enum guard | Schema allowlist only | Broad XSS / egress surface | Native code review |
| **Native Fidelity** | **100% Native** — SwiftUI, MapKit, Swift Charts, Dynamic Type, VoiceOver | Partial | Non-native scroll, fonts, & gestures | Native |

---

## Real-LLM Live Showcase

Every screenshot below is captured directly from **`IUIChat.app`** running on **iPhone 17 Pro Simulator** against a **live streaming LLM + real tool calls** (zero static mockups)—demonstrating real remote media, multilingual/CJK typography, and zero-roundtrip local `JavaScriptCore` interactivity:

<table>
  <tr>
    <td align="center" width="25%">
      <img src="docs/assets/live-hotels.png" width="210" alt="Live LLM hotel search with verified photography and pricing cards" />
    </td>
    <td align="center" width="25%">
      <img src="docs/assets/live-mortgage.png" width="210" alt="Live LLM interactive JSC triple-slider mortgage calculator" />
    </td>
    <td align="center" width="25%">
      <img src="docs/assets/live-cameras.png" width="210" alt="Live LLM Wikimedia Commons photos with segmented Tabs and comparison table" />
    </td>
    <td align="center" width="25%">
      <img src="docs/assets/live-coffee-dark.png" width="210" alt="Live LLM adaptive Dark Mode interactive pour-over coffee regulator" />
    </td>
  </tr>
  <tr>
    <td valign="top">
      <strong>Live Travel &amp; Photos</strong><br />
      Real-time FlyAI hotel search streaming verified photography, feature tags, pricing cards, and native MapKit pins.
    </td>
    <td valign="top">
      <strong>Local JSC Reactivity</strong><br />
      Triple-slider mortgage calculator executing <code>signal()</code> / <code>computed()</code> locally at 60 fps with zero network roundtrips.
    </td>
    <td valign="top">
      <strong>Real Media &amp; Tabs</strong><br />
      Live Wikimedia Commons photography paired with native segmented <code>&lt;Tabs&gt;</code> switching and structured comparison tables.
    </td>
    <td valign="top">
      <strong>Adaptive Dark Mode</strong><br />
      Interactive pour-over brew regulator (<code>RadioGroup</code> + dual <code>Slider</code>s + timeline) adapting seamlessly via <code>updateHostContext</code>.
    </td>
  </tr>
</table>

---

## Try It in 30 Seconds

Clone and boot **`IUIChat`**—our standalone, zero-extra-dependency full-stack AI Personal Assistant (`examples/chat-agent/`) spanning **Node.js Server + Monochrome Web App + Native iOS & macOS Apps**—with **zero API key required**:

```bash
npm install && npm run build
npm run agent
```

- **Web App (`http://127.0.0.1:8787`)**: open in any browser for multi-session persistence, model switcher, collapsible tool activity pills, Stop Generating, and live interactive `@intelligent-ui/web` rendering.
- **Standalone Native iOS & macOS App (`IUIChat`)**:
  ```bash
  open examples/chat-agent/apple/IUIChat.xcodeproj
  # Select IUIChat (iOS 17+ Simulator) or IUIChatMac (macOS 14+) and press ⌘R
  # Or build the iOS Simulator target from the CLI:
  npm run agent:ios
  ```
- **Zero-Key Demo Mode** (default): streams realistic Restricted MDX + tool activity pills through the real `@intelligent-ui/compiler` pipeline (~150 ms ticks) across 4 rich scenarios (interactive budget sliders, 2-leg flight + MapKit route, studio product cards, weather & spend chart).
- **Live LLM & Local Ollama Mode**: copy [`examples/chat-agent/.env.example`](examples/chat-agent/.env.example) to `examples/chat-agent/.env` (`LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`, or `OLLAMA_MODEL`), or enter credentials in memory inside the Settings popover. Ships with **4 zero-key public tools** (`get_weather`, `search_places`, `search_images`, `search_wikipedia`) plus **4 optional public FlyAI travel tools** (`flyai_search_poi`, `flyai_search_hotels`, `flyai_search_flight`, `flyai_search_domestic_train`, automatically activated when `FLYAI_API_KEY` is set). See [`examples/chat-agent/README.md`](examples/chat-agent/README.md).

---

## Interactive Workbench (`IUIGallery`)

Explore all **38 canonical primitives**, **5 Tier-2 composite macros** (`ProductCard`, `TransportCard`, `Price`, `WeatherCard`, `FollowUpBar`), **18 end-to-end scenarios**, and live **Design Tokens** in our standalone, zero-backend macOS 14+ 3-pane Component & Macro Studio & iOS 17+ showcase app (`examples/gallery/`):

```bash
npm run gallery
```

<img src="docs/assets/workbench-studio.png" alt="IUIGallery macOS 3-pane Component and Macro Studio showing 18 Scenes, 38 Primitives, 5 Macros, Design Spec, live SwiftUI canvas, and in-process MDX editor" width="100%" />

- **Left Sidebar**: pure standalone UI Studio organized into `Scenes (18)`, `Primitives (38)`, `Macros (5)`, and `Design Spec` (Light/Dark tokens, auto-spacing matrix, flat-first `<Card>` guidelines, and `macroOnly` visibility) — completely decoupled from the `IUIChat` agent backend.
- **Center Stage**: live `IntelligentUISurfaceView` with viewport widths (`320 / 390 / 430 / 600 pt` / Auto), Light & Dark appearance (`updateHostContext`), EN/ZH switching, and progressive streaming playback (`▶ Play`).
- **Right Inspector**: live editable MDX with `⌘↩` in-process JavaScriptCore recompilation (~10 ms, zero Node.js dependency at runtime), pinpoint `(line, col)` diagnostics, payload tree, and `ActionEnvelope` event log.
- **Visual Snapshot Export**: run `npm run gallery:export` to capture Light & Dark iOS Simulator snapshots into `examples/gallery/.output/gallery.html`.

---

## Architecture

```mermaid
flowchart LR
  TOOLS["Tool Outputs<br/>(content + structuredContent + _meta)"]
  MDX["Assistant Restricted MDX<br/>(Markdown + 38 Primitives + Short-ID Macros)"]
  subgraph Server["Server · @intelligent-ui/compiler"]
    direction TB
    BIND["0. bindToolResult() — Strip _meta for LLM;<br/>Route Media/Links Out-of-Band (constants/asyncData)"]
    PRE["1. Streaming Closer &amp; GFM AST Fusion"]
    GUARD["2. Two-Level AST &amp; Enum Guard<br/>(LLM-Strict / Trusted Macro)"]
    MACRO["3. Macro Inline, Step-Guard &amp; ID Pruning<br/>(Single Flat UIProgramPayload)"]
    BIND --> PRE --> GUARD --> MACRO
  end
  TOOLS -->|"forModel (no _meta)"| MDX
  TOOLS --> BIND
  MDX --> Server
  MACRO -->|"Code Stream + Decoupled Data Channel"| SBX["Pre-Warmed Singleton Sandbox<br/>(JavaScriptCore / Isolated VM / Web Worker)"]
  SBX -->|"Minimal Incremental Tree Diff (6-op PatchOp[])"| STORE["VirtualNodeStore<br/>(Monotonic Gen + Stale-While-Error)"]
  STORE --> SWIFT["IntelligentUIView / Components<br/>(SwiftUI · MapKit · Swift Charts)"]
  STORE --> WEB["@intelligent-ui/web<br/>(Framework-Agnostic VNode / HTML5)"]
```

### Server-Side Data Separation (Zero URL Hallucination &amp; Decoupled Streaming)

In production AI apps, letting LLMs transcribe 200-character signed CDN photo URLs, checkout links, or opaque trade parameters wastes thousands of tokens and invites silent URL corruption. `intelligent-ui` solves this natively with an OpenAI-aligned **three-channel data contract** (`ToolUIEnvelope`) and a **decoupled streaming data channel**:

- **Zero-Leak `_meta` Channel (`bindToolResult`)**: Tools return `{ content?, structuredContent?, _meta? }`. `uiSession.bindToolResult(key, envelope)` returns `forModel` with **`_meta` 100% stripped** (so the model only sees compact decision summaries + short IDs like `h1`, `t1`), while routing verified `imageUrl`, `bookingUrl`, and metadata out-of-band into frozen `constants.__byId` and `useAppData(key).meta`.
- **Short-ID Macro Hydration**: The LLM simply emits `<ProductCard id="h1" reason="Quiet lakeside suite" />` or `<TransportCard id="t1" />`; the server-inlined macro hydrates real photos, prices, and booking actions directly from the bound data channel (while staying 100% compatible with direct props).
- **Zero Per-Frame Data Retransmission**: During streaming, `uiSession.push()` attaches `constants` / `asyncData` only on the first emitted frame or after a `setConstants()` / `bindToolResult()` change; subsequent streaming frames carry code diffs only, while JS, Swift `ProgramSessionController`, and Web `WebProgramSessionController` preserve mounted data across generations and restore it automatically on 32-context LRU eviction or watchdog recycle.
- **Self-Contained Persistence Pruning**: On `finish()` / `finishWithRepair()`, `pruneConstantsByReferencedIds` strips unreferenced search candidates from `constants.__byId` so the final persisted `UIProgramPayload` is compact and cold-loadable from disk/DB.

### 38 Orthogonal Primitives (`32 Core + 6 Extended`)

| Group | Count | Canonical Primitives (`spec/schema/primitives.schema.json`) |
| --- | :---: | --- |
| **Layout & Surfaces** | 11 | `row`, `col`, `stack`, `stack-item`, `spacer`, `card`, `grid`, `carousel`, `table`, `divider`, `message-break` |
| **Content, Media & Overlays** | 10 | `title`, `text`, `badge`, `markdown`, `image`, `icon`, `loading`, `popover`, `popover-trigger`, `popover-content` |
| **Interactive & Forms** | 11 | `button`, `pressable`, `input`, `textarea`, `checkbox`, `radio-group`, `tabs`, `select`, `slider`, `date-picker`, `collapsible` |
| **Extended Capabilities** | 6 | `chart`, `map`, `svg`, `math`, `progress`, `timeline` *(100% pure native; zero WebViews)* |

### Two-Level Compiler Visibility (LLM-Strict, Macro-Open)

Micro-layout knobs (`Row/Col.grow`, `Row/Col.gap`, `Row/Col.padding`, `Row/Col.border`, `Row.scrollable`, `Icon.size`, `Image.size`, `Button.iconEnd`) are tagged `macroOnlyProps` in `spec/schema/primitives.schema.json`:

- **LLM-authored MDX** (`trustedMacro: false`): `generateSystemPromptSchema()` automatically hides macro-only knobs; strict compilation rejects them (`MACRO_ONLY_PROP`), while LLM-tolerant mode (`stripDisallowedProps: true`) cleanly strips or normalizes safe layout synonyms (e.g. `RadioGroup direction="horizontal"` → `"row"`) with structured warning diagnostics.
- **Host-registered macros** (`defineComposite`): validated with `trustedMacro: true` and pinpoint `Macro "<Name>": ... (line X, col Y)` errors, giving host engineers full orthogonal layout control while preserving the 38-primitive security boundary.

### Zero-Release Server Macro Compilation & Single Straight Pipeline

Aligned 1:1 with OpenAI DIL (`model_dil_v2`), there is **no `static` vs `interactive` mode branching**. Every Tier-2 macro lives on the server, inlines cleanly into a single flat `UIProgramPayload` (`{ version: 1, programId, generation, code, constants?, asyncData?, requiredPrimitives?, fallbackMarkdown }`), and executes inside the client's pre-warmed singleton sandbox (~0.5–1 ms per render in `JavaScriptCore`):

- **100% True Incremental Tree Diff**: Every streaming generation updates in place via `updateGeneration` against the previous virtual tree—emitting only changed `PatchOp[]` tuples with zero `store.reset()`, zero flicker, and preserved local signals.
- **Zero Client Releases**: Update any business card macro (`ProductCard`, `TransportCard`, `WeatherCard`, etc.) on the server and every iOS, macOS, and Web client renders the new layout immediately over the same 38 pure native primitives.

---

## Developer Integration

### Server — Streaming Integration + Out-of-Band Tool Data (`@intelligent-ui/compiler`)

```ts
import {
  createUISession,
  defineComposite,
  generateSystemPromptSchema,
  pruneConstantsByReferencedIds,
} from "@intelligent-ui/compiler";

// 1. Register optional server-side macros & inject prompt schema
const composites = {
  MetricCard: defineComposite({
    description: "Compact KPI summary card",
    props: { title: { type: "string", required: true }, value: { type: "string", required: true } },
    source: `(props) => (
      <Card variant="default">
        <Text variant="caption" color="secondary">{String(props.title)}</Text>
        <Text variant="number-lg" tabularNums={true}>{String(props.value)}</Text>
      </Card>
    )`,
  }),
};
const systemPrompt = generateSystemPromptSchema({ registeredComposites: composites });

// 2. Bind tool results via 3-channel ToolUIEnvelope (strips _meta from LLM context!)
const ui = createUISession({
  programId: messageId,
  composites,
  pruneConstants: pruneConstantsByReferencedIds,
});
const { forModel } = ui.bindToolResult("search_hotels", {
  structuredContent: { items: [{ id: "h1", name: "West Lake Villa", price: 1880 }] },
  _meta: {
    byId: {
      h1: {
        title: "West Lake Villa",
        imageUrl: "https://cdn.example/signed-long-photo-url.jpg",
        bookingUrl: "https://book.example/order?id=h1&sig=...",
      },
    },
  },
});
// Pass ONLY `forModel` (zero URLs / zero `_meta`) back to the LLM!

// 3. Stream LLM tokens (first frame sends dirty constants once; subsequent frames send code diffs only)
for await (const delta of llmStream) {
  const payload = ui.push(delta);
  if (payload) sendSSE({ type: "ui_program", payload });
}
const finalPayload = ui.finish(); // validates in isolated VM, prunes unused IDs, emits self-contained payload
if (finalPayload) sendSSE({ type: "ui_program", payload: finalPayload });
```

### Apple Platforms — 1-Line SwiftUI Integration (SwiftPM · Swift 6)

Add this repository in Xcode or `Package.swift` and link the umbrella **`IntelligentUI`** product (or link `IntelligentUICore`, `IntelligentUISandbox`, and `IntelligentUIComponents` individually for custom architectures):

```swift
import IntelligentUI

IntelligentUIView(payload: payload) { action in
    handleAction(action)
}
```

`IntelligentUIView` automatically manages the hardened `JavaScriptCoreSandbox` session, monotonic incremental Tree Diff updates across streaming `payload.generation` ticks, live Light/Dark/Locale `HostContext` updates without resetting signals, callback routing, and clean sandbox unmount on disappear.

<details>
<summary><strong>Advanced customization &amp; low-level 3-layer control</strong></summary>

```swift
IntelligentUIView(
    payload: payload,
    theme: .standard, // Adaptive WCAG AA Light & Dark tokens + @ScaledMetric Dynamic Type
    strings: .default, // Built-in .chinese (default), .english, or custom override
    imageLoader: DefaultIntelligentUIImageLoader.shared,
    mediaUrlPolicy: DefaultMediaUrlPolicy(allowExternalMedia: true)
) { action in
    handleAction(action)
}
.onStateChange { signals in
    saveWidgetState(signals)
}
```

For apps that want direct actor-level control over `ProgramSessionController` and `VirtualNodeStore`, the 3 pure layers (`IntelligentUICore`, `IntelligentUISandbox`, `IntelligentUIComponents`) remain 100% decoupled and independently importable.

</details>

**Host Extension Points**: Adaptive Light/Dark `IntelligentUITheme`, `.chinese`/`.english`/custom `IntelligentUIStrings`, custom `IntelligentUIImageLoader` & `MediaUrlPolicy`, and validated `ActionEnvelope` dispatch (`open_url`, `open_citation`, `continue_conversation`, custom host actions).

---

## Repository Map

| Path | Role |
| --- | --- |
| [`spec/schema/`](spec/schema/) | Machine-readable SSOT schemas (`primitives`, `patch-ops`, `payload`, `state-limits`, `theme-tokens`, `actions`, `sandbox-rpc`) |
| [`spec/fixtures/`](spec/fixtures/) | 17 cross-language golden conformance fixtures shared across TypeScript and Swift |
| [`packages/protocol/`](packages/protocol/) | `@intelligent-ui/protocol` — zero-dependency types (`ToolUIEnvelope`, `AsyncDataEnvelope`), 38-primitive SSOT metadata, validators, `VirtualNodeStore` |
| [`packages/compiler/`](packages/compiler/) | `@intelligent-ui/compiler` — Restricted MDX compiler, `createUISession` + `bindToolResult`, `defineComposite`, isolated VM dry-run, streaming closer, prompt generator |
| [`packages/sandbox-runtime/`](packages/sandbox-runtime/) | `@intelligent-ui/sandbox-runtime` — hardened single-file ES2020 reactive runtime synced byte-for-byte to Swift |
| [`packages/web/`](packages/web/) | `@intelligent-ui/web` — framework-agnostic VNode/HTML5 renderer and `WebProgramSessionController` covering all 38 primitives |
| [`swift/`](swift/) | SwiftPM 3-layer native Apple package (`IntelligentUICore`, `IntelligentUISandbox`, `IntelligentUIComponents`) + 1-line `IntelligentUI` facade (`IntelligentUIView`, Swift 6 strict concurrency) |
| [`examples/shared/`](examples/shared/) | Shared canonical Tier-2 macro definitions (`Price`, `ProductCard`, `TransportCard`, `WeatherCard`, `FollowUpBar`) reused by Gallery & Chat Agent |
| [`examples/chat-agent/`](examples/chat-agent/) | **`IUIChat`** — standalone full-stack personal assistant (Node.js server with 3-channel `ToolUIEnvelope` data separation, Web UI, 4 zero-key + 4 optional FlyAI tools, universal iOS/macOS Xcode app) |
| [`examples/gallery/`](examples/gallery/) | **`IUIGallery`** — pure standalone macOS 14+ 3-pane UI Component & Macro Studio & iOS 17+ showcase app (18 scenes, 38 primitives, 5 Tier-2 macros, Design Spec) |
| [`docs/`](docs/) | Architecture reference, integration guide, and DIL research study |

---

## Verification & Architecture Gates

Every cross-layer invariant—strict 3-layer import boundaries, 38-primitive tag/prop/enum/`macroOnly` sync across spec/TS/Swift, byte-exact runtime SHA-256 parity, lockfile registry & path purity, localization hygiene, file-length budgets, TypeScript unit & conformance suites, and SwiftPM tests—is enforced by a single fail-closed command:

```bash
node scripts/verify.mjs
npm run test:agent
```

## Documentation

- **[Architecture](docs/architecture.md)** — Two-tier design, 3-layer native client boundary, 38 pure native primitives (`32 Core + 6 Extended`), server-side data separation, two-level compiler visibility, streaming recovery, hardened ES2020 sandbox, auto-spacing, and flat-first `<Card>` discipline.
- **[Integration Guide](docs/integration-guide.md)** — Step-by-step `@intelligent-ui/compiler` setup, Apple/SwiftPM host integration, `IUIChat` full-stack assistant quick start, and `IUIGallery` Workbench & visual review workflow.
- **[OpenAI DIL Architectural Study](docs/openai-dil-research.md)** — Distilled architectural study of Declarative Interface Language (DIL), primitive consolidation (78 Web + 98 native primitives distilled to 38 zero-redundancy pure native primitives), production defense invariants (L1–L11), and side-by-side comparison with `intelligent-ui`.
- **[IUIChat Full-Stack Example](examples/chat-agent/README.md)** — Full REST/SSE contract, model catalog, public zero-key & FlyAI tools, and standalone iOS/macOS app setup.

## License

[MIT](./LICENSE)
