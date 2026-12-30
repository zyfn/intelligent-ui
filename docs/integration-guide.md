# Integration Guide

This guide walks through integrating `@intelligent-ui/compiler` on your backend (`createUISession`), `@intelligent-ui/web` + `@intelligent-ui/sandbox-runtime/source` in a browser app, and `IntelligentUI` in a native Apple app (`IntelligentUIView`), plus running the standalone interactive Workbench & visual review exporter.

---

## 1. Server Integration (`@intelligent-ui/compiler`)

### Step 1: Register Host Components

Define reusable vertical domain components once with `defineComponent(...)` (backed by real `.jsx` files). Host components run under `allowInternalProps: true`, unlocking orthogonal micro-layout props (`Row.grow`, `Row.scrollable`, `Row/Col.gap`, `Row/Col.padding`, `Row/Col.border`, `Icon.size`, `Image.size`, `Loading.aspectRatio`, `Loading.lines`) while keeping those props hidden from raw LLM output:

```ts
import {
  createUISession,
  defineComponent,
  generateSystemPromptSchema,
  type ComponentRegistry,
} from "@intelligent-ui/compiler";

export const hostComponents: ComponentRegistry = {
  ProductTile: defineComponent({
    version: "2.1.0",
    description: "Commerce card for catalog items. Pass only the tool-returned short id; media, pricing, and booking link fill in automatically.",
    props: {
      id: { type: "string", required: true },
    },
    source: `(props) => {
      const send = useAction();
      const res = useComponentResult(props.id);
      if (res.status === "pending") return <Card variant="default"><Loading variant="skeleton" /></Card>;
      if (res.status !== "resolved") return null;
      const item = res.state;
      return (
        <Card variant="default">
          <Row align="stretch">
            <image src={String(item.imageUrl || "")} alt={String(item.title || "")} size="thumb" aspectRatio={0.67} radius="md" hideOnFailure={true} />
            <Col grow={true} justify="between">
              <Col>
                <Title level={3} maxLines={2} truncate={true}>{String(item.title || "")}</Title>
                {item.description ? <Text variant="caption" color="secondary">{String(item.description)}</Text> : null}
              </Col>
              <Row justify="between" align="end">
                <Text variant="number-md" weight="bold" tabularNums={true}>{"$" + String(item.amount || "")}</Text>
                {item.bookingUrl ? (
                  <Button variant="solid" color="primary" pill={true} label="View" onClick={() => send({ type: "open_url", payload: { url: String(item.bookingUrl) } })} />
                ) : null}
              </Row>
            </Col>
          </Row>
        </Card>
      );
    }`,
  }),
};
```

#### Optional Same-Name Primitive Wrappers (`Image` / `Map`)

The 32 built-in primitives are pure rendering primitives—the sandbox kernel never guesses business fields (`imageUrl`, `lat`/`lng`, `bookingUrl`, etc.) on `<image>` or `<map>`. If you want models to reference tool-backed media or map pins by short `id` (`<Image id="img1" />`, `<Map markers={[{ id: "h1" }]} />`), register PascalCase host wrappers with the same names using the host-only `useComponentResults()` hook and render lowercase `<image>` / `<map>` inside them (see `createHydratingPrimitiveWrappers()` in [examples/shared/components/index.mjs](../examples/shared/components/index.mjs)):

```ts
const HydratingImage = defineComponent({
  description: "Trusted image wrapper hydrated by tool result id.",
  props: {
    id: { type: "string" },
    src: { type: "string" },
    alt: { type: "string" },
    aspectRatio: { type: "number" },
    fit: { type: "enum", values: ["cover", "contain"] },
    radius: { type: "enum", values: ["none", "sm", "md", "lg", "xl", "full"] },
    hideOnFailure: { type: "boolean" },
  },
  source: `(props) => {
    const getResult = useComponentResults();
    const env = props.id ? getResult(props.id) : null;
    if (env && env.status === "pending") return <loading variant="skeleton" aspectRatio={props.aspectRatio || 16 / 9} />;
    if (env && env.status !== "resolved") return null;
    const item = env && env.state ? env.state : null;
    const src = String((item && (item.imageUrl || item.url)) || props.src || "");
    if (!src) return null;
    return <image src={src} alt={props.alt || String((item && item.title) || "")} aspectRatio={props.aspectRatio} fit={props.fit} radius={props.radius} hideOnFailure={props.hideOnFailure} />;
  }`,
});
```

- When a host registers `Image` or `Map`, `generateSystemPromptSchema(...)` automatically deduplicates it from the primitive list while the AST guard still enforces all URL and `internalProps` restrictions on LLM output.
- Inside other host components (like `ProductTile`), render lowercase `<image>` / `<map>` when passing direct URLs/coordinates so you don't pull wrapper definitions unnecessarily.
- Inside a `Map` wrapper, call `getResult(marker.id, { optional: true })` for markers that already carry explicit `lat`/`lng` so manual pins do not emit false missing-data diagnostics.

### Step 2: Configure Shared Capabilities & Inject the Prompt Schema

Define a reusable `CompilerCapabilities` object (optional—defaults to full capabilities) and pass the exact same object to both `generateSystemPromptSchema(...)` and `createUISession(...)` / `compileMdx(...)` so prompt instructions and AST enforcement can never drift:

```ts
import {
  generateSystemPromptSchema,
  INTERACTIVE_FORM_PRIMITIVE_TAGS,
  type CompilerCapabilities,
} from "@intelligent-ui/compiler";

// Example: lightweight inline profile (keeps maps, charts, cards, buttons & follow-ups;
// disables form inputs, SegmentedControl, and LLM-authored React state hooks).
// Note: host-registered `defineComponent(...)` bodies ALWAYS retain full primitives and React hooks.
const inlineCapabilities: CompilerCapabilities = {
  disabledPrimitives: [...INTERACTIVE_FORM_PRIMITIVE_TAGS, "segmented-control"],
  allowStateHooks: false,
};

// Generate system prompt from 32-primitive SSOT + host components + capabilities
const systemPrompt = generateSystemPromptSchema({
  components: hostComponents,
  capabilities: inlineCapabilities, // omit for full interactive mini-app capabilities
});
```

- Supports both denylist (`disabledPrimitives`) and allowlist (`enabledPrimitives`, implicitly keeping prose `<Markdown>` enabled), plus independent `allowStateHooks` (`useState`/`useRef`/`useMemo`/`useCallback`) and `allowActions` (`useAction`) toggles.
- Fail-closed on typos: unknown primitive names throw `CompilerError("INVALID_CAPABILITY")` immediately.
- LLM output violating active capabilities is rejected at AST validation with `PRIMITIVE_DISALLOWED` or `CAPABILITY_DISALLOWED` (including A2 same-name wrappers like `Map` / `Image`), while trusted host components registered via `defineComponent(...)` remain unrestricted.

### Step 3: Supply Out-of-Band `componentResults` & Stream Assistant MDX (`createUISession`)

`@intelligent-ui/protocol` stays UI-only (`ComponentResultEnvelope`, `UIProgramPayload`, `PatchOp`); your application's MCP/tool bridge maps tool outputs (`content` for the model, `structuredContent.componentResults` for trusted UI data) into `UISession.setComponentResults(...)`:

```ts
const ui = createUISession({
  programId: messageId,
  components: hostComponents,
  capabilities: inlineCapabilities, // optional: enforce the same capability policy as your prompt
  componentResults: persistedSessionArtifacts, // optional: hydrate prior-turn entities from Redis / SQL
  throttleMs: 150, // default ~150ms text streaming ticks (data updates bypass this throttle)
  // Optional: let your existing Markdown renderer handle plain text / tables / math
  onlyWhenRichUI: { jsx: true, hooks: true, math: false, tables: false },
});

// Out-of-band tool hydration (URLs/secrets stay out of LLM context)
ui.setComponentResults({
  p1: {
    status: "resolved",
    state: {
      id: "p1",
      title: "Studio Lamp",
      amount: "189",
      imageUrl: "https://cdn.example/signed-photo.jpg",
      bookingUrl: "https://book.example/order?id=p1&sig=...",
    },
  },
});

for await (const delta of llmStream) {
  // Authoritative discriminated frame: zero MDX parsing on hosts or clients!
  // - `markdown`: safe monotonic prefix (`delta` for SSE, `text` for snapshot; bypasses text throttleMs)
  // - `ui_program`: compiled incremental program (one-way latch — never downgrades back to markdown)
  // - `null`: keep the current screen unchanged
  const frame = ui.pushFrame(delta);
  if (frame?.type === "markdown") sendSSE({ type: "delta", text: frame.delta });
  else if (frame?.type === "ui_program") sendSSE({ type: "ui_program", payload: frame.payload });
}

// If a tool resolves mid-stream while no text delta is arriving, pushFrame("") bypasses throttleMs immediately:
// ui.setComponentResults({ p2: { status: "resolved", state: ... } });
// const dataFrame = ui.pushFrame("");
// if (dataFrame?.type === "ui_program") sendSSE({ type: "ui_program", payload: dataFrame.payload });

const final = ui.finishFrame();
if (final?.type === "ui_program") {
  if (final.diagnostics.length > 0) {
    // Inspect MISSING_COMPONENT_RESULT / PENDING_COMPONENT_RESULT / INVALID_COMPONENT_RESULT (with resourceId)
  }
  sendSSE({ type: "ui_program", payload: final.payload });
  // When using always-UIProgram streaming (`onlyWhenRichUI: false`), check `final.hasRichUI`
  // to decide whether to persist `final.payload` or plain `final.payload.fallbackMarkdown`.
} else if (final?.type === "markdown") {
  if (final.delta) sendSSE({ type: "delta", text: final.delta });
  if (final.fellBack) {
    // Compiled via fallbackOnError — log/alert and store clean `final.text` Markdown (no fake UIProgramPayload)
  }
}
```

- **Two streaming strategies, one API (`pushFrame` / `finishFrame`)**:
  - **Progressive upgrade (`onlyWhenRichUI: true | { jsx, hooks, math, tables } | predicate`)**: Streams compiler-verified safe `markdown` frames at full token speed (zero sandbox mount for plain text, automatic hold-back on `<Tag`, `const `, ```` ```mdx ````, and residual tool markup), then one-way latches to `ui_program` the moment Rich UI is ready. Clients require **0 lines of MDX parsing**.
  - **Always-UIProgram (`onlyWhenRichUI: false`)**: Emits `ui_program` from the first frame (zero mid-stream renderer switch) and reports `final.hasRichUI` at `finishFrame()` so the host can still persist pure-Markdown turns as plain text.
  - Program-only helpers (`ui.push()` / `ui.finish()` / `ui.finishWithRepair()`) remain available when your pipeline consumes `UIProgramPayload | null` directly (with `ui.lastFellBackToMarkdown` and `ui.lastDiagnostics`).
- **Flat unified payload**: Every emitted `UIProgramPayload` has the exact same shape (`{ version: 1, programId, generation, code, definitions?, componentResults?, requiredPrimitives?, fallbackMarkdown }`)—no `static` vs `interactive` mode switching on either server or client.
- **Deterministic missing-data semantics**: At runtime, a missing `componentResults` key always returns `{ status: "failed", code: "unavailable", retryable: false }` (loading skeletons require an explicit `{ status: "pending" }` envelope). During streaming, `UISession` synthesizes `{ status: "pending" }` for statically required IDs that haven't arrived yet and automatically closes any still-missing ID to `unavailable` on finish so live clients never spin forever.
- **Interactive-safe pruning**: Finalization keeps the union of all statically referenced JSX/expression branch IDs and first-frame runtime `accessedComponentResultIds`, and fails open (keeping all entries) when dynamic ID expressions are detected. Pass `pruneUnusedComponentResults: false` to disable pruning altogether.
- **Bounded repair & single-shot compile**: Call `await ui.finishFrameWithRepair(repairFn)` for 1-round bounded LLM self-repair (skips repair automatically on pure Markdown), or `compileMdx(source, options)` for stateless single-shot builds.

---

## 2. Web Integration (`@intelligent-ui/web`)

Install `@intelligent-ui/protocol`, `@intelligent-ui/sandbox-runtime`, and `@intelligent-ui/web`. `@intelligent-ui/sandbox-runtime/source` exports the prebuilt ES2020 sandbox runtime as a plain string (`SANDBOX_RUNTIME_SOURCE`) with TypeScript definitions—no bundler-specific `?raw` suffix or relative `dist/` paths required:

```tsx
import { Component, createElement, useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { mergeUIProgramPayload, type ActionEnvelope, type UIProgramPayload } from "@intelligent-ui/protocol";
import { SANDBOX_RUNTIME_SOURCE } from "@intelligent-ui/sandbox-runtime/source";
import {
  createNodeErrorBoundary,
  IframeSandboxHost,
  renderStoreToVNode,
  WebControlEventStore,
  WebInteractionCapabilityGate,
  WebProgramSessionController,
} from "@intelligent-ui/web";

// Shared opaque-origin iframe sandbox (or use IframeSandboxHost.fromRunnerUrl(httpsUrl) for dedicated origin hosting)
const sandbox = IframeSandboxHost.fromBundleSource(SANDBOX_RUNTIME_SOURCE);
const NodeErrorBoundary = createNodeErrorBoundary(Component);

// Merge incremental SSE delta payloads without dropping earlier definitions or componentResults
function applyStreamFrame(prior: UIProgramPayload | null, incoming: UIProgramPayload): UIProgramPayload {
  return prior ? mergeUIProgramPayload(prior, incoming) : incoming;
}

export function ProgramBubble({
  payload,
  onAction,
}: {
  payload: UIProgramPayload;
  onAction: (action: ActionEnvelope) => void;
}) {
  const [controller] = useState(
    () =>
      new WebProgramSessionController(crypto.randomUUID(), sandbox, {
        // Optional: restrict extended primitives (defaults to all 4: chart, map, svg, math)
        enabledExtendedPrimitives: new Set(["chart", "map", "svg", "math"]),
      })
  );
  const [controlEvents] = useState(() => new WebControlEventStore());
  const [gestureGate] = useState(() => new WebInteractionCapabilityGate());
  const activeGestureRef = useRef<ReturnType<WebInteractionCapabilityGate["captureFromEvent"]>>(null);
  const [, redraw] = useReducer((n) => n + 1, 0);

  useEffect(() => controlEvents.subscribe(() => redraw()), [controlEvents]);
  useEffect(() => () => {
    gestureGate.dispose();
    void controller.unmount();
  }, [controller, gestureGate]);

  useEffect(() => {
    let active = true;
    void controller.load(payload).then(() => {
      if (active) redraw();
    });
    return () => { active = false; };
  }, [controller, payload]);

  const captureGesture = (ev: { nativeEvent?: { isTrusted?: boolean }; isTrusted?: boolean }) => {
    if (activeGestureRef.current) gestureGate.revoke(activeGestureRef.current);
    activeGestureRef.current = gestureGate.captureFromEvent(ev);
  };

  if (!controller.isMounted) return null;

  return (
    <div
      onClickCapture={captureGesture}
      onChangeCapture={captureGesture}
      onKeyDownCapture={captureGesture}
      onPointerUpCapture={captureGesture}
    >
      {renderStoreToVNode<ReactNode>(controller.store, createElement, {
        onAction,
        controlEventStore: controlEvents,
        nodeErrorBoundary: NodeErrorBoundary,
        async onCallback(id, args) {
          const isTrusted = gestureGate.consume(activeGestureRef.current);
          activeGestureRef.current = null;
          const result = await controller.dispatchCallback(id, args, isTrusted);
          redraw();
          result.emittedActions?.forEach(onAction);
        },
      })}
    </div>
  );
}
```

- **Capability enforcement**: When a payload requires a disabled extended primitive, `controller.load(...)` fails fast without mounting with `error.code === "MISSING_CAPABILITY"` (and `"UNSUPPORTED_PRIMITIVE"` for unknown tags), matching Swift `ProgramSessionController`.
- **Live host updates**: Push external state or async tool hydration without recompiling JS via `controller.updateProgramState(nextState)`, `controller.updateComponentResults(nextResults)`, and `controller.updateHostContext({ theme, breakpoint, locale })`.
- See [AssistantMessageView.tsx](../examples/chat-agent/apps/web/src/chat/AssistantMessageView.tsx) for a complete production reference including `<MessageBreak />` multi-bubble splitting, error fallback, and action routing.

---

## 3. Apple Platform Integration (SwiftPM)

Add the package to your Xcode project or `Package.swift` and link the umbrella **`IntelligentUI`** product:

### 1-Line SwiftUI Integration (`IntelligentUIView`)

```swift
import IntelligentUI

struct MessageCardView: View {
    let payload: UIProgramPayload
    let componentResults: [String: ComponentResultEnvelope]?
    let programState: [String: PropValue]?
    let onAction: @MainActor (ActionEnvelope) -> Void
    let onStateChange: @MainActor ([String: PropValue]) -> Void

    var body: some View {
        IntelligentUIView(
            payload: payload,
            componentResults: componentResults,
            programState: programState,
            onAction: onAction
        )
        .onProgramStateChange(onStateChange)
    }
}
```

When consuming SSE delta frames in your view model, use the built-in protocol merge helper instead of hand-rolling dictionary merges:

```swift
let merged = UIProgramPayload.merge(prior: currentPayload, incoming: incomingFrame)
```

`IntelligentUIView` handles the entire lifecycle out of the box:
- Pre-warmed singleton `JavaScriptCoreSandbox` execution (~0.5–1 ms per frame)
- Monotonic `payload.generation` updates via `updateGeneration` (**100% true incremental Tree Diff**, zero flicker, preserved local React `useState()` state)
- Live external `programState` syncing (without remounting) and automatic fresh initialization when a reused view switches to a new `payload.programId`
- Automatic Light/Dark, Dynamic Type, `horizontalSizeClass`, and `Locale` syncing via `updateHostContext`
- Interactive callback routing (`onCallback`), live state persistence (`onProgramStateChange`), async tool hydration (`componentResults`), and deterministic sandbox unmount on disappear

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
3. **Authenticated Media (`IntelligentUIImageLoader` & `MediaUrlPolicy`)**: Inject a custom `IntelligentUIImageLoader` for authenticated headers/cookies or local caches (with optional `imageCacheScope` UUID for value-type loaders), and configure `MediaUrlPolicy` to restrict external hosts in shared/read-only views.
4. **Action Handling (`onAction`)**: Handle validated `ActionEnvelope`s (`open_url`, `open_image_lightbox`, `issue_new_turn`, `copy`, `share`, or custom host action types).
5. **Async Data & State Sync**: Push tool results without recompiling JS via `await controller.updateComponentResults(["key": .resolved(state: ...)])` and sync external snapshots via `await controller.updateProgramState(nextState)`.
6. **Extended Primitives**: All 4 pure native extended primitives (`chart`, `map`, `svg`, `math`) are enabled by default and require zero WebViews; pass a custom `enabledExtendedPrimitives` set to opt out of any subset.

---

## 4. Run the Pi assistant

Follow the [Pi workspace guide](../examples/chat-agent/README.md) to install the app dependencies and configure model access. From the SDK root, run `npm run agent` for the Pi server and Web app or `npm run agent:ios` to build the iOS client. The model and tool loop runs in Pi. The server streams Restricted MDX through the compiler and sends compiled programs to both clients. Run `npm run test:agent` for integration tests.

---

## 5. Interactive Workbench & Visual Review Workflow

### Native macOS 3-Pane Primitive & Component Studio (`IUIGallery`)

```bash
npm run gallery
```

Builds the JavaScriptCore compiler bundle and catalog, then launches [Gallery](../examples/gallery/README.md). Explore 12 featured shopping and editorial scenes with three examples each, the 18 technical scenes, 32 primitives and five host components. Edit MDX in the inspector and press ⌘↩ to preview. Use `npm run test:gallery` for the fixed regression checks.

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

Exports the home screen and the default presentation of all 30 scenes in light and dark appearances on an iOS simulator. Keep the `screenshots` directory next to the HTML file. For open-ended generation from natural-language tasks see [Eval](../evals/README.md).

### Full Cross-Language Verification Gate

```bash
node scripts/verify.mjs
```

Runs runtime bundle sync, `scripts/check-architecture.mjs` (import boundaries, 32-primitive tag/prop/enum/internal-prop SSOT sync, SHA-256 parity, localization hygiene, file-length budgets), strict TypeScript build + unit/conformance tests, and SwiftPM tests.
