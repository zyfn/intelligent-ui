# Architecture

`intelligent-ui` is a cross-platform declarative generative UI infrastructure built around **two layers**:

1. **Built-in Primitives (`28 Core + 4 Extended = 32`)**: domain-agnostic native primitives with renderer-owned contextual spacing, adaptive Light & Dark tokens, zero WebViews, and zero client-side business logic or AST heuristics.
2. **Host Components (`defineComponent`)**: vertical domain components (product cards, transit tickets, weather views, timelines, follow-up suggestions, interactive calculators) authored once on the server as real `.jsx` compositions over the 32 primitives—compiled into deduplicated `UIProgramPayload.definitions` alongside the flat step-guarded ES2020 `code` so clients only ever receive pure native primitives via incremental Tree Diff.

---

## 1. End-to-End Pipeline

```text
Assistant Restricted MDX (Markdown + 32 Primitives + Host Components)
        │
        ▼  @intelligent-ui/compiler (`createUISession` / `compileMdx`)
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 1. Code-fence-aware streaming closure & CommonMark/GFM AST fusion   │
  │ 2. Two-level AST guard:                                             │
  │    • LLM MDX (allowInternalProps: false) -> hides internal props    │
  │      and blocks raw `open_url` / map marker URL fabrication         │
  │    • Host components (allowInternalProps: true) -> full surface     │
  │ 3. Component compilation (topological AST validation & definitions) │
  │ 4. Deterministic step-budget instrumentation (50,000 steps / turn)  │
  │ 5. Single flat UIProgramPayload (zero static/interactive branching) │
  └─────────────────────────────────────────────────────────────────────┘
        │  UIProgramPayload (JSON: version, programId, generation, code, definitions?, ...)
        ▼
  ┌────────────────────────────────┐  Incremental 6-Op  ┌───────────────────────────────┐
  │ Client Singleton Sandbox       │ ──── Tree Diff ──► │ Native Primitive Renderer     │
  │ • Pre-warmed hardened ES2020   │                    │ • IntelligentUIComponents     │
  │ • updateGeneration diffing     │ ◄── callbacks ──── │ • @intelligent-ui/web         │
  │ • Zero client component store  │                    │ • 32 pure native primitives   │
  └────────────────────────────────┘                    └───────────────────────────────┘
```

### Strict 3-Layer Client Separation (+ Thin `IntelligentUI` Facade)

Every client target enforces identical compile-time import boundaries (verified by `scripts/check-architecture.mjs`), with a thin top-level SwiftPM umbrella target (`IntelligentUI`) offering a 1-line `IntelligentUIView(payload:onAction:)` for turnkey app integration:

| Layer | SwiftPM Target | Web Module | Responsibility & Boundary |
| --- | --- | --- | --- |
| **Core** | `IntelligentUICore` | `packages/web/src/core` | Pure data layer: flat `UIProgramPayload`, 32-primitive SSOT metadata, 6-op `VirtualNodeStore`, `ProgramStateValidator`, `ThemeTokens`, `AutoSpacingResolver`, `ActionValidator`, `MediaUrlPolicy`, and live Markdown `copySemantics`. **Zero UI framework or JS engine imports.** |
| **Sandbox** | `IntelligentUISandbox` | `packages/web/src/sandbox` | Singleton isolated JS runtime (`sandbox-runtime.js`), `ProgramSessionController`, watchdog timeout recycling, and `updateHostContext`. **Depends only on Core; zero UI imports.** |
| **Components** | `IntelligentUIComponents` | `packages/web/src/components` | Platform-native views for all 32 primitives, `OptimisticControlState`, `IntelligentUITheme`, `IntelligentUIStrings`, and `IntelligentUISurfaceView`. **Depends only on Core; zero JS engine imports.** |
| **Facade (Apple)** | `IntelligentUI` | — | Thin SwiftUI umbrella re-exporting Core + Sandbox + Components and exposing 1-line `IntelligentUIView(payload:onAction:)`. |

---

## 2. Built-in Primitives (32 Pure Native Primitives)

The complete contract lives in `spec/schema/primitives.schema.json` and is mechanically synchronized across TypeScript (`packages/protocol/src/primitives.ts`), Swift Core (`PrimitiveRegistry.swift`), and Swift Components (`PrimitiveRenderer.swift`).

| Tier | Category | Count | Canonical Tags |
| --- | --- | :---: | --- |
| **Core** | Layout | 11 | `row`, `col`, `stack`, `stack-item`, `spacer`, `card`, `grid`, `carousel`, `table`, `divider`, `message-break` |
| **Core** | Typography | 4 | `title`, `text`, `badge`, `markdown` |
| **Core** | Interactive | 10 | `button`, `pressable`, `input`, `textarea`, `checkbox`, `radio-group`, `segmented-control`, `select`, `slider`, `date-picker` |
| **Core** | Media | 3 | `image`, `icon`, `loading` |
| **Extended** | Visualization | 4 | `chart`, `map`, `svg`, `math` (100% pure native; zero WebViews) |

### Why `markdown` Exists as a Runtime Primitive Alongside Restricted MDX

Restricted MDX is the **compile-time authoring format**, whereas `markdown` is a **runtime virtual-tree target primitive**. Keeping `markdown` in the 32-primitive set solves three concrete architectural problems cleanly:

1. **Zero-redundancy inline & prose consolidation**: Rather than shipping 10+ separate primitives for inline and prose formatting (`bold`, `italic`, `underline`, `strikethrough`, `code`, `blockquote`, `list`, `list-item`, `link`, `text-only-markdown`), the MDX preprocessor fuses CommonMark/GFM prose—including headings, bullet/ordered lists, standard `>` blockquotes, links, clickable `[1] [2]` citation badges, inline code, and fenced code blocks—into native `markdown` virtual nodes.
2. **Dynamic runtime strings inside interactive programs**: A reactive program or host component can render dynamic Markdown strings coming from `componentResults` or derived React state (`<Markdown>{summary}</Markdown>`) without re-invoking the server MDX compiler.
3. **Nested rich copy inside structured containers**: Cards and tab panels can host rich formatted copy while preserving native text selection, links, citations, and live `exportMarkdown()` copy semantics.

---

## 3. Two-Level Compiler Visibility (LLM-Strict, Host-Component Open)

Exposing raw spacing (`gap`, `padding`, `margin`, `width`, `height`, `fontSize`, `style`, `className`) to language models produces inconsistent layouts. Those 15 props are globally forbidden (`FORBIDDEN_PROPS`).

At the same time, host engineers writing audited host components need a small set of orthogonal layout props to craft dense domain cards (such as leading-thumbnail product cards, dashed multi-leg transit tracks, scrollable weather strips, and hairline follow-up rows). `intelligent-ui` solves this with **two-level compiler visibility**:

| Primitive | Internal Surface | Purpose Inside Host Components |
| --- | --- | --- |
| `<Row>` | `grow`, `scrollable`, `gap`, `padding`, `border` | Flexible expansion, horizontal scrollable strips, semantic scale spacing/padding & hairline border |
| `<Col>` | `grow`, `gap`, `padding`, `border` | Flexible expansion, semantic scale spacing/padding & hairline border |
| `<Icon>` | `size` (`xs\|sm\|md\|lg`) | Exact optical indicator sizing (`6pt`, `12pt`, `16pt`, `22pt`) |
| `<Image>` | `size` (`thumb\|sm\|md\|lg\|full`) | Leading thumbnails (`104×156` portrait / `88×88` square) & constrained widths |
| `<Loading>` | `aspectRatio`, `lines` | CLS-safe skeleton media ratio & line count in component `pending` states |

- **Assistant MDX (`allowInternalProps: false`)**: `generateSystemPromptSchema()` automatically hides `internalProps` and `internalEnumValues`, and `ast-guard.ts` rejects them with `INTERNAL_PROP_DISALLOWED` (or strips them gracefully when `stripDisallowedProps: true`).
- **Host components (`defineComponent`, `allowInternalProps: true`)**: validated with pinpoint `Component "<Name>": ... (line X, col Y)` diagnostics, unlocking the internal surface while continuing to enforce the 32-primitive allowlist, enum values, and security boundaries. Internal helper components (`internal: true`) are hidden from LLM prompts and callable only by other host components.

---

## 4. Wire Protocol, Single-Path Execution & Streaming Recovery

### 6-Op Incremental Virtual Tree (`PatchOp`)

All updates between the sandbox reconciler and the native UI layer flow through 6 compact operations defined in `spec/schema/patch-ops.schema.json`:

| Op | Tuple | Semantics |
| :-: | --- | --- |
| `1` | `[1, nodeId, tag]` | Create element node |
| `2` | `[2, nodeId, text]` | Create text leaf node |
| `3` | `[3, nodeId]` | Destroy node and subtree |
| `4` | `[4, nodeId, parentId, index]` | Insert or move node (`parentId = 0` is root) |
| `5` | `[5, nodeId, propName, value]` | Set or delete prop (`{ "$cb": id }` binds a sandbox callback) |
| `6` | `[6, nodeId, text]` | Update existing text leaf in place |

### Single Straight Execution Path (Zero Mode Branching)

- Every compiled `UIProgramPayload` is flat (`{ version: 1, programId, generation, code, definitions?, componentResults?, requiredPrimitives?, fallbackMarkdown }`)—zero `body.mode` branching between stateless cards and interactive programs.
- Every frame executes in the client's pre-warmed singleton sandbox (~0.5–1 ms per render in Apple `JavaScriptCore`). Because every streaming frame calls `updateGeneration` against the live virtual tree, the reconciler **always** emits minimal incremental Tree Diff `PatchOp[]`—eliminating `store.reset()`, full-tree re-mounts, and UI flicker.

### Streaming & Stale-While-Error Resilience

- **Code-fence-aware streaming closer**: `closeStreamingMdx()` tracks triple-backtick code fences, JSX tag stacks, and string/expression delimiters so incomplete streaming chunks compile cleanly without truncating valid markdown blocks.
- **Monotonic generations**: `VirtualNodeStore` rejects out-of-order payloads with `generation < currentGeneration`.
- **Named React state persistence (flat `programState`)**: Top-level `const [x, setX] = useState(init)` declarations compile to `useState(init, { key: "x" })` backed by `React.useSyncExternalStore` over a flat `programState` dictionary (`{ x: ... }`), while `<ProgramRoot key={hookSignature} />` prevents React hook-order errors when streaming inserts or reorders hooks without losing persisted state.
- **Precision node error isolation (`__iui.safe`)**: Dynamic LLM expressions and elements are wrapped with `__iui.safe(() => expr, fallback)` so a single faulty formula degrades only that node instead of blanking the whole surface, while fatal sandbox errors (`STEP_LIMIT_EXCEEDED`, `EFFECT_LOOP_EXCEEDED`, `STATE_*`, security blocks) still abort immediately.
- **Stale-While-Error**: Transient streaming compile/runtime errors preserve the last valid rendered tree; full `fallbackMarkdown` degradation triggers only when no valid tree exists or a fatal capability/budget/timeout error occurs.

---

## 5. Hardened Sandbox & Security Boundaries

All safety bounds are codified in `spec/schema/state-limits.json`, `spec/schema/actions.schema.json`, and `spec/schema/sandbox-rpc.schema.json`:

1. **Byte-Exact Shared Runtime**: `packages/sandbox-runtime/dist/sandbox-runtime.js` is bundled once as pure ES2020 and verified byte-for-byte via SHA-256 against `swift/Sources/IntelligentUISandbox/Resources/sandbox-runtime.js`.
2. **Realm Hardening + 55-Intrinsic Whitelist Scope + Browser Isolation**: Before any untrusted code runs, the runtime blocks all **4** dynamic function constructors (`Function`, `AsyncFunction`, `GeneratorFunction`, `AsyncGeneratorFunction`), blocks `eval`, freezes all **33** built-in constructors and prototypes, and executes programs/definitions inside a read-only 55-intrinsic ES whitelist `Proxy` + `with (__scope)` wrapper so any unauthorized global (`fetch`, `XMLHttpRequest`, `WebSocket`, `window`, `document`, `navigator`, `localStorage`, `process`, etc.) throws immediately. On Web, `IframeSandboxHost` adds opaque-origin `sandbox="allow-scripts"` (without `allow-same-origin`) + strict CSP (`default-src 'none'`) + `MessageChannel` isolation.
3. **Strict Runtime Prop Allowlist**: `sanitizeAndHydrateJsx` enforces per-primitive allowlists (`allowedProps` for host components, `allowedProps - internalProps` for LLM code, `SVG_ALLOWED_ATTRS` for SVG children) and strips all unknown props before nodes enter the virtual tree.
4. **Deterministic Step Budget + Per-Owner Quarantine + Background-Aware Watchdog**: Because Apple `JavaScriptCore` exposes no public API to safely terminate synchronous infinite loops on a thread, the compiler instruments every loop and function entry with `__budget(50000);` (`STEP_LIMIT_EXCEEDED`). As defense in depth, `JavaScriptCoreSandbox`, `WebWorkerSandboxHost`, and `IframeSandboxHost` enforce background/visibility-aware watchdogs that pause when hidden and recycle stalled workers cleanly, while `ProgramSessionController` / `WebProgramSessionController` permanently quarantine timed-out sessions so healthy cards stay unaffected.
5. **Bounded State Persistence + Key Collision Disambiguation**: Program state snapshots are strictly bounded to **<= 8,192 UTF-8 bytes**, **depth <= 8**, **<= 128 total entries** (counting both object keys and array elements), plain objects (`Object.prototype` or `null`) and dense plain arrays only (via `Reflect.ownKeys`, rejecting accessors, Symbol keys, sparse/expando arrays, `NaN`/`Infinity`, and lone UTF-16 surrogates), with automatic duplicate `{ key }` disambiguation (`key`, `key:2`, ...) and 32-context LRU eviction.
6. **Action & Media Hygiene**:
   - `ActionValidator` and runtime guards reject cyclic or overly deep (`> 8`) `fallbackAction` chains, block non-privileged-to-privileged fallback escalation (`ACTION_PRIVILEGE_ESCALATION`), and enforce a **single-use** user-gesture capability token on sensitive actions (`open_url`, `share`), paired with `WebInteractionCapabilityGate` (`isTrusted` + `userActivation` + visibility revocation) on Web.
   - `MediaUrlPolicy` blocks untrusted external media egress (`http`/`https` pixel exfiltration) unless explicitly permitted by the host.
   - `SvgPrimitiveView` renders only 8 whitelisted geometry tags natively on Canvas (zero WebViews anywhere in the renderer).

---

## 6. Server-Side Component Compilation (Zero Client Releases)

Every host component is registered on the server via `defineComponent(...)`, topologically validated under `allowInternalProps: true`, and shipped as deduplicated `UIProgramPayload.definitions` (cached by `(name, source)` inside the client sandbox across streaming frames):

- **Zero client component store**: clients never download or version domain component registries.
- **Zero App Store releases**: updating `ProductCard`, `TransportCard`, `WeatherCard`, or any host component on the server immediately changes the layout across all iOS, macOS, and Web clients.
- **100% incremental streaming**: component outputs diff node-by-node across streaming generations inside the singleton sandbox, emitting only minimal 6-op `PatchOp[]` mutations over the 32 native primitives.

---

## 7. Visual Design System & Spacing Scale

### Renderer-Owned 5-Step Spacing Scale (`ThemeTokens.spacing`)

All vertical, horizontal, card inset, and typography line spacing is governed deterministically by `ThemeTokens.spacing` (`AutoSpacingTokens` / `WebSpacingTokens` + `AutoSpacingResolver`) on a **5-step linear spacing scale** (`xs / sm / md / lg / xl`, standard `4 / 8 / 12 / 16 / 24pt`):

- **`xs` (`4pt`)**: Tight intra-group spacing (metadata rows, icon tracks, consecutive text lines).
- **`sm` (`8pt`)**: Compact inline spacing, heading-to-body gap, button-to-button gap, grid media-to-text gap.
- **`md` (`12pt`)**: Default vertical stack spacing, list items, soft card inset.
- **`lg` (`16pt`)**: Paragraph breathing, divider margins, default card padding, media-to-content spacing.
- **`xl` (`24pt`)**: Section separation before headings and around top-level `card`, `table`, `chart`, `map`, and `carousel` blocks.
- **Typography line spacing**: `bodyLineSpacing` (`6pt`, driving both Markdown body copy and `<Text variant="body">` — `1.6×` on Web) and `captionLineSpacing` (`4pt`).
- **Built-in density presets**: `.compact`, `.standard` (default), and `.relaxed` — switchable host-wide with `IntelligentUITheme.standard.withSpacing(.relaxed)` (or `withWebSpacing(DEFAULT_WEB_THEME_TOKENS, RELAXED_WEB_SPACING)` on Web).

### `<Card>` Usage Discipline

- **Unboxed canvas by default**: Conversational prose, headings, Markdown, standalone tables, charts, maps, SVG diagrams, LaTeX math, and standalone form controls render directly in `<Col>` / `<Row>` with **no outer `<Card>`**.
- **Use `<Card>` strictly for**:
  1. **Discrete entity objects**: product cards, transit tickets, weather/timeline cards, promo items, and peer items inside `<Carousel>` or `<Grid>`.
  2. **Bounded interactive programs**: strictly **one** outer `<Card variant="default">` around a self-contained multi-control program (such as a pricing or capacity calculator).
  3. **Recessed `Card variant="soft"`**: quiet secondary groupings such as KPI metric tiles, switched tab panel bodies, or subtle callouts.

### Adaptive Theming, Localization, Optimistic Controls & Node Resilience

- **Adaptive Tokens (`ThemeTokens`)**: Built-in monochrome-first `ThemeTokens.light` and `ThemeTokens.dark` paired with semantic status tones (`info`, `success`, `warning`, `danger`, `discovery`) and `@ScaledMetric` Dynamic Type support.
- **Live Host Context (`updateHostContext`)**: Host theme, breakpoint, and locale updates propagate into `useHostContext()` (`theme`, `breakpoint`, `locale`) via React Context **without resetting live user state** (skipping unchanged updates via shallow comparison).
- **Localization (`IntelligentUIStrings`)**: Single localization source of truth with built-in `.chinese` (default), `.english`, and full host override support.
- **Optimistic Controls**: Swift (`OptimisticControlState`) and Web (`WebControlEventStore`) apply local edits immediately and gate async sandbox echoes (`hasPendingEvent`) to eliminate slider snap-back and cursor jumps.
- **Per-Node Resilience & Prewarming**: Web host rendering isolates single-node failures via `createNodeErrorBoundary` + `NodeFailureTracker`, and both `JavaScriptCoreSandbox` and Web sandbox hosts expose `prewarm()` plus queue tail coalescing for high-frequency streaming.
