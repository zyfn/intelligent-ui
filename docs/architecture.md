# Architecture

`intelligent-ui` is a cross-platform declarative generative UI infrastructure built around a **strict two-tier component model**:

1. **Tier 1 — 35 Pure Semantic Primitives (`30 Core + 5 Extended`)**: domain-agnostic native primitives with renderer-owned contextual spacing, adaptive Light & Dark tokens, and zero client-side business logic or AST heuristics.
2. **Tier 2 — Host Composite Macros (`defineComposite`)**: vertical domain components (product cards, transit tickets, timelines, pricing blocks, interactive calculators) authored once as pure JSX compositions over the 35 primitives and distributed via zero-sandbox server static folding or hybrid client negotiation (`ClientMacroStore`).

---

## 1. End-to-End Pipeline

```text
Assistant Restricted MDX (Markdown + 35 Primitives + Host Composite Macros)
        │
        ▼  @intelligent-ui/compiler (server / embedded JSC)
  ┌─────────────────────────────────────────────────────────────────────┐
  │ 1. Code-fence-aware streaming closure & CommonMark/GFM AST fusion   │
  │ 2. Two-level AST guard:                                             │
  │    • LLM MDX (trustedMacro: false)  -> hides macro-only layout props│
  │    • Host macros (trustedMacro: true)-> full surface + (line, col)  │
  │ 3. Hybrid macro negotiation:                                        │
  │    • Static fold / inline / prebundled / SHA-256 cache / remote CDN │
  │ 4. Deterministic step-budget instrumentation (50,000 steps / turn)  │
  │ 5. Dual payload emission:                                           │
  │    • mode: "static"      -> pre-evaluated PatchOp[] (0 JS on client)│
  │    • mode: "interactive" -> instrumented ES2020 + componentRefs     │
  └─────────────────────────────────────────────────────────────────────┘
        │  UIProgramPayload (JSON, monotonic generation)
        ▼
  ┌────────────────────────────────┐     6 PatchOps     ┌───────────────────────────────┐
  │ Client Sandbox Layer           │ ─────────────────► │ Native Primitive Renderer     │
  │ • Static fast-path (0 ms JS)   │                    │ • IntelligentUIComponents     │
  │ • Singleton hardened ES2020 VM │ ◄── callbacks ──── │ • @intelligent-ui/web         │
  │ • ClientMacroStore (SHA-256)   │                    │ • 35 pure semantic primitives │
  └────────────────────────────────┘                    └───────────────────────────────┘
```

### Strict 3-Layer Client Separation

Every client target enforces identical compile-time import boundaries (verified by `scripts/check-architecture.mjs`):

| Layer | SwiftPM Target | Web Module | Android Module | Responsibility & Boundary |
| --- | --- | --- | --- | --- |
| **Core** | `IntelligentUICore` | `packages/web/src/core` | `:core` | Pure data layer: `UIProgramPayload`, 35-primitive SSOT metadata, 6-op `VirtualNodeStore`, `WidgetStateValidator`, `ThemeTokens`, `AutoSpacingResolver`, `ActionValidator`, `MediaUrlPolicy`, and live Markdown `copySemantics`. **Zero UI framework or JS engine imports.** |
| **Sandbox** | `IntelligentUISandbox` | `packages/web/src/sandbox` | `:sandbox` | Singleton isolated JS runtime (`sandbox-runtime.js`), `ProgramSessionController`, `ClientMacroStore`, watchdog timeout recycling, and `updateHostContext`. **Depends only on Core; zero UI imports.** |
| **Components** | `IntelligentUIComponents` | `packages/web/src/components` | `:components` | Platform-native views for all 35 primitives, `OptimisticControlState`, `IntelligentUITheme`, `IntelligentUIStrings`, and `IntelligentUISurfaceView`. **Depends only on Core; zero JS engine imports.** |

---

## 2. Tier 1: The 35 Pure Semantic Primitives

The complete contract lives in `spec/schema/primitives.schema.json` and is mechanically synchronized across TypeScript (`packages/protocol/src/primitives.ts`), Swift Core (`PrimitiveRegistry.swift`), and Swift Components (`PrimitiveRenderer.swift`).

| Tier | Category | Count | Canonical Tags |
| --- | --- | :---: | --- |
| **Core** | Layout | 10 | `row`, `col`, `stack`, `stack-item`, `spacer`, `card`, `grid`, `carousel`, `table`, `divider` |
| **Core** | Typography | 4 | `title`, `text`, `badge`, `markdown` |
| **Core** | Interactive | 10 | `button`, `pressable`, `input`, `textarea`, `checkbox`, `radio-group`, `tabs`, `select`, `slider`, `date-picker` |
| **Core** | Media & Overlay | 6 | `image`, `icon`, `loading`, `popover`, `popover-trigger`, `popover-content` |
| **Extended** | Visualization & Escape Hatch | 5 | `chart`, `map`, `svg`, `math`, `html-view` (disabled by default) |

### Why `markdown` Exists as a Runtime Primitive Alongside Restricted MDX

Restricted MDX is the **compile-time authoring format**, whereas `markdown` is a **runtime virtual-tree target primitive**. Keeping `markdown` in the 35-primitive set solves three concrete architectural problems cleanly:

1. **Zero-redundancy inline & prose consolidation**: Rather than shipping 10+ separate primitives for inline and prose formatting (`bold`, `italic`, `underline`, `strikethrough`, `code`, `blockquote`, `list`, `list-item`, `link`, `text-only-markdown`), the MDX preprocessor fuses CommonMark/GFM prose—including headings, bullet/ordered lists, standard `>` blockquotes, links, clickable `[1] [2]` citation badges, inline code, and fenced code blocks—into native `markdown` virtual nodes.
2. **Dynamic runtime strings inside interactive programs**: A reactive widget or Tier-2 macro can render dynamic Markdown strings coming from `asyncData`, `constants`, or computed signals (`<Markdown>{summary.value}</Markdown>`) without re-invoking the server MDX compiler.
3. **Nested rich copy inside structured containers**: Cards, tab panels, and popovers can host rich formatted copy while preserving native text selection, links, citations, and live `exportMarkdown()` copy semantics.

---

## 3. Two-Level Compiler Visibility (LLM-Strict, Macro-Open)

Exposing raw spacing (`gap`, `padding`, `margin`, `width`, `height`, `fontSize`, `style`, `className`) to language models produces inconsistent layouts. Those 15 props are globally forbidden (`FORBIDDEN_PROPS`).

At the same time, host engineers writing audited Tier-2 macros need a small set of orthogonal layout primitives to craft dense domain cards (such as leading-thumbnail product cards, dashed multi-leg transit tracks, and elevated suggestion pills). `intelligent-ui` solves this with **two-level compiler visibility**:

| Primitive | Macro-Only Surface | Purpose Inside Host Macros |
| --- | --- | --- |
| `<Row>`, `<Col>` | `grow` | Flexible main-axis expansion (`Row grow={true}`, `Col grow={true}`) |
| `<Icon>` | `size` (`xs\|sm\|md\|lg`) | Exact optical indicator sizing (`6pt`, `12pt`, `16pt`, `22pt`) |
| `<Image>` | `size` (`thumb\|sm\|md\|lg\|full`) | Leading thumbnails (`96×128` portrait / `88×88` square) & constrained widths |
| `<Button>` | `iconEnd`, `variant="elevated"` | Floating suggestion pills with trailing icon |

- **Assistant MDX (`trustedMacro: false`)**: `generateSystemPromptSchema()` automatically hides `macroOnlyProps` and `macroOnlyEnumValues`, and `ast-guard.ts` rejects them with `MACRO_ONLY_PROP` (or strips them gracefully when `stripDisallowedProps: true`).
- **Host macros (`defineComposite`, `trustedMacro: true`)**: validated with pinpoint `Macro "<Name>": ... (line X, col Y)` diagnostics, unlocking the macro-only surface while continuing to enforce the 35-primitive allowlist, enum values, and security boundaries.

---

## 4. Wire Protocol, Static Folding & Streaming Recovery

### 6-Op Incremental Virtual Tree (`PatchOp`)

All updates between the compiler/sandbox and the native UI layer flow through 6 compact operations defined in `spec/schema/patch-ops.schema.json`:

| Op | Tuple | Semantics |
| :-: | --- | --- |
| `1` | `[1, nodeId, tag]` | Create element node |
| `2` | `[2, nodeId, text]` | Create text leaf node |
| `3` | `[3, nodeId]` | Destroy node and subtree |
| `4` | `[4, nodeId, parentId, index]` | Insert or move node (`parentId = 0` is root) |
| `5` | `[5, nodeId, propName, value]` | Set or delete prop (`{ "$cb": id }` binds a sandbox callback) |
| `6` | `[6, nodeId, text]` | Update existing text leaf in place |

### Dual Emission (`mode: "static"` vs `mode: "interactive"`)

- **Static folding (`mode: "static"`)**: Whenever an MDX document and its inlined macros have no reactive signals, interactive callbacks, `constants`, `asyncData`, or externalized `componentRefs`, `@intelligent-ui/compiler` evaluates the tree once on the server and emits a pre-evaluated `PatchOp[]`. Clients apply the ops directly to `VirtualNodeStore` with **0 ms JS execution and zero sandbox allocation**.
- **Interactive programs (`mode: "interactive"`)**: Documents using `signal`, `computed`, `effect`, `useAppData`, `theme`/`breakpoint`/`locale`, callbacks, or negotiated `componentRefs` emit step-guarded ES2020 code executed inside the singleton sandbox.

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
   - `SvgPrimitiveView` renders only 8 whitelisted geometry tags natively on Canvas; `HtmlViewPrimitiveView` is disabled by default and runs inside a non-persistent `WKWebView` with `allowsContentJavaScript = false`, strict read-only CSP, and blocked external navigation.

---

## 6. Hybrid Macro Distribution (`ClientMacroStore`)

`compileMdx` accepts an optional `clientCapabilities: ClientMacroCapabilities` descriptor so deployments scale seamlessly from zero-config to zero-bandwidth enterprise fleets:

| Mode | Trigger | Macro Bandwidth | Client Resolution | Historical Evolution |
| --- | --- | --- | --- | --- |
| **Server Static Fold** | Default (stateless macro, no capability hit) | 0 B JS (`PatchOp[]`) | Frame-0 native apply | Snapshot at send time |
| **Server Inline** | Default (interactive macro or legacy client) | Inlined in `body.code` | Singleton JSC sandbox | Snapshot at send time |
| **Pre-Bundled (`client-latest`)** | `prebundledMacros` includes macro name & `allowClientUpgrade: true` | **0 B macro** (`componentRefs`) | Local `ClientMacroStore` prebundle | **Auto-upgrades on app release** |
| **SHA-256 Hash Cache (`exact-hash`)** | `cachedHashes` matches macro content digest | **0 B on cache hit** | Disk/memory cache verified by SHA-256 | Version-pinned |
| **Remote CDN Ref (`exact-hash`)** | `supportsRemoteRefs` + `url` + size `> maxInlineBytes` | On-demand CDN fetch | `CryptoKit` SHA-256 verified (`fail-closed`) | Version-pinned |

---

## 7. Visual Design System & Flat-First `<Card>` Discipline

### Renderer-Owned Auto-Spacing (`ThemeTokens.spacing`)

Layout spacing is governed deterministically by `AutoSpacingResolver` (4pt base grid):

- **Vertical (`Col` / `Card`)**: default `8pt`; before `Title` `18pt`; `Title -> Text` `8pt`; `Title -> other` `16pt`; before `Text` `12pt`; `Text -> Text` `0pt`; before `Button` `12pt`; `Button -> Button` `8pt`; after `Image`/`Map` `16pt` (`8pt` inside `Grid` before typography); around `Divider` `16pt`.
- **Horizontal (`Row`)**: default `8pt`; control-to-control `6pt`; ghost button / icon to same `2pt`; around `Divider` `12pt`.
- **Card padding**: `default` `16pt`, `soft` `12pt`, `clear` `0pt`.

### Flat-First `<Card>` Usage Discipline

- **Flat response canvas by default**: Conversational prose, headings, Markdown, standalone tables, charts, maps, SVG diagrams, LaTeX math, and standalone form controls render directly in `<Col>` / `<Row>` with **zero outer `<Card>`**.
- **Use `<Card>` strictly for**:
  1. **Discrete entity objects**: product cards, transit tickets, weather/timeline/progress cards, promo items, and peer items inside `<Carousel>` or `<Grid>`.
  2. **Bounded interactive mini-apps**: strictly **one** outer `<Card variant="default">` around a self-contained multi-control widget (such as a pricing or capacity calculator).
  3. **Recessed `Card variant="soft"`**: quiet secondary groupings such as KPI metric tiles, switched tab panel bodies, or subtle callouts.

### Adaptive Theming, Localization & Optimistic Controls

- **Adaptive Tokens (`ThemeTokens`)**: Built-in monochrome-first `ThemeTokens.light` (`#0D0D0D` primary ink, `#FFFFFF` / `#F7F7F8` surfaces) and `ThemeTokens.dark` (`#F4F4F5` primary ink, `#1C1C1E` / `#27272A` surfaces) paired with WCAG AA semantic status tones (`info`, `success`, `warning`, `danger`, `discovery`) and `@ScaledMetric` Dynamic Type support.
- **Live Host Context (`updateHostContext`)**: Host theme, breakpoint, and locale updates propagate into reactive `theme.value`, `breakpoint.value`, and `locale.value` signals **without resetting live user signals**.
- **Localization (`IntelligentUIStrings`)**: Single localization source of truth with built-in `.chinese` (default), `.english`, and full host override support.
- **Optimistic Controls (`OptimisticControlState`)**: Interactive inputs (`Slider`, `Input`, `Textarea`, `Checkbox`, `RadioGroup`, `Tabs`, `Select`, `DatePicker`) apply local edits immediately and gate async sandbox echoes to eliminate slider snap-back and cursor jumps.
