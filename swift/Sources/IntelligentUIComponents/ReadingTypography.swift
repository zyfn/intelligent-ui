import Foundation

/// Presentation-only typesetting. It never changes a node's value, clipboard
/// export, inline code, link target or the action sent to the caller.
enum ReadingTypography {
    private static let spaces = SourceArtifacts<String>(count: 512, cost: 1_500_000)
    private static let token = try? NSRegularExpression(
        pattern: #"(?<!\d)(?:\d{1,2}:\d{2}\s*[→–—]\s*\d{1,2}:\d{2}|\p{Sc}\h?\d[\d,.]*(?:/\p{L}{1,6})?|\d+(?:[.,]\d+)*\h?(?:km/h|m/s|m²|°[CF]|(?:[kmc]?m|kg|g|ms|s|h|MB|GB|TB|kWh|mL|Hz|W|pt|px|USD|EUR|CNY)(?![A-Za-z])|\p{Han}{1,3}(?!\p{Han})))"#
    )

    // A short qualified adjustment belongs to the following amount. Leave
    // a break before the sign, and never absorb a following sentence.
    private static let adjustment = try? NSRegularExpression(
        pattern: #"([+−±])\h(\p{Han})(\p{Han}?)\h(?=\p{Sc}?\d{1,4}(?!\d))"#
    )

    // Keep the end of a long name together with a short alphanumeric
    // designator. The copy/export value stays unchanged.
    private static let identifier = try? NSRegularExpression(
        pattern: #"(?<=\p{Han}{2})(\p{Han})(\p{Han})\h+([A-Z]\d{1,2}[A-Z]?)(?![A-Za-z0-9])"#
    )

    static func display(_ source: String) -> String {
        guard !source.contains("`"), !source.contains("://"), !source.contains("](") else { return source }
        guard source.utf8.contains(where: { $0 >= 48 && $0 <= 57 }) || source.contains(" · ") else { return source }
        return spaces.value(for: source) {
            var out = source.replacingOccurrences(of: " · ", with: "\u{00A0}·\u{00A0}")
            guard let token else { return out }
            let matches = token.matches(in: out, range: NSRange(out.startIndex..., in: out))
            for match in matches.reversed() {
                guard let range = Range(match.range, in: out) else { continue }
                let segment = String(out[range])
                // Short units and routes form one reading unit. Numeric glyphs
                // retain their original sequence and tabular alignment.
                let replacement = segment
                    .replacingOccurrences(of: " ", with: "\u{00A0}")
                    .replacingOccurrences(of: "/", with: "\u{2060}/\u{2060}")
                    .replacingOccurrences(of: "→", with: "\u{2060}→\u{2060}")
                if replacement != segment { out.replaceSubrange(range, with: replacement) }
            }
            if let adjustment, out.contains(where: { "+−±".contains($0) }) {
                out = adjustment.stringByReplacingMatches(in: out, range: NSRange(out.startIndex..., in: out),
                    withTemplate: "$1\u{00A0}$2\u{2060}$3\u{00A0}")
            }
            if let identifier, out.contains(" ") {
                out = identifier.stringByReplacingMatches(in: out, range: NSRange(out.startIndex..., in: out),
                    withTemplate: "$1\u{2060}$2\u{00A0}$3")
            }
            return out
        }
    }
}
