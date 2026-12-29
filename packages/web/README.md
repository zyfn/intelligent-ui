# `@intelligent-ui/web`

Symmetric Web target matching the 3-layer architecture of `swift/` and `android/`:

- `src/core/`: Pure TypeScript `WebVirtualSurfaceStore`, 6-op `UIWriteOp` applier (monotonic `generation` + Stale-While-Error `SurfaceState`), `WebThemeTokens`, `resolveVerticalSpacing` / `resolveHorizontalSpacing` (`auto-spacing`), `parseDeclarativeAction`, and `exportMarkdown()`. **Zero React or DOM imports.**
- `src/sandbox/`: `EmbeddedWebSandboxHost` & `WebProgramSessionController` executing every compiled `UIProgramPayload` through a single unified sandbox pipeline with automatic incremental Tree Diff (`PatchOp[]`).
- `src/components/`: Framework-agnostic React-compatible `renderStoreToVNode` and zero-XSS HTML serializer `renderStoreToHtml` covering all 28 Core + 5 Extended = 33 pure native primitives (`card`, `col`/`row` with orthogonal layout props, inline `text` spans, dashed `divider`, `message-break`, declarative `action` buttons with `iconStart`/`iconEnd`, `carousel`, `table`, `slider` marks, `svg`, `math`, `chart`, `map`, and `timeline`).
