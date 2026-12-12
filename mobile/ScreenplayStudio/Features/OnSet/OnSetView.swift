import SwiftUI

/// Tools on set that don't belong to one project.
enum OnSetRoute: Hashable {
    case timer(projectID: String)
    case continuity(projectID: String, projectTitle: String)
    case lens
    case sun
    case sides(projectID: String)
}

/// The On Set tab: every tool someone needs between "rolling" and "cut",
/// one tap from anywhere. Pick the production once; the slate, shot list,
/// schedule, script and notes all follow it.
struct OnSetView: View {

    @EnvironmentObject private var router: Router
    @EnvironmentObject private var library: ProjectsViewModel
    @EnvironmentObject private var settings: AppSettings
    @Environment(\.horizontalSizeClass) private var sizeClass

    /// The production On Set works on. Defaults to the last project opened.
    @AppStorage("ss.onset.projectID") private var chosenProjectID = ""

    @State private var isPickingProject = false
    @State private var isOpeningScript = false
    @State private var notice: String?
    @State private var slateLine: String?

    private var project: Project? {
        let id = chosenProjectID.isEmpty ? settings.lastProjectID : chosenProjectID
        return library.projects.first { $0.id == id }
            ?? library.projects.first { $0.resolvedStatus != .archived }
    }

    private var columns: [GridItem] {
        [GridItem(.adaptive(minimum: sizeClass == .regular ? 200 : 150), spacing: 12, alignment: .top)]
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                StudioHeader(title: "On Set", eyebrow: Self.dateText()) {
                    IconButton(symbol: "camera.aperture", label: "Open the slate", style: .filled) {
                        open(.slate)
                    }
                    .disabled(project == nil)
                }

                productionCard

                if project != nil {
                    VStack(alignment: .leading, spacing: 10) {
                        StudioLabel("Production").padding(.leading, 4)
                        LazyVGrid(columns: columns, spacing: 12) {
                            ToolTile(title: "Slate", subtitle: slateLine ?? "Timecode clapper and take log", symbol: "camera.aperture", tint: Color(hex: 0xF59E0B), badge: "TC") {
                                open(.slate)
                            }
                            ToolTile(title: "Shot list", subtitle: "Tick shots off, count takes", symbol: "camera", tint: Color(hex: 0x06B6D4)) {
                                open(.shots)
                            }
                            ToolTile(title: "Script", subtitle: isOpeningScript ? "Opening…" : "Read and edit on set", symbol: "doc.text", tint: Color(hex: 0x8B5CF6)) {
                                openScript()
                            }
                            ToolTile(title: "Schedule", subtitle: "Call times and locations", symbol: "calendar", tint: Color(hex: 0x22C55E)) {
                                open(.schedule)
                            }
                            ToolTile(title: "Sides", subtitle: "Today's pages, kept for offline", symbol: "doc.on.doc", tint: Color(hex: 0xA3A3A3)) {
                                if let project { router.push(value: OnSetRoute.sides(projectID: project.id)) }
                            }
                            ToolTile(title: "Script timing", subtitle: "Time takes against the page count", symbol: "stopwatch", tint: Color(hex: 0xEF4444)) {
                                if let project { router.push(value: OnSetRoute.timer(projectID: project.id)) }
                            }
                            ToolTile(title: "Continuity", subtitle: "Photos and notes, scene by scene", symbol: "photo.on.rectangle.angled", tint: Color(hex: 0xEC4899)) {
                                if let project { router.push(value: OnSetRoute.continuity(projectID: project.id, projectTitle: project.title)) }
                            }
                            ToolTile(title: "Breakdown", subtitle: "Scenes, cast and props", symbol: "list.bullet.rectangle", tint: Color(hex: 0x14B8A6)) {
                                open(.scenes)
                            }
                            ToolTile(title: "Gear", subtitle: "Check kit in and out", symbol: "shippingbox", tint: Color(hex: 0xF97316)) {
                                open(.gear)
                            }
                        }
                    }
                }

                VStack(alignment: .leading, spacing: 10) {
                    StudioLabel("Camera & light").padding(.leading, 4)
                    LazyVGrid(columns: columns, spacing: 12) {
                        ToolTile(title: "Lens & focus", subtitle: "Depth of field, hyperfocal, field of view", symbol: "camera.metering.center.weighted", tint: Color(hex: 0x3B82F6)) {
                            router.push(value: OnSetRoute.lens)
                        }
                        ToolTile(title: "Sun & light", subtitle: "Golden hour, blue hour, sunset", symbol: "sun.horizon", tint: Color(hex: 0xEAB308)) {
                            router.push(value: OnSetRoute.sun)
                        }
                    }
                }
            }
            .screenPadding()
            .padding(.top, 4)
            .padding(.bottom, 40)
        }
        .background(Theme.background)
        .navigationTitle("On Set")
        .toolbar(.hidden, for: .navigationBar)
        .navigationDestination(for: OnSetRoute.self) { route in
            switch route {
            case .timer(let projectID):
                ScriptTimerView(projectID: projectID)
            case .continuity(let projectID, let projectTitle):
                ContinuityView(projectID: projectID, projectTitle: projectTitle)
            case .lens:
                LensToolsView()
            case .sun:
                SunLightView()
            case .sides(let projectID):
                SidesView(projectID: projectID)
            }
        }
        // The shot list and the slate push project routes; here they belong
        // to the chosen production.
        .navigationDestination(for: ProjectRoute.self) { route in
            if let project {
                ProjectRouteView(project: project, route: route)
            }
        }
        .sheet(isPresented: $isPickingProject) {
            ProjectPickerSheet(projects: library.projects, selectedID: project?.id) { picked in
                chosenProjectID = picked.id
                refreshSlateLine()
            }
        }
        .alert("On Set", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button("OK", role: .cancel) { notice = nil }
        } message: {
            Text(notice ?? "")
        }
        .task { await library.loadIfNeeded() }
        .onAppear { refreshSlateLine() }
        .onReceive(NotificationCenter.default.publisher(for: SlateStore.didClose)) { _ in refreshSlateLine() }
    }

    // MARK: - Production

    @ViewBuilder
    private var productionCard: some View {
        if let project {
            Button {
                Haptics.tap()
                isPickingProject = true
            } label: {
                HStack(spacing: 12) {
                    RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous)
                        .fill(Color(hex: Project.accentPalette[project.accentSeed]))
                        .frame(width: 44, height: 44)
                        .overlay(
                            Text(String(project.title.prefix(1)).uppercased())
                                .font(.system(size: 20, weight: .heavy))
                                .foregroundStyle(.white)
                        )
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 3) {
                        StudioLabel("Shooting")
                        Text(project.title)
                            .font(.title3.weight(.bold))
                            .foregroundStyle(Theme.textPrimary)
                            .lineLimit(1)
                        if let slateLine {
                            Text(slateLine)
                                .font(Theme.mono(12))
                                .foregroundStyle(Theme.textTertiary)
                                .lineLimit(1)
                        }
                    }
                    Spacer(minLength: 0)
                    Text("Change")
                        .font(Theme.uppercaseLabels ? .system(size: 12, weight: .bold) : .subheadline.weight(.semibold))
                        .textCase(Theme.uppercaseLabels ? .uppercase : nil)
                        .foregroundStyle(Theme.accent)
                }
                .padding(14)
                .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
                .contentShape(.rect)
            }
            .buttonStyle(PressableStyle(scale: 0.98))
            .accessibilityLabel("Shooting \(project.title). Change production.")
        } else if library.isLoading {
            SkeletonList(rows: 1)
        } else {
            EmptyStateView(
                symbol: "film.stack",
                title: "No production yet",
                message: "Create a project to slate takes, time scenes and keep continuity against it. The lens and light tools work without one.",
                actionTitle: "New project"
            ) {
                router.requestNewProject()
            }
            .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
        }
    }

    // MARK: - Actions

    private func open(_ route: ProjectRoute) {
        guard project != nil else { return }
        router.push(route)
    }

    private func openScript() {
        guard let project, !isOpeningScript else { return }
        isOpeningScript = true
        Task {
            defer { isOpeningScript = false }
            do {
                let scripts = try await ScriptService.fetchScripts(projectID: project.id)
                let remembered = UserDefaults.standard.string(forKey: "ss.lastScript.\(project.id)")
                if let script = ScriptService.preferredScript(from: scripts, remembered: remembered) {
                    router.push(.editor(scriptID: script.id, scriptTitle: script.title))
                } else {
                    notice = "This project has no script yet. Start one from the project’s page."
                }
            } catch {
                notice = (error as? SupabaseError)?.errorDescription ?? error.localizedDescription
            }
        }
    }

    private func refreshSlateLine() {
        guard let project, let snapshot = SlateStore.shared.load(projectID: project.id) else {
            slateLine = nil
            return
        }
        let state = snapshot.state
        let today = snapshot.takes.filter { Calendar.current.isDateInToday($0.markedAt) }
        var parts = ["SC \(state.scene)\(state.setup.isEmpty ? "" : "/\(state.setup)")", "TK \(state.take)"]
        if !today.isEmpty { parts.append("\(today.count) today") }
        slateLine = parts.joined(separator: " · ")
    }

    private static func dateText() -> String {
        let formatter = DateFormatter()
        formatter.dateFormat = "EEEE d MMMM"
        return formatter.string(from: Date())
    }
}

/// Choose the production On Set works on.
private struct ProjectPickerSheet: View {
    let projects: [Project]
    let selectedID: String?
    let onPick: (Project) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var search = ""

    private var filtered: [Project] {
        let active = projects.filter { $0.resolvedStatus != .archived }
        guard !search.isEmpty else { return active }
        return active.filter { $0.title.localizedCaseInsensitiveContains(search) }
    }

    var body: some View {
        VStack(spacing: 0) {
            StudioTopBar(title: "Production", subtitle: "What are you shooting?", accessory: nil, showsBack: false, onBack: nil) {
                StudioTextButton("Done") { dismiss() }
            }
            ScrollView {
                VStack(spacing: 8) {
                    SearchField(text: $search, prompt: "Search projects")
                    ForEach(filtered) { project in
                        Button {
                            Haptics.selectionChanged()
                            onPick(project)
                            dismiss()
                        } label: {
                            HStack(spacing: 12) {
                                RoundedRectangle(cornerRadius: min(6, Theme.cornerRadiusSmall), style: .continuous)
                                    .fill(Color(hex: Project.accentPalette[project.accentSeed]))
                                    .frame(width: 28, height: 28)
                                    .accessibilityHidden(true)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(project.title)
                                        .font(.body.weight(.semibold))
                                        .foregroundStyle(Theme.textPrimary)
                                        .lineLimit(1)
                                    Text(project.resolvedStatus.label)
                                        .font(.caption)
                                        .foregroundStyle(Theme.textTertiary)
                                }
                                Spacer(minLength: 0)
                                if project.id == selectedID {
                                    Image(systemName: "checkmark")
                                        .font(.body.weight(.bold))
                                        .foregroundStyle(Theme.accent)
                                }
                            }
                            .padding(12)
                            .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous)
                                    .strokeBorder(project.id == selectedID ? Theme.accent : Theme.border)
                            )
                            .contentShape(.rect)
                        }
                        .buttonStyle(PressableStyle(scale: 0.98))
                    }
                }
                .padding(16)
            }
        }
        .background(Theme.background)
        .presentationDetents([.medium, .large])
    }
}
