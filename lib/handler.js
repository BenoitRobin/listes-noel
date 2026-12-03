// Listes de Noël — API (Vercel Function + Turso/libSQL)
'use strict';

const crypto = require('crypto');
const { createClient } = require('@libsql/client');
const seed = require('./seed.json');

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin-noel';
const FAMILY_CODE = process.env.FAMILY_CODE || 'sapin2026';
const SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update('noel|' + ADMIN_PASSWORD + '|' + FAMILY_CODE).digest('hex');
const THEMES = ['tradition', 'nordique', 'epices', 'minuit', 'editorial', 'sapin'];
const STATUSES = ['reserve', 'achete', 'emballe'];

// ---------- Base ----------
let client;
function db() {
  if (!client) {
    client = createClient({
      url: process.env.TURSO_DATABASE_URL || 'file:local.db',
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
  }
  return client;
}

let ready;
function init() {
  if (!ready) ready = (async () => {
    await db().batch([
      `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`,
      `CREATE TABLE IF NOT EXISTS lists (id TEXT PRIMARY KEY, name TEXT NOT NULL, emoji TEXT, intro TEXT DEFAULT '', ord INTEGER DEFAULT 0)`,
      `CREATE TABLE IF NOT EXISTS gifts (id TEXT PRIMARY KEY, list_id TEXT NOT NULL, title TEXT NOT NULL, priority INTEGER DEFAULT 0,
        note TEXT DEFAULT '', links TEXT DEFAULT '[]', price REAL, image TEXT DEFAULT '', multi INTEGER DEFAULT 0, ord INTEGER DEFAULT 0, created_at TEXT)`,
      `CREATE TABLE IF NOT EXISTS reservations (gift_id TEXT NOT NULL, by_name TEXT NOT NULL, by_key TEXT NOT NULL, status TEXT DEFAULT 'reserve',
        note TEXT DEFAULT '', paid REAL, at TEXT, PRIMARY KEY (gift_id, by_key))`,
      `CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT)`,
      `CREATE INDEX IF NOT EXISTS gifts_list ON gifts(list_id)`,
    ], 'write');
    // Cadeaux « hors liste » ajoutés par la famille : auteur (prénom affiché + prénom normalisé)
    for (const col of ['extra_by TEXT', 'extra_key TEXT', 'hidden INTEGER DEFAULT 0']) {
      try { await db().execute(`ALTER TABLE gifts ADD COLUMN ${col}`); } catch (e) { if (!/duplicate column/i.test(e.message)) throw e; }
    }
    const { rows } = await db().execute('SELECT COUNT(*) AS n FROM lists');
    if (Number(rows[0].n) === 0) await seedDb();
  })().catch(e => { ready = null; throw e; });
  return ready;
}

async function seedDb() {
  const stmts = [];
  for (const [k, v] of Object.entries(seed.settings || {})) stmts.push({ sql: 'INSERT OR REPLACE INTO settings VALUES (?, ?)', args: [k, JSON.stringify(v)] });
  seed.lists.forEach((l, i) => {
    stmts.push({ sql: 'INSERT INTO lists (id, name, emoji, intro, ord) VALUES (?, ?, ?, ?, ?)', args: [l.id, l.name, l.emoji || '🎁', l.intro || '', i] });
    (l.gifts || []).forEach((g, j) => {
      stmts.push({
        sql: 'INSERT INTO gifts (id, list_id, title, priority, note, links, price, image, multi, ord, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        args: [uid(), l.id, g.title, g.priority ? 1 : 0, g.note || '', JSON.stringify(g.links || []), g.price ?? null, g.image || '', g.multi ? 1 : 0, j, new Date().toISOString()],
      });
    });
  });
  await db().batch(stmts, 'write');
}

// ---------- Outils ----------
function uid() { return crypto.randomBytes(6).toString('hex'); }
function str(v, max = 500) { return v == null ? '' : String(v).slice(0, max).trim(); }
function num(v) {
  if (v === '' || v == null) return null;
  const n = parseFloat(String(v).replace(',', '.').replace(/[^\d.]/g, ''));
  return isFinite(n) ? Math.round(n * 100) / 100 : null;
}
function cleanUrl(v) { const s = str(v, 2000); if (!s) return ''; return /^https?:\/\//i.test(s) ? s : 'https://' + s; }
// Prénom normalisé : minuscules, accents conservés (Vôvô et Vóvó sont deux personnes)
const keyOf = s => String(s || '').normalize('NFC').toLowerCase().trim();

class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const fail = (code, msg) => { throw new HttpError(code, msg); };

// ---------- Sessions (cookie signé HMAC) ----------
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return body + '.' + crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
}
function verify(token) {
  if (!token || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const good = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (!mac || mac.length !== good.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good))) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}
function getCookie(req, name) {
  for (const c of (req.headers.cookie || '').split(';')) {
    const i = c.indexOf('=');
    if (i > 0 && c.slice(0, i).trim() === name) return decodeURIComponent(c.slice(i + 1).trim());
  }
  return null;
}
function safeEq(a, b) { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }

const attempts = new Map(); // anti-force brute (au mieux, par instance)
function tooMany(ip) { const now = Date.now(); const a = (attempts.get(ip) || []).filter(t => now - t < 600e3); attempts.set(ip, a); return a.length >= 20; }

// ---------- État complet ----------
async function state(sess) {
  const [s, l, g, r] = await db().batch([
    'SELECT key, value FROM settings',
    'SELECT * FROM lists ORDER BY ord, name',
    'SELECT * FROM gifts ORDER BY ord, created_at',
    'SELECT * FROM reservations ORDER BY at',
  ], 'read');
  const settings = { title: 'Nos listes de Noël', theme: 'sapin', snow: true, members: [], admins: [] };
  s.rows.forEach(x => { try { settings[x.key] = JSON.parse(x.value); } catch {} });
  const res = {};
  // La famille ne voit pas qui offre quoi : seules ses propres réservations gardent un nom.
  const admin = sess.role === 'admin'; const me = keyOf(sess.name);
  r.rows.forEach(x => {
    const visible = admin || x.by_key === me;
    (res[x.gift_id] ||= []).push(visible
      ? { by: x.by_name, status: x.status, note: x.note, paid: x.paid, at: x.at }
      : { by: null, status: 'reserve' });
  });
  return {
    me: { name: sess.name, admin: sess.role === 'admin' },
    settings,
    lists: l.rows.map(x => ({ id: x.id, name: x.name, emoji: x.emoji, intro: x.intro, order: Number(x.ord) })),
    // Cadeaux masqués : jamais envoyés à la famille
    gifts: g.rows.filter(x => admin || !x.hidden).map(x => ({
      id: x.id, listId: x.list_id, title: x.title, priority: !!x.priority, note: x.note,
      links: safeJson(x.links, []), price: x.price, image: x.image, multi: !!x.multi, order: Number(x.ord),
      // Hors liste : visible de tous, mais l'auteur n'est montré qu'à l'admin et à lui-même
      extra: !!x.extra_key, addedByMe: !!x.extra_key && x.extra_key === me,
      addedBy: x.extra_key && (admin || x.extra_key === me) ? x.extra_by : null,
      hidden: !!x.hidden,
      reservations: res[x.id] || [],
    })),
  };
}
function safeJson(s, d) { try { return JSON.parse(s); } catch { return d; } }

async function getGift(id) {
  const { rows } = await db().execute({ sql: 'SELECT * FROM gifts WHERE id = ?', args: [id] });
  if (!rows.length) fail(404, 'Cadeau introuvable');
  return rows[0];
}
function giftFields(b, prev = {}) {
  const pick = (k, f, d) => (b[k] !== undefined ? f(b[k]) : prev[k] !== undefined ? prev[k] : d);
  return {
    title: pick('title', v => str(v, 200), ''),
    priority: b.priority !== undefined ? (b.priority ? 1 : 0) : (prev.priority ?? 0),
    note: pick('note', v => str(v, 2000), ''),
    links: b.links !== undefined ? JSON.stringify((Array.isArray(b.links) ? b.links : []).map(cleanUrl).filter(Boolean).slice(0, 6)) : (prev.links ?? '[]'),
    price: b.price !== undefined ? num(b.price) : (prev.price ?? null),
    image: pick('image', v => str(v, 300), ''),
    multi: b.multi !== undefined ? (b.multi ? 1 : 0) : (prev.multi ?? 0),
    hidden: b.hidden !== undefined ? (b.hidden ? 1 : 0) : (prev.hidden ?? 0),
    list_id: pick('listId', v => str(v, 40), prev.list_id),
  };
}

// ---------- Routes ----------
const routes = [];
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler, ...opts });
}

route('POST', '/login', async ({ req, body }) => {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0];
  if (tooMany(ip)) fail(429, 'Trop d’essais, réessayez dans 10 minutes.');
  const name = str(body.name, 40);
  if (!name) fail(400, 'Indiquez votre prénom.');
  let role = null;
  if (body.password && safeEq(body.password, ADMIN_PASSWORD)) role = 'admin';
  else if (body.code && safeEq(keyOf(body.code), keyOf(FAMILY_CODE))) role = 'family';
  if (!role) { attempts.get(ip).push(Date.now()); fail(401, body.password ? 'Mot de passe incorrect.' : 'Code familial incorrect.'); }
  const maxAge = 120 * 86400;
  const secure = (req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
  return { ok: true, _cookie: `noel=${sign({ role, name, exp: Date.now() + maxAge * 1000 })}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}` };
}, { public: true });

// Prénoms affichés sur l'écran de connexion (public : prénoms seulement)
route('GET', '/names', async () => {
  const { rows } = await db().execute("SELECT key, value FROM settings WHERE key IN ('members', 'admins')");
  const out = { members: [], admins: [] };
  rows.forEach(x => { out[x.key] = safeJson(x.value, []); });
  return out;
}, { public: true });
route('POST', '/logout', () => ({ ok: true, _cookie: 'noel=; Path=/; Max-Age=0' }), { public: true });
route('GET', '/state', ({ sess }) => state(sess));

// Réservations : tout le monde
route('POST', '/gifts/:id/reserve', async ({ p, body, sess }) => {
  const g = await getGift(p.id);
  if (g.hidden && sess.role !== 'admin') fail(404, 'Cadeau introuvable');
  const { rows } = await db().execute({ sql: 'SELECT by_name, by_key FROM reservations WHERE gift_id = ?', args: [g.id] });
  const me = keyOf(sess.name);
  if (!rows.some(r => r.by_key === me)) {
    if (!g.multi && rows.length) fail(409, 'Ce cadeau est déjà réservé.');
    await db().execute({
      sql: 'INSERT INTO reservations (gift_id, by_name, by_key, status, note, at) VALUES (?, ?, ?, ?, ?, ?)',
      args: [g.id, sess.name, me, 'reserve', str(body.note, 300), new Date().toISOString()],
    });
  }
  return state(sess);
});
route('DELETE', '/gifts/:id/reserve', async ({ p, body, sess }) => {
  const who = keyOf(sess.role === 'admin' && body.by ? body.by : sess.name);
  const g = await getGift(p.id);
  // Un cadeau hors liste n'existe que par la réservation de son auteur : on le supprime avec elle.
  if (g.extra_key && g.extra_key === who) { await deleteGift(g); return state(sess); }
  await db().execute({ sql: 'DELETE FROM reservations WHERE gift_id = ? AND by_key = ?', args: [p.id, who] });
  return state(sess);
});

// Cadeau hors liste : toute la famille peut en proposer un, déjà réservé à son nom
route('POST', '/lists/:id/extra', async ({ p, body, sess }) => {
  const { rows: ls } = await db().execute({ sql: 'SELECT id FROM lists WHERE id = ?', args: [p.id] });
  if (!ls.length) fail(404, 'Liste introuvable');
  const title = str(body.title, 200); if (!title) fail(400, 'Indiquez ce que vous offrez.');
  const me = keyOf(sess.name);
  const { rows: n } = await db().execute({ sql: 'SELECT COUNT(*) AS n FROM gifts WHERE extra_key = ?', args: [me] });
  if (Number(n[0].n) >= 30) fail(429, 'Vous avez déjà ajouté beaucoup de cadeaux hors liste.');
  const { rows } = await db().execute({ sql: 'SELECT COALESCE(MAX(ord), -1) + 1 AS o FROM gifts WHERE list_id = ?', args: [p.id] });
  const id = uid(); const now = new Date().toISOString(); const link = cleanUrl(body.link);
  await db().batch([
    { sql: 'INSERT INTO gifts (id, list_id, title, priority, note, links, price, image, multi, ord, created_at, extra_by, extra_key) VALUES (?, ?, ?, 0, ?, ?, ?, \'\', 0, ?, ?, ?, ?)',
      args: [id, p.id, title, str(body.note, 1000), JSON.stringify(link ? [link] : []), num(body.price), Number(rows[0].o), now, sess.name, me] },
    { sql: 'INSERT INTO reservations (gift_id, by_name, by_key, status, note, at) VALUES (?, ?, ?, ?, ?, ?)', args: [id, sess.name, me, 'reserve', '', now] },
  ], 'write');
  return state(sess);
});
route('PUT', '/gifts/:id/reserve', async ({ p, body, sess }) => {
  const sets = []; const args = [];
  if (STATUSES.includes(body.status)) { sets.push('status = ?'); args.push(body.status); }
  if (body.note !== undefined) { sets.push('note = ?'); args.push(str(body.note, 300)); }
  if (body.paid !== undefined) { sets.push('paid = ?'); args.push(num(body.paid)); }
  if (sets.length) {
    const r = await db().execute({ sql: `UPDATE reservations SET ${sets.join(', ')} WHERE gift_id = ? AND by_key = ?`, args: [...args, p.id, keyOf(sess.name)] });
    if (!r.rowsAffected) fail(404, 'Pas de réservation à votre nom.');
  }
  return state(sess);
});

// Cadeaux : admin
route('POST', '/gifts', async ({ body, sess }) => {
  const f = giftFields(body);
  if (!f.title) fail(400, 'Le titre est obligatoire.');
  const { rows } = await db().execute({ sql: 'SELECT COALESCE(MAX(ord), -1) + 1 AS o FROM gifts WHERE list_id = ?', args: [f.list_id] });
  await db().execute({
    sql: 'INSERT INTO gifts (id, list_id, title, priority, note, links, price, image, multi, hidden, ord, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    args: [uid(), f.list_id, f.title, f.priority, f.note, f.links, f.price, f.image, f.multi, f.hidden, Number(rows[0].o), new Date().toISOString()],
  });
  return state(sess);
}, { admin: true });
route('PUT', '/gifts/:id', async ({ p, body, sess }) => {
  const prev = await getGift(p.id);
  const f = giftFields(body, prev);
  if (!f.title) fail(400, 'Le titre est obligatoire.');
  await db().execute({
    sql: 'UPDATE gifts SET list_id = ?, title = ?, priority = ?, note = ?, links = ?, price = ?, image = ?, multi = ?, hidden = ? WHERE id = ?',
    args: [f.list_id, f.title, f.priority, f.note, f.links, f.price, f.image, f.multi, f.hidden, p.id],
  });
  if (prev.image && prev.image !== f.image) await dropImage(prev.image);
  return state(sess);
}, { admin: true });
// Suppression : l'admin, ou l'auteur d'un cadeau hors liste
route('DELETE', '/gifts/:id', async ({ p, sess }) => {
  const g = await getGift(p.id);
  if (sess.role !== 'admin' && !(g.extra_key && g.extra_key === keyOf(sess.name))) fail(403, 'Réservé à l’administrateur.');
  await deleteGift(g);
  return state(sess);
});
async function deleteGift(g) {
  await db().batch([
    { sql: 'DELETE FROM reservations WHERE gift_id = ?', args: [g.id] },
    { sql: 'DELETE FROM gifts WHERE id = ?', args: [g.id] },
  ], 'write');
  await dropImage(g.image);
}
route('POST', '/lists/:id/order', async ({ p, body, sess }) => {
  const ids = (body.ids || []).slice(0, 500);
  if (ids.length) await db().batch(ids.map((gid, i) => ({ sql: 'UPDATE gifts SET ord = ? WHERE id = ? AND list_id = ?', args: [i, String(gid), p.id] })), 'write');
  return state(sess);
}, { admin: true });

// Listes : admin
route('POST', '/lists', async ({ body, sess }) => {
  const name = str(body.name, 60); if (!name) fail(400, 'Le nom est obligatoire.');
  const { rows } = await db().execute('SELECT COALESCE(MAX(ord), -1) + 1 AS o FROM lists');
  await db().execute({ sql: 'INSERT INTO lists (id, name, emoji, intro, ord) VALUES (?, ?, ?, ?, ?)', args: [uid(), name, str(body.emoji, 8) || '🎁', str(body.intro, 1000), Number(rows[0].o)] });
  return state(sess);
}, { admin: true });
route('PUT', '/lists/:id', async ({ p, body, sess }) => {
  const sets = []; const args = [];
  if (body.name !== undefined && str(body.name, 60)) { sets.push('name = ?'); args.push(str(body.name, 60)); }
  if (body.emoji !== undefined) { sets.push('emoji = ?'); args.push(str(body.emoji, 8) || '🎁'); }
  if (body.intro !== undefined) { sets.push('intro = ?'); args.push(str(body.intro, 1000)); }
  if (body.order !== undefined) { sets.push('ord = ?'); args.push(parseInt(body.order, 10) || 0); }
  if (sets.length) await db().execute({ sql: `UPDATE lists SET ${sets.join(', ')} WHERE id = ?`, args: [...args, p.id] });
  return state(sess);
}, { admin: true });
route('DELETE', '/lists/:id', async ({ p, sess }) => {
  const { rows } = await db().execute({ sql: 'SELECT image FROM gifts WHERE list_id = ?', args: [p.id] });
  await db().batch([
    { sql: 'DELETE FROM reservations WHERE gift_id IN (SELECT id FROM gifts WHERE list_id = ?)', args: [p.id] },
    { sql: 'DELETE FROM gifts WHERE list_id = ?', args: [p.id] },
    { sql: 'DELETE FROM lists WHERE id = ?', args: [p.id] },
  ], 'write');
  for (const r of rows) await dropImage(r.image);
  return state(sess);
}, { admin: true });

// Réglages : admin
route('PUT', '/settings', async ({ body, sess }) => {
  const stmts = [];
  const put = (k, v) => stmts.push({ sql: 'INSERT OR REPLACE INTO settings VALUES (?, ?)', args: [k, JSON.stringify(v)] });
  if (body.title !== undefined && str(body.title, 80)) put('title', str(body.title, 80));
  if (THEMES.includes(body.theme)) put('theme', body.theme);
  if (body.snow !== undefined) put('snow', !!body.snow);
  // Prénoms proposés à la connexion (famille et administrateurs)
  const names = v => { const seen = new Set(); return (Array.isArray(v) ? v : []).map(x => str(x, 40)).filter(x => x && !seen.has(keyOf(x)) && seen.add(keyOf(x))).slice(0, 80); };
  if (body.members !== undefined) put('members', names(body.members));
  if (body.admins !== undefined) put('admins', names(body.admins));
  if (stmts.length) await db().batch(stmts, 'write');
  return state(sess);
}, { admin: true });

// Sauvegarde JSON : admin
route('GET', '/export', async ({ sess }) => {
  const s = await state(sess); delete s.me;
  return { _download: 'listes-noel-sauvegarde.json', ...s };
}, { admin: true });

// Photos : stockées dans Turso (déjà redimensionnées par le navigateur, ~150 Ko)
route('POST', '/upload', async ({ body }) => {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(body.data || '');
  if (!m) fail(400, 'Image invalide.');
  if (m[2].length > 3.5e6) fail(413, 'Image trop lourde.');
  const id = uid();
  await db().execute({ sql: 'INSERT INTO images (id, mime, data, created_at) VALUES (?, ?, ?, ?)', args: [id, 'image/' + m[1], m[2], new Date().toISOString()] });
  return { image: '/api/img/' + id };
}, { admin: true });
// Image d'illustration depuis un lien marchand : lit la page (og:image, twitter:image, JSON-LD…)
// et renvoie l'image en data URL ; le navigateur la redimensionne puis l'envoie à /upload.
const BROWSER_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
function privateIp(ip) {
  if (ip.includes(':')) { const v = ip.toLowerCase(); return v === '::1' || v === '::' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || (v.startsWith('::ffff:') && privateIp(v.slice(7))); }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
async function safeFetch(url, accept, maxBytes) {
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) fail(400, 'Lien invalide.');
    const addrs = await require('dns').promises.lookup(u.hostname, { all: true }).catch(() => fail(400, 'Site introuvable.'));
    if (!addrs.length || addrs.some(a => privateIp(a.address))) fail(400, 'Lien non autorisé.');
    const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': BROWSER_UA, Accept: accept, 'Accept-Language': 'fr-FR,fr;q=0.9' } })
      .catch(() => fail(502, 'Le site ne répond pas.'));
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { url = new URL(r.headers.get('location'), url).href; continue; }
    if (!r.ok) fail(502, `Le site refuse la lecture (${r.status}).`);
    const chunks = []; let size = 0;
    for await (const c of r.body) { size += c.length; if (size > maxBytes) break; chunks.push(c); }
    return { url, type: r.headers.get('content-type') || '', buf: Buffer.concat(chunks), truncated: size > maxBytes };
  }
  fail(502, 'Trop de redirections.');
}
function findImage(html, base) {
  const attr = (tag, k) => { const m = new RegExp(`\\b${k}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag); return m ? (m[2] ?? m[3]) : ''; };
  const metas = html.match(/<meta\b[^>]*>/gi) || [];
  for (const key of ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']) {
    const t = metas.find(m => (attr(m, 'property') || attr(m, 'name')).toLowerCase() === key);
    if (t && attr(t, 'content')) return new URL(attr(t, 'content').replace(/&amp;/g, '&'), base).href;
  }
  const link = (html.match(/<link\b[^>]*>/gi) || []).find(l => /image_src/i.test(attr(l, 'rel')));
  if (link && attr(link, 'href')) return new URL(attr(link, 'href'), base).href;
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const im = /"image"\s*:\s*(?:\[\s*)?(?:\{[^}]*?"url"\s*:\s*)?"([^"]+)"/.exec(m[1]);
    if (im) return new URL(im[1].replace(/\\\//g, '/'), base).href;
  }
  const amz = /<img[^>]+id="landingImage"[^>]*>/i.exec(html) || /<img[^>]+data-old-hires="[^"]+"[^>]*>/i.exec(html);
  if (amz) { const src = attr(amz[0], 'data-old-hires') || attr(amz[0], 'src'); if (src) return new URL(src, base).href; }
  return null;
}
route('POST', '/link-image', async ({ body }) => {
  const url = cleanUrl(body.url); if (!url) fail(400, 'Lien manquant.');
  let page = await safeFetch(url, 'text/html,application/xhtml+xml,image/*;q=0.8', 1.5e6);
  let img = /^image\//i.test(page.type) ? page : null;
  if (!img) {
    const src = findImage(page.buf.toString('utf8'), page.url);
    if (!src) fail(404, 'Pas d’image trouvée sur cette page.');
    img = await safeFetch(src, 'image/avif,image/webp,image/png,image/jpeg,image/*', 3e6);
  }
  const mime = (img.type.split(';')[0] || '').trim().toLowerCase();
  if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(mime) || img.truncated) fail(415, 'Image illisible ou trop lourde.');
  return { data: `data:${mime};base64,${img.buf.toString('base64')}` };
}, { admin: true });

route('GET', '/img/:id', async ({ p, res }) => {
  const { rows } = await db().execute({ sql: 'SELECT mime, data FROM images WHERE id = ?', args: [p.id] });
  if (!rows.length) fail(404, 'Image introuvable');
  const buf = Buffer.from(rows[0].data, 'base64');
  res.writeHead(200, { 'Content-Type': rows[0].mime, 'Content-Length': buf.length, 'Cache-Control': 'private, max-age=31536000, immutable' });
  res.end(buf);
  return undefined;
});
async function dropImage(img) {
  const m = /^\/api\/img\/([a-f0-9]+)$/.exec(img || '');
  if (m) await db().execute({ sql: 'DELETE FROM images WHERE id = ?', args: [m[1]] });
}

// ---------- Point d'entrée ----------
function readBody(req) {
  if (req.body !== undefined) return Promise.resolve(typeof req.body === 'string' ? safeJson(req.body, {}) : (req.body || {}));
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > 4.5e6) { reject(new HttpError(413, 'Requête trop lourde.')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(chunks.length ? safeJson(Buffer.concat(chunks).toString(), {}) : {}));
    req.on('error', reject);
  });
}
function json(res, code, data, headers = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

module.exports = async function handler(req, res) {
  try {
    const u = new URL(req.url, 'http://x');
    // Sur Vercel, vercel.json réécrit /api/xxx vers /api/index?__path=xxx
    let path = u.searchParams.get('__path');
    path = '/' + (path != null ? path : u.pathname.replace(/^\/api\/?/, '')).replace(/^\/+|\/+$/g, '');
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.re.exec(path); if (!m) continue;
      const p = {}; r.keys.forEach((k, i) => { p[k] = decodeURIComponent(m[i + 1]); });
      const sess = verify(getCookie(req, 'noel'));
      if (!r.public && !sess) fail(401, 'Non connecté.');
      if (r.admin && sess.role !== 'admin') fail(403, 'Réservé à l’administrateur.');
      if (req.method !== 'GET' && !String(req.headers['content-type'] || '').includes('application/json') && req.method !== 'DELETE') fail(415, 'JSON attendu.');
      const body = req.method === 'GET' ? {} : await readBody(req);
      await init();
      const out = await r.handler({ req, res, p, body, sess });
      if (out === undefined) return;
      const headers = {};
      if (out._cookie) { headers['Set-Cookie'] = out._cookie; delete out._cookie; }
      if (out._download) { headers['Content-Disposition'] = `attachment; filename="${out._download}"`; delete out._download; }
      return json(res, 200, out, headers);
    }
    fail(404, 'Route inconnue.');
  } catch (e) {
    if (e instanceof HttpError) return json(res, e.code, { error: e.message });
    console.error(e);
    return json(res, 500, { error: 'Erreur serveur.' });
  }
};
module.exports.init = init;
