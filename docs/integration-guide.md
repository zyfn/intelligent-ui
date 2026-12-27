# Integration Guide

This guide walks through integrating `@intelligent-ui/compiler` on your backend and `IntelligentUICore` / `IntelligentUISandbox` / `IntelligentUIComponents` in a native Apple app, plus running the standalone interactive Workbench & visual review exporter.

---

## 1. Server Integration (`@intelligent-ui/compiler`)

### Step 1: Register Host Composite Macros

Define reusable vertical domain cards once with `defineComposite(...)`. Host macros run under `trustedMacro: true`, unlocking orthogonal micro-layout props (`Row/Col.grow`, `Icon.size`, `Image.size`, `Button.iconEnd`, `Button.variant="elevated"`) while keeping those props hidden from raw LLM output:

```ts
import {
  compileMdx,
  defineComposite,
  generateSystemPromptSchema,
  type CompositeRegistry,
} from "@intelligent-ui/compiler";

export const hostMacros: CompositeRegistry = {
  PriceBlock: defineComposite({
    version: "1.0.0",
    allowClientUpgrade: true,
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
    allowClientUpgrade: true,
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

Generate a compact, deterministic system prompt straight from the 35-primitive SSOT and your registered macros (automatically hiding macro-only props and documenting flat-first `<Card>` and color discipline):

```ts
const systemPrompt = generateSystemPromptSchema({
  enabledExtendedPrimitives: ["chart", "map", "svg", "math"],
  registeredComposites: hostMacros,
});
```

### Step 3: Compile Final & Streaming Assistant MDX

```ts
// Final turn compilation (validates initial render & auto-generates fallbackMarkdown)
const { payload } = compileMdx(assistantMdx, {
  programId: messageId,
  generation: finalGeneration,
  fallbackMarkdown: plainTextSummary,
  composites: hostMacros,
  validateInitialRender: true,
  autoGenerateFallbackMarkdown: true,
  // Optional: enable hybrid macro negotiation for upgraded clients
  clientCapabilities: req.clientMacroCapabilities,
});

// Streaming chunk compilation (code-fence-aware auto-closure)
const { payload: partialPayload, wasAutoClosed } = compileMdx(partialMdx, {
  programId: messageId,
  generation: chunkIndex,
  streaming: true,
  fallbackMarkdown: partialMdx,
  composites: hostMacros,
});
```

- Stateless outputs automatically fold into `payload.body.mode === "static"` (`PatchOp[]`, 0 JS on client).
- Reactive outputs or negotiated `componentRefs` emit `payload.body.mode === "interactive"`.
- Catch `CompilerError` (`code`, `message`, `line`, `column`) to log structured diagnostics and fall back cleanly to `fallbackMarkdown`.

---

## 2. Apple Platform Integration (SwiftPM)

Add the package to your Xcode project or `Package.swift` and import the 3 layers:

- `IntelligentUICore` — protocol models, `VirtualNodeStore`, `ThemeTokens`, `ActionEnvelope`, `MediaUrlPolicy`
- `IntelligentUISandbox` — `ProgramSessionController`, `JavaScriptCoreSandbox`, `ClientMacroStore`
- `IntelligentUIComponents` — `IntelligentUISurfaceView`, `IntelligentUIRenderConfig`, `IntelligentUITheme`, `IntelligentUIStrings`, `IntelligentUIImageLoader`

### Minimal SwiftUI Surface Host

```swift
import SwiftUI
import IntelligentUICore
import IntelligentUISandbox
import IntelligentUIComponents

struct AssistantSurfaceView: View {
    @Environment(\.colorScheme) private var colorScheme
    let payload: UIProgramPayload
    let macroStore: ClientMacroStore?
    let imageLoader: any IntelligentUIImageLoader
    let onAction: @Sendable (ActionEnvelope) -> Void

    @State private var controller: ProgramSessionController
    @State private var store = VirtualNodeStore()

    init(
        payload: UIProgramPayload,
        macroStore: ClientMacroStore? = nil,
        imageLoader: any IntelligentUIImageLoader = DefaultIntelligentUIImageLoader.shared,
        onAction: @escaping @Sendable (ActionEnvelope) -> Void
    ) {
        self.payload = payload
        self.macroStore = macroStore
        self.imageLoader = imageLoader
        self.onAction = onAction
        _controller = State(
            initialValue: ProgramSessionController(
                contextId: payload.programId,
                macroStore: macroStore
            )
        )
    }

    var body: some View {
        IntelligentUISurfaceView(
            store: store,
            fallbackMarkdown: payload.fallbackMarkdown,
            config: IntelligentUIRenderConfig(
                theme: .standard,
                strings: .default,
                imageLoader: imageLoader,
                mediaUrlPolicy: DefaultMediaUrlPolicy(allowExternalMedia: true),
                onCallback: { callbackId, args in
                    Task {
                        store = await controller.dispatchCallback(callbackId: callbackId, args: args)
                    }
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
5. **Hybrid Macro Distribution (`ClientMacroStore`)**:
   - Register pre-bundled compiled ES2020 macros via `await macroStore.registerPrebundled(name:version:source:)`.
   - Export `await macroStore.advertisedCapabilities()` and send it to your server as `clientCapabilities` on `compileMdx`.
   - Pre-bundled macros marked `allowClientUpgrade: true` emit `resolution: "client-latest"`, letting historical messages render with upgraded native-era macro versions at zero macro bandwidth.
   - Remote macro URLs are automatically SHA-256 verified via `CryptoKit` and fail closed on digest mismatch.
6. **Async Data Hydration**: Push tool results without recompiling JS via `await controller.updateAsyncData(["key": .resolved(state: ...)])`.
7. **Opt-In Extended Primitives**: `chart`, `map`, `svg`, and `math` are enabled by default; `html-view` is disabled by default and requires explicit opt-in on both server (`allowHtmlView: true`) and client (`enabledExtendedPrimitives` + `ProgramSessionController(enabledExtended: ...)`).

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
- Verify all REST/SSE endpoints, persistence, 4 tools, and 7 macros with `npm run test:agent`.

---

## 4. Interactive Workbench & Visual Review Workflow

### Native macOS 3-Pane UI Component & Macro Studio (`IUIGallery`)

```bash
npm run gallery
```

Builds the embedded pure-ES2020 JavaScriptCore compiler bundle (`examples/gallery/Resources/compiler-bundle.js`) and Schema v2 catalog (`examples/gallery/Resources/gallery-catalog.json` — 35 primitives / 73 presets + 7 Tier-2 composite macros + 20 scenarios + Design Spec), then launches the pure standalone, zero-backend macOS 14+ 3-pane studio (`swift run --package-path examples/gallery IUIGallery`, completely independent from `IUIChat`) with `Scenes (20)`, `Primitives (35)`, `Macros (7)`, `Design Spec`, live `⌘↩` in-process MDX compilation, progressive streaming playback (`▶ Play`), Light/Dark `updateHostContext`, EN/ZH switching, and `#18` v1 → v2 macro evolution toggle.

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

Captures full-height Light & Dark PNG snapshots across App Home, all 20 scenarios, and `#18` v2 evolution on iOS Simulator (`IUIGallerySnapshotTests`) and packages a self-contained HTML review gallery.

### Full Cross-Language Verification Gate

```bash
node scripts/verify.mjs
```

Runs runtime bundle sync, `scripts/check-architecture.mjs` (import boundaries, 35-primitive tag/prop/enum/macro-only SSOT sync, SHA-256 parity, localization hygiene, file-length budgets), strict TypeScript build + unit/conformance tests, and SwiftPM tests.
