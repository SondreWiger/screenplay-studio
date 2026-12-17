import SwiftUI
import StoreKit

/// Pro: the production layer. Writing is free on every device; Pro is what a
/// production office needs (lock, coloured revisions, sides, watermarks).
/// One Pro covers the web, the desktop apps, iPhone, iPad and Android.
struct ProView: View {

    @EnvironmentObject private var auth: AuthStore
    @ObservedObject private var store = ProStore.shared
    @Environment(\.openURL) private var openURL

    private let unlocks: [(String, String)] = [
        ("Production lock", "Freeze scene numbers and pages. New scenes become 12A, new pages 34A."),
        ("Coloured revisions", "Blue, Pink, Yellow and on, with asterisks and only the changed pages printed."),
        ("Sides to the crew", "Send a shoot day’s pages to every phone on the production."),
        ("Watermarks", "Stamp every exported copy: CONFIDENTIAL, or your own words."),
    ]

    var body: some View {
        List {
            Section {
                StudioHeader(title: "Pro", eyebrow: store.isPro ? "Active" : "For productions",
                             subtitle: "Writing is free on every device. Pro is the production layer.")
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
            }

            Section {
                ForEach(Array(unlocks.enumerated()), id: \.offset) { index, item in
                    HStack(alignment: .firstTextBaseline, spacing: 14) {
                        Text(String(format: "%02d", index + 1))
                            .font(.system(.title3, design: .monospaced).weight(.bold))
                            .foregroundStyle(Theme.accent)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(item.0).font(.body.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                            Text(item.1).font(.subheadline).foregroundStyle(Theme.textSecondary)
                        }
                    }
                    .padding(.vertical, 4)
                    .listRowBackground(Theme.card)
                    .accessibilityElement(children: .combine)
                }
            } header: {
                SettingsSectionHeader("What Pro adds")
            }

            if store.isPro {
                activeSection
            } else {
                buySection
            }

            Section {
                Button("Restore purchases") { Task { await store.restore() } }
                    .disabled(store.isWorking)
                    .listRowBackground(Theme.card)
            } footer: {
                Text("One Pro works everywhere you sign in: web, Mac, Windows, Linux, iPhone, iPad and Android. Subscriptions renew automatically until you cancel in your App Store account settings.")
                    .font(.caption)
                    .foregroundStyle(Theme.textTertiary)
            }
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .navigationTitle("Pro")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            await store.refreshStatus()
            await store.loadProducts()
        }
        .alert("Pro", isPresented: Binding(get: { store.message != nil }, set: { if !$0 { store.message = nil } }),
               actions: { Button("OK", role: .cancel) { store.message = nil } },
               message: { Text(store.message ?? "") })
    }

    private var activeSection: some View {
        Section {
            SettingsRow(symbol: "checkmark.seal.fill", tint: Theme.accent, title: "Pro is on") {
                if let until = store.status?.until, let date = ISO8601DateFormatter.lenient(until) {
                    Text((store.status?.renews ?? false ? "Renews " : "Until ") + date.formatted(date: .abbreviated, time: .omitted))
                }
            }
            .listRowBackground(Theme.card)
            if let manage = store.status?.manageUrl, let url = URL(string: manage) {
                Button(store.status?.source == "app_store" ? "Manage in the App Store" : "Manage on the web") { openURL(url) }
                    .listRowBackground(Theme.card)
            }
        } header: {
            SettingsSectionHeader("Your plan")
        }
    }

    private var buySection: some View {
        Section {
            if store.products.isEmpty {
                HStack { Spacer(); ProgressView(); Spacer() }
                    .listRowBackground(Theme.card)
            }
            ForEach(store.products, id: \.id) { product in
                Button {
                    Task { await store.purchase(product, accountID: auth.userID) }
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(product.displayName)
                            if let period = product.subscription?.subscriptionPeriod {
                                Text(period.unit == .year ? "Billed yearly" : "Billed monthly")
                                    .font(.caption)
                                    .foregroundStyle(Theme.onAccent.opacity(0.8))
                            }
                        }
                        Spacer()
                        Text(product.displayPrice).monospacedDigit()
                    }
                    .padding(.horizontal, 16)
                }
                .buttonStyle(PrimaryButtonStyle(isLoading: store.isWorking))
                .disabled(store.isWorking)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
            }
        } header: {
            SettingsSectionHeader("Get Pro")
        }
    }
}

private extension ISO8601DateFormatter {
    /// Postgres timestamps come with or without fractional seconds.
    static func lenient(_ s: String) -> Date? {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: s) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: s)
    }
}
