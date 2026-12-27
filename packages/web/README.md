# `@intelligent-ui/web`

Symmetric Web target matching the 3-layer architecture of `swift/` and `android/`:

- `src/core/`: Pure TypeScript `WebVirtualSurfaceStore`, 6-op `UIWriteOp` applier (monotonic `generation` + Stale-While-Error `SurfaceState`), `WebThemeTokens`, `resolveVerticalSpacing` / `resolveHorizontalSpacing` (`auto-spacing`), `parseDeclarativeAction`, and `exportMarkdown()`. **Zero React or DOM imports.**
- `src/sandbox/`: `EmbeddedWebSandboxHost` & `WebProgramSessionController` with synchronous frame-0 fast-path for `mode: "static"` payloads and isolated sandbox execution for `mode: "interactive"` programs.
- `src/components/`: Framework-agnostic React-compatible `renderStoreToVNode` and zero-XSS HTML serializer `renderStoreToHtml` covering all 30 Core + 5 Extended = 35 primitives (`card`, `col`/`row` with orthogonal layout props, inline `text` spans, dashed `divider`, declarative `action` buttons, `carousel`, `table`, `slider` marks, `popover`, `svg`, `math`, `chart`, `map`, and opt-in `html-view`).
