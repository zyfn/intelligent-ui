# intelligent-ui Engineering Guide

Product-agnostic, zero-legacy cross-platform generative UI infrastructure:
Restricted MDX server compilation + singleton isolated JS sandbox + 6-op incremental virtual tree protocol + platform-native semantic primitives (`28 Core + 5 Extended = 33`, zero WebViews).

## 1. Repository Map (Single Source of Truth)

- `spec/schema/`: Authoritative protocol, patch-op, 33-primitive (including `macroOnlyProps`/`macroOnlyEnumValues`), state-limit, theme-token, action, and sandbox JSON-RPC schemas.
- `spec/fixtures/`: 16 cross-language golden conformance fixture suites shared by TypeScript and Swift tests.
- `packages/protocol/`: Zero-dependency TypeScript types, 33-primitive SSOT metadata (props + enums + macro-only visibility), `VirtualNodeStore`, and boundary validators (`@intelligent-ui/protocol`).
- `packages/compiler/`: Server-side restricted MDX compiler (`@intelligent-ui/compiler`) with code-fence-aware streaming closure, CommonMark/GFM AST fusion, two-level AST allowlist + enum + URL/action guard with `(line, col)` diagnostics, deterministic step-budget instrumentation, server composite macro inlining (`defineComposite`), unified flat `UIProgramPayload` emission, and `createUISession` streaming facade.
- `packages/sandbox-runtime/`: Shared JS runtime (`@intelligent-ui/sandbox-runtime`) bundled to single-file ES2020 `dist/sandbox-runtime.js` and synced byte-for-byte to client sandbox resources.
- `packages/web/`: Framework-agnostic Web renderer (`core`, `sandbox`, `components`) supporting all 33 primitives, auto-spacing, and `WebProgramSessionController`.
- `swift/Sources/`: SwiftPM 3-layer native Apple platform implementation (`IntelligentUICore`, `IntelligentUISandbox`, `IntelligentUIComponents` incl. `IntelligentUIStrings`) plus the thin `IntelligentUI` umbrella facade (`IntelligentUIView`), mirrored 1:1 in `swift/Tests/`.
- `android/`: Symmetric 3-layer Kotlin Gradle module layout (`:core`, `:sandbox`, `:components`).
- `examples/shared/`: Single source of truth for the 4 canonical Tier-2 macros shared across Gallery and Chat Agent.
- `examples/gallery/`: Standalone universal `IUIGallery` Workbench (macOS 14+ 3-pane desktop app, iOS 17+ app, embedded JSC compiler bundle, Schema v2 33-primitive/4-macro/18-scene catalog, and Light/Dark HTML snapshot exporter).
- `docs/`: Concise architecture specification, integration guide, and DIL research study.
- `evals/`: For SDK capability and visual reviews, read `evals/README.md` and `evals/prompts/evaluate.md`. The agent running the evaluation inspects the evidence and scores it directly. Keep uncaptured cases unreviewed. Use the separate live chat scripts only for agent generation quality.
- For **generative exploration** (生成式评测), start at `evals/generative/README.md` before reading rubrics, examples or answer keys. The same executing agent authors all three responses per brief, submits them, then evaluates their actual rendered output.

## 2. Hard Invariants (Enforced by `scripts/check-architecture.mjs`)

1. **Pure Core Layer**: `IntelligentUICore` MUST NOT import `SwiftUI` or `JavaScriptCore`; `packages/web/src/core` MUST NOT import `react`; `android/core` MUST NOT import `android.*`.
2. **Sandbox / UI Decoupling**: `IntelligentUISandbox` depends ONLY on `IntelligentUICore` (no `SwiftUI`); `IntelligentUIComponents` depends ONLY on `IntelligentUICore` (no `JavaScriptCore`).
3. **Byte-Exact Runtime Sync**: `swift/Sources/IntelligentUISandbox/Resources/sandbox-runtime.js` MUST match `packages/sandbox-runtime/dist/sandbox-runtime.js` by SHA-256.
4. **33-Primitive SSOT Sync**: `spec/schema/primitives.schema.json`, `@intelligent-ui/protocol`, `IntelligentUICore`, and `IntelligentUIComponents` MUST expose the exact same 28 Core + 5 Extended primitive tags, prop names, enum values, and `macroOnlyProps`/`macroOnlyEnumValues`.
5. **Product Purity & Localization Hygiene**: No private product names, business domains, hardcoded product brand tokens, or stray CJK UI literals may enter runtime source files (`swift/Sources/IntelligentUIComponents/IntelligentUIStrings.swift` is the single exempt localization SSOT).
6. **Renderer-Owned Spacing & Two-Level Visibility**: Never expose `gap`, `padding`, `density`, `fontSize`, raw `width/height`, or arbitrary style props to the LLM; layout spacing is owned deterministically by `ThemeTokens` + `auto-spacing`, and micro-layout knobs (`row.grow`, `row.scrollable`, `row.gap`, `row.padding`, `row.border`, `col.grow`, `col.gap`, `col.padding`, `col.border`, `icon.size`, `image.size`, `button.iconEnd`, `loading.aspectRatio`, `loading.lines`) are gated to host-registered `defineComposite` macros (`trustedMacro: true`).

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
