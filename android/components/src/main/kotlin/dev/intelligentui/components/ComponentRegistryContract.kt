package dev.intelligentui.components

/**
 * Jetpack Compose 28 Core + 5 Extended primitive renderer contract.
 * Mirrors `IntelligentUIComponents` on iOS and `packages/web/src/components`.
 */
interface ComponentRegistryContract {
    val supportedPrimitives: Set<String>
}
