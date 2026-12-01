import type { SupabaseClient } from '@supabase/supabase-js';
import { ensureAccount, ensureCompany, setCompanyRole, type NorthemRole } from '@/lib/northem-suite';

/**
 * Northem teams, kept in step with the portal.
 *
 * Signing in through the portal already puts a person in their company here.
 * This is the other half: the portal calls POST /api/northem/team (signed,
 * see verifyTeamSignature) whenever its team changes, so that
 *
 *   - status: the portal can show which company here is the team's, who is in
 *     it, who in it is not on the portal yet, and which existing companies the
 *     admin asking could connect instead of starting a new one;
 *   - link: an existing company (a team that was here before the portal, like
 *     Northem's own) becomes the org's company, keeping its projects;
 *   - sync: everyone on the portal team is in the company with the role the
 *     portal gives them, and people taken off the portal team are taken out
 *     of the company and its projects.
 *
 * Only accounts linked to the portal (northem_accounts) are ever removed, and
 * never the company's owner, so people added here by hand stay put.
 */

const UUID = /^[0-9a-f-]{36}$/i;
const ROLES: NorthemRole[] = ['guest', 'press', 'cast', 'crew', 'producer', 'admin', 'owner'];

export interface TeamOrg { id: string; slug: string; name: string; logo_url?: string; accent?: string }
export interface TeamMember { sub: string; role: NorthemRole; name?: string; email?: string; email_verified?: boolean; avatar_url?: string }
export interface TeamRequest {
  action: 'status' | 'link' | 'sync';
  org: TeamOrg;
  /** The portal admin asking, for status candidates and link. */
  actor?: { sub: string; email?: string; email_verified?: boolean; name?: string };
  workspace_id?: string;
  /** sync: make the company when the org has none yet. */
  create?: boolean;
  members?: TeamMember[];
}

export class TeamError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

/** Shape-check the portal's request. The signature already proved who sent it. */
export function parseTeamRequest(raw: unknown): TeamRequest {
  const r = raw as Partial<TeamRequest> | null;
  if (!r || !['status', 'link', 'sync'].includes(String(r.action))) throw new TeamError('Unknown action');
  const org = r.org;
  if (!org || typeof org.id !== 'string' || !UUID.test(org.id) || typeof org.name !== 'string' || typeof org.slug !== 'string') throw new TeamError('Missing org');
  const members = Array.isArray(r.members)
    ? r.members.filter((m) => m && typeof m.sub === 'string' && UUID.test(m.sub) && ROLES.includes(m.role)).slice(0, 2000)
    : undefined;
  if (r.action === 'sync' && !members) throw new TeamError('sync needs members');
  const actor = r.actor && typeof r.actor.sub === 'string' && UUID.test(r.actor.sub) ? r.actor : undefined;
  if (r.action === 'link' && (!actor || typeof r.workspace_id !== 'string' || !UUID.test(r.workspace_id))) throw new TeamError('link needs actor and workspace_id');
  return { action: r.action as TeamRequest['action'], org, actor, workspace_id: r.workspace_id, create: Boolean(r.create), members };
}

/** Accounts here that are this portal user: their linked one, or an unlinked one with their confirmed address. */
async function accountsOf(admin: SupabaseClient, actor: NonNullable<TeamRequest['actor']>): Promise<string[]> {
  const { data: linked } = await admin.from('northem_accounts').select('user_id').eq('external_id', actor.sub).maybeSingle();
  if (linked) return [linked.user_id as string];
  if (!actor.email_verified || typeof actor.email !== 'string') return [];
  const { data: byEmail } = await admin.from('profiles').select('id').ilike('email', actor.email.trim().replace(/[\\%_]/g, (c) => `\\${c}`)).limit(1).maybeSingle();
  if (!byEmail) return [];
  const { data: taken } = await admin.from('northem_accounts').select('external_id').eq('user_id', byEmail.id).maybeSingle();
  return taken ? [] : [byEmail.id as string];
}

/** user_id -> portal id, for accounts linked to portal people. */
async function portalIds(admin: SupabaseClient, userIds: string[]): Promise<Map<string, string>> {
  if (!userIds.length) return new Map();
  const { data } = await admin.from('northem_accounts').select('user_id, external_id, kind').in('user_id', userIds);
  return new Map(((data ?? []) as { user_id: string; external_id: string; kind: string }[]).filter((r) => r.kind === 'person').map((r) => [r.user_id, r.external_id]));
}

async function people(admin: SupabaseClient, companyId: string) {
  const { data: rows } = await admin.from('company_members').select('user_id, role').eq('company_id', companyId).limit(1000);
  const members = (rows ?? []) as { user_id: string; role: string }[];
  const ids = members.map((m) => m.user_id);
  const [{ data: profiles }, linked, { data: accounts }] = await Promise.all([
    ids.length ? admin.from('profiles').select('id, display_name, email').in('id', ids) : Promise.resolve({ data: [] }),
    portalIds(admin, ids),
    ids.length ? admin.from('northem_accounts').select('user_id, kind').in('user_id', ids) : Promise.resolve({ data: [] }),
  ]);
  const byId = new Map(((profiles ?? []) as { id: string; display_name: string | null; email: string | null }[]).map((p) => [p.id, p]));
  const companyAccounts = new Set(((accounts ?? []) as { user_id: string; kind: string }[]).filter((a) => a.kind === 'workspace').map((a) => a.user_id));
  return members
    .filter((m) => !companyAccounts.has(m.user_id))
    .map((m) => {
      const p = byId.get(m.user_id);
      const email = p?.email && !p.email.endsWith('@suite.northem.group') ? p.email : undefined;
      return { name: p?.display_name || email || 'Member', email, role: m.role, portal_id: linked.get(m.user_id) ?? null };
    });
}

function shape(company: { id: string; name: string }, base: string) {
  return { id: company.id, name: company.name, url: `${base}/company` };
}

export async function handleTeam(admin: SupabaseClient, req: TeamRequest, base: string) {
  const linkedCompany = await ensureCompany(admin, req.org, false);

  if (req.action === 'status') {
    let candidates: { id: string; name: string; members: number }[] = [];
    if (!linkedCompany && req.actor) {
      const mine = await accountsOf(admin, req.actor);
      if (mine.length) {
        const { data: own } = await admin.from('company_members').select('company_id').in('user_id', mine).in('role', ['owner', 'admin']);
        const ids = Array.from(new Set(((own ?? []) as { company_id: string }[]).map((r) => r.company_id)));
        if (ids.length) {
          const { data: cs } = await admin.from('companies').select('id, name').in('id', ids).is('northem_org_id', null);
          candidates = await Promise.all(((cs ?? []) as { id: string; name: string }[]).map(async (c) => {
            const { count } = await admin.from('company_members').select('id', { count: 'exact', head: true }).eq('company_id', c.id);
            return { id: c.id, name: c.name, members: count ?? 0 };
          }));
        }
      }
    }
    return {
      workspace: linkedCompany ? shape(linkedCompany, base) : null,
      people: linkedCompany ? await people(admin, linkedCompany.id) : [],
      candidates,
    };
  }

  if (req.action === 'link') {
    if (linkedCompany) throw new TeamError(`${req.org.name} is already connected to "${linkedCompany.name}".`, 409);
    const mine = await accountsOf(admin, req.actor!);
    const { data: membership } = mine.length
      ? await admin.from('company_members').select('role').eq('company_id', req.workspace_id!).in('user_id', mine).in('role', ['owner', 'admin']).limit(1).maybeSingle()
      : { data: null };
    if (!membership) throw new TeamError('Only an owner or admin of that company can connect it.', 403);
    const { data: updated, error } = await admin.from('companies')
      .update({ northem_org_id: req.org.id, northem_org_slug: req.org.slug })
      .eq('id', req.workspace_id!).is('northem_org_id', null)
      .select('id, name, slug, owner_id').maybeSingle();
    if (error || !updated) throw new TeamError(error?.message.includes('northem_org_slug') ? 'Another company here already uses that portal address.' : 'That company is already connected to another team.', 409);
    // The admin's own account here becomes their portal account, so they keep their scripts.
    await ensureAccount(admin, { externalId: req.actor!.sub, name: req.actor!.name, email: req.actor!.email, emailVerified: req.actor!.email_verified, kind: 'person' });
    return { workspace: shape(updated, base), people: await people(admin, updated.id) };
  }

  // sync
  const company = linkedCompany ?? (req.create ? await ensureCompany(admin, req.org, true) : null);
  if (!company) return { workspace: null, added: 0, updated: 0, removed: 0 };
  const before = new Set(((await admin.from('company_members').select('user_id').eq('company_id', company.id)).data ?? []).map((r) => (r as { user_id: string }).user_id));
  let added = 0;
  let updated = 0;
  const keep = new Set<string>();
  for (const m of req.members!) {
    try {
      const account = await ensureAccount(admin, { externalId: m.sub, name: m.name, email: m.email, emailVerified: m.email_verified, avatarUrl: m.avatar_url, kind: 'person' });
      keep.add(account.userId);
      await setCompanyRole(admin, company, account.userId, m.role);
      if (before.has(account.userId)) updated += 1; else added += 1;
    } catch (err) {
      console.error('[northem-team] could not sync a member:', err instanceof Error ? err.message : err);
    }
  }

  // Portal people who are no longer on the portal team.
  const linked = await portalIds(admin, Array.from(before));
  const gone = Array.from(linked.keys()).filter((uid) => !keep.has(uid) && uid !== company.owner_id);
  if (gone.length) {
    await admin.from('company_members').delete().eq('company_id', company.id).in('user_id', gone);
    // Company members are added to every company project, so take them off those too.
    const { data: projects } = await admin.from('projects').select('id, created_by').eq('company_id', company.id);
    for (const p of (projects ?? []) as { id: string; created_by: string }[]) {
      const off = gone.filter((uid) => uid !== p.created_by);
      if (off.length) await admin.from('project_members').delete().eq('project_id', p.id).in('user_id', off);
    }
  }
  return { workspace: shape(company, base), added, updated, removed: gone.length };
}
