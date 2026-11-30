import SwiftUI
import UIKit

// The app's own controls, drawn rather than borrowed from UIKit, so every
// screen matches Screenplay Studio on the web and follows the theme (corner
// shape, label case, accent) instead of iOS defaults.

// MARK: - Labels

/// A small section label: "TOOLS", "PINNED". Capitals and tracking in every
/// theme, mono in Northem.
struct StudioLabel: View {
    let text: String
    var tint: Color = Theme.textTertiary

    init(_ text: String, tint: Color = Theme.textTertiary) {
        self.text = text
        self.tint = tint
    }

    var body: some View {
        Text(text)
            .font(Theme.label(11))
            .textCase(.uppercase)
            .tracking(1.1)
            .foregroundStyle(tint)
            .lineLimit(1)
            .accessibilityAddTraits(.isHeader)
    }
}

// MARK: - Headers

/// The big header at the top of a root screen, in place of the system's large
/// navigation title. An eyebrow line (date, team), the title, and actions.
struct StudioHeader<Trailing: View>: View {
    let title: String
    var eyebrow: String?
    var subtitle: String?
    @ViewBuilder var trailing: Trailing

    var body: some View {
        HStack(alignment: .bottom, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                if let eyebrow {
                    HStack(spacing: 6) {
                        if Theme.isNorthem {
                            Rectangle().fill(Theme.accent).frame(width: 8, height: 8)
                                .accessibilityHidden(true)
                        }
                        StudioLabel(eyebrow, tint: Theme.isNorthem ? Theme.secondary : Theme.textTertiary)
                    }
                }
                Text(title)
                    .font(Theme.display(Theme.uppercaseLabels ? 30 : 32))
                    .textCase(Theme.uppercaseLabels ? .uppercase : nil)
                    .tracking(Theme.uppercaseLabels ? 0.6 : -0.4)
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(2)
                    .minimumScaleFactor(0.7)
                    .accessibilityAddTraits(.isHeader)
                if let subtitle {
                    Text(subtitle)
                        .font(.subheadline)
                        .foregroundStyle(Theme.textSecondary)
                        .lineLimit(2)
                }
            }
            Spacer(minLength: 0)
            HStack(spacing: 8) { trailing }
        }
        .padding(.top, 8)
    }
}

extension StudioHeader where Trailing == EmptyView {
    init(title: String, eyebrow: String? = nil, subtitle: String? = nil) {
        self.init(title: title, eyebrow: eyebrow, subtitle: subtitle) { EmptyView() }
    }
}

/// The bar across the top of a pushed screen that draws its own chrome (the
/// slate, the script, On Set tools): back, title and subtitle, actions.
struct StudioTopBar<Trailing: View>: View {
    let title: String
    var subtitle: String?
    /// Shown instead of the subtitle when set (a save status, say).
    var accessory: AnyView?
    var showsBack = true
    var onBack: (() -> Void)?
    @ViewBuilder var trailing: Trailing

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        HStack(spacing: 6) {
            if showsBack {
                IconButton(symbol: "chevron.left", label: "Back") {
                    if let onBack { onBack() } else { dismiss() }
                }
            }
            VStack(alignment: .leading, spacing: 1) {
                Text(title)
                    .font(Theme.uppercaseLabels ? .system(size: 15, weight: .bold) : .headline)
                    .textCase(Theme.uppercaseLabels ? .uppercase : nil)
                    .tracking(Theme.uppercaseLabels ? 0.8 : 0)
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(1)
                if let accessory {
                    accessory
                } else if let subtitle {
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(Theme.textTertiary)
                        .lineLimit(1)
                }
            }
            .padding(.leading, showsBack ? 0 : 10)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 4)
            HStack(spacing: 4) { trailing }
        }
        .padding(.horizontal, 6)
        .frame(minHeight: 52)
        .background(Theme.background.opacity(0.96))
        .overlay(alignment: .bottom) {
            Rectangle().fill(Theme.border).frame(height: 1)
        }
    }
}

extension StudioTopBar where Trailing == EmptyView {
    init(title: String, subtitle: String? = nil, showsBack: Bool = true) {
        self.init(title: title, subtitle: subtitle, accessory: nil, showsBack: showsBack, onBack: nil) { EmptyView() }
    }
}

// MARK: - Buttons

/// A square icon button with a full 44pt target.
struct IconButton: View {
    enum Style { case plain, tinted, filled, outline }

    let symbol: String
    let label: String
    var style: Style = .plain
    var tint: Color = Theme.textPrimary
    var size: CGFloat = 44
    let action: () -> Void

    var body: some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            Image(systemName: symbol)
                .font(.system(size: size * 0.38, weight: .semibold))
                .foregroundStyle(foreground)
                .frame(width: size, height: size)
                .background(background)
                .contentShape(.rect)
        }
        .buttonStyle(PressableStyle())
        .accessibilityLabel(label)
        .help(label)
    }

    private var foreground: Color {
        switch style {
        case .plain, .outline: return tint
        case .tinted: return Theme.accent
        case .filled: return Theme.onAccent
        }
    }

    @ViewBuilder
    private var background: some View {
        let shape = RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous)
        switch style {
        case .plain:   Color.clear
        case .tinted:  shape.fill(Theme.accentSoft)
        case .filled:  shape.fill(Theme.accent)
        case .outline: shape.strokeBorder(Theme.border, lineWidth: 1).background(shape.fill(Theme.card))
        }
    }
}

/// Shrinks a little while pressed. Used by every custom control.
struct PressableStyle: ButtonStyle {
    var scale: CGFloat = 0.96

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? scale : 1)
            .opacity(configuration.isPressed ? 0.82 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// A text button in the accent colour, capitals in Northem.
struct StudioTextButton: View {
    let title: String
    var symbol: String?
    var tint: Color = Theme.accent
    let action: () -> Void

    init(_ title: String, symbol: String? = nil, tint: Color = Theme.accent, action: @escaping () -> Void) {
        self.title = title
        self.symbol = symbol
        self.tint = tint
        self.action = action
    }

    var body: some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            HStack(spacing: 5) {
                if let symbol { Image(systemName: symbol).font(.footnote.weight(.bold)) }
                Text(title)
                    .font(Theme.uppercaseLabels ? .system(size: 13, weight: .bold) : .subheadline.weight(.semibold))
                    .textCase(Theme.uppercaseLabels ? .uppercase : nil)
                    .tracking(Theme.uppercaseLabels ? 0.8 : 0)
            }
            .foregroundStyle(tint)
            .frame(minHeight: Theme.minTouchTarget)
            .padding(.horizontal, 6)
            .contentShape(.rect)
        }
        .buttonStyle(PressableStyle())
    }
}

/// A full-width action in a solid or outlined block.
struct StudioButton: View {
    enum Kind { case primary, secondary, danger }

    let title: String
    var symbol: String?
    var kind: Kind = .primary
    var height: CGFloat = 50
    let action: () -> Void

    var body: some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            HStack(spacing: 8) {
                if let symbol { Image(systemName: symbol).font(.body.weight(.bold)) }
                Text(title)
                    .textCase(Theme.uppercaseLabels ? .uppercase : nil)
                    .tracking(Theme.uppercaseLabels ? 0.8 : 0)
            }
            .font(.system(size: 16, weight: .bold))
            .foregroundStyle(foreground)
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .background(background)
        }
        .buttonStyle(PressableStyle(scale: 0.98))
    }

    private var foreground: Color {
        switch kind {
        case .primary: return Theme.onAccent
        case .secondary: return Theme.textPrimary
        case .danger: return .white
        }
    }

    @ViewBuilder
    private var background: some View {
        let shape = RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous)
        switch kind {
        case .primary: shape.fill(Theme.accent)
        case .danger: shape.fill(Theme.danger)
        case .secondary: shape.fill(Theme.elevated).overlay(shape.strokeBorder(Theme.border))
        }
    }
}

// MARK: - Segmented control

/// A segmented control drawn in the theme: a sliding block under the chosen
/// segment instead of UIKit's grey pill.
struct StudioSegmented<Value: Hashable>: View {
    @Binding var selection: Value
    let options: [Value]
    let title: (Value) -> String
    var symbol: ((Value) -> String?)?
    var height: CGFloat = 40

    @Namespace private var namespace

    var body: some View {
        HStack(spacing: 2) {
            ForEach(options, id: \.self) { option in
                let isSelected = option == selection
                Button {
                    guard option != selection else { return }
                    Haptics.selectionChanged()
                    withAnimation(.spring(response: 0.3, dampingFraction: 0.86)) { selection = option }
                } label: {
                    HStack(spacing: 5) {
                        if let name = symbol?(option) {
                            Image(systemName: name).font(.caption.weight(.bold))
                        }
                        Text(title(option))
                            .font(Theme.uppercaseLabels ? .system(size: 12, weight: .bold) : .footnote.weight(.semibold))
                            .textCase(Theme.uppercaseLabels ? .uppercase : nil)
                            .tracking(Theme.uppercaseLabels ? 0.6 : 0)
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                    }
                    .foregroundStyle(isSelected ? Theme.onAccent : Theme.textSecondary)
                    .frame(maxWidth: .infinity)
                    .frame(height: height - 6)
                    .background {
                        if isSelected {
                            RoundedRectangle(cornerRadius: max(2, Theme.cornerRadiusSmall - 3), style: .continuous)
                                .fill(Theme.accent)
                                .matchedGeometryEffect(id: "segment", in: namespace)
                        }
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(title(option))
                .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
            }
        }
        .padding(3)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous).strokeBorder(Theme.border))
    }
}

// MARK: - Toggle

/// The app's switch, applied to every `Toggle` from the root: a track in the
/// theme's corner shape with a square-ish knob in Northem.
struct StudioToggleStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Button {
            Haptics.selectionChanged()
            withAnimation(.spring(response: 0.25, dampingFraction: 0.8)) { configuration.isOn.toggle() }
        } label: {
            HStack(spacing: 12) {
                configuration.label
                    .frame(maxWidth: .infinity, alignment: .leading)
                StudioSwitch(isOn: configuration.isOn)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityValue(configuration.isOn ? "On" : "Off")
        .accessibilityAddTraits(.isButton)
    }
}

struct StudioSwitch: View {
    let isOn: Bool

    var body: some View {
        let radius = Theme.cornerRadiusTag > 50 ? 16 : Theme.cornerRadiusTag + 1
        ZStack(alignment: isOn ? .trailing : .leading) {
            RoundedRectangle(cornerRadius: radius, style: .continuous)
                .fill(isOn ? Theme.accent : Theme.fill)
                .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(isOn ? .clear : Theme.borderStrong))
                .frame(width: 50, height: 30)
            RoundedRectangle(cornerRadius: max(1, radius - 3), style: .continuous)
                .fill(isOn ? Theme.onAccent : Theme.textTertiary)
                .frame(width: 22, height: 22)
                .padding(4)
                .shadow(color: .black.opacity(0.18), radius: 2, y: 1)
        }
        .frame(width: 50, height: 30)
        .accessibilityHidden(true)
    }
}

// MARK: - Rows and panels

/// A titled group of rows on a card, for settings-like screens drawn without
/// `List`.
struct StudioPanel<Content: View>: View {
    var title: String?
    var footer: String?
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let title { StudioLabel(title).padding(.leading, 4) }
            VStack(spacing: 0) { content }
                .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
            if let footer {
                Text(footer)
                    .font(.caption)
                    .foregroundStyle(Theme.textTertiary)
                    .padding(.horizontal, 4)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// A divider inset to line up with row text.
struct RowDivider: View {
    var inset: CGFloat = 14
    var body: some View {
        Rectangle().fill(Theme.border).frame(height: 1).padding(.leading, inset)
    }
}

/// A glyph in a tinted square, as used by tool tiles and rows.
struct ToolGlyph: View {
    let symbol: String
    var tint: Color = Theme.accent
    var size: CGFloat = 34

    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: size * 0.44, weight: .semibold))
            .foregroundStyle(tint)
            .frame(width: size, height: size)
            .background(tint.opacity(0.15), in: RoundedRectangle(cornerRadius: min(Theme.cornerRadiusSmall, size / 3), style: .continuous))
            .accessibilityHidden(true)
    }
}

/// A tappable row inside a `StudioPanel`.
struct StudioRow<Trailing: View>: View {
    let symbol: String?
    var tint: Color = Theme.accent
    let title: String
    var subtitle: String?
    var showsChevron = true
    let action: (() -> Void)?
    @ViewBuilder var trailing: Trailing

    var body: some View {
        let content = HStack(spacing: 12) {
            if let symbol { ToolGlyph(symbol: symbol, tint: tint, size: 30) }
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.body)
                    .foregroundStyle(Theme.textPrimary)
                if let subtitle {
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(Theme.textTertiary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Spacer(minLength: 8)
            trailing
            if showsChevron && action != nil {
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Theme.textTertiary)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .frame(minHeight: 52)
        .contentShape(.rect)

        if let action {
            Button {
                Haptics.tap()
                action()
            } label: { content }
            .buttonStyle(PressableStyle(scale: 0.99))
        } else {
            content
        }
    }
}

extension StudioRow where Trailing == EmptyView {
    init(symbol: String?, tint: Color = Theme.accent, title: String, subtitle: String? = nil, action: (() -> Void)?) {
        self.init(symbol: symbol, tint: tint, title: title, subtitle: subtitle, showsChevron: true, action: action) { EmptyView() }
    }
}

/// A big square tool button for grids (project tools, On Set).
struct ToolTile: View {
    let title: String
    var subtitle: String?
    let symbol: String
    var tint: Color = Theme.accent
    var badge: String?
    let action: () -> Void

    var body: some View {
        Button {
            Haptics.tap()
            action()
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top) {
                    ToolGlyph(symbol: symbol, tint: tint, size: 38)
                    Spacer(minLength: 0)
                    if let badge {
                        Text(badge)
                            .font(Theme.mono(11, weight: .bold))
                            .foregroundStyle(tint)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 3)
                            .background(tint.opacity(0.14), in: RoundedRectangle(cornerRadius: Theme.cornerRadiusTag, style: .continuous))
                    }
                }
                Spacer(minLength: 0)
                Text(title)
                    .font(Theme.uppercaseLabels ? .system(size: 14, weight: .bold) : .headline)
                    .textCase(Theme.uppercaseLabels ? .uppercase : nil)
                    .tracking(Theme.uppercaseLabels ? 0.6 : 0)
                    .foregroundStyle(Theme.textPrimary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                if let subtitle {
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(Theme.textTertiary)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, minHeight: 132, alignment: .topLeading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
            .overlay(alignment: .topLeading) {
                if Theme.isNorthem {
                    Rectangle().fill(tint).frame(width: 2, height: 22).padding(.top, 14)
                        .accessibilityHidden(true)
                }
            }
            .contentShape(.rect)
        }
        .buttonStyle(PressableStyle(scale: 0.97))
        .hoverEffect(.lift)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

/// A big number with a caption, for stat strips.
struct StatFigure: View {
    let value: String
    let label: String
    var tint: Color = Theme.textPrimary

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value)
                .font(Theme.mono(22, weight: .bold))
                .foregroundStyle(tint)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            StudioLabel(label)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// A single-line field drawn in the theme, label above.
struct StudioField: View {
    let label: String
    var placeholder: String = ""
    @Binding var text: String
    var keyboard: UIKeyboardType = .default
    var mono = false

    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            StudioLabel(label)
            TextField(placeholder, text: $text)
                .font(mono ? Theme.mono(17) : .body)
                .keyboardType(keyboard)
                .focused($focused)
                .foregroundStyle(Theme.textPrimary)
                .padding(.horizontal, 12)
                .frame(minHeight: 46)
                .background(Theme.elevated, in: RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous)
                        .strokeBorder(focused ? Theme.accent : Theme.border, lineWidth: focused ? 1.5 : 1)
                )
        }
    }
}

/// A search box drawn in the theme (the system one only lives in a
/// navigation bar).
struct SearchField: View {
    @Binding var text: String
    var prompt: String = "Search"

    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(focused ? Theme.accent : Theme.textTertiary)
                .accessibilityHidden(true)
            TextField(prompt, text: $text)
                .font(.body)
                .foregroundStyle(Theme.textPrimary)
                .focused($focused)
                .submitLabel(.search)
                .autocorrectionDisabled()
            if !text.isEmpty {
                Button {
                    text = ""
                    Haptics.tap()
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundStyle(Theme.textTertiary)
                        .tappableArea(32)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear search")
            }
        }
        .padding(.horizontal, 12)
        .frame(minHeight: 44)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous)
                .strokeBorder(focused ? Theme.accent : Theme.border, lineWidth: focused ? 1.5 : 1)
        )
        .animation(.easeOut(duration: 0.15), value: focused)
    }
}

// MARK: - Chrome

extension View {
    /// Hides the tab bar (iPhone) and folds the sidebar to its rail (iPad)
    /// while this screen is showing, for screens that need the whole display.
    func studioFullScreen(_ token: String) -> some View {
        modifier(StudioFullScreen(token: token))
    }

    /// Replaces the system navigation bar with the app's own bar for this
    /// screen. Swipe-to-go-back keeps working (see `UINavigationController`
    /// below).
    func studioNavigationBar<Trailing: View>(
        _ title: String,
        subtitle: String? = nil,
        @ViewBuilder trailing: () -> Trailing
    ) -> some View {
        let bar = StudioTopBar(title: title, subtitle: subtitle, accessory: nil, showsBack: true, onBack: nil, trailing: trailing)
        return self
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .top, spacing: 0) { bar }
    }

    func studioNavigationBar(_ title: String, subtitle: String? = nil) -> some View {
        studioNavigationBar(title, subtitle: subtitle) { EmptyView() }
    }
}

private struct StudioFullScreen: ViewModifier {
    let token: String
    @EnvironmentObject private var router: Router

    func body(content: Content) -> some View {
        content
            .onAppear { router.hideChrome(token) }
            .onDisappear { router.showChrome(token) }
    }
}

/// Keeps the edge swipe back working on screens that hide the system bar.
extension UINavigationController: UIGestureRecognizerDelegate {
    override open func viewDidLoad() {
        super.viewDidLoad()
        interactivePopGestureRecognizer?.delegate = self
    }

    public func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        viewControllers.count > 1
    }
}

// MARK: - Navigation bar appearance

/// Styles the system navigation bar (on the screens that still use it) in the
/// theme's colours and type, so moving between custom and system screens
/// doesn't change the look.
enum StudioAppearance {
    @MainActor
    static func apply() {
        let resolved = ThemeEngine.resolved
        let appearance = UINavigationBarAppearance()
        appearance.configureWithOpaqueBackground()
        appearance.backgroundColor = UIColor(Theme.background)
        appearance.shadowColor = UIColor(Theme.border)

        let titleFont = UIFont.systemFont(ofSize: 16, weight: .bold)
        let largeFont = UIFont.systemFont(ofSize: 32, weight: resolved.uppercaseLabels ? .bold : .heavy)
        var titleAttributes: [NSAttributedString.Key: Any] = [
            .font: titleFont,
            .foregroundColor: UIColor(Theme.textPrimary)
        ]
        var largeAttributes: [NSAttributedString.Key: Any] = [
            .font: largeFont,
            .foregroundColor: UIColor(Theme.textPrimary)
        ]
        if resolved.uppercaseLabels {
            titleAttributes[.kern] = 0.8
            largeAttributes[.kern] = 0.6
        }
        appearance.titleTextAttributes = titleAttributes
        appearance.largeTitleTextAttributes = largeAttributes

        let bar = UINavigationBar.appearance()
        bar.standardAppearance = appearance
        bar.scrollEdgeAppearance = appearance
        bar.compactAppearance = appearance
        bar.tintColor = UIColor(Theme.accent)

        UISegmentedControl.appearance().selectedSegmentTintColor = UIColor(Theme.accent)
        UISegmentedControl.appearance().setTitleTextAttributes([.foregroundColor: UIColor(Theme.onAccent)], for: .selected)
    }
}
