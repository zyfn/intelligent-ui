package dev.intelligentui.core

/**
 * Pure Kotlin core contract (zero Android / Compose dependencies).
 * Mirrors `IntelligentUICore` on iOS and `packages/web/src/core`.
 */
interface VirtualNodeStoreContract {
    val generation: Int
    fun exportMarkdown(): String
}
