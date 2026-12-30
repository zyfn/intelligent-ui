// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "IUIGallery",
    platforms: [
        .macOS(.v14),
        .iOS(.v17)
    ],
    products: [
        .library(name: "GalleryShared", targets: ["GalleryShared"]),
        .executable(name: "IUIGallery", targets: ["IUIGallery"])
    ],
    dependencies: [
        .package(name: "intelligent-ui", path: "../.."),
        .package(path: "../shared/Media")
    ],
    targets: [
        .target(
            name: "GalleryShared",
            dependencies: [
                .product(name: "ExampleMedia", package: "Media"),
                .product(name: "IntelligentUICore", package: "intelligent-ui"),
                .product(name: "IntelligentUISandbox", package: "intelligent-ui"),
                .product(name: "IntelligentUIComponents", package: "intelligent-ui")
            ],
            path: ".",
            exclude: [
                "IUIGallery.xcodeproj",
                "Sources/IUIGalleryApp",
                "Sources/IUIGalleryiOSApp",
                "Tests",
                "scripts",
                "README.md",
                "Package.swift"
            ],
            sources: ["Sources/GalleryShared"],
            resources: [
                .copy("Resources/gallery-catalog.json"),
                .copy("Resources/compiler-bundle.js")
            ]
        ),
        .executableTarget(
            name: "IUIGallery",
            dependencies: [
                "GalleryShared",
                .product(name: "IntelligentUICore", package: "intelligent-ui"),
                .product(name: "IntelligentUISandbox", package: "intelligent-ui"),
                .product(name: "IntelligentUIComponents", package: "intelligent-ui")
            ],
            path: "Sources/IUIGalleryApp"
        ),
        .testTarget(
            name: "GallerySharedTests",
            dependencies: [
                "GalleryShared",
                .product(name: "IntelligentUICore", package: "intelligent-ui")
            ],
            path: "Tests/GallerySharedTests"
        )
    ]
)
