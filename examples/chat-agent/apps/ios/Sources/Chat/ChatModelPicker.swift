import SwiftUI

struct ChatModelPicker: View {
    let models: [ChatModelOption]
    let selectedModelID: String
    let isChangingModel: Bool
    let isBusy: Bool
    let onSelect: (String) -> Void

    private var modelName: String {
        models.first(where: { $0.id == selectedModelID })?.name ?? "选择模型"
    }

    var body: some View {
        Menu {
            ForEach(models) { model in
                Button {
                    onSelect(model.id)
                } label: {
                    if model.id == selectedModelID { Label(model.name, systemImage: "checkmark") }
                    else { Text(model.name + (model.configured ? "" : "（未配置）")) }
                }
                .disabled(!model.configured)
            }
        } label: {
            VStack(spacing: 2) {
                Text("个人助理").font(.headline).foregroundStyle(.primary)
                HStack(spacing: 4) {
                    Text(modelName).lineLimit(1)
                    if isChangingModel { ProgressView().controlSize(.mini) }
                    else { Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold)) }
                }
                .font(.caption).foregroundStyle(.secondary)
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .disabled(isBusy || models.isEmpty)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("切换模型，当前\(modelName)")
        .accessibilityValue(isChangingModel ? "正在切换" : modelName)
    }
}
