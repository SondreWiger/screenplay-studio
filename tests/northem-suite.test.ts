// @vitest-environment node
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { companyRoleFor, verifyAssertion, verifySuiteApiToken, verifyTeamSignature } from '@/lib/northem-suite';
import { parseTeamRequest } from '@/lib/northem-team';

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

describe('portal API tokens', () => {
  beforeEach(() => { process.env.NORTHEM_SUITE_SECRET = SECRET; });
  afterEach(() => { delete process.env.NORTHEM_SUITE_SECRET; });
  const sign = (claims: Record<string, unknown>, label = 'sps-api-v1') => {
    const key = crypto.createHmac('sha256', process.env.NORTHEM_SUITE_SECRET!).update(label).digest();
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `nst_${body}.${crypto.createHmac('sha256', key).update(body).digest('base64url')}`;
  };
  const sub = '6f1c2a5e-1b2c-4d3e-8f90-123456789abc';
  const now = () => Math.floor(Date.now() / 1000);

  it('accepts a fresh read token for a portal user', () => {
    expect(verifySuiteApiToken(sign({ iss: 'northem', aud: 'sps-api', sub, iat: now(), exp: now() + 60 }))).toEqual({ sub, scope: 'read' });
  });
  it('rejects the sign-in key, the wrong audience, expiry and long lives', () => {
    expect(verifySuiteApiToken(sign({ iss: 'northem', aud: 'sps-api', sub, exp: now() + 60 }, 'sps-sso-v1'))).toBeNull();
    expect(verifySuiteApiToken(sign({ iss: 'northem', aud: 'sps', sub, exp: now() + 60 }))).toBeNull();
    expect(verifySuiteApiToken(sign({ iss: 'northem', aud: 'sps-api', sub, exp: now() - 1 }))).toBeNull();
    expect(verifySuiteApiToken(sign({ iss: 'northem', aud: 'sps-api', sub, exp: now() + 3600 }))).toBeNull();
  });
});

describe('portal team calls', () => {
  beforeEach(() => { process.env.NORTHEM_SUITE_SECRET = SECRET; });
  afterEach(() => { delete process.env.NORTHEM_SUITE_SECRET; });
  const signTeam = (body: string, t = Math.floor(Date.now() / 1000), label = 'sps-team-v1') => {
    const key = crypto.createHmac('sha256', SECRET).update(label).digest();
    return `t=${t},v1=${crypto.createHmac('sha256', key).update(`${t}.${body}`).digest('base64url')}`;
  };
  const body = JSON.stringify({ action: 'status', org: { id: '6f1c2a5e-1b2c-4d3e-8f90-123456789abc', slug: 'northem', name: 'Northem' } });

  it('accepts a fresh signature over the exact body', () => {
    expect(verifyTeamSignature(body, signTeam(body))).toBe(true);
  });
  it('rejects another body, another key label and old signatures', () => {
    expect(verifyTeamSignature(`${body} `, signTeam(body))).toBe(false);
    expect(verifyTeamSignature(body, signTeam(body, undefined, 'sps-sso-v1'))).toBe(false);
    expect(verifyTeamSignature(body, signTeam(body, Math.floor(Date.now() / 1000) - 600))).toBe(false);
    expect(verifyTeamSignature(body, null)).toBe(false);
  });
  it('checks the request shape', () => {
    expect(parseTeamRequest(JSON.parse(body)).action).toBe('status');
    expect(() => parseTeamRequest({ action: 'drop', org: JSON.parse(body).org })).toThrow();
    expect(() => parseTeamRequest({ action: 'sync', org: JSON.parse(body).org })).toThrow();
    const sync = parseTeamRequest({ action: 'sync', org: JSON.parse(body).org, members: [{ sub: '6f1c2a5e-1b2c-4d3e-8f90-123456789abc', role: 'crew' }, { sub: 'x', role: 'crew' }, { sub: '6f1c2a5e-1b2c-4d3e-8f90-123456789abd', role: 'king' }] });
    expect(sync.members).toHaveLength(1);
  });
});
