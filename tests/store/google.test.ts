// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { playGrant, type PlaySubscription } from '@/lib/store/google';

const sub = (over: Partial<PlaySubscription> = {}): PlaySubscription => ({
  subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
  acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
  externalAccountIdentifiers: { obfuscatedExternalAccountId: '00000000-0000-0000-0000-00000000000B' },
  lineItems: [{ productId: 'pro', expiryTime: new Date(Date.now() + 86_400_000).toISOString(), autoRenewingPlan: { autoRenewEnabled: true } }],
  ...over,
});

describe('Google Play purchases', () => {
  it('active, needs acknowledging, account from the obfuscated id', () => {
    expect(playGrant('tok', sub())).toMatchObject({
      transaction: 'tok', product: 'pro', active: true, needsAck: true, environment: 'Production',
      accountId: '00000000-0000-0000-0000-00000000000b', metadata: { will_renew: true },
    });
  });
  it('cancelled keeps Pro until expiry; grace period too; on hold and expired do not', () => {
    expect(playGrant('t', sub({ subscriptionState: 'SUBSCRIPTION_STATE_CANCELED' })).active).toBe(true);
    expect(playGrant('t', sub({ subscriptionState: 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' })).active).toBe(true);
    expect(playGrant('t', sub({ subscriptionState: 'SUBSCRIPTION_STATE_ON_HOLD' })).active).toBe(false);
    expect(playGrant('t', sub({ subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED' })).active).toBe(false);
    expect(playGrant('t', sub({ subscriptionState: 'SUBSCRIPTION_STATE_CANCELED',
      lineItems: [{ productId: 'pro', expiryTime: new Date(Date.now() - 1000).toISOString() }] })).active).toBe(false);
  });
  it('test purchases are marked, other products refused', () => {
    expect(playGrant('t', sub({ testPurchase: {} })).environment).toBe('Sandbox');
    expect(() => playGrant('t', sub({ lineItems: [{ productId: 'coins' }] }))).toThrow('Not a Pro product');
  });
});
