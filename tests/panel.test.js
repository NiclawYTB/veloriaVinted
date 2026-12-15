// Tests du panel « Mes annonces » : fonctions pures (panel-lib.js) et requêtes du service worker.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../panel-lib.js');

const O = 'https://www.vinted.fr';
const raw = (id, extra = {}) => ({
  id, title: `Annonce ${id}`, can_edit: true, is_draft: false, is_closed: false, is_reserved: false,
  view_count: 10, favourite_count: 2, price: { amount: '21.0', currency_code: 'EUR' }, brand: 'Nike', size: 'M', status: 'Très bon état',
  photos: [{ id: 1, url: 'https://images1.vinted.net/a.jpg', thumbnails: [{ type: 'thumb310x430', url: 'https://images1.vinted.net/t.jpg' }] }, { id: 2 }],
  ...extra,
});

test('normalizeItem garde les champs utiles et le statut', () => {
  const it = P.normalizeItem(raw(5, { url: '/items/5-pull' }), O);
  assert.deepEqual(
    { id: it.id, price: it.price, thumb: it.thumb, photoCount: it.photoCount, brand: it.brand, size: it.size, condition: it.condition, status: it.status, url: it.url },
    { id: '5', price: 21, thumb: 'https://images1.vinted.net/t.jpg', photoCount: 2, brand: 'Nike', size: 'M', condition: 'Très bon état', status: 'online', url: `${O}/items/5-pull` });
  assert.equal(P.normalizeItem(raw(1, { is_draft: true, is_closed: true }), O).status, 'draft');
  assert.equal(P.normalizeItem(raw(1, { is_closed: true }), O).status, 'sold');
  assert.equal(P.normalizeItem(raw(1, { is_reserved: true }), O).status, 'reserved');
  assert.equal(P.normalizeItem(raw(1, { price: null, photos: [] }), O).price, null);
  assert.equal(P.normalizeItem(raw(1, { url: 'https://www.vinted.fr/items/1-x' }), O).url, 'https://www.vinted.fr/items/1-x');
});

test('hasNextPage suit la pagination de Vinted, sinon la taille de la page', () => {
  assert.equal(P.hasNextPage({ pagination: { total_pages: 3 } }, 2, 20), true);
  assert.equal(P.hasNextPage({ pagination: { total_pages: 3 } }, 3, 20), false);
  assert.equal(P.hasNextPage({}, 1, 20), true);
  assert.equal(P.hasNextPage({}, 1, 7), false);
  assert.equal(P.hasNextPage({}, P.MAX_PAGES, 20), false);
});

test('wardrobeUrl reprend exactement la requête relevée', () => {
  assert.equal(P.wardrobeUrl('', 42, 2), '/api/v2/wardrobe/42/items?page=2&per_page=20&order=relevance');
});

test('mergeItems ne duplique pas', () => {
  assert.deepEqual(P.mergeItems([{ id: '1' }], [{ id: '1' }, { id: '2' }]).map((x) => x.id), ['1', '2']);
});

test('stats compte chaque statut et la valeur en ligne seulement', () => {
  const items = [raw(1), raw(2, { is_draft: true }), raw(3, { is_closed: true }), raw(4, { price: { amount: '9.5' } })].map((x) => P.normalizeItem(x, O));
  const s = P.stats(items);
  assert.deepEqual([s.total, s.online, s.draft, s.sold, s.value, s.views], [4, 2, 1, 1, 30.5, 20]);
});

test('filterSort : recherche sans accents, statut, tri', () => {
  const items = [raw(1, { title: 'Pull Noël' }), raw(2, { title: 'Manette', price: { amount: '40' }, view_count: 99 }), raw(3, { title: 'Pull rouge', is_draft: true, price: { amount: '5' } })]
    .map((x) => P.normalizeItem(x, O));
  assert.deepEqual(P.filterSort(items, { q: 'noel' }).map((x) => x.id), ['1']);
  assert.deepEqual(P.filterSort(items, { q: 'pull nike' }).map((x) => x.id), ['1', '3']);
  assert.deepEqual(P.filterSort(items, { status: 'draft' }).map((x) => x.id), ['3']);
  assert.deepEqual(P.filterSort(items, { sort: 'price-asc' }).map((x) => x.id), ['3', '1', '2']);
  assert.deepEqual(P.filterSort(items, { sort: 'views' })[0].id, '2');
  assert.deepEqual(P.filterSort(items, {}).map((x) => x.id), ['1', '2', '3']);
});

// ------------------------------------------------------------------ service worker
function worker({ tabs = [], pageResult = { status: 200, json: { user: { id: 7 } } } } = {}) {
  const local = {}, session = {};
  const tabMap = new Map(tabs.map((t) => [t.id, { status: 'complete', ...t }]));
  const calls = { created: [], scripts: [] };
  const L = { message: [], updated: [] };
  const area = (obj) => ({
    async get(k) { const o = {}; for (const x of k == null ? Object.keys(obj) : [].concat(k)) if (x in obj) o[x] = obj[x]; return o; },
    async set(o) { Object.assign(obj, o); }, async remove(k) { for (const x of [].concat(k)) delete obj[x]; },
  });
  const ev = () => ({ addListener() {}, removeListener() {} });
  const chrome = {
    runtime: { id: 'vr', onMessage: { addListener: (f) => L.message.push(f) }, onStartup: ev(), onInstalled: ev(), getURL: (p) => `chrome-extension://vr/${p}` },
    storage: { local: area(local), session: area(session) },
    alarms: { async create() {}, async clear() {}, async get() {}, onAlarm: ev() },
    tabs: {
      async get(id) { if (!tabMap.has(id)) throw new Error('No tab'); return { id, ...tabMap.get(id) }; },
      async query() { return [...tabMap].map(([id, t]) => ({ id, ...t })); },
      async create(o) { const id = 500 + calls.created.length; tabMap.set(id, { url: o.url, status: 'complete' }); calls.created.push(o); return { id }; },
      async update() {}, onRemoved: ev(),
      onUpdated: { addListener: (f) => L.updated.push(f), removeListener() {} },
    },
    windows: { async update() {} },
    scripting: { async executeScript(o) { calls.scripts.push(o); return [{ result: pageResult }]; } },
    notifications: { async create() {} },
    action: { async setBadgeText() {}, async setBadgeBackgroundColor() {}, onClicked: ev() },
  };
  const ctx = vm.createContext({ chrome, console, URL, setTimeout, clearTimeout, structuredClone, btoa, Date, Math, Promise });
  ctx.self = vm.runInContext('this', ctx);
  const ROOT = path.resolve(__dirname, '..');
  ctx.importScripts = () => vm.runInContext(fs.readFileSync(path.join(ROOT, 'lib.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), ctx);
  const send = (msg) => new Promise((res) => L.message[0](msg, { id: 'vr', url: 'chrome-extension://vr/panel.html' }, res));
  return { send, calls, session };
}

test('panelFetch refuse toute requête hors liste', async () => {
  const w = worker({ tabs: [{ id: 1, url: `${O}/` }] });
  for (const p of ['/api/v2/items/1/delete', '/api/v2/wardrobe/1/items?page=1&per_page=20&order=relevance&x=1', 'https://evil.com/api/v2/users/current']) {
    const r = await w.send({ type: 'panelFetch', path: p });
    assert.equal(r.ok, false);
    assert.equal(r.status, 400);
  }
  assert.equal(w.calls.scripts.length, 0);
});

test('panelFetch passe par un onglet Vinted déjà ouvert, dans le monde MAIN', async () => {
  const w = worker({ tabs: [{ id: 1, url: 'https://example.com/' }, { id: 2, url: `${O}/catalog` }] });
  const r = await w.send({ type: 'panelFetch', path: '/api/v2/users/current' });
  assert.equal(r.ok, true);
  assert.equal(r.json.user.id, 7);
  assert.equal(r.origin, O);
  assert.equal(w.calls.created.length, 0);
  assert.equal(w.calls.scripts[0].target.tabId, 2);
  assert.equal(w.calls.scripts[0].world, 'MAIN');
});

test('panelFetch ouvre un onglet épinglé et inactif si aucun onglet Vinted, puis le réutilise', async () => {
  const w = worker({ tabs: [{ id: 1, url: 'https://example.com/' }] });
  await w.send({ type: 'panelFetch', path: '/api/v2/users/current' });
  await w.send({ type: 'panelFetch', path: '/api/v2/users/current' });
  assert.equal(w.calls.created.length, 1);
  assert.deepEqual({ ...w.calls.created[0] }, { url: `${O}/`, active: false, pinned: true });
});

test('panelFetch évite les pages « Modifier » (une republication peut y tourner)', async () => {
  const w = worker({ tabs: [{ id: 3, url: `${O}/items/9/edit` }] });
  await w.send({ type: 'panelFetch', path: '/api/v2/users/current' });
  assert.equal(w.calls.created.length, 1);
});

test('panelFetch traduit les refus de Vinted et la session perdue', async () => {
  for (const [status, re] of [[429, /Trop de requêtes/], [403, /captcha/], [401, /expirée/]]) {
    const w = worker({ tabs: [{ id: 2, url: `${O}/` }], pageResult: { status, json: null } });
    const r = await w.send({ type: 'panelFetch', path: '/api/v2/users/current' });
    assert.equal(r.ok, false);
    assert.match(r.error, re);
  }
  const w = worker({ tabs: [{ id: 2, url: `${O}/` }], pageResult: { status: 200, json: null, login: true } });
  assert.match((await w.send({ type: 'panelFetch', path: '/api/v2/users/current' })).error, /pas connecté/);
});
