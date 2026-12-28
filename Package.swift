// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "intelligent-ui",
    platforms: [
        .iOS(.v17),
        .macOS(.v14)
    ],
    products: [
        .library(name: "IntelligentUICore", targets: ["IntelligentUICore"]),
        .library(name: "IntelligentUISandbox", targets: ["IntelligentUISandbox"]),
        .library(name: "IntelligentUIComponents", targets: ["IntelligentUIComponents"])
    ],
    targets: [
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
                .copy("Resources/WeatherIcons")
            ]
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
