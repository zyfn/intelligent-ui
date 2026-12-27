import IntelligentUICore
import SwiftUI
import WebKit

/// Opt-in sandboxed read-only HTML surface backed by a non-persistent `WKWebView`.
///
/// Security guarantees:
/// - Disabled by default unless the host explicitly includes `.htmlView` in `enabledExtendedPrimitives`.
/// - `WKWebsiteDataStore.nonPersistent()` (zero persistent cookies/storage).
/// - `allowsContentJavaScript = false` (no script execution).
/// - Strict read-only CSP (`default-src 'none'; style-src 'unsafe-inline'; img-src data:;`) injected automatically.
/// - Strict `WKNavigationDelegate` cancels all external links, form posts, and sub-navigations.
struct HtmlViewPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @State private var measuredHeight: CGFloat = 188

    var body: some View {
        let title = element.props["title"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let rawHTML = element.props["html"]?.stringValue ?? ""
        let shape = RoundedRectangle(cornerRadius: CGFloat(config.tokens.radiusLarge), style: .continuous)

        if config.enabledExtendedPrimitives.contains(.htmlView) {
            let document = Self.wrapSandboxedDocument(html: rawHTML, isDark: colorScheme == .dark)
            VStack(alignment: .leading, spacing: 0) {
                if !title.isEmpty {
                    HStack(spacing: 6) {
                        Image(systemName: "doc.richtext")
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                        SwiftUI.Text(title)
                            .font(.system(size: CGFloat(max(12, config.tokens.microSize)), weight: .medium))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                            .lineLimit(1)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(config.tokens.cardSoftSurface.swiftUIColor)

                    Rectangle()
                        .fill(config.tokens.separatorColor.swiftUIColor)
                        .frame(maxWidth: .infinity)
                        .frame(height: 0.5)
                }

                SandboxedHtmlWebView(
                    htmlDocument: document,
                    isDark: colorScheme == .dark,
                    onContentHeight: { height in
                        let clamped = min(420, max(120, ceil(height)))
                        if abs(clamped - measuredHeight) > 4 {
                            measuredHeight = clamped
                        }
                    }
                )
                .frame(height: measuredHeight)
                .frame(maxWidth: .infinity)
            }
            .background(config.tokens.cardSurface.swiftUIColor, in: shape)
            .clipShape(shape)
            .overlay {
                shape.strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.75)
            }
            .accessibilityLabel(title.isEmpty ? "Embedded HTML content" : title)
        } else {
            SwiftUI.Text(title.isEmpty ? "Embedded Content" : title)
                .font(.subheadline)
                .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
        }
    }

    static func wrapSandboxedDocument(html: String, isDark: Bool) -> String {
        let cspMeta = #"<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">"#
        let viewportMeta = #"<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">"#
        let colorSchemeMeta = #"<meta name="color-scheme" content="\#(isDark ? "dark" : "light")">"#
        let textHex = isDark ? "#F4F4F5" : "#0D0D0D"
        let baseStyle = """
        <style>
        :root { color-scheme: \(isDark ? "dark" : "light"); }
        html, body {
          margin: 0;
          padding: 0;
          background: transparent;
          color: \(textHex);
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
          -webkit-text-size-adjust: 100%;
          overflow-x: hidden;
        }
        </style>
        """
        let injection = "\(cspMeta)\n\(viewportMeta)\n\(colorSchemeMeta)\n\(baseStyle)"
        let trimmed = html.trimmingCharacters(in: .whitespacesAndNewlines)
        let lower = trimmed.lowercased()
        if let headStart = lower.range(of: "<head"),
           let headClose = lower[headStart.upperBound...].firstIndex(of: ">") {
            let offset = lower.distance(from: lower.startIndex, to: lower.index(after: headClose))
            let idx = trimmed.index(trimmed.startIndex, offsetBy: offset)
            return String(trimmed[..<idx]) + "\n" + injection + "\n" + String(trimmed[idx...])
        }
        if let htmlStart = lower.range(of: "<html"),
           let htmlClose = lower[htmlStart.upperBound...].firstIndex(of: ">") {
            let offset = lower.distance(from: lower.startIndex, to: lower.index(after: htmlClose))
            let idx = trimmed.index(trimmed.startIndex, offsetBy: offset)
            return String(trimmed[..<idx]) + "\n<head>\n" + injection + "\n</head>\n" + String(trimmed[idx...])
        }
        return "<!doctype html>\n<html><head>\(injection)</head><body style=\"padding:12px;\">\(trimmed)</body></html>"
    }
}

private final class SandboxedHtmlNavigationDelegate: NSObject, WKNavigationDelegate {
    var lastLoadedHTML: String = ""
    var onContentHeight: ((CGFloat) -> Void)?

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
        if navigationAction.navigationType == .other,
           let url = navigationAction.request.url,
           (url.absoluteString == "about:blank" || url.scheme == "about") {
            decisionHandler(.allow)
            return
        }
        if navigationAction.navigationType == .other && navigationAction.request.url == nil {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        #if canImport(UIKit)
        let h = webView.scrollView.contentSize.height
        if h > 40 {
            onContentHeight?(h)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { [weak webView, weak self] in
            guard let webView else { return }
            let settled = webView.scrollView.contentSize.height
            if settled > 40 {
                self?.onContentHeight?(settled)
            }
        }
        #elseif canImport(AppKit)
        let script = "Math.ceil(Math.max(document.body ? document.body.getBoundingClientRect().height : 0, document.body ? document.body.offsetHeight : 0))"
        webView.evaluateJavaScript(script, in: nil, in: .defaultClient) { [weak self] result in
            guard case let .success(value) = result, let number = value as? NSNumber else { return }
            let measured = CGFloat(number.doubleValue)
            if measured > 24 {
                self?.onContentHeight?(measured)
            }
        }
        #endif
    }
}

@MainActor
private func makeSandboxedWebViewConfiguration() -> WKWebViewConfiguration {
    let cfg = WKWebViewConfiguration()
    cfg.websiteDataStore = .nonPersistent()
    cfg.defaultWebpagePreferences.allowsContentJavaScript = false
    return cfg
}

#if canImport(UIKit)
private struct SandboxedHtmlWebView: UIViewRepresentable {
    let htmlDocument: String
    let isDark: Bool
    let onContentHeight: (CGFloat) -> Void

    func makeCoordinator() -> SandboxedHtmlNavigationDelegate {
        let coordinator = SandboxedHtmlNavigationDelegate()
        coordinator.onContentHeight = onContentHeight
        return coordinator
    }

    func makeUIView(context: Context) -> WKWebView {
        let webView = WKWebView(frame: .zero, configuration: makeSandboxedWebViewConfiguration())
        webView.navigationDelegate = context.coordinator
        webView.overrideUserInterfaceStyle = isDark ? .dark : .light
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.scrollView.bounces = false
        context.coordinator.lastLoadedHTML = htmlDocument
        webView.loadHTMLString(htmlDocument, baseURL: nil)
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.onContentHeight = onContentHeight
        webView.overrideUserInterfaceStyle = isDark ? .dark : .light
        if context.coordinator.lastLoadedHTML != htmlDocument {
            context.coordinator.lastLoadedHTML = htmlDocument
            webView.loadHTMLString(htmlDocument, baseURL: nil)
        }
    }
}
#elseif canImport(AppKit)
private struct SandboxedHtmlWebView: NSViewRepresentable {
    let htmlDocument: String
    let isDark: Bool
    let onContentHeight: (CGFloat) -> Void

    func makeCoordinator() -> SandboxedHtmlNavigationDelegate {
        let coordinator = SandboxedHtmlNavigationDelegate()
        coordinator.onContentHeight = onContentHeight
        return coordinator
    }

    func makeNSView(context: Context) -> WKWebView {
        let webView = WKWebView(frame: .zero, configuration: makeSandboxedWebViewConfiguration())
        webView.navigationDelegate = context.coordinator
        webView.appearance = NSAppearance(named: isDark ? .darkAqua : .aqua)
        webView.setValue(false, forKey: "drawsBackground")
        context.coordinator.lastLoadedHTML = htmlDocument
        webView.loadHTMLString(htmlDocument, baseURL: nil)
        return webView
    }

    func updateNSView(_ webView: WKWebView, context: Context) {
        context.coordinator.onContentHeight = onContentHeight
        webView.appearance = NSAppearance(named: isDark ? .darkAqua : .aqua)
        if context.coordinator.lastLoadedHTML != htmlDocument {
            context.coordinator.lastLoadedHTML = htmlDocument
            webView.loadHTMLString(htmlDocument, baseURL: nil)
        }
    }
}
#endif
