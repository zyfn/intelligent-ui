import Foundation
import IntelligentUICore
import SwiftUI

struct MapBottomPlaceCarousel: View {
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

    private func resolvedDetailURL(_ rawURL: String) -> String? {
        guard ActionValidator.isAllowedActionURL(rawURL) else { return nil }
        if rawURL.hasPrefix("/"), let base = config.baseURL,
           let abs = URL(string: rawURL, relativeTo: base)?.absoluteURL.absoluteString,
           ActionValidator.isAllowedActionURL(abs) {
            return abs
        }
        return rawURL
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

            if let rawURL = place.detailURL, let resolvedURL = resolvedDetailURL(rawURL) {
                Button {
                    let action = ActionEnvelope(type: "open_url", payload: ["url": .string(resolvedURL)])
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
