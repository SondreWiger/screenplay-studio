import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicKey, verify } from 'node:crypto';
import { signEntitlement } from '@/lib/entitlement';

const FILE = join(__dirname, '../../docs/entitlement-vectors.json');
// The published sandbox key (desktop/sandbox). Public on purpose.
const SANDBOX_SEED = Buffer.from('northem-sandbox-entitlement-key!');

function build() {
  const ent = { v: 1 as const, kid: 'sandbox-1', sub: '00000000-0000-4000-8000-000000000042', products: ['sps', 'cinderra', 'castingcall'] as const, iat: 1797465600, exp: 4102444800, lifetime: false };
  return { seed_hex: SANDBOX_SEED.toString('hex'), entitlement: ent, token: signEntitlement({ ...ent, products: [...ent.products] }, SANDBOX_SEED) };
}

describe('desktop entitlements', () => {
  it('docs/entitlement-vectors.json matches the signer', () => {
    const v = build();
    if (process.env.UPDATE_VECTORS) writeFileSync(FILE, JSON.stringify(v, null, 2) + '\n');
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(v);
  });

  it('verifies with the public key and refuses an edited payload', () => {
    const { token } = build();
    const [p, body, sig] = token.split('.');
    const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), SANDBOX_SEED]);
    const pub = createPublicKey({ key: der, format: 'der', type: 'pkcs8' });
    expect(verify(null, Buffer.from(`${p}.${body}`), pub, Buffer.from(sig, 'base64url'))).toBe(true);
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), lifetime: true })).toString('base64url');
    expect(verify(null, Buffer.from(`${p}.${forged}`), pub, Buffer.from(sig, 'base64url'))).toBe(false);
  });
});
