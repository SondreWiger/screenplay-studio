// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { freshDb, as, U, SCRIPT, PROJECT, EL } from './harness';

let db: PGlite;
beforeEach(async () => { db = await freshDb(); });

const issue = (scenes: string[] = [EL[0]]) => db.query(
  `SELECT * FROM issue_sides($1, 'Day 3', $2::uuid[], ARRAY['1'], ARRAY['1'], '2027-02-09', NULL, NULL, 'Rain cover')`,
  [SCRIPT, `{${scenes.join(',')}}`],
);

describe('sides', () => {
  it('sending needs Pro, and an owner or admin', async () => {
    await as(db, U.owner);
    await expect(issue()).rejects.toThrow(/pro_required/);
    await db.query(`UPDATE projects SET pro_enabled = true WHERE id = $1`, [PROJECT]);
    await as(db, U.writer);
    await expect(issue()).rejects.toThrow(/not allowed/);
    await as(db, U.owner);
    const row = (await issue()).rows[0] as Record<string, unknown>;
    expect(row).toMatchObject({ project_id: PROJECT, label: 'Day 3', notes: 'Rain cover', created_by: U.owner });
  });

  it('only scene headings of that script', async () => {
    await db.query(`UPDATE projects SET pro_enabled = true`);
    await as(db, U.owner);
    await expect(issue([EL[1]])).rejects.toThrow(/scene not in script/);
    await expect(issue(['30000000-0000-0000-0000-0000000000ff'])).rejects.toThrow(/scene not in script/);
  });

  it('everyone on the project reads them; strangers do not; only owners delete', async () => {
    await db.query(`UPDATE projects SET pro_enabled = true`);
    await as(db, U.owner);
    await issue();
    await db.query(`SET ROLE authenticated`);
    try {
      await as(db, U.viewer);
      expect((await db.query(`SELECT id FROM sides_issues`)).rows.length).toBe(1);
      await db.query(`DELETE FROM sides_issues`);
      await as(db, U.stranger);
      expect((await db.query(`SELECT id FROM sides_issues`)).rows.length).toBe(0);
      await expect(db.query(`INSERT INTO sides_issues (project_id, script_id, label, scene_element_ids) VALUES ($1, $2, 'x', $3::uuid[])`, [PROJECT, SCRIPT, `{${EL[0]}}`])).rejects.toThrow();
      await as(db, U.owner);
      expect((await db.query(`SELECT id FROM sides_issues`)).rows.length).toBe(1); // the viewer's delete did nothing
      await db.query(`DELETE FROM sides_issues`);
      expect((await db.query(`SELECT id FROM sides_issues`)).rows.length).toBe(0);
    } finally {
      await db.query(`RESET ROLE`);
    }
  });
});
