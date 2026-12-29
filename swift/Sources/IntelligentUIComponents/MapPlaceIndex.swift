import IntelligentUICore
import MapKit
import SwiftUI

/// The annotation is anchored to a real point, never a synthetic detour.
/// Nearby marks share one in-place menu. Their original identifiers and
/// all stop names remain available in the ordered index below the map.
struct MapPinGroup: Identifiable {
    let places: [MapPrimitiveView.MarkerPlace]
    var id: Int { places[0].index }
    var anchor: CLLocationCoordinate2D { places[0].coordinate }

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

struct MapPlaceIndex: View {
    let places: [MapPrimitiveView.MarkerPlace]
    let selected: Int
    let showGroups: Bool
    let config: IntelligentUIRenderConfig
    let activate: (MapPrimitiveView.MarkerPlace) -> Void

    @State private var expanded = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private var ink: Color { config.tokens.semanticForegroundColor(for: "default") }
    private var muted: Color { config.tokens.semanticForegroundColor(for: "secondary") }

    var body: some View {
        let compact = !expanded && places.count > 4
        let rows = compact ? places.filter { $0.index == selected } : places
        VStack(alignment: .leading, spacing: 0) {
            ForEach(rows, id: \.index) { place in
                if place.index != rows.first?.index {
                    Rectangle().fill(config.tokens.separatorColor.swiftUIColor).frame(height: 0.5)
                        .padding(.leading, 34)
                }
                HStack(spacing: 4) {
                    Button { activate(place) } label: {
                        label(place).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(place.index == selected ? .isSelected : [])
                    if let raw = place.detailURL, ActionValidator.isAllowedActionURL(raw) {
                        Button {
                            let action = ActionEnvelope(type: "open_url", payload: ["url": .string(raw)])
                            if (try? ActionValidator.validate(action, isUserInteraction: true)) != nil {
                                config.onAction(action)
                            }
                        } label: {
                            Image(systemName: "arrow.up.right")
                                .font(.system(size: 14, weight: .medium))
                                .frame(width: 44, height: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(place.title)
                        .accessibilityAddTraits(.isLink)
                    }
                }
            }
            if places.count > 4 {
                Button {
                    withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.2)) { expanded.toggle() }
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "list.number")
                        SwiftUI.Text(config.strings.mapPlacesList)
                        SwiftUI.Text(String(places.count)).monospacedDigit()
                        Spacer()
                        Image(systemName: expanded ? "chevron.up" : "chevron.down")
                    }
                    .foregroundStyle(muted)
                    .font(.subheadline.weight(.medium))
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 4)
        .background(config.tokens.cardSurface.swiftUIColor)
    }

    private func label(_ place: MapPrimitiveView.MarkerPlace) -> some View {
        let active = place.index == selected
        let accent = config.tokens.chartPalette.first?.swiftUIColor ?? config.tokens.accentColor.swiftUIColor
        return HStack(alignment: .center, spacing: 10) {
            SwiftUI.Text(String(place.number))
                .font(.system(size: 12, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(active ? config.tokens.onAccentColor.swiftUIColor : ink)
                .frame(width: 24, height: 24)
                .background(active ? accent : ink.opacity(0.075), in: Circle())
            if let url = place.imageURL {
                let request = IUIImageCache.shared.request(for: url, loader: config.imageLoader,
                    scope: config.imageLoaderScope, size: CGSize(width: 44, height: 44))
                MapCachedThumbnailView(request: request, side: 44,
                    placeholderFill: config.tokens.cardSoftSurface.swiftUIColor, imageLoader: config.imageLoader)
                .id(request)
            }
            VStack(alignment: .leading, spacing: 3) {
                SwiftUI.Text(verbatim: place.title)
                    .font(config.tokens.fontForBody(size: config.tokens.bodySize - 1, weight: active ? .semibold : .medium))
                    .foregroundStyle(ink)
                if let subtitle = place.subtitle {
                    SwiftUI.Text(verbatim: subtitle)
                        .font(config.tokens.fontForBody(size: config.tokens.captionSize, weight: .regular))
                        .foregroundStyle(muted)
                }
            }
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            if showGroups, let group = place.group {
                SwiftUI.Text(verbatim: group)
                    .font(.system(size: config.tokens.microSize, weight: .medium))
                    .foregroundStyle(muted)
                    .lineLimit(2)
                    .frame(maxWidth: 72, alignment: .trailing)
            }
        }
        .padding(.vertical, 7)
        .frame(minHeight: 44)
    }
}


struct MapBottomPlaceCarousel: View {
    let places: [MapPrimitiveView.MarkerPlace]
    let selectedIndex: Int
    let surfaceColor: Color
    let cardCornerRadius: CGFloat
    let config: IntelligentUIRenderConfig
    let onSelect: (Int) -> Void
    let onActivate: (Int) -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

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
                        ForEach(places, id: \.index) { place in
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
                                .onTapGesture { onActivate(place.index) }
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
                        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.22)) {
                            proxy.scrollTo(next, anchor: .leading)
                        }
                    }
                }
                .onChange(of: scrolledIndex) { _, next in
                    if let next, next != selectedIndex {
                        onSelect(next)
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
