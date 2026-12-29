import Foundation

/// Presentation-only typesetting. It never changes a node's value, clipboard
/// export, inline code, link target or the action sent to the caller.
enum ReadingTypography {
    private static let spaces = SourceArtifacts<String>(count: 512, cost: 1_500_000)
    private static let token = try? NSRegularExpression(
        pattern: #"(?<!\d)(?:\d{1,2}:\d{2}\s*[→–—]\s*\d{1,2}:\d{2}|\p{Sc}\h?\d[\d,.]*(?:/\p{L}{1,6})?|\d+(?:[.,]\d+)*\h?(?:km/h|m/s|m²|°[CF]|(?:[kmc]?m|kg|g|ms|s|h|MB|GB|TB|kWh|mL|Hz|W|pt|px|USD|EUR|CNY)(?![A-Za-z])|"#
            + IntelligentUIStrings.quantityWords + "))"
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
                let replacement = groupCurrency(segment)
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

    // Group only an unambiguous currency prefix. Never reinterpret a year,
    // an identifier, a local decimal comma or an already grouped price.
    private static func groupCurrency(_ value: String) -> String {
        guard value.unicodeScalars.first?.properties.generalCategory == .currencySymbol else { return value }
        let suffix = value.dropFirst()
        let digits = suffix.prefix { $0.isASCII && $0.isNumber }
        guard digits.count >= 4, !suffix.dropFirst(digits.count).hasPrefix(",") else { return value }
        return String(value.prefix(1)) + groupedAmount(String(digits)) + suffix.dropFirst(digits.count)
    }

    static func groupedAmount(_ digits: String) -> String {
        let count = digits.utf8.count
        guard (4...16).contains(count), digits.first != "0", digits.utf8.allSatisfy({ (48...57).contains($0) }) else {
            return digits
        }
        var result = ""
        for (i,c) in digits.enumerated() {
            if i > 0 && (count - i).isMultiple(of: 3) { result.append(",") }
            result.append(c)
        }
        return result
    }
}
