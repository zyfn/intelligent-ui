// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "intelligent-ui",
    platforms: [
        .iOS(.v17),
        .macOS(.v14)
    ],
    products: [
        .library(name: "IntelligentUI", targets: ["IntelligentUI"]),
        .library(name: "IntelligentUICore", targets: ["IntelligentUICore"]),
        .library(name: "IntelligentUISandbox", targets: ["IntelligentUISandbox"]),
        .library(name: "IntelligentUIComponents", targets: ["IntelligentUIComponents"])
    ],
    targets: [
        .target(
            name: "IntelligentUI",
            dependencies: ["IntelligentUICore", "IntelligentUISandbox", "IntelligentUIComponents"],
            path: "swift/Sources/IntelligentUI"
        ),
        .target(
            name: "IntelligentUICore",
            path: "swift/Sources/IntelligentUICore"
        ),
        .target(
            name: "IntelligentUISandbox",
            dependencies: ["IntelligentUICore"],
            path: "swift/Sources/IntelligentUISandbox",
            resources: [
                .process("Resources")
            ]
        ),
        .target(
            name: "IntelligentUIComponents",
            dependencies: ["IntelligentUICore"],
            path: "swift/Sources/IntelligentUIComponents",
            resources: [
                .copy("Resources/WeatherIcons"),
                .process("Resources/lucide-icons.json"),
                .process("Resources/Lucide-LICENSE.txt")
            ]
        ),
        .testTarget(
            name: "IntelligentUITests",
            // These tests hold value snapshots from the re-exported modules.
            // Rebuild them even when only a dependency changes its layout.
            dependencies: ["IntelligentUI", "IntelligentUICore", "IntelligentUISandbox", "IntelligentUIComponents"],
            path: "swift/Tests/IntelligentUITests"
        ),
        .testTarget(
            name: "IntelligentUICoreTests",
            dependencies: ["IntelligentUICore"],
            path: "swift/Tests/IntelligentUICoreTests"
        ),
        .testTarget(
            name: "IntelligentUISandboxTests",
            dependencies: ["IntelligentUICore", "IntelligentUISandbox"],
            path: "swift/Tests/IntelligentUISandboxTests"
        ),
        .testTarget(
            name: "IntelligentUIComponentsTests",
            dependencies: ["IntelligentUICore", "IntelligentUIComponents"],
            path: "swift/Tests/IntelligentUIComponentsTests"
        )
    ]
)
