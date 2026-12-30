import Combine
import Foundation
import IntelligentUICore
import MapKit
import SwiftUI

enum MapRouteMode: String, Equatable, Hashable {
    case line
    case walking
    case driving

    var usesDirections: Bool { self == .walking || self == .driving }

    init(parsing raw: String?) {
        switch raw?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "walking", "walk", "foot": self = .walking
        case "driving", "drive", "car", "automobile": self = .driving
        default: self = .line
        }
    }
}

struct MapRouteCoord: Hashable, Sendable {
    let latitude: Double
    let longitude: Double

    init(_ coord: CLLocationCoordinate2D) {
        latitude = coord.latitude
        longitude = coord.longitude
    }

    init(latitude: Double, longitude: Double) {
        self.latitude = latitude
        self.longitude = longitude
    }

    var location: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
    }
}

struct MapRouteSpec: Identifiable, Equatable {
    let id: Int
    let group: String?
    let mode: MapRouteMode
    let color: String?
    let direct: [MapRouteCoord]
    let routing: [MapRouteCoord]

    init(
        id: Int,
        group: String?,
        mode: MapRouteMode,
        color: String? = nil,
        direct: [MapRouteCoord],
        routing: [MapRouteCoord]
    ) {
        self.id = id
        self.group = group
        self.mode = mode
        self.color = color
        self.direct = direct
        self.routing = routing
    }

    func resolvedStrokeColor(tokens: ThemeTokens, fallback: Color) -> Color {
        guard let raw = color, !raw.isEmpty else { return fallback }
        if let rgba = SvgPathParser.parseColorRGBA(raw) {
            return Color(red: rgba.r, green: rgba.g, blue: rgba.b, opacity: rgba.a)
        }
        switch raw.lowercased() {
        case "info", "warning", "danger", "success", "discovery", "highlight", "secondary", "tertiary":
            return tokens.semanticForegroundColor(for: raw.lowercased())
        default:
            return fallback
        }
    }
}

struct MapRouteRequest: Equatable {
    let routes: [MapRouteSpec]
    let displayCRS: String
}

enum MapCoordinateTransform {
    static func isMainlandChina(lat: Double, lng: Double) -> Bool {
        guard lat >= 18.15, lat <= 53.56, lng >= 73.55, lng <= 135.08 else { return false }
        if lat >= 21.8 && lat <= 25.4 && lng >= 119.9 && lng <= 122.2 { return false }
        if lat >= 22.05 && lat <= 22.56 && lng >= 113.52 && lng <= 114.45 { return false }
        if lat <= 41.0 && lng >= 124.3 { return false }
        return true
    }

    static func wgs84ToGcj02(lat: Double, lng: Double) -> CLLocationCoordinate2D {
        guard isMainlandChina(lat: lat, lng: lng) else {
            return CLLocationCoordinate2D(latitude: lat, longitude: lng)
        }
        let a = 6378245.0
        let ee = 0.00669342162296594323
        let x = lng - 105.0
        let y = lat - 35.0
        var dLat = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * sqrt(abs(x))
        dLat += (20.0 * sin(6.0 * x * .pi) + 20.0 * sin(2.0 * x * .pi)) * 2.0 / 3.0
        dLat += (20.0 * sin(y * .pi) + 40.0 * sin(y / 3.0 * .pi)) * 2.0 / 3.0
        dLat += (160.0 * sin(y / 12.0 * .pi) + 320.0 * sin(y * .pi / 30.0)) * 2.0 / 3.0
        var dLng = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * sqrt(abs(x))
        dLng += (20.0 * sin(6.0 * x * .pi) + 20.0 * sin(2.0 * x * .pi)) * 2.0 / 3.0
        dLng += (20.0 * sin(x * .pi) + 40.0 * sin(x / 3.0 * .pi)) * 2.0 / 3.0
        dLng += (150.0 * sin(x / 12.0 * .pi) + 300.0 * sin(x / 30.0 * .pi)) * 2.0 / 3.0
        let radLat = lat / 180.0 * .pi
        var magic = sin(radLat)
        magic = 1.0 - ee * magic * magic
        let sqrtMagic = sqrt(magic)
        dLat = (dLat * 180.0) / ((a * (1.0 - ee)) / (magic * sqrtMagic) * .pi)
        dLng = (dLng * 180.0) / (a / sqrtMagic * cos(radLat) * .pi)
        return CLLocationCoordinate2D(latitude: lat + dLat, longitude: lng + dLng)
    }

    /// Iterative inverse GCJ-02 -> WGS-84 (< 1e-9 deg accuracy) so `MKDirections` receives WGS-84 waypoints.
    static func gcj02ToWgs84(lat: Double, lng: Double) -> CLLocationCoordinate2D {
        guard isMainlandChina(lat: lat, lng: lng) else {
            return CLLocationCoordinate2D(latitude: lat, longitude: lng)
        }
        var estimate = CLLocationCoordinate2D(latitude: lat, longitude: lng)
        for _ in 0..<10 {
            let projected = wgs84ToGcj02(lat: estimate.latitude, lng: estimate.longitude)
            let dLat = projected.latitude - lat
            let dLng = projected.longitude - lng
            estimate.latitude -= dLat
            estimate.longitude -= dLng
            if max(abs(dLat), abs(dLng)) < 1e-9 { break }
        }
        return estimate
    }

    static func toDisplay(lat: Double, lng: Double, sourceCRS: String) -> CLLocationCoordinate2D {
        if sourceCRS.lowercased() == "wgs84" {
            return wgs84ToGcj02(lat: lat, lng: lng)
        }
        return CLLocationCoordinate2D(latitude: lat, longitude: lng)
    }

    static func toRoutingWgs84(lat: Double, lng: Double, sourceCRS: String) -> CLLocationCoordinate2D {
        if sourceCRS.lowercased() == "wgs84" {
            return CLLocationCoordinate2D(latitude: lat, longitude: lng)
        }
        return gcj02ToWgs84(lat: lat, lng: lng)
    }
}

struct MapDirectionLegOperation: Sendable {
    let calculate: @MainActor @Sendable () async throws -> MKPolyline?
    let cancel: @MainActor @Sendable () -> Void

    @MainActor
    static func live(mode: MapRouteMode, from: MapRouteCoord, to: MapRouteCoord) -> Self {
        let req = MKDirections.Request()
        req.source = MKMapItem(placemark: MKPlacemark(coordinate: from.location))
        req.destination = MKMapItem(placemark: MKPlacemark(coordinate: to.location))
        req.transportType = mode == .walking ? .walking : .automobile
        req.requestsAlternateRoutes = false
        let directions = MKDirections(request: req)
        return Self(
            calculate: { try await directions.calculate().routes.first?.polyline },
            cancel: { directions.cancel() }
        )
    }
}

/// Async road-polyline resolver matching `MKDirections` best practices:
/// <= 12 total legs, <= 3 concurrent leg queries, 8s timeout, LRU cache, and no fabricated roads.
@MainActor
final class MapRouteResolver: ObservableObject {
    static let maximumLegCount = 12
    static let maximumConcurrentLegs = 3
    private static let maximumLegVertices = 6_000
    private static let maximumRequestVertices = 24_000
    private static let maximumCachedLegs = 32
    private static let maximumCachedVertices = 48_000

    typealias OperationFactory = @MainActor @Sendable (MapRouteMode, MapRouteCoord, MapRouteCoord) -> MapDirectionLegOperation

    private struct LegKey: Hashable, Sendable {
        let mode: MapRouteMode
        let from: MapRouteCoord
        let to: MapRouteCoord
    }

    private struct ResolvedSnapshot {
        var request: MapRouteRequest?
        var roadsByRouteId: [Int: [[MapRouteCoord]]] = [:]
    }

    @Published private var snapshot = ResolvedSnapshot()
    private var generation = 0
    private var workTask: Task<Void, Never>?
    private var deadlineTask: Task<Void, Never>?
    private var cache: [LegKey: [MapRouteCoord]] = [:]
    private var cacheOrder: [LegKey] = []
    private var cachedVertices = 0
    private let debounceNanoseconds: UInt64
    private let timeoutNanoseconds: UInt64
    private let operationFactory: OperationFactory

    init(
        debounceNanoseconds: UInt64 = 350_000_000,
        timeoutNanoseconds: UInt64 = 8_000_000_000,
        operationFactory: OperationFactory? = nil
    ) {
        self.debounceNanoseconds = debounceNanoseconds
        self.timeoutNanoseconds = timeoutNanoseconds
        self.operationFactory = operationFactory ?? { MapDirectionLegOperation.live(mode: $0, from: $1, to: $2) }
    }

    deinit {
        workTask?.cancel()
        deadlineTask?.cancel()
    }

    func isSchematic(_ route: MapRouteSpec, request: MapRouteRequest) -> Bool {
        snapshot.request != request || snapshot.roadsByRouteId[route.id]?.isEmpty != false
    }

    func polylines(for route: MapRouteSpec, request: MapRouteRequest) -> [[MapRouteCoord]] {
        if snapshot.request == request, let resolved = snapshot.roadsByRouteId[route.id], !resolved.isEmpty {
            return resolved
        }
        return [route.direct]
    }

    /// Direct geometry remains useful for framing. It must not be painted
    /// over a real basemap as walking/driving directions while a leg is
    /// missing, expired, or belongs to a previous request.
    func displayPaths(for route: MapRouteSpec, request: MapRouteRequest) -> [[MapRouteCoord]] {
        guard !route.mode.usesDirections || !isSchematic(route, request: request) else { return [] }
        return polylines(for: route, request: request)
    }

    func notice(for request: MapRouteRequest, strings: IntelligentUIStrings) -> String? {
        if request.routes.contains(where: { $0.mode.usesDirections && isSchematic($0, request: request) }) {
            return strings.mapUnverified
        }
        if request.routes.contains(where: { $0.mode == .line }) { return strings.mapSketch }
        return nil
    }

    func load(_ request: MapRouteRequest) {
        guard snapshot.request != request else { return }
        retireWork()
        snapshot = ResolvedSnapshot(request: request)

        let directional = request.routes.filter { $0.mode.usesDirections && $0.routing.count >= 2 }
        guard !directional.isEmpty else { return }

        let totalLegs = directional.reduce(0) { $0 + ($1.routing.count - 1) }
        guard totalLegs <= Self.maximumLegCount else { return }

        // Instant cache hit path (e.g. toggling group filter or expanding to fullscreen)
        let allCached = directional.allSatisfy { route in
            zip(route.routing, route.routing.dropFirst()).allSatisfy { from, to in
                from == to || cache[LegKey(mode: route.mode, from: from, to: to)] != nil
            }
        }
        if allCached {
            var requestVertices = 0
            for route in directional {
                let specs = Array(zip(route.routing, route.routing.dropFirst()))
                var paths: [[MapRouteCoord]] = []
                for (from, to) in specs {
                    let legCoords = from == to ? [from, to] : (cached(LegKey(mode: route.mode, from: from, to: to)) ?? [])
                    guard legCoords.count >= 2 else { break }
                    requestVertices += legCoords.count
                    guard requestVertices <= Self.maximumRequestVertices else { return }
                    paths.append(legCoords)
                }
                if paths.count == specs.count {
                    snapshot.roadsByRouteId[route.id] = convertPaths(paths, displayCRS: request.displayCRS)
                }
            }
            return
        }

        let revision = generation
        let debounce = debounceNanoseconds
        let timeout = timeoutNanoseconds
        let factory = operationFactory

        workTask = Task { [weak self] in
            defer { self?.finish(revision) }
            if debounce > 0 {
                do { try await Task.sleep(nanoseconds: debounce) } catch { return }
            }
            guard self?.generation == revision, !Task.isCancelled else { return }

            self?.deadlineTask = Task { [weak self] in
                do { try await Task.sleep(nanoseconds: timeout) } catch { return }
                guard let self, self.generation == revision else { return }
                self.retireWork()
            }

            var requestVertices = 0
            for route in directional {
                guard self?.generation == revision, !Task.isCancelled else { return }
                let legSpecs = Array(zip(route.routing, route.routing.dropFirst()))
                var resolved = Array<[MapRouteCoord]?>(repeating: nil, count: legSpecs.count)
                var uncached: [Int] = []

                for (idx, (from, to)) in legSpecs.enumerated() {
                    let key = LegKey(mode: route.mode, from: from, to: to)
                    if let hit = self?.cached(key) {
                        resolved[idx] = hit
                    } else if from == to {
                        resolved[idx] = [from, to]
                    } else {
                        uncached.append(idx)
                    }
                }

                if !uncached.isEmpty {
                    let routeMode = route.mode
                    let uncachedLegs: [(Int, LegKey)] = uncached.map { idx in
                        let (from, to) = legSpecs[idx]
                        return (idx, LegKey(mode: routeMode, from: from, to: to))
                    }
                    let results: [(Int, LegKey, [MapRouteCoord]?)] = await withTaskGroup(
                        of: (Int, LegKey, [MapRouteCoord]?).self
                    ) { group in
                        var cursor = 0
                        let initial = min(Self.maximumConcurrentLegs, uncachedLegs.count)
                        while cursor < initial {
                            let (legIdx, key) = uncachedLegs[cursor]
                            cursor += 1
                            group.addTask {
                                let coords = await Self.executeLeg(key: key, factory: factory)
                                return (legIdx, key, coords)
                            }
                        }
                        var collected: [(Int, LegKey, [MapRouteCoord]?)] = []
                        while let item = await group.next() {
                            collected.append(item)
                            if item.2 == nil {
                                group.cancelAll()
                                break
                            }
                            if cursor < uncachedLegs.count && !Task.isCancelled {
                                let (legIdx, key) = uncachedLegs[cursor]
                                cursor += 1
                                group.addTask {
                                    let coords = await Self.executeLeg(key: key, factory: factory)
                                    return (legIdx, key, coords)
                                }
                            }
                        }
                        return collected
                    }
                    guard self?.generation == revision, !Task.isCancelled else { return }
                    for (legIdx, key, coords) in results {
                        if let coords {
                            self?.insert(coords, for: key)
                            resolved[legIdx] = coords
                        }
                    }
                }

                var paths: [[MapRouteCoord]] = []
                for maybe in resolved {
                    guard let coords = maybe else { break }
                    requestVertices += coords.count
                    guard requestVertices <= Self.maximumRequestVertices else { return }
                    paths.append(coords)
                }
                guard paths.count == legSpecs.count else { continue }
                if let self {
                    self.snapshot.roadsByRouteId[route.id] = self.convertPaths(paths, displayCRS: request.displayCRS)
                }
            }
        }
    }

    func cancel() {
        retireWork()
        if snapshot.request != nil {
            snapshot = ResolvedSnapshot()
        }
    }

    private func convertPaths(_ paths: [[MapRouteCoord]], displayCRS: String) -> [[MapRouteCoord]] {
        let _ = displayCRS
        return paths.map { leg in
            leg.map { pt in
                let display = MapCoordinateTransform.wgs84ToGcj02(lat: pt.latitude, lng: pt.longitude)
                return MapRouteCoord(display)
            }
        }
    }

    private func retireWork() {
        generation &+= 1
        workTask?.cancel()
        workTask = nil
        deadlineTask?.cancel()
        deadlineTask = nil
    }

    private func finish(_ revision: Int) {
        guard generation == revision else { return }
        deadlineTask?.cancel()
        deadlineTask = nil
        workTask = nil
    }

    private static func executeLeg(key: LegKey, factory: OperationFactory) async -> [MapRouteCoord]? {
        let op = factory(key.mode, key.from, key.to)
        let poly = try? await withTaskCancellationHandler(
            operation: { try await op.calculate() },
            onCancel: { Task { @MainActor in op.cancel() } }
        )
        return poly.flatMap(Self.extractCoords)
    }

    private static func extractCoords(_ polyline: MKPolyline) -> [MapRouteCoord]? {
        guard (2...maximumLegVertices).contains(polyline.pointCount) else { return nil }
        var coords = [CLLocationCoordinate2D](repeating: .init(), count: polyline.pointCount)
        polyline.getCoordinates(&coords, range: NSRange(location: 0, length: polyline.pointCount))
        guard coords.allSatisfy(CLLocationCoordinate2DIsValid) else { return nil }
        return coords.map(MapRouteCoord.init)
    }

    private func cached(_ key: LegKey) -> [MapRouteCoord]? {
        guard let hit = cache[key] else { return nil }
        cacheOrder.removeAll { $0 == key }
        cacheOrder.append(key)
        return hit
    }

    private func insert(_ coords: [MapRouteCoord], for key: LegKey) {
        if let existing = cache.removeValue(forKey: key) {
            cachedVertices = max(0, cachedVertices - existing.count)
            cacheOrder.removeAll { $0 == key }
        }
        cache[key] = coords
        cacheOrder.append(key)
        cachedVertices += coords.count
        while cacheOrder.count > Self.maximumCachedLegs || cachedVertices > Self.maximumCachedVertices {
            if let evicted = cache.removeValue(forKey: cacheOrder.removeFirst()) {
                cachedVertices = max(0, cachedVertices - evicted.count)
            }
        }
    }
}

/// Cached thumbnail view for `MapBottomPlaceCarousel` sharing `IUIImageCache` and `IntelligentUIImageLoader`.
struct MapCachedThumbnailView: View {
    let request: IUIImageCache.Request
    let side: CGFloat
    let placeholderFill: Color
    let imageLoader: any IntelligentUIImageLoader

    @State private var loaded: IUIPlatformImage?

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
        Group {
            if let img = loaded ?? IUIImageCache.shared.image(for: request) {
                IUIImageCache.swiftUIImage(img)
                    .resizable()
                    .scaledToFill()
            } else {
                placeholderFill
                    .overlay {
                        Image(systemName: "mappin.and.ellipse")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
            }
        }
        .frame(width: side, height: side)
        .clipShape(shape)
        .task(id: request) {
            IUIImageLoadCoordinator.inFlightCount += 1
            defer { IUIImageLoadCoordinator.inFlightCount = max(0, IUIImageLoadCoordinator.inFlightCount - 1) }
            do {
                let image = try await IUIImageCache.shared.load(request, from: imageLoader)
                try Task.checkCancellation()
                loaded = image
            } catch {
                // Keep quiet mappin placeholder on failure
            }
        }
    }
}

struct MapFrostedControlChrome: ViewModifier {
    let surfaceColor: Color
    let colorScheme: ColorScheme

    func body(content: Content) -> some View {
        let tint = surfaceColor.opacity(colorScheme == .dark ? 0.52 : 0.72)
        content
            .background {
                ZStack {
                    Circle().fill(.regularMaterial)
                    Circle().fill(tint)
                }
            }
            .overlay(Circle().stroke(Color.primary.opacity(0.08), lineWidth: 0.75).allowsHitTesting(false))
            .shadow(color: Color.black.opacity(0.08), radius: 6, y: 2)
    }
}

struct MapTeardropMarkerView: View {
    let title: String
    let number: Int
    let selected: Bool
    var showLabel: Bool = true
    let labelHeight: CGFloat

    @Environment(\.colorScheme) private var colorScheme

    nonisolated static let labelGap: CGFloat = 2
    nonisolated static let maximumLabelWidth: CGFloat = 146

    nonisolated static func pinWidth(selected: Bool) -> CGFloat { selected ? 36 : 29 }
    nonisolated static func pinHeight(selected: Bool) -> CGFloat { pinWidth(selected: selected) * 228.0 / 200.0 }
    nonisolated static var maximumPinHeight: CGFloat { pinHeight(selected: true) }

    nonisolated static func anchor(selected: Bool, labelHeight: CGFloat) -> UnitPoint {
        let h = pinHeight(selected: selected)
        guard labelHeight > 0 else { return UnitPoint(x: 0.5, y: 1.0) }
        return UnitPoint(x: 0.5, y: h / (h + labelGap + labelHeight))
    }

    var body: some View {
        let width = Self.pinWidth(selected: selected)
        let fill = selected ? Color.white : Color.black
        let ink = selected ? Color.black : Color.white
        let labelInk = colorScheme == .dark ? Color.white : Color.black
        let labelHalo = colorScheme == .dark ? Color.black : Color.white
        let pin = MapTeardropPinShape()

        VStack(spacing: showLabel ? Self.labelGap : 0) {
            ZStack(alignment: .top) {
                pin.fill(fill)
                    .overlay(pin.stroke(ink, lineWidth: 1.5))
                SwiftUI.Text("\(number)")
                    .font(.system(size: selected ? 16 : 13, weight: .medium))
                    .monospacedDigit()
                    .foregroundStyle(ink)
                    .frame(width: width, height: width)
            }
            .frame(width: width, height: Self.pinHeight(selected: selected))
            .shadow(color: Color.black.opacity(0.18), radius: 4, y: 2)

            if showLabel {
                SwiftUI.Text(verbatim: title)
                    .font(.system(size: 12, weight: selected ? .semibold : .medium))
                    .lineLimit(1)
                    .foregroundStyle(labelInk)
                    .padding(.horizontal, 2)
                    .frame(height: labelHeight)
                    .frame(maxWidth: selected ? Self.maximumLabelWidth : 116)
                    .fixedSize(horizontal: true, vertical: false)
                    .shadow(color: labelHalo, radius: 1.5, x: 0, y: 0)
                    .shadow(color: labelHalo, radius: 1.5, x: 0, y: 0)
                    .shadow(color: labelHalo.opacity(0.9), radius: 3, x: 0, y: 0)
            }
        }
        .frame(minWidth: 44)
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(number). \(title)")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

private struct MapTeardropPinShape: Shape {
    func path(in rect: CGRect) -> Path {
        func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: rect.minX + rect.width * x / 200.0, y: rect.minY + rect.height * y / 228.0)
        }
        var path = Path()
        path.move(to: pt(99.5556, 0))
        path.addCurve(to: pt(0, 99.0293), control1: pt(44.5724, 0.071111), control2: pt(0, 44.3733))
        path.addCurve(to: pt(92.5724, 226.361), control1: pt(0, 177.607), control2: pt(71.3956, 217.173))
        path.addCurve(to: pt(98.3182, 227.556), control1: pt(94.4071, 227.157), control2: pt(96.3698, 227.556))
        path.addCurve(to: pt(99.5556, 227.428), control1: pt(98.7307, 227.556), control2: pt(99.1431, 227.47))
        path.addCurve(to: pt(100.793, 227.556), control1: pt(99.968, 227.456), control2: pt(100.38, 227.556))
        path.addCurve(to: pt(106.539, 226.361), control1: pt(102.741, 227.556), control2: pt(104.704, 227.157))
        path.addCurve(to: pt(199.111, 99.0293), control1: pt(127.716, 217.188), control2: pt(199.111, 177.607))
        path.addCurve(to: pt(99.5556, 0), control1: pt(199.111, 44.3733), control2: pt(154.553, 0.071111))
        path.closeSubpath()
        return path
    }
}

enum MapCameraGeometry {
    private static let minimumSpan: CLLocationDistance = 900

    static func projectable(_ coord: CLLocationCoordinate2D) -> CLLocationCoordinate2D {
        CLLocationCoordinate2D(
            latitude: min(85.05112878, max(-85.05112878, coord.latitude)),
            longitude: coord.longitude
        )
    }

    static func focusSpan(
        for target: CLLocationCoordinate2D,
        among others: [CLLocationCoordinate2D]
    ) -> CLLocationDistance {
        let origin = CLLocation(latitude: target.latitude, longitude: target.longitude)
        let distances = others.lazy
            .map { origin.distance(from: CLLocation(latitude: $0.latitude, longitude: $0.longitude)) }
            .filter { $0 > 0 && $0.isFinite }
            .sorted()
        guard let closest = distances.first else { return 1_600 }
        let mid = distances.count / 2
        let median = (distances[(distances.count - 1) / 2] + distances[mid]) / 2
        return min(35_000, max(minimumSpan, closest * 0.45 + median * 0.25))
    }

    static func overviewRect(
        for coordinates: [CLLocationCoordinate2D],
        viewport: CGSize,
        labelHeight: CGFloat
    ) -> MKMapRect? {
        let world = MKMapRect.world
        let worldWidth = world.width
        let pts = coordinates.map { MKMapPoint(projectable($0)) }
        let xs = pts.map(\.x).sorted()
        guard let firstX = xs.first, let lastX = xs.last,
              let north = pts.map(\.y).min(), let south = pts.map(\.y).max() else {
            return nil
        }

        var west = firstX
        var east = lastX
        var largestGap = worldWidth - (lastX - firstX)
        for (l, r) in zip(xs, xs.dropFirst()) where r - l > largestGap {
            largestGap = r - l
            west = r
            east = l + worldWidth
        }

        let midY = (north + south) / 2
        let lat = MKMapPoint(x: 0, y: midY).coordinate.latitude
        let minPoints = MKMapPointsPerMeterAtLatitude(lat) * minimumSpan

        let width: Double
        let height: Double
        let centerY: Double
        if viewport.width > 0, viewport.height > 0 {
            let margin: CGFloat = 10
            let topPad = MapTeardropMarkerView.maximumPinHeight + margin
            let bottomPad = labelHeight + MapTeardropMarkerView.labelGap + margin + 8
            let labelWidth = (labelHeight > 0 ? MapTeardropMarkerView.maximumLabelWidth : 56) + 2 * margin
            let innerW = max(viewport.width / 4, viewport.width - labelWidth)
            let innerH = max(viewport.height / 4, viewport.height - topPad - bottomPad)
            let scale = max(
                minPoints / min(viewport.width, viewport.height),
                (east - west) / innerW,
                (south - north) / innerH
            )
            width = min(worldWidth, viewport.width * scale)
            height = min(world.height, viewport.height * scale)
            let verticalOffset = (viewport.height - innerH) * (topPad - bottomPad) / max(1, topPad + bottomPad) / 2
            centerY = midY - verticalOffset * scale
        } else {
            width = min(worldWidth, max(minPoints, (east - west) * 1.35))
            height = min(world.height, max(minPoints, (south - north) * 1.35))
            centerY = midY
        }

        let midX = ((west + east) / 2).truncatingRemainder(dividingBy: worldWidth)
        let x = width == worldWidth ? world.minX : midX - width / 2
        let y = max(world.minY, min(world.maxY - height, centerY - height / 2))
        return MKMapRect(x: x, y: y, width: width, height: height)
    }
}
