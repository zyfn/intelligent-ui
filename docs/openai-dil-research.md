# Declarative Interface Language (DIL): Architectural Study & Alignment

This document distills our architectural study of OpenAI's Declarative Interface Language (`model_dil_v2`) as observed in production desktop Web/Electron assets and Valdi mobile bridge registries, and transparently compares how `intelligent-ui` aligns 1:1 with those engineering principles (single straight sandbox pipeline, 100% incremental Tree Diff, pure server-side macro compilation) while eliminating legacy debt.

---

## 1. Core Architectural Insights

Three design decisions make the two-tier DIL architecture uniquely effective for generative UI across Web, macOS, iOS, and Android:

1. **One server-compiled wire format; thin native platform mapping at the leaf**: Every platform consumes the same compiled program payload (`code`, `constants`, `requiredComponents`, `fallbackMarkdown`, and three-state `componentResults` envelopes). Platform differences live strictly at the final primitive registry layer (`elementsMap`), mapping declarative virtual nodes to React DOM on Web and native UIKit/SwiftUI/Android views on mobile.
2. **Zero per-message WebViews / iframes via singleton hidden sandbox + compact tree diff**: Whether a thread holds 5 or 200 interactive cards, the host never spawns a WebView or iframe per message. One pre-warmed isolated JS runtime multiplexes contexts by `contextId`, executes reconciler + signal updates off-DOM, and emits minimal tree mutation ops back to the host.
3. **Two-tier component split breaks the app-release bottleneck**: Clients ship a small, stable set of domain-agnostic Tier-1 primitives, while hundreds of domain-specific Tier-2 components (flights, products, calculators, sports, ledgers, follow-ups) are authored once as JSX compositions over Tier-1 primitives—deployable without rewriting native views across platforms.

---

## 2. Six-Layer Runtime Topology

```text
Layer 1: Server (Single Source of Truth)
  LLM Restricted MDX -> Streaming Compiler + Async Tool Envelopes -> Unified Payload
        │
        ▼
Layer 2: Client Singleton Sandbox (Zero Visible WebViews)
  Web: Hidden cross-origin Worker / hardened Realm  |  Apple: Singleton JavaScriptCore Queue
        │
        ▼
Layer 3: In-Sandbox Reactive Kernel
  Runtime Hooks + Named Signal Module (`mdx-signals`, <= 8KB) + Tier-2 Macro Expansion + Reconciler
        │
        ▼
Layer 4: Compact Virtual-Tree Patch Protocol
  OpenAI DIL: `qS01` 8 binary opcodes + 13 value tags (incl. Callback IDs)
  intelligent-ui: 6 flat PatchOp tuples + `{ "$cb": id }` callback handles (versioned wire protocol)
        │
        ▼
Layer 5: Host Virtual-Tree Replayer & Capability Negotiation
  Monotonic generation guard + Stale-While-Error tree retention + 33-primitive registry
        │
        ▼
Layer 6: Platform-Native Views (Sole Platform-Specific Layer)
  SwiftUI / MapKit / Swift Charts / Canvas SVG / Native LaTeX  |  Web VNode/DOM  (Zero WebViews)
```

### Five-Stage Lifecycle

1. **Stage 0 — Prewarm (Once per process)**: Initialize the singleton sandbox realm, block dynamic function constructors, freeze built-in prototypes, and register the host primitive vocabulary.
2. **Stage 1 — Streaming First Paint**: Compile partial MDX with code-fence-aware auto-closure; increment monotonic `generation`; mount skeleton placeholders (`loading`) while async tool envelopes are `pending`.
3. **Stage 2 — Async Data Hydration (Zero Recompilation)**: Deliver `resolved` or `failed` `componentResults` envelopes directly into the live sandbox context; reconciler emits minimal diff ops replacing loading placeholders with populated cards in place.
4. **Stage 3 — Local Millisecond Interaction**: User drags a slider or switches tabs; host applies optimistic local state immediately (`OptimisticControlState`), dispatches `callbackId` + pure values into the sandbox, applies the minimal patch delta, and persists the bounded `mdx-signals` snapshot (`<= 8 KB`).
5. **Stage 4 — Deterministic Circuit Breaking & Fallback**: Capability mismatches (`requiredPrimitives`), step-budget overruns (`50,000` steps), or watchdog timeouts degrade deterministically to `fallbackMarkdown` without blank frames or leaked threads.

---

## 3. Primitive Accounting: 78 Web + 98 Valdi → 33 Zero-Redundancy Pure Native Primitives

Production ecosystems accumulate historical aliases across protocol versions. Reconciling both registries reveals a remarkably small zero-loss core:

| Registry Scope | Exact Count | Composition |
| --- | :---: | --- |
| **Minimal safe read-only core** | **30** | Minimal non-interactive/form subset permitted in untrusted read-only previews (`badge`, `box`, `button`, `card`, `checkbox`, `col`, `divider`, `grid`, `icon`, `pressable`, `radio-group`, `row`, `segmented-control`, `select`, `spacer`, `stack`, `stack-item`, `svg`, `text`, `title`, plus inline formatting tags) |
| **Modern Web `model_dil_v2` union** | **78** | 75 default primitives (`ne`) plus 3 chat extensions (`recording-waveform`, `swipe-stack`, `text-only-markdown`), with `html-view` and `read-only-html-view` stripped by default |
| **Mobile Valdi semantic table (`tj`)** | **98** | Includes ~26 legacy v1 / compatibility entries: v1 declarative control-flow tags (`Each`, `Scope`, `Show`, `Show.Else`, `RunInterval`), hardcoded vertical widgets (`WeatherWidget*`, `StockChart`, `FootballLocationIndicator`, `__chatgptClientDefinedWidget`), and older container aliases (`Basic`, `Response`, `Box`, `ListView`, `CardCarousel`) |
| **`intelligent-ui` Tier-1 SSOT** | **33** | **28 Core + 5 Extended** (`chart`, `map`, `svg`, `math`, `timeline`) — zero legacy control-flow tags, zero hardcoded business widgets, zero WebViews, zero desktop-only popovers, zero duplicate formatting aliases |

### Zero-Loss Consolidation Breakdown (28 Core + 5 Pure Native Extended = 33)

| Disposition | Count | Examples & Rationale |
| --- | :---: | --- |
| **1:1 Core Primitives** | **28** | `row`, `col`, `stack`, `stack-item`, `spacer`, `card`, `grid`, `carousel`, `table`, `divider`, `message-break`, `title`, `text`, `badge`, `markdown`, `button`, `pressable`, `input`, `textarea`, `checkbox`, `radio-group`, `tabs` (aligned with `segmented-control`), `select`, `slider`, `date-picker`, `image`, `icon`, `loading` |
| **Pure Native Extended Primitives** | **5** | `chart` (unifies 5 chart tags into `data + xAxis + series[].type`), `map`, `svg`, `math`, `timeline` (100% native SwiftUI / Web; zero WebViews) |
| **Losslessly Folded Aliases** | **24** | `box` -> `col`/`row`; `caption`/`label`/`bold`/`italic`/`underline`/`strikethrough`/`code`/`blockquote`/`list`/`list-item`/`text-only-markdown` -> `text` + **`markdown`**; `table-section`/`table-row`/`table-cell` -> data-prop `table`; `radio` -> `radio-group.options`; `loading-block`/`loading-indicator`/`shimmer-text` -> `loading(variant)`; `search-image` -> `image` |
| **Intentionally Omitted (WebViews / Vertical / Desktop Overlays)** | **25** | Embedded WebViews (`html-view`, `read-only-html-view`), desktop hover overlays (`popover*`, `tooltip`), and platform-private or vertical widgets (`youtube`, `recording-waveform`, `flashcard-flip`, `swipe-stack`, `celebration`, `lottie`, `animate*`, `bento`, `flow*`, `form`, `chip-input`, `link`, `favicon`, `citation-pill`) — either handled by native `markdown` / host actions or composed in Tier 2 |

### Why `markdown` Remains a Core Runtime Primitive Alongside MDX

Even though models author Restricted MDX at compile time, retaining `markdown` as one of the 33 runtime primitives is directly what enables consolidating 10+ inline/prose tags (`bold`, `italic`, `code`, `blockquote`, `list`, `link`, etc.) without loss:

- The compiler preprocessor lowers interleaved CommonMark/GFM prose into `markdown` virtual nodes so native renderers preserve text selection, standard `>` blockquotes, inline code, links, and non-breaking `[1] [2]` citation pills.
- Interactive widgets and Tier-2 macros can render dynamic Markdown strings coming from `componentResults`, `constants`, or computed signals without invoking a compiler on the client.

---

## 4. Eleven Production Defense Invariants (L1–L11)

Every production runtime defense observed in real-world DIL deployments is implemented as a first-class invariant and verified by automated cross-language conformance fixtures (`spec/fixtures/01`–`17`):

| ID | Failure Mode Addressed | Implementation in `intelligent-ui` |
| :-: | --- | --- |
| **L1** | Semantic collision between wrapping chip rows and masonry grid (`flow`) | Removed `flow`; wrapping tag flows standardize on `<Row wrap="wrap">`. |
| **L2** | Multi-corner overlays impossible with a single stack alignment | Full `<Stack>` + `<StackItem placement="..." decorative={...}>` 9-point overlay anchors hugging base media cleanly without greedy height expansion. |
| **L3** | Dedicated multiline text inputs & explicit disclosure state | Dedicated `<Textarea>` primitive and signal-driven disclosure via `<Tabs>` / `<Button>`. |
| **L4** | Prop naming & data-shape drift across renderers | Machine-verified prop & enum parity (`color`, `variant`, `lineThrough`, `grid.columns`, `table.columns+rows`, `chart.data+xAxis+series[].type`, `math.value+block`) across `spec/schema/`, TypeScript, and Swift. |
| **L5** | Async sandbox slider snap-back & typing cursor jumps | All interactive inputs use local `OptimisticControlState` gating async sandbox echoes with pure-value `onChange` callbacks. |
| **L6** | Streaming signal additions shifting hook indices / premature `effect()` firing | Named-key `mdx-signals` dictionary, re-entrancy `syncing` guard, and `ready` gate deferring `effect()` until state restoration completes. |
| **L7** | Single-frame flicker to raw Markdown on transient streaming errors | Stale-While-Error retains the last valid virtual tree during transient errors; full `fallbackMarkdown` triggers only on fatal errors or empty initial trees. |
| **L8** | Synchronous infinite loops hanging `JavaScriptCore` + Function constructor escapes | Deterministic AST step-budget instrumentation (`++__budget.steps > 50000`), watchdog VM recycling, all **4** dynamic function constructors blocked, and all **33** built-ins frozen. |
| **L9** | Cyclic `fallbackAction`, silent effect-triggered redirects, external image pixel tracking | `ActionValidator` cycle/depth (`<= 8`) checks + `isUserInteraction` gesture gate on sensitive actions + host-configurable `MediaUrlPolicy`. |
| **L10** | Lone UTF-16 surrogates crashing bridges, getter injection, SVG DOM XSS | `ProgramStateValidator` rejects lone surrogates, accessor getters/setters, non-finite numbers, and payloads `> 8,192 B` / depth `> 8` / `> 128` keys; native Canvas SVG whitelist (8 geometry tags) + `<img data:image/svg+xml>` isolation on Web. |
| **L11** | Nested `Pressable` double-trigger, extreme image ratio cropping, stale copy text | Nested `Pressable` auto-downgrades to non-interactive; extreme aspect ratios (`> 3.0` or `< 0.33`) fall back to `contain` + `hideOnFailure`; every primitive declares `copySemantics` for live-state Markdown export. |

---

## 5. Layout Discipline: Renderer-Owned Auto-Spacing & Flat-First `<Card>`

### Auto-Spacing Matrix (4pt Base Unit)

Consistent generative UI depends on keeping raw CSS/spacing knobs out of model prompts and enforcing contextual sibling rhythm in the renderer:

| Context | Rule | Spacing |
| --- | --- | :---: |
| Vertical (`Col` / `Card`) | Default sibling gap | `8 pt` |
| Vertical | Before `Title` | `18 pt` |
| Vertical | `Title` → `Text` / `Title` → other | `8 pt` / `16 pt` |
| Vertical | Before `Text` / `Text` → `Text` | `12 pt` / `4 pt` |
| Vertical | Before `Button` / `Button` → `Button` | `12 pt` / `8 pt` |
| Vertical | After `Image` or `Map` (in `Grid` before typography) | `16 pt` (`8 pt`) |
| Vertical | Around `Divider` | `16 pt` |
| Horizontal (`Row`) | Default / control-to-control / ghost or icon-to-same / around `Divider` | `8 pt` / `6 pt` / `2 pt` / `12 pt` |
| Card Insets | `default` / `soft` / `clear` | `16 pt` / `12 pt` / `0 pt` |

### Flat-First `<Card>` Discipline

- **Flat response canvas by default**: Prose, headings, Markdown, standalone tables, charts, maps, SVG diagrams, LaTeX math, and standalone form controls render directly on the conversational surface in `<Col>` / `<Row>` with zero outer `<Card>`.
- **Use `<Card>` strictly for**:
  1. Discrete domain entities (product cards, transit tickets, weather/timeline cards, promo items, and peer cards in `<Carousel>` or `<Grid>`).
  2. A single outer `<Card variant="default">` framing a bounded multi-control interactive mini-app.
  3. Recessed `<Card variant="soft">` panels for secondary KPI tiles or switched tab bodies.

---

## 6. Side-by-Side Comparison: Production DIL vs. `intelligent-ui`

| Subsystem | Observed Production DIL | `intelligent-ui` |
| --- | --- | --- |
| **Tier-1 Vocabulary** | 75–78 Web primitives + 98 Valdi entries (incl. v1 legacy) | **28 Core + 5 Extended = 33** zero-legacy pure native primitives (0 WebViews), machine-synced across spec, TS, and Swift |
| **Tier-2 Macros** | 344 pre-bundled/lazy `.dil.tsx` app components | Open host-defined `defineComposite` macros with **two-level visibility** (`macroOnlyProps` hidden from LLM, open to host macros with `(line, col)` errors) |
| **Execution Pipeline** | Single unified pipeline: every payload executes in pre-warmed sandbox worker and diffs into `PatchOp[]` | **1:1 aligned**: single flat `UIProgramPayload` (`code`, `constants`, `componentResults`, `requiredPrimitives`, `fallbackMarkdown`) executed in pre-warmed singleton sandbox for **100% incremental Tree Diff** on every streaming generation (zero `static`/`interactive` mode split) |
| **Macro Distribution** | Local app chunks or server code | **100% server-side compilation**: every macro inlines cleanly into the unified payload — zero client macro store, zero App Store releases |
| **Sandbox Hardening** | Cross-origin Worker / `hardenRealm` + 10s watchdog | Same 4 blocked function constructors + 33 frozen built-ins + watchdog VM recycling **plus deterministic 50,000-step AST instrumentation** for safe Apple `JavaScriptCore` termination |
| **Wire Protocol** | `qS01` 8 binary opcodes + 13 value tags | 6 flat JSON `PatchOp` tuples + `{ "$cb": id }` (versioned envelope ready for binary encoding when needed) |
| **Spacing & Aesthetics** | `auto-spacing` + exposed layout props | Strictly renderer-owned `auto-spacing` (`FORBIDDEN_PROPS` blocks raw `gap`/`padding`/`fontSize`/`style`), monochrome-first adaptive WCAG AA tokens, flat-first `<Card>` discipline |
