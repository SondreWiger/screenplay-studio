// Server only: reads NORTHEM_ENTITLEMENT_KEY.
import { createPrivateKey, sign } from 'node:crypto';

/**
 * Pro for the open-source desktop apps.
 *
 * The desktop cannot hold NORTHEM_LICENCE_SECRET (its source is public), so it
 * never checks licence codes itself. Instead this server signs a short-lived
 * entitlement with an Ed25519 key and the app checks it with the public key
 * (desktop/crates/licence). Same format on both sides:
 *
 *   NE1.<base64url(JSON)>.<base64url(Ed25519 signature over "NE1.<payload>")>
 *
 * docs/entitlement-vectors.json pins the format; the Rust tests verify it.
 */

export type EntitlementProduct = 'sps' | 'cinderra' | 'graphite' | 'castingcall';

export interface Entitlement {
  v: 1;
  kid: string;
  sub: string;
  products: EntitlementProduct[];
  iat: number;
  exp: number;
  lifetime: boolean;
}

/** Tokens last 30 days so Pro keeps working offline; apps refresh when online. */
export const ENTITLEMENT_TTL_S = 30 * 86_400;

const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');

const b64url = (b: Buffer) => b.toString('base64url');

/** `seed` is the 32-byte private key. */
export function signEntitlement(ent: Entitlement, seed: Buffer): string {
  if (seed.length !== 32) throw new Error('Entitlement key must be 32 bytes');
  const key = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, seed]), format: 'der', type: 'pkcs8' });
  // Key order is fixed so the Rust signer produces the same bytes.
  const body = { v: ent.v, kid: ent.kid, sub: ent.sub, products: ent.products, iat: ent.iat, exp: ent.exp, lifetime: ent.lifetime };
  const msg = `NE1.${b64url(Buffer.from(JSON.stringify(body)))}`;
  return `${msg}.${b64url(sign(null, Buffer.from(msg), key))}`;
}

/** The production key: NORTHEM_ENTITLEMENT_KEY is the 32-byte seed, base64. */
export function entitlementKey(): { seed: Buffer; kid: string } | null {
  const raw = process.env.NORTHEM_ENTITLEMENT_KEY || '';
  const seed = Buffer.from(raw, 'base64');
  if (seed.length !== 32) return null;
  return { seed, kid: process.env.NORTHEM_ENTITLEMENT_KID || 'prod-1' };
}
