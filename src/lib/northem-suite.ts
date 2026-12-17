import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Northem Suite: "Continue with Northem".
 *
 * The Northem portal (portal.northem.group) is where a studio keeps its
 * people, and it opens Screenplay Studio, Philia, Graphite and Cinderra with
 * one account. It signs a two-minute assertion of who is signing in and which
 * company they work in, bound to a state this browser was given; the same
 * protocol Cinderra uses for "Log in with Screenplay Studio", the other way
 * round. See SUITE.md in the NorthemFinal repo.
 *
 * Here that becomes:
 *   1. the person's account: linked once in northem_accounts; their existing
 *      account when the portal has confirmed they own its address, otherwise
 *      a new one;
 *   2. the studio's company, made on first use and owned by a company
 *      account, with the person's role following their portal role;
 *   3. an ordinary Screenplay Studio session.
 *
 * Server-only. Reads NORTHEM_SUITE_SECRET.
 */

export function portalUrl() {
  return (process.env.NORTHEM_PORTAL_URL || 'https://portal.northem.group').replace(/\/$/, '');
}

function secret() {
  return process.env.NORTHEM_SUITE_SECRET || '';
}

export function suiteConfigured() {
  return secret().length >= 32;
}

const sha256 = (v: string) => crypto.createHash('sha256').update(v).digest();
const safeEqual = (a: string, b: string) => crypto.timingSafeEqual(sha256(a), sha256(b));

export type NorthemRole = 'guest' | 'press' | 'cast' | 'crew' | 'producer' | 'admin' | 'owner';

export interface SuitePayload {
  sub: string;
  name?: string;
  email?: string;
  email_verified?: boolean;
  avatar_url?: string;
  state: string;
  exp: number;
  org?: { id: string; slug: string; name: string; role: NorthemRole; logo_url?: string; accent?: string };
}

export function verifyAssertion(token: string | null): SuitePayload | null {
  if (!suiteConfigured() || typeof token !== 'string' || token.length > 4096) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const key = crypto.createHmac('sha256', secret()).update('sps-sso-v1').digest();
  const expected = crypto.createHmac('sha256', key).update(body).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  let p: SuitePayload & { iss?: string; aud?: string };
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (p?.iss !== 'northem' || p?.aud !== 'sps') return null;
  if (typeof p.exp !== 'number' || p.exp * 1000 < Date.now()) return null;
  if (typeof p.sub !== 'string' || !p.sub) return null;
  return p;
}

/** Portal role -> company role here. */
export function companyRoleFor(role: NorthemRole): 'owner' | 'admin' | 'manager' | 'member' | 'viewer' {
  switch (role) {
    case 'owner': return 'owner';
    case 'admin': return 'admin';
    case 'producer': return 'manager';
    case 'crew': return 'member';
    default: return 'viewer';
  }
}

const cleanName = (n: unknown, fallback: string) => (typeof n === 'string' && n.trim() ? n.trim().slice(0, 120) : fallback);

/**
 * The Screenplay Studio account for a portal user or company account. Linked
 * by external id; an unlinked person with a confirmed address that already has
 * an account here gets that account, so their scripts come with them.
 */
export async function ensureAccount(
  admin: SupabaseClient,
  input: { externalId: string; name?: string; email?: string; emailVerified?: boolean; avatarUrl?: string; kind: 'person' | 'workspace' },
): Promise<{ userId: string; email: string }> {
  const { data: linked } = await admin.from('northem_accounts').select('user_id').eq('external_id', input.externalId).maybeSingle();
  if (linked) {
    // Returning member: stamp the link and read the address side by side.
    const [, { data: p }] = await Promise.all([
      admin.from('northem_accounts').update({ last_at: new Date().toISOString() }).eq('external_id', input.externalId),
      admin.from('profiles').select('email').eq('id', linked.user_id).maybeSingle(),
    ]);
    return { userId: linked.user_id as string, email: (p?.email as string) ?? '' };
  }

  const realEmail = input.kind === 'person' && input.emailVerified && typeof input.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)
    ? input.email.trim().toLowerCase() : null;

  let userId: string | null = null;
  let email = realEmail ?? `northem-${sha256(`northem:${input.externalId}`).toString('hex').slice(0, 32)}@suite.northem.group`;

  if (realEmail) {
    const { data: existing } = await admin.from('profiles').select('id, email').ilike('email', realEmail.replace(/[\\%_]/g, (c) => `\\${c}`)).limit(1).maybeSingle();
    // Only an account nobody else has linked yet (northem_accounts.user_id is unique).
    if (existing) {
      const { data: taken } = await admin.from('northem_accounts').select('external_id').eq('user_id', existing.id).maybeSingle();
      if (!taken) { userId = existing.id as string; email = existing.email as string; }
      else email = `northem-${sha256(`northem:${input.externalId}`).toString('hex').slice(0, 32)}@suite.northem.group`;
    }
  }

  if (!userId) {
    const name = cleanName(input.name, input.kind === 'workspace' ? 'Company account' : 'Northem member');
    const { data: made, error } = await admin.auth.admin.createUser({
      email,
      password: crypto.randomBytes(32).toString('base64url'),
      email_confirm: true,
      user_metadata: { full_name: name, partner: 'northem', partner_kind: input.kind, ...(input.avatarUrl && /^https:\/\//.test(input.avatarUrl) ? { avatar_url: input.avatarUrl } : {}) },
    });
    if (made?.user) userId = made.user.id;
    else {
      const { data: raced } = await admin.from('northem_accounts').select('user_id').eq('external_id', input.externalId).maybeSingle();
      if (raced) return { userId: raced.user_id as string, email };
      throw new Error(error?.message || 'could not create the account');
    }
  }

  const { error: linkError } = await admin.from('northem_accounts')
    .upsert({ external_id: input.externalId, user_id: userId, kind: input.kind }, { onConflict: 'external_id', ignoreDuplicates: true });
  if (linkError) throw new Error(`northem_accounts: ${linkError.message}`);
  const { data: final } = await admin.from('northem_accounts').select('user_id').eq('external_id', input.externalId).maybeSingle();
  return { userId: (final?.user_id as string) ?? userId, email };
}

export type NorthemOrg = NonNullable<SuitePayload['org']>;

/**
 * The studio's company here: the one linked to the portal org, or a new one
 * owned by a company account so it outlives whoever opened it first. With
 * `create` false, only an already linked company is returned.
 */
export async function ensureCompany(
  admin: SupabaseClient,
  org: Pick<NorthemOrg, 'id' | 'slug' | 'name'> & Partial<NorthemOrg>,
  create = true,
): Promise<{ id: string; name: string; slug: string; owner_id: string } | null> {
  if (!org || !/^[0-9a-f-]{36}$/i.test(org.id) || typeof org.name !== 'string') return null;
  const find = () => admin.from('companies').select('id, name, slug, owner_id').eq('northem_org_id', org.id).maybeSingle();
  let { data: company } = await find();
  if (!company && create) {
    const owner = await ensureAccount(admin, { externalId: `org:${org.id}`, name: org.name, kind: 'workspace' });
    const base = (org.slug || 'company').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40) || 'company';
    const { data: clash } = await admin.from('companies').select('id').eq('slug', base).maybeSingle();
    const slug = clash ? `${base}-${crypto.randomBytes(3).toString('hex')}` : base;
    const { data: made, error } = await admin.from('companies').insert({
      name: org.name.slice(0, 120), slug, owner_id: owner.userId,
      northem_org_id: org.id, northem_org_slug: org.slug,
      ...(org.logo_url && /^https:\/\//.test(org.logo_url) ? { logo_url: org.logo_url } : {}),
      ...(org.accent && /^#[0-9a-f]{6}$/i.test(org.accent) ? { brand_color: org.accent } : {}),
    }).select('id, name, slug, owner_id').single();
    if (error) ({ data: company } = await find()); else company = made;
    if (company && !error) {
      await admin.from('company_members').upsert({ company_id: company.id, user_id: owner.userId, role: 'owner' }, { onConflict: 'company_id,user_id' });
    }
  } else if (company && company.name !== org.name) {
    await admin.from('companies').update({ name: org.name.slice(0, 120) }).eq('id', company.id);
  }
  return (company as { id: string; name: string; slug: string; owner_id: string } | null) ?? null;
}

/**
 * Put `userId` in the company with the role for their portal role. The
 * company's owner keeps owner: a company that was linked to the portal
 * afterwards (see northem-team.ts) is often owned by a real person.
 */
export async function setCompanyRole(admin: SupabaseClient, company: { id: string; owner_id: string }, userId: string, role: NorthemRole) {
  const companyRole = userId === company.owner_id ? 'owner' : companyRoleFor(role);
  const { error } = await admin.from('company_members').upsert(
    { company_id: company.id, user_id: userId, role: companyRole },
    { onConflict: 'company_id,user_id' },
  );
  if (error) throw new Error(`company_members: ${error.message}`);
}

/** The studio's company here, made on first use; the person's membership follows the portal. */
export async function syncCompany(admin: SupabaseClient, payload: SuitePayload, userId: string): Promise<string | null> {
  const org = payload.org;
  if (!org) return null;
  try {
    const company = await ensureCompany(admin, org);
    if (!company) return null;
    await setCompanyRole(admin, company, userId, org.role);
    return company.id;
  } catch (err) {
    console.error('[northem-suite] company sync failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function mintSignInToken(admin: SupabaseClient, email: string) {
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) throw new Error(error?.message || 'could not mint a sign-in token');
  return tokenHash;
}

/**
 * The portal reading on someone's behalf.
 *
 * The Northem portal shows a person's scripts, schedules and records without
 * them pasting a personal token: for each call it signs a one-minute bearer
 * `nst_<body>.<sig>` for the person (sub = their portal id), keyed with the
 * same shared secret under a different label ("sps-api-v1"), so a sign-in
 * assertion can never be replayed as an API token or the other way round.
 *
 * It only works for someone who has opened Screenplay Studio from the portal
 * at least once (so northem_accounts links them), and it is read-only: the
 * MCP tools then run as that person and see exactly what they could see here.
 */
export const SUITE_API_PREFIX = 'nst_';

export function looksLikeSuiteApiToken(v: string) {
  return v.startsWith(SUITE_API_PREFIX) && v.length > 40 && v.length <= 2048 && v.includes('.');
}

export function verifySuiteApiToken(token: string): { sub: string; scope: 'read' } | null {
  if (!suiteConfigured() || !looksLikeSuiteApiToken(token)) return null;
  const [body, sig] = token.slice(SUITE_API_PREFIX.length).split('.');
  if (!body || !sig) return null;
  const key = crypto.createHmac('sha256', secret()).update('sps-api-v1').digest();
  const expected = crypto.createHmac('sha256', key).update(body).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  let p: { iss?: string; aud?: string; sub?: unknown; exp?: unknown; iat?: unknown };
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (p?.iss !== 'northem' || p?.aud !== 'sps-api') return null;
  const now = Date.now() / 1000;
  // One minute of life, and a little room for clock drift either way.
  if (typeof p.exp !== 'number' || p.exp < now || p.exp > now + 120) return null;
  if (typeof p.sub !== 'string' || !/^[0-9a-f-]{36}$/i.test(p.sub)) return null;
  return { sub: p.sub, scope: 'read' };
}

/**
 * Server-to-server calls from the portal that keep a company's team here in
 * step with its team on the portal (see northem-team.ts). The portal signs
 * the raw body: `X-Northem-Signature: t=<unix seconds>,v1=<sig>` with
 * sig = base64url(HMAC-SHA256(key, "<t>.<body>")) and key =
 * HMAC-SHA256(secret, "sps-team-v1"): a third label, so neither a sign-in
 * assertion nor a read token can pass as a team call. Five minutes of skew.
 */
export function verifyTeamSignature(rawBody: string, header: string | null): boolean {
  if (!suiteConfigured() || !header || rawBody.length > 512_000) return false;
  const m = /^t=(\d{9,11}),v1=([A-Za-z0-9_-]{20,100})$/.exec(header.trim());
  if (!m) return false;
  if (Math.abs(Date.now() / 1000 - Number(m[1])) > 300) return false;
  const key = crypto.createHmac('sha256', secret()).update('sps-team-v1').digest();
  return safeEqual(m[2], crypto.createHmac('sha256', key).update(`${m[1]}.${rawBody}`).digest('base64url'));
}
