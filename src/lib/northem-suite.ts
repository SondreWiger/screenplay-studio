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
    await admin.from('northem_accounts').update({ last_at: new Date().toISOString() }).eq('external_id', input.externalId);
    const { data: p } = await admin.from('profiles').select('email').eq('id', linked.user_id).maybeSingle();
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

/** The studio's company here, made on first use; the person's membership follows the portal. */
export async function syncCompany(admin: SupabaseClient, payload: SuitePayload, userId: string): Promise<string | null> {
  const org = payload.org;
  if (!org || !/^[0-9a-f-]{36}$/i.test(org.id) || typeof org.name !== 'string') return null;
  try {
    const find = () => admin.from('companies').select('id, name, slug').eq('northem_org_id', org.id).maybeSingle();
    let { data: company } = await find();
    if (!company) {
      const owner = await ensureAccount(admin, { externalId: `org:${org.id}`, name: org.name, kind: 'workspace' });
      const base = (org.slug || 'company').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40) || 'company';
      const { data: clash } = await admin.from('companies').select('id').eq('slug', base).maybeSingle();
      const slug = clash ? `${base}-${crypto.randomBytes(3).toString('hex')}` : base;
      const { data: made, error } = await admin.from('companies').insert({
        name: org.name.slice(0, 120), slug, owner_id: owner.userId,
        northem_org_id: org.id, northem_org_slug: org.slug,
        ...(org.logo_url && /^https:\/\//.test(org.logo_url) ? { logo_url: org.logo_url } : {}),
        ...(org.accent && /^#[0-9a-f]{6}$/i.test(org.accent) ? { brand_color: org.accent } : {}),
      }).select('id, name, slug').single();
      if (error) ({ data: company } = await find()); else company = made;
      if (company && !error) {
        await admin.from('company_members').upsert({ company_id: company.id, user_id: owner.userId, role: 'owner' }, { onConflict: 'company_id,user_id' });
      }
    } else if (company.name !== org.name) {
      await admin.from('companies').update({ name: org.name.slice(0, 120) }).eq('id', company.id);
    }
    if (!company) return null;
    await admin.from('company_members').upsert(
      { company_id: company.id, user_id: userId, role: companyRoleFor(org.role) },
      { onConflict: 'company_id,user_id' },
    );
    return company.id as string;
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
