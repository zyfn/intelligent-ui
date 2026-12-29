import Foundation
import GalleryShared
import IntelligentUICore
import Testing

@Test("GalleryCatalogLoader decodes real Schema v2 catalog with 33 primitives, 4 host components, and 18 scenes")
func galleryCatalogDecodesRealSchemaV2() throws {
    let catalog = try GalleryCatalogLoader.load()
    #expect(catalog.schemaVersion == 2)
    let primitiveTags = PrimitiveTag.allCases.map(\.rawValue).sorted()
    #expect(catalog.coveredPrimitives.sorted() == primitiveTags)
    #expect(catalog.components.map(\.tag).sorted() == primitiveTags)
    #expect(catalog.hostComponents.count == 4)
    #expect(catalog.items.count == 18)
    #expect(catalog.componentGroups().count == 4)
    #expect(!catalog.hostComponentGroups().isEmpty)

    let colDoc = try #require(catalog.components.first { $0.tag == "col" })
    #expect(colDoc.jsxName == "Col")
    #expect(colDoc.presets.count >= 2)
    #expect(colDoc.internalProps.contains("grow"))

    let expectedHostComponents = Set(["ProductCard", "TransportCard", "WeatherCard", "FollowUp"])
    let actualHostComponents = Set(catalog.hostComponents.map(\.jsxName))
    #expect(actualHostComponents == expectedHostComponents)
    for comp in catalog.hostComponents {
        #expect(!comp.presets.isEmpty, "Host component \(comp.jsxName) must expose at least one preset")
    }
}

@Test("GalleryLiveCompiler compiles MDX in-process via JavaScriptCore including streaming and INTERNAL_PROP_DISALLOWED errors")
func galleryLiveCompilerEndToEnd() async throws {
    // 1. Valid static MDX
    let staticRes = await GalleryLiveCompiler.shared.compile(
        mdx: #"<Card><Title level={2}>Live Workbench</Title><Text>Compiled in JSC</Text></Card>"#,
        programId: "test-static",
        generation: 1
    )
    switch staticRes {
    case let .success(ok):
        #expect(!ok.payload.code.isEmpty)
    case let .failure(err):
        Issue.record("Expected compile success, got \(err.formattedDiagnostic)")
    }

    // 2. Partial streaming MDX auto-closes cleanly
    let streamRes = await GalleryLiveCompiler.shared.compile(
        mdx: #"<Card><Title level={2}>Streaming"#,
        programId: "test-stream",
        generation: 2,
        streaming: true
    )
    switch streamRes {
    case let .success(ok):
        #expect(ok.wasAutoClosed == true)
    case let .failure(err):
        Issue.record("Expected streaming compile success, got \(err.formattedDiagnostic)")
    }

    // 3. LLM-strict rejects internal prop with pinpoint (line, column)
    let macroErrRes = await GalleryLiveCompiler.shared.compile(
        mdx: "<Row grow={true}><Text>No</Text></Row>",
        programId: "test-macro-err",
        generation: 3
    )
    switch macroErrRes {
    case .success:
        Issue.record("Expected INTERNAL_PROP_DISALLOWED failure for <Row grow={true}>")
    case let .failure(err):
        #expect(err.code == "INTERNAL_PROP_DISALLOWED")
        #expect(err.line != nil)
    }
}

@Test("GalleryDemoImageLoader renders all 7 offline editorial PNG artworks and fails closed on missing")
func galleryDemoImageLoaderOfflineArtworks() async throws {
    let slugs = [
        "lamp-top", "espresso-top", "headphones-top",
        "chair-portrait", "camera-portrait", "studio-square", "coastal-wide",
    ]
    for slug in slugs {
        let url = try #require(URL(string: "https://gallery.intelligent-ui.local/media/\(slug)"))
        let data = try await GalleryDemoImageLoader.shared.loadImageData(from: url)
        #expect(data.count > 4_000, "Expected crisp PNG for \(slug)")
        #expect(data.prefix(4) == Data([0x89, 0x50, 0x4E, 0x47]), "Expected PNG header for \(slug)")
    }

    let missingURL = try #require(URL(string: "https://gallery.intelligent-ui.local/media/missing"))
    await #expect(throws: Error.self) {
        _ = try await GalleryDemoImageLoader.shared.loadImageData(from: missingURL)
    }
}

@Test("GalleryLiveCompiler compiles standard Tier-2 host components in-process via JavaScriptCore")
func galleryLiveCompilerCompilesStandardHostComponents() async throws {
    let catalog = try GalleryCatalogLoader.load()
    #expect(catalog.hostComponents.count == 4)

    let dataSeparatedComponents = Set(["ProductCard", "TransportCard", "WeatherCard"])
    for comp in catalog.hostComponents {
        let firstPreset = try #require(comp.presets.first)
        if dataSeparatedComponents.contains(comp.jsxName) {
            #expect(firstPreset.payload.componentResults != nil, "Data-separated host component \(comp.jsxName) preset must carry out-of-band componentResults")
        }
        let compiled = await GalleryLiveCompiler.shared.compile(
            mdx: firstPreset.mdx,
            programId: "test-host-\(comp.tag)",
            generation: 1,
            componentResults: firstPreset.payload.componentResults
        )
        switch compiled {
        case let .success(ok):
            #expect(!ok.payload.code.isEmpty, "Expected compiled JS code for host component \(comp.jsxName)")
            if dataSeparatedComponents.contains(comp.jsxName) {
                #expect(ok.payload.componentResults == firstPreset.payload.componentResults, "Live compiler must preserve componentResults for \(comp.jsxName)")
            }
        case let .failure(err):
            Issue.record("Failed to live-compile host component \(comp.jsxName): \(err.formattedDiagnostic)")
        }
    }
}
