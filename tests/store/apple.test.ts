// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { X509Certificate, createPrivateKey, sign } from 'crypto';
import { verifyAppleJws, appleGrant, APPLE_ROOT_G3, StoreVerifyError, type AppleTransaction } from '@/lib/store/apple';

const fx = (f: string) => readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
const der = (pem: string) => new X509Certificate(pem).raw.toString('base64');
const chain = [der(fx('leaf.pem')), der(fx('mid.pem')), der(fx('root.pem'))];
const ROOTS = [new X509Certificate(fx('root.pem')).fingerprint256];
const key = createPrivateKey(fx('leaf.key'));

function jws(payload: object, x5c = chain, alg = 'ES256') {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${enc({ alg, x5c })}.${enc(payload)}`;
  const sig = sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${head}.${sig}`;
}

const tx = (over: Partial<AppleTransaction> = {}): AppleTransaction & { signedDate: number } => ({
  bundleId: 'no.northem.screenplaystudio', productId: 'no.northem.screenplaystudio.pro.yearly',
  transactionId: '2000000001', originalTransactionId: '1000000001', expiresDate: Date.now() + 86_400_000,
  appAccountToken: '00000000-0000-0000-0000-00000000000A', environment: 'Sandbox', signedDate: Date.now(), ...over,
});

describe('App Store signatures', () => {
  it('accepts a payload signed through a trusted chain', () => {
    expect(verifyAppleJws(jws(tx()), { roots: ROOTS })).toMatchObject({ originalTransactionId: '1000000001' });
  });

  it('trusts only Apple Root CA - G3 by default', () => {
    expect(APPLE_ROOT_G3).toMatch(/^63:34:3A:BF/);
    expect(() => verifyAppleJws(jws(tx()))).toThrow('Not signed by Apple');
  });

  it('rejects a tampered payload', () => {
    const [h, , s] = jws(tx()).split('.');
    const forged = Buffer.from(JSON.stringify(tx({ expiresDate: Date.now() + 1e12 }))).toString('base64url');
    expect(() => verifyAppleJws(`${h}.${forged}.${s}`, { roots: ROOTS })).toThrow('Bad signature');
  });

  it('rejects a broken or short chain, other algorithms and junk', () => {
    expect(() => verifyAppleJws(jws(tx(), [chain[0], chain[2], chain[2]]), { roots: ROOTS })).toThrow(StoreVerifyError);
    expect(() => verifyAppleJws(jws(tx(), chain.slice(0, 2)), { roots: ROOTS })).toThrow('Missing certificate chain');
    expect(() => verifyAppleJws(jws(tx(), chain, 'HS256'), { roots: ROOTS })).toThrow('Unexpected signature algorithm');
    expect(() => verifyAppleJws('nope', { roots: ROOTS })).toThrow(StoreVerifyError);
    expect(() => verifyAppleJws(undefined as unknown as string, { roots: ROOTS })).toThrow(StoreVerifyError);
  });

  it('a leaf without the App Store marker is refused', () => {
    // The intermediate signs nothing itself: used as a leaf it lacks the leaf marker.
    expect(() => verifyAppleJws(jws(tx(), [chain[1], chain[1], chain[2]]), { roots: ROOTS })).toThrow(StoreVerifyError);
  });

  it('certificates must be valid when Apple signed', () => {
    expect(() => verifyAppleJws(jws(tx({ signedDate: Date.UTC(2001, 0, 1) } as Partial<AppleTransaction>)), { roots: ROOTS }))
      .toThrow('Certificate not valid at signing time');
  });
});

describe('what a transaction means for Pro', () => {
  it('live subscription, account from appAccountToken', () => {
    const g = appleGrant(tx());
    expect(g).toMatchObject({ transaction: '1000000001', active: true, environment: 'Sandbox', accountId: '00000000-0000-0000-0000-00000000000a' });
  });
  it('expired and refunded are not live', () => {
    expect(appleGrant(tx({ expiresDate: Date.now() - 1000 })).active).toBe(false);
    expect(appleGrant(tx({ revocationDate: Date.now() })).active).toBe(false);
  });
  it('other apps, other products and one-off purchases are refused', () => {
    expect(() => appleGrant(tx({ bundleId: 'com.example' }))).toThrow('another app');
    expect(() => appleGrant(tx({ productId: 'coins' }))).toThrow('Not a Pro product');
    expect(() => appleGrant(tx({ expiresDate: undefined }))).toThrow('Not a subscription');
  });
});
