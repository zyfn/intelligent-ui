# `@intelligent-ui/web`

Symmetric Web target matching the 3-layer architecture of `swift/`:

- `src/core/`: Pure TypeScript `WebThemeTokens`, `resolveVerticalSpacing` / `resolveHorizontalSpacing` (`auto-spacing`), `parseDeclarativeAction`, and semantic color resolution. **Zero React or DOM imports.**
- `src/sandbox/`: `WebWorkerSandboxHost`, `IsolatedNodeVmSandboxHost`, `EmbeddedWebSandboxHost`, and `WebProgramSessionController` executing every compiled `UIProgramPayload` through a single unified sandbox pipeline with automatic incremental Tree Diff (`PatchOp[]`), deduplicated `definitions`, and `widgetState` persistence.
- `src/components/`: Framework-agnostic React-compatible `renderStoreToVNode` and zero-XSS HTML serializer `renderStoreToHtml` covering all 28 Core + 5 Extended = 33 pure native primitives (`card`, `col`/`row`, inline `text` spans, dashed `divider`, `message-break`, declarative `action` buttons with `iconStart`/`iconEnd`, `carousel`, `table`, `slider` marks, `svg`, `math`, `chart`, `map`, and `timeline`).
