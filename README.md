# intelligent-ui

Declarative, cross-platform generative UI infrastructure built on a **strict two-tier architecture**:

1. **Tier 1 — 35 Pure Semantic Primitives** (`30 Core + 5 Extended`): renderer-owned auto-spacing, zero business coupling, zero client-side AST heuristics, adaptive Light & Dark design tokens, and native accessibility.
2. **Tier 2 — Host Server-Inlined & Hybrid-Distributed Composite Macros**: any host application defines vertical domain cards, calculators, and widgets as pure JSX compositions of the 35 primitives via `defineComposite(...)`. Stateless outputs fold on the server into **zero-sandbox `mode: "static"` patch operations** for instant frame-0 native rendering; reactive or negotiated macro payloads run inside a single hardened ES2020 sandbox runtime.

---

## Documentation

- **[Architecture](docs/architecture.md)** — Two-tier design, 3-layer native client boundary, 35 primitives (including `markdown` as a runtime primitive), two-level compiler visibility, streaming recovery, hardened ES2020 sandbox, hybrid `ClientMacroStore`, auto-spacing, and flat-first `<Card>` discipline.
- **[Integration Guide](docs/integration-guide.md)** — End-to-end server `@intelligent-ui/compiler` setup (`defineComposite`, `generateSystemPromptSchema`, `compileMdx`), Apple/SwiftPM host integration (`ProgramSessionController`, `IntelligentUISurfaceView`, extension points), and standalone Workbench & visual review workflow.
- **[OpenAI DIL Architectural Study](docs/openai-dil-research.md)** — Distilled research study of the reference Declarative Interface Language (DIL) architecture, primitive consolidation (78 Web + 98 native primitives distilled to 35 zero-redundancy primitives), production defense invariants (L1–L11), and side-by-side comparison with `intelligent-ui`.

---

## Architecture Overview

```text
Assistant Restricted MDX (Markdown + JSX primitives + Host Composite Macros)
        │
        ▼  @intelligent-ui/compiler  (server)
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 1. Code-fence-aware streaming closure & CommonMark/GFM AST fusion   │
  │ 2. Two-level AST guard:                                             │
  │    • LLM output: strict 35-primitive subset (hides micro-layout)    │
  │    • Host macros (trustedMacro): full orthogonal surface + line:col │
  │ 3. Hybrid macro distribution (static fold / inline / prebundle /    │
  │    SHA-256 hash-cache / remote CDN refs) + step-budget injection    │
  │ 4. Dual emission:                                                   │
  │    • mode: "static"      -> pre-evaluated 6-op PatchOp[] (0 JS)     │
  │    • mode: "interactive" -> instrumented JS + optional componentRefs│
  └─────────────────────────────────────────────────────────────────────┘
        │  UIProgramPayload (JSON)
        ▼
  ┌──────────────────────────┐        ┌─────────────────────────────────┐
  │ IntelligentUISandbox     │ 6 ops  │ IntelligentUIComponents (Swift) │
  │ Hardened ES2020 runtime  │ ─────► │ & @intelligent-ui/web           │
  │ + ClientMacroStore       │        │ Pure 35-primitive native views  │
  └──────────────────────────┘        └─────────────────────────────────┘
```

### Two-Level Compiler Visibility (LLM-Strict, Macro-Open)

To keep assistant output clean and design-consistent while giving host engineers full expressive power inside audited macros, micro-layout knobs are marked `macroOnlyProps` / `macroOnlyEnumValues` in `spec/schema/primitives.schema.json`:

| Primitive | Macro-Only Surface | Purpose inside Host Macros |
| --- | --- | --- |
| `<Row>`, `<Col>` | `grow` | Flexible main-axis expansion (`Row grow={true}`, `Col grow={true}`) |
| `<Icon>` | `size` (`xs\|sm\|md\|lg`) | Exact indicator sizing (`6pt` / `12pt` / `16pt` / `22pt`) |
| `<Image>` | `size` (`thumb\|sm\|md\|lg\|full`) | Leading thumbnails (`96×128` portrait / `88×88` square) & fixed widths |
| `<Button>` | `iconEnd`, `variant="elevated"` | Floating suggestion pills with trailing icon |

- **LLM-authored MDX** (`trustedMacro: false`): `generateSystemPromptSchema()` automatically omits these props/enums, and `ast-guard.ts` rejects them with `MACRO_ONLY_PROP` (or strips them gracefully when `stripDisallowedProps: true`).
- **Host-registered macros** (`defineComposite`): validated with `trustedMacro: true` and pinpoint `Macro "<Name>": ... (line X, col Y)` diagnostics, allowing full orthogonal composition while still enforcing the 35-primitive allowlist, enum values, and security boundaries.

### Hybrid Macro Distribution

`compileMdx` supports both zero-config deployments and enterprise bandwidth/evolution optimization via optional `clientCapabilities: ClientMacroCapabilities`:

1. **Default (zero client setup / cache miss / legacy client)**: stateless macros static-fold on the server into `mode: "static"` ops (0 sandbox cost); interactive macros inline directly into `body.code`.
2. **Pre-bundled hit (`prebundledMacros`)**: omits macro source from `body.code` and emits `componentRefs[name]` with `resolution: "client-latest"` (when `allowClientUpgrade: true`) or `"exact-hash"`, letting historical messages automatically benefit from upgraded client macros with zero macro bandwidth.
3. **Hash-cache hit (`cachedHashes`)**: matches SHA-256 content digest (auto-computed by `defineComposite`) and emits a strict `resolution: "exact-hash"` reference with zero inline source.
4. **Remote CDN ref (`supportsRemoteRefs` + `url` + `> maxInlineBytes`)**: emits `{ hash, url, version, resolution: "exact-hash" }` verified by `CryptoKit` SHA-256 on the client (`fail-closed` on mismatch or missing loader).

---

## Repository Structure

- **`spec/schema/`** — Machine-readable single source of truth:
  - `primitives.schema.json`: 30 Core + 5 Extended primitives, prop types, enums, `macroOnlyProps`/`macroOnlyEnumValues`, structured sub-schemas, auto-spacing matrix, icon allowlist, and SVG allowlist.
  - `patch-ops.schema.json` & `payload.schema.json`: 6-op incremental virtual tree wire protocol, `ComponentRef`, and `ClientMacroCapabilities`.
  - `state-limits.json`: Hardened realm and persistence bounds (8 KB / depth 8 / 128 keys, 50,000 step budget, 4 blocked Function constructors, 33 frozen built-ins).
  - `theme-tokens.schema.json`: Light and Dark design token contract.
  - `actions.schema.json`: Declarative & runtime `ActionEnvelope` contract with gesture gates and bounded fallback chains.
  - `sandbox-rpc.schema.json`: Host-to-sandbox JSON-RPC contract (`mount`, `updateGeneration`, `updateAsyncData`, `updateHostContext`, `dispatchCallback`, `unmount`).
- **`spec/fixtures/`** — 17 cross-language golden conformance fixtures shared across TypeScript and Swift test suites.
- **`packages/protocol/`** (`@intelligent-ui/protocol`) — Zero-dependency types, 35-primitive SSOT metadata, boundary validators, and `VirtualNodeStore`.
- **`packages/compiler/`** (`@intelligent-ui/compiler`) — Restricted MDX compiler, `defineComposite`, two-level AST guard with `(line, col)` diagnostics, streaming closer, hybrid macro negotiator, and prompt schema generator.
- **`packages/sandbox-runtime/`** (`@intelligent-ui/sandbox-runtime`) — Reactive signals, virtual tree reconciler, realm hardening, `updateHostContext` RPC, and single-file ES2020 bundle synced byte-for-byte to Swift resources.
- **`packages/web/`** (`@intelligent-ui/web`) — Framework-agnostic Web VNode/HTML5 renderer, spacing resolver, and `WebProgramSessionController` covering all 35 primitives.
- **`swift/`** — SwiftPM 3-layer native Apple platform package (`IntelligentUICore`, `IntelligentUISandbox`, `IntelligentUIComponents`) built with Swift 6 strict concurrency.
- **`examples/gallery/`** — Standalone macOS 14+ 3-pane Workbench & iOS 17+ showcase app (`IUIGallery`) covering all 35 primitives, 73 presets, and 20 end-to-end scenarios.
- **`docs/`** — Focused architecture reference, integration guide, and DIL research study.

---

## Quick Start (Server Compiler + Host Macros)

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
    allowClientUpgrade: true,
    description: "Compact KPI summary card",
    props: {
      title: { type: "string", required: true, description: "Metric title" },
      value: { type: "string", required: true, description: "Formatted value" },
      delta: { type: "string", description: "Optional period-over-period change" },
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

// 1. Generate compact system-prompt schema (automatically hides macro-only layout props)
const systemPrompt = generateSystemPromptSchema({ registeredComposites: hostMacros });

// 2. Compile assistant Restricted MDX (pass optional clientCapabilities for prebundle/hash-cache hits)
const { payload } = compileMdx(
  `
## Quarterly Overview

> Figures reflect finalized Q3 reporting.

<MetricCard title="Active Teams" value="1,284" delta="+14%" />
`,
  {
    programId: "overview-1",
    fallbackMarkdown: "Active Teams: 1,284 (+14%)",
    composites: hostMacros,
    autoGenerateFallbackMarkdown: true,
  }
);
```

---

## iOS / SwiftUI Integration

Add the Swift package (`Package.swift`) and render any compiled `UIProgramPayload` using `ProgramSessionController` + `IntelligentUISurfaceView`:

```swift
import SwiftUI
import IntelligentUICore
import IntelligentUISandbox
import IntelligentUIComponents

struct GenerativeCardView: View {
    @Environment(\.colorScheme) private var colorScheme
    let payload: UIProgramPayload
    let macroStore: ClientMacroStore?
    let onAction: @Sendable (ActionEnvelope) -> Void

    @State private var controller: ProgramSessionController
    @State private var store = VirtualNodeStore()

    init(
        payload: UIProgramPayload,
        macroStore: ClientMacroStore? = nil,
        onAction: @escaping @Sendable (ActionEnvelope) -> Void
    ) {
        self.payload = payload
        self.macroStore = macroStore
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
                theme: .standard, // Adaptive WCAG AA light & dark palettes
                strings: .default, // Built-in `.chinese` (default), `.english`, or custom override
                imageLoader: DefaultIntelligentUIImageLoader.shared,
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

- **Adaptive Theming**: `IntelligentUITheme.standard` resolves `ThemeTokens.light` / `ThemeTokens.dark` automatically from SwiftUI `@Environment(\.colorScheme)` with `@ScaledMetric` Dynamic Type scaling.
- **Localization**: `IntelligentUIStrings.default` (`.chinese`), `.english`, or custom host overrides on `IntelligentUIRenderConfig.strings`.
- **Hybrid Macro Resolution (`ClientMacroStore`)**: Register pre-bundled macros (`registerPrebundled`), advertise `ClientMacroCapabilities` to the server, resolve `client-latest` / `exact-hash` hits with zero network latency, and SHA-256-verify remote macro fetches with disk caching.
- **Authenticated Media Loading**: Inject a custom `IntelligentUIImageLoader` on `IntelligentUIRenderConfig` for auth headers, cookies, or custom caches.
- **Action Dispatch**: Declarative and runtime `ActionEnvelope`s (`open_url`, `open_citation`, `continue_conversation`, or custom host actions) flow through `config.onAction`.

---

## Interactive Gallery Workbench & Standalone Review

A standalone, zero-business-dependency SwiftUI Workbench (**`IUIGallery`**) lives under `examples/gallery/` for both **macOS 14+** (3-pane desktop studio) and **iOS 17+**. It covers all **35 canonical primitives** individually (`Primitives · 35`, 73 curated presets), **20 end-to-end scenarios** (`Scenes · 20`), and live **Design Tokens & Architecture Specs** (`Design Spec`).

### Launch the macOS 3-Pane Desktop Workbench

```bash
npm run gallery
```

This builds the embedded pure-ES2020 JavaScriptCore compiler bundle (`compiler-bundle.js`) and Schema v2 catalog (`gallery-catalog.json`), then launches the native macOS 3-pane SwiftUI workbench:

- **Left Sidebar**: switch between `Scenes (20)`, `Primitives (35)` (grouped into Layout, Content & Media, Interactive & Forms, and Extended Primitives), and `Design Spec` (Light/Dark tokens, type scale, radii, auto-spacing, and two-level `macroOnly` visibility).
- **Center Stage**: live interactive `IntelligentUISurfaceView` preview with selectable viewport widths (`320 / 390 / 430 / 600 pt` / Adaptive), Light & Dark appearance (`updateHostContext`), EN/ZH localization, preset switcher, `#18` v1 → v2 `ClientMacroStore` toggle, and progressive streaming playback (`▶ Play` at `0.5× / 1× / 2×`).
- **Right Inspector**: collapsible usage docs & prop/enum/`Macro-Only` badges, live editable MDX editor with `⌘↩` in-process JavaScriptCore recompilation (~10 ms, zero Node.js runtime dependency), pinpoint `(line, col)` diagnostics, Payload inspector, and live `ActionEnvelope` event log.

### Open in Xcode (macOS & iOS Targets)

```bash
open examples/gallery/IUIGallery.xcodeproj
# Select IUIGallery (macOS) or IUIGalleryiOS (iOS Simulator) and press ⌘R
```

### Export Light & Dark Visual Review Gallery

```bash
# Rebuild the embedded JSC compiler bundle & Schema v2 catalog (verifies 35/35 coverage)
npm run gallery:build

# Capture all Light & Dark iOS Simulator snapshots and generate a standalone review page
npm run gallery:export
open examples/gallery/.output/gallery.html
```

---

## Verification & Architecture Gates

All cross-layer invariants—import boundaries, 35-primitive tag/prop/enum/macro-only sync across spec/TS/Swift, byte-exact runtime SHA-256 parity, zero product leakage, localization hygiene, file length budgets, TypeScript unit & conformance suites, and SwiftPM tests—are verified by a single command:

```bash
node scripts/verify.mjs
```

## License

[MIT](./LICENSE)
