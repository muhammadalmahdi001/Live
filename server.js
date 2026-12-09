import path from 'node:path'; import fs from 'node:fs';
import { loadConfig } from './src/core/config.js'; import { Store } from './src/core/store.js'; import { createApp } from './src/core/http.js';
import { loadServices } from './src/core/loader.js'; import { HttpError, uid, validate } from './src/core/util.js';
import { EventEmitter } from 'node:events'; import { makeKit } from './src/core/kit.js';
import { loadPrimarySnapshot } from './src/core/pg-primary.js';
// Neon (Vercel integration) provides DATABASE_URL; the PG wire client and replicator read LC_PG_URL.
process.env.LC_PG_URL ||= process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '';
if (!process.env.LC_PG_URL) delete process.env.LC_PG_URL;
// Neon is the main data store whenever it is configured; set LC_PG_PRIMARY=0 to opt out.
if (process.env.LC_PG_URL && process.env.LC_PG_PRIMARY === undefined) process.env.LC_PG_PRIMARY = '1';
// Vercel functions can only write to /tmp; the local file there is a working copy rebuilt from Neon at boot.
if (process.env.VERCEL && !process.env.LC_DATA_DIR) process.env.LC_DATA_DIR = '/tmp/lc-data';
export async function boot({ port, dataDir } = {}) {
  if (dataDir) process.env.LC_DATA_DIR = dataDir;
  const cfg = loadConfig(); if (port !== undefined) cfg.port = port;
  const dbFile = path.join(cfg.dataDir, 'db.json');
  const primary = await loadPrimarySnapshot(dbFile);
  const ctx = { cfg, db: new Store(dbFile), pgPrimary: primary, bus: new EventEmitter(), HttpError, validate, uid, now: () => Date.now(), registry: {}, closes: {}, timers: [], joinChecks: [], conflictChecks: [],
    log: { info: () => {}, error: (m, x) => console.error(JSON.stringify({ level: 'error', msg: m, ...x })) } };
  ctx.bus.setMaxListeners(500); ctx.kit = makeKit(ctx);
  ctx.sstate = (sid, name, init) => { const t = ctx.db.t('sstate'); const id = sid + ':' + name; let r = t.get(id); if (!r) r = t.insert({ id, sessionId: sid, name, v: typeof init === 'function' ? init() : init }); return r.v; };
  ctx.save = () => ctx.db.dirty();
  const server = createApp(ctx); ctx.server = server;
  const mods = await loadServices(); ctx.services = mods;
  for (const m of mods) { for (const [c, v] of Object.entries(m.codes)) ctx.registry[c] = { status: v[0], name: v[1], note: v[2], service: m.id, file: m.file, group: m.group || null }; for (const [lc, v] of Object.entries(m.closes || {})) ctx.closes[lc] = { status: v[0], note: v[1] || null, by: Object.keys(m.codes)[0], service: m.id }; await m.init?.(ctx); }
  // first run against an empty database: push the existing local data up so Neon holds it from now on
  if (primary.enabled && !primary.restored) ctx.db.flush();
  // wiring check: every batch-3 UI action must point at a real route (so the frontend can never call something that does not exist)
  ctx.wiringProblems = [];
  for (const m of mods) { if (!m.ui) continue; if (!m.ui.actions?.length && !m.ui.live && !m.ui.liveGlobal) ctx.wiringProblems.push(`${m.file}: ui declares no actions or live module`);
    for (const a of m.ui.actions || []) { const p = a.path.split('?')[0].replace(/:[a-zA-Z]+/g, 'x'); if (!ctx.routeTable.some(rt => rt.method === a.method && rt.re.test(p))) ctx.wiringProblems.push(`${m.file}: ${a.method} ${a.path} has no route`); }
    for (const f of [m.ui.live, m.ui.liveGlobal].filter(Boolean)) if (!fs.existsSync(path.join(cfg.frontendDir, 'js', f.replace(/^\/?(js\/)?/, '')))) ctx.wiringProblems.push(`${m.file}: live module ${f} missing`); }
  { const seen = new Map(); for (const rt of ctx.routeTable) { const k = rt.method + ' ' + rt.p.replace(/:[a-zA-Z]+/g, ':x'); if (seen.has(k)) ctx.wiringProblems.push(`duplicate route ${k}: the second registration can never be reached`); seen.set(k, 1); } }
  ctx.routeTable.forEach((a, i) => { const sample = a.p.replace(/:[a-zA-Z]+/g, 'x'); for (let j = 0; j < i; j++) { const b = ctx.routeTable[j]; if (b.method === a.method && b.p !== a.p && b.re.test(sample)) { ctx.wiringProblems.push(`route ${a.method} ${a.p} is shadowed by earlier ${b.p}`); break; } } });
  if (ctx.wiringProblems.length && process.env.LC_STRICT_WIRING !== '0') throw new Error('UI wiring problems:\n  ' + ctx.wiringProblems.join('\n  '));
  // On Vercel the runtime takes the default-exported server and handles listening itself.
  if (process.env.VERCEL) ctx.port = cfg.port;
  else { await new Promise(ok => server.listen(cfg.port, ok)); ctx.port = server.address().port; }
  const stop = async () => { for (const t of ctx.timers) clearInterval(t); ctx.rt?.closeAll?.(); ctx.db.flush(); await new Promise(ok => server.close(ok)); };
  ctx.stop = stop;
  return ctx;
}
let vercelServer;
if (process.env.VERCEL || (process.argv[1] && process.argv[1].endsWith('server.js'))) {
  if (process.env.VERCEL) process.env.LC_DATA_DIR ||= '/tmp/lc-data'; // Vercel: only /tmp is writable, and it is wiped
  const ctx = await boot();
  // Production safety: the built-in demo directory (everyone has the password demo123) must never face real users.
  if (ctx.cfg.env === 'production' && ctx.portal?.kind === 'simulated' && process.env.LC_ALLOW_DEMO !== '1') {
    console.error('Refusing to start: LC_ENV=production but no real portal is configured (set LC_PORTAL_URL and LC_PORTAL_KEY). Set LC_ALLOW_DEMO=1 only for a rehearsal that holds no real data.');
    await ctx.stop(); process.exit(1);
  }
  console.log(`MEASUR Live Class on http://localhost:${ctx.port}  services=${ctx.services.length} features=${Object.keys(ctx.registry).length}`);
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await ctx.stop(); process.exit(0); });
  vercelServer = process.env.VERCEL ? ctx.server : undefined;
}
export default vercelServer;
