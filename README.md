<div align="center">

# intelligent-ui

**Open-source Generative UI infrastructure inspired by OpenAI's Declarative Interface Language (DIL).**  
Compile streaming Restricted MDX into native, locally interactive **SwiftUI** & **Web** interfaces—shipping new vertical domain cards from the server with **zero mobile app releases**.

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-171717?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Swift_6-iOS_17%2B_%7C_macOS_14%2B-27272A?style=flat-square" alt="Swift 6 iOS 17+ and macOS 14+" />
  <img src="https://img.shields.io/badge/TypeScript-Node_22%2B-3F3F46?style=flat-square" alt="TypeScript Node 22+" />
  <img src="https://img.shields.io/badge/Primitives-31_Core_%2B_6_Extended-52525B?style=flat-square" alt="37 Pure Native Primitives" />
  <img src="https://img.shields.io/badge/Static_Path-0--JS_Frame--0-171717?style=flat-square" alt="Zero-JS Static Fold" />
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

`intelligent-ui` resolves the trilemma with a **strict two-tier architecture**:

1. **Tier 1 — 37 Pure Native Semantic Primitives (`31 Core + 6 Extended`)**: ship once in native SwiftUI & Web with renderer-owned auto-spacing, adaptive WCAG AA Light/Dark tokens, Dynamic Type, zero WebViews, and zero business coupling.
2. **Tier 2 — Server-Compiled Composite Macros (`defineComposite`)**: author vertical domain cards (`ProductCard`, `TransportCard`, `Price`, `WeatherCard`, `FollowUpBar`, calculators) once on the server as JSX compositions over the 37 primitives. Stateless outputs fold server-side into **zero-sandbox `mode: "static"` patches** (0 JS on client); stateful widgets inline cleanly and run inside a **single hardened ES2020 sandbox** with 60 fps local reactivity—so every client only ever receives pure native primitives (`PatchOp[]`).

| Dimension | `intelligent-ui` (Two-Tier DIL) | JSON-UI Schemas | HTML / WebView-in-Chat | Hardcoded Native Cards |
| --- | --- | --- | --- | --- |
| **Streaming Resilience** | Code-fence-aware MDX closure + Stale-While-Error tree retention | Brittle partial-JSON repair | Blank flashes & reflow jumps | Wait for full structured tool JSON |
| **Client Footprint** | **37 pure native primitives** (0 WebViews, 0 domain coupling) | Rigid schema per card type | Heavy WebView/iframe per bubble | Unbounded card sprawl per domain |
| **Vertical Extensibility** | **Server-side macros** (static fold / interactive inline, 0 app releases) | Needs client schema updates | Server-driven HTML | App Store release for every card |
| **Static Render Overhead** | **0 JS** — server folds stateless cards to 6-op `PatchOp[]` | Native parse | Full browser engine per card | Native |
| **Local Interactivity** | **60 fps local signals** in singleton `JavaScriptCore` / Web runtime | Server roundtrip or custom glue | Isolated DOM per frame | Custom Swift/Kotlin per widget |
| **Security Sandbox** | **33 frozen built-ins**, 4 blocked `Function` ctors, 50k step budget, strict AST/enum guard | Schema allowlist only | Broad XSS / egress surface | Native code review |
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

Explore all **37 canonical primitives**, **5 Tier-2 composite macros** (`ProductCard`, `TransportCard`, `Price`, `WeatherCard`, `FollowUpBar`), **18 end-to-end scenarios**, and live **Design Tokens** in our standalone, zero-backend macOS 14+ 3-pane Component & Macro Studio & iOS 17+ showcase app (`examples/gallery/`):

```bash
npm run gallery
```

<img src="docs/assets/workbench-studio.png" alt="IUIGallery macOS 3-pane Component and Macro Studio showing 18 Scenes, 37 Primitives, 5 Macros, Design Spec, live SwiftUI canvas, and in-process MDX editor" width="100%" />

- **Left Sidebar**: pure standalone UI Studio organized into `Scenes (18)`, `Primitives (37)`, `Macros (5)`, and `Design Spec` (Light/Dark tokens, auto-spacing matrix, flat-first `<Card>` guidelines, and `macroOnly` visibility) — completely decoupled from the `IUIChat` agent backend.
- **Center Stage**: live `IntelligentUISurfaceView` with viewport widths (`320 / 390 / 430 / 600 pt` / Auto), Light & Dark appearance (`updateHostContext`), EN/ZH switching, and progressive streaming playback (`▶ Play`).
- **Right Inspector**: live editable MDX with `⌘↩` in-process JavaScriptCore recompilation (~10 ms, zero Node.js dependency at runtime), pinpoint `(line, col)` diagnostics, payload tree, and `ActionEnvelope` event log.
- **Visual Snapshot Export**: run `npm run gallery:export` to capture Light & Dark iOS Simulator snapshots into `examples/gallery/.output/gallery.html`.

---

## Architecture

```mermaid
flowchart LR
  MDX["Assistant Restricted MDX<br/>(Markdown + 37 Primitives + Host Macros)"]
  subgraph Server["Server · @intelligent-ui/compiler"]
    direction TB
    PRE["1. Streaming Closer &amp; GFM AST Fusion"]
    GUARD["2. Two-Level AST &amp; Enum Guard<br/>(LLM-Strict / Trusted Macro)"]
    MACRO["3. Server Macro Compilation<br/>(Static Fold / Interactive Inline)"]
    PRE --> GUARD --> MACRO
  end
  MDX --> Server
  MACRO -->|"mode: &quot;static&quot; (0 JS · 6-op PatchOp[])"| STORE["VirtualNodeStore<br/>(Monotonic Gen + Stale-While-Error)"]
  MACRO -->|"mode: &quot;interactive&quot; (Step-Guarded ES2020)"| SBX["Hardened ES2020 Sandbox<br/>(Singleton JSC / Web)"]
  SBX -->|"6-op PatchOp[] + Actions"| STORE
  STORE --> SWIFT["IntelligentUIComponents<br/>(SwiftUI · MapKit · Swift Charts)"]
  STORE --> WEB["@intelligent-ui/web<br/>(Framework-Agnostic VNode / HTML5)"]
```

### 37 Orthogonal Primitives (`31 Core + 6 Extended`)

| Group | Count | Canonical Primitives (`spec/schema/primitives.schema.json`) |
| --- | :---: | --- |
| **Layout & Surfaces** | 10 | `row`, `col`, `stack`, `stack-item`, `spacer`, `card`, `grid`, `carousel`, `table`, `divider` |
| **Content, Media & Overlays** | 10 | `title`, `text`, `badge`, `markdown`, `image`, `icon`, `loading`, `popover`, `popover-trigger`, `popover-content` |
| **Interactive & Forms** | 11 | `button`, `pressable`, `input`, `textarea`, `checkbox`, `radio-group`, `tabs`, `select`, `slider`, `date-picker`, `collapsible` |
| **Extended Capabilities** | 6 | `chart`, `map`, `svg`, `math`, `progress`, `timeline` *(100% pure native; zero WebViews)* |

### Two-Level Compiler Visibility (LLM-Strict, Macro-Open)

Micro-layout knobs (`Row/Col.grow`, `Row/Col.gap`, `Row/Col.padding`, `Row/Col.border`, `Row.scrollable`, `Icon.size`, `Image.size`, `Button.iconEnd`) are tagged `macroOnlyProps` in `spec/schema/primitives.schema.json`:

- **LLM-authored MDX** (`trustedMacro: false`): `generateSystemPromptSchema()` automatically hides macro-only knobs; strict compilation rejects them (`MACRO_ONLY_PROP`), while LLM-tolerant mode (`stripDisallowedProps: true`) cleanly strips or normalizes safe layout synonyms (e.g. `RadioGroup direction="horizontal"` → `"row"`) with structured warning diagnostics.
- **Host-registered macros** (`defineComposite`): validated with `trustedMacro: true` and pinpoint `Macro "<Name>": ... (line X, col Y)` errors, giving host engineers full orthogonal layout control while preserving the 37-primitive security boundary.

### Zero-Release Server Macro Compilation

Every Tier-2 macro lives on the server and compiles cleanly down to the 37 pure native primitives with **zero client macro store and zero App Store releases**:

1. **Static fold (`mode: "static"`)**: stateless macros evaluate once on the server into 6-op `PatchOp[]` — 0 ms JS and zero sandbox allocation on the client.
2. **Interactive inline (`mode: "interactive"`)**: macros using reactive signals or callbacks inline cleanly into step-guarded ES2020 run in the singleton sandbox, outputting the exact same 6-op `PatchOp[]` over the 37 native primitives.

---

## Developer Integration

### Server (`@intelligent-ui/compiler`)

```ts
import {
  compileMdx,
  defineComposite,
  generateSystemPromptSchema,
  type CompositeRegistry,
} from "@intelligent-ui/compiler";

const hostMacros: CompositeRegistry = {
  MetricCard: defineComposite({
    version: "1.0.0",
    description: "Compact KPI summary card",
    props: {
      title: { type: "string", required: true },
      value: { type: "string", required: true },
      delta: { type: "string" },
    },
    source: `(props) => (
      <Card variant="default">
        <Text variant="caption" color="secondary">{String(props.title)}</Text>
        <Row justify="between" align="baseline">
          <Text variant="number-lg" tabularNums={true}>{String(props.value)}</Text>
          {props.delta ? <Badge color="success" pill={true}>{String(props.delta)}</Badge> : null}
        </Row>
      </Card>
    )`,
  }),
};

// 1. Deterministic prompt schema (auto-hides macro-only props)
const systemPrompt = generateSystemPromptSchema({ registeredComposites: hostMacros });

// 2. Compile assistant Restricted MDX (folds stateless cards to 0-JS static PatchOps)
const { payload } = compileMdx(
  `## Quarterly Overview\n\n<MetricCard title="Active Teams" value="1,284" delta="+14%" />`,
  {
    programId: "overview-1",
    fallbackMarkdown: "Active Teams: 1,284 (+14%)",
    composites: hostMacros,
    stripDisallowedProps: true,
    autoGenerateFallbackMarkdown: true,
  }
);
```

### Apple Platforms (SwiftPM · Swift 6)

Add this repository in Xcode or `Package.swift` and link `IntelligentUICore`, `IntelligentUISandbox`, and `IntelligentUIComponents`:

```swift
IntelligentUISurfaceView(
    store: store,
    fallbackMarkdown: payload.fallbackMarkdown,
    config: IntelligentUIRenderConfig(
        theme: .standard, // Adaptive WCAG AA Light & Dark tokens + @ScaledMetric Dynamic Type
        strings: .default, // Built-in .chinese (default), .english, or custom override
        imageLoader: DefaultIntelligentUIImageLoader.shared,
        onCallback: { id, args in Task { store = await controller.dispatchCallback(callbackId: id, args: args) } },
        onAction: onAction
    )
)
```

<details>
<summary><strong>Full SwiftUI host view with streaming <code>load()</code> and live <code>updateHostContext()</code></strong></summary>

```swift
import SwiftUI
import IntelligentUICore
import IntelligentUISandbox
import IntelligentUIComponents

struct GenerativeCardView: View {
    @Environment(\.colorScheme) private var colorScheme
    let payload: UIProgramPayload
    let onAction: @Sendable (ActionEnvelope) -> Void

    @State private var controller: ProgramSessionController
    @State private var store = VirtualNodeStore()

    init(
        payload: UIProgramPayload,
        onAction: @escaping @Sendable (ActionEnvelope) -> Void
    ) {
        self.payload = payload
        self.onAction = onAction
        _controller = State(
            initialValue: ProgramSessionController(contextId: payload.programId)
        )
    }

    var body: some View {
        IntelligentUISurfaceView(
            store: store,
            fallbackMarkdown: payload.fallbackMarkdown,
            config: IntelligentUIRenderConfig(
                theme: .standard,
                strings: .default,
                imageLoader: DefaultIntelligentUIImageLoader.shared,
                onCallback: { callbackId, args in
                    Task { store = await controller.dispatchCallback(callbackId: callbackId, args: args) }
                },
                onAction: onAction
            )
        )
        .task(id: payload.generation) {
            store = await controller.load(
                payload: payload,
                hostContext: HostContext(theme: colorScheme == .dark ? .dark : .light)
            )
        }
        .onChange(of: colorScheme) { _, scheme in
            Task {
                store = await controller.updateHostContext(
                    HostContext(theme: scheme == .dark ? .dark : .light)
                )
            }
        }
    }
}
```

</details>

**Host Extension Points**: Adaptive Light/Dark `IntelligentUITheme`, `.chinese`/`.english`/custom `IntelligentUIStrings`, custom `IntelligentUIImageLoader` & `MediaUrlPolicy`, and validated `ActionEnvelope` dispatch (`open_url`, `open_citation`, `continue_conversation`, custom host actions).

---

## Repository Map

| Path | Role |
| --- | --- |
| [`spec/schema/`](spec/schema/) | Machine-readable SSOT schemas (`primitives`, `patch-ops`, `payload`, `state-limits`, `theme-tokens`, `actions`, `sandbox-rpc`) |
| [`spec/fixtures/`](spec/fixtures/) | 17 cross-language golden conformance fixtures shared across TypeScript and Swift |
| [`packages/protocol/`](packages/protocol/) | `@intelligent-ui/protocol` — zero-dependency types, 37-primitive SSOT metadata, validators, `VirtualNodeStore` |
| [`packages/compiler/`](packages/compiler/) | `@intelligent-ui/compiler` — Restricted MDX compiler, `defineComposite`, two-level AST/enum guard, streaming closer, prompt generator |
| [`packages/sandbox-runtime/`](packages/sandbox-runtime/) | `@intelligent-ui/sandbox-runtime` — hardened single-file ES2020 reactive runtime synced byte-for-byte to Swift |
| [`packages/web/`](packages/web/) | `@intelligent-ui/web` — framework-agnostic VNode/HTML5 renderer and `WebProgramSessionController` covering all 37 primitives |
| [`swift/`](swift/) | SwiftPM 3-layer native Apple package (`IntelligentUICore`, `IntelligentUISandbox`, `IntelligentUIComponents`, Swift 6 strict concurrency) |
| [`examples/shared/`](examples/shared/) | Shared canonical Tier-2 macro definitions (`Price`, `ProductCard`, `TransportCard`, `WeatherCard`, `FollowUpBar`) reused by Gallery & Chat Agent |
| [`examples/chat-agent/`](examples/chat-agent/) | **`IUIChat`** — standalone full-stack personal assistant (Node.js server, Web UI, 4 zero-key + 4 optional FlyAI tools, universal iOS/macOS Xcode app) |
| [`examples/gallery/`](examples/gallery/) | **`IUIGallery`** — pure standalone macOS 14+ 3-pane UI Component & Macro Studio & iOS 17+ showcase app (18 scenes, 37 primitives, 5 Tier-2 macros, Design Spec) |
| [`docs/`](docs/) | Architecture reference, integration guide, and DIL research study |

---

## Verification & Architecture Gates

Every cross-layer invariant—strict 3-layer import boundaries, 37-primitive tag/prop/enum/`macroOnly` sync across spec/TS/Swift, byte-exact runtime SHA-256 parity, lockfile registry & path purity, localization hygiene, file-length budgets, TypeScript unit & conformance suites, and SwiftPM tests—is enforced by a single fail-closed command:

```bash
node scripts/verify.mjs
npm run test:agent
```

## Documentation

- **[Architecture](docs/architecture.md)** — Two-tier design, 3-layer native client boundary, 37 pure native primitives (`31 Core + 6 Extended`), two-level compiler visibility, streaming recovery, hardened ES2020 sandbox, auto-spacing, and flat-first `<Card>` discipline.
- **[Integration Guide](docs/integration-guide.md)** — Step-by-step `@intelligent-ui/compiler` setup, Apple/SwiftPM host integration, `IUIChat` full-stack assistant quick start, and `IUIGallery` Workbench & visual review workflow.
- **[OpenAI DIL Architectural Study](docs/openai-dil-research.md)** — Distilled architectural study of Declarative Interface Language (DIL), primitive consolidation (78 Web + 98 native primitives distilled to 37 zero-redundancy pure native primitives), production defense invariants (L1–L11), and side-by-side comparison with `intelligent-ui`.
- **[IUIChat Full-Stack Example](examples/chat-agent/README.md)** — Full REST/SSE contract, model catalog, public zero-key & FlyAI tools, and standalone iOS/macOS app setup.

## License

[MIT](./LICENSE)
