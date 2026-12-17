// Server only: verifies App Store signatures.
import { X509Certificate, verify as verifySig } from 'node:crypto';

/**
 * App Store purchases (StoreKit 2) arrive as JWS: the transaction the app got
 * from Apple, and the server notifications Apple sends us. Both are signed by
 * a leaf certificate that chains to Apple Root CA - G3. We check that chain
 * ourselves, so nothing an app sends can grant Pro unless Apple signed it.
 */

/** SHA-256 of Apple Root CA - G3, as listed at support.apple.com/126047. */
export const APPLE_ROOT_G3 = '63:34:3A:BF:B8:9A:6A:03:EB:B5:7E:9B:3F:5F:A7:BE:7C:4F:5C:75:6F:30:17:B3:A8:C4:88:C3:65:3E:91:79';

// Marker extensions Apple puts on the signing certificates (DER of the OIDs).
const OID_LEAF = Buffer.from('060a2a864886f76364060b01', 'hex'); // 1.2.840.113635.100.6.11.1
const OID_INTERMEDIATE = Buffer.from('060a2a864886f76364060201', 'hex'); // 1.2.840.113635.100.6.2.1

export class StoreVerifyError extends Error {}

const b64url = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

export interface VerifyOptions {
  /** Trusted root fingerprints. Tests pass their own. */
  roots?: string[];
  now?: Date;
}

export function verifyAppleJws<T = Record<string, unknown>>(jws: string, opts: VerifyOptions = {}): T {
  const parts = typeof jws === 'string' ? jws.split('.') : [];
  if (parts.length !== 3) throw new StoreVerifyError('Not a signed App Store payload');
  let header: { alg?: string; x5c?: string[] };
  let payload: T & { signedDate?: number };
  try {
    header = JSON.parse(b64url(parts[0]).toString('utf8'));
    payload = JSON.parse(b64url(parts[1]).toString('utf8'));
  } catch { throw new StoreVerifyError('Unreadable App Store payload'); }
  if (header.alg !== 'ES256') throw new StoreVerifyError('Unexpected signature algorithm');
  if (!Array.isArray(header.x5c) || header.x5c.length !== 3) throw new StoreVerifyError('Missing certificate chain');

  let leaf: X509Certificate, mid: X509Certificate, root: X509Certificate;
  try {
    [leaf, mid, root] = header.x5c.map((c) => new X509Certificate(Buffer.from(c, 'base64')));
  } catch { throw new StoreVerifyError('Unreadable certificate chain'); }

  const roots = (opts.roots ?? [APPLE_ROOT_G3]).map((f) => f.toUpperCase());
  if (!roots.includes(root.fingerprint256.toUpperCase())) throw new StoreVerifyError('Not signed by Apple');
  if (!mid.checkIssued(root) || !mid.verify(root.publicKey)) throw new StoreVerifyError('Broken certificate chain');
  if (!leaf.checkIssued(mid) || !leaf.verify(mid.publicKey)) throw new StoreVerifyError('Broken certificate chain');
  if (!leaf.raw.includes(OID_LEAF) || !mid.raw.includes(OID_INTERMEDIATE)) throw new StoreVerifyError('Not an App Store signing certificate');

  // Certificates must have been valid when Apple signed (as Apple's own library checks).
  const at = typeof payload.signedDate === 'number' ? new Date(payload.signedDate) : (opts.now ?? new Date());
  for (const c of [leaf, mid, root]) {
    if (at < new Date(c.validFrom) || at > new Date(c.validTo)) throw new StoreVerifyError('Certificate not valid at signing time');
  }

  const ok = verifySig('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), { key: leaf.publicKey, dsaEncoding: 'ieee-p1363' }, b64url(parts[2]));
  if (!ok) throw new StoreVerifyError('Bad signature');
  return payload;
}

/** The fields of JWSTransactionDecodedPayload we use. */
export interface AppleTransaction {
  bundleId: string;
  productId: string;
  transactionId: string;
  originalTransactionId: string;
  expiresDate?: number;
  revocationDate?: number;
  appAccountToken?: string;
  environment?: 'Production' | 'Sandbox' | string;
  type?: string;
}

/** The fields of ResponseBodyV2DecodedPayload we use. */
export interface AppleNotification {
  notificationType: string;
  subtype?: string;
  notificationUUID: string;
  data?: { bundleId?: string; environment?: string; signedTransactionInfo?: string; signedRenewalInfo?: string };
}

export interface StoreGrant {
  transaction: string;
  product: string;
  periodEnd: Date;
  active: boolean;
  environment: string;
  /** The account the app attached to the purchase, when it did. */
  accountId: string | null;
  metadata: Record<string, unknown>;
}

export function appleProductIds(): string[] {
  return (process.env.APPLE_PRO_PRODUCT_IDS || 'no.northem.screenplaystudio.pro.monthly,no.northem.screenplaystudio.pro.yearly')
    .split(',').map((s) => s.trim()).filter(Boolean);
}

export function appleBundleId(): string {
  return process.env.APPLE_BUNDLE_ID || 'no.northem.screenplaystudio';
}

/** What a verified transaction means for Pro. */
export function appleGrant(t: AppleTransaction, now = new Date()): StoreGrant {
  if (t.bundleId !== appleBundleId()) throw new StoreVerifyError('Purchase is for another app');
  if (!appleProductIds().includes(t.productId)) throw new StoreVerifyError('Not a Pro product');
  if (!t.expiresDate) throw new StoreVerifyError('Not a subscription');
  const periodEnd = new Date(t.expiresDate);
  return {
    transaction: t.originalTransactionId,
    product: t.productId,
    periodEnd,
    active: !t.revocationDate && periodEnd > now,
    environment: t.environment ?? 'Production',
    accountId: t.appAccountToken ? t.appAccountToken.toLowerCase() : null,
    metadata: { last_transaction_id: t.transactionId, ...(t.revocationDate ? { revoked_at: new Date(t.revocationDate).toISOString() } : {}) },
  };
}
