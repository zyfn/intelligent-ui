import IntelligentUICore
import SwiftUI

struct ButtonPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiCardDepth) private var cardDepth
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let variant = element.props["variant"]?.stringValue ?? "solid"
        let colorName = element.props["color"]?.stringValue ?? "primary"
        let pill = element.props["pill"]?.boolValue ?? false
        let block = element.props["block"]?.boolValue ?? false
        let label = element.props["label"]?.stringValue ?? store.collectPlainText(nodeId: element.id)
        let trimmedLabel = label.trimmingCharacters(in: .whitespacesAndNewlines)
        let iconStartName = element.props["iconStart"]?.stringValue
        let iconStartSymbol: String? = iconStartName.flatMap { name in
            PrimitiveRegistry.iconAllowlist.contains(name) ? IconPrimitiveView.sfSymbolName(for: name) : nil
        }
        let iconEndName = element.props["iconEnd"]?.stringValue
        let iconEndSymbol: String? = iconEndName.flatMap { name in
            PrimitiveRegistry.iconAllowlist.contains(name) ? IconPrimitiveView.sfSymbolName(for: name) : nil
        }
        let isDisabled = element.props["disabled"]?.boolValue ?? false
        let loading = element.props["loading"]?.boolValue ?? false
        let interactionDisabled = isDisabled || loading
        let onClickCb = element.props["onClick"]?.callbackId
        let declarativeAction = ActionEnvelope.from(propValue: element.props["action"])
        let iconOnlySymbol = iconStartSymbol ?? iconEndSymbol
        let isIconOnly = !block && trimmedLabel.isEmpty && iconOnlySymbol != nil

        let baseSolidFill: Color = switch colorName {
        case "danger": config.tokens.dangerColor.swiftUIColor
        default: config.tokens.accentColor.swiftUIColor
        }
        let solidFill: Color = loading ? baseSolidFill.opacity(0.82) : baseSolidFill
        let solidForeground: Color = colorName == "danger"
            ? .white
            : config.tokens.onAccentColor.swiftUIColor
        let nonSolidForeground: Color = colorName == "danger"
            ? config.tokens.dangerColor.swiftUIColor
            : config.tokens.semanticForegroundColor(for: "default")
        let spinnerScheme: ColorScheme = (variant == "solid")
            ? (colorName == "danger" ? .dark : (colorScheme == .dark ? .light : .dark))
            : colorScheme

        let cornerRadius = Self.resolvedCornerRadius(
            isIconOnly: isIconOnly,
            pill: pill,
            radiusMedium: config.tokens.radiusMedium
        )
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)

        Button {
            guard !loading && !isDisabled else { return }
            if let onClickCb {
                config.onCallback(onClickCb, [])
            } else if let declarativeAction,
                      (try? ActionValidator.validate(declarativeAction, isUserInteraction: true)) != nil {
                config.onAction(declarativeAction)
            }
        } label: {
            if isIconOnly, let iconOnlySymbol {
                Group {
                    if loading {
                        ProgressView()
                            .controlSize(.small)
                            .tint(variant == "solid" ? solidForeground : nonSolidForeground)
                            .colorScheme(spinnerScheme)
                    } else {
                        Image(systemName: iconOnlySymbol)
                            .font(.system(size: 15, weight: .semibold))
                    }
                }
                .frame(width: 36, height: 36)
                .foregroundStyle(variant == "solid" ? solidForeground : nonSolidForeground)
                .background(buttonBackground(variant: variant, colorName: colorName, solidFill: solidFill), in: shape)
                .overlay {
                    if variant == "outline" {
                        shape.strokeBorder(Color.primary.opacity(0.22), lineWidth: 0.85)
                    } else if variant == "soft" {
                        shape.strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                    }
                }
                .contentShape(shape)
            } else if variant == "ghost" && block && iconEndSymbol != nil {
                HStack(spacing: 10) {
                    if loading {
                        ProgressView()
                            .controlSize(.small)
                            .tint(nonSolidForeground)
                    } else if let iconStartSymbol {
                        Image(systemName: iconStartSymbol)
                            .font(.system(size: 13.5, weight: .medium))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                    }
                    SwiftUI.Text(label)
                        .font(.system(
                            size: CGFloat(max(13.5, config.tokens.bodySize - 0.5)),
                            weight: .regular
                        ))
                        .multilineTextAlignment(.leading)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 8)
                    if let iconEndSymbol {
                        Image(systemName: iconEndSymbol)
                            .font(.system(size: 12.5, weight: .medium))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                    }
                }
                .padding(.horizontal, 2)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 38, alignment: .leading)
                .foregroundStyle(nonSolidForeground)
                .contentShape(Rectangle())
            } else {
                HStack(spacing: 6) {
                    if loading {
                        ProgressView()
                            .controlSize(.small)
                            .tint(variant == "solid" ? solidForeground : nonSolidForeground)
                            .colorScheme(spinnerScheme)
                    } else if let iconStartSymbol {
                        Image(systemName: iconStartSymbol)
                            .font(.system(size: 13, weight: .semibold))
                    }
                    SwiftUI.Text(label)
                        .font(.system(
                            size: CGFloat(max(14, config.tokens.captionSize)),
                            weight: variant == "solid" ? .semibold : .medium
                        ))
                        .lineLimit(block ? 2 : 1)
                    if let iconEndSymbol {
                        Image(systemName: iconEndSymbol)
                            .font(.system(size: 13, weight: .semibold))
                    }
                }
                .fixedSize(horizontal: !block, vertical: false)
                .padding(.horizontal, pill ? 16 : 14)
                .padding(.vertical, pill ? 8.5 : 7.5)
                .frame(minWidth: block ? nil : 38, maxWidth: block ? .infinity : nil, minHeight: pill ? 36 : 34)
                .foregroundStyle(variant == "solid" ? solidForeground : nonSolidForeground)
                .background(buttonBackground(variant: variant, colorName: colorName, solidFill: solidFill), in: shape)
                .overlay {
                    if variant == "outline" {
                        shape.strokeBorder(Color.primary.opacity(0.22), lineWidth: 0.85)
                    } else if variant == "soft" {
                        shape.strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5)
                    }
                }
                .contentShape(shape)
            }
        }
        .buttonStyle(.plain)
        .disabled(isDisabled && !loading)
        .allowsHitTesting(!interactionDisabled)
        .opacity(isDisabled && !loading ? 0.38 : 1.0)
        .accessibilityValue(loading ? config.strings.buttonLoading : "")
    }

    static func resolvedCornerRadius(
        isIconOnly: Bool,
        pill: Bool,
        radiusMedium: Double
    ) -> CGFloat {
        let crispRect = min(8, CGFloat(radiusMedium))
        if isIconOnly {
            return pill ? 999 : crispRect
        }
        return pill ? 999 : crispRect
    }

    private func buttonBackground(variant: String, colorName: String, solidFill: Color) -> Color {
        switch variant {
        case "solid":
            return solidFill
        case "soft":
            if colorName == "danger" {
                return config.tokens.dangerColor.swiftUIColor.opacity(0.12)
            }
            return cardDepth == 0
                ? config.tokens.cardSurface.swiftUIColor
                : config.tokens.cardSoftSurface.swiftUIColor
        case "outline":
            return cardDepth == 0 ? config.tokens.cardSurface.swiftUIColor : .clear
        default:
            return .clear
        }
    }
}

/// Nested `Pressable` auto-downgrades to non-interactive container to prevent double-trigger (L11).
struct PressablePrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsidePressable) private var insidePressable

    var body: some View {
        let disabled = element.props["disabled"]?.boolValue ?? false
        let ariaLabel = element.props["ariaLabel"]?.stringValue
        let onClickCb = element.props["onClick"]?.callbackId
        let declarativeAction = ActionEnvelope.from(propValue: element.props["action"])

        let content = AutoSpacedVStack(
            store: store,
            childIds: element.children,
            alignment: .leading,
            config: config
        )

        if insidePressable || disabled || (onClickCb == nil && declarativeAction == nil) {
            content
        } else {
            Button {
                if let onClickCb {
                    config.onCallback(onClickCb, [])
                } else if let declarativeAction,
                          (try? ActionValidator.validate(declarativeAction, isUserInteraction: true)) != nil {
                    config.onAction(declarativeAction)
                }
            } label: {
                content
            }
            .buttonStyle(.plain)
            .environment(\.iuiInsidePressable, true)
            .accessibilityLabel(ariaLabel ?? "")
        }
    }
}

struct InputPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.iuiInsideRow) private var insideRow
    @FocusState private var isFocused: Bool
    @State private var optimistic: OptimisticControlState<String>

    init(element: VirtualElementNode, config: IntelligentUIRenderConfig) {
        self.element = element
        self.config = config
        let initial = element.props["value"]?.stringValue ?? element.props["defaultValue"]?.stringValue ?? ""
        self._optimistic = State(initialValue: OptimisticControlState(initialValue: initial))
    }

    var body: some View {
        let placeholder = element.props["placeholder"]?.stringValue ?? ""
        let inputType = element.props["inputType"]?.stringValue ?? "text"
        let invalid = element.props["invalid"]?.boolValue ?? false
        let disabled = element.props["disabled"]?.boolValue ?? false
        let onChangeCb = element.props["onChange"]?.callbackId
        let controlled = element.props["value"]?.stringValue
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        let fill = config.tokens.cardSurface.swiftUIColor
        let defaultBorder = colorScheme == .dark ? Color.white.opacity(0.16) : Color.primary.opacity(0.13)
        let borderColor: Color = invalid
            ? config.tokens.dangerColor.swiftUIColor
            : (isFocused ? config.tokens.accentColor.swiftUIColor : defaultBorder)
        let borderWidth: CGFloat = (invalid || isFocused) ? 1.25 : 1

        let binding = Binding<String>(
            get: { optimistic.value },
            set: { next in
                optimistic.applyLocalEdit(next)
                if let onChangeCb {
                    config.onCallback(onChangeCb, [.string(next)])
                }
            }
        )

        TextField(placeholder, text: binding)
            .textFieldStyle(.plain)
            .focused($isFocused)
            .modifier(InputKeyboardModifier(inputType: inputType))
            .font(.system(size: CGFloat(config.tokens.bodySize)))
            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
            .monospacedDigit()
            .padding(.horizontal, 12)
            .padding(.vertical, 9.5)
            .frame(minWidth: insideRow ? 92 : nil, maxWidth: .infinity)
            .background(fill, in: shape)
            .overlay {
                shape.strokeBorder(borderColor, lineWidth: borderWidth)
            }
            .disabled(disabled)
            .opacity(disabled ? 0.48 : 1.0)
            .onChange(of: controlled) { _, newValue in
                optimistic.syncFromSandbox(newValue)
            }
    }
}

private struct InputKeyboardModifier: ViewModifier {
    let inputType: String

    func body(content: Content) -> some View {
        #if os(iOS)
        switch inputType {
        case "number":
            content.keyboardType(.decimalPad)
        case "email":
            content
                .keyboardType(.emailAddress)
                .textContentType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
        default:
            content
        }
        #else
        content
        #endif
    }
}

struct TextareaPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @FocusState private var isFocused: Bool
    @State private var optimistic: OptimisticControlState<String>

    init(element: VirtualElementNode, config: IntelligentUIRenderConfig) {
        self.element = element
        self.config = config
        let initial = element.props["value"]?.stringValue ?? element.props["defaultValue"]?.stringValue ?? ""
        self._optimistic = State(initialValue: OptimisticControlState(initialValue: initial))
    }

    var body: some View {
        let minRows = max(2, element.props["rows"]?.intValue ?? 3)
        let maxRows = element.props["maxRows"]?.intValue.map { max(minRows, $0) }
        let autoResize = element.props["autoResize"]?.boolValue ?? false
        let invalid = element.props["invalid"]?.boolValue ?? false
        let disabled = element.props["disabled"]?.boolValue ?? false
        let onChangeCb = element.props["onChange"]?.callbackId
        let controlled = element.props["value"]?.stringValue
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        let fill = config.tokens.cardSurface.swiftUIColor
        let defaultBorder = colorScheme == .dark ? Color.white.opacity(0.16) : Color.primary.opacity(0.13)
        let borderColor: Color = invalid
            ? config.tokens.dangerColor.swiftUIColor
            : (isFocused ? config.tokens.accentColor.swiftUIColor : defaultBorder)
        let borderWidth: CGFloat = (invalid || isFocused) ? 1.25 : 1
        let lineHeight = CGFloat(max(20, config.tokens.bodySize * 1.38))
        let lineCount = max(minRows, optimistic.value.components(separatedBy: "\n").count)
        let resolvedRows: Int = {
            if autoResize {
                return maxRows.map { min(lineCount, $0) } ?? lineCount
            }
            return minRows
        }()
        let minHeight = CGFloat(minRows) * lineHeight
        let targetHeight = CGFloat(resolvedRows) * lineHeight
        let maxHeight = maxRows.map { CGFloat($0) * lineHeight }

        let binding = Binding<String>(
            get: { optimistic.value },
            set: { next in
                optimistic.applyLocalEdit(next)
                if let onChangeCb {
                    config.onCallback(onChangeCb, [.string(next)])
                }
            }
        )

        TextEditor(text: binding)
            .focused($isFocused)
            .scrollContentBackground(.hidden)
            .font(.system(size: CGFloat(config.tokens.bodySize)))
            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
            .frame(minHeight: autoResize ? targetHeight : minHeight, maxHeight: maxHeight)
            .padding(8)
            .background(fill, in: shape)
            .overlay {
                shape.strokeBorder(borderColor, lineWidth: borderWidth)
            }
            .disabled(disabled)
            .opacity(disabled ? 0.48 : 1.0)
            .onChange(of: controlled) { _, newValue in
                optimistic.syncFromSandbox(newValue)
            }
    }
}

struct CheckboxPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiGroupedChoiceRow) private var groupedRow
    @State private var optimistic: OptimisticControlState<Bool>

    init(element: VirtualElementNode, config: IntelligentUIRenderConfig) {
        self.element = element
        self.config = config
        let initial = element.props["checked"]?.boolValue ?? element.props["defaultChecked"]?.boolValue ?? false
        self._optimistic = State(initialValue: OptimisticControlState(initialValue: initial))
    }

    var body: some View {
        let label = element.props["label"]?.stringValue ?? ""
        let lineThrough = element.props["lineThrough"]?.boolValue ?? false
        let disabled = element.props["disabled"]?.boolValue ?? false
        let onChangeCb = element.props["onChange"]?.callbackId
        let controlled = element.props["checked"]?.boolValue
        let isChecked = optimistic.value
        let boxShape = RoundedRectangle(cornerRadius: 5.5, style: .continuous)

        Button {
            let next = !optimistic.value
            optimistic.applyLocalEdit(next)
            if let onChangeCb {
                config.onCallback(onChangeCb, [.bool(next)])
            }
        } label: {
            HStack(alignment: label.isEmpty ? .center : .top, spacing: 10) {
                ZStack {
                    boxShape
                        .fill(isChecked ? config.tokens.accentColor.swiftUIColor : config.tokens.cardSurface.swiftUIColor)
                        .frame(width: 18.5, height: 18.5)
                        .overlay {
                            if !isChecked {
                                boxShape.strokeBorder(Color.primary.opacity(0.24), lineWidth: 1.25)
                            }
                        }
                    if isChecked {
                        Image(systemName: "checkmark")
                            .font(.system(size: 10.5, weight: .bold))
                            .foregroundStyle(config.tokens.onAccentColor.swiftUIColor)
                    }
                }
                .padding(.top, label.isEmpty ? 0 : 1.5)

                if !label.isEmpty {
                    SwiftUI.Text(label)
                        .font(.system(size: CGFloat(config.tokens.bodySize - 0.5)))
                        .lineSpacing(2.5)
                        .strikethrough(lineThrough && isChecked)
                        .foregroundStyle(
                            lineThrough && isChecked
                                ? config.tokens.semanticForegroundColor(for: "secondary")
                                : config.tokens.semanticForegroundColor(for: "default")
                        )
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if groupedRow {
                    Spacer(minLength: 0)
                }
            }
            .padding(.vertical, groupedRow ? 9 : 2.5)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(disabled)
        .opacity(disabled ? 0.45 : 1.0)
        .accessibilityAddTraits(isChecked ? .isSelected : [])
        .accessibilityValue(isChecked ? config.strings.checked : config.strings.unchecked)
        .onChange(of: controlled) { _, newValue in
            optimistic.syncFromSandbox(newValue)
        }
    }
}

struct RadioGroupPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @State private var optimistic: OptimisticControlState<String>

    init(element: VirtualElementNode, config: IntelligentUIRenderConfig) {
        self.element = element
        self.config = config
        let initial = element.props["value"]?.stringValue ?? element.props["defaultValue"]?.stringValue ?? ""
        self._optimistic = State(initialValue: OptimisticControlState(initialValue: initial))
    }

    var body: some View {
        let options = parseChoiceOptions(element.props["options"])
        let rawDirection = (element.props["direction"]?.stringValue ?? "col").lowercased()
        let isHorizontal = rawDirection == "row" || rawDirection == "horizontal"
        let disabled = element.props["disabled"]?.boolValue ?? false
        let onChangeCb = element.props["onChange"]?.callbackId
        let controlled = element.props["value"]?.stringValue
        let borderColor = colorScheme == .dark ? Color.white.opacity(0.16) : Color.primary.opacity(0.13)

        Group {
            if isHorizontal {
                WrappingFlowLayout(horizontalSpacing: 16, verticalSpacing: 10) {
                    ForEach(options) { opt in
                        let selected = optimistic.value == opt.value
                        Button {
                            optimistic.applyLocalEdit(opt.value)
                            if let onChangeCb {
                                config.onCallback(onChangeCb, [.string(opt.value)])
                            }
                        } label: {
                            HStack(spacing: 8) {
                                radioCircle(selected: selected)
                                SwiftUI.Text(opt.label)
                                    .font(.system(
                                        size: CGFloat(config.tokens.bodySize - 0.5),
                                        weight: selected ? .medium : .regular
                                    ))
                                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                            }
                            .padding(.vertical, 2)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(disabled || opt.disabled)
                        .opacity((disabled || opt.disabled) ? 0.45 : 1.0)
                        .accessibilityAddTraits(selected ? .isSelected : [])
                    }
                }
            } else {
                let containerShape = RoundedRectangle(cornerRadius: 10, style: .continuous)
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(options.enumerated()), id: \.element.id) { idx, opt in
                        let selected = optimistic.value == opt.value
                        if idx > 0 {
                            Rectangle()
                                .fill(config.tokens.separatorColor.swiftUIColor)
                                .frame(maxWidth: .infinity)
                                .frame(height: 0.5)
                                .padding(.leading, 38)
                        }
                        Button {
                            optimistic.applyLocalEdit(opt.value)
                            if let onChangeCb {
                                config.onCallback(onChangeCb, [.string(opt.value)])
                            }
                        } label: {
                            HStack(spacing: 10) {
                                radioCircle(selected: selected)
                                SwiftUI.Text(opt.label)
                                    .font(.system(
                                        size: CGFloat(config.tokens.bodySize - 0.5),
                                        weight: selected ? .medium : .regular
                                    ))
                                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 10)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(disabled || opt.disabled)
                        .opacity((disabled || opt.disabled) ? 0.45 : 1.0)
                        .accessibilityAddTraits(selected ? .isSelected : [])
                    }
                }
                .background(config.tokens.cardSurface.swiftUIColor, in: containerShape)
                .overlay {
                    containerShape.strokeBorder(borderColor, lineWidth: 1)
                }
            }
        }
        .onChange(of: controlled) { _, newValue in
            optimistic.syncFromSandbox(newValue)
        }
    }

    @ViewBuilder
    private func radioCircle(selected: Bool) -> some View {
        let unselectedStroke = colorScheme == .dark ? Color.white.opacity(0.28) : Color.primary.opacity(0.24)
        ZStack {
            Circle()
                .fill(selected ? config.tokens.onAccentColor.swiftUIColor : config.tokens.cardSurface.swiftUIColor)
                .frame(width: 18, height: 18)
                .overlay {
                    Circle()
                        .strokeBorder(
                            selected ? config.tokens.accentColor.swiftUIColor : unselectedStroke,
                            lineWidth: selected ? 5.0 : 1.5
                        )
                }
        }
    }
}

/// Native expandable disclosure section supporting uncontrolled (`defaultOpen`) and controlled (`open` + `onOpenChange`) states.
struct CollapsiblePrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @State private var localOpen: Bool

    init(store: VirtualNodeStore, element: VirtualElementNode, config: IntelligentUIRenderConfig) {
        self.store = store
        self.element = element
        self.config = config
        let initial = element.props["open"]?.boolValue ?? element.props["defaultOpen"]?.boolValue ?? false
        self._localOpen = State(initialValue: initial)
    }

    var body: some View {
        let title = element.props["title"]?.stringValue ?? ""
        let subtitle = element.props["subtitle"]?.stringValue
        let controlled = element.props["open"]?.boolValue
        let onOpenChange = element.props["onOpenChange"]?.callbackId
        let isExpanded = controlled ?? localOpen

        VStack(alignment: .leading, spacing: 0) {
            Button {
                let next = !isExpanded
                withAnimation(.easeInOut(duration: 0.2)) {
                    localOpen = next
                }
                if let onOpenChange {
                    config.onCallback(onOpenChange, [.bool(next)])
                }
            } label: {
                HStack(alignment: .center, spacing: CGFloat(config.tokens.spacing.sm)) {
                    VStack(alignment: .leading, spacing: 2) {
                        SwiftUI.Text(title)
                            .font(config.tokens.fontForBody(size: config.tokens.bodySize, weight: .semibold))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                            .multilineTextAlignment(.leading)
                        if let subtitle, !subtitle.isEmpty {
                            SwiftUI.Text(subtitle)
                                .font(config.tokens.fontForBody(size: config.tokens.captionSize, weight: .regular))
                                .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                                .multilineTextAlignment(.leading)
                        }
                    }
                    Spacer(minLength: CGFloat(config.tokens.spacing.sm))
                    Image(systemName: "chevron.down")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                        .rotationEffect(.degrees(isExpanded ? 180 : 0))
                }
                .padding(.vertical, CGFloat(config.tokens.spacing.md))
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(title)

            if isExpanded && !element.children.isEmpty {
                AutoSpacedVStack(
                    store: store,
                    childIds: element.children,
                    alignment: .leading,
                    config: config
                )
                .padding(.bottom, CGFloat(config.tokens.spacing.md))
                .transition(.opacity)
            }

            Rectangle()
                .fill(config.tokens.separatorColor.swiftUIColor)
                .frame(maxWidth: .infinity)
                .frame(height: 0.5)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onChange(of: controlled) { _, newValue in
            if let newValue {
                withAnimation(.easeInOut(duration: 0.2)) {
                    localOpen = newValue
                }
            }
        }
    }
}
