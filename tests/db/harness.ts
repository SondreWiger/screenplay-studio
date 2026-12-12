import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '../..');

/** A fresh in-memory Postgres with the stub schema and the 4.0 migrations applied. */
export async function freshDb(fromMigration = '20261212') {
  const db = new PGlite();
  await db.exec(readFileSync(path.join(__dirname, 'stub.sql'), 'utf8'));
  const dir = path.join(root, 'supabase/migrations');
  for (const f of readdirSync(dir).filter((f) => f >= fromMigration).sort()) {
    await db.exec(readFileSync(path.join(dir, f), 'utf8'));
  }
  return db;
}

export const U = {
  owner: '00000000-0000-0000-0000-00000000000a',
  writer: '00000000-0000-0000-0000-00000000000b',
  viewer: '00000000-0000-0000-0000-00000000000c',
  stranger: '00000000-0000-0000-0000-00000000000d',
};
export const PROJECT = '10000000-0000-0000-0000-000000000001';
export const SCRIPT = '20000000-0000-0000-0000-000000000001';
export const EL = ['30000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000003'];

export async function as(db: PGlite, uid: string | null) {
  await db.query(`SELECT set_config('test.uid', $1, false)`, [uid ?? '']);
}
