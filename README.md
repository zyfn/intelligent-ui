<div align="center">

# intelligent-ui

**Open-source Generative UI infrastructure inspired by OpenAI's Declarative Interface Language (DIL).**  
Compile streaming Restricted MDX into native, locally interactive **SwiftUI** & **Web** UI—with **out-of-band server data separation (zero URL hallucination)** and **zero mobile app releases**.

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-171717?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Swift_6-iOS_17%2B_%7C_macOS_14%2B-27272A?style=flat-square" alt="Swift 6 iOS 17+ and macOS 14+" />
  <img src="https://img.shields.io/badge/TypeScript-Node_22%2B-3F3F46?style=flat-square" alt="TypeScript Node 22+" />
  <img src="https://img.shields.io/badge/Primitives-32_Core_%2B_6_Extended-52525B?style=flat-square" alt="38 Pure Native Primitives" />
  <img src="https://img.shields.io/badge/Data_Separation-Zero_URL_Hallucination-171717?style=flat-square" alt="Server-Side Data Separation" />
</p>

<p>
  <a href="#why-intelligent-ui">Why DIL?</a> ·
  <a href="#live-ios-showcase">Showcase</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#integration">Integration</a> ·
  <a href="#examples">Examples</a> ·
  <a href="#documentation">Docs</a>
</p>

<br />

<img src="docs/assets/hero-showcase.png" alt="intelligent-ui rendered natively in SwiftUI: reactive sandbox, transit card, Apple MapKit, and interactive controls" width="100%" />

</div>

---

## Why `intelligent-ui`?

Generative UI teams usually trade off among rigid **JSON schemas**, laggy **in-chat WebViews**, and **hardcoded native card registries** stuck behind App Store releases. `intelligent-ui` eliminates that trade-off with three core mechanisms:

1. **Server-Side Data Separation (`content` + `structuredContent` + `_meta`)** — Aligned 1:1 with OpenAI's three-channel tool contract, `UISession.bindToolResult()` strips `_meta` before results enter the LLM context and delivers long signed image URLs, checkout links, and opaque trade parameters out-of-band via `constants` / `asyncData`. The model only emits short IDs (`<ProductCard id="h1" reason="..." />`): **zero URL hallucination**, massive token savings, no per-frame streaming data retransmission, and automatic ID pruning on persistence.
2. **38 Pure Native Primitives (`32 Core + 6 Extended`)** — Ship once in native SwiftUI & Web with renderer-owned auto-spacing, zero WebViews, and zero business coupling.
3. **Zero-Release Server Macros (`defineComposite`)** — Author domain cards (`ProductCard`, `TransportCard`, `WeatherCard`, `Price`, calculators) once on the server as JSX compositions over the 38 primitives. Every update flows through a **single unified pipeline** into one pre-warmed ES2020 sandbox computing **100% incremental Tree Diff `PatchOp[]`**.

| Dimension | `intelligent-ui` | JSON-UI Schemas | WebView-in-Chat | Hardcoded Native Cards |
| --- | --- | --- | --- | --- |
| **Data &amp; URL Integrity** | **`_meta` hidden from LLM**; short-`id` hydration, sent once, pruned on persist (**0 URL hallucination**) | LLM echoes raw URLs in JSON (token bloat &amp; corruption) | LLM emits raw `src`/`href` (broken links &amp; XSS) | Custom per-card glue |
| **Streaming** | Auto-closed MDX + **100% incremental Tree Diff** + Stale-While-Error | Brittle partial-JSON repair | Blank flashes &amp; reflow jumps | Wait for full JSON |
| **Client Footprint** | **38 pure native primitives** (0 WebViews, 0 domain logic) | Schema per card type | Heavy WebView per message | Unbounded card sprawl |
| **Extensibility** | **Server-compiled macros** (0 app releases, 0 client macro store) | Client schema updates | Server HTML | App Store release per card |
| **Local Interactivity** | **60 fps local signals** in singleton `JavaScriptCore` / Worker / VM | Server roundtrip | Isolated DOM per frame | Custom native state |
| **Sandbox Security** | Frozen built-ins &amp; intrinsics, isolated `node:vm` / Worker / JSC, 50k step budget, strict AST guard | Allowlist only | Broad XSS / egress surface | Native code review |

---

## Live iOS Showcase

Captured from **`IUIChat.app`** on iPhone Simulator against a live streaming LLM and real tools:

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/assets/live-hotels.png" width="210" alt="Live hotel search cards and MapKit pins" /></td>
    <td align="center" width="25%"><img src="docs/assets/live-mortgage.png" width="210" alt="Interactive JSC triple-slider mortgage calculator" /></td>
    <td align="center" width="25%"><img src="docs/assets/live-cameras.png" width="210" alt="Real media photos with segmented Tabs and table" /></td>
    <td align="center" width="25%"><img src="docs/assets/live-coffee-dark.png" width="210" alt="Interactive multi-control brew calculator with sliders and timeline" /></td>
  </tr>
  <tr>
    <td valign="top"><strong>Live Search &amp; Map</strong><br />Real-time hotel cards with verified photography, pricing, and native MapKit pins.</td>
    <td valign="top"><strong>Local JSC Reactivity</strong><br />Triple-slider mortgage calculator running <code>signal()</code> / <code>computed()</code> locally at 60 fps.</td>
    <td valign="top"><strong>Real Media &amp; Tabs</strong><br />Remote photography paired with native segmented <code>&lt;Tabs&gt;</code> and comparison tables.</td>
    <td valign="top"><strong>Multi-Control Widget</strong><br />Interactive brew calculator combining <code>RadioGroup</code>, dual <code>Slider</code>s, and native <code>Timeline</code>.</td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart LR
  TOOLS["Tool Outputs<br/>(content + structuredContent + _meta)"]
  MDX["LLM Restricted MDX<br/>(Markdown + 38 Primitives + Short-ID Macros)"]
  subgraph Server["Server · @intelligent-ui/compiler"]
    direction TB
    BIND["bindToolResult() — Strip _meta for LLM;<br/>Route URLs &amp; Metadata Out-of-Band"]
    PIPE["Streaming Closer → Two-Level AST Guard<br/>→ Macro Inline &amp; Step-Guard → ID Pruning"]
    BIND --> PIPE
  end
  TOOLS -->|"forModel (zero _meta)"| MDX
  TOOLS --> BIND
  MDX --> Server
  PIPE -->|"Code Diff + Decoupled Data Channel"| SBX["Singleton Sandbox<br/>(JavaScriptCore / Isolated VM / Web Worker)"]
  SBX -->|"6-op PatchOp[] Tree Diff"| STORE["VirtualNodeStore"]
  STORE --> SWIFT["SwiftUI · MapKit · Swift Charts"]
  STORE --> WEB["@intelligent-ui/web (VNode / HTML5)"]
```

- **Decoupled Data Channel**: `ui.push()` attaches `constants` / `asyncData` only on the first emitted frame or after `setConstants()` / `bindToolResult()` updates; subsequent streaming frames carry code diffs only, while JS, Swift (`ProgramSessionController`), and Web (`WebProgramSessionController`) retain mounted data across generations and restore it automatically after LRU eviction or watchdog recycle. `ui.finish()` prunes unreferenced IDs (`pruneConstantsByReferencedIds`) for compact cold-loadable persistence.
- **Two-Level Compiler Visibility**: Micro-layout knobs (`Row/Col.grow|gap|padding|border`, `Row.scrollable`, `Icon/Image.size`, `Button.iconEnd`) are hidden from LLM prompts (`macroOnlyProps`) and unlocked only inside host-authored `defineComposite` macros.
- **Single Straight Pipeline**: No `static` vs `interactive` mode split and no client macro store—every payload compiles to one flat `UIProgramPayload` (`version: 1`) executing in ~0.5–1 ms inside the pre-warmed singleton sandbox.

### 38 Orthogonal Primitives (`32 Core + 6 Extended`)

| Group | Count | Primitives (`spec/schema/primitives.schema.json`) |
| --- | :---: | --- |
| **Layout** | 11 | `row`, `col`, `stack`, `stack-item`, `spacer`, `card`, `grid`, `carousel`, `table`, `divider`, `message-break` |
| **Content &amp; Overlays** | 10 | `title`, `text`, `badge`, `markdown`, `image`, `icon`, `loading`, `popover`, `popover-trigger`, `popover-content` |
| **Interactive &amp; Forms** | 11 | `button`, `pressable`, `input`, `textarea`, `checkbox`, `radio-group`, `tabs`, `select`, `slider`, `date-picker`, `collapsible` |
| **Extended (Native)** | 6 | `chart`, `map`, `svg`, `math`, `progress`, `timeline` |

---

## Integration

### Server (`@intelligent-ui/compiler`)

```ts
import {
  createUISession,
  defineComposite,
  generateSystemPromptSchema,
  pruneConstantsByReferencedIds,
} from "@intelligent-ui/compiler";

const composites = {
  HotelCard: defineComposite({
    description: "Hotel recommendation card hydrated by short tool id",
    props: { id: { type: "string" }, reason: { type: "string" } },
    source: `(props) => {
      const item = (constants.__byId && constants.__byId[props.id]) || {};
      return (
        <Card variant="default">
          <Image src={String(item.imageUrl || "")} aspectRatio={16 / 9} radius="lg" />
          <Title level={3}>{String(item.title || "")}</Title>
          {props.reason ? <Text variant="caption" color="secondary">{String(props.reason)}</Text> : null}
          <Button label="Book" action={{ type: "open_url", payload: { url: String(item.bookingUrl || "") } }} />
        </Card>
      );
    }`,
  }),
};

const systemPrompt = generateSystemPromptSchema({ registeredComposites: composites });

const ui = createUISession({
  programId: messageId,
  composites,
  pruneConstants: pruneConstantsByReferencedIds,
});

// 1. Bind tool output — `_meta` stays server-side; ONLY `forModel` goes to the LLM
const { forModel } = ui.bindToolResult("search_hotels", {
  structuredContent: { items: [{ id: "h1", name: "West Lake Villa", price: 1880 }] },
  _meta: {
    byId: {
      h1: {
        title: "West Lake Villa",
        imageUrl: "https://cdn.example/signed-long-photo.jpg",
        bookingUrl: "https://book.example/order?id=h1&sig=...",
      },
    },
  },
});

// 2. Stream LLM tokens — constants emit once; subsequent frames stream code diffs only
for await (const delta of llmStream) {
  const payload = ui.push(delta);
  if (payload) sendSSE({ type: "ui_program", payload });
}

// 3. Finalize — validates in isolated VM, prunes unused IDs, emits self-contained payload
const finalPayload = ui.finish();
if (finalPayload) sendSSE({ type: "ui_program", payload: finalPayload });
```

### Apple Platforms (SwiftPM · Swift 6)

```swift
import IntelligentUI

IntelligentUIView(payload: payload) { action in
    handleAction(action)
}
```

<details>
<summary><strong>Lower-level 3-layer usage (<code>IntelligentUICore</code> / <code>IntelligentUISandbox</code> / <code>IntelligentUIComponents</code>)</strong></summary>

Link the 3 decoupled targets directly when your host manages `ProgramSessionController` or splits `<MessageBreak />` segments into custom bubble layouts via `store.messageSegments` and `IntelligentUISurfaceView(store:fallbackMarkdown:config:nodeIds:)`.

</details>

---

## Examples

### `IUIChat` — Full-Stack Personal Assistant (`examples/chat-agent/`)

Zero-key demo mode out of the box (plus live LLM / Ollama / FlyAI tools via `.env`) with Node.js SSE server, Web UI, and native iOS & macOS Xcode app:

```bash
npm install && npm run build
npm run agent          # Web UI at http://127.0.0.1:8787
npm run agent:ios      # Build iOS Simulator app (or open examples/chat-agent/apple/IUIChat.xcodeproj)
```

### `IUIGallery` — Native Component & Macro Workbench (`examples/gallery/`)

Zero-backend macOS 14+ & iOS 17+ studio covering all **38 primitives**, **5 canonical macros**, **18 scenes**, and an in-process JavaScriptCore live MDX editor (`⌘↩`):

```bash
npm run gallery
```

<img src="docs/assets/workbench-studio.png" alt="IUIGallery macOS Component and Macro Studio with live SwiftUI canvas and in-process MDX editor" width="100%" />

---

## Repository & Verification

| Path | Role |
| --- | --- |
| [`spec/`](spec/) | SSOT JSON schemas + 17 cross-language golden conformance fixtures |
| [`packages/protocol/`](packages/protocol/) | Types (`ToolUIEnvelope`, `AsyncDataEnvelope`), 38-primitive registry, validators, `VirtualNodeStore` |
| [`packages/compiler/`](packages/compiler/) | Restricted MDX compiler, `createUISession` + `bindToolResult`, isolated VM dry-run, prompt generator |
| [`packages/sandbox-runtime/`](packages/sandbox-runtime/) | Hardened single-file ES2020 reactive runtime synced byte-for-byte to Swift |
| [`packages/web/`](packages/web/) | Framework-agnostic VNode/HTML5 renderer & `WebProgramSessionController` |
| [`swift/`](swift/) | SwiftPM 3-layer Apple SDK (`Core` / `Sandbox` / `Components`) + `IntelligentUI` facade |
| [`examples/`](examples/) | Shared Tier-2 macros (`shared/`), full-stack assistant (`chat-agent/`), native studio (`gallery/`) |

Run the fail-closed architecture gate, TypeScript & Swift suites, and Chat-Agent integration tests:

```bash
node scripts/verify.mjs
npm run test:agent
```

## Documentation

- [Architecture](docs/architecture.md) · [Integration Guide](docs/integration-guide.md) · [OpenAI DIL Study](docs/openai-dil-research.md) · [IUIChat Example](examples/chat-agent/README.md)

## License

[MIT](./LICENSE)
