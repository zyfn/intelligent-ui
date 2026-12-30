import IntelligentUICore
import MapKit
import SwiftUI

struct MapPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var selectedIndex: Int = 0
    @State private var selectedGroup: String? = nil
    @State private var inlineCamera: MapCameraPosition = .automatic
    @State private var fullscreenCamera: MapCameraPosition = .automatic
    @State private var inlineViewport = MapViewportInsets()
    @State private var fullscreenViewport = MapViewportInsets()
    @State private var inlineUserMoved = false
    @State private var fullscreenUserMoved = false
    @State private var isExpanded = false
    @StateObject private var routeResolver = MapRouteResolver()

    struct MarkerPlace: Identifiable, Equatable {
        let index: Int
        let id: String
        let number: Int
        let group: String?
        let coordinate: CLLocationCoordinate2D
        let routingCoordinate: MapRouteCoord
        let title: String
        let subtitle: String?
        let imageURL: URL?
        let detailURL: String?

        static func == (lhs: Self, rhs: Self) -> Bool {
            lhs.index == rhs.index
                && lhs.id == rhs.id
                && lhs.number == rhs.number
                && lhs.group == rhs.group
                && lhs.title == rhs.title
                && lhs.subtitle == rhs.subtitle
                && lhs.imageURL == rhs.imageURL
                && lhs.detailURL == rhs.detailURL
                && lhs.coordinate.latitude == rhs.coordinate.latitude
                && lhs.coordinate.longitude == rhs.coordinate.longitude
        }
    }

    fileprivate struct MapViewportInsets: Equatable {
        var size: CGSize = .zero
        var top: CGFloat = 48
        var bottom: CGFloat = 96

        var available: CGSize {
            CGSize(width: size.width, height: max(0, size.height - top - bottom))
        }
    }

    private let labelHeight: CGFloat = 18

    var body: some View {
        let crs = element.props["crs"]?.stringValue ?? "gcj02"
        let allPlaces = parseMarkers(crs: crs)
        let groups = distinctGroups(from: allPlaces)
        let activeGroup: String? = (groups.count > 1 && selectedGroup != nil && groups.contains(selectedGroup!))
            ? selectedGroup
            : nil
        let visiblePlaces: [MarkerPlace] = activeGroup.map { grp in
            allPlaces.filter { $0.group == grp }.enumerated().map { idx, place in
                MarkerPlace(
                    index: idx,
                    id: place.id,
                    number: idx + 1,
                    group: place.group,
                    coordinate: place.coordinate,
                    routingCoordinate: place.routingCoordinate,
                    title: place.title,
                    subtitle: place.subtitle,
                    imageURL: place.imageURL,
                    detailURL: place.detailURL
                )
            }
        } ?? allPlaces
        let allRoutes = parseRoutes(crs: crs, places: allPlaces)
        let explicitCenter = parseCenter(crs: crs)
        let visibleRoutes: [MapRouteSpec] = activeGroup.map { grp in
            let matching = allRoutes.filter { $0.group == grp }
            return matching.isEmpty && allRoutes.allSatisfy({ $0.group == nil }) ? [] : matching
        } ?? allRoutes
        let routeRequest = MapRouteRequest(routes: visibleRoutes, displayCRS: crs)
        let cornerRadius = max(CGFloat(config.tokens.radiusCard), 20)
        let cardShape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        let minMapHeight: CGFloat = groups.count > 1 ? 360 : 320
        let hasMapContent = !allPlaces.isEmpty || !visibleRoutes.isEmpty || explicitCenter != nil

        Group {
            if hasMapContent {
                Color.clear
                    .aspectRatio(1.1, contentMode: .fit)
                    .frame(minHeight: minMapHeight, maxHeight: 360)
                    .overlay {
                        mapSurface(
                            places: visiblePlaces,
                            groups: groups,
                            activeGroup: activeGroup,
                            routeRequest: routeRequest,
                            explicitCenter: explicitCenter,
                            fullscreen: false,
                            outerRadius: cornerRadius
                        )
                    }
                    .clipShape(cardShape)
                    .overlay {
                        cardShape
                            .strokeBorder(Color.primary.opacity(0.06), lineWidth: 0.75)
                            .allowsHitTesting(false)
                    }
                    #if os(iOS)
                    .fullScreenCover(isPresented: $isExpanded) {
                        mapSurface(
                            places: visiblePlaces,
                            groups: groups,
                            activeGroup: activeGroup,
                            routeRequest: routeRequest,
                            explicitCenter: explicitCenter,
                            fullscreen: true,
                            outerRadius: cornerRadius
                        )
                        .ignoresSafeArea(edges: .bottom)
                    }
                    #else
                    .sheet(isPresented: $isExpanded) {
                        mapSurface(
                            places: visiblePlaces,
                            groups: groups,
                            activeGroup: activeGroup,
                            routeRequest: routeRequest,
                            explicitCenter: explicitCenter,
                            fullscreen: true,
                            outerRadius: cornerRadius
                        )
                        .frame(minWidth: 520, minHeight: 480)
                    }
                    #endif
            } else {
                config.tokens.cardSoftSurface.swiftUIColor
                    .aspectRatio(1.1, contentMode: .fit)
                    .frame(minHeight: 320, maxHeight: 360)
                    .overlay {
                        Image(systemName: "map")
                            .font(.system(size: 20))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                    }
                    .clipShape(cardShape)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(mapAccessibilitySummary(places: visiblePlaces, request: routeRequest))
        .onAppear {
            if selectedIndex >= visiblePlaces.count { selectedIndex = 0 }
            fitOverview(places: visiblePlaces, explicitCenter: explicitCenter, fullscreen: false)
            routeResolver.load(routeRequest)
        }
        .onChange(of: visiblePlaces) { _, updated in
            if selectedIndex >= updated.count { selectedIndex = 0 }
            if !inlineUserMoved { fitOverview(places: updated, explicitCenter: explicitCenter, fullscreen: false) }
            if !fullscreenUserMoved { fitOverview(places: updated, explicitCenter: explicitCenter, fullscreen: true) }
        }
        .onChange(of: routeRequest) { _, next in
            routeResolver.load(next)
            if visiblePlaces.isEmpty && !inlineUserMoved { fitOverview(places: [], explicitCenter: explicitCenter, fullscreen: false) }
        }
        .onDisappear {
            if !isExpanded { routeResolver.cancel() }
        }
    }

    private func mapAccessibilitySummary(places: [MarkerPlace], request: MapRouteRequest) -> String {
        if places.isEmpty, !request.routes.isEmpty {
            let endpoints = MapEndpoint.markers(for: request.routes, unitsPerPoint: 0)
            let names = endpoints.map { $0.label(config.strings) }.joined(separator: ", ")
            return [routeResolver.notice(for: request, strings: config.strings), names].compactMap { $0 }.joined(separator: ", ")
        }
        let titles = places.prefix(5).map(\.title).joined(separator: ", ")
        return titles.isEmpty ? config.strings.mapPlacesList : "\(config.strings.mapPlacesList): \(titles)"
    }

    private func mapSurface(
        places: [MarkerPlace],
        groups: [String],
        activeGroup: String?,
        routeRequest: MapRouteRequest,
        explicitCenter: CLLocationCoordinate2D?,
        fullscreen: Bool,
        outerRadius: CGFloat
    ) -> some View {
        let safeIndex = min(max(0, selectedIndex), max(0, places.count - 1))
        let routeColor = colorScheme == .dark ? Color.white : Color.black
        let surfaceColor = config.tokens.cardSurface.swiftUIColor
        let onMarkerClick = element.props["onMarkerClick"]?.callbackId

        return Map(
            position: cameraBinding(fullscreen: fullscreen),
            interactionModes: fullscreen ? .all : [.zoom]
        ) {
            ForEach(routeRequest.routes) { route in
                let strokeColor = route.resolvedStrokeColor(tokens: config.tokens, fallback: routeColor)
                let paths = routeResolver.displayPaths(for: route, request: routeRequest)
                ForEach(paths.indices, id: \.self) { pathIdx in
                    MapPolyline(coordinates: paths[pathIdx].map(\.location))
                        .stroke(strokeColor, style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round))
                }
            }
            if places.isEmpty {
                // Keep the route-only case useful without inventing a road
                // geometry while directions are pending or unavailable.
                ForEach(MapEndpoint.markers(for: routeRequest.routes, unitsPerPoint: 0)) { endpoint in
                    Annotation(endpoint.label(config.strings), coordinate: endpoint.coordinate) {
                        Text(endpoint.label(config.strings))
                            .font(.caption.bold())
                            .padding(6)
                            .foregroundStyle(surfaceColor)
                            .background(routeColor, in: Capsule())
                    }
                    .annotationTitles(.hidden)
                }
            }
            ForEach(places) { place in
                let isSelected = place.index == safeIndex
                let showLabel = isSelected || Self.shouldShowPinLabel(place, among: places)
                Annotation(
                    coordinate: place.coordinate,
                    anchor: MapTeardropMarkerView.anchor(selected: isSelected, labelHeight: showLabel ? labelHeight : 0)
                ) {
                    Button {
                        selectPlace(place, among: places)
                        if let onMarkerClick {
                            config.onCallback(onMarkerClick, [.string(place.id)])
                        }
                    } label: {
                        MapTeardropMarkerView(
                            title: place.title,
                            number: place.number,
                            selected: isSelected,
                            showLabel: showLabel,
                            labelHeight: labelHeight
                        )
                    }
                    .buttonStyle(.plain)
                    .zIndex(isSelected ? 10 : 1)
                } label: {
                    EmptyView()
                }
            }
        }
        .mapStyle(.standard(elevation: .flat, pointsOfInterest: .excludingAll, showsTraffic: false))
        .safeAreaInset(edge: .top, spacing: 0) {
            topControls(
                places: places,
                groups: groups,
                activeGroup: activeGroup,
                explicitCenter: explicitCenter,
                safeIndex: safeIndex,
                fullscreen: fullscreen,
                surfaceColor: surfaceColor
            )
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { h in
                updateViewport(places: places, explicitCenter: explicitCenter, fullscreen: fullscreen) { $0.top = h }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if places.isEmpty, let notice = routeResolver.notice(for: routeRequest, strings: config.strings) {
                Text(notice)
                    .font(.caption)
                    .padding(.horizontal, 10).padding(.vertical, 5)
                    .background(.regularMaterial, in: Capsule())
                    .padding(.bottom, 12)
                    .allowsHitTesting(false)
            } else if !places.isEmpty {
                MapBottomPlaceCarousel(
                    places: places,
                    selectedIndex: safeIndex,
                    surfaceColor: surfaceColor,
                    cardCornerRadius: max(14, outerRadius - 5),
                    config: config,
                    onSelect: { idx, tapped in
                        if places.indices.contains(idx) {
                            selectPlace(places[idx], among: places)
                            if tapped, let onMarkerClick {
                                config.onCallback(onMarkerClick, [.string(places[idx].id)])
                            }
                        }
                    }
                )
                .id(activeGroup ?? "__all__")
                .padding(.bottom, 12)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { h in
                    updateViewport(places: places, explicitCenter: explicitCenter, fullscreen: fullscreen) { $0.bottom = h }
                }
            }
        }
        .onGeometryChange(for: CGSize.self) { $0.size } action: { size in
            updateViewport(places: places, explicitCenter: explicitCenter, fullscreen: fullscreen) { $0.size = size }
        }
    }

    private func topControls(
        places: [MarkerPlace],
        groups: [String],
        activeGroup: String?,
        explicitCenter: CLLocationCoordinate2D?,
        safeIndex: Int,
        fullscreen: Bool,
        surfaceColor: Color
    ) -> some View {
        HStack(spacing: 4) {
            if fullscreen {
                controlCircleButton(icon: "xmark", label: config.strings.mapClose, surfaceColor: surfaceColor) {
                    isExpanded = false
                }
            }
            if groups.count > 1 {
                groupFilterPill(groups: groups, activeGroup: activeGroup, surfaceColor: surfaceColor)
            }
            Spacer(minLength: 8)
            HStack(spacing: 0) {
                controlCircleButton(icon: "scope", label: config.strings.mapFitAll, surfaceColor: surfaceColor) {
                    selectedGroup = nil
                    inlineUserMoved = false
                    fullscreenUserMoved = false
                    withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.25)) {
                        fitOverview(places: places, explicitCenter: explicitCenter, fullscreen: fullscreen)
                    }
                }
                if fullscreen {
                    if places.count > 3 {
                        Menu {
                            ForEach(places) { place in
                                let itemLabel = "\(place.number). \(place.title)"
                                Button {
                                    selectPlace(place, among: places)
                                } label: {
                                    if place.index == safeIndex {
                                        Label(itemLabel, systemImage: "checkmark")
                                    } else {
                                        SwiftUI.Text(itemLabel)
                                    }
                                }
                            }
                        } label: {
                            Image(systemName: "list.bullet")
                                .font(.system(size: 15, weight: .medium))
                                .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                                .frame(width: 36, height: 36)
                                .modifier(MapFrostedControlChrome(surfaceColor: surfaceColor, colorScheme: colorScheme))
                                .frame(width: 44, height: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(config.strings.mapPlacesList)
                    }
                } else {
                    controlCircleButton(
                        icon: "arrow.up.left.and.arrow.down.right",
                        label: config.strings.mapExpand,
                        surfaceColor: surfaceColor
                    ) {
                        fullscreenCamera = inlineCamera
                        isExpanded = true
                    }
                }
            }
        }
        .padding(.leading, fullscreen ? 8 : 12)
        .padding(.trailing, 8)
        .padding(.top, fullscreen ? 4 : 6)
    }

    private func groupFilterPill(groups: [String], activeGroup: String?, surfaceColor: Color) -> some View {
        let tint = surfaceColor.opacity(colorScheme == .dark ? 0.52 : 0.72)
        return Menu {
            Button {
                applyGroupFilter(nil)
            } label: {
                if activeGroup == nil {
                    Label(config.strings.mapAllGroups, systemImage: "checkmark")
                } else {
                    SwiftUI.Text(config.strings.mapAllGroups)
                }
            }
            Divider()
            ForEach(groups, id: \.self) { groupTitle in
                Button {
                    applyGroupFilter(groupTitle)
                } label: {
                    if activeGroup == groupTitle {
                        Label(groupTitle, systemImage: "checkmark")
                    } else {
                        SwiftUI.Text(groupTitle)
                    }
                }
            }
        } label: {
            HStack(spacing: 5) {
                SwiftUI.Text(verbatim: activeGroup ?? config.strings.mapAllGroups)
                    .font(.system(size: 13, weight: .semibold))
                    .lineLimit(1)
                Image(systemName: "chevron.down")
                    .font(.caption.weight(.semibold))
            }
            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
            .padding(.horizontal, 14)
            .frame(minHeight: 36)
            .background {
                ZStack {
                    Capsule().fill(.regularMaterial)
                    Capsule().fill(tint)
                }
            }
            .overlay(Capsule().stroke(Color.primary.opacity(0.08), lineWidth: 0.75).allowsHitTesting(false))
            .shadow(color: Color.black.opacity(0.08), radius: 6, y: 2)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(config.strings.mapFilterGroups)
    }

    private func applyGroupFilter(_ group: String?) {
        selectedGroup = group
        selectedIndex = 0
        inlineUserMoved = false
        fullscreenUserMoved = false
    }

    private func distinctGroups(from places: [MarkerPlace]) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for p in places {
            if let g = p.group, !g.isEmpty, seen.insert(g).inserted {
                out.append(g)
            }
        }
        return out
    }

    /// Suppresses unselected pin titles when another marker is geographically crowded nearby
    /// relative to the map's overall span, preventing overlapping text on dense city clusters.
    private static func shouldShowPinLabel(_ place: MarkerPlace, among places: [MarkerPlace]) -> Bool {
        guard places.count > 2 else { return true }
        let lats = places.map(\.coordinate.latitude)
        let lngs = places.map(\.coordinate.longitude)
        let spanLat = max(0.005, (lats.max() ?? 0) - (lats.min() ?? 0))
        let spanLng = max(0.005, (lngs.max() ?? 0) - (lngs.min() ?? 0))
        let span = hypot(spanLat, spanLng)
        for other in places where other.index != place.index {
            let d = hypot(place.coordinate.latitude - other.coordinate.latitude, place.coordinate.longitude - other.coordinate.longitude)
            if d / span < 0.24 {
                return false
            }
        }
        return true
    }

    private func controlCircleButton(
        icon: String,
        label: String,
        surfaceColor: Color,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 15, weight: .medium))
                .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                .frame(width: 36, height: 36)
                .modifier(MapFrostedControlChrome(surfaceColor: surfaceColor, colorScheme: colorScheme))
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func cameraBinding(fullscreen: Bool) -> Binding<MapCameraPosition> {
        Binding(
            get: { fullscreen ? fullscreenCamera : inlineCamera },
            set: { next in
                if fullscreen {
                    fullscreenCamera = next
                    if next.positionedByUser { fullscreenUserMoved = true }
                } else {
                    inlineCamera = next
                    if next.positionedByUser { inlineUserMoved = true }
                }
            }
        )
    }

    private func selectPlace(_ place: MarkerPlace, among places: [MarkerPlace]) {
        selectedIndex = place.index
        let others = places.filter { $0.index != place.index }.map(\.coordinate)
        let span = MapCameraGeometry.focusSpan(for: place.coordinate, among: others)
        let region = MKCoordinateRegion(
            center: MapCameraGeometry.projectable(place.coordinate),
            latitudinalMeters: span,
            longitudinalMeters: span
        )
        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.25)) {
            inlineCamera = .region(region)
            fullscreenCamera = .region(region)
        }
    }

    private func updateViewport(
        places: [MarkerPlace],
        explicitCenter: CLLocationCoordinate2D?,
        fullscreen: Bool,
        mutate: (inout MapViewportInsets) -> Void
    ) {
        let old = fullscreen ? fullscreenViewport : inlineViewport
        var next = old
        mutate(&next)
        guard next != old else { return }
        if fullscreen {
            fullscreenViewport = next
            if !fullscreenUserMoved { fitOverview(places: places, explicitCenter: explicitCenter, fullscreen: true) }
        } else {
            inlineViewport = next
            if !inlineUserMoved { fitOverview(places: places, explicitCenter: explicitCenter, fullscreen: false) }
        }
    }

    private func fitOverview(
        places: [MarkerPlace],
        explicitCenter: CLLocationCoordinate2D?,
        fullscreen: Bool
    ) {
        let viewport = (fullscreen ? fullscreenViewport : inlineViewport).available
        let position: MapCameraPosition
        if places.isEmpty, explicitCenter == nil {
            let routes = parseRoutes(crs: element.props["crs"]?.stringValue ?? "gcj02", places: [])
            let extent = routes.flatMap { $0.direct.map(\.location) }
            guard let rect = MapCameraGeometry.overviewRect(for: extent, viewport: viewport, labelHeight: 0) else { return }
            position = .rect(rect)
        } else if places.isEmpty {
            guard let center = explicitCenter else { return }
            let meters = zoomToMeters(element.props["zoom"]?.numberValue) ?? 2_400
            position = .region(MKCoordinateRegion(
                center: MapCameraGeometry.projectable(center),
                latitudinalMeters: meters,
                longitudinalMeters: meters
            ))
        } else if places.count == 1, let only = places.first {
            let target = explicitCenter ?? only.coordinate
            let meters = zoomToMeters(element.props["zoom"]?.numberValue) ?? 1_600
            position = .region(MKCoordinateRegion(
                center: MapCameraGeometry.projectable(target),
                latitudinalMeters: meters,
                longitudinalMeters: meters
            ))
        } else if let center = explicitCenter, let explicitZoom = element.props["zoom"]?.numberValue,
                  let meters = zoomToMeters(explicitZoom) {
            position = .region(MKCoordinateRegion(
                center: MapCameraGeometry.projectable(center),
                latitudinalMeters: meters,
                longitudinalMeters: meters
            ))
        } else if let rect = MapCameraGeometry.overviewRect(for: places.map(\.coordinate), viewport: viewport, labelHeight: labelHeight) {
            position = .rect(rect)
        } else {
            position = .automatic
        }
        if fullscreen {
            fullscreenCamera = position
        } else {
            inlineCamera = position
        }
    }

    private func parseCenter(crs: String) -> CLLocationCoordinate2D? {
        guard let arr = element.props["center"]?.arrayValue, arr.count >= 2,
              let lat = arr[0].numberValue, let lng = arr[1].numberValue,
              lat.isFinite, lng.isFinite, (-90...90).contains(lat), (-180...180).contains(lng) else {
            return nil
        }
        return MapCoordinateTransform.toDisplay(lat: lat, lng: lng, sourceCRS: crs)
    }

    private func zoomToMeters(_ zoom: Double?) -> CLLocationDistance? {
        guard let zoom, zoom.isFinite, zoom > 0 else { return nil }
        return min(max(40_000_000.0 / pow(2.0, zoom), 600), 2_000_000)
    }

    private func parseMarkers(crs: String) -> [MarkerPlace] {
        guard let arr = element.props["markers"]?.arrayValue else { return [] }
        var out: [MarkerPlace] = []
        for (idx, item) in arr.enumerated() {
            guard let obj = item.objectValue,
                  let lat = obj["lat"]?.numberValue ?? obj["latitude"]?.numberValue,
                  let lng = obj["lng"]?.numberValue ?? obj["lon"]?.numberValue ?? obj["longitude"]?.numberValue,
                  lat.isFinite, lng.isFinite, (-90...90).contains(lat), (-180...180).contains(lng) else {
                continue
            }
            let id = obj["id"]?.displayString ?? "pin-\(idx)"
            let rawTitle = obj["title"]?.stringValue
                ?? obj["label"]?.stringValue
                ?? obj["name"]?.stringValue
                ?? id
            let title = stripLeadingOrdinalPrefix(rawTitle).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !title.isEmpty else { continue }
            let subtitle = (obj["subtitle"]?.stringValue ?? obj["description"]?.stringValue)?
                .trimmingCharacters(in: .whitespacesAndNewlines)
            let rawImage = (obj["image"]?.stringValue ?? obj["imageUrl"]?.stringValue)?
                .trimmingCharacters(in: .whitespacesAndNewlines)
            let resolvedImg = resolveMediaURL(rawImage)
            let detailURL = obj["url"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines)
            let rawGroup = (obj["group"]?.stringValue ?? obj["day"]?.stringValue)?
                .trimmingCharacters(in: .whitespacesAndNewlines)
            let group = (rawGroup?.isEmpty == true) ? nil : rawGroup
            let number = out.count + 1
            let displayCoord = MapCoordinateTransform.toDisplay(lat: lat, lng: lng, sourceCRS: crs)
            let routingCoord = MapRouteCoord(MapCoordinateTransform.toRoutingWgs84(lat: lat, lng: lng, sourceCRS: crs))
            out.append(MarkerPlace(
                index: out.count,
                id: id,
                number: number,
                group: group,
                coordinate: displayCoord,
                routingCoordinate: routingCoord,
                title: title,
                subtitle: (subtitle?.isEmpty == true) ? nil : subtitle,
                imageURL: resolvedImg,
                detailURL: (detailURL?.isEmpty == true) ? nil : detailURL
            ))
        }
        return out
    }

    private func resolveMediaURL(_ raw: String?) -> URL? {
        guard let raw, !raw.isEmpty else { return nil }
        if raw.hasPrefix("//") {
            let candidate = URL(string: "https:" + raw)
            return candidate.flatMap { config.mediaUrlPolicy.isAllowed(url: $0) ? $0 : nil }
        }
        if let base = config.baseURL, raw.hasPrefix("/"),
           let rel = URL(string: raw, relativeTo: base)?.absoluteURL {
            return config.mediaUrlPolicy.isAllowed(url: rel) ? rel : nil
        }
        guard let url = URL(string: raw), config.mediaUrlPolicy.isAllowed(url: url) else { return nil }
        return url
    }

    private func stripLeadingOrdinalPrefix(_ text: String) -> String {
        let stripped = text.replacingOccurrences(
            of: #"^(?:[\u{2460}-\u{2473}]|\(?\d+[.\u{3001}\)])\s*"#,
            with: "",
            options: .regularExpression
        )
        return stripped.isEmpty ? text : stripped
    }

    func parseRoutes(crs: String, places: [MarkerPlace]) -> [MapRouteSpec] {
        guard let arr = element.props["routes"]?.arrayValue else { return [] }
        return arr.enumerated().compactMap { idx, item in
            guard let obj = item.objectValue else { return nil }
            let rawGroup = obj["group"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines)
            let group = (rawGroup?.isEmpty == true) ? nil : rawGroup
            let rawColor = obj["color"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines)
            let color = (rawColor?.isEmpty == true) ? nil : rawColor
            let mode = MapRouteMode(parsing: obj["mode"]?.stringValue ?? obj["route"]?.stringValue)

            if let rawPts = obj["points"]?.arrayValue {
                var direct: [MapRouteCoord] = []
                var routing: [MapRouteCoord] = []
                for pt in rawPts {
                    let pair: (Double, Double)? = {
                        if let arr = pt.arrayValue, arr.count >= 2,
                           let lat = arr[0].numberValue, let lng = arr[1].numberValue,
                           lat.isFinite, lng.isFinite {
                            return (lat, lng)
                        }
                        if let ptObj = pt.objectValue,
                           let lat = ptObj["lat"]?.numberValue ?? ptObj["latitude"]?.numberValue,
                           let lng = ptObj["lng"]?.numberValue ?? ptObj["lon"]?.numberValue ?? ptObj["longitude"]?.numberValue,
                           lat.isFinite, lng.isFinite {
                            return (lat, lng)
                        }
                        return nil
                    }()
                    guard let (lat, lng) = pair, (-90...90).contains(lat), (-180...180).contains(lng) else {
                        // Never join the two sides of a malformed gap.
                        return nil
                    }
                    direct.append(MapRouteCoord(MapCoordinateTransform.toDisplay(lat: lat, lng: lng, sourceCRS: crs)))
                    routing.append(MapRouteCoord(MapCoordinateTransform.toRoutingWgs84(lat: lat, lng: lng, sourceCRS: crs)))
                }
                guard direct.count >= 2 else { return nil }
                return MapRouteSpec(id: idx, group: group, mode: mode, color: color, direct: direct, routing: routing)
            }

            let scopedPlaces = group.map { g in places.filter { $0.group == g } } ?? places
            if scopedPlaces.count >= 2 {
                return MapRouteSpec(
                    id: idx,
                    group: group,
                    mode: mode,
                    color: color,
                    direct: scopedPlaces.map { MapRouteCoord($0.coordinate) },
                    routing: scopedPlaces.map(\.routingCoordinate)
                )
            }
            return nil
        }
    }
}

private struct MapBottomPlaceCarousel: View {
    let places: [MapPrimitiveView.MarkerPlace]
    let selectedIndex: Int
    let surfaceColor: Color
    let cardCornerRadius: CGFloat
    let config: IntelligentUIRenderConfig
    let onSelect: (Int, Bool) -> Void

    @State private var scrolledIndex: Int?
    @State private var cardHeights: [Int: CGFloat] = [:]

    private let minimumCardContentHeight: CGFloat = 52

    var body: some View {
        let cardShape = RoundedRectangle(cornerRadius: cardCornerRadius, style: .continuous)
        let minHeight = minimumCardContentHeight + 24

        GeometryReader { geometry in
            ScrollViewReader { proxy in
                ScrollView(.horizontal) {
                    HStack(alignment: .top, spacing: 12) {
                        ForEach(places) { place in
                            let cardWidth = places.count > 1
                                ? max(200, geometry.size.width - 56)
                                : max(1, geometry.size.width - 28)
                            placeCardContent(place, cardWidth: cardWidth)
                                .padding(12)
                                .frame(width: cardWidth, alignment: .leading)
                                .background(surfaceColor, in: cardShape)
                                .overlay(cardShape.stroke(Color.primary.opacity(0.06), lineWidth: 0.75))
                                .shadow(color: Color.black.opacity(0.12), radius: 10, y: 3)
                                .contentShape(cardShape)
                                .onTapGesture { onSelect(place.index, true) }
                                .fixedSize(horizontal: false, vertical: true)
                                .background(
                                    GeometryReader { cardGeo in
                                        Color.clear.preference(
                                            key: MapPlaceCardHeightKey.self,
                                            value: [place.index: cardGeo.size.height]
                                        )
                                    }
                                )
                                .id(place.index)
                        }
                    }
                    .scrollTargetLayout()
                }
                .contentMargins(.horizontal, 14, for: .scrollContent)
                .scrollIndicators(.hidden)
                .scrollClipDisabled()
                .scrollTargetBehavior(.viewAligned)
                .scrollPosition(id: $scrolledIndex, anchor: .leading)
                .onAppear {
                    scrolledIndex = selectedIndex
                    proxy.scrollTo(selectedIndex, anchor: .leading)
                }
                .onChange(of: selectedIndex) { _, next in
                    if scrolledIndex != next {
                        scrolledIndex = next
                        withAnimation(.easeInOut(duration: 0.22)) {
                            proxy.scrollTo(next, anchor: .leading)
                        }
                    }
                }
                .onChange(of: scrolledIndex) { _, next in
                    if let next, next != selectedIndex {
                        onSelect(next, false)
                    }
                }
            }
        }
        .frame(height: min(200, max(minHeight, places.compactMap { cardHeights[$0.index] }.max() ?? minHeight)))
        .onPreferenceChange(MapPlaceCardHeightKey.self) { cardHeights = $0 }
    }

    private func placeCardContent(_ place: MapPrimitiveView.MarkerPlace, cardWidth: CGFloat) -> some View {
        let thumbSide = min(68, max(48, cardWidth * 0.20))
        return HStack(spacing: 10) {
            if let imgURL = place.imageURL {
                let request = IUIImageCache.shared.request(
                    for: imgURL, loader: config.imageLoader, scope: config.imageLoaderScope,
                    size: CGSize(width: thumbSide, height: thumbSide)
                )
                MapCachedThumbnailView(
                    request: request,
                    side: thumbSide,
                    placeholderFill: config.tokens.cardSoftSurface.swiftUIColor,
                    imageLoader: config.imageLoader
                )
                .id(request)
            }

            VStack(alignment: .leading, spacing: 4) {
                SwiftUI.Text(verbatim: place.title)
                    .font(config.tokens.fontForBody(size: config.tokens.bodySize, weight: .semibold))
                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                    .lineLimit(2)
                if let subtitle = place.subtitle {
                    SwiftUI.Text(verbatim: subtitle)
                        .font(config.tokens.fontForBody(size: config.tokens.captionSize, weight: .regular))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                        .lineLimit(1)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)

            if let rawURL = place.detailURL, ActionValidator.isAllowedActionURL(rawURL) {
                Button {
                    let action = ActionEnvelope(type: "open_url", payload: ["url": .string(rawURL)])
                    if (try? ActionValidator.validate(action, isUserInteraction: true)) != nil {
                        config.onAction(action)
                    }
                } label: {
                    Image(systemName: "chevron.right")
                        .font(.body.weight(.semibold))
                        .foregroundStyle(.secondary)
                        .frame(width: 36, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity, minHeight: minimumCardContentHeight)
    }
}

private struct MapPlaceCardHeightKey: PreferenceKey {
    static let defaultValue: [Int: CGFloat] = [:]
    static func reduce(value: inout [Int: CGFloat], nextValue: () -> [Int: CGFloat]) {
        value.merge(nextValue(), uniquingKeysWith: { _, new in new })
    }
}
