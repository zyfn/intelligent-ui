<div align="center">

# intelligent-ui

**Open-source Generative UI infrastructure inspired by OpenAI's Declarative Interface Language (DIL).**  
Compile streaming Restricted MDX into native **SwiftUI** & **Web** UI—with **out-of-band server data separation (zero URL hallucination)** and **zero mobile app releases**.

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-171717?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Swift_6-iOS_17%2B_%7C_macOS_14%2B-27272A?style=flat-square" alt="Swift 6 iOS 17+ and macOS 14+" />
  <img src="https://img.shields.io/badge/TypeScript-Node_22%2B-3F3F46?style=flat-square" alt="TypeScript Node 22+" />
  <img src="https://img.shields.io/badge/Primitives-32_Core_%2B_6_Extended-52525B?style=flat-square" alt="38 Pure Native Primitives" />
</p>

<br />

<img src="docs/assets/hero-showcase.png" alt="intelligent-ui native SwiftUI showcase" width="100%" />

</div>

---

## Core Capabilities

- **Server-Side Data Separation (`content` + `structuredContent` + `_meta`)** — `UISession.bindToolResult()` strips `_meta` before results enter the LLM context and routes long signed image URLs, checkout links, and opaque trade parameters out-of-band via `constants` / `asyncData`. Models only reference short IDs (`<ProductCard id="h1" reason="..." />`), eliminating URL hallucination, cutting token burn, skipping per-frame streaming data retransmission, and pruning unreferenced IDs on persistence.
- **Zero-Release Server Macros (`defineComposite`)** — Ship 38 pure native primitives (`32 Core + 6 Extended`, zero WebViews) once on iOS/macOS/Web, and compose or update vertical domain cards (`ProductCard`, `TransportCard`, `WeatherCard`, `Price`, calculators) purely on the server with zero mobile releases.
- **Unified Incremental Sandbox** — Single straight pipeline (no `static`/`interactive` split) executing in a hardened singleton `JavaScriptCore` / isolated `node:vm` / Web Worker runtime with 100% incremental 6-op Tree Diff, 60 fps local `signal()` interactivity, frozen built-ins/intrinsics, and a 50k step budget.

---

## Live iOS Showcase

Captured from `examples/chat-agent` (`IUIChat.app`) on iPhone Simulator with a live streaming LLM and real tools:

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/assets/live-hotels.png" width="210" alt="Live hotel search cards and MapKit pins" /></td>
    <td align="center" width="25%"><img src="docs/assets/live-mortgage.png" width="210" alt="Interactive JSC triple-slider mortgage calculator" /></td>
    <td align="center" width="25%"><img src="docs/assets/live-cameras.png" width="210" alt="Real media photos with segmented Tabs and table" /></td>
    <td align="center" width="25%"><img src="docs/assets/live-coffee-dark.png" width="210" alt="Interactive multi-control widget with sliders and timeline" /></td>
  </tr>
  <tr>
    <td valign="top"><strong>Live Search &amp; Map</strong><br />Verified hotel photography, pricing cards, and native MapKit pins.</td>
    <td valign="top"><strong>Local JSC Reactivity</strong><br />Triple-slider calculator running <code>signal()</code> / <code>computed()</code> locally at 60 fps.</td>
    <td valign="top"><strong>Real Media &amp; Tabs</strong><br />Remote photography with native segmented <code>&lt;Tabs&gt;</code> and comparison tables.</td>
    <td valign="top"><strong>Multi-Control Widget</strong><br /><code>RadioGroup</code>, dual <code>Slider</code>s, and native <code>Timeline</code> in one payload.</td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart LR
  TOOLS["Tool Outputs<br/>(content + structuredContent + _meta)"]
  MDX["LLM Restricted MDX<br/>(38 Primitives + Short-ID Macros)"]
  subgraph Server["Server · @intelligent-ui/compiler"]
    direction TB
    BIND["bindToolResult() — Strip _meta for LLM;<br/>Route URLs &amp; Metadata Out-of-Band"]
    PIPE["Streaming Closer → AST Guard<br/>→ Macro Inline &amp; Step-Guard → ID Pruning"]
    BIND --> PIPE
  end
  TOOLS -->|"forModel (zero _meta)"| MDX
  TOOLS --> BIND
  MDX --> Server
  PIPE -->|"Code Diff + Decoupled Data Channel"| SBX["Singleton Sandbox<br/>(JavaScriptCore / Isolated VM / Worker)"]
  SBX -->|"6-op PatchOp[] Tree Diff"| STORE["VirtualNodeStore"]
  STORE --> SWIFT["SwiftUI · MapKit · Swift Charts"]
  STORE --> WEB["@intelligent-ui/web"]
```

---

## Quick Integration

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
    description: "Hotel card hydrated by short tool id",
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
const ui = createUISession({ programId: messageId, composites, pruneConstants: pruneConstantsByReferencedIds });

// 1. Strip `_meta` from LLM context; bind URLs & metadata out-of-band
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

// 2. Stream tokens — constants emit once; subsequent frames stream code diffs only
for await (const delta of llmStream) {
  const payload = ui.push(delta);
  if (payload) sendSSE({ type: "ui_program", payload });
}

// 3. Finalize — isolated VM validation + unreferenced ID pruning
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

---

## Try Locally

```bash
npm install && npm run build
npm run agent          # Full-stack assistant (Web UI at http://127.0.0.1:8787 + iOS/macOS app)
npm run gallery        # macOS/iOS native Component & Macro Studio (38 primitives, 5 macros)
node scripts/verify.mjs && npm run test:agent   # Cross-language gates & tests
```

## Documentation & License

[Architecture](docs/architecture.md) · [Integration Guide](docs/integration-guide.md) · [OpenAI DIL Study](docs/openai-dil-research.md) · [IUIChat Example](examples/chat-agent/README.md) · [MIT License](./LICENSE)
