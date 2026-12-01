import SwiftUI
import UIKit

/// Design tokens for the whole app.
///
/// The values come from a **theme preset** (Screenplay Studio, Northem
/// Productions, Noir, Daylight) plus the user's own adjustments (accent,
/// corners, density), resolved once into `ThemeEngine.resolved`. Every screen
/// reads them through the same names it always has — `Theme.card`,
/// `Theme.accent`, `Theme.cornerRadius` — so switching theme restyles the app
/// without any screen knowing which theme is on.
///
/// Every semantic colour is dynamic: it resolves against the current trait
/// collection, so Light, Dark and System (Settings → Appearance) still work
/// inside every preset.
enum Theme {

    private static var t: ResolvedTheme { ThemeEngine.resolved }

    // MARK: - Surface ramp (--surface-*), used by the board and fixed-dark UI

    enum Surface {
        static let s50  = Color(hex: 0xF4F4FC)
        static let s100 = Color(hex: 0xEAEAF5)
        static let s200 = Color(hex: 0xD4D4E8)
        static let s300 = Color(hex: 0xB0B0CC)
        static let s400 = Color(hex: 0x8888AA)
        static let s500 = Color(hex: 0x5C5C7A)
        static let s600 = Color(hex: 0x3A3A56)
        static let s700 = Color(hex: 0x24243A)
        static let s800 = Color(hex: 0x181828)
        static let s900 = Color(hex: 0x0F0F1C)
        static let s950 = Color(hex: 0x070710)
    }

    // MARK: - Brand ramp: the preset's own accent at fixed shades

    enum Brand {
        static var b300: Color { Color(hex: ThemeEngine.resolved.preset.brandHexes.b300) }
        static var b400: Color { Color(hex: ThemeEngine.resolved.preset.brandHexes.b400) }
        static var b500: Color { Color(hex: ThemeEngine.resolved.preset.brandHexes.b500) }
        static var b600: Color { Color(hex: ThemeEngine.resolved.preset.brandHexes.b600) }
        static var b700: Color { Color(hex: ThemeEngine.resolved.preset.brandHexes.b700) }
    }

    // MARK: - Semantic roles

    /// App background — the deepest surface.
    static var background: Color { t.background }
    /// Raised cards and rows.
    static var card: Color { t.card }
    /// Cards raised above other cards (sheets, fields, popovers).
    static var elevated: Color { t.elevated }
    /// Hairlines and dividers.
    static var border: Color { t.border }
    /// A stronger border for focused / selected states.
    static var borderStrong: Color { t.borderStrong }
    /// A faint fill for tracks, shimmer and pressed states.
    static var fill: Color { t.fill }
    /// The chrome behind the tab bar and sidebar.
    static var chrome: Color { t.chrome }

    /// The accent: the user's choice, or the preset's own.
    static var accent: Color { t.accent }
    static var accentSoft: Color { t.accent.opacity(0.16) }
    /// Text and icons drawn on a filled accent (ink on Northem orange, white
    /// on Studio's).
    static var onAccent: Color { t.onAccent }
    /// The division's second colour: gold for Northem Productions.
    static var secondary: Color { t.secondary }

    static var textPrimary: Color { t.textPrimary }
    static var textSecondary: Color { t.textSecondary }
    static var textTertiary: Color { t.textTertiary }

    static var success: Color { t.success }
    static var warning: Color { t.warning }
    static var danger: Color { t.danger }
    static var info: Color { t.info }

    /// The screenplay page and its ink, as on the web app's script view.
    static var scriptPage: Color { t.scriptPage }
    static var scriptText: Color { t.scriptText }

    // MARK: - Metrics

    /// Apple's HIG minimum tappable size. Every interactive control in the app
    /// is padded out to at least this.
    static let minTouchTarget: CGFloat = 44
    static var cornerRadius: CGFloat { t.corners.large }
    static var cornerRadiusSmall: CGFloat { t.corners.small }
    /// Tags and chips.
    static var cornerRadiusTag: CGFloat { t.corners.tag }
    static var rowSpacing: CGFloat { t.density == .compact ? 6 : 10 }
    static var cardPadding: CGFloat { t.density == .compact ? 11 : 14 }
    static let screenPadding: CGFloat = 16
    /// Widest a column of cards gets on iPad before it's centred, so lines of
    /// text stay a readable length.
    static let readableWidth: CGFloat = 820

    /// Headings and labels set in capitals with tracking (the Northem house
    /// style), or in sentence case.
    static var uppercaseLabels: Bool { t.uppercaseLabels }
    static var preset: ThemePreset { t.preset }
    static var isNorthem: Bool { t.preset == .northem }

    // MARK: - Type

    /// Screen titles.
    static func display(_ size: CGFloat) -> Font {
        .system(size: size, weight: t.uppercaseLabels ? .bold : .heavy, design: .default)
    }

    /// Small capitals for labels, section heads and buttons.
    static func label(_ size: CGFloat = 11) -> Font {
        .system(size: size, weight: .semibold, design: t.uppercaseLabels ? .monospaced : .default)
    }

    /// Timecode, slugs and codes: tabular figures always.
    static func mono(_ size: CGFloat, weight: Font.Weight = .medium) -> Font {
        .system(size: size, weight: weight, design: .monospaced).monospacedDigit()
    }
}

// MARK: - Presets

/// A complete look. Users on the Northem team get Northem Productions
/// automatically (Settings → Appearance → Theme → Automatic); anyone can pick
/// any of them.
enum ThemePreset: String, CaseIterable, Identifiable, Codable {
    case studio, northem, noir, daylight

    var id: String { rawValue }

    var label: String {
        switch self {
        case .studio:   return "Screenplay Studio"
        case .northem:  return "Northem Productions"
        case .noir:     return "Noir"
        case .daylight: return "Daylight"
        }
    }

    var blurb: String {
        switch self {
        case .studio:   return "Deep blue-black and ember, like the web app."
        case .northem:  return "Warm black, bone and orange. Square, uppercase, gold on top."
        case .noir:     return "True black for OLED screens and dark sets."
        case .daylight: return "High contrast for reading outdoors in bright light."
        }
    }

    /// Fixed brand shades (the board, the Mark button).
    var brandHexes: (b300: UInt32, b400: UInt32, b500: UInt32, b600: UInt32, b700: UInt32) {
        switch self {
        case .northem:  return (0xFFA47F, 0xFF7440, 0xFF5A1F, 0xE04A12, 0xC2410C)
        case .noir:     return (0xFCBA64, 0xFF8C46, 0xFF5F1F, 0xE54E15, 0xCC4312)
        case .daylight: return (0xFDBA74, 0xFB923C, 0xEA580C, 0xC2410C, 0x9A3412)
        case .studio:   return (0xFCBA64, 0xFF8C46, 0xFF5F1F, 0xE54E15, 0xCC4312)
        }
    }

    /// (light, dark) pairs for each role.
    fileprivate var swatches: Swatches {
        switch self {
        case .studio:
            return Swatches(
                background: (0xF2F2F7, 0x070710), card: (0xFFFFFF, 0x0F0F1C), elevated: (0xEBEBF0, 0x181828),
                chrome: (0xF8F8FB, 0x0B0B16), line: (0x0F0F1C, 0xFFFFFF), lineOpacity: (0.09, 0.08),
                text: (0x0F0F1C, 0xF4F4FC), text2: (0x45455E, 0xB0B0CC), text3: (0x6B6B85, 0x8888AA),
                accent: (0xE54E15, 0xFF5F1F), onAccentDark: false, secondary: (0x6D28D9, 0xA78BFA),
                success: (0x047857, 0x10B981), warning: (0xB45309, 0xF59E0B), danger: (0xDC2626, 0xEF4444), info: (0x1D4ED8, 0x60A5FA),
                scriptPage: (0xFFFFFF, 0x1A1A2E), scriptText: (0x111111, 0xE0E0E0)
            )
        case .northem:
            // Rev C: ink / charcoal / ink-850 dark; the guide's paper values light.
            return Swatches(
                background: (0xF4F1EE, 0x0D0C0B), card: (0xFFFFFF, 0x1D1B1A), elevated: (0xE9E5E1, 0x252321),
                chrome: (0xEFEBE7, 0x121110), line: (0x1E140A, 0xFFF0E6), lineOpacity: (0.12, 0.11),
                text: (0x141210, 0xF4F1EE), text2: (0x3F3A36, 0xCBC6C1), text3: (0x6E6761, 0x9F9892),
                accent: (0xC2410C, 0xFF5A1F), onAccentDark: true, secondary: (0x8C6A12, 0xE0B84B),
                success: (0x1A7F37, 0x30D158), warning: (0x9A6700, 0xFFB020), danger: (0xD11F16, 0xFF3B30), info: (0x1F5FD6, 0x4F8CFF),
                scriptPage: (0xFFFFFF, 0x1D1B1A), scriptText: (0x141210, 0xF4F1EE)
            )
        case .noir:
            return Swatches(
                background: (0xFFFFFF, 0x000000), card: (0xF5F5F5, 0x0C0C0C), elevated: (0xEBEBEB, 0x161616),
                chrome: (0xFAFAFA, 0x000000), line: (0x000000, 0xFFFFFF), lineOpacity: (0.10, 0.10),
                text: (0x000000, 0xFFFFFF), text2: (0x3A3A3A, 0xBDBDBD), text3: (0x666666, 0x8A8A8A),
                accent: (0xD9480F, 0xFF6A2B), onAccentDark: false, secondary: (0x6B7280, 0x9CA3AF),
                success: (0x15803D, 0x22C55E), warning: (0xB45309, 0xFBBF24), danger: (0xDC2626, 0xF87171), info: (0x1D4ED8, 0x60A5FA),
                scriptPage: (0xFFFFFF, 0x111111), scriptText: (0x000000, 0xE6E6E6)
            )
        case .daylight:
            return Swatches(
                background: (0xFFFFFF, 0x101010), card: (0xFFFFFF, 0x1B1B1B), elevated: (0xF0F0F0, 0x262626),
                chrome: (0xFFFFFF, 0x141414), line: (0x000000, 0xFFFFFF), lineOpacity: (0.22, 0.20),
                text: (0x000000, 0xFFFFFF), text2: (0x1F1F1F, 0xE5E5E5), text3: (0x404040, 0xBDBDBD),
                accent: (0xC2410C, 0xFB923C), onAccentDark: false, secondary: (0x1D4ED8, 0x93C5FD),
                success: (0x166534, 0x4ADE80), warning: (0x92400E, 0xFCD34D), danger: (0xB91C1C, 0xFCA5A5), info: (0x1E40AF, 0x93C5FD),
                scriptPage: (0xFFFFFF, 0x1B1B1B), scriptText: (0x000000, 0xFFFFFF)
            )
        }
    }

    /// Northem is square by default (brand radius 0, controls 4, panels 6).
    var defaultCorners: CornerStyle {
        switch self {
        case .northem:  return .square
        case .daylight: return .soft
        default:        return .rounded
        }
    }

    var usesUppercaseLabels: Bool { self == .northem }
}

fileprivate struct Swatches {
    var background: (UInt32, UInt32)
    var card: (UInt32, UInt32)
    var elevated: (UInt32, UInt32)
    var chrome: (UInt32, UInt32)
    var line: (UInt32, UInt32)
    var lineOpacity: (CGFloat, CGFloat)
    var text: (UInt32, UInt32)
    var text2: (UInt32, UInt32)
    var text3: (UInt32, UInt32)
    var accent: (UInt32, UInt32)
    var onAccentDark: Bool
    var secondary: (UInt32, UInt32)
    var success: (UInt32, UInt32)
    var warning: (UInt32, UInt32)
    var danger: (UInt32, UInt32)
    var info: (UInt32, UInt32)
    var scriptPage: (UInt32, UInt32)
    var scriptText: (UInt32, UInt32)
}

/// Which theme to use: the automatic choice, or one the user picked.
enum ThemeChoice: String, CaseIterable, Identifiable {
    case automatic, studio, northem, noir, daylight

    var id: String { rawValue }

    var label: String {
        switch self {
        case .automatic: return "Automatic"
        default:         return preset?.label ?? ""
        }
    }

    var preset: ThemePreset? { ThemePreset(rawValue: rawValue) }
}

/// Corner shape across cards, buttons and fields.
enum CornerStyle: String, CaseIterable, Identifiable {
    case rounded, soft, square

    var id: String { rawValue }

    var label: String {
        switch self {
        case .rounded: return "Rounded"
        case .soft:    return "Soft"
        case .square:  return "Square"
        }
    }

    var large: CGFloat {
        switch self {
        case .rounded: return 14
        case .soft:    return 8
        case .square:  return 4
        }
    }

    var small: CGFloat {
        switch self {
        case .rounded: return 10
        case .soft:    return 6
        case .square:  return 3
        }
    }

    var tag: CGFloat {
        switch self {
        case .rounded: return 99
        case .soft:    return 5
        case .square:  return 2
        }
    }
}

/// How much room rows and cards take.
enum Density: String, CaseIterable, Identifiable {
    case comfortable, compact

    var id: String { rawValue }
    var label: String { self == .compact ? "Compact" : "Comfortable" }
}

/// Where the iPhone tab bar sits.
enum TabBarStyle: String, CaseIterable, Identifiable {
    case floating, docked

    var id: String { rawValue }
    var label: String { self == .floating ? "Floating" : "Docked" }
}

// MARK: - Resolution

/// The theme as it applies right now, with every colour built once.
struct ResolvedTheme {
    let preset: ThemePreset
    let corners: CornerStyle
    let density: Density
    let uppercaseLabels: Bool

    let background, card, elevated, chrome, border, borderStrong, fill: Color
    let accent, onAccent, secondary: Color
    let textPrimary, textSecondary, textTertiary: Color
    let success, warning, danger, info: Color
    let scriptPage, scriptText: Color

    init(preset: ThemePreset, accent: AccentChoice, corners: CornerStyle?, density: Density, uppercase: Bool?) {
        self.preset = preset
        self.corners = corners ?? preset.defaultCorners
        self.density = density
        self.uppercaseLabels = uppercase ?? preset.usesUppercaseLabels

        let s = preset.swatches
        func dyn(_ pair: (UInt32, UInt32)) -> Color { Color.dynamic(light: pair.0, dark: pair.1) }
        background = dyn(s.background)
        card = dyn(s.card)
        elevated = dyn(s.elevated)
        chrome = dyn(s.chrome)
        border = Color.dynamic(light: s.line.0, dark: s.line.1, lightOpacity: s.lineOpacity.0, darkOpacity: s.lineOpacity.1)
        borderStrong = Color.dynamic(light: s.line.0, dark: s.line.1, lightOpacity: s.lineOpacity.0 * 2, darkOpacity: s.lineOpacity.1 * 1.9)
        fill = Color.dynamic(light: s.line.0, dark: s.line.1, lightOpacity: 0.06, darkOpacity: 0.08)
        textPrimary = dyn(s.text)
        textSecondary = dyn(s.text2)
        textTertiary = dyn(s.text3)
        secondary = dyn(s.secondary)
        success = dyn(s.success)
        warning = dyn(s.warning)
        danger = dyn(s.danger)
        info = dyn(s.info)
        scriptPage = dyn(s.scriptPage)
        scriptText = dyn(s.scriptText)

        if let hexes = accent.hexes {
            self.accent = Color.dynamic(light: hexes.light, dark: hexes.dark)
            self.onAccent = accent == .gold && preset == .northem ? Color(hex: 0x0D0C0B) : .white
        } else {
            self.accent = dyn(s.accent)
            // The guide puts ink on orange; in light mode the darker orange
            // needs white to keep 4.5:1.
            self.onAccent = s.onAccentDark ? Color.dynamic(light: 0xFFFFFF, dark: 0x0D0C0B) : .white
        }
    }
}

/// Holds the resolved theme. `AppSettings` calls `rebuild()` whenever a theme
/// setting changes, and the root view is re-identified so everything redraws.
enum ThemeEngine {

    static let northemTeamKey = "ss.team.northem"

    private(set) static var resolved: ResolvedTheme = make()

    /// The preset Automatic picks: Northem Productions for the Northem team.
    static var automaticPreset: ThemePreset {
        UserDefaults.standard.bool(forKey: northemTeamKey) ? .northem : .studio
    }

    @MainActor
    static func rebuild() {
        resolved = make()
        StudioAppearance.apply()
    }

    private static func make() -> ResolvedTheme {
        let defaults = UserDefaults.standard
        let choice = ThemeChoice(rawValue: defaults.string(forKey: "ss.settings.theme") ?? "") ?? .automatic
        let preset = choice.preset ?? automaticPreset
        let accent = AccentChoice(rawValue: defaults.string(forKey: AccentChoice.storageKey) ?? "") ?? .theme
        let corners = CornerStyle(rawValue: defaults.string(forKey: "ss.settings.corners") ?? "")
        let density = Density(rawValue: defaults.string(forKey: "ss.settings.density") ?? "") ?? .comfortable
        let labels = defaults.string(forKey: "ss.settings.labelCase")
        let uppercase: Bool? = labels == "upper" ? true : labels == "sentence" ? false : nil
        return ResolvedTheme(preset: preset, accent: accent, corners: corners, density: density, uppercase: uppercase)
    }
}

// MARK: - Appearance choices

/// Light, Dark, or follow the system. Stored in Settings → Appearance.
enum AppearanceMode: String, CaseIterable, Identifiable {
    case system, light, dark

    var id: String { rawValue }

    var label: String {
        switch self {
        case .system: return "System"
        case .light:  return "Light"
        case .dark:   return "Dark"
        }
    }

    var symbol: String {
        switch self {
        case .system: return "circle.lefthalf.filled"
        case .light:  return "sun.max"
        case .dark:   return "moon"
        }
    }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light:  return .light
        case .dark:   return .dark
        }
    }
}

/// The accent colour, chosen in Settings → Appearance. `theme` uses the
/// preset's own (Northem orange, Studio ember). Each other choice has a
/// light-mode shade dark enough to keep 4.5:1 contrast as text on white, and
/// a dark-mode shade that still carries white button labels.
enum AccentChoice: String, CaseIterable, Identifiable {
    case theme, ember, crimson, rose, violet, indigo, ocean, teal, forest, gold, graphite

    static let storageKey = "ss.settings.accent"

    var id: String { rawValue }

    static var current: AccentChoice {
        AccentChoice(rawValue: UserDefaults.standard.string(forKey: storageKey) ?? "") ?? .theme
    }

    var label: String {
        switch self {
        case .theme:    return "Theme"
        case .ember:    return "Ember"
        case .crimson:  return "Crimson"
        case .rose:     return "Rose"
        case .violet:   return "Violet"
        case .indigo:   return "Indigo"
        case .ocean:    return "Ocean"
        case .teal:     return "Teal"
        case .forest:   return "Forest"
        case .gold:     return "Gold"
        case .graphite: return "Graphite"
        }
    }

    fileprivate var hexes: (light: UInt32, dark: UInt32)? {
        switch self {
        case .theme:    return nil
        case .ember:    return (0xE54E15, 0xFF5F1F)
        case .crimson:  return (0xC81E3A, 0xF43F5E)
        case .rose:     return (0xBE185D, 0xEC4899)
        case .violet:   return (0x7C3AED, 0x8B5CF6)
        case .indigo:   return (0x4338CA, 0x6366F1)
        case .ocean:    return (0x1D4ED8, 0x3B82F6)
        case .teal:     return (0x0F766E, 0x14B8A6)
        case .forest:   return (0x15803D, 0x22C55E)
        case .gold:     return (0xA16207, 0xD97706)
        case .graphite: return (0x3F3F55, 0x7C7C96)
        }
    }

    /// The swatch shown in Settings. `theme` shows the current preset's accent.
    var color: Color {
        if let hexes { return Color.dynamic(light: hexes.light, dark: hexes.dark) }
        let pair = ThemeEngine.resolved.preset.swatches.accent
        return Color.dynamic(light: pair.0, dark: pair.1)
    }
}

// MARK: - Colour helpers

extension UIColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(
            red:   CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >>  8) & 0xFF) / 255,
            blue:  CGFloat( hex        & 0xFF) / 255,
            alpha: alpha
        )
    }
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(
            .sRGB,
            red:   Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >>  8) & 0xFF) / 255,
            blue:  Double( hex        & 0xFF) / 255,
            opacity: opacity
        )
    }

    /// A colour that resolves differently in light and dark appearance.
    static func dynamic(light: UInt32, dark: UInt32, lightOpacity: CGFloat = 1, darkOpacity: CGFloat = 1) -> Color {
        Color(uiColor: UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(hex: dark, alpha: darkOpacity)
                : UIColor(hex: light, alpha: lightOpacity)
        })
    }

    /// Parses the `#rrggbb` strings stored in the database (character colours,
    /// schedule event colours). Falls back to the accent when malformed.
    init(webHex: String?) {
        guard var s = webHex?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty else {
            self = Theme.accent
            return
        }
        if s.hasPrefix("#") { s.removeFirst() }
        if s.count == 3 { s = s.map { "\($0)\($0)" }.joined() }
        guard s.count == 6, let value = UInt32(s, radix: 16) else {
            self = Theme.accent
            return
        }
        self.init(hex: value)
    }

    /// A readable foreground colour for text drawn on top of this colour.
    var readableForeground: Color {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        UIColor(self).getRed(&r, green: &g, blue: &b, alpha: &a)
        // Rec. 709 relative luminance.
        let luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
        return luminance > 0.6 ? Theme.Surface.s950 : .white
    }
}
