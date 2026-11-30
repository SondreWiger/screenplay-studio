import SwiftUI

/// One timed run of a scene.
struct TimedRun: Codable, Identifiable, Equatable {
    var id = UUID()
    var sceneID: String?
    var sceneLabel: String
    var seconds: Double
    var recordedAt: Date
    var note: String = ""
}

/// The script supervisor's stopwatch: time each take, see it against the
/// scene's page count (a page is about a minute), and keep a running total
/// for the day. Runs are kept on this device per project.
@MainActor
final class ScriptTimerModel: ObservableObject {

    let projectID: String

    @Published private(set) var scenes: [ProductionScene] = []
    @Published var selectedSceneID: String?
    @Published private(set) var runs: [TimedRun] = []
    /// When the running clock started, or nil when stopped.
    @Published private(set) var startedAt: Date?
    /// Time banked before the current start (pausing keeps it).
    @Published private(set) var banked: TimeInterval = 0

    private var storeURL: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("OnSet", isDirectory: true)
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        return base.appendingPathComponent("timing-\(projectID.replacingOccurrences(of: "/", with: "_")).json")
    }

    init(projectID: String) {
        self.projectID = projectID
        if let data = try? Data(contentsOf: storeURL),
           let saved = try? JSONDecoder().decode([TimedRun].self, from: data) {
            runs = saved
        }
    }

    var isRunning: Bool { startedAt != nil }

    func elapsed(at date: Date = Date()) -> TimeInterval {
        banked + (startedAt.map { date.timeIntervalSince($0) } ?? 0)
    }

    var selectedScene: ProductionScene? {
        scenes.first { $0.id == selectedSceneID }
    }

    /// Expected screen time for the selected scene: a page a minute.
    var targetSeconds: Double? {
        guard let pages = selectedScene?.pageCount, pages > 0 else { return nil }
        return pages * 60
    }

    var todayRuns: [TimedRun] {
        runs.filter { Calendar.current.isDateInToday($0.recordedAt) }
    }

    func load() async {
        let key = LocalCache.Key.scenes(projectID)
        if scenes.isEmpty, let cached = await LocalCache.shared.load([ProductionScene].self, for: key) {
            scenes = cached
        }
        if let fresh = try? await ProductionService.fetchScenes(projectID: projectID) {
            scenes = fresh
        }
        if selectedSceneID == nil {
            selectedSceneID = scenes.first { $0.isCompleted != true }?.id
        }
    }

    func startStop() {
        if let startedAt {
            banked += Date().timeIntervalSince(startedAt)
            self.startedAt = nil
            Haptics.tap()
        } else {
            startedAt = Date()
            Haptics.success()
        }
    }

    /// Bank the current time as a run for the selected scene and reset.
    func record() {
        let seconds = elapsed()
        guard seconds >= 0.5 else { return }
        let label: String
        if let scene = selectedScene {
            label = "Sc \(scene.sceneNumber ?? "–")"
        } else {
            label = "Unassigned"
        }
        runs.insert(TimedRun(sceneID: selectedSceneID, sceneLabel: label, seconds: seconds, recordedAt: Date()), at: 0)
        reset()
        save()
        Haptics.success()
    }

    func reset() {
        startedAt = nil
        banked = 0
    }

    func delete(_ run: TimedRun) {
        runs.removeAll { $0.id == run.id }
        save()
    }

    /// The average of this scene's runs, which is what goes on the report.
    func average(for sceneID: String?) -> Double? {
        let matching = runs.filter { $0.sceneID == sceneID }
        guard !matching.isEmpty else { return nil }
        return matching.map(\.seconds).reduce(0, +) / Double(matching.count)
    }

    func exportCSV() throws -> URL {
        var lines = ["Recorded,Scene,Seconds,Duration,Note"]
        let iso = ISO8601DateFormatter()
        for run in runs.reversed() {
            let note = run.note.replacingOccurrences(of: "\"", with: "\"\"")
            lines.append("\(iso.string(from: run.recordedAt)),\(run.sceneLabel),\(String(format: "%.1f", run.seconds)),\(Self.format(run.seconds)),\"\(note)\"")
        }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("script-timing.csv")
        try lines.joined(separator: "\n").write(to: url, atomically: true, encoding: .utf8)
        return url
    }

    private func save() {
        if let data = try? JSONEncoder().encode(runs) {
            try? data.write(to: storeURL, options: .atomic)
        }
    }

    static func format(_ seconds: Double, tenths: Bool = false) -> String {
        let total = max(0, seconds)
        let minutes = Int(total) / 60
        let secs = Int(total) % 60
        if tenths {
            let tenth = Int((total - floor(total)) * 10)
            return String(format: "%02d:%02d.%d", minutes, secs, tenth)
        }
        return String(format: "%d:%02d", minutes, secs)
    }
}

struct ScriptTimerView: View {

    @StateObject private var model: ScriptTimerModel
    @State private var sharedFile: SharedFile?

    init(projectID: String) {
        _model = StateObject(wrappedValue: ScriptTimerModel(projectID: projectID))
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                scenePicker
                clock
                controls
                summary
                runsList
            }
            .screenPadding()
            .padding(.top, 12)
            .padding(.bottom, 40)
        }
        .background(Theme.background)
        .studioNavigationBar("Script timing", subtitle: "A page is about a minute") {
            IconButton(symbol: "square.and.arrow.up", label: "Export as CSV") {
                if let url = try? model.exportCSV() { sharedFile = SharedFile(url: url) }
            }
            .disabled(model.runs.isEmpty)
        }
        .sheet(item: $sharedFile) { file in
            ActivityView(items: [file.url])
                .presentationDetents([.medium, .large])
                .ignoresSafeArea()
        }
        .task { await model.load() }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false }
        .background {
            Button("Start or stop") { model.startStop() }
                .keyboardShortcut(.space, modifiers: [])
                .opacity(0)
                .accessibilityHidden(true)
        }
    }

    // MARK: - Scene

    private var scenePicker: some View {
        Menu {
            Button("No scene") { model.selectedSceneID = nil }
            ForEach(model.scenes) { scene in
                Button {
                    model.selectedSceneID = scene.id
                } label: {
                    Text("\(scene.sceneNumber ?? "–")  \(scene.displayHeading)")
                }
            }
        } label: {
            HStack(spacing: 12) {
                ToolGlyph(symbol: "list.bullet.rectangle", tint: Color(hex: 0xEF4444))
                VStack(alignment: .leading, spacing: 2) {
                    StudioLabel("Timing")
                    Text(model.selectedScene.map { "Scene \($0.sceneNumber ?? "–") · \($0.displayHeading)" } ?? "No scene chosen")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Theme.textPrimary)
                        .lineLimit(1)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.up.chevron.down")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Theme.textTertiary)
            }
            .padding(12)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Scene being timed")
    }

    // MARK: - Clock

    private var clock: some View {
        TimelineView(.periodic(from: .now, by: 0.1)) { context in
            let elapsed = model.elapsed(at: context.date)
            VStack(spacing: 10) {
                Text(ScriptTimerModel.format(elapsed, tenths: true))
                    .font(.system(size: 76, weight: .bold, design: .monospaced))
                    .monospacedDigit()
                    .minimumScaleFactor(0.4)
                    .lineLimit(1)
                    .foregroundStyle(model.isRunning ? Theme.textPrimary : Theme.textSecondary)
                    .accessibilityLabel("Elapsed \(ScriptTimerModel.format(elapsed))")
                if let target = model.targetSeconds {
                    let fraction = min(1.5, elapsed / target)
                    ProgressBar(fraction: fraction / 1.5, tint: fraction > 1.1 ? Theme.danger : fraction > 0.9 ? Theme.success : Theme.accent, height: 8)
                    HStack {
                        Text("Page count \(String(format: "%.2f", model.selectedScene?.pageCount ?? 0)) · target \(ScriptTimerModel.format(target))")
                        Spacer()
                        Text(deltaText(elapsed - target))
                            .foregroundStyle(elapsed > target ? Theme.danger : Theme.success)
                    }
                    .font(Theme.mono(12))
                    .foregroundStyle(Theme.textTertiary)
                }
            }
            .padding(.vertical, 22)
            .padding(.horizontal, 16)
            .frame(maxWidth: .infinity)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous)
                    .strokeBorder(model.isRunning ? Theme.danger.opacity(0.7) : Theme.border, lineWidth: model.isRunning ? 1.5 : 1)
            )
            .overlay(alignment: .topTrailing) {
                if model.isRunning {
                    HStack(spacing: 5) {
                        Circle().fill(Theme.danger).frame(width: 8, height: 8)
                        Text("REC").font(Theme.mono(11, weight: .bold)).foregroundStyle(Theme.danger)
                    }
                    .padding(12)
                }
            }
        }
    }

    private func deltaText(_ delta: Double) -> String {
        let sign = delta >= 0 ? "+" : "−"
        return sign + ScriptTimerModel.format(abs(delta))
    }

    // MARK: - Controls

    private var controls: some View {
        HStack(spacing: 10) {
            StudioButton(title: "Reset", symbol: "arrow.counterclockwise", kind: .secondary, height: 64) {
                model.reset()
            }
            .frame(maxWidth: 120)
            .disabled(model.elapsed() == 0)

            StudioButton(title: model.isRunning ? "Stop" : "Start", symbol: model.isRunning ? "pause.fill" : "play.fill", kind: model.isRunning ? .danger : .primary, height: 64) {
                model.startStop()
            }

            StudioButton(title: "Log", symbol: "checkmark", kind: .secondary, height: 64) {
                model.record()
            }
            .frame(maxWidth: 120)
            .disabled(model.elapsed() < 0.5)
        }
    }

    // MARK: - Summary

    private var summary: some View {
        let today = model.todayRuns
        let total = today.map(\.seconds).reduce(0, +)
        let average = model.average(for: model.selectedSceneID)
        return HStack(spacing: 12) {
            StatFigure(value: "\(today.count)", label: "Runs today")
            StatFigure(value: ScriptTimerModel.format(total), label: "Total today")
            StatFigure(value: average.map { ScriptTimerModel.format($0) } ?? "—", label: "Scene avg")
        }
        .padding(14)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
    }

    // MARK: - Runs

    @ViewBuilder
    private var runsList: some View {
        if !model.runs.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                StudioLabel("Logged runs").padding(.leading, 4)
                VStack(spacing: 0) {
                    ForEach(Array(model.runs.prefix(60).enumerated()), id: \.element.id) { index, run in
                        if index > 0 { RowDivider() }
                        HStack(spacing: 12) {
                            Text(run.sceneLabel)
                                .font(Theme.mono(13, weight: .semibold))
                                .foregroundStyle(Theme.textPrimary)
                                .frame(width: 92, alignment: .leading)
                            Text(ScriptTimerModel.format(run.seconds, tenths: true))
                                .font(Theme.mono(15, weight: .bold))
                                .foregroundStyle(Theme.accent)
                            Spacer(minLength: 0)
                            Text(run.recordedAt.formatted(date: .omitted, time: .shortened))
                                .font(.caption)
                                .foregroundStyle(Theme.textTertiary)
                            Button {
                                withAnimation { model.delete(run) }
                            } label: {
                                Image(systemName: "trash")
                                    .font(.footnote)
                                    .foregroundStyle(Theme.textTertiary)
                                    .tappableArea(36)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Delete run")
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 6)
                    }
                }
                .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
            }
        }
    }
}
