import Foundation

/// Works out whether the signed-in user is on the Northem team, which turns
/// on the Northem Productions theme (Settings → Appearance → Automatic).
///
/// The canonical marker is `companies.northem_org_slug = 'northem'` — set
/// when a Screenplay Studio company is linked to the Northem org on the
/// Northem portal. Until that column exists everywhere, a company whose slug
/// or name starts with "northem" counts too. Read-only: nothing here writes.
enum TeamService {

    private struct Membership: Decodable {
        let company: Company?
    }

    private struct Company: Decodable {
        let slug: String?
        let name: String?
        let northemOrgSlug: String?

        enum CodingKeys: String, CodingKey {
            case slug, name
            case northemOrgSlug = "northem_org_slug"
        }

        var isNorthem: Bool {
            if let linked = northemOrgSlug?.lowercased(), !linked.isEmpty {
                return linked == "northem"
            }
            let slug = (slug ?? "").lowercased()
            let name = (name ?? "").lowercased()
            return slug.hasPrefix("northem") || name.hasPrefix("northem")
        }
    }

    /// `nil` when it couldn't be checked (offline, signed out): keep whatever
    /// was cached rather than flipping the theme.
    static func isNorthemMember(userID: String) async -> Bool? {
        // `companies(*)` so the request works whether or not
        // `northem_org_slug` has been added yet.
        let query = PostgrestQuery("company_members")
            .select("company:companies(*)")
            .eq("user_id", userID)
        do {
            let rows: [Membership] = try await Supabase.shared.execute(query)
            return rows.contains { $0.company?.isNorthem == true }
        } catch {
            return nil
        }
    }

    /// Refreshes the cached flag in settings.
    @MainActor
    static func refresh(userID: String?) async {
        guard let userID else {
            AppSettings.shared.setNorthemTeam(false)
            return
        }
        if let member = await isNorthemMember(userID: userID) {
            AppSettings.shared.setNorthemTeam(member)
        }
    }
}
