import SwiftUI

/// The signed-in shell. Picks its layout from the width it's given:
///
/// * **Compact** (iPhone, narrow iPad windows): the app's own tab bar —
///   Projects, Today, On Set, Settings (rearrange or hide them in Settings →
///   Appearance) — floating over the content or docked to the edge.
/// * **Regular** (iPad): the app's own sidebar of places and projects beside
///   the content, which folds to an icon rail (or away, for the script and the
///   slate) so a page can have the whole screen.
///
/// Neither uses `TabView` or `NavigationSplitView`: both are drawn here so
/// they follow the theme (Northem Productions for the Northem team) and look
/// like Screenplay Studio rather than Settings.app.
///
/// Every production tool lives under a project rather than in the top-level
/// navigation, which keeps both layouts stable as the tool list grows.
struct MainTabView: View {

    @Environment(\.horizontalSizeClass) private var sizeClass
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var library: ProjectsViewModel
    @EnvironmentObject private var settings: AppSettings
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var quickActions: QuickActions

    var body: some View {
        Group {
            if sizeClass == .regular {
                SplitShell()
            } else {
                TabShell()
            }
        }
        .onAppear { adoptLayout() }
        .onChange(of: sizeClass) { _, _ in adoptLayout() }
        .sheet(isPresented: $router.isPresentingNewProject) {
            NewProjectSheet { title, format, logline in
                guard let ownerID = auth.userID else { return nil }
                let created = await library.create(title: title, format: format, logline: logline, ownerID: ownerID)
                if let created { router.open(created) }
                return created
            }
        }
        .task {
            await TeamService.refresh(userID: auth.userID)
        }
        .task {
            // Cached projects are enough to decide where to open; the network
            // refresh follows behind. A quick action that launched the app
            // waits for them too, so "Continue <project>" can find it.
            await library.primeFromCache()
            perform(quickActions.pending)
            applyLaunchDestination()
            await library.loadIfNeeded()
            library.startLiveUpdates()
        }
        // Quick actions while the app is already running.
        .onChange(of: quickActions.pending) { _, action in
            perform(action)
        }
    }

    private func adoptLayout() {
        router.adoptLayout(split: sizeClass == .regular) { id in
            library.projects.first { $0.id == id }
        }
    }

    /// Settings → General → Open to. Runs once per launch — not again when
    /// the shell is rebuilt — and never over a quick action.
    private func applyLaunchDestination() {
        guard !router.didHandleLaunch else { return }
        router.didHandleLaunch = true
        #if DEBUG
        if DemoData.isActive, DemoData.initialRoute != nil {
            DemoData.applyInitialRoute(to: router)
            return
        }
        #endif
        guard quickActions.pending == nil else { return }
        switch settings.launchDestination {
        case .projects:
            break
        case .today:
            router.go(to: .today)
        case .lastProject:
            if let project = library.projects.first(where: { $0.id == settings.lastProjectID }) {
                router.open(project)
            }
        }
    }

    private func perform(_ action: QuickActions.Action?) {
        guard let action else { return }
        quickActions.pending = nil
        router.didHandleLaunch = true
        switch action {
        case .newProject:
            router.requestNewProject()
        case .today:
            router.go(to: .today)
        case .openProject(let id):
            if let project = library.projects.first(where: { $0.id == id }) {
                router.open(project)
            } else {
                // Not in the cache yet: open it once the list has loaded.
                Task {
                    await library.loadIfNeeded()
                    if let project = library.projects.first(where: { $0.id == id }) {
                        router.open(project)
                    }
                }
            }
        }
    }
}

// MARK: - iPhone: tabs

private struct TabShell: View {

    @EnvironmentObject private var router: Router
    @EnvironmentObject private var settings: AppSettings

    var body: some View {
        let tabs = settings.tabs
        ZStack {
            // Every tab's stack stays alive, so switching back keeps your
            // place and scroll position, as a system tab bar would.
            ForEach(tabs) { tab in
                stack(for: tab)
                    .opacity(router.selectedTab == tab ? 1 : 0)
                    .allowsHitTesting(router.selectedTab == tab)
                    .accessibilityHidden(router.selectedTab != tab)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !router.isChromeHidden {
                StudioTabBar(tabs: tabs, style: settings.tabBarStyle, showsLabels: settings.tabBarLabels)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.easeOut(duration: 0.22), value: router.isChromeHidden)
        .onAppear {
            // A tab the user hid can't stay selected.
            if !tabs.contains(router.selectedTab) { router.selectedTab = .projects }
        }
    }

    @ViewBuilder
    private func stack(for tab: StudioTab) -> some View {
        switch tab {
        case .projects:
            NavigationStack(path: $router.projectsPath) { ProjectsView() }
        case .today:
            NavigationStack(path: $router.todayPath) { TodayView() }
        case .onSet:
            NavigationStack(path: $router.onSetPath) { OnSetView() }
        case .settings:
            NavigationStack(path: $router.settingsPath) { SettingsView() }
        }
    }
}

/// The iPhone tab bar.
private struct StudioTabBar: View {
    let tabs: [StudioTab]
    let style: TabBarStyle
    let showsLabels: Bool

    @EnvironmentObject private var router: Router
    @Namespace private var namespace

    var body: some View {
        HStack(spacing: 4) {
            ForEach(tabs) { tab in
                item(tab)
            }
        }
        .padding(.horizontal, style == .floating ? 6 : 8)
        .padding(.vertical, 6)
        .background(barBackground)
        .padding(.horizontal, style == .floating ? 14 : 0)
        .padding(.bottom, style == .floating ? 4 : 0)
    }

    @ViewBuilder
    private var barBackground: some View {
        if style == .floating {
            RoundedRectangle(cornerRadius: Theme.cornerRadius + 6, style: .continuous)
                .fill(Theme.chrome.opacity(0.94))
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: Theme.cornerRadius + 6, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius + 6, style: .continuous).strokeBorder(Theme.border))
                .shadow(color: .black.opacity(0.22), radius: 18, y: 8)
        } else {
            Theme.chrome
                .overlay(alignment: .top) { Rectangle().fill(Theme.border).frame(height: 1) }
                .ignoresSafeArea(edges: .bottom)
        }
    }

    private func item(_ tab: StudioTab) -> some View {
        let isSelected = router.selectedTab == tab
        return Button {
            if isSelected {
                router.popToRoot(tab)
            } else {
                Haptics.selectionChanged()
                router.selectedTab = tab
            }
        } label: {
            VStack(spacing: 3) {
                Image(systemName: tab.symbol)
                    .font(.system(size: 19, weight: isSelected ? .bold : .medium))
                    .symbolVariant(isSelected ? .fill : .none)
                if showsLabels {
                    Text(tab.title)
                        .font(Theme.uppercaseLabels ? .system(size: 9.5, weight: .bold, design: .monospaced) : .system(size: 10.5, weight: .semibold))
                        .textCase(Theme.uppercaseLabels ? .uppercase : nil)
                        .tracking(Theme.uppercaseLabels ? 0.5 : 0)
                        .lineLimit(1)
                }
            }
            .foregroundStyle(isSelected ? Theme.accent : Theme.textTertiary)
            .frame(maxWidth: .infinity)
            .frame(height: showsLabels ? 48 : 42)
            .background {
                if isSelected {
                    RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous)
                        .fill(Theme.accentSoft)
                        .overlay(alignment: .top) {
                            if Theme.isNorthem {
                                Rectangle().fill(Theme.accent).frame(height: 2)
                            }
                        }
                        .matchedGeometryEffect(id: "tab", in: namespace)
                }
            }
            .contentShape(.rect)
        }
        .buttonStyle(PressableStyle(scale: 0.94))
        .animation(.spring(response: 0.32, dampingFraction: 0.82), value: router.selectedTab)
        .accessibilityLabel(tab.title)
        .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
    }
}

// MARK: - iPad: sidebar and detail

private struct SplitShell: View {

    @EnvironmentObject private var router: Router
    @EnvironmentObject private var library: ProjectsViewModel
    @AppStorage("ss.sidebar.collapsed") private var isCollapsed = false

    /// Folded to the rail while a full-screen tool is open, or by the user.
    private var showsRail: Bool { isCollapsed || router.isChromeHidden }

    var body: some View {
        HStack(spacing: 0) {
            if !router.isImmersive {
                StudioSidebar(isRail: showsRail) {
                    withAnimation(.spring(response: 0.35, dampingFraction: 0.86)) { isCollapsed.toggle() }
                }
                .frame(width: showsRail ? 72 : 288)
                .transition(.move(edge: .leading))

                Rectangle().fill(Theme.border).frame(width: 1).ignoresSafeArea()
            }

            NavigationStack(path: $router.detailPath) {
                detailRoot
            }
            // A different sidebar item is a different screen with its own
            // state — without this, switching projects would reuse the last
            // project's view model.
            .id(router.sidebarSelection)
            .frame(maxWidth: .infinity)
        }
        .background(Theme.background)
        .animation(.spring(response: 0.35, dampingFraction: 0.86), value: showsRail)
        .animation(.easeOut(duration: 0.2), value: router.isImmersive)
        .background {
            Button("Toggle Sidebar") {
                withAnimation { isCollapsed.toggle() }
            }
            .keyboardShortcut("s", modifiers: [.command, .control])
            .opacity(0)
            .accessibilityHidden(true)
        }
    }

    @ViewBuilder
    private var detailRoot: some View {
        switch router.sidebarSelection {
        case .today:
            TodayView()
        case .onSet:
            OnSetView()
        case .settings:
            SettingsView()
        case .project(let id):
            if let project = library.projects.first(where: { $0.id == id }) {
                ProjectHubView(project: project)
            } else if library.isLoading {
                ProgressView().tint(Theme.textTertiary)
            } else {
                EmptyStateView(
                    symbol: "film.stack",
                    title: "Project not found",
                    message: "It may have been deleted, or you no longer have access to it."
                )
            }
        case .projects, .none:
            ProjectsView()
        }
    }
}

private struct StudioSidebar: View {

    let isRail: Bool
    let onToggle: () -> Void

    @EnvironmentObject private var router: Router
    @EnvironmentObject private var library: ProjectsViewModel
    @EnvironmentObject private var settings: AppSettings
    @EnvironmentObject private var auth: AuthStore

    private var pinned: [Project] {
        let ids = settings.pinnedProjectIDs
        return ids.compactMap { id in library.projects.first { $0.id == id } }
    }

    /// Recent projects not already pinned. The library is ordered by last
    /// update, which is the order people come back to them in.
    private var recent: [Project] {
        let pinnedIDs = Set(settings.pinnedProjectIDs)
        return Array(library.projects.filter { !pinnedIDs.contains($0.id) && $0.resolvedStatus != .archived }.prefix(8))
    }

    var body: some View {
        VStack(spacing: 0) {
            top
            ScrollView {
                VStack(alignment: .leading, spacing: 2) {
                    place(.projects, StudioTab.projects)
                    place(.today, StudioTab.today)
                    place(.onSet, StudioTab.onSet)

                    if !pinned.isEmpty {
                        groupLabel("Pinned")
                        ForEach(pinned) { projectRow($0) }
                    }
                    if !recent.isEmpty {
                        groupLabel("Recent")
                        ForEach(recent) { projectRow($0) }
                    }
                }
                .padding(.horizontal, isRail ? 10 : 12)
                .padding(.vertical, 8)
            }
            .scrollIndicators(.hidden)
            .refreshable { await library.refresh() }

            VStack(spacing: 2) {
                place(.settings, StudioTab.settings)
                profile
            }
            .padding(.horizontal, isRail ? 10 : 12)
            .padding(.bottom, 10)
        }
        .background(Theme.chrome.ignoresSafeArea())
    }

    private var top: some View {
        HStack(spacing: 10) {
            if !isRail {
                Image(systemName: "film.stack")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(Theme.onAccent)
                    .frame(width: 26, height: 26)
                    .background(Theme.accent, in: RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall * 0.6, style: .continuous))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 0) {
                    Text(Theme.isNorthem ? "NORTHEM" : "Studio")
                        .font(Theme.isNorthem ? .system(size: 15, weight: .bold) : .headline)
                        .tracking(Theme.isNorthem ? 1.6 : 0)
                        .foregroundStyle(Theme.textPrimary)
                    if Theme.isNorthem {
                        Text("PRODUCTIONS")
                            .font(.system(size: 9, weight: .semibold, design: .monospaced))
                            .tracking(1.4)
                            .foregroundStyle(Theme.secondary)
                    }
                }
                Spacer(minLength: 0)
                IconButton(symbol: "square.and.pencil", label: "New project", size: 38) {
                    router.requestNewProject()
                }
            }
            IconButton(symbol: isRail ? "sidebar.right" : "sidebar.left", label: isRail ? "Show sidebar" : "Hide sidebar", size: 38) {
                onToggle()
            }
            .frame(maxWidth: isRail ? .infinity : nil)
        }
        .padding(.horizontal, isRail ? 10 : 14)
        .padding(.top, 10)
        .padding(.bottom, 6)
    }

    private func groupLabel(_ text: String) -> some View {
        Group {
            if isRail {
                Rectangle().fill(Theme.border).frame(height: 1).padding(.vertical, 10)
            } else {
                StudioLabel(text).padding(.horizontal, 10).padding(.top, 16).padding(.bottom, 4)
            }
        }
    }

    private func place(_ item: Router.SidebarItem, _ tab: StudioTab) -> some View {
        SidebarButton(
            title: tab.title,
            isSelected: router.sidebarSelection == item,
            isRail: isRail,
            icon: { Image(systemName: tab.symbol).font(.system(size: 16, weight: .semibold)).frame(width: 22) }
        ) {
            if router.sidebarSelection == item {
                router.detailPath = NavigationPath()
            } else {
                Haptics.selectionChanged()
                router.sidebarSelection = item
            }
        }
    }

    private func projectRow(_ project: Project) -> some View {
        let item = Router.SidebarItem.project(project.id)
        return SidebarButton(
            title: project.title,
            isSelected: router.sidebarSelection == item,
            isRail: isRail,
            icon: {
                RoundedRectangle(cornerRadius: min(5, Theme.cornerRadiusSmall), style: .continuous)
                    .fill(Color(hex: Project.accentPalette[project.accentSeed]))
                    .frame(width: 20, height: 20)
                    .overlay(
                        Text(String(project.title.prefix(1)).uppercased())
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(.white)
                    )
                    .frame(width: 22)
            }
        ) {
            if router.sidebarSelection == item {
                router.detailPath = NavigationPath()
            } else {
                Haptics.selectionChanged()
                router.sidebarSelection = item
            }
        }
        .contextMenu {
            Button {
                settings.togglePin(project.id)
                Haptics.tap()
            } label: {
                if settings.isPinned(project.id) {
                    Label("Unpin", systemImage: "pin.slash")
                } else {
                    Label("Pin to Sidebar", systemImage: "pin")
                }
            }
        }
    }

    @ViewBuilder
    private var profile: some View {
        if let profile = auth.profile {
            HStack(spacing: 10) {
                Text(profile.initials)
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Theme.onAccent)
                    .frame(width: 30, height: 30)
                    .background(Theme.accent, in: RoundedRectangle(cornerRadius: Theme.isNorthem ? 3 : 15, style: .continuous))
                    .accessibilityHidden(true)
                if !isRail {
                    VStack(alignment: .leading, spacing: 0) {
                        Text(profile.bestName)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(Theme.textPrimary)
                            .lineLimit(1)
                        Text(settings.isNorthemTeam ? "Northem team" : (profile.email ?? ""))
                            .font(.caption2)
                            .foregroundStyle(settings.isNorthemTeam ? Theme.secondary : Theme.textTertiary)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 0)
                }
            }
            .frame(maxWidth: .infinity, alignment: isRail ? .center : .leading)
            .padding(.horizontal, isRail ? 0 : 10)
            .padding(.vertical, 8)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct SidebarButton<Icon: View>: View {
    let title: String
    let isSelected: Bool
    let isRail: Bool
    @ViewBuilder let icon: () -> Icon
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                icon()
                if !isRail {
                    Text(title)
                        .font(Theme.uppercaseLabels ? .system(size: 13, weight: .semibold) : .body.weight(isSelected ? .semibold : .regular))
                        .textCase(Theme.uppercaseLabels ? .uppercase : nil)
                        .tracking(Theme.uppercaseLabels ? 0.6 : 0)
                        .lineLimit(1)
                    Spacer(minLength: 0)
                }
            }
            .foregroundStyle(isSelected ? Theme.accent : Theme.textSecondary)
            .padding(.horizontal, isRail ? 0 : 10)
            .frame(maxWidth: .infinity, alignment: isRail ? .center : .leading)
            .frame(height: 42)
            .background {
                if isSelected {
                    RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous)
                        .fill(Theme.accentSoft)
                        .overlay(alignment: .leading) {
                            if Theme.isNorthem { Rectangle().fill(Theme.accent).frame(width: 2) }
                        }
                }
            }
            .contentShape(.rect)
        }
        .buttonStyle(PressableStyle(scale: 0.98))
        .hoverEffect(.highlight)
        .accessibilityLabel(title)
        .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
        .help(title)
    }
}
