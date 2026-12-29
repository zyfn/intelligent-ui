import SwiftUI

public struct ChatComposerView: View {
    @Binding public var text: String
    public let isStreaming: Bool
    public let isDisabled: Bool
    public let onSend: () -> Void
    public let onStop: () -> Void

    @Environment(\.colorScheme) private var colorScheme
    private var isDark: Bool { colorScheme == .dark }

    private var canSend: Bool {
        !isDisabled && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    public init(
        text: Binding<String>,
        isStreaming: Bool,
        isDisabled: Bool = false,
        onSend: @escaping () -> Void,
        onStop: @escaping () -> Void
    ) {
        self._text = text
        self.isStreaming = isStreaming
        self.isDisabled = isDisabled
        self.onSend = onSend
        self.onStop = onStop
    }

    public var body: some View {
        let chinese = Locale.preferredLanguages.first?.lowercased().hasPrefix("zh") == true
        let activeButtonFill = isDark
            ? Color.white
            : Color(red: 0.051, green: 0.051, blue: 0.051)
        let activeButtonInk = isDark
            ? Color(red: 0.067, green: 0.067, blue: 0.075)
            : Color.white
        let pillFill = isDark
            ? Color(red: 0.1843, green: 0.1843, blue: 0.1843)
            : Color.white

        HStack(alignment: .bottom, spacing: 10) {
            TextField(
                chinese ? "想聊点什么？" : "Ask anything",
                text: $text,
                axis: .vertical
            )
            .textFieldStyle(.plain)
            .lineLimit(1...5)
            .font(.system(size: 15.5))
            .padding(.vertical, 10)
            .frame(minHeight: 44)
            .accessibilityIdentifier("chat.compose")
            #if os(macOS)
            .onSubmit {
                if canSend && !isStreaming { onSend() }
            }
            #endif

            if isStreaming {
                Button(action: onStop) {
                    Image(systemName: "stop.fill")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundStyle(activeButtonInk)
                        .frame(width: 32, height: 32)
                        .background(activeButtonFill, in: Circle())
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(chinese ? "停止生成" : "Stop generating")
            } else {
                Button(action: onSend) {
                    Image(systemName: "arrow.up")
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(canSend ? activeButtonInk : Color.secondary)
                        .frame(width: 32, height: 32)
                        .background(
                            canSend ? activeButtonFill : Color.primary.opacity(isDark ? 0.10 : 0.07),
                            in: Circle()
                        )
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(!canSend)
                .accessibilityLabel(chinese ? "发送消息" : "Send message")
            }
        }
        .padding(.leading, 18)
        .padding(.trailing, 2)
        .background(pillFill, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .strokeBorder(Color.primary.opacity(isDark ? 0.10 : 0.07), lineWidth: 0.5)
        }
        .shadow(
            color: Color.black.opacity(isDark ? 0.26 : 0.055),
            radius: 10,
            x: 0,
            y: 3
        )
    }
}
