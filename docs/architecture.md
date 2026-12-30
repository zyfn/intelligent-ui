# Architecture

`intelligent-ui` is a cross-platform declarative generative UI infrastructure built around a **strict two-tier component model**:

1. **Tier 1 — 33 Pure Native Semantic Primitives (`28 Core + 5 Extended`)**: domain-agnostic native primitives with renderer-owned contextual spacing, adaptive Light & Dark tokens, zero WebViews, and zero client-side business logic or AST heuristics.
2. **Tier 2 — Server-Compiled Host Components (`defineComponent`)**: vertical domain components (product cards, transit tickets, weather views, follow-up suggestions, interactive calculators) authored once on the server as real `.jsx` compositions over the 33 primitives—compiled into deduplicated `UIProgramPayload.definitions` alongside the flat step-guarded ES2020 `code` so clients only ever receive pure native primitives via incremental Tree Diff.

---

## 1. End-to-End Pipeline

```text
Assistant Restricted MDX (Markdown + 33 Primitives + Host Components)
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
  │ • Zero client component store  │                    │ • 33 pure native primitives   │
  └────────────────────────────────┘                    └───────────────────────────────┘
```

### Strict 3-Layer Client Separation (+ Thin `IntelligentUI` Facade)

Every client target enforces identical compile-time import boundaries (verified by `scripts/check-architecture.mjs`), with a thin top-level SwiftPM umbrella target (`IntelligentUI`) offering a 1-line `IntelligentUIView(payload:onAction:)` for turnkey app integration:

| Layer | SwiftPM Target | Web Module | Responsibility & Boundary |
| --- | --- | --- | --- |
| **Core** | `IntelligentUICore` | `packages/web/src/core` | Pure data layer: flat `UIProgramPayload`, 33-primitive SSOT metadata, 6-op `VirtualNodeStore`, `WidgetStateValidator`, `ThemeTokens`, `AutoSpacingResolver`, `ActionValidator`, `MediaUrlPolicy`, and live Markdown `copySemantics`. **Zero UI framework or JS engine imports.** |
| **Sandbox** | `IntelligentUISandbox` | `packages/web/src/sandbox` | Singleton isolated JS runtime (`sandbox-runtime.js`), `ProgramSessionController`, watchdog timeout recycling, and `updateHostContext`. **Depends only on Core; zero UI imports.** |
| **Components** | `IntelligentUIComponents` | `packages/web/src/components` | Platform-native views for all 33 primitives, `OptimisticControlState`, `IntelligentUITheme`, `IntelligentUIStrings`, and `IntelligentUISurfaceView`. **Depends only on Core; zero JS engine imports.** |
| **Facade (Apple)** | `IntelligentUI` | — | Thin SwiftUI umbrella re-exporting Core + Sandbox + Components and exposing 1-line `IntelligentUIView(payload:onAction:)`. |

---

## 2. Tier 1: The 33 Pure Native Semantic Primitives

The complete contract lives in `spec/schema/primitives.schema.json` and is mechanically synchronized across TypeScript (`packages/protocol/src/primitives.ts`), Swift Core (`PrimitiveRegistry.swift`), and Swift Components (`PrimitiveRenderer.swift`).

| Tier | Category | Count | Canonical Tags |
| --- | --- | :---: | --- |
| **Core** | Layout | 11 | `row`, `col`, `stack`, `stack-item`, `spacer`, `card`, `grid`, `carousel`, `table`, `divider`, `message-break` |
| **Core** | Typography | 4 | `title`, `text`, `badge`, `markdown` |
| **Core** | Interactive | 10 | `button`, `pressable`, `input`, `textarea`, `checkbox`, `radio-group`, `tabs`, `select`, `slider`, `date-picker` |
| **Core** | Media | 3 | `image`, `icon`, `loading` |
| **Extended** | Visualization & Structure | 5 | `chart`, `map`, `svg`, `math`, `timeline` (100% pure native; zero WebViews) |

### Why `markdown` Exists as a Runtime Primitive Alongside Restricted MDX

Restricted MDX is the **compile-time authoring format**, whereas `markdown` is a **runtime virtual-tree target primitive**. Keeping `markdown` in the 33-primitive set solves three concrete architectural problems cleanly:

1. **Zero-redundancy inline & prose consolidation**: Rather than shipping 10+ separate primitives for inline and prose formatting (`bold`, `italic`, `underline`, `strikethrough`, `code`, `blockquote`, `list`, `list-item`, `link`, `text-only-markdown`), the MDX preprocessor fuses CommonMark/GFM prose—including headings, bullet/ordered lists, standard `>` blockquotes, links, clickable `[1] [2]` citation badges, inline code, and fenced code blocks—into native `markdown` virtual nodes.
2. **Dynamic runtime strings inside interactive programs**: A reactive widget or Tier-2 host component can render dynamic Markdown strings coming from `componentResults` or computed signals (`<Markdown>{summary.value}</Markdown>`) without re-invoking the server MDX compiler.
3. **Nested rich copy inside structured containers**: Cards and tab panels can host rich formatted copy while preserving native text selection, links, citations, and live `exportMarkdown()` copy semantics.

---

## 3. Two-Level Compiler Visibility (LLM-Strict, Host-Component Open)

Exposing raw spacing (`gap`, `padding`, `margin`, `width`, `height`, `fontSize`, `style`, `className`) to language models produces inconsistent layouts. Those 15 props are globally forbidden (`FORBIDDEN_PROPS`).

At the same time, host engineers writing audited Tier-2 components need a small set of orthogonal layout primitives to craft dense domain cards (such as leading-thumbnail product cards, dashed multi-leg transit tracks, scrollable weather strips, and hairline follow-up rows). `intelligent-ui` solves this with **two-level compiler visibility**:

| Primitive | Internal Surface | Purpose Inside Host Components |
| --- | --- | --- |
| `<Card>` | `layout` (`media\|split`) | Adaptive leading-media reflow and dashed ticket-stub split containers |
| `<Row>` | `layout` (`balanced\|summary\|actions\|strip\|track`), `grow`, `scrollable`, `gap`, `padding`, `border` | Responsive multi-column/action rows, horizontal strips, inline route tracks, semantic scale spacing/padding & hairline border |
| `<Col>` | `layout` (`columns`), `grow`, `gap`, `padding`, `border` | Accessibility column-major reading order, flexible expansion, semantic scale spacing/padding & hairline border |
| `<Icon>` | `size` (`xs\|sm\|md\|lg`) | Exact optical indicator sizing (`6pt`, `12pt`, `16pt`, `22pt`) |
| `<Image>` | `size` (`thumb\|sm\|md\|lg\|full`) | Leading thumbnails (`104×156` portrait / `88×88` square) & constrained widths |
| `<Button>` | `iconEnd` | Trailing directional icon for follow-up rows and guided CTAs |
| `<Loading>` | `aspectRatio`, `lines` | CLS-safe skeleton media ratio & line count in component `pending` states |

- **Assistant MDX (`allowInternalProps: false`)**: `generateSystemPromptSchema()` automatically hides `internalProps` and `internalEnumValues`, and `ast-guard.ts` rejects them with `INTERNAL_PROP_DISALLOWED` (or strips them gracefully when `stripDisallowedProps: true`).
- **Host components (`defineComponent`, `allowInternalProps: true`)**: validated with pinpoint `Component "<Name>": ... (line X, col Y)` diagnostics, unlocking the internal surface while continuing to enforce the 33-primitive allowlist, enum values, and security boundaries. Internal helper components (`internal: true`) are hidden from LLM prompts and callable only by other host components.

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

- Every compiled `UIProgramPayload` is flat (`{ version: 1, programId, generation, code, definitions?, componentResults?, requiredPrimitives?, fallbackMarkdown }`)—zero `body.mode` branching between stateless cards and interactive widgets.
- Every frame executes in the client's pre-warmed singleton sandbox (~0.5–1 ms per render in Apple `JavaScriptCore`). Because every streaming frame calls `updateGeneration` against the live virtual tree, the reconciler **always** emits minimal incremental Tree Diff `PatchOp[]`—eliminating `store.reset()`, full-tree re-mounts, and UI flicker.

### Streaming & Stale-While-Error Resilience

- **Code-fence-aware streaming closer**: `closePartialMdx()` tracks triple-backtick code fences, JSX tag stacks, and string/expression delimiters so incomplete streaming chunks compile cleanly without truncating valid markdown blocks.
- **Monotonic generations**: `VirtualNodeStore` rejects out-of-order payloads with `generation < currentGeneration`.
- **Named signal preservation (`mdx-signals`)**: Top-level `signal(...)` declarations are automatically keyed by variable name in a single state dictionary so adding new signals during streaming never corrupts hook indices, and `effect()` is gated behind a `ready` flag until state restoration completes.
- **Stale-While-Error**: Transient streaming compile/runtime errors preserve the last valid rendered tree; full `fallbackMarkdown` degradation triggers only when no valid tree exists or a fatal capability/budget/timeout error occurs.

---

## 5. Hardened Sandbox & Security Boundaries

All safety bounds are codified in `spec/schema/state-limits.json`, `spec/schema/actions.schema.json`, and `spec/schema/sandbox-rpc.schema.json`:

1. **Byte-Exact Shared Runtime**: `packages/sandbox-runtime/dist/sandbox-runtime.js` is bundled once as pure ES2020 and verified byte-for-byte via SHA-256 against `swift/Sources/IntelligentUISandbox/Resources/sandbox-runtime.js`.
2. **Realm Hardening**: Before any untrusted code runs, the runtime blocks all **4** dynamic function constructors (`Function`, `AsyncFunction`, `GeneratorFunction`, `AsyncGeneratorFunction`), blocks `eval`, and freezes all **33** built-in constructors and prototypes.
3. **Deterministic Step Budget + Watchdog Recycling**: Because Apple `JavaScriptCore` exposes no public API to safely terminate synchronous infinite loops on a thread, the compiler instruments every loop and function entry with `if (++__budget.steps > 50000) __budget.abort();` (`STEP_LIMIT_EXCEEDED`). As defense in depth, `JavaScriptCoreSandbox` enforces a watchdog timer and recycles its worker VM cleanly on timeout.
4. **Bounded State Persistence**: Widget state snapshots are strictly bounded to **<= 8,192 UTF-8 bytes**, **depth <= 8**, **<= 128 keys**, plain objects/arrays only (no accessors/getters, no `NaN`/`Infinity`, no lone UTF-16 surrogates), with 32-context LRU eviction.
5. **Action & Media Hygiene**:
   - `ActionValidator` rejects cyclic or overly deep (`> 8`) `fallbackAction` chains and enforces user-gesture gating (`isUserInteraction`) on sensitive actions (`open_url`, `request_permission`, `share`, `voice_input`, `payment`).
   - `MediaUrlPolicy` blocks untrusted external media egress (`http`/`https` pixel exfiltration) unless explicitly permitted by the host.
   - `SvgPrimitiveView` renders only 8 whitelisted geometry tags natively on Canvas (zero WebViews anywhere in the renderer).

---

## 6. Server-Side Component Compilation (Zero Client Releases)

Every Tier-2 host component is registered on the server via `defineComponent(...)`, topologically validated under `allowInternalProps: true`, and shipped as deduplicated `UIProgramPayload.definitions` (cached by `(name, source)` inside the client sandbox across streaming frames):

- **Zero client component store**: clients never download or version domain component registries.
- **Zero App Store releases**: updating `ProductCard`, `TransportCard`, `WeatherCard`, or any host component on the server immediately changes the layout across all iOS, macOS, and Web clients.
- **100% incremental streaming**: component outputs diff node-by-node across streaming generations inside the singleton sandbox, emitting only minimal 6-op `PatchOp[]` mutations over the 33 native primitives.

---

## 7. Visual Design System & Flat-First `<Card>` Discipline

### Renderer-Owned Auto-Spacing & 4-Level Proximity Rhythm (`ThemeTokens.spacing`)

All vertical, horizontal, card inset, and typography line spacing is governed deterministically by `ThemeTokens.spacing` (`AutoSpacingTokens` + `AutoSpacingResolver`) on a strict **4pt grid** with a **4-level proximity hierarchy** (zero scattered hardcoded magic numbers in component views):

- **L0 · Tight intra-group (`4pt`)**: `textToText` (`4pt`), micro labels, compact scroll strip inner tiles.
- **L1 · Intra-block rhythm (`8–12pt`)**: `headingToBodyGap` / `afterTitleToText` (`8pt`), `listItemGap` (`12pt`), `verticalDefault` (`12pt`), `afterTitleDefault` (`12pt`), `beforeTextDefault` (`12pt`), `beforeButtonDefault` (`12pt`), `buttonToButton` (`8pt`), `afterMediaInGridToTypography` (`8pt`).
- **L2 · Paragraph & Container breathing (`16pt`)**: `paragraphGap` (`16pt`), `afterMediaDefault` (`16pt`), `aroundVerticalDivider` (`16pt`), `cardDefaultPadding` (`16pt`), `cardSoftPadding` (`12pt`), `cardClearPadding` (`0pt`).
- **L3 · Section & Major visual block separation (`24pt`)**: `sectionGap` / `beforeTitleDefault` (`24pt`, applied before `H1`/`H2` headings and around top-level `card`, `table`, `chart`, `map`, `carousel` blocks).
- **Unified typography line spacing**: `bodyLineSpacing` (`6pt`, driving both Markdown body copy and `<Text variant="body">` — `1.6×` on Web) and `captionLineSpacing` (`4pt`).
- **Horizontal (`Row`)**: `horizontalDefault` (`8pt`), `controlToControl` (`6pt`), `ghostOrIconToSame` (`2pt`), `aroundHorizontalDivider` (`12pt`).
- **Built-in density presets**: `AutoSpacingTokens.compact`, `.standard` (default), and `.relaxed` — switchable host-wide with `IntelligentUITheme.standard.withSpacing(.relaxed)` (or `withWebSpacing(DEFAULT_WEB_THEME_TOKENS, RELAXED_WEB_SPACING)` on Web).

### Flat-First `<Card>` Usage Discipline

- **Flat response canvas by default**: Conversational prose, headings, Markdown, standalone tables, charts, maps, SVG diagrams, LaTeX math, and standalone form controls render directly in `<Col>` / `<Row>` with **zero outer `<Card>`**.
- **Use `<Card>` strictly for**:
  1. **Discrete entity objects**: product cards, transit tickets, weather/timeline cards, promo items, and peer items inside `<Carousel>` or `<Grid>`.
  2. **Bounded interactive mini-apps**: strictly **one** outer `<Card variant="default">` around a self-contained multi-control widget (such as a pricing or capacity calculator).
  3. **Recessed `Card variant="soft"`**: quiet secondary groupings such as KPI metric tiles, switched tab panel bodies, or subtle callouts.

### Adaptive Theming, Localization & Optimistic Controls

- **Adaptive Tokens (`ThemeTokens`)**: Built-in monochrome-first `ThemeTokens.light` (`#0D0D0D` primary ink, `#FFFFFF` / `#F5F5F7` surfaces) and `ThemeTokens.dark` (`#F4F4F5` primary ink, `#262629` / `#2F2F33` surfaces) paired with WCAG AA semantic status tones (`info`, `success`, `warning`, `danger`, `discovery`) and `@ScaledMetric` Dynamic Type support.
- **Live Host Context (`updateHostContext`)**: Host theme, breakpoint, and locale updates propagate into reactive `theme.value`, `breakpoint.value`, and `locale.value` signals **without resetting live user signals**.
- **Localization (`IntelligentUIStrings`)**: Single localization source of truth with built-in `.chinese` (default), `.english`, and full host override support.
- **Optimistic Controls (`OptimisticControlState`)**: Interactive inputs (`Slider`, `Input`, `Textarea`, `Checkbox`, `RadioGroup`, `Tabs`, `Select`, `DatePicker`) apply local edits immediately and gate async sandbox echoes to eliminate slider snap-back and cursor jumps.
