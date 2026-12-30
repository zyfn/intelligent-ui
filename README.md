<div align="center">

# intelligent-ui

**Open-source Generative UI infrastructure inspired by OpenAI's Declarative Interface Language (DIL).**  
Compile streaming Restricted MDX into native **SwiftUI** & **Web** UI—with **out-of-band server data separation (zero URL hallucination)** and **zero mobile app releases**.

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-171717?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Swift_6-iOS_17%2B_%7C_macOS_14%2B-27272A?style=flat-square" alt="Swift 6 iOS 17+ and macOS 14+" />
  <img src="https://img.shields.io/badge/TypeScript-Node_22%2B-3F3F46?style=flat-square" alt="TypeScript Node 22+" />
  <img src="https://img.shields.io/badge/Primitives-28_Core_%2B_5_Extended-52525B?style=flat-square" alt="33 Pure Native Primitives" />
</p>

<br />

<img src="docs/assets/hero-showcase.png" alt="intelligent-ui native SwiftUI showcase" width="100%" />

</div>

---

## Core Capabilities

- **Server-Side Data Separation (MCP `CallToolResult` + `componentResults` + `useComponentResult(id)`)** — Tools return standard MCP `CallToolResult` (`content` / `structuredContent` for the model, `_meta.componentResults` for trusted UI media, checkout links, and forecasts). The host feeds `_meta.componentResults` out-of-band into `UISession.setComponentResults(...)` (and a session store such as Redis or SQL `tool_artifacts` for stateless multi-turn continuity). Models pass only a short `id` (`<ProductCard id="h1" />`, `<TransportCard id="t1" />`, `<WeatherCard id="w1" />`) hydrated via three-state `useComponentResult(id)` (`pending` skeleton → `resolved` → `failed`), while AST guards block model-authored `open_url` links and raw map marker URLs—eliminating URL hallucination, lazily streaming only referenced IDs, and pruning unreferenced IDs by exact runtime `accessedComponentResultIds`.
- **Zero-Release Host Components (`defineComponent`)** — Ship 33 pure native primitives (`28 Core + 5 Extended`, zero WebViews) once on iOS/macOS/Web, and author or update reusable `.jsx` domain components (`ProductCard`, `TransportCard`, `WeatherCard`, `FollowUp`, calculators) purely on the server, shipped as deduplicated `UIProgramPayload.definitions` with zero mobile releases.
- **Unified Incremental Sandbox** — Single straight pipeline (no `static`/`interactive` split) executing in a hardened singleton `JavaScriptCore` / isolated `node:vm` / Web Worker runtime with 100% incremental 6-op Tree Diff, 60 fps local `signal()` interactivity, `widgetState` persistence, frozen built-ins/intrinsics, and a 50k step budget.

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
  TOOLS["MCP CallToolResult<br/>(structuredContent + _meta.componentResults)"]
  MDX["LLM Restricted MDX<br/>(33 Primitives + Short-ID Components)"]
  subgraph Server["Server · @intelligent-ui/compiler"]
    direction TB
    BIND["setComponentResults() — Out-of-Band<br/>componentResults Channel"]
    PIPE["Streaming Closer → AST Guard<br/>→ Component Definitions &amp; Step-Guard → Runtime Pruning"]
    BIND --> PIPE
  end
  TOOLS -->|"structuredContent (zero URLs/_meta)"| MDX
  TOOLS -->|"_meta.componentResults"| BIND
  MDX --> Server
  PIPE -->|"Code + Deduplicated Definitions + componentResults"| SBX["Singleton Sandbox<br/>(JavaScriptCore / Isolated VM / Worker)"]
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
  defineComponent,
  generateSystemPromptSchema,
} from "@intelligent-ui/compiler";

const components = {
  ProductCard: defineComponent({
    description: "Commerce card hydrated by short tool id",
    props: { id: { type: "string", required: true } },
    source: `(props) => {
      const res = useComponentResult(props.id);
      if (res.status === "pending") return <Card><Loading variant="skeleton" /></Card>;
      if (res.status !== "resolved") return null;
      const item = { ...(res.state || {}), ...(res.meta || {}) };
      return (
        <Card variant="default">
          <Image src={String(item.imageUrl || "")} aspectRatio={16 / 9} radius="lg" />
          <Title level={3}>{String(item.title || "")}</Title>
          <Button label="Book" action={{ type: "open_url", payload: { url: String(item.bookingUrl || "") } }} />
        </Card>
      );
    }`,
  }),
};

const systemPrompt = generateSystemPromptSchema({ components });
const ui = createUISession({ programId: messageId, components });

// 1. Extract `_meta.componentResults` from MCP CallToolResult (keeping URLs/secrets out of LLM context)
ui.setComponentResults({
  h1: {
    status: "resolved",
    state: { id: "h1", title: "West Lake Villa", price: 1880 },
    meta: {
      imageUrl: "https://cdn.example/signed-long-photo.jpg",
      bookingUrl: "https://book.example/order?id=h1&sig=...",
    },
  },
});

// 2. Stream tokens — definitions deduplicate and referenced componentResults emit lazily once
for await (const delta of llmStream) {
  const payload = ui.push(delta);
  if (payload) sendSSE({ type: "ui_program", payload });
}

// 3. Finalize — isolated VM validation + exact runtime accessedComponentResultIds pruning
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

Value-type image loaders may provide a stable `imageCacheScope` UUID to reuse decoded images when the host recreates views or render configurations. Choose a separate UUID for each account or credential scope. The default keeps independent value loaders isolated.

---

### Presentation defaults

Buttons use a capsule with a minimum hit area of 44 points or CSS pixels. Inline text actions use a 32-point minimum painted height. The existing `pill` button property remains accepted. Inline images and skeleton media are capped at 360 points or CSS pixels. The full image remains available to the preview handler. Chart values open via the chart’s context menu or accessibility action on Apple and by activating the chart on Web.

Only host-registered composites may opt into `Card.layout`, `Row.layout`, `Col.layout` and `Text.typeRole`. These are semantic choices from [the primitive registry](spec/schema/primitives.schema.json). Model-authored rows, callbacks and text keep their normal sizing regardless of the surrounding tree. Match compiler, runtime and renderer versions when adopting the new optional roles.

## Try Locally

```bash
npm install && npm run build
npm run agent          # Full-stack assistant (Web UI at http://127.0.0.1:8787 + iOS/macOS app)
npm run gallery        # macOS/iOS native Primitive & Component Studio (33 primitives, 4 host components)
npm run eval:golden    # Offline compiler, Web replay, entity and grading regression tests
node scripts/verify.mjs && npm run test:agent   # Cross-language gates & tests
```

## Evaluation

| Goal | Command |
| --- | --- |
| Browse and edit curated scenes in [Gallery](examples/gallery/README.md) | `npm run gallery` |
| Verify fixed content, layout inputs and callback results | `npm run test:gallery` |
| [Generate and review UI](evals/README.md) from a natural-language brief | `npm run eval` |

The agent running the generative evaluation authors the drafts and reviews the rendered results. The separate reference chat scripts exercise IUIChat.

For opt-in performance checks, the [rendering lab](tools/lab/README.md) runs fixed streams, chat interactions and native captures in an isolated test host. Start with `npm run lab -- --node --out .derived-lab/run-a` for a simulator-free replay. Each run needs a fresh output directory.

[Evaluation guide](docs/evaluation.md) · [Compiler goldens](packages/compiler/test/eval-corpus.test.ts) · [Agent cases](scripts/eval/cases.mjs) · [Paired reference answers](scripts/eval/references.mjs)

Run `npm run eval:golden` for reproducible inputs, `npm run gallery:export` for iOS light and dark screenshots, and `npm run eval:quick` or `npm run eval:full` against a running IUIChat server for generation quality. Each reports a different kind of evidence.

## Documentation & License

[Architecture](docs/architecture.md) · [Integration Guide](docs/integration-guide.md) · [OpenAI DIL Study](docs/openai-dil-research.md) · [IUIChat Example](examples/chat-agent/README.md) · [MIT License](./LICENSE)
