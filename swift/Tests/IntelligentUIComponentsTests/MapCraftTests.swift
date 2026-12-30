import IntelligentUICore
import MapKit
import Testing
@testable import IntelligentUIComponents

@Test("Overlapping coordinates stay reachable and separate naturally as the camera zooms")
func clusterByScreenDistance() {
    let a = CLLocationCoordinate2D(latitude: 30.254, longitude: 120.147)
    let b = CLLocationCoordinate2D(latitude: 30.2541, longitude: 120.1471)
    let c = CLLocationCoordinate2D(latitude: 30.267, longitude: 120.14)
    let all = [a,a,b,c]
    #expect(MapPinGroup.cluster(all, unitsPerPoint: 12) == [[0,1,2],[3]])
    #expect(MapPinGroup.cluster(all, unitsPerPoint: 1) == [[0,1],[2],[3]])
    let dateLine = [CLLocationCoordinate2D(latitude:0,longitude:179.9999),
                    CLLocationCoordinate2D(latitude:0,longitude:-179.9999)]
    #expect(MapPinGroup.cluster(dateLine, unitsPerPoint: 10) == [[0,1]])
    #expect(MapPinGroup.cluster([],unitsPerPoint:0).isEmpty)
}

@Test("Bare routes support real extents, malformed points never create an invented connection")
@MainActor
func standaloneRoutes() throws {
    let a:PropValue = .array([.number(30),.number(120)])
    let b:PropValue = .array([.number(30.01),.number(120.01)])
    let invalid:PropValue = .array([.number(120),.number(30)])
    let node = VirtualElementNode(id: 1, type: "map", props:[
        "routes":.array([.object(["mode":.string("line"),"points":.array([a,b])]),
                         .object(["mode":.string("line"),"points":.array([a,invalid,b])])])
    ])
    let map = MapPrimitiveView(element:node,config:.init())
    let routes = map.parseRoutes(crs:"gcj02",places:[])
    #expect(routes.count == 1)
    let route = try #require(routes.first)
    #expect(route.direct.count == 2)
    let rect = try #require(MapCameraGeometry.overviewRect(for:route.direct.map(\.location),
                    viewport:CGSize(width:280,height:160),labelHeight:0))
    for point in route.direct { #expect(rect.contains(MKMapPoint(point.location))) }
    let request = MapRouteRequest(routes:routes,displayCRS:"gcj02")
    let resolver = MapRouteResolver()
    resolver.load(request)
    #expect(resolver.isSchematic(route,request:request))
}

@Test("Unconfirmed directions never draw a straight road, explicit geometry keeps ordered endpoints")
@MainActor
func routeTrust() async throws {
    let start = MapRouteCoord(latitude: 45.04, longitude: 5.04)
    let end = MapRouteCoord(latitude: 45.12, longitude: 5.12)
    let mid = MapRouteCoord(latitude: 45.11, longitude: 5.06)
    func route(_ mode: MapRouteMode, _ line: [MapRouteCoord]) -> MapRouteSpec {
        MapRouteSpec(id: 7, group: nil, mode: mode, direct: line, routing: line)
    }
    let leg = route(.walking, [start, end])
    let request = MapRouteRequest(routes: [leg], displayCRS: "wgs84")
    let resolver = MapRouteResolver(debounceNanoseconds: 0) { _, _, _ in
        MapDirectionLegOperation(calculate: {
            var points = [start.location, mid.location, end.location]
            return MKPolyline(coordinates: &points, count: points.count)
        }, cancel: {})
    }
    #expect(resolver.displayPaths(for: leg, request: request).isEmpty)
    #expect(resolver.notice(for: request, strings: .english) == IntelligentUIStrings.english.mapUnverified)
    resolver.load(request)
    for _ in 0..<100 {
        if resolver.notice(for: request, strings: .english) == nil { break }
        try await Task.sleep(for: .milliseconds(10))
    }
    #expect(resolver.displayPaths(for: leg, request: request).first?.count == 3)
    #expect(resolver.notice(for: request, strings: .english) == nil)
    let revised = route(.driving, [end, start])
    let pending = MapRouteRequest(routes: [revised], displayCRS: "wgs84")
    #expect(resolver.displayPaths(for: revised, request: pending).isEmpty)
    resolver.cancel()
    #expect(resolver.displayPaths(for: leg, request: request).isEmpty)
    let line = route(.line, [start, end])
    let sketch = MapRouteRequest(routes: [line], displayCRS: "wgs84")
    #expect(resolver.displayPaths(for: line, request: sketch) == [[start, end]])
    #expect(resolver.notice(for: sketch, strings: .english) == IntelligentUIStrings.english.mapSketch)
    let pins = MapEndpoint.markers(for: [line], unitsPerPoint: 10)
    #expect(pins.map { $0.label(.english) } == ["A", "B"])
    let loop = route(.line, [start, end, start])
    let combined = MapEndpoint.markers(for: [loop], unitsPerPoint: 10)
    #expect(combined.map { $0.label(.english) } == ["A·B"])
}

@Test("MapPrimitiveView honors per-marker CRS overrides alongside hydrated imageUrl and url")
@MainActor
func perMarkerCRSAndHydratedMedia() throws {
    let lat = 30.254
    let lng = 120.147
    let node = VirtualElementNode(id: 1, type: "map", props: [
        "crs": .string("gcj02"),
        "markers": .array([
            .object([
                "id": .string("h1"),
                "lat": .number(lat),
                "lng": .number(lng),
                "title": .string("West Lake Hotel"),
                "imageUrl": .string("https://cdn.example/hotel.jpg"),
                "url": .string("https://book.example/hotel"),
            ]),
            .object([
                "id": .string("station"),
                "lat": .number(lat),
                "lng": .number(lng),
                "crs": .string("wgs84"),
                "title": .string("East Station"),
            ]),
        ]),
    ])
    let map = MapPrimitiveView(element: node, config: .init())
    let places = map.parseMarkers(crs: "gcj02")
    #expect(places.count == 2)
    let gcjPlace = try #require(places.first)
    let wgsPlace = try #require(places.last)
    #expect(gcjPlace.imageURL?.absoluteString == "https://cdn.example/hotel.jpg")
    #expect(gcjPlace.detailURL == "https://book.example/hotel")
    // Same numeric China lat/lng with different per-marker CRS must map to distinct display coordinates
    #expect(abs(gcjPlace.coordinate.latitude - lat) < 1e-6)
    #expect(abs(wgsPlace.coordinate.longitude - lng) > 0.001)
}
