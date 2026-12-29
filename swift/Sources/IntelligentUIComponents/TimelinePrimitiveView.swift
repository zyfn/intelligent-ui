import IntelligentUICore
import SwiftUI

/// Native Extended primitive `<Timeline />`:
/// Vertical chronological itinerary or milestone sequence with continuous hairline rails,
/// crisp hollow ring markers (when timed) or soft circular step badges (when untimed),
/// inline tabular timestamps beside titles, and card-depth-aware surface chrome.
struct TimelinePrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiCardDepth) private var cardDepth
    @Environment(\.colorScheme) private var colorScheme

    struct TimelineItem: Identifiable {
        let id: Int
        let timeLabel: String
        let title: String
        let subtitle: String
        let description: String
        let tags: [String]
    }

    var body: some View {
        let tokens = config.tokens
        let title = (element.props["title"]?.stringValue ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let subtitle = (element.props["subtitle"]?.stringValue ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let items = parseItems()

        let content = VStack(alignment: .leading, spacing: CGFloat(tokens.spacing.md)) {
            if !title.isEmpty || !subtitle.isEmpty {
                VStack(alignment: .leading, spacing: CGFloat(tokens.spacing.xs)) {
                    if !title.isEmpty {
                        SwiftUI.Text(title)
                            .font(tokens.fontForTitle(level: 3))
                            .foregroundStyle(tokens.semanticForegroundColor(for: "default"))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if !subtitle.isEmpty {
                        SwiftUI.Text(subtitle)
                            .font(tokens.fontForBody(size: tokens.captionSize, weight: .regular))
                            .foregroundStyle(tokens.semanticForegroundColor(for: "secondary"))
                            .lineSpacing(CGFloat(tokens.spacing.captionLineSpacing))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }

            VStack(alignment: .leading, spacing: 0) {
                ForEach(items) { item in
                    let isLast = item.id == items.count - 1
                    timelineRow(item: item, isLast: isLast, tokens: tokens)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        if cardDepth == 0 {
            content
                .modifier(IUIElevatedCardChrome(tokens: tokens))
                .environment(\.iuiCardDepth, cardDepth + 1)
        } else {
            content
        }
    }

    private func timelineRow(item: TimelineItem, isLast: Bool, tokens: ThemeTokens) -> some View {
        let hasTime = !item.timeLabel.isEmpty
        return HStack(alignment: .top, spacing: CGFloat(hasTime ? 10 : tokens.spacing.md)) {
            // Left vertical rail column stretched strictly to row content height
            VStack(spacing: 4) {
                if hasTime {
                    Circle()
                        .strokeBorder(tokens.semanticForegroundColor(for: "default"), lineWidth: 1.5)
                        .frame(width: 8, height: 8)
                        .padding(.top, 5)
                } else {
                    SwiftUI.Text("\(item.id + 1)")
                        .font(tokens.fontForBody(size: tokens.microSize, weight: .semibold).monospacedDigit())
                        .foregroundStyle(tokens.semanticForegroundColor(for: "default"))
                        .frame(width: 20, height: 20)
                        .overlay {
                            Circle()
                                .strokeBorder(tokens.semanticForegroundColor(for: "tertiary").opacity(0.45), lineWidth: 1.2)
                        }
                        .padding(.top, 1)
                }

                if !isLast {
                    Capsule(style: .continuous)
                        .fill(tokens.semanticForegroundColor(for: "tertiary").opacity(0.32))
                        .frame(width: 1.5)
                        .frame(maxHeight: .infinity)
                        .padding(.bottom, 2)
                }
            }
            .frame(width: hasTime ? 12 : 20)
            .accessibilityHidden(true)

            // Right item content column: time sits crisply above title so long CJK titles keep 100% width
            VStack(alignment: .leading, spacing: CGFloat(tokens.spacing.xs)) {
                VStack(alignment: .leading, spacing: 2) {
                    if hasTime {
                        SwiftUI.Text(item.timeLabel)
                            .font(tokens.fontForBody(size: tokens.captionSize - 1, weight: .medium).monospacedDigit())
                            .foregroundStyle(tokens.semanticForegroundColor(for: "secondary"))
                            .lineLimit(1)
                    }
                    if !item.title.isEmpty {
                        SwiftUI.Text(item.title)
                            .font(tokens.fontForBody(size: tokens.bodySize - 0.5, weight: .semibold))
                            .foregroundStyle(tokens.semanticForegroundColor(for: "default"))
                            .lineSpacing(2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }

                if !item.subtitle.isEmpty {
                    SwiftUI.Text(item.subtitle)
                        .font(tokens.fontForBody(size: tokens.microSize, weight: .regular))
                        .foregroundStyle(tokens.semanticForegroundColor(for: "tertiary"))
                        .fixedSize(horizontal: false, vertical: true)
                }

                if !item.description.isEmpty {
                    let descFont = tokens.fontForBody(size: tokens.captionSize, weight: .regular)
                    MarkdownBlockContentView.styledInlineText(
                        item.description,
                        font: descFont,
                        baseSize: CGFloat(tokens.captionSize),
                        tokens: tokens,
                        isDark: colorScheme == .dark
                    )
                    .foregroundStyle(tokens.semanticForegroundColor(for: "secondary"))
                    .lineSpacing(CGFloat(tokens.spacing.captionLineSpacing))
                    .fixedSize(horizontal: false, vertical: true)
                }

                if !item.tags.isEmpty {
                    WrappingFlowLayout(
                        horizontalSpacing: CGFloat(tokens.spacing.xs),
                        verticalSpacing: CGFloat(tokens.spacing.xs),
                        rowVerticalAlignment: .center
                    ) {
                        ForEach(Array(item.tags.enumerated()), id: \.offset) { _, tag in
                            SwiftUI.Text(tag)
                                .font(tokens.fontForBody(size: tokens.microSize, weight: .medium))
                                .foregroundStyle(tokens.semanticForegroundColor(for: "secondary"))
                                .lineLimit(1)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(tokens.cardSoftSurface.swiftUIColor, in: Capsule())
                        }
                    }
                    .padding(.top, 2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.bottom, isLast ? 0 : CGFloat(tokens.spacing.lg))
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
    }

    private func parseItems() -> [TimelineItem] {
        guard let rawItems = element.props["items"]?.arrayValue else { return [] }
        return rawItems.enumerated().compactMap { idx, entry in
            guard let obj = entry.objectValue else { return nil }
            let rawTime = (obj["time"]?.stringValue ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let rawStep = (obj["step"]?.stringValue ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let timeLabel = rawTime.isEmpty ? rawStep : rawTime
            let title = (obj["title"]?.stringValue ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let subtitle = (obj["subtitle"]?.stringValue ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let description = (obj["description"]?.stringValue ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let tags = (obj["tags"]?.arrayValue ?? [])
                .compactMap { $0.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }
                .prefix(3)
            return TimelineItem(
                id: idx,
                timeLabel: timeLabel,
                title: title,
                subtitle: subtitle,
                description: description,
                tags: Array(tags)
            )
        }
    }
}
