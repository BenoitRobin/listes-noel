/* Listes de Noël — interface (JS sans dépendance) */
'use strict';

let S = null;               // état renvoyé par le serveur
const ui = { filter: 'all', loginTab: 'family' };
const $ = (sel, el = document) => el.querySelector(sel);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Prénom normalisé : minuscules, accents conservés (Vôvô et Vóvó sont deux personnes)
const keyOf = s => String(s || '').normalize('NFC').toLowerCase().trim();
const euro = n => n == null || n === '' ? '' : Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: Number(n) % 1 ? 2 : 0 });
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'lien'; } };
const STATUS = { reserve: 'Réservé', achete: 'Acheté', emballe: 'Emballé 🎀' };
const THEMES = {
  tradition: { name: 'Tradition', desc: 'Rouge, vert sapin et or, typographie élégante.', sw: 'linear-gradient(135deg,#8e1b1b 0 60%,#1f5640 60% 80%,#c99a3b 80%)', e: '🎄' },
  nordique: { name: 'Nuit nordique', desc: 'Bleu nuit, blanc neige et touches de rouge.', sw: 'linear-gradient(135deg,#0d2238 0 65%,#9cc4e4 65% 85%,#c23b3b 85%)', e: '❄️' },
  epices: { name: 'Pain d’épices', desc: 'Kraft, rouge brique et esprit fait-main.', sw: 'repeating-linear-gradient(-45deg,#a3412a 0 10px,#9a3a24 10px 20px)', e: '🍪' },
  minuit: { name: 'Minuit', modern: true, desc: 'Mode sombre, noir profond, une seule touche de rouge.', sw: 'linear-gradient(135deg,#0e0f12 0 70%,#e0312b 70% 78%,#0e0f12 78%)', e: 'Aa' },
  editorial: { name: 'Éditorial', modern: true, desc: 'Papier blanc cassé, grand titre à empattements, vermillon.', sw: 'linear-gradient(135deg,#f4f1ea 0 70%,#d6401f 70% 76%,#f4f1ea 76%)', e: 'Aa', c: '#111' },
  sapin: { name: 'Sapin', modern: true, desc: 'Aplats vert sapin et crème, typo géométrique.', sw: 'linear-gradient(135deg,#123c2f 0 65%,#f2ead8 65% 85%,#e9a23b 85%)', e: 'Aa' },
};
const emo = x => `<span class="emo">${esc(x)}</span>`;
const ICONS = {
  list: '<path d="M20 12v9H4v-9M2 7h20v5H2zM12 21V7M12 7c-2-4-6-4-6-1.5S10 7 12 7zm0 0c2-4 6-4 6-1.5S14 7 12 7z"/>',
  me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  who: '<path d="M9 4h6v3H9zM6 5H5v16h14V5h-1M8 11h8M8 15h5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
};
const icon = k => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;

// ---------- API ----------
async function api(method, path, body) {
  const r = await fetch('/api/' + path, {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== 'login') { S = null; render(); throw new Error('Session expirée'); }
  if (!r.ok) throw new Error(data.error || 'Erreur ' + r.status);
  if (data.lists && data.gifts) { S = data; applyTheme(); }
  return data;
}
async function act(promise, okMsg) {
  try { await promise; if (okMsg) toast(okMsg); render(); }
  catch (e) { toast('⚠️ ' + e.message); }
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- Thème & neige ----------
function currentTheme() { return (S && S.settings.theme) || 'sapin'; }
function applyTheme() {
  document.documentElement.dataset.theme = currentTheme();
  document.documentElement.classList.toggle('modern', !!(THEMES[currentTheme()] || {}).modern);
  const c = getComputedStyle(document.documentElement).getPropertyValue(currentTheme() === 'nordique' || !(THEMES[currentTheme()] || {}).modern ? '--primary' : (currentTheme() === 'sapin' ? '--primary' : '--bg')).trim();
  $('meta[name=theme-color]').setAttribute('content', c || '#8e1b1b');
  if (S) document.title = S.settings.title;
  snow(S ? S.settings.snow !== false : true);
}
let snowRaf = null;
function snow(on) {
  const cv = $('#snow'); const ctx = cv.getContext('2d');
  if (!on) { cancelAnimationFrame(snowRaf); snowRaf = null; ctx.clearRect(0, 0, cv.width, cv.height); return; }
  if (snowRaf) return;
  let flakes = [];
  const resize = () => { cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; flakes = Array.from({ length: Math.min(70, innerWidth / 12) }, () => mk(true)); };
  const mk = any => ({ x: Math.random() * cv.width, y: any ? Math.random() * cv.height : -10, r: (Math.random() * 2.2 + .8) * devicePixelRatio, s: Math.random() * .6 + .3, w: Math.random() * 6.28 });
  addEventListener('resize', resize); resize();
  const tick = () => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    const dark = ['nordique', 'minuit'].includes(currentTheme());
    ctx.fillStyle = dark ? 'rgba(160,190,220,.55)' : 'rgba(200,180,160,.45)';
    for (const f of flakes) {
      f.y += f.s * devicePixelRatio; f.w += .01; f.x += Math.sin(f.w) * .3 * devicePixelRatio;
      if (f.y > cv.height + 10) Object.assign(f, mk(false));
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill();
    }
    snowRaf = requestAnimationFrame(tick);
  };
  tick();
}

// ---------- Routage ----------
function route() {
  const h = location.hash.replace(/^#\/?/, '').split('/');
  return { view: h[0] || 'home', id: h[1] };
}
addEventListener('hashchange', () => { ui.filter = 'all'; render(); scrollTo(0, 0); });

function render() {
  if (!S) return renderLogin();
  const r = route();
  let html;
  if (r.view === 'l') html = viewList(r.id);
  else if (r.view === 'moi') html = viewMine();
  else if (r.view === 'qui' && S.me.admin) html = viewWho();
  else if (r.view === 'reglages' && S.me.admin) html = viewSettings();
  else html = viewHome();
  app.innerHTML = html + tabbar(r.view);
  app.classList.toggle('is-admin', S.me.admin);
}

function hero(title, sub, back) {
  return `<header class="hero"><div class="wrap">
    <div class="top">${back ? `<a class="back no-print" href="${back}">← Retour</a>` : `<span>${emo('🎄')} Joyeux Noël</span>`}
      <button class="who no-print" data-act="logout" title="Se déconnecter">${S.me.admin ? emo('👑') + ' ' : ''}${esc(S.me.name)} · Déconnexion</button></div>
    <h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}
  </div></header><div class="garland"></div>`;
}
function tabbar(v) {
  const t = (href, ic, label, on) => `<a href="${href}" class="${on ? 'on' : ''}"><span>${ic}</span>${label}</a>`;
  return `<nav class="tabbar no-print">${t('#/', icon('list'), 'Listes', v === 'home' || v === 'l')}${t('#/moi', icon('me'), 'Mes cadeaux', v === 'moi')}${S.me.admin ? t('#/qui', icon('who'), 'Qui offre quoi', v === 'qui') : ''}${S.me.admin ? t('#/reglages', icon('gear'), 'Réglages', v === 'reglages') : ''}</nav>`;
}

// ---------- Connexion ----------
function renderLogin() {
  if (!ui.names) { ui.names = { members: [], admins: [] }; fetch('/api/names').then(r => r.json()).then(n => { if (n.members) { ui.names = n; if (!S) renderLogin(); } }).catch(() => {}); }
  const saved = $('#ln')?.value || localStorage.getItem('noel-name') || '';
  // Prénoms proposés (Réglages) : liste déroulante + « Autre… » ; sans liste, saisie libre
  const names = ui.loginTab === 'family' ? ui.names.members : ui.names.admins;
  const inList = names.some(n => keyOf(n) === keyOf(saved));
  const other = !names.length || ui.otherName;
  const nameField = names.length
    ? `<select id="lsel" aria-label="Votre prénom" required><option value="" ${!inList && !other ? 'selected' : ''} disabled>Choisissez votre prénom</option>
        ${names.map(n => `<option ${!other && keyOf(n) === keyOf(saved) ? 'selected' : ''}>${esc(n)}</option>`).join('')}
        <option value="__autre" ${other ? 'selected' : ''}>Autre…</option></select>
       <input id="ln" type="${other ? 'text' : 'hidden'}" name="name" autocomplete="given-name" value="${esc(other ? '' : inList ? names.find(n => keyOf(n) === keyOf(saved)) : '')}" required placeholder="Votre prénom" style="margin-top:8px">`
    : `<input id="ln" type="text" name="name" autocomplete="given-name" value="${esc(saved)}" required placeholder="ex. Mamie Jeanne">`;
  app.innerHTML = `<div class="login">
    <button type="button" class="tree" data-tab="${ui.loginTab === 'family' ? 'admin' : 'family'}" aria-label="Noël">${emo('🎄')}<span class="mark">Noël</span></button>
    <h1>Listes de Noël</h1>
    <p class="muted" style="text-align:center;margin:0">Pour voir les listes et réserver un cadeau.</p>
    <form class="card" id="login" style="margin-top:20px">
      <label for="${names.length ? 'lsel' : 'ln'}">Votre prénom</label>
      ${nameField}
      ${ui.loginTab === 'family'
        ? `<label for="lc">Code familial</label><input id="lc" type="text" name="code" autocomplete="off" autocapitalize="none" required>`
        : `<label for="lp">Mot de passe administrateur</label><input id="lp" type="password" name="password" autocomplete="current-password" required>`}
      <div class="err" id="lerr"></div>
      <button class="btn primary" style="width:100%;margin-top:6px">Entrer</button>
    </form>
    </div>`;
  const code = new URLSearchParams(location.search).get('code');
  if (code && $('#lc')) $('#lc').value = code;
}
document.addEventListener('submit', async e => {
  if (e.target.id !== 'login') return;
  e.preventDefault();
  const f = new FormData(e.target); const body = Object.fromEntries(f);
  try {
    await api('POST', 'login', body);
    localStorage.setItem('noel-name', body.name);
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);
    await api('GET', 'state'); render();
  } catch (err) { $('#lerr').textContent = err.message; }
});

// ---------- Accueil ----------
function giftsOf(listId) { return S.gifts.filter(g => g.listId === listId).sort((a, b) => a.order - b.order); }
function isTaken(g) { return !g.multi && g.reservations.length > 0; }
function myRes(g) { return g.reservations.find(r => keyOf(r.by) === keyOf(S.me.name)); }

function viewHome() {
  const cards = S.lists.map(l => {
    const gs = giftsOf(l.id).filter(g => !g.hidden); const taken = gs.filter(g => g.reservations.length).length;
    const pct = gs.length ? Math.round(taken / gs.length * 100) : 0;
    return `<a class="card list-card" href="#/l/${l.id}">
      <div class="emoji">${emo(l.emoji)}<span class="ini">${esc(l.name.slice(0, 1))}</span></div><h2>${esc(l.name)}</h2>
      <div class="muted small">${gs.length} idée${gs.length > 1 ? 's' : ''} · ${taken} réservée${taken > 1 ? 's' : ''}</div>
      <div class="progress"><i style="width:${pct}%"></i></div></a>`;
  }).join('');
  const mine = S.gifts.filter(myRes).length;
  return hero(esc(S.settings.title), `Bonjour ${esc(S.me.name)} ! Choisissez une liste, puis appuyez sur « Je m’en occupe ».` + (mine ? ` Vous gérez déjà ${mine} cadeau${mine > 1 ? 'x' : ''}.` : ''))
    + `<main class="wrap"><div class="lists">${cards || '<p class="muted">Aucune liste pour l’instant.</p>'}</div>
       ${S.me.admin ? `<button class="btn ghost no-print" data-act="new-list">＋ Nouvelle liste</button>` : ''}</main>`;
}

// ---------- Une liste ----------
function viewList(id) {
  const l = S.lists.find(x => x.id === id);
  if (!l) return hero('Liste introuvable', '', '#/') + '<main class="wrap"><p>Cette liste n’existe plus.</p></main>';
  let gs = giftsOf(id);
  const counts = { all: gs.length, free: gs.filter(g => !isTaken(g)).length, prio: gs.filter(g => g.priority).length };
  if (ui.filter === 'free') gs = gs.filter(g => !isTaken(g));
  if (ui.filter === 'prio') gs = gs.filter(g => g.priority);
  // priorités d'abord
  gs = [...gs].sort((a, b) => (b.priority - a.priority) || (a.order - b.order));
  const chip = (k, label) => `<button class="chip ${ui.filter === k ? 'on' : ''}" data-act="filter" data-v="${k}">${label} · ${counts[k]}</button>`;
  return hero(`${emo(l.emoji)} ${esc(l.name)}`, '', '#/')
    + `<main class="wrap">
      ${l.intro ? `<p class="intro">${esc(l.intro)}</p>` : ''}
      <div class="toolbar">${chip('all', 'Tout')}${chip('free', 'Disponibles')}${counts.prio ? chip('prio', '★ Priorités') : ''}
        <button class="chip" data-act="print">Exporter en PDF</button>
        ${S.me.admin ? `<button class="chip" data-act="edit-list" data-id="${l.id}">Modifier la liste</button>` : ''}</div>
      <div class="gifts">${gs.map(giftCard).join('') || '<p class="muted">Rien ici pour le moment.</p>'}</div>
      <div class="extra-cta no-print"><p class="muted small">Vous offrez quelque chose qui n’est pas dans la liste ? Ajoutez-le pour éviter les doublons.</p>
        <button class="btn ghost" data-act="new-extra" data-list="${l.id}">＋ J’offre autre chose</button></div>
      </main>
      ${S.me.admin ? `<button class="btn primary fab no-print" data-act="new-gift" data-list="${l.id}" aria-label="Ajouter un cadeau">＋</button>` : ''}`;
}

function giftCard(g) {
  const mine = myRes(g); const taken = isTaken(g);
  const res = g.reservations;
  let status;
  if (mine) status = `<span class="badge ${mine.status === 'reserve' ? 'res' : mine.status}">✓ Vous</span> ` + res.filter(r => r !== mine).map(r => `<span class="badge">${r.by ? esc(r.by) : 'Une autre personne'}</span>`).join(' ');
  else if (!res.length) status = `<span class="badge free">Disponible</span>`;
  else if (!S.me.admin) status = `<span class="badge res">${g.multi ? `Déjà choisi par ${res.length} personne${res.length > 1 ? 's' : ''}` : 'Déjà réservé'}</span>`;
  else status = res.filter(r => r !== mine).map(r => `<span class="badge ${r.status === 'reserve' ? 'res' : r.status}">${esc(keyOf(r.by) === keyOf(S.me.name) ? 'Vous' : r.by)} · ${STATUS[r.status] || 'Réservé'}</span>`).join(' ');
  let actions;
  if (mine) {
    actions = `<select class="status" data-act="status" data-id="${g.id}" aria-label="Statut">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${mine.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <button class="btn sm ghost" data-act="${g.addedByMe ? 'del-extra' : 'unreserve'}" data-id="${g.id}">${g.addedByMe ? 'Retirer' : 'Annuler'}</button>`;
  } else if (!taken) {
    actions = `<button class="btn sm accent" data-act="reserve" data-id="${g.id}">Je m’en occupe${g.multi && res.length ? ' aussi' : ''}</button>`;
  } else actions = '';
  return `<article class="gift ${res.length ? 'taken' : ''} ${mine ? 'mine' : ''} ${g.hidden ? 'is-hidden' : ''}" id="g-${g.id}">
    <div class="pic">${g.image ? `<img src="${esc(g.image)}" alt="" loading="lazy">` : `${emo('🎁')}<span class="ini">${esc(g.title.replace(/^[^\p{L}\d]+/u, '').slice(0, 1))}</span>`}</div>
    <div>
      <h3>${g.priority ? '<span class="star" title="Prioritaire">★</span> ' : ''}${esc(g.title)}</h3>
      <div class="meta">${g.hidden ? '<span class="badge hid">Masqué</span>' : ''}${g.extra ? `<span class="badge extra">Hors liste${g.addedBy && !g.addedByMe ? ' · ajouté par ' + esc(g.addedBy) : ''}</span>` : ''}${g.price != null ? `<span class="price">≈ ${euro(g.price)}</span>` : ''}${g.multi ? '<span>👥 Plusieurs personnes peuvent l’offrir</span>' : ''}</div>
      ${g.note ? `<p class="note">${esc(g.note)}</p>` : ''}
      ${g.links.length ? `<div class="links">${g.links.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">🔗 ${esc(host(u))}</a>`).join('')}</div>` : ''}
    </div>
    <div class="actions">${status}<span class="grow"></span>${actions}</div>
    ${S.me.admin ? `<button class="btn icon edit-btn no-print" data-act="edit-gift" data-id="${g.id}" aria-label="Modifier">${emo('✏️')}<svg class="pen" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button>` : ''}
  </article>`;
}

// ---------- Mes cadeaux (budget) ----------
function viewMine() {
  const mine = S.gifts.map(g => ({ g, r: myRes(g) })).filter(x => x.r);
  const total = mine.reduce((s, x) => s + (x.r.paid ?? x.g.price ?? 0), 0);
  const bought = mine.filter(x => x.r.status !== 'reserve').length;
  const wrapped = mine.filter(x => x.r.status === 'emballe').length;
  const byList = S.lists.map(l => ({ l, items: mine.filter(x => x.g.listId === l.id) })).filter(x => x.items.length);
  return hero('Mes cadeaux', 'Ce que vous avez réservé, avec votre budget et l’avancement.')
    + `<main class="wrap">
      <div class="stats"><div class="stat"><b>${euro(total) || '0 €'}</b><span>Budget estimé</span></div>
        <div class="stat"><b>${bought}/${mine.length}</b><span>Achetés</span></div>
        <div class="stat"><b>${wrapped}/${mine.length}</b><span>Emballés</span></div></div>
      ${byList.map(({ l, items }) => `<section class="section card"><h2>${emo(l.emoji)} ${esc(l.name)}</h2>
        ${items.map(({ g, r }) => `<div class="line"><div class="t"><b>${esc(g.title)}</b>
          <span class="muted small">${g.extra ? 'Hors liste · ' : ''}${g.price != null ? 'Prix indicatif ' + euro(g.price) : 'Pas de prix indiqué'}</span></div>
          <input type="text" inputmode="decimal" class="no-print" style="width:88px;padding:8px" placeholder="Payé €" value="${r.paid ?? ''}" data-act="paid" data-id="${g.id}" aria-label="Prix payé">
          <select class="status" data-act="status" data-id="${g.id}">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`).join('')}
      </section>`).join('') || '<p class="card">Vous n’avez encore rien réservé. Allez voir les <a href="#/">listes</a> !</p>'}
      ${mine.length ? '<button class="btn ghost no-print" data-act="print">Exporter en PDF</button>' : ''}
      </main>`;
}

// ---------- Qui offre quoi ----------
function viewWho() {
  const givers = {};
  S.gifts.forEach(g => g.reservations.forEach(r => { (givers[r.by] ||= []).push({ g, r }); }));
  const names = Object.keys(givers).sort((a, b) => a.localeCompare(b, 'fr'));
  const listName = id => { const l = S.lists.find(x => x.id === id); return l ? `${l.emoji} ${l.name}` : ''; };
  const free = S.lists.map(l => ({ l, n: giftsOf(l.id).filter(g => !g.hidden && !g.reservations.length).length }));
  return hero('Qui offre quoi', 'Pour éviter les doublons et s’organiser entre nous.')
    + `<main class="wrap">
      <div class="toolbar"><button class="chip" data-act="print">Exporter en PDF</button></div>
      <section class="section card"><h2>Encore disponibles</h2>
        ${free.map(({ l, n }) => `<div class="line"><div class="t"><a href="#/l/${l.id}"><b>${emo(l.emoji)} ${esc(l.name)}</b></a></div><span class="badge ${n ? 'free' : ''}">${n} cadeau${n > 1 ? 'x' : ''}</span></div>`).join('')}
      </section>
      ${names.map(n => {
        const items = givers[n]; const tot = items.reduce((s, x) => s + (x.r.paid ?? x.g.price ?? 0), 0);
        return `<section class="section card"><h2>${esc(n)} <span class="muted small" style="font-family:var(--body-font)">${items.length} cadeau${items.length > 1 ? 'x' : ''}${tot ? ' · ≈ ' + euro(tot) : ''}</span></h2>
          ${items.map(({ g, r }) => `<div class="line"><div class="t"><b>${esc(g.title)}</b><span class="muted small">pour ${esc(listName(g.listId))}${g.extra ? ' · hors liste' : ''}</span></div>
            <span class="badge ${r.status === 'reserve' ? 'res' : r.status}">${STATUS[r.status]}</span>
            ${S.me.admin && keyOf(n) !== keyOf(S.me.name) ? `<button class="btn sm ghost no-print" data-act="admin-unreserve" data-id="${g.id}" data-by="${esc(n)}" title="Retirer cette réservation">✕</button>` : ''}</div>`).join('')}
        </section>`;
      }).join('') || '<p class="card">Personne n’a encore réservé de cadeau.</p>'}
      </main>`;
}

// ---------- Réglages (admin) ----------
function viewSettings() {
  const share = location.origin + '/';
  return hero('Réglages', 'Apparence, listes et sauvegarde.')
    + `<main class="wrap">
      <section class="section"><h2>Apparence</h2>
        <p class="small muted">Classiques en haut, modernes en bas.</p>
        <div class="themes">${Object.entries(THEMES).map(([k, t]) => `<button class="theme-pick ${currentTheme() === k ? 'on' : ''}" data-act="theme" data-v="${k}">
          <div class="sw" style="background:${t.sw};color:${t.c || '#fff'}">${t.e}</div><div class="tx"><b>${t.name}</b>${t.desc}</div></button>`).join('')}</div>
        <label class="check"><input type="checkbox" data-act="snow" ${S.settings.snow !== false ? 'checked' : ''}> Faire tomber la neige</label>
        <label for="st">Titre du site</label>
        <div class="row"><input id="st" type="text" class="grow" value="${esc(S.settings.title)}" style="width:auto"><button class="btn" data-act="save-title">Enregistrer</button></div>
      </section>
      <section class="section card"><h2>Listes</h2>
        ${S.lists.map((l, i) => `<div class="line"><div class="t"><b>${emo(l.emoji)} ${esc(l.name)}</b><span class="muted small">${giftsOf(l.id).length} cadeaux</span></div>
          <button class="btn sm ghost" data-act="move-list" data-id="${l.id}" data-d="-1" ${i ? '' : 'disabled'} aria-label="Monter">↑</button>
          <button class="btn sm ghost" data-act="move-list" data-id="${l.id}" data-d="1" ${i < S.lists.length - 1 ? '' : 'disabled'} aria-label="Descendre">↓</button>
          <button class="btn sm" data-act="edit-list" data-id="${l.id}">Modifier</button></div>`).join('')}
        <button class="btn ghost" style="margin-top:10px" data-act="new-list">＋ Nouvelle liste</button>
      </section>
      <section class="section card"><h2>Prénoms à la connexion</h2>
        <p class="small">Un prénom par ligne. Ils sont proposés dans une liste sur l’écran de connexion (« Autre… » reste possible). Laissez vide pour une saisie libre.</p>
        <label for="smem">Famille</label><textarea id="smem" rows="6" placeholder="Mamie Jeanne&#10;Tonton Paul">${esc((S.settings.members || []).join('\n'))}</textarea>
        <label for="sadm">Administrateurs</label><textarea id="sadm" rows="2">${esc((S.settings.admins || []).join('\n'))}</textarea>
        <button class="btn" style="margin-top:10px" data-act="save-names">Enregistrer les prénoms</button>
      </section>
      <section class="section card"><h2>Partager</h2>
        <p class="small">Envoyez ce lien à la famille avec le code familial (défini dans Vercel, variable <code>FAMILY_CODE</code>).</p>
        <div class="row"><input type="text" readonly value="${esc(share)}" class="grow" style="width:auto"><button class="btn" data-act="copy" data-v="${esc(share)}">Copier</button></div>
      </section>
      <section class="section card"><h2>Sauvegarde</h2>
        <p class="small">Télécharge toutes les listes et réservations au format JSON.</p>
        <a class="btn" href="/api/export" download>Télécharger la sauvegarde</a>
      </section>
      <section class="section card"><h2>Images</h2>
        <p class="small">Cherche une image sur la page du premier lien de chaque cadeau qui n’a pas encore de photo.</p>
        <button class="btn" data-act="fill-images">Compléter les images depuis les liens</button>
      </section>
      <button class="btn danger" data-act="logout">Se déconnecter</button>
      </main>`;
}

// ---------- Modales ----------
function modal(html) {
  $('#modal-root').innerHTML = `<div class="modal-bg" data-act="close-bg"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  document.body.style.overflow = 'hidden';
  const f = $('#modal-root input[type=text]'); if (f && !('ontouchstart' in window)) f.focus();
}
function closeModal() { $('#modal-root').innerHTML = ''; document.body.style.overflow = ''; }

function giftForm(g, listId) {
  g = g || { title: '', priority: false, note: '', links: [], price: null, image: '', multi: false, listId };
  modal(`<form id="gift-form" data-id="${g.id || ''}">
    <h2>${g.id ? 'Modifier le cadeau' : 'Nouveau cadeau'}</h2>
    <label for="gt">Titre</label><input id="gt" type="text" name="title" required value="${esc(g.title)}">
    <label>Photo</label>
    <div class="photo-edit"><div class="pic" id="gpic">${g.image ? `<img src="${esc(g.image)}" alt="">` : '📷'}</div>
      <div class="row"><label class="btn sm" style="margin:0">Choisir / prendre<input type="file" accept="image/*" id="gfile" hidden></label>
      <button type="button" class="btn sm ghost ${g.image ? '' : 'hidden'}" id="gnopic">Retirer</button></div></div>
    <input type="hidden" name="image" value="${esc(g.image)}">
    <label for="gp">Prix indicatif (€)</label><input id="gp" type="text" inputmode="decimal" name="price" value="${g.price ?? ''}">
    <label for="gl">Liens (un par ligne)</label><textarea id="gl" name="links" rows="3" placeholder="https://…">${esc(g.links.join('\n'))}</textarea>
    <button type="button" class="btn sm ghost" id="glimg" style="margin-top:6px">Image depuis le lien</button>
    <label for="gn">Note (taille, couleur, magasin…)</label><textarea id="gn" name="note">${esc(g.note)}</textarea>
    <label class="check"><input type="checkbox" name="priority" ${g.priority ? 'checked' : ''}> ★ Prioritaire</label>
    <label class="check"><input type="checkbox" name="multi" ${g.multi ? 'checked' : ''}> 👥 Plusieurs personnes peuvent l’offrir</label>
    <label class="check"><input type="checkbox" name="hidden" ${g.hidden ? 'checked' : ''}> Masquer (la famille ne le voit plus)</label>
    <label for="glist">Liste</label><select id="glist" name="listId">${S.lists.map(l => `<option value="${l.id}" ${l.id === g.listId ? 'selected' : ''}>${esc(l.emoji)} ${esc(l.name)}</option>`).join('')}</select>
    ${g.id ? `<label>Ordre</label><div class="row"><button type="button" class="btn sm ghost" data-act="move-gift" data-id="${g.id}" data-d="-1">↑ Monter</button><button type="button" class="btn sm ghost" data-act="move-gift" data-id="${g.id}" data-d="1">↓ Descendre</button></div>` : ''}
    <div class="foot">${g.id ? `<button type="button" class="btn danger" data-act="del-gift" data-id="${g.id}">Supprimer</button>` : ''}
      <span class="grow"></span><button type="button" class="btn ghost" data-act="close">Annuler</button><button class="btn primary">Enregistrer</button></div>
  </form>`);
}
// Cadeau hors liste (famille) : quoi et pour qui. Il est réservé d'office au nom de l'auteur.
function extraForm(listId) {
  modal(`<form id="extra-form">
    <h2>J’offre autre chose</h2>
    <label for="xt">Quoi ?</label><input id="xt" type="text" name="title" required maxlength="200" placeholder="ex. Puzzle 1000 pièces">
    <label for="xw">Pour qui ?</label><select id="xw" name="listId">${S.lists.map(l => `<option value="${l.id}" ${l.id === listId ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
    <div class="foot"><span class="grow"></span><button type="button" class="btn ghost" data-act="close">Annuler</button><button class="btn primary">Ajouter</button></div>
  </form>`);
}
function listForm(l) {
  l = l || { name: '', emoji: '🎁', intro: '' };
  modal(`<form id="list-form" data-id="${l.id || ''}">
    <h2>${l.id ? 'Modifier la liste' : 'Nouvelle liste'}</h2>
    <label for="ln2">Pour qui ?</label><input id="ln2" type="text" name="name" required value="${esc(l.name)}">
    <label for="le">Emoji</label><input id="le" type="text" name="emoji" value="${esc(l.emoji)}" style="width:90px">
    <label for="li">Mot d’introduction (facultatif)</label><textarea id="li" name="intro">${esc(l.intro)}</textarea>
    <div class="foot">${l.id ? `<button type="button" class="btn danger" data-act="del-list" data-id="${l.id}">Supprimer</button>` : ''}
      <span class="grow"></span><button type="button" class="btn ghost" data-act="close">Annuler</button><button class="btn primary">Enregistrer</button></div>
  </form>`);
}

document.addEventListener('submit', async e => {
  const f = e.target;
  if (f.id === 'gift-form') {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    const body = { title: d.title, price: d.price, note: d.note, image: d.image, listId: d.listId,
      links: d.links.split(/\s*\n\s*/).filter(Boolean), priority: !!d.priority, multi: !!d.multi, hidden: !!d.hidden };
    const id = f.dataset.id;
    try { await api(id ? 'PUT' : 'POST', id ? 'gifts/' + id : 'gifts', body); closeModal(); toast(id ? 'Cadeau modifié' : 'Cadeau ajouté'); render(); }
    catch (err) { toast('⚠️ ' + err.message); }
  }
  if (f.id === 'extra-form') {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    try {
      await api('POST', `lists/${d.listId}/extra`, { title: d.title }); closeModal(); toast('C’est noté, merci !');
      if (route().id !== d.listId) location.hash = '#/l/' + d.listId; else render();
    } catch (err) { toast('⚠️ ' + err.message); }
  }
  if (f.id === 'list-form') {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f)); const id = f.dataset.id;
    try { await api(id ? 'PUT' : 'POST', id ? 'lists/' + id : 'lists', d); closeModal(); toast('Liste enregistrée'); render(); }
    catch (err) { toast('⚠️ ' + err.message); }
  }
});

// Photo : redimensionnée dans le navigateur avant envoi
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.id === 'gfile' && t.files[0]) {
    const pic = $('#gpic'); pic.textContent = '⏳';
    try {
      const data = await shrink(t.files[0], 900);
      const { image } = await api('POST', 'upload', { data });
      $('#gift-form [name=image]').value = image;
      pic.innerHTML = `<img src="${esc(image)}" alt="">`; $('#gnopic').classList.remove('hidden');
    } catch (err) { pic.textContent = '📷'; toast('⚠️ ' + err.message); }
  }
  if (t.id === 'gl') fillFromLink(true);
  if (t.id === 'lsel') {
    ui.otherName = t.value === '__autre';
    const ln = $('#ln'); ln.type = ui.otherName ? 'text' : 'hidden'; ln.value = ui.otherName ? '' : t.value;
    if (ui.otherName) ln.focus();
  }
  if (t.dataset.act === 'status') act(api('PUT', `gifts/${t.dataset.id}/reserve`, { status: t.value }), 'Statut mis à jour');
  if (t.dataset.act === 'paid') act(api('PUT', `gifts/${t.dataset.id}/reserve`, { paid: t.value }), 'Montant enregistré');
  if (t.dataset.act === 'snow') act(api('PUT', 'settings', { snow: t.checked }));
});
// Image d'illustration depuis le premier lien : le serveur lit la page, le navigateur redimensionne et envoie.
async function imageFromLink(url) {
  const { data } = await api('POST', 'link-image', { url });
  const blob = await (await fetch(data)).blob();
  const { image } = await api('POST', 'upload', { data: await shrink(blob, 900) });
  return image;
}
async function fillFromLink(auto) {
  const f = $('#gift-form'); if (!f) return;
  const url = $('#gl').value.split(/\s*\n\s*/).find(Boolean);
  if (!url) { if (!auto) toast('Ajoutez d’abord un lien'); return; }
  if (auto && f.image.value) return;
  const pic = $('#gpic'); const before = pic.innerHTML; pic.textContent = '⏳';
  try {
    const image = await imageFromLink(url);
    if (!$('#gift-form')) return;
    f.image.value = image; pic.innerHTML = `<img src="${esc(image)}" alt="">`; $('#gnopic').classList.remove('hidden');
    if (auto) toast('Image récupérée depuis le lien');
  } catch (err) { pic.innerHTML = before; toast('⚠️ ' + err.message + (auto ? ' Ajoutez une photo à la main.' : '')); }
}
// Réglages : complète les cadeaux qui ont un lien mais pas de photo
async function fillMissingImages(btn) {
  const todo = S.gifts.filter(g => !g.image && g.links.length);
  if (!todo.length) return toast('Tous les cadeaux avec un lien ont déjà une image');
  let ok = 0; btn.disabled = true;
  for (const [i, g] of todo.entries()) {
    btn.textContent = `Recherche ${i + 1}/${todo.length}…`;
    try { const image = await imageFromLink(g.links[0]); await api('PUT', 'gifts/' + g.id, { image }); ok++; } catch {}
  }
  btn.disabled = false; btn.textContent = 'Compléter les images depuis les liens';
  toast(`${ok} image${ok > 1 ? 's' : ''} ajoutée${ok > 1 ? 's' : ''} sur ${todo.length}`); render();
}
function shrink(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', .82));
    };
    img.onerror = () => reject(new Error('Format d’image non pris en charge'));
    img.src = url;
  });
}

// ---------- Clics ----------
document.addEventListener('click', async e => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { ui.loginTab = tab.dataset.tab; ui.otherName = false; $('#ln') && ($('#ln').value = ''); renderLogin(); return; }
  if (e.target.id === 'glimg') { fillFromLink(false); return; }
  if (e.target.id === 'gnopic') { $('#gift-form [name=image]').value = ''; $('#gpic').textContent = '📷'; e.target.classList.add('hidden'); return; }
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act, id = el.dataset.id;
  if (el.tagName === 'SELECT' || el.tagName === 'INPUT') return;
  switch (a) {
    case 'close-bg': if (e.target === el) closeModal(); break;
    case 'close': closeModal(); break;
    case 'filter': ui.filter = el.dataset.v; render(); break;
    case 'print': window.print(); break;
    case 'reserve': act(api('POST', `gifts/${id}/reserve`, {}), 'C’est noté, merci !'); break;
    case 'unreserve': if (confirm('Annuler votre réservation ?')) act(api('DELETE', `gifts/${id}/reserve`, {}), 'Réservation annulée'); break;
    case 'admin-unreserve': if (confirm(`Retirer la réservation de ${el.dataset.by} ?`)) act(api('DELETE', `gifts/${id}/reserve`, { by: el.dataset.by }), 'Réservation retirée'); break;
    case 'new-gift': giftForm(null, el.dataset.list); break;
    case 'save-names': {
      const lines = id => $(id).value.split(/\s*\n\s*/).filter(Boolean);
      act(api('PUT', 'settings', { members: lines('#smem'), admins: lines('#sadm') }).then(() => { ui.names = null; }), 'Prénoms enregistrés'); break;
    }
    case 'fill-images': fillMissingImages(el); break;
    case 'new-extra': extraForm(el.dataset.list); break;
    case 'del-extra': if (confirm('Retirer ce cadeau hors liste ?')) act(api('DELETE', `gifts/${id}/reserve`, {}), 'Cadeau retiré'); break;
    case 'edit-gift': giftForm(S.gifts.find(g => g.id === id)); break;
    case 'del-gift': if (confirm('Supprimer ce cadeau (et ses réservations) ?')) { closeModal(); act(api('DELETE', 'gifts/' + id), 'Cadeau supprimé'); } break;
    case 'move-gift': {
      const g = S.gifts.find(x => x.id === id); const ids = giftsOf(g.listId).map(x => x.id);
      const i = ids.indexOf(id), j = i + Number(el.dataset.d); if (j < 0 || j >= ids.length) break;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      act(api('POST', `lists/${g.listId}/order`, { ids }), 'Ordre modifié'); break;
    }
    case 'new-list': listForm(); break;
    case 'edit-list': listForm(S.lists.find(l => l.id === id)); break;
    case 'del-list': if (confirm('Supprimer cette liste et tous ses cadeaux ?')) { closeModal(); location.hash = '#/'; act(api('DELETE', 'lists/' + id), 'Liste supprimée'); } break;
    case 'move-list': {
      const ls = S.lists.map(l => l.id); const i = ls.indexOf(id), j = i + Number(el.dataset.d);
      [ls[i], ls[j]] = [ls[j], ls[i]];
      act(Promise.all(ls.map((lid, k) => api('PUT', 'lists/' + lid, { order: k }))).then(() => api('GET', 'state'))); break;
    }
    case 'theme': act(api('PUT', 'settings', { theme: el.dataset.v }), 'Thème « ' + THEMES[el.dataset.v].name + ' »'); break;
    case 'save-title': act(api('PUT', 'settings', { title: $('#st').value }), 'Titre enregistré'); break;
    case 'copy': navigator.clipboard?.writeText(el.dataset.v).then(() => toast('Lien copié')); break;
    case 'logout': if (!confirm('Se déconnecter ?')) break; await api('POST', 'logout').catch(() => {}); S = null; Object.assign(ui, { loginTab: 'family', otherName: false }); render(); break;
  }
});
addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

// Rafraîchit quand on revient sur l'onglet (réservations des autres)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S && !$('#modal-root').innerHTML) api('GET', 'state').then(render).catch(() => {});
});

// ---------- Démarrage ----------
api('GET', 'state').then(render).catch(() => { S = null; render(); });
