import MapKit

enum MapPinGroup {
    private struct Cell: Hashable { let x: Int; let y: Int }

    static func cluster(_ coordinates: [CLLocationCoordinate2D], unitsPerPoint: Double) -> [[Int]] {
        let points = coordinates.map { MKMapPoint(MapCameraGeometry.projectable($0)) }
        guard let first = points.first else { return [] }
        let world = MKMapRect.world.width
        let step = max(0.0001, unitsPerPoint.isFinite ? unitsPerPoint * 42 : 0)
        var cells: [Cell: [Int]] = [:]
        var groups: [[Int]] = []
        for (index, point) in points.enumerated() {
            // Unwrap the date line around the first point in the itinerary.
            var x = point.x - first.x
            if x > world / 2 { x -= world }
            if x < -world / 2 { x += world }
            let column = Int(floor(x / step)), row = Int(floor(point.y / step))
            var match: Int?
            var distance = Double.infinity
            for i in (column-1)...(column+1) {
                for j in (row-1)...(row+1) {
                    guard let candidates = cells[Cell(x: i, y: j)] else { continue }
                    for k in candidates {
                        let anchor = points[groups[k][0]]
                        let dx = abs(anchor.x - point.x)
                        let dy = abs(anchor.y - point.y)
                        let d = hypot(min(dx, world-dx), dy)
                        if d < step && d < distance { distance = d; match = k }
                    }
                }
            }
            if let match {
                groups[match].append(index)
            } else {
                cells[Cell(x: column, y: row), default: []].append(groups.count)
                groups.append([index])
            }
        }
        return groups
    }
}

/// Endpoints convey order when a standalone track has no named markers.
/// Zoomed-out endpoints can coincide, even across the date line. Anchor the
/// combined symbol at an actual endpoint rather than inventing a midpoint.
struct MapEndpoint: Identifiable {
    let id: Int
    let coordinate: CLLocationCoordinate2D
    let isStart: Bool
    let isEnd: Bool

    static func markers(for routes: [MapRouteSpec], unitsPerPoint: Double) -> [Self] {
        let points = routes.flatMap { route -> [CLLocationCoordinate2D] in
            guard let first = route.direct.first, let last = route.direct.last else { return [] }
            return [first.location, last.location]
        }
        return MapPinGroup.cluster(points, unitsPerPoint: unitsPerPoint).map { group in
            let anchor = group[0]
            return Self(id: anchor, coordinate: points[anchor],
                        isStart: group.contains { $0.isMultiple(of: 2) },
                        isEnd: group.contains { !$0.isMultiple(of: 2) })
        }
    }

    func label(_ strings: IntelligentUIStrings) -> String {
        if isStart && isEnd { return strings.mapStart + "·" + strings.mapEnd }
        return isStart ? strings.mapStart : strings.mapEnd
    }
}
