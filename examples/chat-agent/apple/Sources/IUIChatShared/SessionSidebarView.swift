import SwiftUI

public struct SessionSidebarView: View {
    @ObservedObject public var viewModel: ChatViewModel
    public let onNewChat: () -> Void
    public let onSelectSession: (String) -> Void
    public let onDeleteSession: (String) -> Void
    public let onRefresh: () -> Void
    public var onOpenSettings: (() -> Void)? = nil
    public var onClose: (() -> Void)? = nil

    @Environment(\.colorScheme) private var colorScheme
    private var isDark: Bool { colorScheme == .dark }

    private var sidebarBackground: Color {
        isDark
            ? Color(red: 0.0902, green: 0.0902, blue: 0.0902)
            : Color(red: 0.9686, green: 0.9686, blue: 0.9725)
    }

    public init(
        viewModel: ChatViewModel,
        onNewChat: @escaping () -> Void,
        onSelectSession: @escaping (String) -> Void,
        onDeleteSession: @escaping (String) -> Void,
        onRefresh: @escaping () -> Void,
        onOpenSettings: (() -> Void)? = nil,
        onClose: (() -> Void)? = nil
    ) {
        self.viewModel = viewModel
        self.onNewChat = onNewChat
        self.onSelectSession = onSelectSession
        self.onDeleteSession = onDeleteSession
        self.onRefresh = onRefresh
        self.onOpenSettings = onOpenSettings
        self.onClose = onClose
    }

    public var body: some View {
        VStack(spacing: 0) {
            headerBar
            Divider()

            if viewModel.sessions.isEmpty {
                VStack(spacing: 8) {
                    Spacer()
                    Image(systemName: "bubble.left.and.text.bubble.right")
                        .font(.title3)
                        .foregroundStyle(.tertiary)
                    Text("No saved sessions yet")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    Spacer()
                }
                .frame(maxWidth: .infinity)
            } else {
                List {
                    ForEach(viewModel.sessions) { session in
                        let isSelected = viewModel.activeSession?.id == session.id
                        Button {
                            onSelectSession(session.id)
                        } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(session.title)
                                    .font(.system(size: 14, weight: isSelected ? .semibold : .regular))
                                    .foregroundStyle(.primary)
                                    .lineLimit(1)
                                if let preview = session.preview?.trimmingCharacters(in: .whitespacesAndNewlines),
                                   !preview.isEmpty,
                                   preview != session.title {
                                    Text(preview)
                                        .font(.system(size: 12))
                                        .foregroundStyle(.secondary)
                                        .lineLimit(1)
                                }
                            }
                            .padding(.vertical, 7)
                            .padding(.horizontal, 10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(
                                isSelected
                                    ? Color.primary.opacity(isDark ? 0.10 : 0.065)
                                    : Color.clear,
                                in: RoundedRectangle(cornerRadius: 10, style: .continuous)
                            )
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .listRowInsets(EdgeInsets(top: 2, leading: 8, bottom: 2, trailing: 8))
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                            Button(role: .destructive) {
                                onDeleteSession(session.id)
                            } label: {
                                Label("Delete", systemImage: "trash")
                            }
                        }
                        .contextMenu {
                            Button(role: .destructive) {
                                onDeleteSession(session.id)
                            } label: {
                                Label("Delete Session", systemImage: "trash")
                            }
                        }
                    }
                }
                .listStyle(.plain)
                .scrollContentBackground(.hidden)
            }

            Divider()
            footerPreferences
        }
        .background(sidebarBackground.ignoresSafeArea())
    }

    private var headerBar: some View {
        VStack(spacing: 10) {
            HStack(spacing: 8) {
                ZStack {
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(isDark ? Color(red: 0.945, green: 0.945, blue: 0.953) : Color(red: 0.094, green: 0.094, blue: 0.106))
                        .frame(width: 22, height: 22)
                    Image(systemName: "square.3.layers.3d.top.filled")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(isDark ? Color(red: 0.067, green: 0.067, blue: 0.075) : Color.white)
                }
                Text("IUIChat")
                    .font(.system(size: 15, weight: .bold))
                Spacer()
                Button(action: onRefresh) {
                    Image(systemName: "arrow.clockwise")
                        .font(.system(size: 12.5))
                        .foregroundStyle(.secondary)
                        .padding(5)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Refresh sessions")

                if let onClose {
                    Button(action: onClose) {
                        Image(systemName: "xmark")
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(.secondary)
                            .padding(5)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Close sidebar")
                }
            }

            Button(action: onNewChat) {
                HStack(spacing: 7) {
                    Image(systemName: "square.and.pencil")
                        .font(.system(size: 12.5, weight: .medium))
                    Text("New Chat")
                        .font(.system(size: 13, weight: .semibold))
                    Spacer()
                }
                .foregroundStyle(.primary)
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .background(
                    Color.primary.opacity(isDark ? 0.09 : 0.055),
                    in: RoundedRectangle(cornerRadius: 9, style: .continuous)
                )
            }
            .buttonStyle(.plain)
            .disabled(viewModel.isStreaming)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
    }

    private var footerPreferences: some View {
        Button {
            onOpenSettings?()
        } label: {
            HStack(spacing: 9) {
                Image(systemName: "gearshape")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(.secondary)
                Text("Settings")
                    .font(.system(size: 14, weight: .medium))
                    .foregroundStyle(.primary)
                Spacer()
                if !viewModel.isServerOnline {
                    Circle()
                        .fill(Color.secondary.opacity(0.45))
                        .frame(width: 6, height: 6)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 6)
        .padding(.vertical, 6)
        .accessibilityLabel("Open settings")
    }
}
