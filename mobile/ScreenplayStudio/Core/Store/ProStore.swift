import Foundation
import StoreKit

/// One Pro, every device (rule 5 of 4.0).
///
/// The App Store sells Pro, but the server decides who has it: every verified
/// transaction is sent to `/api/store/apple`, which checks Apple's signature
/// and writes it to the account. Pro bought on the web shows up here too,
/// because the app always asks `/api/pro/status` rather than its own receipts.
///
/// Purchases carry the account id as `appAccountToken`, so a purchase made in
/// one Screenplay Studio account can't unlock another.
@MainActor
final class ProStore: ObservableObject {

    static let shared = ProStore()

    static let productIDs = [
        "no.northem.screenplaystudio.pro.monthly",
        "no.northem.screenplaystudio.pro.yearly",
    ]

    struct Status: Decodable, Equatable {
        let pro: Bool
        let until: String?
        let renews: Bool?
        let source: String?
        let manageUrl: String?
    }

    @Published private(set) var products: [Product] = []
    @Published private(set) var status: Status?
    @Published private(set) var isWorking = false
    @Published var message: String?

    var isPro: Bool { status?.pro ?? false }

    private var updates: Task<Void, Never>?

    /// Call once at launch: renewals, Ask to Buy approvals and purchases made
    /// on another device arrive here, even when the Pro screen isn't open.
    func start() {
        guard updates == nil else { return }
        updates = Task { [weak self] in
            for await result in Transaction.updates {
                await self?.handle(result)
            }
        }
    }

    func loadProducts() async {
        guard products.isEmpty else { return }
        do {
            products = try await Product.products(for: Self.productIDs).sorted { $0.price < $1.price }
        } catch {
            message = "The App Store didn’t answer. Try again in a moment."
        }
    }

    func refreshStatus() async {
        guard let request = try? await request(path: "api/pro/status", method: "GET") else { return }
        guard let reply = try? await URLSession.shared.data(for: request),
              (reply.1 as? HTTPURLResponse)?.statusCode == 200 else { return }
        status = try? JSONDecoder().decode(Status.self, from: reply.0)
    }

    func purchase(_ product: Product, accountID: String?) async {
        guard !isWorking else { return }
        guard let accountID, let token = UUID(uuidString: accountID) else {
            message = "Sign in first, so Pro is attached to your account."
            return
        }
        isWorking = true
        defer { isWorking = false }
        do {
            switch try await product.purchase(options: [.appAccountToken(token)]) {
            case .success(let result):
                await handle(result)
            case .pending:
                message = "Waiting for approval. Pro turns on as soon as it’s approved."
            case .userCancelled:
                break
            @unknown default:
                break
            }
        } catch {
            message = "The purchase didn’t go through. You haven’t been charged."
        }
    }

    /// Restore: ask the App Store for this Apple ID's purchases and send each one.
    func restore() async {
        guard !isWorking else { return }
        isWorking = true
        defer { isWorking = false }
        try? await AppStore.sync()
        var sent = 0
        for await result in Transaction.currentEntitlements {
            if case .verified(let t) = result, Self.productIDs.contains(t.productID) {
                await send(result.jwsRepresentation)
                sent += 1
            }
        }
        await refreshStatus()
        if sent == 0 && !isPro { message = "No Pro purchase found for this Apple ID." }
    }

    // MARK: - Private

    private func handle(_ result: VerificationResult<Transaction>) async {
        // StoreKit's local check first; the server checks Apple's signature again.
        guard case .verified(let transaction) = result else {
            message = "The App Store couldn’t confirm that purchase."
            return
        }
        if Self.productIDs.contains(transaction.productID) {
            let ok = await send(result.jwsRepresentation)
            // Unfinished transactions are delivered again, so a failed send retries next launch.
            guard ok else { return }
        }
        await transaction.finish()
        await refreshStatus()
    }

    @discardableResult
    private func send(_ jws: String) async -> Bool {
        guard var request = try? await request(path: "api/store/apple", method: "POST") else { return false }
        request.httpBody = try? JSONSerialization.data(withJSONObject: ["signedTransaction": jws])
        guard let reply = try? await URLSession.shared.data(for: request) else {
            message = "Couldn’t reach Screenplay Studio. Pro will turn on when you’re back online."
            return false
        }
        let (data, response) = reply
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        if code == 200 { return true }
        let error = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
        message = error ?? "Couldn’t confirm the purchase (error \(code)). Try Restore."
        // 400/403 will never succeed: finish it so it isn't retried forever.
        return code == 400 || code == 403
    }

    private func request(path: String, method: String) async throws -> URLRequest {
        let token = try await Supabase.shared.validAccessToken()
        var request = URLRequest(url: AuthStore.webBaseURL.appendingPathComponent(path))
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.timeoutInterval = 30
        return request
    }
}
