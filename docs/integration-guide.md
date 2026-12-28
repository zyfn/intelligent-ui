# Integration Guide

This guide walks through integrating `@intelligent-ui/compiler` on your backend (3 lines with `createUISession`) and `IntelligentUI` in a native Apple app (1 line with `IntelligentUIView`), plus running the standalone interactive Workbench & visual review exporter.

---

## 1. Server Integration (`@intelligent-ui/compiler`)

### Step 1: Register Host Composite Macros

Define reusable vertical domain cards once with `defineComposite(...)`. Host macros run under `trustedMacro: true`, unlocking orthogonal micro-layout props (`Row.grow`, `Row.scrollable`, `Row/Col.gap`, `Row/Col.padding`, `Row/Col.border`, `Icon.size`, `Image.size`, `Button.iconEnd`) while keeping those props hidden from raw LLM output:

```ts
import {
  createUISession,
  defineComposite,
  generateSystemPromptSchema,
  type CompositeRegistry,
} from "@intelligent-ui/compiler";

export const hostMacros: CompositeRegistry = {
  PriceBlock: defineComposite({
    version: "1.0.0",
    description: "Tabular price readout with optional strikethrough original and unit.",
    props: {
      amount: { type: "string", required: true, description: "Formatted amount" },
      currency: { type: "string", description: "Currency symbol or ISO code" },
      unit: { type: "string", description: "Optional unit suffix, e.g. /night" },
      original: { type: "string", description: "Optional higher original amount" },
    },
    source: `(props) => {
      const cur = String(props.currency ?? "$");
      return (
        <Row align="baseline" wrap="wrap">
          <Text tabularNums={true}>
            <Text variant="number-sm">{cur}</Text>
            <Text variant="number-md">{String(props.amount)}</Text>
            {props.unit ? <Text variant="micro" color="secondary">{String(props.unit)}</Text> : null}
          </Text>
          {props.original ? (
            <Text variant="micro" color="tertiary" strikethrough={true} tabularNums={true}>
              {cur}{String(props.original)}
            </Text>
          ) : null}
        </Row>
      );
    }`,
  }),

  ProductTile: defineComposite({
    version: "1.0.0",
    description: "Entity product card with leading 2:3 thumbnail or top 16:9 artwork.",
    props: {
      title: { type: "string", required: true },
      subtitle: { type: "string" },
      image: { type: "string", required: true },
      amount: { type: "string", required: true },
      ctaUrl: { type: "string" },
    },
    source: `(props) => (
      <Card variant="default">
        <Row align="stretch">
          <Image src={String(props.image)} alt={String(props.title)} size="thumb" aspectRatio={0.67} radius="md" hideOnFailure={true} />
          <Col grow={true} justify="between">
            <Col>
              <Title level={3} maxLines={2} truncate={true}>{String(props.title)}</Title>
              {props.subtitle ? <Text variant="caption" color="secondary">{String(props.subtitle)}</Text> : null}
            </Col>
            <Row justify="between" align="end">
              <PriceBlock amount={String(props.amount)} currency="$" />
              {props.ctaUrl ? (
                <Button variant="solid" color="primary" pill={true} label="View" action={{ type: "open_url", payload: { url: String(props.ctaUrl) } }} />
              ) : null}
            </Row>
          </Col>
        </Row>
      </Card>
    )`,
  }),
};
```

### Step 2: Inject the Prompt Schema

Generate a compact, deterministic system prompt straight from the 37-primitive SSOT and your registered macros (automatically hiding macro-only props and documenting flat-first `<Card>` and color discipline):

```ts
const systemPrompt = generateSystemPromptSchema({
  enabledExtendedPrimitives: ["chart", "map", "svg", "math", "progress", "timeline"],
  registeredComposites: hostMacros,
});
```

### Step 3: Stream & Finalize Assistant MDX (3 Lines with `createUISession`)

```ts
const ui = createUISession({
  programId: messageId,
  composites: hostMacros,
  throttleMs: 150, // default ~150ms streaming ticks
});

for await (const delta of llmStream) {
  const payload = ui.push(delta); // auto-accumulates, unwraps fences, auto-closes, increments generation
  if (payload) sendSSE({ type: "ui_program", payload });
}

const finalPayload = ui.finish(); // validates initial render + auto-generates fallbackMarkdown (safe fallback on error)
if (finalPayload) sendSSE({ type: "ui_program", payload: finalPayload });
```

- Every emitted `UIProgramPayload` has the exact same flat shape (`{ version: 1, programId, generation, code, constants?, asyncData?, requiredPrimitives?, fallbackMarkdown }`)—no `static` vs `interactive` mode switching on either server or client.
- Need 1-round bounded LLM self-repair on compile or `NaN`/anomaly errors? Call `await ui.finishWithRepair(repairFn)`.
- For stateless single-shot compilation (e.g. batch jobs or previews), you can still call `compileMdx(source, options)` directly.

---

## 2. Apple Platform Integration (SwiftPM)

Add the package to your Xcode project or `Package.swift` and link the umbrella **`IntelligentUI`** product:

### 1-Line SwiftUI Integration (`IntelligentUIView`)

```swift
import IntelligentUI

struct MessageCardView: View {
    let payload: UIProgramPayload
    let onAction: @MainActor (ActionEnvelope) -> Void

    var body: some View {
        IntelligentUIView(payload: payload, onAction: onAction)
    }
}
```

`IntelligentUIView` handles the entire lifecycle out of the box:
- Pre-warmed singleton `JavaScriptCoreSandbox` execution (~0.5–1 ms per frame)
- Monotonic `payload.generation` updates via `updateGeneration` (**100% true incremental Tree Diff**, zero flicker, preserved local `signal()` state)
- Automatic Light/Dark, Dynamic Type, `horizontalSizeClass`, and `Locale` syncing via `updateHostContext`
- Interactive callback routing (`onCallback`), optional live state snapshots (`onStateChange`), async tool hydration (`asyncData`), and deterministic sandbox unmount on disappear

### Low-Level 3-Layer Control (Optional)

If your app separates data, sandbox, and rendering across different modules, link the 3 pure layers independently (`IntelligentUICore`, `IntelligentUISandbox`, `IntelligentUIComponents`):

```swift
import SwiftUI
import IntelligentUICore
import IntelligentUISandbox
import IntelligentUIComponents

struct CustomSurfaceView: View {
    @Environment(\.colorScheme) private var colorScheme
    let payload: UIProgramPayload
    let onAction: @Sendable (ActionEnvelope) -> Void

    @State private var controller: ProgramSessionController
    @State private var store = VirtualNodeStore()

    init(payload: UIProgramPayload, onAction: @escaping @Sendable (ActionEnvelope) -> Void) {
        self.payload = payload
        self.onAction = onAction
        _controller = State(initialValue: ProgramSessionController(contextId: payload.programId))
    }

    var body: some View {
        IntelligentUISurfaceView(
            store: store,
            fallbackMarkdown: payload.fallbackMarkdown,
            config: IntelligentUIRenderConfig(
                theme: .standard,
                strings: .default,
                onCallback: { id, args in
                    Task { store = await controller.dispatchCallback(callbackId: id, args: args) }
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

### Host Extension Points

1. **Adaptive Theming (`IntelligentUITheme`)**: Pass `.standard` for built-in Light & Dark tokens, or construct a custom `IntelligentUITheme(light: ..., dark: ...)` with brand typography and surface overrides.
2. **Localization (`IntelligentUIStrings`)**: Choose `.chinese` (default), `.english`, or customize any UI string label on `IntelligentUIRenderConfig.strings`.
3. **Authenticated Media (`IntelligentUIImageLoader` & `MediaUrlPolicy`)**: Inject a custom `IntelligentUIImageLoader` for authenticated headers/cookies or local caches, and configure `MediaUrlPolicy` to restrict external hosts in shared/read-only views.
4. **Action Handling (`onAction`)**: Handle validated `ActionEnvelope`s (`open_url`, `open_citation`, `continue_conversation`, or custom host action types).
5. **Async Data Hydration**: Push tool results without recompiling JS via `await controller.updateAsyncData(["key": .resolved(state: ...)])`.
6. **Extended Primitives**: All 6 pure native extended primitives (`chart`, `map`, `svg`, `math`, `progress`, `timeline`) are enabled by default and require zero WebViews.

---

## 3. Try the Full-Stack Assistant (`IUIChat`) in 30 Seconds

Run the standalone zero-dependency full-stack AI Personal Assistant (`examples/chat-agent/server.mjs`) with persistent sessions, model catalog, 4 zero-key public tools, built-in Web Chat UI, and native iOS/macOS app:

```bash
npm run build
npm run agent
# Web App: http://127.0.0.1:8787
# Standalone Native iOS & macOS App: open examples/chat-agent/apple/IUIChat.xcodeproj
# Build iOS Simulator target via CLI: npm run agent:ios
```

- Works out of the box in **Zero-Key Demo Mode** (real chunked MDX + Tool Activity Pills compiled every ~150 ms through `@intelligent-ui/compiler` and persisted under `examples/chat-agent/.data/sessions/`), and switches seamlessly to **Live LLM** or **Local Ollama** via `examples/chat-agent/.env` or the in-memory Settings popover.
- Verify all REST/SSE endpoints, persistence, 4 tools, and 5 canonical macros with `npm run test:agent`.

---

## 4. Interactive Workbench & Visual Review Workflow

### Native macOS 3-Pane UI Component & Macro Studio (`IUIGallery`)

```bash
npm run gallery
```

Builds the embedded pure-ES2020 JavaScriptCore compiler bundle (`examples/gallery/Resources/compiler-bundle.js`) and Schema v2 catalog (`examples/gallery/Resources/gallery-catalog.json` — 37 primitives + 5 Tier-2 composite macros + 18 scenarios + Design Spec), then launches the pure standalone, zero-backend macOS 14+ 3-pane studio (`swift run --package-path examples/gallery IUIGallery`, completely independent from `IUIChat`) with `Scenes (18)`, `Primitives (37)`, `Macros (5)`, `Design Spec`, live `⌘↩` in-process MDX compilation, progressive streaming playback (`▶ Play`), Light/Dark `updateHostContext`, and EN/ZH switching.

### Universal Xcode Project (macOS + iOS Simulator)

```bash
open examples/gallery/IUIGallery.xcodeproj
# Choose scheme IUIGallery (macOS) or IUIGalleryiOS (iOS Simulator) and press ⌘R
```

### Automated Light & Dark Visual Review Export

```bash
npm run gallery:export
open examples/gallery/.output/gallery.html
```

Captures full-height Light & Dark PNG snapshots across App Home and all 18 scenarios on iOS Simulator (`IUIGallerySnapshotTests`) and packages a self-contained HTML review gallery.

### Full Cross-Language Verification Gate

```bash
node scripts/verify.mjs
```

Runs runtime bundle sync, `scripts/check-architecture.mjs` (import boundaries, 37-primitive tag/prop/enum/macro-only SSOT sync, SHA-256 parity, localization hygiene, file-length budgets), strict TypeScript build + unit/conformance tests, and SwiftPM tests.
