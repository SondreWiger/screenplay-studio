import SwiftUI
import CoreLocation

/// Where the sun is, worked out on the device (NOAA's low-precision
/// formulae, good to about a minute), so it works with no signal.
enum SolarMath {

    /// Elevation and azimuth in degrees at `date` for a place.
    static func position(at date: Date, latitude: Double, longitude: Double) -> (elevation: Double, azimuth: Double) {
        let rad = Double.pi / 180
        let jd = date.timeIntervalSince1970 / 86400 + 2440587.5
        let n = jd - 2451545.0
        let meanLongitude = (280.460 + 0.9856474 * n).truncatingRemainder(dividingBy: 360)
        let anomaly = (357.528 + 0.9856003 * n).truncatingRemainder(dividingBy: 360) * rad
        let eclipticLongitude = (meanLongitude + 1.915 * sin(anomaly) + 0.020 * sin(2 * anomaly)) * rad
        let obliquity = (23.439 - 0.0000004 * n) * rad

        let rightAscension = atan2(cos(obliquity) * sin(eclipticLongitude), cos(eclipticLongitude))
        let declination = asin(sin(obliquity) * sin(eclipticLongitude))

        var gmst = (18.697374558 + 24.06570982441908 * n).truncatingRemainder(dividingBy: 24)
        if gmst < 0 { gmst += 24 }
        let hourAngle = (gmst * 15 + longitude) * rad - rightAscension

        let lat = latitude * rad
        let elevation = asin(sin(lat) * sin(declination) + cos(lat) * cos(declination) * cos(hourAngle))
        var azimuth = atan2(-sin(hourAngle), tan(declination) * cos(lat) - sin(lat) * cos(hourAngle)) / rad
        if azimuth < 0 { azimuth += 360 }
        return (elevation / rad, azimuth)
    }

    struct Day {
        var dawn: Date?          // -6°: blue hour starts
        var blueEndMorning: Date? // -4°
        var sunrise: Date?       // -0.833°
        var goldenEndMorning: Date? // +6°
        var noon: Date
        var noonElevation: Double
        var goldenStartEvening: Date? // +6°
        var sunset: Date?
        var blueStartEvening: Date? // -4°
        var dusk: Date?          // -6°
        /// Elevation every 10 minutes, for the chart.
        var samples: [(Date, Double)]
    }

    /// Scans the local day a minute at a time for each threshold crossing.
    static func day(for date: Date, latitude: Double, longitude: Double, calendar: Calendar = .current) -> Day {
        let start = calendar.startOfDay(for: date)
        var previous = position(at: start, latitude: latitude, longitude: longitude).elevation
        var result = Day(noon: start, noonElevation: previous, samples: [(start, previous)])

        func crossing(_ threshold: Double, from a: Double, to b: Double) -> Int {
            if a < threshold && b >= threshold { return 1 }
            if a >= threshold && b < threshold { return -1 }
            return 0
        }

        for minute in 1...1440 {
            let time = start.addingTimeInterval(Double(minute) * 60)
            let elevation = position(at: time, latitude: latitude, longitude: longitude).elevation
            if elevation > result.noonElevation {
                result.noonElevation = elevation
                result.noon = time
            }
            switch crossing(-6, from: previous, to: elevation) {
            case 1: result.dawn = result.dawn ?? time
            case -1: result.dusk = time
            default: break
            }
            switch crossing(-4, from: previous, to: elevation) {
            case 1: result.blueEndMorning = result.blueEndMorning ?? time
            case -1: result.blueStartEvening = time
            default: break
            }
            switch crossing(-0.833, from: previous, to: elevation) {
            case 1: result.sunrise = result.sunrise ?? time
            case -1: result.sunset = time
            default: break
            }
            switch crossing(6, from: previous, to: elevation) {
            case 1: result.goldenEndMorning = result.goldenEndMorning ?? time
            case -1: result.goldenStartEvening = time
            default: break
            }
            if minute % 10 == 0 { result.samples.append((time, elevation)) }
            previous = elevation
        }
        return result
    }
}

/// One-shot location for the sun tool.
@MainActor
final class OneShotLocation: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published var coordinate: CLLocationCoordinate2D?
    @Published var placeName: String?
    @Published var status: CLAuthorizationStatus = .notDetermined
    @Published var isLocating = false

    private let manager = CLLocationManager()

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyKilometer
        status = manager.authorizationStatus
    }

    func request() {
        isLocating = true
        if manager.authorizationStatus == .notDetermined {
            manager.requestWhenInUseAuthorization()
        } else {
            manager.requestLocation()
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in
            self.status = status
            if self.isLocating, status == .authorizedWhenInUse || status == .authorizedAlways {
                self.manager.requestLocation()
            } else if status == .denied || status == .restricted {
                self.isLocating = false
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }
        Task { @MainActor in
            self.coordinate = location.coordinate
            self.isLocating = false
            let placemarks = try? await CLGeocoder().reverseGeocodeLocation(location)
            self.placeName = placemarks?.first.flatMap { $0.locality ?? $0.name }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        Task { @MainActor in self.isLocating = false }
    }
}

/// Sunrise, sunset, golden and blue hour for today (or any day) where you
/// are — for planning the magic-hour shot, not guessing it.
struct SunLightView: View {

    @StateObject private var location = OneShotLocation()
    @AppStorage("ss.sun.lat") private var latitude: Double = 59.9139
    @AppStorage("ss.sun.lon") private var longitude: Double = 10.7522
    @AppStorage("ss.sun.place") private var place: String = "Oslo"
    @State private var date = Date()

    private var day: SolarMath.Day {
        SolarMath.day(for: date, latitude: latitude, longitude: longitude)
    }

    var body: some View {
        let day = self.day
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                placeRow
                nowCard
                SunChart(day: day, showsNow: Calendar.current.isDateInToday(date))
                    .frame(height: 160)
                    .padding(14)
                    .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
                times(day)
                DatePicker("Day", selection: $date, displayedComponents: .date)
                    .datePickerStyle(.compact)
                    .tint(Theme.accent)
                    .foregroundStyle(Theme.textPrimary)
                    .padding(.horizontal, 14)
                    .frame(minHeight: 52)
                    .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
                Text("Golden hour: the sun between 6° above and 4° below the horizon. Blue hour: 4° to 6° below. Worked out on this phone, so it works without signal.")
                    .font(.caption)
                    .foregroundStyle(Theme.textTertiary)
                    .padding(.horizontal, 4)
            }
            .screenPadding()
            .padding(.top, 12)
            .padding(.bottom, 40)
        }
        .background(Theme.background)
        .studioNavigationBar("Sun & light", subtitle: place)
        .onChange(of: location.coordinate?.latitude) { _, _ in
            guard let coordinate = location.coordinate else { return }
            latitude = coordinate.latitude
            longitude = coordinate.longitude
            place = String(format: "%.3f, %.3f", coordinate.latitude, coordinate.longitude)
        }
        .onChange(of: location.placeName) { _, name in
            if let name { place = name }
        }
    }

    private var placeRow: some View {
        HStack(spacing: 10) {
            ToolGlyph(symbol: "location.fill", tint: Color(hex: 0xEAB308))
            VStack(alignment: .leading, spacing: 1) {
                StudioLabel("Location")
                Text(place).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                Text(String(format: "%.4f, %.4f", latitude, longitude)).font(Theme.mono(11)).foregroundStyle(Theme.textTertiary)
            }
            Spacer(minLength: 0)
            if location.isLocating {
                ProgressView().tint(Theme.textTertiary)
            } else {
                StudioTextButton(location.status == .denied ? "Location off" : "Use here", symbol: "location") {
                    location.request()
                }
                .disabled(location.status == .denied || location.status == .restricted)
            }
        }
        .padding(12)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
    }

    private var nowCard: some View {
        TimelineView(.periodic(from: .now, by: 30)) { context in
            let now = SolarMath.position(at: context.date, latitude: latitude, longitude: longitude)
            HStack(spacing: 16) {
                Compass(azimuth: now.azimuth)
                    .frame(width: 86, height: 86)
                VStack(alignment: .leading, spacing: 6) {
                    StudioLabel("Sun now")
                    Text(String(format: "%.1f° %@", now.elevation, now.elevation >= 0 ? "up" : "below"))
                        .font(Theme.mono(24, weight: .bold))
                        .foregroundStyle(Theme.textPrimary)
                    Text("Bearing \(Int(now.azimuth.rounded()))° \(Self.compassPoint(now.azimuth)) · \(Self.phase(now.elevation))")
                        .font(.subheadline)
                        .foregroundStyle(Theme.textSecondary)
                }
                Spacer(minLength: 0)
            }
            .padding(14)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
        }
    }

    private func times(_ day: SolarMath.Day) -> some View {
        StudioPanel(title: "Times") {
            row("Blue hour", from: day.dawn, to: day.blueEndMorning, tint: Color(hex: 0x3B82F6))
            RowDivider()
            row("Sunrise", at: day.sunrise, tint: Color(hex: 0xF59E0B))
            RowDivider()
            row("Golden hour", from: day.blueEndMorning ?? day.sunrise, to: day.goldenEndMorning, tint: Color(hex: 0xEAB308))
            RowDivider()
            row("Solar noon", at: day.noon, tint: Theme.textSecondary, detail: String(format: "%.0f° high", day.noonElevation))
            RowDivider()
            row("Golden hour", from: day.goldenStartEvening, to: day.blueStartEvening ?? day.sunset, tint: Color(hex: 0xEAB308))
            RowDivider()
            row("Sunset", at: day.sunset, tint: Color(hex: 0xF97316))
            RowDivider()
            row("Blue hour", from: day.blueStartEvening, to: day.dusk, tint: Color(hex: 0x3B82F6))
        }
    }

    private func row(_ title: String, at time: Date?, tint: Color, detail: String? = nil) -> some View {
        HStack {
            Circle().fill(tint).frame(width: 8, height: 8)
            Text(title).foregroundStyle(Theme.textPrimary)
            Spacer()
            if let detail { Text(detail).font(.caption).foregroundStyle(Theme.textTertiary) }
            Text(time.map { $0.formatted(date: .omitted, time: .shortened) } ?? "—")
                .font(Theme.mono(15, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 46)
    }

    private func row(_ title: String, from start: Date?, to end: Date?, tint: Color) -> some View {
        let text: String
        if let start, let end {
            text = "\(start.formatted(date: .omitted, time: .shortened))–\(end.formatted(date: .omitted, time: .shortened))"
        } else {
            text = "—"
        }
        return HStack {
            Circle().fill(tint).frame(width: 8, height: 8)
            Text(title).foregroundStyle(Theme.textPrimary)
            Spacer()
            Text(text)
                .font(Theme.mono(15, weight: .semibold))
                .foregroundStyle(Theme.textPrimary)
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 46)
    }

    private static func phase(_ elevation: Double) -> String {
        switch elevation {
        case 6...:       return "daylight"
        case -4..<6:     return "golden hour"
        case -6 ..< -4:  return "blue hour"
        default:         return "night"
        }
    }

    private static func compassPoint(_ azimuth: Double) -> String {
        let points = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
        let index = Int((azimuth / 45).rounded()) % 8
        return points[index]
    }
}

/// The sun's elevation through the day, with golden and blue bands.
private struct SunChart: View {
    let day: SolarMath.Day
    let showsNow: Bool

    var body: some View {
        GeometryReader { geometry in
            let w = geometry.size.width
            let h = geometry.size.height - 16
            let maxElevation = max(10, day.noonElevation + 5)
            let minElevation = -18.0
            let start = day.samples.first?.0 ?? Date()
            let x: (Date) -> CGFloat = { date in CGFloat(date.timeIntervalSince(start) / 86400) * w }
            let y: (Double) -> CGFloat = { elevation in CGFloat((maxElevation - elevation) / (maxElevation - minElevation)) * h }

            ZStack(alignment: .topLeading) {
                // Bands
                Rectangle().fill(Color(hex: 0xEAB308).opacity(0.16))
                    .frame(height: y(-4) - y(6)).offset(y: y(6))
                Rectangle().fill(Color(hex: 0x3B82F6).opacity(0.16))
                    .frame(height: y(-6) - y(-4)).offset(y: y(-4))
                Rectangle().fill(Theme.border).frame(height: 1).offset(y: y(0))

                Path { path in
                    for (index, sample) in day.samples.enumerated() {
                        let point = CGPoint(x: x(sample.0), y: y(sample.1))
                        if index == 0 { path.move(to: point) } else { path.addLine(to: point) }
                    }
                }
                .stroke(Theme.accent, style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))

                if showsNow {
                    let nowX = x(Date())
                    Rectangle().fill(Theme.textPrimary.opacity(0.6)).frame(width: 1, height: h).offset(x: nowX)
                }

                HStack {
                    ForEach(["00", "06", "12", "18", "24"], id: \.self) { label in
                        Text(label)
                        if label != "24" { Spacer() }
                    }
                }
                .font(Theme.mono(9))
                .foregroundStyle(Theme.textTertiary)
                .frame(width: w)
                .offset(y: h + 4)
            }
        }
        .accessibilityHidden(true)
    }
}

private struct Compass: View {
    let azimuth: Double

    var body: some View {
        ZStack {
            Circle().strokeBorder(Theme.border, lineWidth: 1.5)
            ForEach(["N", "E", "S", "W"].indices, id: \.self) { index in
                Text(["N", "E", "S", "W"][index])
                    .font(Theme.mono(10, weight: .bold))
                    .foregroundStyle(index == 0 ? Theme.accent : Theme.textTertiary)
                    .offset(y: -34)
                    .rotationEffect(.degrees(Double(index) * 90))
            }
            Image(systemName: "sun.max.fill")
                .font(.system(size: 16))
                .foregroundStyle(Color(hex: 0xEAB308))
                .offset(y: -22)
                .rotationEffect(.degrees(azimuth))
            Circle().fill(Theme.textTertiary).frame(width: 5, height: 5)
        }
        .accessibilityLabel("Sun bearing \(Int(azimuth)) degrees")
    }
}
