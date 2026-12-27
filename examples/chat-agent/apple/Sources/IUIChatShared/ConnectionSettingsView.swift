import SwiftUI

public struct ConnectionSettingsView: View {
    @ObservedObject public var viewModel: ChatViewModel
    public let onTestConnection: () -> Void
    @Environment(\.dismiss) private var dismiss

    public init(viewModel: ChatViewModel, onTestConnection: @escaping () -> Void) {
        self.viewModel = viewModel
        self.onTestConnection = onTestConnection
    }

    public var body: some View {
        NavigationStack {
            Form {
                Section("Agent Server") {
                    TextField("http://127.0.0.1:8787", text: $viewModel.settings.serverURLString)
                        #if os(iOS)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                        .keyboardType(.URL)
                        #endif
                        .font(.system(.body, design: .monospaced))

                    HStack {
                        Button("Test Connection") {
                            onTestConnection()
                        }
                        Spacer()
                        if let health = viewModel.health, health.ok {
                            Text("\(health.mode) · \(health.toolCount ?? 0) tools")
                                .font(.caption.monospaced())
                                .foregroundStyle(.secondary)
                        } else {
                            Text("Offline")
                                .font(.caption.monospaced())
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                Section {
                    SecureField("API Key (optional)", text: $viewModel.settings.apiKey)
                        .font(.system(.body, design: .monospaced))
                    TextField("Base URL (optional)", text: $viewModel.settings.baseUrl)
                        #if os(iOS)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                        .keyboardType(.URL)
                        #endif
                        .font(.system(.body, design: .monospaced))
                    TextField("Model ID override (optional)", text: $viewModel.settings.model)
                        #if os(iOS)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                        #endif
                        .font(.system(.body, design: .monospaced))

                    if viewModel.settings.hasOverrides {
                        Button("Clear In-Memory Overrides", role: .destructive) {
                            viewModel.settings.apiKey = ""
                            viewModel.settings.baseUrl = ""
                            viewModel.settings.model = ""
                        }
                    }
                } header: {
                    Text("In-Memory Model Overrides")
                } footer: {
                    Text("Overrides are kept strictly in RAM for the current app session and are never written to disk.")
                }

                Section("Appearance") {
                    Picker("Theme", selection: $viewModel.settings.appearance) {
                        ForEach(AppAppearancePreference.allCases) { item in
                            Text(item.label).tag(item)
                        }
                    }
                    .pickerStyle(.segmented)

                    Toggle("Assistant Card Surface", isOn: $viewModel.settings.assistantUsesBubbles)
                }
            }
            #if os(macOS)
            .formStyle(.grouped)
            .frame(minWidth: 440, minHeight: 400)
            #endif
            .navigationTitle("Settings")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}
