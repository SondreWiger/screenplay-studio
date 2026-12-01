import SwiftUI

// MARK: - Appearance

/// Theme, mode, accent, shape and layout: everything about how the app looks.
/// Drawn with the app's own controls, so the screen previews what it sets.
struct AppearanceSettingsView: View {

    @EnvironmentObject private var settings: AppSettings
    @Environment(\.horizontalSizeClass) private var sizeClass

    private let swatchColumns = [GridItem(.adaptive(minimum: 58), spacing: 10)]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                themeSection
                modeSection
                accentSection
                shapeSection
                if sizeClass != .regular { tabsSection }
            }
            .screenPadding()
            .padding(.top, 8)
            .padding(.bottom, 48)
        }
        .background(Theme.background)
        .studioNavigationBar("Appearance", subtitle: Theme.preset.label)
        .toggleStyle(StudioToggleStyle())
    }

    // MARK: Theme

    private var themeSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            StudioLabel("Theme").padding(.leading, 4)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 10)], spacing: 10) {
                ThemeCard(
                    title: "Automatic",
                    blurb: settings.isNorthemTeam
                        ? "You’re on the Northem team, so this is Northem Productions."
                        : "Screenplay Studio. Northem team members get Northem Productions.",
                    preset: ThemeEngine.automaticPreset,
                    isSelected: settings.theme == .automatic
                ) { select(.automatic) }

                ForEach(ThemePreset.allCases) { preset in
                    ThemeCard(
                        title: preset.label,
                        blurb: preset.blurb,
                        preset: preset,
                        isSelected: settings.theme.preset == preset
                    ) { select(ThemeChoice(rawValue: preset.rawValue) ?? .automatic) }
                }
            }
        }
    }

    private func select(_ choice: ThemeChoice) {
        Haptics.selectionChanged()
        // A new theme brings its own shape, unless the user set one.
        settings.theme = choice
    }

    // MARK: Mode

    private var modeSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            StudioLabel("Mode").padding(.leading, 4)
            StudioSegmented(
                selection: $settings.appearance,
                options: AppearanceMode.allCases,
                title: { $0.label },
                symbol: { $0.symbol },
                height: 44
            )
            Text("System follows your device, switching to dark at night if you’ve set it to.")
                .font(.caption)
                .foregroundStyle(Theme.textTertiary)
                .padding(.horizontal, 4)
        }
    }

    // MARK: Accent

    private var accentSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            StudioLabel("Accent colour").padding(.leading, 4)
            LazyVGrid(columns: swatchColumns, spacing: 12) {
                ForEach(AccentChoice.allCases) { choice in
                    AccentSwatch(choice: choice, isSelected: settings.accent == choice) {
                        Haptics.selectionChanged()
                        settings.accent = choice
                    }
                }
            }
            .padding(12)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
            Text("Theme uses the theme’s own colour: Northem orange, or Screenplay Studio ember.")
                .font(.caption)
                .foregroundStyle(Theme.textTertiary)
                .padding(.horizontal, 4)
        }
    }

    // MARK: Shape and type

    private var shapeSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            StudioLabel("Shape & type").padding(.leading, 4)
            StudioSegmented(
                selection: Binding(get: { settings.corners }, set: { settings.corners = $0 }),
                options: CornerStyle.allCases,
                title: { $0.label },
                height: 44
            )
            StudioSegmented(
                selection: $settings.density,
                options: Density.allCases,
                title: { $0.label },
                height: 44
            )
            StudioPanel {
                Toggle(isOn: Binding(get: { settings.uppercaseLabels }, set: { settings.uppercaseLabels = $0 })) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Capital headings")
                            .foregroundStyle(Theme.textPrimary)
                        Text("Titles, labels and buttons in capitals, the Northem house style.")
                            .font(.caption)
                            .foregroundStyle(Theme.textTertiary)
                    }
                }
                .padding(14)
                RowDivider()
                StudioRow(symbol: "arrow.counterclockwise", tint: Theme.textSecondary, title: "Use the theme’s shape and type", subtitle: nil) {
                    settings.resetThemeShape()
                }
            }
        }
    }

    // MARK: Tabs (iPhone)

    private var tabsSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            StudioLabel("Tab bar").padding(.leading, 4)
            StudioSegmented(
                selection: $settings.tabBarStyle,
                options: TabBarStyle.allCases,
                title: { $0.label },
                height: 44
            )
            StudioPanel(footer: "Projects and Settings always stay. Drag isn’t needed: tabs show in the order listed here.") {
                Toggle(isOn: $settings.tabBarLabels) {
                    Text("Show labels").foregroundStyle(Theme.textPrimary)
                }
                .padding(14)
                ForEach([StudioTab.today, StudioTab.onSet]) { tab in
                    RowDivider()
                    Toggle(isOn: Binding(get: { settings.isTabShown(tab) }, set: { settings.setTab(tab, shown: $0) })) {
                        HStack(spacing: 12) {
                            ToolGlyph(symbol: tab.symbol, size: 30)
                            Text(tab.title).foregroundStyle(Theme.textPrimary)
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                }
            }
        }
    }
}

/// A theme as a little picture of the app in it.
private struct ThemeCard: View {
    let title: String
    let blurb: String
    let preset: ThemePreset
    let isSelected: Bool
    let action: () -> Void

    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 8) {
                ThemeThumbnail(preset: preset, dark: scheme == .dark)
                    .frame(height: 84)
                HStack(spacing: 6) {
                    Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                        .foregroundStyle(isSelected ? Theme.accent : Theme.textTertiary)
                    Text(title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.textPrimary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                Text(blurb)
                    .font(.caption)
                    .foregroundStyle(Theme.textTertiary)
                    .lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)
                    .multilineTextAlignment(.leading)
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .topLeading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous)
                    .strokeBorder(isSelected ? Theme.accent : Theme.border, lineWidth: isSelected ? 2 : 1)
            )
        }
        .buttonStyle(PressableStyle(scale: 0.97))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
    }
}

/// A miniature screen in a preset's colours, built from fixed values so it
/// shows that preset whatever theme is on now.
private struct ThemeThumbnail: View {
    let preset: ThemePreset
    let dark: Bool

    private var colors: (bg: Color, card: Color, text: Color, accent: Color, radius: CGFloat) {
        switch preset {
        case .studio:
            return dark ? (Color(hex: 0x070710), Color(hex: 0x0F0F1C), Color(hex: 0xF4F4FC), Color(hex: 0xFF5F1F), 6)
                        : (Color(hex: 0xF2F2F7), Color.white, Color(hex: 0x0F0F1C), Color(hex: 0xE54E15), 6)
        case .northem:
            return dark ? (Color(hex: 0x0D0C0B), Color(hex: 0x1D1B1A), Color(hex: 0xF4F1EE), Color(hex: 0xFF5A1F), 1)
                        : (Color(hex: 0xF4F1EE), Color.white, Color(hex: 0x141210), Color(hex: 0xC2410C), 1)
        case .noir:
            return dark ? (Color.black, Color(hex: 0x0C0C0C), Color.white, Color(hex: 0xFF6A2B), 6)
                        : (Color.white, Color(hex: 0xF5F5F5), Color.black, Color(hex: 0xD9480F), 6)
        case .daylight:
            return dark ? (Color(hex: 0x101010), Color(hex: 0x1B1B1B), Color.white, Color(hex: 0xFB923C), 3)
                        : (Color.white, Color.white, Color.black, Color(hex: 0xC2410C), 3)
        }
    }

    var body: some View {
        let c = colors
        ZStack(alignment: .topLeading) {
            c.bg
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 4) {
                    if preset == .northem {
                        Rectangle().fill(c.accent).frame(width: 5, height: 5)
                        Rectangle().fill(Color(hex: dark ? 0xE0B84B : 0x8C6A12)).frame(width: 22, height: 3)
                    } else {
                        Capsule().fill(c.text.opacity(0.4)).frame(width: 26, height: 3)
                    }
                }
                RoundedRectangle(cornerRadius: c.radius).fill(c.text).frame(width: 46, height: 6)
                HStack(spacing: 5) {
                    ForEach(0..<2, id: \.self) { _ in
                        RoundedRectangle(cornerRadius: c.radius)
                            .fill(c.card)
                            .overlay(RoundedRectangle(cornerRadius: c.radius).strokeBorder(c.text.opacity(0.12)))
                            .overlay(alignment: .topLeading) {
                                RoundedRectangle(cornerRadius: max(1, c.radius - 2)).fill(c.accent.opacity(0.85))
                                    .frame(width: 10, height: 10).padding(5)
                            }
                    }
                }
                RoundedRectangle(cornerRadius: c.radius).fill(c.accent).frame(height: 10)
            }
            .padding(8)
        }
        .clipShape(RoundedRectangle(cornerRadius: max(2, Theme.cornerRadiusSmall), style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: max(2, Theme.cornerRadiusSmall), style: .continuous).strokeBorder(Theme.border))
        .accessibilityHidden(true)
    }
}

private struct AccentSwatch: View {
    let choice: AccentChoice
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                RoundedRectangle(cornerRadius: Theme.isNorthem ? 3 : 19, style: .continuous)
                    .fill(choice.color)
                    .frame(width: 38, height: 38)
                    .overlay {
                        if choice == .theme {
                            Image(systemName: "sparkles")
                                .font(.footnote.weight(.bold))
                                .foregroundStyle(.white.opacity(isSelected ? 0 : 0.9))
                        }
                        if isSelected {
                            Image(systemName: "checkmark")
                                .font(.footnote.weight(.bold))
                                .foregroundStyle(choice.color.readableForeground)
                        }
                    }
                    .overlay(
                        RoundedRectangle(cornerRadius: Theme.isNorthem ? 5 : 22, style: .continuous)
                            .strokeBorder(isSelected ? choice.color : .clear, lineWidth: 2)
                            .padding(-4)
                    )
                Text(choice.label)
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(isSelected ? Theme.textPrimary : Theme.textTertiary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, minHeight: 64)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(choice.label) accent")
        .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
    }
}

// MARK: - Writing

struct WritingSettingsView: View {

    @EnvironmentObject private var settings: AppSettings

    var body: some View {
        List {
            Section {
                ScriptSample(
                    scale: settings.clampedEditorScale,
                    spacing: settings.editorLineSpacing.leadingFactor
                )
                .listRowBackground(Theme.card)

                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("Text size")
                            .foregroundStyle(Theme.textPrimary)
                        Spacer()
                        Text("\(Int(settings.clampedEditorScale * 100))%")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Theme.textTertiary)
                            .monospacedDigit()
                    }
                    Slider(
                        value: Binding(
                            get: { settings.clampedEditorScale },
                            set: { settings.editorScale = $0 }
                        ),
                        in: 0.75...1.6,
                        step: 0.05
                    ) {
                        Text("Text size")
                    } minimumValueLabel: {
                        Image(systemName: "textformat.size.smaller")
                            .font(.caption)
                            .foregroundStyle(Theme.textTertiary)
                    } maximumValueLabel: {
                        Image(systemName: "textformat.size.larger")
                            .font(.caption)
                            .foregroundStyle(Theme.textTertiary)
                    }
                    .tint(Theme.accent)
                }
                .padding(.vertical, 4)
                .listRowBackground(Theme.card)

                Picker("Line spacing", selection: $settings.editorLineSpacing) {
                    ForEach(EditorLineSpacing.allCases) { spacing in
                        Text(spacing.label).tag(spacing)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.vertical, 4)
                .listRowBackground(Theme.card)
            } header: {
                SettingsSectionHeader("The page")
            } footer: {
                Text("Text size sits on top of the system text size, so the page can be smaller than the rest of the app when you want more words on screen.")
                    .font(.caption)
                    .foregroundStyle(Theme.textTertiary)
            }

            Section {
                toggle("Paper page", detail: "On iPad and in landscape, the script sits on a sheet of paper at real screenplay margins.", isOn: $settings.editorPaper)
                toggle("Focus mode", detail: "Dims every line except the one you’re writing.", isOn: $settings.focusMode)
                toggle("Typewriter scrolling", detail: "Keeps the line you’re writing in the middle of the screen.", isOn: $settings.typewriterScrolling)
                toggle("Scene numbers", detail: "Shows the number beside each scene heading.", isOn: $settings.showSceneNumbers)
            } header: {
                SettingsSectionHeader("While writing")
            }

            Section {
                toggle("Element bar", detail: "Scene / action / character / dialogue switcher above the keyboard. With a hardware keyboard, Tab and ⇧Tab do the same.", isOn: $settings.showElementBar)
                toggle("Keep screen awake", detail: "The screen won’t lock while a script is open — useful on set.", isOn: $settings.keepAwakeWhileWriting)
            } header: {
                SettingsSectionHeader("Keyboard & screen")
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .navigationTitle("Writing")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func toggle(_ title: String, detail: String, isOn: Binding<Bool>) -> some View {
        Toggle(isOn: isOn) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.body)
                    .foregroundStyle(Theme.textPrimary)
                Text(detail)
                    .font(.caption)
                    .foregroundStyle(Theme.textTertiary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .tint(Theme.accent)
        .padding(.vertical, 2)
        .listRowBackground(Theme.card)
        .onChange(of: isOn.wrappedValue) { _, _ in Haptics.selectionChanged() }
    }
}

/// A few lines of screenplay that preview the size and spacing settings.
private struct ScriptSample: View {
    let scale: Double
    let spacing: CGFloat

    private var size: CGFloat { 13 * scale }

    private func line(_ text: String, type: ScriptElementType, indent: CGFloat = 0) -> some View {
        Text(text)
            .font(Font(ScreenplayTextView.screenplayFont(size: size, bold: type.isBold)))
            .foregroundStyle(type.textColor)
            .lineSpacing(size * spacing)
            .padding(.leading, indent)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: size * 0.6) {
            line("EXT. HARBOUR - NIGHT", type: .sceneHeading)
            line("Ice groans against the hull. Maren lowers the lamp.", type: .action)
            VStack(alignment: .leading, spacing: 2) {
                line("MAREN", type: .character, indent: 90)
                line("You came back.", type: .dialogue, indent: 40)
            }
        }
        .padding(.vertical, 10)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Preview of the script page")
        .animation(.easeOut(duration: 0.15), value: scale)
        .animation(.easeOut(duration: 0.15), value: spacing)
    }
}

// MARK: - Project tools

/// Reorder and hide the tools on a project's home screen.
struct HubToolsEditor: View {

    @EnvironmentObject private var settings: AppSettings
    @State private var order: [HubTool] = []

    var body: some View {
        List {
            Section {
                HStack(spacing: 12) {
                    Image(systemName: "doc.text")
                        .foregroundStyle(Theme.accent)
                        .frame(width: 28)
                    Text("Script")
                        .foregroundStyle(Theme.textPrimary)
                    Spacer()
                    Text("Always first")
                        .font(.caption)
                        .foregroundStyle(Theme.textTertiary)
                }
                .listRowBackground(Theme.card)

                ForEach(order) { tool in
                    HStack(spacing: 12) {
                        Image(systemName: tool.symbol)
                            .foregroundStyle(tool.tint)
                            .frame(width: 28)
                            .accessibilityHidden(true)
                        Text(tool.title)
                            .foregroundStyle(settings.hiddenHubTools.contains(tool) ? Theme.textTertiary : Theme.textPrimary)
                        Spacer()
                        Toggle(tool.title, isOn: Binding(
                            get: { !settings.hiddenHubTools.contains(tool) },
                            set: { visible in
                                Haptics.selectionChanged()
                                settings.setHubTool(tool, hidden: !visible)
                            }
                        ))
                        .labelsHidden()
                        .tint(Theme.accent)
                    }
                    .listRowBackground(Theme.card)
                }
                .onMove { source, destination in
                    order.move(fromOffsets: source, toOffset: destination)
                    settings.setHubToolOrder(order)
                    Haptics.selectionChanged()
                }
            } header: {
                SettingsSectionHeader("Drag to reorder")
            } footer: {
                Text("Hidden tools are still there — switch them back on any time. This layout applies to every project on this device.")
                    .font(.caption)
                    .foregroundStyle(Theme.textTertiary)
            }

            Section {
                Button("Reset to Default") {
                    settings.resetHubTools()
                    order = settings.hubToolOrder
                    Haptics.tap()
                }
                .listRowBackground(Theme.card)
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .environment(\.editMode, .constant(.active))
        .navigationTitle("Project Tools")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { order = settings.hubToolOrder }
    }
}
