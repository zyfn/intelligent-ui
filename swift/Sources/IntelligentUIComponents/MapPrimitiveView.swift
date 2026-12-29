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
    @State private var inlineViewport = MapViewportInsets(bottom: 0)
    @State private var inlineScale: Double = 0
    @State private var fullscreenScale: Double = 0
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
        let hasMapContent = !visiblePlaces.isEmpty || !visibleRoutes.isEmpty || explicitCenter != nil

        Group {
            if hasMapContent {
                VStack(spacing: 0) {
                    Color.clear
                        .frame(maxWidth: .infinity)
                        .frame(height: visiblePlaces.isEmpty ? 256 : (groups.count > 1 ? 252 : 226))
                        .overlay {
                            mapSurface(
                                places: visiblePlaces, groups: groups, activeGroup: activeGroup,
                                routeRequest: routeRequest, explicitCenter: explicitCenter,
                                fullscreen: false, outerRadius: cornerRadius
                            )
                        }
                        .clipped()
                    if !visiblePlaces.isEmpty {
                        MapPlaceIndex(
                            places: visiblePlaces,
                            selected: min(selectedIndex, visiblePlaces.count - 1),
                            showGroups: activeGroup == nil && groups.count > 1,
                            config: config
                        ) { place in
                            activate(place, among: visiblePlaces)
                        }
                        .id(activeGroup)
                    }
                }
                .clipShape(cardShape)
                .overlay {
                    cardShape.strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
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
            if !inlineUserMoved { fitOverview(places: visiblePlaces, explicitCenter: explicitCenter, fullscreen: false) }
            if !fullscreenUserMoved { fitOverview(places: visiblePlaces, explicitCenter: explicitCenter, fullscreen: true) }
        }
        .onDisappear {
            if !isExpanded { routeResolver.cancel() }
        }
    }

    private func mapAccessibilitySummary(places: [MarkerPlace], request: MapRouteRequest) -> String {
        let titles = places.prefix(5).map(\.title).joined(separator: ", ")
        let notice = routeResolver.notice(for: request, strings: config.strings)
        if titles.isEmpty { return notice ?? config.strings.mapPlacesList }
        return [config.strings.mapPlacesList, titles, notice].compactMap { $0 }.joined(separator: ", ")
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
        let routeColor = config.tokens.chartPalette.first?.swiftUIColor ?? config.tokens.accentColor.swiftUIColor
        let surfaceColor = config.tokens.cardSurface.swiftUIColor
        let scale = fullscreen ? fullscreenScale : inlineScale
        let groupsOfPins = MapPinGroup.cluster(places.map(\.coordinate), unitsPerPoint: scale)
            .map { group in MapPinGroup(places: group.map { places[$0] }) }
        let notice = routeResolver.notice(for: routeRequest, strings: config.strings)
        let endpoints = places.isEmpty ? MapEndpoint.markers(for: routeRequest.routes, unitsPerPoint: scale) : []

        return Map(
            position: cameraBinding(fullscreen: fullscreen),
            interactionModes: fullscreen ? .all : [.zoom]
        ) {
            ForEach(routeRequest.routes) { route in
                let paths = routeResolver.displayPaths(for: route, request: routeRequest)
                let dash: [CGFloat] = routeResolver.isSchematic(route, request: routeRequest) ? [4.5, 6.5] : []
                ForEach(paths.indices, id: \.self) { pathIdx in
                    let points = paths[pathIdx].map(\.location)
                    MapPolyline(coordinates: points)
                        .stroke(surfaceColor.opacity(0.9), style: StrokeStyle(lineWidth: 4.25, lineCap: .round, lineJoin: .round, dash: dash))
                    MapPolyline(coordinates: points)
                        .stroke(routeColor, style: StrokeStyle(lineWidth: 2.6, lineCap: .round, lineJoin: .round, dash: dash))
                }
            }
            ForEach(endpoints) { endpoint in
                Annotation(coordinate: endpoint.coordinate) {
                    SwiftUI.Text(endpoint.label(config.strings))
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(endpoint.isStart ? config.tokens.onAccentColor.swiftUIColor : config.tokens.accentColor.swiftUIColor)
                        .padding(.horizontal, 6)
                        .frame(minWidth: 26, minHeight: 26)
                        .background(endpoint.isStart ? config.tokens.accentColor.swiftUIColor : surfaceColor, in: Capsule())
                        .overlay(Capsule().stroke(endpoint.isStart ? surfaceColor : config.tokens.accentColor.swiftUIColor, lineWidth: 2))
                        .shadow(color: .black.opacity(0.18), radius: 3, y: 2)
                } label: { EmptyView() }
            }
            ForEach(groupsOfPins) { group in
                if group.places.count == 1, let place = group.places.first {
                    let isSelected = place.index == safeIndex
                    let showLabel = fullscreen && isSelected
                    Annotation(
                        coordinate: place.coordinate,
                        anchor: MapTeardropMarkerView.anchor(selected: isSelected, labelHeight: showLabel ? labelHeight : 0)
                    ) {
                        Button { activate(place, among: places) } label: {
                            MapTeardropMarkerView(
                                title: place.title, number: place.number, selected: isSelected,
                                showLabel: showLabel, labelHeight: labelHeight,
                                accent: routeColor
                            )
                        }
                        .buttonStyle(.plain)
                        .zIndex(isSelected ? 10 : 1)
                    } label: { EmptyView() }
                } else {
                    Annotation(coordinate: group.anchor, anchor: .bottom) {
                        Menu {
                            ForEach(group.places, id: \.index) { place in
                                Button("\(place.number). \(place.title)") { activate(place, among: places) }
                            }
                        } label: {
                            let active = group.places.contains { $0.index == safeIndex }
                            let title = group.places.count <= 3
                                ? group.places.map { String($0.number) }.joined(separator: " · ")
                                : "\(group.places[0].number) +\(group.places.count-1)"
                            SwiftUI.Text(title)
                                .font(.system(size: 13, weight: .semibold)).monospacedDigit()
                                .foregroundStyle(active ? config.tokens.onAccentColor.swiftUIColor : config.tokens.accentColor.swiftUIColor)
                                .padding(.horizontal, 10)
                                .frame(height: 32)
                                .background(active ? routeColor : surfaceColor, in: Capsule())
                                .overlay(Capsule().stroke(active ? surfaceColor : routeColor, lineWidth: 1.5))
                                .shadow(color: .black.opacity(0.16), radius: 3, y: 2)
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(group.places.map(\.title).joined(separator: ", "))
                    } label: { EmptyView() }
                }
            }
        }
        .mapStyle(.standard(elevation: .flat, pointsOfInterest: .excludingAll, showsTraffic: false))
        .onMapCameraChange(frequency: .onEnd) { update in
            let viewport = fullscreen ? fullscreenViewport : inlineViewport
            guard viewport.size.width > 0 else { return }
            let next = update.rect.width / viewport.size.width
            if next > 0, next.isFinite, abs(next - scale) > max(next * 0.01, 0.0001) {
                if fullscreen { fullscreenScale = next } else { inlineScale = next }
            }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            topControls(
                places: places,
                groups: groups,
                activeGroup: activeGroup,
                notice: notice,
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
            if fullscreen && !places.isEmpty {
                MapBottomPlaceCarousel(
                    places: places,
                    selectedIndex: safeIndex,
                    surfaceColor: surfaceColor,
                    cardCornerRadius: max(14, outerRadius - 5),
                    config: config,
                    onSelect: { idx in
                        if places.indices.contains(idx) { selectPlace(places[idx], among: places) }
                    },
                    onActivate: { idx in
                        if places.indices.contains(idx) { activate(places[idx], among: places) }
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
        notice: String?,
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
            if let notice {
                SwiftUI.Text(notice)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                    .lineLimit(2)
                    .minimumScaleFactor(0.87)
                    .layoutPriority(1)
                    .padding(.horizontal, 9).padding(.vertical, 6)
                    .background(.regularMaterial, in: Capsule())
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
                            ForEach(places, id: \.index) { place in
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

    private func activate(_ place: MarkerPlace, among places: [MarkerPlace]) {
        selectPlace(place, among: places)
        if let handle = element.props["onMarkerClick"]?.callbackId {
            config.onCallback(handle, [.string(place.id)])
        }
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
        let routes = parseRoutes(crs: element.props["crs"]?.stringValue ?? "gcj02", places: places)
        let routePoints = routes.filter { selectedGroup == nil || $0.group == selectedGroup }
            .flatMap { $0.direct.map(\.location) }
        let position: MapCameraPosition
        if !routePoints.isEmpty && (places.isEmpty || explicitCenter == nil),
           let rect = MapCameraGeometry.overviewRect(for: places.map(\.coordinate) + routePoints,
                                                     viewport: viewport, labelHeight: 0) {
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
                return MapRouteSpec(id: idx, group: group, mode: mode, direct: direct, routing: routing)
            }

            let scopedPlaces = group.map { g in places.filter { $0.group == g } } ?? places
            if scopedPlaces.count >= 2 {
                return MapRouteSpec(
                    id: idx,
                    group: group,
                    mode: mode,
                    direct: scopedPlaces.map { MapRouteCoord($0.coordinate) },
                    routing: scopedPlaces.map(\.routingCoordinate)
                )
            }
            return nil
        }
    }
}
