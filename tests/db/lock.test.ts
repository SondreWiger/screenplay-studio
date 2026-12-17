// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { freshDb, as, U, SCRIPT, PROJECT, EL } from './harness';

let db: PGlite;
beforeEach(async () => { db = await freshDb(); });
const one = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args)).rows[0];

const pages = JSON.stringify([{ label: '1', elementId: EL[0], offset: 0 }]);
const lock = () => db.query(`SELECT lock_script($1, $2::jsonb, '{}'::jsonb, $3::jsonb)`, [SCRIPT, pages, JSON.stringify({ [EL[0]]: '1' })]);

describe('production lock', () => {
  it('needs Pro, and an owner or admin', async () => {
    await as(db, U.owner);
    await expect(lock()).rejects.toThrow(/pro_required/);
    await db.query(`UPDATE projects SET pro_enabled = true WHERE id = $1`, [PROJECT]);
    await as(db, U.writer);
    await expect(lock()).rejects.toThrow(/not allowed/);
    await as(db, U.owner);
    await lock();
    const s = await one<{ locked: boolean; revision_set: number }>(`SELECT locked, revision_set FROM scripts`);
    // A production lock freezes pages, not the writing.
    expect(s).toMatchObject({ locked: false, revision_set: 1 });
    expect(await one(`SELECT set_number, label FROM script_revision_sets`)).toMatchObject({ set_number: 0, label: 'White (locked)' });
    await expect(lock()).rejects.toThrow(/already locked/);
  });

  it('an owner with Pro unlocks it too', async () => {
    await db.query(`UPDATE profiles SET is_pro = true WHERE id = $1`, [U.owner]);
    await as(db, U.owner);
    await lock();
    await as(db, U.writer);
    await expect(db.query(`SELECT unlock_script($1)`, [SCRIPT])).rejects.toThrow(/not allowed/);
  });

  it('stamps changes with the open set, freezes scene numbers, and logs the stamp', async () => {
    await db.query(`UPDATE projects SET pro_enabled = true`);
    await as(db, U.owner);
    await lock();
    await as(db, U.writer);
    await db.query(`UPDATE script_elements SET content = 'Mai storms in.' WHERE id = $1`, [EL[1]]);
    await db.query(`UPDATE script_elements SET scene_number = '99', content = 'INT. CAFE - NIGHT' WHERE id = $1`, [EL[0]]);
    const e = await one<{ is_revised: boolean; revision_color: string; revision_set: number }>(`SELECT is_revised, revision_color, revision_set FROM script_elements WHERE id = $1`, [EL[1]]);
    expect(e).toMatchObject({ is_revised: true, revision_color: 'blue', revision_set: 1 });
    expect((await one<{ scene_number: string }>(`SELECT scene_number FROM script_elements WHERE id = $1`, [EL[0]])).scene_number).toBe('1');
    const logged = await one<{ element: { revision_color: string } }>(`SELECT element FROM script_ops WHERE element_id = $1 ORDER BY seq DESC LIMIT 1`, [EL[1]]);
    expect(logged.element.revision_color).toBe('blue');

    await as(db, U.owner);
    expect(Number((await one<{ s: number }>(`SELECT issue_revision_set($1, 'blue', 1, 'Blue', ARRAY['1'], 'Notes round') AS s`, [SCRIPT])).s)).toBe(1);
    await db.query(`UPDATE script_elements SET content = 'Mai creeps in.' WHERE id = $1`, [EL[1]]);
    expect((await one<{ revision_color: string }>(`SELECT revision_color FROM script_elements WHERE id = $1`, [EL[1]])).revision_color).toBe('pink');
  });

  it('refuses a direct change to the lock from the app', async () => {
    await db.query(`SET ROLE authenticated`);
    await expect(db.query(`UPDATE scripts SET locked_at = now(), revision_set = 5`)).rejects.toThrow(/lock_script/);
    await db.query(`UPDATE scripts SET title = 'Fine'`);
    await db.query(`RESET ROLE`);
  });

  it('stamps op-log commits and stores the stamped element in the log', async () => {
    await db.query(`UPDATE projects SET pro_enabled = true`);
    await as(db, U.owner);
    await lock();
    const head = Number((await one<{ op_head: number }>(`SELECT op_head FROM scripts`)).op_head);
    const el = { id: EL[2], sort_key: '100002', rev: head + 1, element_type: 'action', content: 'She orders coffee.' };
    await db.query(`SELECT sync_commit_ops($1, $2, 'ipad', $3::jsonb, $4::jsonb, '[]'::jsonb)`, [SCRIPT, head,
      JSON.stringify([{ seq: head + 1, op_id: 'o1', kind: 'edit', element_id: EL[2], status: 'applied', element: el }]), JSON.stringify([el])]);
    const logged = await one<{ element: { revision_color: string; is_revised: boolean } }>(`SELECT element FROM script_ops WHERE op_id = 'o1'`);
    expect(logged.element).toMatchObject({ revision_color: 'blue', is_revised: true });
  });
});
