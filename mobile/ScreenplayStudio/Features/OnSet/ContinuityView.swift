import SwiftUI
import PhotosUI
import UIKit

/// A continuity note: what something looked like at the end of a take, so the
/// next setup (or the pickup three weeks later) can match it.
struct ContinuityNote: Codable, Identifiable, Equatable {
    var id = UUID()
    var scene: String
    var category: ContinuityCategory
    var text: String
    var photoFiles: [String] = []
    var createdAt = Date()
}

enum ContinuityCategory: String, Codable, CaseIterable, Identifiable {
    case wardrobe, hairMakeup, props, set, action, other

    var id: String { rawValue }

    var label: String {
        switch self {
        case .wardrobe:   return "Wardrobe"
        case .hairMakeup: return "Hair & make-up"
        case .props:      return "Props"
        case .set:        return "Set"
        case .action:     return "Action"
        case .other:      return "Other"
        }
    }

    var symbol: String {
        switch self {
        case .wardrobe:   return "tshirt"
        case .hairMakeup: return "comb"
        case .props:      return "cup.and.saucer"
        case .set:        return "sofa"
        case .action:     return "figure.walk"
        case .other:      return "note.text"
        }
    }

    var tint: Color {
        switch self {
        case .wardrobe:   return Color(hex: 0xEC4899)
        case .hairMakeup: return Color(hex: 0xA855F7)
        case .props:      return Color(hex: 0xF59E0B)
        case .set:        return Color(hex: 0x14B8A6)
        case .action:     return Color(hex: 0x3B82F6)
        case .other:      return Color(hex: 0x94A3B8)
        }
    }
}

/// Notes and photos kept on this device, per project, in Application
/// Support (not the cache: these are production records).
@MainActor
final class ContinuityStore: ObservableObject {

    let projectID: String
    @Published private(set) var notes: [ContinuityNote] = []

    private let folder: URL

    init(projectID: String) {
        self.projectID = projectID
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        folder = base
            .appendingPathComponent("OnSet", isDirectory: true)
            .appendingPathComponent("continuity-\(projectID.replacingOccurrences(of: "/", with: "_"))", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if let data = try? Data(contentsOf: folder.appendingPathComponent("notes.json")) {
            let decoder = JSONDecoder()
            decoder.dateDecodingStrategy = .iso8601
            notes = (try? decoder.decode([ContinuityNote].self, from: data)) ?? []
        }
    }

    var scenes: [String] {
        var seen = Set<String>()
        return notes.map(\.scene).filter { seen.insert($0).inserted }
    }

    func photoURL(_ file: String) -> URL { folder.appendingPathComponent(file) }

    func image(_ file: String) -> UIImage? { UIImage(contentsOfFile: photoURL(file).path) }

    /// Saves a photo scaled to 2048pt on the long side, as JPEG.
    func storePhoto(_ image: UIImage) -> String? {
        let longest = max(image.size.width, image.size.height)
        let scale = longest > 2048 ? 2048 / longest : 1
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let resized = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        guard let data = resized.jpegData(compressionQuality: 0.82) else { return nil }
        let name = "\(UUID().uuidString).jpg"
        do {
            try data.write(to: photoURL(name), options: .atomic)
            return name
        } catch {
            return nil
        }
    }

    func upsert(_ note: ContinuityNote) {
        if let index = notes.firstIndex(where: { $0.id == note.id }) {
            let removed = Set(notes[index].photoFiles).subtracting(note.photoFiles)
            removed.forEach { try? FileManager.default.removeItem(at: photoURL($0)) }
            notes[index] = note
        } else {
            notes.insert(note, at: 0)
        }
        save()
    }

    func delete(_ note: ContinuityNote) {
        note.photoFiles.forEach { try? FileManager.default.removeItem(at: photoURL($0)) }
        notes.removeAll { $0.id == note.id }
        save()
    }

    private func save() {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        if let data = try? encoder.encode(notes) {
            try? data.write(to: folder.appendingPathComponent("notes.json"), options: .atomic)
        }
    }
}

struct ContinuityView: View {

    let projectTitle: String
    @StateObject private var store: ContinuityStore

    @State private var editing: ContinuityNote?
    @State private var sceneFilter: String?
    @State private var search = ""
    @AppStorage("ss.onset.continuityScene") private var lastScene = "1"

    init(projectID: String, projectTitle: String) {
        self.projectTitle = projectTitle
        _store = StateObject(wrappedValue: ContinuityStore(projectID: projectID))
    }

    private var filtered: [ContinuityNote] {
        store.notes.filter { note in
            (sceneFilter == nil || note.scene == sceneFilter)
                && (search.isEmpty || note.text.localizedCaseInsensitiveContains(search) || note.category.label.localizedCaseInsensitiveContains(search))
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                SearchField(text: $search, prompt: "Search notes")
                if !store.scenes.isEmpty { sceneChips }

                if filtered.isEmpty {
                    EmptyStateView(
                        symbol: "photo.on.rectangle.angled",
                        title: store.notes.isEmpty ? "No continuity notes yet" : "Nothing matches",
                        message: "Snap the wardrobe, the glass level, which hand the cigarette was in. Notes stay on this device, by scene.",
                        actionTitle: "New note"
                    ) {
                        editing = ContinuityNote(scene: sceneFilter ?? lastScene, category: .wardrobe, text: "")
                    }
                } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 300), spacing: 12, alignment: .top)], spacing: 12) {
                        ForEach(filtered) { note in
                            NoteCard(note: note, store: store) { editing = note }
                        }
                    }
                }
            }
            .screenPadding()
            .padding(.top, 12)
            .padding(.bottom, 40)
        }
        .background(Theme.background)
        .studioNavigationBar("Continuity", subtitle: projectTitle) {
            IconButton(symbol: "plus", label: "New note", style: .filled) {
                editing = ContinuityNote(scene: sceneFilter ?? lastScene, category: .wardrobe, text: "")
            }
        }
        .sheet(item: $editing) { note in
            ContinuityEditor(note: note, store: store) { saved in
                lastScene = saved.scene
            }
        }
    }

    private var sceneChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                chip("All", isOn: sceneFilter == nil) { sceneFilter = nil }
                ForEach(store.scenes, id: \.self) { scene in
                    chip("Sc \(scene)", isOn: sceneFilter == scene) { sceneFilter = scene }
                }
            }
        }
    }

    private func chip(_ title: String, isOn: Bool, action: @escaping () -> Void) -> some View {
        Button {
            Haptics.selectionChanged()
            action()
        } label: {
            Text(title)
                .font(Theme.mono(13, weight: .semibold))
                .foregroundStyle(isOn ? Theme.onAccent : Theme.textSecondary)
                .padding(.horizontal, 12)
                .frame(height: 34)
                .background(isOn ? Theme.accent : Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadiusTag, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadiusTag, style: .continuous).strokeBorder(isOn ? .clear : Theme.border))
        }
        .buttonStyle(.plain)
    }
}

private struct NoteCard: View {
    let note: ContinuityNote
    @ObservedObject var store: ContinuityStore
    let onOpen: () -> Void

    var body: some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 10) {
                if let first = note.photoFiles.first, let image = store.image(first) {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .frame(height: 170)
                        .frame(maxWidth: .infinity)
                        .clipped()
                        .clipShape(RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous))
                        .overlay(alignment: .bottomTrailing) {
                            if note.photoFiles.count > 1 {
                                Text("+\(note.photoFiles.count - 1)")
                                    .font(Theme.mono(12, weight: .bold))
                                    .foregroundStyle(.white)
                                    .padding(6)
                                    .background(.black.opacity(0.6), in: RoundedRectangle(cornerRadius: 4))
                                    .padding(6)
                            }
                        }
                }
                HStack(spacing: 6) {
                    Text("SC \(note.scene)")
                        .font(Theme.mono(12, weight: .bold))
                        .foregroundStyle(Theme.textPrimary)
                    Chip(text: note.category.label, symbol: note.category.symbol, tint: note.category.tint)
                    Spacer(minLength: 0)
                    Text(note.createdAt.formatted(date: .abbreviated, time: .shortened))
                        .font(.caption2)
                        .foregroundStyle(Theme.textTertiary)
                }
                if !note.text.isEmpty {
                    Text(note.text)
                        .font(.subheadline)
                        .foregroundStyle(Theme.textSecondary)
                        .lineLimit(4)
                        .multilineTextAlignment(.leading)
                }
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadius, style: .continuous).strokeBorder(Theme.border))
        }
        .buttonStyle(PressableStyle(scale: 0.98))
    }
}

/// Create or edit a note: scene, category, photos (camera or library), text.
private struct ContinuityEditor: View {

    @State var note: ContinuityNote
    @ObservedObject var store: ContinuityStore
    let onSave: (ContinuityNote) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var pickerItems: [PhotosPickerItem] = []
    @State private var isShowingCamera = false
    @State private var isConfirmingDelete = false

    init(note: ContinuityNote, store: ContinuityStore, onSave: @escaping (ContinuityNote) -> Void) {
        _note = State(initialValue: note)
        self.store = store
        self.onSave = onSave
    }

    private var isNew: Bool { !store.notes.contains { $0.id == note.id } }

    var body: some View {
        VStack(spacing: 0) {
            StudioTopBar(title: isNew ? "New note" : "Note", subtitle: "Scene \(note.scene)", accessory: nil, showsBack: false, onBack: nil) {
                StudioTextButton("Cancel", tint: Theme.textSecondary) { dismiss() }
                StudioTextButton("Save") {
                    store.upsert(note)
                    onSave(note)
                    Haptics.success()
                    dismiss()
                }
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    StudioField(label: "Scene", placeholder: "12A", text: $note.scene, keyboard: .numbersAndPunctuation, mono: true)

                    VStack(alignment: .leading, spacing: 8) {
                        StudioLabel("Category")
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 104), spacing: 8)], spacing: 8) {
                            ForEach(ContinuityCategory.allCases) { category in
                                let isOn = note.category == category
                                Button {
                                    Haptics.selectionChanged()
                                    note.category = category
                                } label: {
                                    HStack(spacing: 6) {
                                        Image(systemName: category.symbol).font(.caption.weight(.bold))
                                        Text(category.label).font(.footnote.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
                                    }
                                    .foregroundStyle(isOn ? Color.white : category.tint)
                                    .frame(maxWidth: .infinity, minHeight: 40)
                                    .background(isOn ? category.tint : category.tint.opacity(0.12), in: RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        StudioLabel("Photos")
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                                    photoButton(symbol: "camera.fill", title: "Camera") { isShowingCamera = true }
                                }
                                PhotosPicker(selection: $pickerItems, maxSelectionCount: 6, matching: .images) {
                                    photoLabel(symbol: "photo.on.rectangle", title: "Library")
                                }
                                ForEach(note.photoFiles, id: \.self) { file in
                                    if let image = store.image(file) {
                                        Image(uiImage: image)
                                            .resizable()
                                            .scaledToFill()
                                            .frame(width: 96, height: 96)
                                            .clipShape(RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous))
                                            .overlay(alignment: .topTrailing) {
                                                Button {
                                                    note.photoFiles.removeAll { $0 == file }
                                                } label: {
                                                    Image(systemName: "xmark.circle.fill")
                                                        .font(.title3)
                                                        .symbolRenderingMode(.palette)
                                                        .foregroundStyle(.white, .black.opacity(0.6))
                                                        .tappableArea(32)
                                                }
                                                .buttonStyle(.plain)
                                                .accessibilityLabel("Remove photo")
                                            }
                                    }
                                }
                            }
                        }
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        StudioLabel("Note")
                        TextEditor(text: $note.text)
                            .font(.body)
                            .foregroundStyle(Theme.textPrimary)
                            .scrollContentBackground(.hidden)
                            .frame(minHeight: 140)
                            .padding(8)
                            .background(Theme.elevated, in: RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous).strokeBorder(Theme.border))
                    }

                    if !isNew {
                        StudioButton(title: "Delete note", symbol: "trash", kind: .danger) {
                            isConfirmingDelete = true
                        }
                    }
                }
                .padding(16)
            }
        }
        .background(Theme.background)
        .onChange(of: pickerItems) { _, items in
            guard !items.isEmpty else { return }
            Task {
                for item in items {
                    if let data = try? await item.loadTransferable(type: Data.self),
                       let image = UIImage(data: data),
                       let file = store.storePhoto(image) {
                        note.photoFiles.append(file)
                    }
                }
                pickerItems = []
            }
        }
        .fullScreenCover(isPresented: $isShowingCamera) {
            CameraPicker { image in
                if let file = store.storePhoto(image) { note.photoFiles.append(file) }
            }
            .ignoresSafeArea()
        }
        .confirmationDialog("Delete this note and its photos?", isPresented: $isConfirmingDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                store.delete(note)
                dismiss()
            }
            Button("Cancel", role: .cancel) {}
        }
    }

    private func photoButton(symbol: String, title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { photoLabel(symbol: symbol, title: title) }
            .buttonStyle(.plain)
    }

    private func photoLabel(symbol: String, title: String) -> some View {
        VStack(spacing: 6) {
            Image(systemName: symbol).font(.title3.weight(.semibold))
            Text(title).font(.caption.weight(.semibold))
        }
        .foregroundStyle(Theme.accent)
        .frame(width: 96, height: 96)
        .background(Theme.accentSoft, in: RoundedRectangle(cornerRadius: Theme.cornerRadiusSmall, style: .continuous))
    }
}

/// The system camera, for one still.
struct CameraPicker: UIViewControllerRepresentable {
    let onCapture: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    @MainActor
    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let image = info[.originalImage] as? UIImage { parent.onCapture(image) }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            parent.dismiss()
        }
    }
}
