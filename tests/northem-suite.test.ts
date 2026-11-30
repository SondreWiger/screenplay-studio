// @vitest-environment node
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { companyRoleFor, verifyAssertion } from '@/lib/northem-suite';

// Signs exactly like the Northem portal (NorthemFinal packages/core/src/suite.ts).
function sign(secret: string, aud: string, claims: Record<string, unknown>, ttl = 120) {
  const key = crypto.createHmac('sha256', secret).update(`${aud}-sso-v1`).digest();
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ iss: 'northem', aud, iat: now, exp: now + ttl, ...claims })).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', key).update(body).digest('base64url')}`;
}

const SECRET = 'x'.repeat(48);

describe('Continue with Northem', () => {
  beforeEach(() => { process.env.NORTHEM_SUITE_SECRET = SECRET; });
  afterEach(() => { delete process.env.NORTHEM_SUITE_SECRET; });

  it('accepts what the portal signs', () => {
    const p = verifyAssertion(sign(SECRET, 'sps', { sub: 'u1', state: 's', org: { id: 'o', slug: 'fjord', name: 'Fjord', role: 'crew' } }));
    expect(p?.sub).toBe('u1');
    expect(p?.org?.slug).toBe('fjord');
  });

  it('refuses another secret, another app, an expired one or a tampered body', () => {
    expect(verifyAssertion(sign('y'.repeat(48), 'sps', { sub: 'u1', state: 's' }))).toBeNull();
    expect(verifyAssertion(sign(SECRET, 'graphite', { sub: 'u1', state: 's' }))).toBeNull();
    expect(verifyAssertion(sign(SECRET, 'sps', { sub: 'u1', state: 's' }, -5))).toBeNull();
    const [, sig] = sign(SECRET, 'sps', { sub: 'u1', state: 's' }).split('.');
    const forged = Buffer.from(JSON.stringify({ iss: 'northem', aud: 'sps', sub: 'admin', state: 's', exp: 9e9 })).toString('base64url');
    expect(verifyAssertion(`${forged}.${sig}`)).toBeNull();
  });

  it('is off without a long enough secret', () => {
    process.env.NORTHEM_SUITE_SECRET = 'short';
    expect(verifyAssertion(sign('short', 'sps', { sub: 'u1', state: 's' }))).toBeNull();
  });

  it('maps portal roles to company roles', () => {
    expect(['owner', 'admin', 'producer', 'crew', 'cast', 'press', 'guest'].map((r) => companyRoleFor(r as never)))
      .toEqual(['owner', 'admin', 'manager', 'member', 'viewer', 'viewer', 'viewer']);
  });
});
