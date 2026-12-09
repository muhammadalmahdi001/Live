// Neon/PostgreSQL as the main data store: at boot the authoritative snapshot (written by B11-076) is loaded
// before the Store opens, so the local db.json is only a working copy. Fails closed: if the database cannot be
// read we refuse to start rather than run on a stale local file and later overwrite newer data in PostgreSQL.
import fs from 'node:fs'; import path from 'node:path';
import { PgClient } from '../services/b7/124-platform/b7-105-pg-wire-client.js';
import { DDL } from '../services/b11/517-storage/b11-076-pg-snapshot-primary.js';

export const pgPrimaryOn = () => process.env.LC_PG_PRIMARY === '1' && !!process.env.LC_PG_URL;

export async function loadPrimarySnapshot(file) {
  if (!pgPrimaryOn()) return { enabled: false };
  const c = await new PgClient(process.env.LC_PG_URL).connect();
  try {
    await c.query(DDL);
    const r = await c.query("SELECT version, data::text AS data FROM lc_snapshot WHERE id = 'main'");
    if (!r.rows.length) return { enabled: true, restored: false };
    const text = r.rows[0].data; JSON.parse(text);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', text); fs.renameSync(file + '.tmp', file);
    return { enabled: true, restored: true, version: r.rows[0].version };
  } finally { try { c.close(); } catch {} }
}
