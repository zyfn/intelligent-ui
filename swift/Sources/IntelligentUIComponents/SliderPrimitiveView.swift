import IntelligentUICore
import SwiftUI

struct SliderPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideGrid) private var insideGrid
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.colorScheme) private var colorScheme
    @State private var optimistic: OptimisticControlState<Double>
    @State private var response: AsyncStream<PropValue>?
    @State private var dragAxis: Axis?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.iuiInsideRow) private var insideRow
    private var isDragging: Bool { dragAxis == .horizontal }

    nonisolated static let thumbDiameter: CGFloat = 20
    nonisolated static let thumbRadius: CGFloat = 10
    nonisolated static let trackHeight: CGFloat = 4
    nonisolated static let hitHeight: CGFloat = 44

    private struct SliderMark: Identifiable {
        let id: String
        let value: Double?
        let label: String
    }

    init(element: VirtualElementNode, config: IntelligentUIRenderConfig) {
        self.element = element
        self.config = config
        let (minVal, maxVal) = Self.limits(element)
        let raw = element.props["value"]?.numberValue ?? element.props["defaultValue"]?.numberValue ?? minVal
        let clamped = min(max(raw, minVal), maxVal)
        self._optimistic = State(initialValue: OptimisticControlState(initialValue: clamped))
    }

    nonisolated static func limits(_ element: VirtualElementNode) -> (Double, Double) {
        let lower = element.props["min"]?.numberValue ?? 0
        let upper = element.props["max"]?.numberValue ?? 100
        guard lower.isFinite && upper.isFinite else { return (0, 100) }
        if upper > lower { return (lower, upper) }
        let next = max(lower + 1, lower.nextUp)
        return next.isFinite ? (lower, next) : (lower.nextDown, lower)
    }

    nonisolated static func axis(for movement: CGSize) -> Axis {
        abs(movement.width) > abs(movement.height) ? .horizontal : .vertical
    }

    nonisolated static func snapToStep(_ raw: Double, min minVal: Double, max maxVal: Double, step: Double?) -> Double {
        let clamped = min(max(raw, minVal), maxVal)
        guard let step, step.isFinite, step > 0 else { return clamped }
        let steps = ((clamped - minVal) / step).rounded()
        guard steps.isFinite else { return clamped }
        let snapped = min(max(minVal + steps * step, minVal), maxVal)
        let decimals = max(decimalPlaces(minVal), decimalPlaces(step))
        let factor = pow(10.0, Double(decimals))
        guard step * factor >= 1, (snapped * factor).isFinite else { return snapped }
        return min(max((snapped * factor).rounded() / factor, minVal), maxVal)
    }

    nonisolated static func normalizedFraction(for value: Double, min minVal: Double, max maxVal: Double) -> CGFloat {
        guard maxVal > minVal else { return 0 }
        let scale = (maxVal - minVal).isFinite ? 1 : max(abs(maxVal), abs(minVal))
        let ratio = (value / scale - minVal / scale) / (maxVal / scale - minVal / scale)
        return CGFloat(Swift.min(1, Swift.max(0, ratio)))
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
        let t = Double(fraction)
        let raw = (maxVal - minVal).isFinite ? minVal + t * (maxVal - minVal) : minVal * (1 - t) + maxVal * t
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
        if value == value.rounded(), let intVal = PropValue.safeInt(value.rounded()) {
            return String(intVal)
        }
        return String(format: "%g", value)
    }

    var body: some View {
        let (minVal, maxVal) = Self.limits(element)
        let stepVal = element.props["step"]?.numberValue
        let disabled = element.props["disabled"]?.boolValue ?? false
        let onChangeCb = element.props["onChange"]?.callbackId
        let controlled = element.props["value"]?.numberValue.map { min(max($0, minVal), maxVal) }
        let isRTL = layoutDirection == .rightToLeft
        let currentValue = min(max(optimistic.value, minVal), maxVal)
        let currentFraction = Self.normalizedFraction(for: currentValue, min: minVal, max: maxVal)
        let discreteSteps = Self.discreteStepCount(min: minVal, max: maxVal, step: stepVal)

        let suppliedMarks: [SliderMark] = (element.props["marks"]?.arrayValue ?? []).enumerated().compactMap { idx, item in
            if let obj = item.objectValue {
                let v = obj["value"]?.numberValue
                let lbl = obj["label"]?.stringValue ?? obj["value"]?.displayString ?? ""
                return lbl.isEmpty ? nil : SliderMark(id: "\(idx)-\(lbl)", value: v, label: lbl)
            }
            let txt = item.displayString
            return txt.isEmpty ? nil : SliderMark(id: "\(idx)-\(txt)", value: item.numberValue, label: txt)
        }
        let showRange = suppliedMarks.isEmpty && !insideRow && !insideGrid
            && element.props["min"] != nil && element.props["max"] != nil
        let marks = showRange ? [
            SliderMark(id: "lower", value: minVal, label: Self.formattedValue(minVal)),
            SliderMark(id: "upper", value: maxVal, label: Self.formattedValue(maxVal)),
        ] : suppliedMarks
        let markFractions: [CGFloat] = marks.enumerated().map { idx, mark in
            if let v = mark.value {
                return Self.normalizedFraction(for: v, min: minVal, max: maxVal)
            }
            guard marks.count > 1 else { return 0 }
            return CGFloat(idx) / CGFloat(marks.count - 1)
        }

        let trackFill = colorScheme == .dark ? Color.white.opacity(0.16) : Color.primary.opacity(0.10)
        let activeFill = config.tokens.accentColor.swiftUIColor
        let adjustDelta = (stepVal != nil && stepVal! > 0) ? stepVal! : max(Double.leastNonzeroMagnitude, maxVal / 10 - minVal / 10)
        let label = config.strings.sliderRange
            .replacingOccurrences(of: "{min}", with: Self.formattedValue(minVal))
            .replacingOccurrences(of: "{max}", with: Self.formattedValue(maxVal))
        let assign: (Double) -> Void = { next in
            guard !disabled, next.isFinite, next != optimistic.value else { return }
            optimistic.applyLocalEdit(next)
            if let onChangeCb {
                response = config.sendEdit(element.id, onChangeCb, .number(next))
            }
        }

        VStack(alignment: .leading, spacing: 2) {
            GeometryReader { geo in
                let width = max(Self.thumbDiameter, geo.size.width)
                let thumbX = Self.thumbCenterX(fraction: currentFraction, trackWidth: width, isRTL: isRTL)
                let activeWidth = isRTL ? max(Self.thumbRadius, width - thumbX) : max(Self.thumbRadius, thumbX)
                let activeOffsetX = isRTL ? thumbX : 0
                let move: (CGPoint) -> Void = { point in
                    assign(Self.valueForLocationX(
                        point.x, trackWidth: width, min: minVal, max: maxVal, step: stepVal, isRTL: isRTL
                    ))
                }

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
                        .scaleEffect(isDragging && !reduceMotion ? 1.14 : 1.0)
                        .animation(reduceMotion ? nil : .easeOut(duration: 0.12), value: isDragging)
                        .position(x: thumbX, y: Self.hitHeight / 2)
                }
                .frame(width: width, height: Self.hitHeight)
                .contentShape(Rectangle())
                // A vertical swipe that starts over this control belongs
                // to the transcript. Keep taps separate from directional drags.
                .onTapGesture(coordinateSpace: .local, perform: move)
                .simultaneousGesture(
                    DragGesture(minimumDistance: 6)
                        .onChanged { gesture in
                            if dragAxis == nil {
                                dragAxis = Self.axis(for: gesture.translation)
                            }
                            guard dragAxis == .horizontal else { return }
                            move(gesture.location)
                        }
                        .onEnded { gesture in
                            let locked = dragAxis ?? Self.axis(for: gesture.translation)
                            dragAxis = nil
                            guard locked == .horizontal else { return }
                            move(gesture.location)
                        }
                )
            }
            .frame(height: Self.hitHeight)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(label)
            .accessibilityValue(Self.formattedValue(currentValue))
            .accessibilityAdjustableAction { direction in
                guard !disabled else { return }
                let delta = direction == .increment ? adjustDelta : -adjustDelta
                let next = Self.snapToStep(currentValue + delta, min: minVal, max: maxVal, step: stepVal)
                assign(next)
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
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                            .monospacedDigit()
                            .lineLimit(1)
                    }
                }
            }
        }
        .opacity(disabled ? 0.42 : 1.0)
        .disabled(disabled)
        #if os(iOS)
        .sensoryFeedback(.selection, trigger: optimistic.pendingGeneration) { _, _ in
            discreteSteps != nil
        }
        #endif
        .controlFeedback($optimistic, remote: controlled, editing: isDragging, response: response) { $0.numberValue }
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
            let maxX = max(bounds.minX, bounds.maxX - sz.width)
            let clampedX = min(max(bounds.minX, rawX), maxX)
            desiredRects.append(CGRect(x: clampedX, y: bounds.minY, width: min(sz.width, bounds.width), height: sz.height))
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
                // Collapse colliding interior marks to zero size inside bounds so they never overflow or leak to VoiceOver.
                subviews[idx].place(at: bounds.origin, proposal: ProposedViewSize(width: 0, height: 0))
            }
        }
    }
}
