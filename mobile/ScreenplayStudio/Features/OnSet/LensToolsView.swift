import SwiftUI

/// Camera formats with their sensor width and circle of confusion.
enum SensorFormat: String, CaseIterable, Identifiable {
    case fullFrame, alexa35, super35, apsc, mft, oneInch, super16

    var id: String { rawValue }

    var label: String {
        switch self {
        case .fullFrame: return "Full frame"
        case .alexa35:   return "ALEXA 35"
        case .super35:   return "Super 35"
        case .apsc:      return "APS-C"
        case .mft:       return "Micro Four Thirds"
        case .oneInch:   return "1-inch"
        case .super16:   return "Super 16"
        }
    }

    /// Width and height in millimetres.
    var size: (w: Double, h: Double) {
        switch self {
        case .fullFrame: return (36.0, 24.0)
        case .alexa35:   return (27.99, 19.22)
        case .super35:   return (24.89, 18.66)
        case .apsc:      return (23.5, 15.6)
        case .mft:       return (17.3, 13.0)
        case .oneInch:   return (13.2, 8.8)
        case .super16:   return (12.52, 7.41)
        }
    }

    /// Circle of confusion (mm): the sensor diagonal / 1500, the usual
    /// cinema rule of thumb.
    var circleOfConfusion: Double {
        let d = (size.w * size.w + size.h * size.h).squareRoot()
        return d / 1500
    }
}

enum DistanceUnit: String, CaseIterable, Identifiable {
    case metres, feet
    var id: String { rawValue }
    var label: String { self == .metres ? "Metres" : "Feet" }
    var perMetre: Double { self == .metres ? 1 : 3.28084 }
}

/// Depth of field, hyperfocal distance and field of view for the camera
/// department, in metres or feet.
struct LensToolsView: View {

    @AppStorage("ss.lens.sensor") private var sensor: SensorFormat = .super35
    @AppStorage("ss.lens.unit") private var unit: DistanceUnit = .metres
    @AppStorage("ss.lens.focal") private var focal: Double = 35
    @AppStorage("ss.lens.stop") private var stop: Double = 2.8
    /// Focus distance in metres; the slider runs on a log scale.
    @AppStorage("ss.lens.distance") private var distance: Double = 3

    private static let focals: [Double] = [12, 14, 18, 21, 25, 29, 32, 35, 40, 50, 65, 75, 85, 100, 135]
    private static let stops: [Double] = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22]

    // MARK: - Optics (millimetres)

    private var hyperfocal: Double {
        focal * focal / (stop * sensor.circleOfConfusion) + focal
    }

    private var nearLimit: Double {
        let s = distance * 1000
        return s * (hyperfocal - focal) / (hyperfocal + s - 2 * focal)
    }

    private var farLimit: Double? {
        let s = distance * 1000
        guard s < hyperfocal else { return nil }
        return s * (hyperfocal - focal) / (hyperfocal - s)
    }

    private func angle(_ size: Double) -> Double {
        2 * atan(size / (2 * focal)) * 180 / .pi
    }

    private func show(_ millimetres: Double?) -> String {
        guard let millimetres else { return "∞" }
        let value = millimetres / 1000 * unit.perMetre
        let suffix = unit == .metres ? "m" : "ft"
        return value < 10 ? String(format: "%.2f %@", value, suffix) : String(format: "%.1f %@", value, suffix)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                results
                format
                lensPicker
                stopPicker
                distanceSlider
                Text("Circle of confusion \(String(format: "%.3f", sensor.circleOfConfusion)) mm (sensor diagonal ÷ 1500). Treat the limits as a guide for focus pulling, not a guarantee.")
                    .font(.caption)
                    .foregroundStyle(Theme.textTertiary)
                    .padding(.horizontal, 4)
            }
            .screenPadding()
            .padding(.top, 12)
            .padding(.bottom, 40)
        }
        .background(Theme.background)
        .studioNavigationBar("Lens & focus", subtitle: "\(sensor.label) · \(Int(focal)) mm · T\(String(format: stop < 10 ? "%.1f" : "%.0f", stop))")
    }

    // MARK: - Results

    private var results: some View {
        VStack(spacing: 14) {
            DepthBar(near: nearLimit, far: farLimit, focus: distance * 1000)
                .frame(height: 54)
            HStack(spacing: 12) {
                StatFigure(value: show(nearLimit), label: "Near")
                StatFigure(value: show(distance * 1000), label: "Focus", tint: Theme.accent)
                StatFigure(value: show(farLimit), label: "Far")
            }
            RowDivider(inset: 0)
            HStack(spacing: 12) {
                StatFigure(value: farLimit.map { show($0 - nearLimit) } ?? "∞", label: "Depth")
                StatFigure(value: show(hyperfocal), label: "Hyperfocal")
                StatFigure(value: String(format: "%.0f°", angle(sensor.size.w)), label: "H. view")
            }
        }
        .padding(16)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
    }

    // MARK: - Inputs

    private var format: some View {
        VStack(alignment: .leading, spacing: 8) {
            StudioLabel("Format").padding(.leading, 4)
            HStack(spacing: 8) {
                Menu {
                    ForEach(SensorFormat.allCases) { option in
                        Button(option.label) { sensor = option }
                    }
                } label: {
                    HStack {
                        Text(sensor.label).font(.body.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                        Spacer(minLength: 0)
                        Text(String(format: "%.1f × %.1f", sensor.size.w, sensor.size.h))
                            .font(Theme.mono(12)).foregroundStyle(Theme.textTertiary)
                        Image(systemName: "chevron.up.chevron.down").font(.caption.weight(.bold)).foregroundStyle(Theme.textTertiary)
                    }
                    .padding(.horizontal, 12)
                    .frame(height: 44)
                    .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous).strokeBorder(Theme.border))
                }
                .buttonStyle(.plain)
                StudioSegmented(selection: $unit, options: DistanceUnit.allCases, title: { $0 == .metres ? "m" : "ft" }, height: 44)
                    .frame(width: 110)
            }
        }
    }

    private var lensPicker: some View {
        VStack(alignment: .leading, spacing: 8) {
            StudioLabel("Focal length").padding(.leading, 4)
            chips(Self.focals, selected: focal, text: { "\(Int($0))" }) { focal = $0 }
        }
    }

    private var stopPicker: some View {
        VStack(alignment: .leading, spacing: 8) {
            StudioLabel("Stop").padding(.leading, 4)
            chips(Self.stops, selected: stop, text: { $0 < 10 ? String(format: "%.1f", $0) : String(format: "%.0f", $0) }) { stop = $0 }
        }
    }

    private var distanceSlider: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                StudioLabel("Focus distance")
                Spacer()
                Text(show(distance * 1000)).font(Theme.mono(15, weight: .bold)).foregroundStyle(Theme.accent)
            }
            .padding(.horizontal, 4)
            // 0.3 m to 50 m on a log scale, so close focus has room.
            Slider(
                value: Binding(get: { log10(distance) }, set: { distance = pow(10, $0) }),
                in: log10(0.3)...log10(50)
            )
            .tint(Theme.accent)
            HStack(spacing: 8) {
                ForEach([0.5, 1, 2, 3, 5, 10], id: \.self) { metres in
                    Button {
                        Haptics.selectionChanged()
                        distance = metres
                    } label: {
                        Text(unit == .metres ? "\(metres.formatted())m" : "\((metres * 3.28084).formatted(.number.precision(.fractionLength(0))))ft")
                            .font(Theme.mono(12, weight: .semibold))
                            .foregroundStyle(Theme.textSecondary)
                            .frame(maxWidth: .infinity, minHeight: 34)
                            .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadiusTag > 50 ? 17 : Theme.cornerRadiusTag, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadiusTag > 50 ? 17 : Theme.cornerRadiusTag, style: .continuous).strokeBorder(Theme.border))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func chips(_ values: [Double], selected: Double, text: @escaping (Double) -> String, pick: @escaping (Double) -> Void) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(values, id: \.self) { value in
                    let isOn = abs(value - selected) < 0.01
                    Button {
                        Haptics.selectionChanged()
                        pick(value)
                    } label: {
                        Text(text(value))
                            .font(Theme.mono(15, weight: .bold))
                            .foregroundStyle(isOn ? Theme.onAccent : Theme.textPrimary)
                            .frame(minWidth: 48, minHeight: 44)
                            .background(isOn ? Theme.accent : Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous).strokeBorder(isOn ? .clear : Theme.border))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 1)
        }
    }
}

/// The zone in focus, drawn on a log scale from 0.3 m to infinity.
private struct DepthBar: View {
    let near: Double
    let far: Double?
    let focus: Double

    private func x(_ millimetres: Double, width: CGFloat) -> CGFloat {
        let minLog = log10(300.0), maxLog = log10(60000.0)
        let clamped = min(max(millimetres, 300), 60000)
        return CGFloat((log10(clamped) - minLog) / (maxLog - minLog)) * width
    }

    var body: some View {
        GeometryReader { geometry in
            let width = geometry.size.width
            let start = x(near, width: width)
            let end = far.map { x($0, width: width) } ?? width
            ZStack(alignment: .leading) {
                RoundedRectangle(cornerRadius: 3).fill(Theme.fill).frame(height: 14)
                RoundedRectangle(cornerRadius: 3)
                    .fill(Theme.accent.opacity(0.35))
                    .frame(width: max(3, end - start), height: 14)
                    .offset(x: start)
                Rectangle().fill(Theme.accent).frame(width: 2, height: 30).offset(x: x(focus, width: width) - 1)
                HStack {
                    Text("0.3 m"); Spacer(); Text("60 m+")
                }
                .font(Theme.mono(9))
                .foregroundStyle(Theme.textTertiary)
                .offset(y: 22)
            }
            .frame(height: geometry.size.height, alignment: .center)
        }
        .accessibilityHidden(true)
    }
}
