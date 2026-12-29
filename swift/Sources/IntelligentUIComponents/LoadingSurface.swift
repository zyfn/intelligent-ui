import SwiftUI
import IntelligentUICore

/// Grouped loading content uses the same media geometry and spacing ruler as
/// resolved blocks. Reserve roles, not a fixed screen height or a guessed price.
struct LoadingSurface: View {
    let mediaRatio: CGFloat?
    let label: String
    let tokens: ThemeTokens
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var bright = false

    private func bar(_ width: CGFloat, _ height: CGFloat, pill: Bool = false) -> some View {
        Color.clear
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .overlay(alignment: .leading) {
                GeometryReader { geo in
                    RoundedRectangle(cornerRadius: pill ? height/2 : CGFloat(tokens.radiusSmall), style: .continuous)
                        .fill(Color.primary.opacity(bright ? 0.10 : 0.065))
                        .frame(width: geo.size.width * width)
                }
            }
    }

    var body: some View {
        let md = CGFloat(tokens.spacing.md)
        let sm = CGFloat(tokens.spacing.sm)
        let title = CGFloat(tokens.title3Size)
        let caption = CGFloat(tokens.captionSize)
        let status = SwiftUI.Text(label)
            .font(.system(size: caption, weight: .medium))
            .foregroundStyle(tokens.semanticForegroundColor(for: "secondary"))
            .lineLimit(2)
            .frame(minHeight: title, alignment: .leading)
        VStack(alignment: .leading, spacing: 0) {
            if let mediaRatio {
                Color.primary.opacity(bright ? 0.095 : 0.065)
                    .aspectRatio(mediaRatio, contentMode: .fit)
                    .fixedSize(horizontal: false, vertical: true)
            }
            VStack(alignment: .leading, spacing: mediaRatio == nil ? max(md, caption) : md) {
                if mediaRatio != nil {
                    VStack(alignment: .leading, spacing: sm) {
                        status
                        bar(0.42, title)
                        bar(0.6, caption)
                    }
                    HStack(spacing: sm) {
                        ForEach(0..<3, id: \.self) { _ in bar(1, caption + sm, pill: true) }
                    }
                    .frame(maxWidth: title * 11)
                } else {
                    HStack {
                        status
                        Spacer(minLength: 0)
                        bar(1, caption, pill: true).frame(width: title * 2.5)
                    }
                    HStack {
                        bar(0.78, caption)
                        bar(0.82, caption)
                    }
                    HStack {
                        bar(0.86, CGFloat(tokens.numberLgSize))
                        bar(0.68, CGFloat(tokens.numberLgSize))
                    }
                    bar(0.73, caption)
                    bar(0.44, caption)
                }
                HStack {
                    bar(0.58, CGFloat(tokens.numberMdSize))
                    bar(1, 44, pill: true).frame(width: title * 5)
                }
            }
            .padding(.horizontal, mediaRatio != nil ? CGFloat(tokens.spacing.lg) : 0)
            .padding(.vertical, mediaRatio != nil ? md : 0)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration: 0.95).repeatForever(autoreverses: true)) { bright = true }
        }
    }
}
