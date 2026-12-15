// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { freshDb, as, U, PROJECT } from './harness';

let db: PGlite;
beforeEach(async () => { db = await freshDb(); });

const day = 86_400_000;
const apply = (user: string, txn: string, endMs: number, active = true, method = 'app_store') => db.query(
  `SELECT sps_apply_store_purchase($1, $2, $3, 'no.northem.screenplaystudio.pro.yearly', $4, $5, 'Production', '{"will_renew": true}') AS r`,
  [user, method, txn, new Date(Date.now() + endMs).toISOString(), active],
).then((r) => (r.rows[0] as { r: Record<string, unknown> }).r);
const pro = async (user: string) => ((await db.query(`SELECT is_pro FROM profiles WHERE id = $1`, [user])).rows[0] as { is_pro: boolean }).is_pro;

describe('store purchases', () => {
  it('a verified purchase turns Pro on, and Pro unlocks production lock for their projects', async () => {
    expect(await pro(U.owner)).toBe(false);
    expect(await apply(U.owner, 'T1', 30 * day)).toMatchObject({ pro: true, status: 'active' });
    expect(await pro(U.owner)).toBe(true);
    expect((await db.query(`SELECT sps_project_has_pro($1) AS p`, [PROJECT])).rows[0]).toMatchObject({ p: true });
    const row = (await db.query(`SELECT billing_cycle, store_product_id, payment_method FROM subscriptions WHERE store_transaction_id = 'T1'`)).rows[0];
    expect(row).toMatchObject({ billing_cycle: 'yearly', payment_method: 'app_store' });
  });

  it('renewal extends the same row; refund turns Pro off', async () => {
    await apply(U.owner, 'T1', 1 * day);
    await apply(U.owner, 'T1', 365 * day);
    expect((await db.query(`SELECT count(*)::int AS n FROM subscriptions`)).rows[0]).toMatchObject({ n: 1 });
    await apply(U.owner, 'T1', 365 * day, false);
    expect(await pro(U.owner)).toBe(false);
  });

  it('an older notification never shortens a live period', async () => {
    await apply(U.owner, 'T1', 365 * day);
    expect(await apply(U.owner, 'T1', 30 * day)).toMatchObject({ stale: true, pro: true });
    const end = (await db.query(`SELECT current_period_end FROM subscriptions`)).rows[0] as { current_period_end: Date };
    expect(end.current_period_end.getTime()).toBeGreaterThan(Date.now() + 300 * day);
  });

  it('a purchase cannot unlock a second account', async () => {
    await apply(U.owner, 'T1', 30 * day);
    await expect(apply(U.writer, 'T1', 30 * day)).rejects.toThrow(/purchase_owned_by_other/);
    expect(await pro(U.writer)).toBe(false);
  });

  it('losing one store subscription keeps Pro while another is live', async () => {
    await apply(U.owner, 'T1', 30 * day);
    await apply(U.owner, 'G1', 30 * day, true, 'google_play');
    await apply(U.owner, 'T1', 30 * day, false);
    expect(await pro(U.owner)).toBe(true);
  });

  it('apps and people cannot call it, only the server', async () => {
    await as(db, U.owner);
    await db.query(`SET ROLE authenticated`);
    try {
      await expect(apply(U.owner, 'T9', 30 * day)).rejects.toThrow(/permission denied/);
      await expect(db.query(`SELECT * FROM store_notifications`)).rejects.toThrow(/permission denied/);
    } finally { await db.query(`RESET ROLE`); }
  });

  it('unknown stores are refused', async () => {
    await expect(apply(U.owner, 'X', day, true, 'paypal')).rejects.toThrow(/unknown store/);
  });
});
