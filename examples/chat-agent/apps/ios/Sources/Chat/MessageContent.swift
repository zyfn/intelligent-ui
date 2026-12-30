import Foundation

/// Delta text can contain incomplete MDX; show only prose before its first
/// declaration or JSX/expression while waiting for the compiled program.
enum ChatStreamPreview {
    static func prefix(_ source: String) -> String {
        var visible: [String] = []
        var fence: String?
        let declarations = ["export const ", "const ", "let ", "var ", "function "]
        let lines = source.components(separatedBy: "\n")
        for (index, raw) in lines.enumerated() {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if let marker = fence {
                visible.append(raw)
                if line.hasPrefix(marker) { fence = nil }
                continue
            }
            if line.hasPrefix("```") || line.hasPrefix("~~~") {
                let marker = String(line.prefix { $0 == line.first })
                let language = line.dropFirst(marker.count).lowercased().trimmingCharacters(in: .whitespaces)
                if ["mdx", "jsx", "tsx"].contains(where: {
                    $0 == language || (index == lines.count - 1 && $0.hasPrefix(language))
                }) { break }
                fence = marker
                visible.append(raw)
                continue
            }
            if !line.isEmpty && declarations.contains(where: { line.hasPrefix($0) || $0.hasPrefix(line) }) { break }
            if let boundary = raw.indices.first(where: { index in
                if raw[index] == "{" { return true }
                guard raw[index] == "<" else { return false }
                let next = raw.index(after: index)
                return next == raw.endIndex || raw[next].isLetter || raw[next] == "/"
            }) {
                visible.append(String(raw[..<boundary]))
                break
            }
            visible.append(raw)
        }
        return visible.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
