import IntelligentUICore
import SwiftUI

struct TabsPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @State private var optimistic: OptimisticControlState<String>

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
        let totalChars = options.reduce(0) { $0 + $1.label.count }
        let maxSingleChars = options.map(\.label.count).max() ?? 0
        let fitsCompactBar = options.count <= 4 && totalChars <= 20 && maxSingleChars <= 7
        let useEqualSegments = explicitBlock ?? fitsCompactBar
        let trackShape = RoundedRectangle(cornerRadius: 12, style: .continuous)
        let trackFill = colorScheme == .dark ? Color.white.opacity(0.08) : Color.primary.opacity(0.065)

        let binding = Binding<String>(
            get: { optimistic.value },
            set: { next in
                optimistic.applyLocalEdit(next)
                if let onChangeCb {
                    config.onCallback(onChangeCb, [.string(next)])
                }
            }
        )

        Group {
            if options.isEmpty {
                EmptyView()
            } else if useEqualSegments {
                HStack(spacing: 2) {
                    ForEach(options) { opt in
                        tabSegmentButton(opt: opt, binding: binding, fillsSegment: true)
                    }
                }
                .padding(3)
                .frame(maxWidth: .infinity)
                .background(trackFill, in: trackShape)
            } else if explicitBlock == false && fitsCompactBar {
                HStack(spacing: 2) {
                    ForEach(options) { opt in
                        tabSegmentButton(opt: opt, binding: binding, fillsSegment: false)
                    }
                }
                .padding(3)
                .background(trackFill, in: trackShape)
            } else {
                ScrollViewReader { proxy in
                    ZStack(alignment: .trailing) {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 3) {
                                ForEach(options) { opt in
                                    tabSegmentButton(opt: opt, binding: binding, fillsSegment: false)
                                        .id(opt.value)
                                }
                            }
                            .padding(3)
                        }
                        LinearGradient(
                            colors: [.clear, config.tokens.cardSurface.swiftUIColor.opacity(0.55)],
                            startPoint: .leading,
                            endPoint: .trailing
                        )
                        .frame(width: 14)
                        .allowsHitTesting(false)
                    }
                    .background(trackFill, in: trackShape)
                    .clipShape(trackShape)
                    .onChange(of: optimistic.value) { _, next in
                        withAnimation(.easeInOut(duration: 0.2)) {
                            proxy.scrollTo(next, anchor: .center)
                        }
                    }
                }
            }
        }
        .disabled(disabled)
        .opacity(disabled ? 0.45 : 1.0)
        .onChange(of: controlled) { _, newValue in
            optimistic.syncFromSandbox(newValue)
        }
    }

    @ViewBuilder
    private func tabSegmentButton(opt: ChoiceOption, binding: Binding<String>, fillsSegment: Bool) -> some View {
        let selected = optimistic.value == opt.value
        let fgColor = selected
            ? config.tokens.semanticForegroundColor(for: "default")
            : config.tokens.semanticForegroundColor(for: "secondary")
        let thumbShape = RoundedRectangle(cornerRadius: 9.5, style: .continuous)

        Button {
            guard !opt.disabled else { return }
            binding.wrappedValue = opt.value
        } label: {
            SwiftUI.Text(opt.label)
                .font(.system(size: CGFloat(max(13, config.tokens.captionSize)), weight: selected ? .semibold : .medium))
                .foregroundStyle(fgColor)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .padding(.horizontal, fillsSegment ? 10 : 13)
                .padding(.vertical, 6.5)
                .frame(maxWidth: fillsSegment ? .infinity : nil)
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
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(opt.disabled)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

struct SelectPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @State private var optimistic: OptimisticControlState<String>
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

        let triggerLabel = HStack {
            SwiftUI.Text(currentLabel)
                .font(.system(size: CGFloat(config.tokens.bodySize - 0.5)))
                .foregroundStyle(
                    optimistic.value.isEmpty
                        ? config.tokens.semanticForegroundColor(for: "secondary")
                        : config.tokens.semanticForegroundColor(for: "default")
                )
            Spacer()
            Image(systemName: searchable ? "magnifyingglass" : "chevron.up.chevron.down")
                .font(.caption.weight(.semibold))
                .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9.5)
        .background(fill, in: shape)
        .overlay {
            shape.strokeBorder(borderColor, lineWidth: 1)
        }
        .contentShape(shape)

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
                            if let onChangeCb { config.onCallback(onChangeCb, [.string(val)]) }
                            isSearchSheetPresented = false
                        }
                    )
                }
            } else {
                Menu {
                    if clearable {
                        Button(config.strings.selectClear) {
                            optimistic.applyLocalEdit("")
                            if let onChangeCb { config.onCallback(onChangeCb, [.string("")]) }
                        }
                    }
                    ForEach(options) { opt in
                        Button {
                            optimistic.applyLocalEdit(opt.value)
                            if let onChangeCb { config.onCallback(onChangeCb, [.string(opt.value)]) }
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
        .disabled(disabled)
        .onChange(of: controlled) { _, newValue in
            optimistic.syncFromSandbox(newValue)
        }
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

struct SliderPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideGrid) private var insideGrid
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.colorScheme) private var colorScheme
    @State private var optimistic: OptimisticControlState<Double>
    @State private var isDragging = false

    nonisolated static let thumbDiameter: CGFloat = 20
    nonisolated static let thumbRadius: CGFloat = 10
    nonisolated static let trackHeight: CGFloat = 4
    nonisolated static let hitHeight: CGFloat = 32

    private struct SliderMark: Identifiable {
        let id: String
        let value: Double?
        let label: String
    }

    init(element: VirtualElementNode, config: IntelligentUIRenderConfig) {
        self.element = element
        self.config = config
        let minVal = element.props["min"]?.numberValue ?? 0
        let maxVal = max(minVal + 1, element.props["max"]?.numberValue ?? 100)
        let raw = element.props["value"]?.numberValue ?? element.props["defaultValue"]?.numberValue ?? minVal
        let clamped = min(max(raw, minVal), maxVal)
        self._optimistic = State(initialValue: OptimisticControlState(initialValue: clamped))
    }

    nonisolated static func snapToStep(_ raw: Double, min minVal: Double, max maxVal: Double, step: Double?) -> Double {
        let clamped = min(max(raw, minVal), maxVal)
        guard let step, step.isFinite, step > 0 else { return clamped }
        let steps = ((clamped - minVal) / step).rounded()
        let snapped = min(max(minVal + steps * step, minVal), maxVal)
        let decimals = max(decimalPlaces(minVal), decimalPlaces(step))
        guard decimals > 0 else { return snapped.rounded() }
        let factor = pow(10.0, Double(decimals))
        return (snapped * factor).rounded() / factor
    }

    nonisolated static func normalizedFraction(for value: Double, min minVal: Double, max maxVal: Double) -> CGFloat {
        guard maxVal > minVal else { return 0 }
        return CGFloat(Swift.min(1, Swift.max(0, (value - minVal) / (maxVal - minVal))))
    }

    nonisolated static func thumbCenterX(
        fraction: CGFloat,
        trackWidth: CGFloat,
        thumbRadius: CGFloat = thumbRadius,
        isRTL: Bool = false
    ) -> CGFloat {
        let span = Swift.max(0, trackWidth - thumbRadius * 2)
        let ltrX = thumbRadius + span * Swift.min(1, Swift.max(0, fraction))
        return isRTL ? (trackWidth - ltrX) : ltrX
    }

    nonisolated static func valueForLocationX(
        _ x: CGFloat,
        trackWidth: CGFloat,
        min minVal: Double,
        max maxVal: Double,
        step: Double?,
        thumbRadius: CGFloat = thumbRadius,
        isRTL: Bool = false
    ) -> Double {
        let span = Swift.max(1, trackWidth - thumbRadius * 2)
        let effectiveX = isRTL ? (trackWidth - x) : x
        let fraction = Swift.min(1, Swift.max(0, (effectiveX - thumbRadius) / span))
        let raw = minVal + Double(fraction) * (maxVal - minVal)
        return snapToStep(raw, min: minVal, max: maxVal, step: step)
    }

    nonisolated static func discreteStepCount(min minVal: Double, max maxVal: Double, step: Double?) -> Int? {
        guard let step, step.isFinite, step > 0, maxVal > minVal else { return nil }
        let raw = (maxVal - minVal) / step
        guard raw.isFinite, raw >= 1, raw <= 12, abs(raw - raw.rounded()) < 1e-6 else { return nil }
        return Int(raw.rounded())
    }

    nonisolated private static func decimalPlaces(_ value: Double) -> Int {
        guard value.isFinite else { return 0 }
        let formatted = String(format: "%.6f", abs(value))
        guard let dot = formatted.firstIndex(of: ".") else { return 0 }
        let fraction = formatted[formatted.index(after: dot)...].reversed().drop(while: { $0 == "0" })
        return min(6, fraction.count)
    }

    private static func formattedValue(_ value: Double) -> String {
        guard value.isFinite else { return "0" }
        if abs(value - value.rounded()) < 1e-6, let intVal = PropValue.safeInt(value.rounded()) {
            return String(intVal)
        }
        return String(format: "%g", value)
    }

    var body: some View {
        let minVal = element.props["min"]?.numberValue ?? 0
        let maxVal = max(minVal + 1, element.props["max"]?.numberValue ?? 100)
        let stepVal = element.props["step"]?.numberValue
        let disabled = element.props["disabled"]?.boolValue ?? false
        let onChangeCb = element.props["onChange"]?.callbackId
        let controlled = element.props["value"]?.numberValue.map { min(max($0, minVal), maxVal) }
        let isRTL = layoutDirection == .rightToLeft
        let currentValue = min(max(optimistic.value, minVal), maxVal)
        let currentFraction = Self.normalizedFraction(for: currentValue, min: minVal, max: maxVal)
        let discreteSteps = Self.discreteStepCount(min: minVal, max: maxVal, step: stepVal)

        let marks: [SliderMark] = (element.props["marks"]?.arrayValue ?? []).enumerated().compactMap { idx, item in
            if let obj = item.objectValue {
                let v = obj["value"]?.numberValue
                let lbl = obj["label"]?.stringValue ?? obj["value"]?.displayString ?? ""
                return lbl.isEmpty ? nil : SliderMark(id: "\(idx)-\(lbl)", value: v, label: lbl)
            }
            let txt = item.displayString
            return txt.isEmpty ? nil : SliderMark(id: "\(idx)-\(txt)", value: item.numberValue, label: txt)
        }
        let markFractions: [CGFloat] = marks.enumerated().map { idx, mark in
            if let v = mark.value {
                return Self.normalizedFraction(for: v, min: minVal, max: maxVal)
            }
            guard marks.count > 1 else { return 0 }
            return CGFloat(idx) / CGFloat(marks.count - 1)
        }

        let trackFill = colorScheme == .dark ? Color.white.opacity(0.16) : Color.primary.opacity(0.10)
        let activeFill = config.tokens.accentColor.swiftUIColor
        let adjustDelta = (stepVal != nil && stepVal! > 0) ? stepVal! : max(1, (maxVal - minVal) / 10)

        VStack(alignment: .leading, spacing: 2) {
            GeometryReader { geo in
                let width = max(Self.thumbDiameter, geo.size.width)
                let thumbX = Self.thumbCenterX(fraction: currentFraction, trackWidth: width, isRTL: isRTL)
                let activeWidth = isRTL ? max(Self.thumbRadius, width - thumbX) : max(Self.thumbRadius, thumbX)
                let activeOffsetX = isRTL ? thumbX : 0

                ZStack(alignment: .leading) {
                    Capsule()
                        .fill(trackFill)
                        .frame(width: width, height: Self.trackHeight)
                        .position(x: width / 2, y: Self.hitHeight / 2)

                    Capsule()
                        .fill(activeFill)
                        .frame(width: activeWidth, height: Self.trackHeight)
                        .position(x: activeOffsetX + activeWidth / 2, y: Self.hitHeight / 2)

                    if let discreteSteps, discreteSteps >= 2 {
                        ForEach(1..<discreteSteps, id: \.self) { idx in
                            let stepFrac = CGFloat(idx) / CGFloat(discreteSteps)
                            let dotX = Self.thumbCenterX(fraction: stepFrac, trackWidth: width, isRTL: isRTL)
                            let isFilled = stepFrac <= currentFraction + 1e-6
                            Circle()
                                .fill(
                                    isFilled
                                        ? config.tokens.onAccentColor.swiftUIColor.opacity(0.55)
                                        : (colorScheme == .dark ? Color.white.opacity(0.28) : Color.black.opacity(0.22))
                                )
                                .frame(width: 3, height: 3)
                                .position(x: dotX, y: Self.hitHeight / 2)
                        }
                    }

                    Circle()
                        .fill(Color.white)
                        .frame(width: Self.thumbDiameter, height: Self.thumbDiameter)
                        .overlay {
                            Circle()
                                .strokeBorder(Color.black.opacity(0.14), lineWidth: 1)
                        }
                        .shadow(
                            color: Color.black.opacity(colorScheme == .dark ? 0.35 : 0.14),
                            radius: 4,
                            x: 0,
                            y: 1.5
                        )
                        .scaleEffect(isDragging ? 1.08 : 1.0)
                        .animation(.easeOut(duration: 0.12), value: isDragging)
                        .position(x: thumbX, y: Self.hitHeight / 2)
                }
                .frame(width: width, height: Self.hitHeight)
                .contentShape(Rectangle())
                .gesture(
                    DragGesture(minimumDistance: 0)
                        .onChanged { gesture in
                            guard !disabled else { return }
                            if !isDragging { isDragging = true }
                            let next = Self.valueForLocationX(
                                gesture.location.x,
                                trackWidth: width,
                                min: minVal,
                                max: maxVal,
                                step: stepVal,
                                isRTL: isRTL
                            )
                            if abs(next - optimistic.value) > 1e-9 {
                                optimistic.applyLocalEdit(next)
                                if let onChangeCb {
                                    config.onCallback(onChangeCb, [.number(next)])
                                }
                            }
                        }
                        .onEnded { _ in
                            isDragging = false
                            optimistic.commitInteractionFinished(remoteValue: controlled)
                        }
                )
            }
            .frame(height: Self.hitHeight)
            .accessibilityElement(children: .ignore)
            .accessibilityValue(Self.formattedValue(currentValue))
            .accessibilityAdjustableAction { direction in
                guard !disabled else { return }
                let delta = direction == .increment ? adjustDelta : -adjustDelta
                let next = Self.snapToStep(currentValue + delta, min: minVal, max: maxVal, step: stepVal)
                if abs(next - optimistic.value) > 1e-9 {
                    optimistic.applyLocalEdit(next)
                    if let onChangeCb {
                        config.onCallback(onChangeCb, [.number(next)])
                    }
                    optimistic.commitInteractionFinished(remoteValue: controlled)
                }
            }

            if !insideGrid && !marks.isEmpty {
                SliderMarksLayout(
                    fractions: markFractions,
                    thumbRadius: Self.thumbRadius,
                    isRTL: isRTL
                ) {
                    ForEach(marks) { mark in
                        SwiftUI.Text(mark.label)
                            .font(.system(size: CGFloat(config.tokens.microSize)))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                            .monospacedDigit()
                            .lineLimit(1)
                            .fixedSize()
                    }
                }
            }
        }
        .opacity(disabled ? 0.42 : 1.0)
        .onChange(of: controlled) { _, newValue in
            optimistic.syncFromSandbox(newValue)
        }
    }
}

private struct SliderMarksLayout: Layout {
    let fractions: [CGFloat]
    let thumbRadius: CGFloat
    let isRTL: Bool

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? 240
        let maxHeight = subviews.map { $0.sizeThatFits(.unspecified).height }.max() ?? 0
        return CGSize(width: width, height: maxHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard !subviews.isEmpty else { return }
        let width = bounds.width
        let sizes = subviews.map { $0.sizeThatFits(.unspecified) }

        var desiredRects: [CGRect] = []
        desiredRects.reserveCapacity(subviews.count)
        for idx in subviews.indices {
            let frac = idx < fractions.count ? fractions[idx] : 0
            let centerX = SliderPrimitiveView.thumbCenterX(
                fraction: frac,
                trackWidth: width,
                thumbRadius: thumbRadius,
                isRTL: isRTL
            )
            let sz = sizes[idx]
            let rawX = bounds.minX + centerX - sz.width / 2
            let clampedX = min(max(bounds.minX, rawX), bounds.maxX - sz.width)
            desiredRects.append(CGRect(x: clampedX, y: bounds.minY, width: sz.width, height: sz.height))
        }

        // Always place first and last marks; place interior marks when they do not collide with neighbors.
        var placed: [CGRect] = []
        let lastIndex = subviews.count - 1
        let lastRect = desiredRects[lastIndex]

        for idx in subviews.indices {
            let rect = desiredRects[idx]
            let isEdge = (idx == 0 || idx == lastIndex)
            let collidesPrev = placed.contains { $0.insetBy(dx: -3, dy: 0).intersects(rect) }
            let collidesLast = !isEdge && lastIndex > 0 && lastRect.insetBy(dx: -3, dy: 0).intersects(rect)

            if isEdge || (!collidesPrev && !collidesLast) {
                subviews[idx].place(at: rect.origin, proposal: ProposedViewSize(rect.size))
                placed.append(rect)
            } else {
                // Hide colliding interior mark cleanly off-size when overcrowded
                subviews[idx].place(at: CGPoint(x: bounds.maxX + 10_000, y: bounds.minY), proposal: .zero)
            }
        }
    }
}

struct DatePickerPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @State private var optimistic: OptimisticControlState<String>
    @State private var isPopoverPresented = false

    private static let isoFormatter: DateFormatter = {
        let fmt = DateFormatter()
        fmt.calendar = Calendar(identifier: .iso8601)
        fmt.locale = Locale(identifier: "en_US_POSIX")
        fmt.timeZone = TimeZone(secondsFromGMT: 0)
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
            get: { Self.isoFormatter.date(from: optimistic.value) ?? minDate ?? Date() },
            set: { next in
                let iso = Self.isoFormatter.string(from: next)
                optimistic.applyLocalEdit(iso)
                if let onChangeCb {
                    config.onCallback(onChangeCb, [.string(iso)])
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
                                    config.onCallback(onChangeCb, [.string("")])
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
                        config.onCallback(onChangeCb, [.string("")])
                    }
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                        .frame(width: 22, height: 22)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(config.strings.dateClear)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9.5)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(fill, in: shape)
        .overlay {
            shape.strokeBorder(borderColor, lineWidth: isPopoverPresented ? 1.25 : 1)
        }
        .disabled(disabled)
        .opacity(disabled ? 0.45 : 1.0)
        .onChange(of: controlled) { _, newValue in
            optimistic.syncFromSandbox(newValue)
        }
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
    return arr.compactMap { item in
        guard let obj = item.objectValue, let val = obj["value"]?.stringValue else { return nil }
        let label = obj["label"]?.stringValue ?? val
        let disabled = obj["disabled"]?.boolValue ?? false
        return ChoiceOption(id: val, value: val, label: label, disabled: disabled)
    }
}
