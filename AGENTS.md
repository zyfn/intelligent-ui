# intelligent-ui Engineering Guide

Product-agnostic, zero-legacy cross-platform generative UI infrastructure:
Restricted MDX server compilation + singleton isolated JS sandbox + 6-op incremental virtual tree protocol + platform-native semantic primitives (`28 Core + 4 Extended = 32`, zero WebViews).

## 1. Repository Map (Single Source of Truth)

- `spec/schema/`: Authoritative protocol, patch-op, 32-primitive (including `internalProps`), state-limit, theme-token, action, and sandbox JSON-RPC schemas.
- `spec/fixtures/`: 16 cross-language golden conformance fixture suites shared by TypeScript and Swift tests.
- `packages/protocol/`: Zero-dependency TypeScript types (including `ComponentResultEnvelope`, `PatchOpCode`, `StandardAction`), 32-primitive SSOT metadata (props + enums + internal visibility), `VirtualNodeStore`, streaming payload merge (`mergeUIProgramPayload`), and boundary validators (`@intelligent-ui/protocol`).
- `packages/compiler/`: Server-side restricted MDX compiler (`@intelligent-ui/compiler`) with code-fence-aware streaming closure, CommonMark/GFM AST fusion, two-level AST allowlist + enum + URL/action guard with `(line, col)` diagnostics, deterministic step-budget instrumentation, server host component compilation (`defineComponent` -> deduplicated `definitions`), runtime `accessedComponentResultIds` pruning, unified flat `UIProgramPayload` emission, and `createUISession` streaming facade.
- `packages/sandbox-runtime/`: Shared JS runtime (`@intelligent-ui/sandbox-runtime`) bundled to single-file ES2020 `dist/sandbox-runtime.js` and synced byte-for-byte to client sandbox resources.
- `packages/web/`: Framework-agnostic Web renderer (`core`, `sandbox`, `components`) supporting all 32 primitives, auto-spacing, `IframeSandboxHost`, `IsolatedNodeVmSandboxHost`, and `WebProgramSessionController`.
- `swift/Sources/`: SwiftPM 3-layer native Apple platform implementation (`IntelligentUICore`, `IntelligentUISandbox`, `IntelligentUIComponents` incl. `IntelligentUIStrings`) plus the thin `IntelligentUI` umbrella facade (`IntelligentUIView`), mirrored 1:1 in `swift/Tests/`.
- `examples/shared/components/`: Real `.jsx` source files for the standard Tier-2 host components (`ProductCard`, `TransportCard`, `WeatherCard`, `Timeline`, `FollowUp`, internal `PriceDisplay`) shared across Gallery and Chat Agent.
- `examples/gallery/`: Native macOS and iOS Gallery. Owns the fixed examples, including 12 featured scenes with selectable presets and 18 technical scenes. Run `npm run gallery` to inspect them and `npm run test:gallery` for deterministic regressions.
- `docs/`: Architecture specification, integration guide, evaluation guide, and reference study.
- `evals/`: For generative UI evaluation, start at `evals/README.md` before reading rubrics, Gallery cases or past answers. Use `npm run eval` for the CLI. The same executing agent authors the responses, submits them, and evaluates their actual rendered output. Keep uncaptured cases unreviewed.

## 2. Hard Invariants (Enforced by `scripts/check-architecture.mjs`)

1. **Pure Core Layer**: `IntelligentUICore` MUST NOT import `SwiftUI` or `JavaScriptCore`; `packages/web/src/core` MUST NOT import `react`.
2. **Sandbox / UI Decoupling**: `IntelligentUISandbox` depends ONLY on `IntelligentUICore` (no `SwiftUI`); `IntelligentUIComponents` depends ONLY on `IntelligentUICore` (no `JavaScriptCore`).
3. **Byte-Exact Runtime Sync**: `swift/Sources/IntelligentUISandbox/Resources/sandbox-runtime.js` MUST match `packages/sandbox-runtime/dist/sandbox-runtime.js` by SHA-256.
4. **32-Primitive SSOT Sync**: `spec/schema/primitives.schema.json`, `@intelligent-ui/protocol`, `IntelligentUICore`, and `IntelligentUIComponents` MUST expose the exact same 28 Core + 4 Extended primitive tags, prop names, enum values, and `internalProps`.
5. **Product Purity & Localization Hygiene**: No private product names, business domains, hardcoded product brand tokens, or stray CJK UI literals may enter runtime source files (`swift/Sources/IntelligentUIComponents/IntelligentUIStrings.swift` is the single exempt localization SSOT).
6. **Renderer-Owned Spacing & Two-Level Visibility**: Never expose `gap`, `padding`, `density`, `fontSize`, raw `width/height`, or arbitrary style props to the LLM; layout spacing is owned deterministically by `ThemeTokens` + `auto-spacing`, and micro-layout knobs (`card.layout`, `row.layout`, `row.grow`, `row.scrollable`, `row.gap`, `row.padding`, `row.border`, `col.layout`, `col.grow`, `col.gap`, `col.padding`, `col.border`, `icon.size`, `image.size`, `loading.aspectRatio`, `loading.lines`) are gated to host-registered `defineComponent` components (`allowInternalProps: true`).

## 3. Non-Goals (`MUST NOT`)

- No v1 declarative control-flow tags (`<Each>`, `<Show>`, `<Scope>`, `<RunInterval>`) or CEL evaluators.
- No server-side HTML SSR output.
- No multi-WebView rendering or heavy native third-party submodules.
- No client-side offline write-conflict merging (UI state snapshots are strictly capped at 8,192 UTF-8 bytes).

## 4. Verification Entrypoints

```bash
# Core cross-language architecture gate + TypeScript & SwiftPM tests
node scripts/verify.mjs

# Standalone Gallery resources, SwiftPM tests & macOS Workbench build
npm run gallery:build
swift test --package-path examples/gallery
swift build --package-path examples/gallery --product IUIGallery
```
