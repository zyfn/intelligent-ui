import IntelligentUICore
import SwiftUI

// The painted button and the interaction target have independent sizes.
struct ButtonMetrics {
    static let target: CGFloat = 44
    let inline: Bool
    var visibleHeight: CGFloat { inline ? 32 : Self.target }
    var horizontalInset: CGFloat { inline ? 12 : 14 }
    var verticalInset: CGFloat { inline ? 6 : 8 }

    static func cornerRadius(pill: Bool, tokens: ThemeTokens) -> CGFloat {
        pill ? 999 : CGFloat(tokens.radiusMedium)
    }
}

struct ButtonPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig
    var forceBlock = false

    @Environment(\.iuiCardDepth) private var cardDepth
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let variant = element.props["variant"]?.stringValue ?? "solid"
        let colorName = element.props["color"]?.stringValue ?? "primary"
        let pill = element.props["pill"]?.boolValue ?? true
        let block = forceBlock || element.props["block"]?.boolValue == true
        let parent = element.parentId.flatMap { store.element(for: $0) }
        let inline = !block && parent?.type == "row"
        let metrics = ButtonMetrics(inline: inline)
        let label = element.props["label"]?.stringValue ?? store.collectPlainText(nodeId: element.id)
        let trimmedLabel = label.trimmingCharacters(in: .whitespacesAndNewlines)
        let iconStartName = element.props["iconStart"]?.stringValue.flatMap { name in
            IconPrimitiveView.canRenderGlyph(named: name, config: config) ? name : nil
        }
        let iconEndName = element.props["iconEnd"]?.stringValue.flatMap { name in
            IconPrimitiveView.canRenderGlyph(named: name, config: config) ? name : nil
        }
        let isDisabled = element.props["disabled"]?.boolValue ?? false
        let loading = element.props["loading"]?.boolValue ?? false
        let interactionDisabled = isDisabled || loading
        let onClickCb = element.props["onClick"]?.callbackId
        let declarativeAction = ActionEnvelope.from(propValue: element.props["action"])
        let iconOnlyName = iconStartName ?? iconEndName
        let isIconOnly = !block && trimmedLabel.isEmpty && iconOnlyName != nil

        let baseSolidFill = config.tokens.actionFill(colorName)
        let solidFill: Color = loading ? baseSolidFill.opacity(0.82) : baseSolidFill
        let solidForeground = config.tokens.actionInk(colorName)
        let nonSolidForeground: Color = colorName == "danger"
            ? config.tokens.semanticForegroundColor(for: "danger")
            : config.tokens.semanticForegroundColor(for: "default")
        let spinnerScheme: ColorScheme = (variant == "solid")
            ? (colorScheme == .dark ? .light : .dark)
            : colorScheme

        let shape = RoundedRectangle(
            cornerRadius: ButtonMetrics.cornerRadius(pill: pill, tokens: config.tokens),
            style: .continuous
        )

        Button {
            guard !loading && !isDisabled else { return }
            if let onClickCb {
                config.onCallback(onClickCb, [])
            } else if let declarativeAction,
                      (try? ActionValidator.validate(declarativeAction, isUserInteraction: true)) != nil {
                config.onAction(declarativeAction)
            }
        } label: {
            if isIconOnly, let iconOnlyName {
                Group {
                    if loading {
                        ProgressView()
                            .controlSize(.small)
                            .tint(variant == "solid" ? solidForeground : nonSolidForeground)
                            .colorScheme(spinnerScheme)
                    } else {
                        ButtonIconGlyphView(name: iconOnlyName, size: 16, lineWidth: 1.9, config: config)
                    }
                }
                .frame(width: 44, height: 44)
                .foregroundStyle(variant == "solid" ? solidForeground : nonSolidForeground)
                .background(buttonBackground(variant: variant, colorName: colorName, solidFill: solidFill), in: shape)
                .overlay {
                    if variant == "outline" {
                        shape.strokeBorder(
                            colorName == "danger" ? nonSolidForeground.opacity(0.65) : Color.primary.opacity(0.22),
                            lineWidth: 0.85
                        )
                    } else if variant == "soft" {
                        shape.strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                    }
                }
                .contentShape(shape)
            } else if variant == "ghost" && block && iconEndName != nil {
                HStack(spacing: 10) {
                    if loading {
                        ProgressView()
                            .controlSize(.small)
                            .tint(nonSolidForeground)
                    } else if let iconStartName {
                        ButtonIconGlyphView(name: iconStartName, size: 14, lineWidth: 1.75, config: config)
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
                    if let iconEndName {
                        ButtonIconGlyphView(name: iconEndName, size: 13, lineWidth: 1.75, config: config)
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                    }
                }
                .padding(.horizontal, 2)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .foregroundStyle(nonSolidForeground)
                .contentShape(Rectangle())
            } else {
                HStack(spacing: 6) {
                    if loading {
                        ProgressView()
                            .controlSize(.small)
                            .tint(variant == "solid" ? solidForeground : nonSolidForeground)
                            .colorScheme(spinnerScheme)
                    } else if let iconStartName {
                        ButtonIconGlyphView(name: iconStartName, size: 14, lineWidth: 1.85, config: config)
                    }
                    SwiftUI.Text(label)
                        .font(.system(
                            size: CGFloat(max(14, config.tokens.captionSize)),
                            weight: variant == "solid" && !inline ? .semibold : .medium
                        ))
                        .lineLimit(2)
                    if let iconEndName {
                        ButtonIconGlyphView(name: iconEndName, size: 14, lineWidth: 1.85, config: config)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, metrics.horizontalInset)
                .padding(.vertical, metrics.verticalInset)
                .frame(minWidth: block ? nil : 38, maxWidth: block ? .infinity : nil,
                       minHeight: metrics.visibleHeight)
                .foregroundStyle(variant == "solid" ? solidForeground : nonSolidForeground)
                .background(buttonBackground(variant: variant, colorName: colorName, solidFill: solidFill), in: shape)
                .overlay {
                    if variant == "outline" {
                        shape.strokeBorder(
                            colorName == "danger" ? nonSolidForeground.opacity(0.65) : Color.primary.opacity(0.22),
                            lineWidth: 0.85
                        )
                    } else if variant == "soft" {
                        shape.strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                    }
                }
                .frame(minWidth: ButtonMetrics.target, minHeight: ButtonMetrics.target)
                .contentShape(Rectangle())
            }
        }
        .buttonStyle(PressFeedback())
        .disabled(interactionDisabled)
        .allowsHitTesting(!interactionDisabled)
        .opacity(isDisabled && !loading ? 0.38 : 1.0)
        .accessibilityValue(loading ? config.strings.buttonLoading : "")
    }

    private struct PressFeedback: ButtonStyle {
        @Environment(\.accessibilityReduceMotion) private var reduceMotion
        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .opacity(configuration.isPressed ? 0.78 : 1)
                .scaleEffect(configuration.isPressed && !reduceMotion ? 0.98 : 1)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.12), value: configuration.isPressed)
        }
    }

    private func buttonBackground(variant: String, colorName: String, solidFill: Color) -> Color {
        switch variant {
        case "solid":
            return solidFill
        case "soft":
            if colorName == "danger" {
                return config.tokens.dangerColor.swiftUIColor.opacity(0.14)
            }
            return config.tokens.cardSoftSurface.swiftUIColor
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
                .opacity(disabled ? 0.45 : 1.0)
        } else {
            let button = Button {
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

            if let ariaLabel, !ariaLabel.isEmpty {
                button.accessibilityLabel(ariaLabel)
            } else {
                button
            }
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
    @State private var response: AsyncStream<PropValue>?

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
            ? config.tokens.semanticForegroundColor(for: "danger")
            : (isFocused ? config.tokens.accentColor.swiftUIColor : defaultBorder)
        let borderWidth: CGFloat = (invalid || isFocused) ? 1.25 : 1

        let binding = Binding<String>(
            get: { optimistic.value },
            set: { next in
                optimistic.applyLocalEdit(next)
                if let onChangeCb {
                    response = config.sendEdit(element.id, onChangeCb, .string(next))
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
            .invalidInput(invalid, config: config)
            .padding(.horizontal, 12)
            .padding(.vertical, 9.5)
            .frame(minWidth: insideRow ? 92 : nil, maxWidth: .infinity, minHeight: 44)
            .background(fill, in: shape)
            .overlay {
                shape.strokeBorder(borderColor, lineWidth: borderWidth)
            }
            .disabled(disabled)
            .opacity(disabled ? 0.48 : 1.0)
            .controlFeedback($optimistic, remote: controlled, editing: isFocused, response: response) { $0.stringValue }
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
    @State private var response: AsyncStream<PropValue>?

    init(element: VirtualElementNode, config: IntelligentUIRenderConfig) {
        self.element = element
        self.config = config
        let initial = element.props["value"]?.stringValue ?? element.props["defaultValue"]?.stringValue ?? ""
        self._optimistic = State(initialValue: OptimisticControlState(initialValue: initial))
    }

    var body: some View {
        let placeholder = element.props["placeholder"]?.stringValue ?? ""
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
            ? config.tokens.semanticForegroundColor(for: "danger")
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
                    response = config.sendEdit(element.id, onChangeCb, .string(next))
                }
            }
        )

        ZStack(alignment: .topLeading) {
            if optimistic.value.isEmpty && !placeholder.isEmpty {
                SwiftUI.Text(placeholder)
                    .font(.system(size: CGFloat(config.tokens.bodySize)))
                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                    .padding(.horizontal, 5)
                    .padding(.vertical, 8)
                    .allowsHitTesting(false)
            }
            TextEditor(text: binding)
                .focused($isFocused)
                .scrollContentBackground(.hidden)
                .font(.system(size: CGFloat(config.tokens.bodySize)))
                .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
        }
        .invalidInput(invalid, config: config)
            .frame(minHeight: autoResize ? targetHeight : minHeight, maxHeight: maxHeight)
            .padding(8)
            .background(fill, in: shape)
            .overlay {
                shape.strokeBorder(borderColor, lineWidth: borderWidth)
            }
            .disabled(disabled)
            .opacity(disabled ? 0.48 : 1.0)
            .controlFeedback($optimistic, remote: controlled, editing: isFocused, response: response) { $0.stringValue }
    }
}

struct CheckboxPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiGroupedChoiceRow) private var groupedRow
    @State private var optimistic: OptimisticControlState<Bool>
    @State private var response: AsyncStream<PropValue>?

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
                response = config.sendEdit(element.id, onChangeCb, .bool(next))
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
            .frame(minWidth: 44, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(disabled)
        .opacity(disabled ? 0.45 : 1.0)
        .accessibilityAddTraits(isChecked ? .isSelected : [])
        .accessibilityValue(isChecked ? config.strings.checked : config.strings.unchecked)
        .controlFeedback($optimistic, remote: controlled, response: response) { $0.boolValue }
    }
}

struct RadioGroupPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @State private var optimistic: OptimisticControlState<String>
    @State private var response: AsyncStream<PropValue>?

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
                                response = config.sendEdit(element.id, onChangeCb, .string(opt.value))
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
                            .frame(minWidth: 44, minHeight: 44, alignment: .leading)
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
                                response = config.sendEdit(element.id, onChangeCb, .string(opt.value))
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
                            .frame(minHeight: 44)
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
        .controlFeedback($optimistic, remote: controlled, response: response) { $0.stringValue }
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
