// Neon (via the Vercel integration's DATABASE_URL) is the durable copy of the store: B11-076 writes every flush to lc_snapshot,
// and a fresh instance (every Vercel cold start, whose /tmp is empty) restores db.json from it before the store is opened.
import fs from 'node:fs'; import path from 'node:path';
import { PgClient } from '../services/b7/124-platform/b7-105-pg-wire-client.js';
import { DDL } from '../services/b11/517-storage/b11-076-pg-snapshot-primary.js';

export function adoptDatabaseUrl() {
  // Drill copies started by src/lib/b10-proc.js set LC_PG_FROM_DATABASE_URL=0 so they can never overwrite the real snapshot.
  if (process.env.LC_PG_URL || process.env.LC_PG_FROM_DATABASE_URL === '0') return;
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL; if (!url) return;
  process.env.LC_PG_URL = url; process.env.LC_PG_PRIMARY ??= '1';
}

export async function restoreIfMissing(dataDir) {
  if (process.env.LC_PG_PRIMARY !== '1' || !process.env.LC_PG_URL) return 'off';
  const file = path.join(dataDir, 'db.json'); if (fs.existsSync(file)) return 'local';
  const c = await new PgClient(process.env.LC_PG_URL).connect();
  try {
    await c.query(DDL);
    const r = await c.query("SELECT data::text AS data FROM lc_snapshot WHERE id = 'main'");
    if (!r.rows.length) return 'empty';
    JSON.parse(r.rows[0].data);
    fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file + '.tmp', r.rows[0].data); fs.renameSync(file + '.tmp', file);
    return 'restored';
  } finally { c.close(); }
}
