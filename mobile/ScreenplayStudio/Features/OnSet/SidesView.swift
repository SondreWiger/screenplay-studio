import SwiftUI
import PDFKit

/// Sides the production sent: the pages a shoot day needs, other scenes
/// struck through. Each PDF is kept on the device once opened, so it still
/// opens in a basement with no signal.
struct SidesIssue: Codable, Identifiable, Hashable {
    let id: String
    let label: String
    let shootDate: String?
    let sceneNumbers: [String]
    let pageLabels: [String]
    let notes: String?

    enum CodingKeys: String, CodingKey {
        case id, label, notes
        case shootDate = "shoot_date"
        case sceneNumbers = "scene_numbers"
        case pageLabels = "page_labels"
    }

    var isToday: Bool { shootDate == SidesStore.dayString(Date()) }

    var dateText: String {
        guard let shootDate, let d = SidesStore.dayFormatter.date(from: shootDate) else { return "Date TBC" }
        return d.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated))
    }
}

enum SidesStore {
    static let dayFormatter: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    static func dayString(_ d: Date) -> String { dayFormatter.string(from: d) }

    private static var folder: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Sides", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    static func file(for id: String) -> URL { folder.appendingPathComponent("\(id.replacingOccurrences(of: "/", with: "_")).pdf") }

    static func list(projectID: String) async throws -> [SidesIssue] {
        let query = PostgrestQuery("sides_issues").select("id,label,shoot_date,scene_numbers,page_labels,notes")
            .eq("project_id", projectID).order("created_at", ascending: false).limit(50)
        let rows: [SidesIssue] = try await Supabase.shared.execute(query)
        await LocalCache.shared.save(rows, for: "sides-\(projectID)")
        return rows
    }

    static func cached(projectID: String) async -> [SidesIssue] {
        await LocalCache.shared.load([SidesIssue].self, for: "sides-\(projectID)") ?? []
    }

    /// Fresh pages from the server, falling back to the copy on the device.
    static func pdf(for id: String) async throws -> URL {
        let local = file(for: id)
        do {
            var req = URLRequest(url: AppLinks.website.appendingPathComponent("api/sides/\(id)"))
            req.timeoutInterval = 30
            req.setValue("Bearer \(try await Supabase.shared.validAccessToken())", forHTTPHeaderField: "Authorization")
            let (data, response) = try await URLSession.shared.data(for: req)
            guard (response as? HTTPURLResponse)?.statusCode == 200, data.starts(with: Array("%PDF".utf8)) else {
                struct Failure: Decodable { let error: String? }
                throw SupabaseError.http(status: (response as? HTTPURLResponse)?.statusCode ?? 0,
                                         message: (try? JSONDecoder().decode(Failure.self, from: data))?.error ?? "")
            }
            try data.write(to: local, options: .atomic)
            return local
        } catch {
            if FileManager.default.fileExists(atPath: local.path) { return local }
            throw error
        }
    }
}

struct SidesView: View {
    let projectID: String
    @State private var issues: [SidesIssue] = []
    @State private var loading = true
    @State private var error: String?

    var body: some View {
        List {
            if let error {
                Text(error).font(.footnote).foregroundStyle(Theme.textSecondary)
            }
            ForEach(issues) { issue in
                NavigationLink(value: issue) {
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            if issue.isToday {
                                Text("TODAY").font(.caption2.weight(.bold)).foregroundStyle(Theme.accent)
                            }
                            Text(issue.label).font(.body.weight(.medium)).foregroundStyle(Theme.textPrimary)
                        }
                        Text("\(issue.dateText) · Sc. \(issue.sceneNumbers.joined(separator: ", ")) · pp. \(issue.pageLabels.joined(separator: ", "))")
                            .font(.footnote.monospaced()).foregroundStyle(Theme.textSecondary).lineLimit(2)
                    }
                    .padding(.vertical, 2)
                }
            }
        }
        .overlay {
            if !loading && issues.isEmpty {
                EmptyStateView(symbol: "doc.on.doc", title: "No sides yet",
                               message: "When the production sends sides for a shoot day, they appear here.")
            } else if loading && issues.isEmpty {
                ProgressView()
            }
        }
        .navigationTitle("Sides")
        .navigationDestination(for: SidesIssue.self) { SidesPDFView(issue: $0) }
        .refreshable { await load() }
        .task {
            issues = await SidesStore.cached(projectID: projectID)
            await load()
        }
    }

    private func load() async {
        do {
            let rows = try await SidesStore.list(projectID: projectID)
            // Today's first, then newest.
            issues = rows.filter(\.isToday) + rows.filter { !$0.isToday }
            error = nil
        } catch {
            if issues.isEmpty { self.error = (error as? SupabaseError)?.errorDescription ?? error.localizedDescription }
        }
        loading = false
    }
}

struct SidesPDFView: View {
    let issue: SidesIssue
    @State private var url: URL?
    @State private var error: String?

    var body: some View {
        Group {
            if let url {
                PDFKitView(url: url)
            } else if let error {
                EmptyStateView(symbol: "wifi.slash", title: "Can't open these sides", message: error)
            } else {
                ProgressView()
            }
        }
        .navigationTitle(issue.label)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let url { ShareLink(item: url) }
        }
        .task {
            do { url = try await SidesStore.pdf(for: issue.id) }
            catch { self.error = (error as? SupabaseError)?.errorDescription ?? error.localizedDescription }
        }
    }
}

struct PDFKitView: UIViewRepresentable {
    let url: URL

    func makeUIView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.displayMode = .singlePageContinuous
        view.backgroundColor = .black
        view.document = PDFDocument(url: url)
        return view
    }

    func updateUIView(_ view: PDFView, context: Context) {
        if view.document?.documentURL != url { view.document = PDFDocument(url: url) }
    }
}
