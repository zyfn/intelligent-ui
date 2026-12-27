package dev.intelligentui.sandbox

/**
 * Singleton QuickJS/V8 background sandbox contract.
 * Mirrors `IntelligentUISandbox` on iOS and `packages/web/src/sandbox`.
 */
interface SandboxHostContract {
    suspend fun unmount(contextId: String)
}
