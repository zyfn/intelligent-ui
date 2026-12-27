# Android Target

Symmetric 3-layer Gradle module layout mirroring `swift/` and `packages/web/`:

- `:core` (`android/core/`): Pure Kotlin/JVM `VirtualNodeStore`, 6-op `PatchOp` applier, `WidgetStateValidator`, `ThemeTokens` (`auto-spacing`), and `copySemantics`. **MUST NOT import `android.*` or Jetpack Compose.**
- `:sandbox` (`android/sandbox/`): Singleton background-thread QuickJS/V8 sandbox embedding `packages/sandbox-runtime/dist/sandbox-runtime.js`, with 33 frozen built-ins, 4 blocked function constructors, and `STEP_LIMIT_EXCEEDED` handling.
- `:components` (`android/components/`): Jetpack Compose implementation of the 30 Core + 5 Extended primitives, optimistic input synchronization, and native `auto-spacing`.
