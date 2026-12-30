// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "ExampleMedia",
    products: [.library(name: "ExampleMedia", targets: ["ExampleMedia"])],
    targets: [.target(name: "ExampleMedia", path: ".", sources: ["ExampleMedia.swift"],
                      resources: [.copy("Photography")])]
)
