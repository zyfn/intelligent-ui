<div align="center">

# intelligent-ui

**Open-source Generative UI infrastructure inspired by OpenAI's Declarative Interface Language (DIL).**  
Compile streaming Restricted MDX into native **SwiftUI** & **Web** UI—with **out-of-band server data separation (zero URL hallucination)** and **zero mobile app releases**.

<p>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-171717?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Swift_6-iOS_17%2B_%7C_macOS_14%2B-27272A?style=flat-square" alt="Swift 6 iOS 17+ and macOS 14+" />
  <img src="https://img.shields.io/badge/TypeScript-Node_22%2B-3F3F46?style=flat-square" alt="TypeScript Node 22+" />
  <img src="https://img.shields.io/badge/Primitives-28_Core_%2B_4_Extended-52525B?style=flat-square" alt="32 Pure Native Primitives" />
</p>

<br />

<img src="docs/assets/hero-showcase.png" alt="intelligent-ui native SwiftUI showcase" width="100%" />

</div>

---

## Core Capabilities

- **Server-Side Data Separation (MCP `CallToolResult` + `componentResults` + `useComponentResult(id)`)** — Tools return standard MCP `CallToolResult` (`content` for the model, `structuredContent.componentResults` for trusted UI media, coordinates, checkout links, and forecasts). The host feeds `structuredContent.componentResults` out-of-band into `UISession.setComponentResults(...)` (and a session store such as Redis or SQL `tool_artifacts` for stateless multi-turn continuity). Models pass only a short `id` (`<Image id="img1" />`, `<Map markers={[{ id: "h1" }]} />`, `<ProductCard id="h1" />`, `<TransportCard id="t1" />`, `<WeatherCard id="w1" />`) hydrated via three-state `useComponentResult(id)` (`pending` skeleton → `resolved` → `failed`), while AST guards block model-authored `open_url` links and raw map marker URLs—eliminating URL hallucination, lazily streaming only referenced IDs, and pruning unreferenced IDs by exact runtime `accessedComponentResultIds`.
- **Zero-Release Host Components (`defineComponent`)** — Ship 32 pure native primitives (`28 Core + 4 Extended`, zero WebViews) once on iOS/macOS/Web, and author or update reusable `.jsx` domain components (`ProductCard`, `TransportCard`, `WeatherCard`, `Timeline`, `FollowUp`, calculators) purely on the server, shipped as deduplicated `UIProgramPayload.definitions` with zero mobile releases.
- **Unified Incremental React 19 Sandbox** — Single straight pipeline (no `static`/`interactive` split) executing official React 19 (`react` + `react-reconciler`) inside a hardened singleton `JavaScriptCore` / isolated `node:vm` / opaque-origin `IframeSandboxHost` runtime with 100% incremental 6-op Tree Diff, standard React hooks (`useState`, `useMemo`, `useCallback`, `useRef`, `useHostContext`), flat `programState` persistence, 55-intrinsic whitelist scope, frozen built-ins/intrinsics, and a 50k step budget.

---

## Live iOS Showcase

Historical captures from the previous `IUIChat.app` on iPhone Simulator with a live streaming LLM and real tools:

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/assets/live-hotels.png" width="210" alt="Live hotel search cards and MapKit pins" /></td>
    <td align="center" width="25%"><img src="docs/assets/live-mortgage.png" width="210" alt="Interactive JSC triple-slider mortgage calculator" /></td>
    <td align="center" width="25%"><img src="docs/assets/live-cameras.png" width="210" alt="Real media photos with segmented Tabs and table" /></td>
    <td align="center" width="25%"><img src="docs/assets/live-coffee-dark.png" width="210" alt="interactive multi-control program with sliders and timeline" /></td>
  </tr>
  <tr>
    <td valign="top"><strong>Live Search &amp; Map</strong><br />Verified hotel photography, pricing cards, and native MapKit pins.</td>
    <td valign="top"><strong>Local JSC Reactivity</strong><br />Triple-slider calculator running React <code>useState()</code> / <code>useMemo()</code> locally at 60 fps.</td>
    <td valign="top"><strong>Real Media &amp; SegmentedControl</strong><br />Remote photography with native <code>&lt;SegmentedControl&gt;</code> and comparison tables.</td>
    <td valign="top"><strong>Multi-Control Program</strong><br /><code>RadioGroup</code>, dual <code>Slider</code>s, and host component <code>Timeline</code> in one payload.</td>
  </tr>
</table>

---

## Architecture

```mermaid
flowchart LR
  TOOLS["MCP CallToolResult<br/>(content + structuredContent.componentResults)"]
  MDX["LLM Restricted MDX<br/>(32 Primitives + Short-ID Components)"]
  subgraph Server["Server · @intelligent-ui/compiler"]
    direction TB
    BIND["setComponentResults() — Out-of-Band<br/>componentResults Channel"]
    PIPE["Streaming Closer → AST Guard<br/>→ Component Definitions &amp; Step-Guard → Runtime Pruning"]
    BIND --> PIPE
  end
  TOOLS -->|"content (compact IDs, zero URLs)"| MDX
  TOOLS -->|"structuredContent.componentResults"| BIND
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
      const send = useAction();
      const res = useComponentResult(props.id);
      if (res.status === "pending") return <Card><Loading variant="skeleton" /></Card>;
      if (res.status !== "resolved") return null;
      const item = res.state || {};
      return (
        <Card variant="default">
          <Image src={String(item.imageUrl || "")} aspectRatio={16 / 9} radius="lg" />
          <Title level={3}>{String(item.title || "")}</Title>
          <Button label="Book" onClick={() => send({ type: "open_url", payload: { url: String(item.bookingUrl || "") } })} />
        </Card>
      );
    }`,
  }),
};

const systemPrompt = generateSystemPromptSchema({ components });
const ui = createUISession({ programId: messageId, components });

// 1. Extract `structuredContent.componentResults` from MCP CallToolResult (keeping URLs/secrets out of LLM context)
ui.setComponentResults({
  h1: {
    status: "resolved",
    state: {
      id: "h1",
      title: "West Lake Villa",
      price: 1880,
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

Buttons default to a capsule shape (pass `pill={false}` for rounded `radiusMedium` corners) with a 44-point/px minimum hit area; inline row actions use a 32-point/px minimum painted height. Inline images and skeleton media are capped responsively at 260–380 points or CSS pixels while keeping the full image available to the preview handler. Chart values open via the chart's context menu or accessibility action on Apple and by activating the chart on Web.

Only host-registered components may opt into the internal layout and sizing props (`Row.grow`, `Row.scrollable`, `Row/Col.gap`, `Row/Col.padding`, `Row/Col.border`, `Icon.size`, `Image.size`, `Loading.aspectRatio`, `Loading.lines`) from [the primitive registry](spec/schema/primitives.schema.json). Typography uses the single unified `ThemeTokens` variant scale across all renderers.

## Try Locally

```bash
npm install && npm run build
npm ci --prefix examples/chat-agent  # Separate Pi workspace, see its README for credentials
npm run agent          # Pi server on 8787 and Web chat on 5173
npm run gallery        # macOS/iOS native Primitive & Component Studio (32 primitives, 5 host components)
npm run eval:golden    # Offline compiler, Web replay, entity and grading regression tests
node scripts/verify.mjs && npm run test:agent   # Cross-language gates & tests
```

## Evaluation

| Goal | Command |
| --- | --- |
| Browse and edit curated scenes in [Gallery](examples/gallery/README.md) | `npm run gallery` |
| Verify fixed content, layout inputs and callback results | `npm run test:gallery` |
| [Generate and review UI](evals/README.md) from a natural-language brief | `npm run eval` |

The agent running the generative evaluation authors the drafts and reviews the rendered results. The separate reference chat scripts exercise the Pi app.

[Evaluation guide](docs/evaluation.md) · [Compiler goldens](packages/compiler/test/eval-corpus.test.ts) · [Agent cases](scripts/eval/cases.mjs) · [Paired reference answers](scripts/eval/references.mjs)

Run `npm run eval:golden` for reproducible inputs, `npm run gallery:export` for iOS light and dark screenshots, and `npm run eval:quick` or `npm run eval:full` against a running Pi server for generation quality. Each reports a different kind of evidence.

## Documentation & License

[Architecture](docs/architecture.md) · [Integration Guide](docs/integration-guide.md) · [OpenAI DIL Study](docs/openai-dil-research.md) · [Pi Assistant](examples/chat-agent/README.md) · [MIT License](./LICENSE)
