import IntelligentUICore
import SwiftUI

struct SegmentedControlPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var optimistic: OptimisticControlState<String>
    @State private var response: AsyncStream<PropValue>?

    init(element: VirtualElementNode, config: IntelligentUIRenderConfig) {
        self.element = element
        self.config = config
        let initial = element.props["value"]?.stringValue
            ?? element.props["defaultValue"]?.stringValue
            ?? parseChoiceOptions(element.props["options"]).first?.value
            ?? ""
        self._optimistic = State(initialValue: OptimisticControlState(initialValue: initial))
    }

    var body: some View {
        let options = parseChoiceOptions(element.props["options"])
        let explicitBlock = element.props["block"]?.boolValue
        let disabled = element.props["disabled"]?.boolValue ?? false
        let onChangeCb = element.props["onChange"]?.callbackId
        let controlled = element.props["value"]?.stringValue
        let useEqualSegments = explicitBlock ?? (options.count <= 4)
        let trackShape = RoundedRectangle(cornerRadius: 12, style: .continuous)
        let trackFill = colorScheme == .dark ? Color.white.opacity(0.08) : Color.primary.opacity(0.065)

        let binding = Binding<String>(
            get: { optimistic.value },
            set: { next in
                optimistic.applyLocalEdit(next)
                if let onChangeCb {
                    response = config.sendEdit(element.id, onChangeCb, .string(next))
                }
            }
        )

        Group {
            if options.isEmpty {
                EmptyView()
            } else {
                ViewThatFits(in: .horizontal) {
                    if useEqualSegments {
                        EqualSegmentLayout {
                            ForEach(options) { opt in
                                segmentButton(opt: opt, binding: binding, fillsSegment: true)
                            }
                        }
                        .padding(.horizontal, 3)
                    }
                    HStack(spacing: 2) {
                        ForEach(options) { opt in
                            segmentButton(opt: opt, binding: binding, fillsSegment: false)
                        }
                    }
                    .fixedSize(horizontal: true, vertical: false)
                    .padding(.horizontal, 3)
                    ScrollViewReader { proxy in
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 2) {
                                ForEach(options) { opt in
                                    segmentButton(opt: opt, binding: binding, fillsSegment: false)
                                        .id(opt.value)
                                }
                            }
                            .padding(.horizontal, 3)
                        }
                        .fixedSize(horizontal: false, vertical: true)
                        .onAppear { proxy.scrollTo(optimistic.value, anchor: .center) }
                        .onChange(of: optimistic.value) { _, next in
                            withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.2)) {
                                proxy.scrollTo(next, anchor: .center)
                            }
                        }
                    }
                }
                .background(trackFill, in: trackShape)
                .clipShape(trackShape)
            }
        }
        #if os(iOS)
        .sensoryFeedback(.selection, trigger: optimistic.pendingGeneration)
        #endif
        .disabled(disabled)
        .opacity(disabled ? 0.45 : 1.0)
        .controlFeedback($optimistic, remote: controlled, response: response) { $0.stringValue }
    }

    @ViewBuilder
    private func segmentButton(opt: ChoiceOption, binding: Binding<String>, fillsSegment: Bool) -> some View {
        let selected = optimistic.value == opt.value
        let fgColor = selected
            ? config.tokens.semanticForegroundColor(for: "default")
            : config.tokens.semanticForegroundColor(for: "secondary")
        let thumbShape = RoundedRectangle(cornerRadius: 9.5, style: .continuous)

        Button {
            guard !opt.disabled && !selected else { return }
            binding.wrappedValue = opt.value
        } label: {
            SwiftUI.Text(opt.label)
                .font(.system(size: CGFloat(max(13, config.tokens.captionSize)), weight: selected ? .semibold : .medium))
                .foregroundStyle(fgColor)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .padding(.horizontal, fillsSegment ? 9 : 13)
                .frame(minWidth: 44, maxWidth: fillsSegment ? .infinity : nil, minHeight: 38)
                .background {
                    if selected {
                        if colorScheme == .dark {
                            thumbShape
                                .fill(Color.white.opacity(0.18))
                                .overlay {
                                    thumbShape.strokeBorder(Color.white.opacity(0.12), lineWidth: 0.5)
                                }
                        } else {
                            thumbShape
                                .fill(config.tokens.cardSurface.swiftUIColor)
                                .shadow(color: Color.black.opacity(0.08), radius: 2.5, y: 1)
                        }
                    }
                }
                .animation(reduceMotion ? nil : .easeOut(duration: 0.14), value: selected)
                .padding(.vertical, 3)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(opt.disabled)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Require the real widest label to fit every segment, including Dynamic
/// Type and localization. ViewThatFits can then choose the scrolling strip.
private struct EqualSegmentLayout: Layout {
    private let gap: CGFloat = 2

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
        let count = CGFloat(max(1, sizes.count))
        let ideal = (sizes.map(\.width).max() ?? 0) * count + gap * (count - 1)
        let offered = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? 0
        return CGSize(width: max(ideal, offered), height: sizes.map(\.height).max() ?? 44)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let count = CGFloat(max(1, subviews.count))
        let slot = max(0, (bounds.width - gap * (count - 1)) / count)
        for (index, child) in subviews.enumerated() {
            child.place(at: CGPoint(x: bounds.minX + CGFloat(index) * (slot + gap), y: bounds.midY),
                        anchor: .leading, proposal: ProposedViewSize(width: slot, height: bounds.height))
        }
    }
}

struct SelectPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @State private var optimistic: OptimisticControlState<String>
    @State private var response: AsyncStream<PropValue>?
    @State private var isSearchSheetPresented = false
    @State private var searchQuery = ""

    init(element: VirtualElementNode, config: IntelligentUIRenderConfig) {
        self.element = element
        self.config = config
        let initial = element.props["value"]?.stringValue ?? element.props["defaultValue"]?.stringValue ?? ""
        self._optimistic = State(initialValue: OptimisticControlState(initialValue: initial))
    }

    var body: some View {
        let options = parseChoiceOptions(element.props["options"])
        let placeholder = element.props["placeholder"]?.stringValue ?? config.strings.selectPlaceholder
        let clearable = element.props["clearable"]?.boolValue ?? false
        let searchable = element.props["searchable"]?.boolValue ?? false
        let disabled = element.props["disabled"]?.boolValue ?? false
        let onChangeCb = element.props["onChange"]?.callbackId
        let controlled = element.props["value"]?.stringValue
        let currentLabel = options.first(where: { $0.value == optimistic.value })?.label ?? placeholder
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        let fill = config.tokens.cardSurface.swiftUIColor
        let borderColor = colorScheme == .dark ? Color.white.opacity(0.16) : Color.primary.opacity(0.13)

        let hasSelection = !optimistic.value.isEmpty
        let triggerLabel = HStack(spacing: 8) {
            SwiftUI.Text(currentLabel)
                .font(.system(size: CGFloat(config.tokens.bodySize - 0.5)))
                .foregroundStyle(
                    optimistic.value.isEmpty
                        ? config.tokens.semanticForegroundColor(for: "secondary")
                        : config.tokens.semanticForegroundColor(for: "default")
                )
                .lineLimit(1)
            Spacer(minLength: 4)
            Image(systemName: searchable ? "magnifyingglass" : "chevron.up.chevron.down")
                .font(.caption.weight(.semibold))
                .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
        }
        .contentShape(Rectangle())

        HStack(spacing: 6) {
            Group {
                if searchable {
                    Button {
                        searchQuery = ""
                        isSearchSheetPresented = true
                    } label: {
                        triggerLabel
                    }
                    .buttonStyle(.plain)
                    .sheet(isPresented: $isSearchSheetPresented) {
                        searchablePickerSheet(
                            options: options,
                            placeholder: placeholder,
                            clearable: clearable,
                            onSelect: { val in
                                optimistic.applyLocalEdit(val)
                                if let onChangeCb { response = config.sendEdit(element.id, onChangeCb, .string(val)) }
                                isSearchSheetPresented = false
                            }
                        )
                    }
                } else {
                    Menu {
                        if clearable {
                            Button(config.strings.selectClear) {
                                optimistic.applyLocalEdit("")
                                if let onChangeCb { response = config.sendEdit(element.id, onChangeCb, .string("")) }
                            }
                        }
                        ForEach(options) { opt in
                            Button {
                                optimistic.applyLocalEdit(opt.value)
                                if let onChangeCb { response = config.sendEdit(element.id, onChangeCb, .string(opt.value)) }
                            } label: {
                                if optimistic.value == opt.value {
                                    Label(opt.label, systemImage: "checkmark")
                                } else {
                                    SwiftUI.Text(opt.label)
                                }
                            }
                            .disabled(opt.disabled)
                        }
                    } label: {
                        triggerLabel
                    }
                    .buttonStyle(.plain)
                }
            }

            if clearable && hasSelection {
                Button {
                    optimistic.applyLocalEdit("")
                    if let onChangeCb { response = config.sendEdit(element.id, onChangeCb, .string("")) }
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                        .frame(width: 28, height: 28)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(config.strings.selectClear)
            }
        }
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .background(fill, in: shape)
        .overlay {
            shape.strokeBorder(borderColor, lineWidth: 1)
        }
        .contentShape(shape)
        .disabled(disabled)
        .opacity(disabled ? 0.45 : 1.0)
        .controlFeedback($optimistic, remote: controlled, response: response) { $0.stringValue }
    }

    private func searchablePickerSheet(
        options: [ChoiceOption],
        placeholder: String,
        clearable: Bool,
        onSelect: @escaping (String) -> Void
    ) -> some View {
        let trimmed = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let filtered = trimmed.isEmpty
            ? options
            : options.filter { $0.label.lowercased().contains(trimmed) || $0.value.lowercased().contains(trimmed) }

        return NavigationStack {
            VStack(spacing: 0) {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(.secondary)
                    TextField(config.strings.selectSearchPlaceholder, text: $searchQuery)
                        .textFieldStyle(.plain)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(config.tokens.cardSoftSurface.swiftUIColor, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                .padding()

                List {
                    if clearable && !optimistic.value.isEmpty {
                        Button(config.strings.selectClear, role: .destructive) {
                            onSelect("")
                        }
                    }
                    ForEach(filtered) { opt in
                        Button {
                            onSelect(opt.value)
                        } label: {
                            HStack {
                                SwiftUI.Text(opt.label)
                                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                                Spacer()
                                if optimistic.value == opt.value {
                                    Image(systemName: "checkmark")
                                        .foregroundStyle(config.tokens.accentColor.swiftUIColor)
                                }
                            }
                        }
                        .disabled(opt.disabled)
                        .accessibilityAddTraits(optimistic.value == opt.value ? .isSelected : [])
                    }
                }
                .listStyle(.plain)
            }
            .navigationTitle(placeholder)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(config.strings.selectDone) {
                        isSearchSheetPresented = false
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

struct DatePickerPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @State private var optimistic: OptimisticControlState<String>
    @State private var response: AsyncStream<PropValue>?
    @State private var isPopoverPresented = false

    private static let isoFormatter: DateFormatter = {
        let fmt = DateFormatter()
        fmt.calendar = Calendar(identifier: .iso8601)
        fmt.locale = Locale(identifier: "en_US_POSIX")
        fmt.timeZone = .autoupdatingCurrent
        fmt.dateFormat = "yyyy-MM-dd"
        return fmt
    }()

    init(element: VirtualElementNode, config: IntelligentUIRenderConfig) {
        self.element = element
        self.config = config
        let initial = element.props["value"]?.stringValue ?? element.props["defaultValue"]?.stringValue ?? ""
        self._optimistic = State(initialValue: OptimisticControlState(initialValue: initial))
    }

    var body: some View {
        let placeholder = element.props["placeholder"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let minDate = element.props["min"]?.stringValue.flatMap { Self.isoFormatter.date(from: $0) }
        let maxDate = element.props["max"]?.stringValue.flatMap { Self.isoFormatter.date(from: $0) }
        let clearable = element.props["clearable"]?.boolValue ?? false
        let disabled = element.props["disabled"]?.boolValue ?? false
        let onChangeCb = element.props["onChange"]?.callbackId
        let controlled = element.props["value"]?.stringValue
        let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
        let fill = config.tokens.cardSurface.swiftUIColor
        let borderColor = isPopoverPresented
            ? config.tokens.accentColor.swiftUIColor
            : (colorScheme == .dark ? Color.white.opacity(0.16) : Color.primary.opacity(0.13))
        let hasValue = !optimistic.value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        let displayLabel = hasValue ? optimistic.value : (placeholder.isEmpty ? config.strings.selectPlaceholder : placeholder)

        let binding = Binding<Date>(
            get: {
                if let parsed = Self.isoFormatter.date(from: optimistic.value) {
                    return parsed
                }
                var fallback = Date()
                if let minDate, fallback < minDate { fallback = minDate }
                if let maxDate, fallback > maxDate { fallback = maxDate }
                return fallback
            },
            set: { next in
                let iso = Self.isoFormatter.string(from: next)
                optimistic.applyLocalEdit(iso)
                if let onChangeCb {
                    response = config.sendEdit(element.id, onChangeCb, .string(iso))
                }
            }
        )

        HStack(spacing: 8) {
            Button {
                guard !disabled else { return }
                isPopoverPresented = true
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: "calendar")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                    SwiftUI.Text(displayLabel)
                        .font(.system(size: CGFloat(config.tokens.bodySize - 0.5)))
                        .monospacedDigit()
                        .foregroundStyle(
                            hasValue
                                ? config.tokens.semanticForegroundColor(for: "default")
                                : config.tokens.semanticForegroundColor(for: "secondary")
                        )
                        .lineLimit(1)
                    Spacer(minLength: 4)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .popover(isPresented: $isPopoverPresented, arrowEdge: .bottom) {
                VStack(spacing: 8) {
                    boundedGraphicalDatePicker(selection: binding, minDate: minDate, maxDate: maxDate)
                        .datePickerStyle(.graphical)
                        .tint(config.tokens.accentColor.swiftUIColor)
                        .frame(minWidth: 300)
                    HStack {
                        if clearable && hasValue {
                            Button(config.strings.selectClear) {
                                optimistic.applyLocalEdit("")
                                if let onChangeCb {
                                    response = config.sendEdit(element.id, onChangeCb, .string(""))
                                }
                                isPopoverPresented = false
                            }
                            .font(.subheadline)
                        }
                        Spacer()
                        Button(config.strings.selectDone) {
                            isPopoverPresented = false
                        }
                        .font(.subheadline.weight(.semibold))
                    }
                    .padding(.horizontal, 6)
                }
                .padding(12)
                .presentationCompactAdaptation(.popover)
            }

            if clearable && hasValue {
                Button {
                    optimistic.applyLocalEdit("")
                    if let onChangeCb {
                        response = config.sendEdit(element.id, onChangeCb, .string(""))
                    }
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                        .frame(width: 28, height: 28)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(config.strings.dateClear)
            }
        }
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .background(fill, in: shape)
        .overlay {
            shape.strokeBorder(borderColor, lineWidth: isPopoverPresented ? 1.25 : 1)
        }
        .disabled(disabled)
        .opacity(disabled ? 0.45 : 1.0)
        .controlFeedback($optimistic, remote: controlled, response: response) { $0.stringValue }
    }

    @ViewBuilder
    private func boundedGraphicalDatePicker(
        selection: Binding<Date>,
        minDate: Date?,
        maxDate: Date?
    ) -> some View {
        switch (minDate, maxDate) {
        case let (lo?, hi?) where lo <= hi:
            SwiftUI.DatePicker("", selection: selection, in: lo...hi, displayedComponents: [.date]).labelsHidden()
        case let (lo?, nil):
            SwiftUI.DatePicker("", selection: selection, in: lo..., displayedComponents: [.date]).labelsHidden()
        case let (nil, hi?):
            SwiftUI.DatePicker("", selection: selection, in: ...hi, displayedComponents: [.date]).labelsHidden()
        default:
            SwiftUI.DatePicker("", selection: selection, displayedComponents: [.date]).labelsHidden()
        }
    }
}

struct ChoiceOption: Identifiable {
    let id: String
    let value: String
    let label: String
    let disabled: Bool
}

func parseChoiceOptions(_ prop: PropValue?) -> [ChoiceOption] {
    guard let arr = prop?.arrayValue else { return [] }
    var seenIds = Set<String>()
    var out: [ChoiceOption] = []
    for (idx, item) in arr.enumerated() {
        guard let obj = item.objectValue, let rawVal = obj["value"] else { continue }
        let val: String
        if let s = rawVal.stringValue {
            val = s
        } else if let n = rawVal.numberValue, n.isFinite {
            val = n.rounded() == n ? String(Int(n)) : String(n)
        } else {
            continue
        }
        let label = obj["label"]?.stringValue ?? val
        let disabled = obj["disabled"]?.boolValue ?? false
        let uniqueId = seenIds.insert(val).inserted ? val : "\(val)#\(idx)"
        out.append(ChoiceOption(id: uniqueId, value: val, label: label, disabled: disabled))
    }
    return out
}
