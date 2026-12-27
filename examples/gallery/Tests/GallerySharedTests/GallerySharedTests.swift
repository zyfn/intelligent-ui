import Foundation
import GalleryShared
import IntelligentUICore
import Testing

@Test("GalleryCatalogLoader decodes real Schema v2 catalog with 35 components and 20 scenes")
func galleryCatalogDecodesRealSchemaV2() throws {
    let catalog = try GalleryCatalogLoader.load()
    #expect(catalog.schemaVersion == 2)
    #expect(catalog.coveredPrimitives.count == 35)
    #expect(catalog.components.count == 35)
    #expect(catalog.items.count == 20)
    #expect(catalog.prebundledMacros["ShowcasePromoCard"] != nil)
    #expect(catalog.componentGroups().count == 4)

    let colDoc = try #require(catalog.components.first { $0.tag == "col" })
    #expect(colDoc.jsxName == "Col")
    #expect(colDoc.presets.count >= 2)
    #expect(colDoc.macroOnlyProps.contains("grow"))
}

@Test("GalleryLiveCompiler compiles MDX in-process via JavaScriptCore including streaming and MACRO_ONLY_PROP errors")
func galleryLiveCompilerEndToEnd() async throws {
    // 1. Valid static MDX
    let staticRes = await GalleryLiveCompiler.shared.compile(
        mdx: #"<Card><Title level={2}>Live Workbench</Title><Text>Compiled in JSC</Text></Card>"#,
        programId: "test-static",
        generation: 1
    )
    switch staticRes {
    case let .success(ok):
        if case let .staticOps(ops) = ok.payload.body {
            #expect(!ops.isEmpty)
        } else {
            Issue.record("Expected staticOps payload for stateless MDX")
        }
    case let .failure(err):
        Issue.record("Expected static compile success, got \(err.formattedDiagnostic)")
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

    // 3. LLM-strict rejects macro-only prop with pinpoint (line, column)
    let macroErrRes = await GalleryLiveCompiler.shared.compile(
        mdx: "<Row grow={true}><Text>No</Text></Row>",
        programId: "test-macro-err",
        generation: 3
    )
    switch macroErrRes {
    case .success:
        Issue.record("Expected MACRO_ONLY_PROP failure for <Row grow={true}>")
    case let .failure(err):
        #expect(err.code == "MACRO_ONLY_PROP")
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
