// Server only: reads GOOGLE_PLAY_SERVICE_ACCOUNT.
import { createSign } from 'node:crypto';
import { StoreVerifyError, type StoreGrant } from './apple';

/**
 * Google Play purchases. The app only sends a purchase token; we ask Google
 * what it is (purchases.subscriptionsv2.get) with a service account, so the
 * answer comes from Google and never from the device.
 */

export function playPackage(): string {
  return process.env.GOOGLE_PLAY_PACKAGE || 'no.northem.screenplaystudio';
}

export function playProductIds(): string[] {
  return (process.env.GOOGLE_PLAY_PRO_PRODUCT_IDS || 'pro').split(',').map((s) => s.trim()).filter(Boolean);
}

interface ServiceAccount { client_email: string; private_key: string; token_uri?: string }

function serviceAccount(): ServiceAccount {
  const raw = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT;
  if (!raw) throw new StoreVerifyError('Google Play is not configured');
  try {
    const json = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    return JSON.parse(json) as ServiceAccount;
  } catch { throw new StoreVerifyError('GOOGLE_PLAY_SERVICE_ACCOUNT is not valid JSON'); }
}

let cached: { token: string; until: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const sa = serviceAccount();
  const aud = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud, iat: now, exp: now + 3600,
  })}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const res = await fetch(aud, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  if (!res.ok) throw new Error(`Google token request failed (${res.status})`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: j.access_token, until: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

/** The fields of SubscriptionPurchaseV2 we use. */
export interface PlaySubscription {
  subscriptionState?: string;
  acknowledgementState?: string;
  testPurchase?: object;
  linkedPurchaseToken?: string;
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  lineItems?: { productId: string; expiryTime?: string; autoRenewingPlan?: { autoRenewEnabled?: boolean } }[];
}

const BASE = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

export async function getPlaySubscription(token: string): Promise<PlaySubscription> {
  const res = await fetch(`${BASE}/${encodeURIComponent(playPackage())}/purchases/subscriptionsv2/tokens/${encodeURIComponent(token)}`, {
    headers: { Authorization: `Bearer ${await accessToken()}` },
  });
  if (res.status === 404 || res.status === 410 || res.status === 400) throw new StoreVerifyError('Google Play does not know this purchase');
  if (!res.ok) throw new Error(`Google Play lookup failed (${res.status})`);
  return (await res.json()) as PlaySubscription;
}

/** Unacknowledged purchases are refunded by Google after three days. */
export async function acknowledgePlay(productId: string, token: string): Promise<void> {
  const url = `${BASE}/${encodeURIComponent(playPackage())}/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(token)}:acknowledge`;
  const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' }, body: '{}' });
  if (!res.ok && res.status !== 409) throw new Error(`Google Play acknowledge failed (${res.status})`);
}

// Access continues through grace period and after cancelling, until expiry.
const LIVE = new Set(['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_CANCELED']);

/** What Google's answer means for Pro. */
export function playGrant(token: string, s: PlaySubscription, now = new Date()): StoreGrant & { needsAck: boolean } {
  const item = (s.lineItems ?? []).find((l) => playProductIds().includes(l.productId));
  if (!item) throw new StoreVerifyError('Not a Pro product');
  const periodEnd = item.expiryTime ? new Date(item.expiryTime) : new Date(0);
  const state = s.subscriptionState ?? '';
  return {
    transaction: token,
    product: item.productId,
    periodEnd,
    active: LIVE.has(state) && periodEnd > now,
    environment: s.testPurchase ? 'Sandbox' : 'Production',
    accountId: s.externalAccountIdentifiers?.obfuscatedExternalAccountId?.toLowerCase() ?? null,
    metadata: { state, will_renew: item.autoRenewingPlan?.autoRenewEnabled ?? false, ...(s.linkedPurchaseToken ? { replaces: s.linkedPurchaseToken } : {}) },
    needsAck: s.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING',
  };
}
