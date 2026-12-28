# `@intelligent-ui/web`

Symmetric Web target matching the 3-layer architecture of `swift/` and `android/`:

- `src/core/`: Pure TypeScript `WebVirtualSurfaceStore`, 6-op `UIWriteOp` applier (monotonic `generation` + Stale-While-Error `SurfaceState`), `WebThemeTokens`, `resolveVerticalSpacing` / `resolveHorizontalSpacing` (`auto-spacing`), `parseDeclarativeAction`, and `exportMarkdown()`. **Zero React or DOM imports.**
- `src/sandbox/`: `EmbeddedWebSandboxHost` & `WebProgramSessionController` with synchronous frame-0 fast-path for `mode: "static"` payloads and isolated sandbox execution for `mode: "interactive"` programs.
- `src/components/`: Framework-agnostic React-compatible `renderStoreToVNode` and zero-XSS HTML serializer `renderStoreToHtml` covering all 31 Core + 6 Extended = 37 pure native primitives (`card`, `col`/`row` with orthogonal layout props, inline `text` spans, dashed `divider`, declarative `action` buttons with `iconStart`/`iconEnd`, `carousel`, `table`, `slider` marks, `popover`, `collapsible`, `svg`, `math`, `chart`, `map`, `progress`, and `timeline`).
