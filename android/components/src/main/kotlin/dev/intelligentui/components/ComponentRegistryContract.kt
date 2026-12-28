package dev.intelligentui.components

/**
 * Jetpack Compose 31 Core + 6 Extended primitive renderer contract.
 * Mirrors `IntelligentUIComponents` on iOS and `packages/web/src/components`.
 */
interface ComponentRegistryContract {
    val supportedPrimitives: Set<String>
}
