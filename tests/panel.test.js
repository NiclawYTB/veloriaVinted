// Tests du panel « Mes annonces » : fonctions pures (panel-lib.js) et requêtes du service worker.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const P = require('../panel-lib.js');
const VR = require('../lib.js');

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
      async update() {}, async remove(id) { (calls.removed = calls.removed || []).push(id); }, onRemoved: ev(),
      onUpdated: { addListener: (f) => L.updated.push(f), removeListener() {} },
    },
    windows: { async update() {} },
    scripting: { async executeScript(o) { calls.scripts.push(o); return [{ result: pageResult }]; } },
    notifications: { async create() {}, onClicked: { addListener() {} } },
    action: { async setBadgeText() {}, async setBadgeBackgroundColor() {}, onClicked: ev() },
  };
  const ctx = vm.createContext({ chrome, console, URL, setTimeout, clearTimeout, structuredClone, btoa, Date, Math, Promise });
  ctx.self = vm.runInContext('this', ctx);
  const ROOT = path.resolve(__dirname, '..');
  ctx.importScripts = () => vm.runInContext(fs.readFileSync(path.join(ROOT, 'lib.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), ctx);
  const send = (msg) => new Promise((res) => L.message[0](msg, { id: 'vr', url: 'chrome-extension://vr/panel.html' }, res));
  return { send, calls, session, L, local };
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

// ------------------------------------------------------------------ v0.9 : suivi, endormies, marques, lot
const DAY = 864e5;
test('updateSeen garde la première date et ajoute les nouvelles', () => {
  const s = P.updateSeen({ 1: 100, 9: 5 }, [{ id: '1' }, { id: '2' }], 500);
  assert.deepEqual(s, { 1: 100, 2: 500 });
});

test('pushSnapshot : une photo par jour, la dernière du jour remplace', () => {
  const it = (v) => [{ id: '1', status: 'online', views: v, favourites: 1, price: 10 }];
  const t0 = new Date(2026, 11, 1, 10).getTime();
  let s = P.pushSnapshot([], it(5), t0);
  s = P.pushSnapshot(s, it(7), t0 + 3600e3);
  assert.equal(s.length, 1);
  assert.equal(s[0].views['1'], 7);
  s = P.pushSnapshot(s, it(9), t0 + DAY);
  assert.equal(s.length, 2);
  assert.deepEqual(s[1].totals, { online: 1, value: 10, views: 9, favourites: 1 });
  assert.equal(P.baseline(s, t0 + DAY + 1000).views['1'], 7, 'base = lecture d’au moins 20 h');
  assert.equal(P.baseline(s, t0 + 3600e3), null);
});

test('gains : écart par annonce, rien pour une nouvelle', () => {
  const g = P.gains({ views: { 1: 5 }, favourites: { 1: 1 } }, [{ id: '1', views: 9, favourites: 3 }, { id: '2', views: 4, favourites: 0 }]);
  assert.deepEqual(g, { 1: { views: 4, favourites: 2 } });
  assert.deepEqual(P.gains(null, [{ id: '1' }]), {});
});

test('lastRelist : date la plus récente, pour l’ancienne et le brouillon ; ignore les incertaines', () => {
  const r = P.lastRelist([
    { id: '1', at: '2026-12-01T10:00:00Z', draftId: '50' },
    { id: '1', at: '2026-12-05T10:00:00Z', draftId: '60' },
    { id: '2', at: '2026-12-09T10:00:00Z', draftId: null, uncertain: true },
  ]);
  assert.equal(r['1'], Date.parse('2026-12-05T10:00:00Z'));
  assert.equal(r['60'], Date.parse('2026-12-05T10:00:00Z'));
  assert.equal(r['50'], Date.parse('2026-12-01T10:00:00Z'));
  assert.equal(r['2'], undefined);
});

test('staleInfo : en ligne depuis N jours avec peu de favoris', () => {
  const now = Date.now();
  const on = { status: 'online', favourites: 1 };
  assert.deepEqual(P.staleInfo(on, { seenAt: now - 20 * DAY, now }), { age: 20, from: 'seen', stale: true });
  assert.equal(P.staleInfo(on, { relistAt: now - 3 * DAY, seenAt: now - 60 * DAY, now }).stale, false, 'republiée récemment');
  assert.equal(P.staleInfo({ ...on, favourites: 5 }, { seenAt: now - 40 * DAY, now }).stale, false, 'beaucoup de favoris');
  assert.equal(P.staleInfo({ ...on, status: 'sold' }, { seenAt: now - 40 * DAY, now }), null);
  assert.equal(P.staleInfo(on, { seenAt: now - 8 * DAY, now, days: 7 }).stale, true);
  const items = [{ id: 'a', stale: true, status: 'online', title: '' }, { id: 'b', stale: false, status: 'online', title: '' }];
  assert.deepEqual(P.filterSort(items, { status: 'stale' }).map((x) => x.id), ['a']);
});

test('brandStats : marques en ligne triées par nombre', () => {
  const b = P.brandStats([
    { status: 'online', brand: 'Nike', price: 10, views: 10, favourites: 1 },
    { status: 'online', brand: 'Nike', price: 20, views: 30, favourites: 2 },
    { status: 'online', brand: '', price: 5, views: 1, favourites: 0 },
    { status: 'sold', brand: 'Zara', price: 5, views: 1, favourites: 0 },
  ]);
  assert.deepEqual(b.map((x) => [x.brand, x.count, x.value, x.avgViews, x.avgFav]), [['Nike', 2, 30, 20, 1.5], ['Sans marque', 1, 5, 1, 0]]);
});

test('normalizeItem garde les photos grande taille de vinted.net seulement ; relistPayload', () => {
  const it = P.normalizeItem(raw(3, { photos: [{ id: 7, full_size_url: 'https://images1.vinted.net/f.jpg' }, { id: 8, full_size_url: 'https://evil.com/x.jpg' }] }), O);
  assert.deepEqual(it.fullSize, { 7: 'https://images1.vinted.net/f.jpg' });
  assert.deepEqual(P.relistPayload(it), { id: '3', title: 'Annonce 3', thumb: null, fullSize: { 7: 'https://images1.vinted.net/f.jpg' }, price: '21,00 €', stats: { views: 10, favourites: 2 } });
});

test('startQueue depuis le panel : lot en onglet de travail sur le site des annonces', async () => {
  const w = worker({ tabs: [{ id: 2, url: `${O}/` }] });
  const panelSender = { id: 'vr', url: 'chrome-extension://vr/panel.html', tab: { id: 900, url: 'chrome-extension://vr/panel.html' } };
  const call = (msg) => new Promise((res) => w.L.message[0](msg, panelSender, res));
  const bad = await call({ type: 'startQueue', mode: 'tab', items: [{ id: '5' }], settings: {}, origin: 'https://evil.com' });
  assert.equal(bad.ok, false);
  const r = await call({ type: 'startQueue', mode: 'tab', items: [{ id: '5', title: 'A' }], settings: {}, origin: O });
  assert.equal(r.ok, true, r.error);
  const q = w.local.vr_queue;
  assert.equal(q.mode, 'worker', 'jamais en mode onglet depuis le panel');
  assert.equal(q.origin, O);
  assert.equal(q.items[0].id, '5');
});

// ------------------------------------------------------------------ suppression auto depuis le panel
const fromPanel = (w, msg) => new Promise((res) => w.L.message[0](msg, { id: 'vr', tab: { id: 9 }, url: 'chrome-extension://vr/panel.html' }, res));
const draftRec = (o = {}) => ({ oldId: '11', draftId: '22', title: 'Pull', at: Date.now(), autoDelete: true, deleted: false, ...o });

test('panelAutoDelete : supprime l’ancienne (POST, monde MAIN) et la note supprimée', async () => {
  const w = worker({ tabs: [{ id: 2, url: `${O}/` }], pageResult: { status: 200, json: { code: 0 } } });
  w.local.vr_drafts = [draftRec()];
  const r = await fromPanel(w, { type: 'panelAutoDelete', oldId: '11' });
  assert.equal(r.ok, true);
  assert.deepEqual([...w.calls.scripts[0].args], ['/api/v2/items/11/delete', 'POST']);
  assert.equal(w.calls.scripts[0].world, 'MAIN');
  assert.equal(w.local.vr_drafts[0].deleted, true);
});

test('panelAutoDelete : refusé sans demande au lancement, hors panel, ou déjà tenté', async () => {
  for (const rec of [draftRec({ autoDelete: false }), draftRec({ deleted: true }), draftRec({ deleteError: 'x' }), draftRec({ oldId: '99' })]) {
    const w = worker({ tabs: [{ id: 2, url: `${O}/` }], pageResult: { status: 200, json: { code: 0 } } });
    w.local.vr_drafts = [rec];
    const r = await fromPanel(w, { type: 'panelAutoDelete', oldId: '11' });
    assert.equal(r.ok, false);
    assert.equal(w.calls.scripts.length, 0);
  }
  const w = worker({ tabs: [{ id: 2, url: `${O}/` }] });
  w.local.vr_drafts = [draftRec()];
  assert.equal((await w.send({ type: 'panelAutoDelete', oldId: '11' })).ok, false, 'sans onglet expéditeur : refus');
  assert.equal(w.calls.scripts.length, 0);
});

test('panelAutoDelete : un refus de Vinted est noté et jamais retenté', async () => {
  const w = worker({ tabs: [{ id: 2, url: `${O}/` }], pageResult: { status: 403, json: null } });
  w.local.vr_drafts = [draftRec()];
  const r = await fromPanel(w, { type: 'panelAutoDelete', oldId: '11' });
  assert.equal(r.ok, false);
  assert.match(w.local.vr_drafts[0].deleteError, /403/);
  assert.equal((await fromPanel(w, { type: 'panelAutoDelete', oldId: '11' })).ok, false);
  assert.equal(w.calls.scripts.length, 1);
});

// ------------------------------------------------------------------ accepter un brouillon depuis le panel
test('buildCompletion : même forme que la publication relevée dans le HAR du 18/12', () => {
  const model = { id: 22, title: 'Pull', description: 'Bon état', currency: 'EUR', brand: { id: 14803, title: 'Vintage Dressing' }, catalogId: 268,
    price: '15', packageSizeId: 1, colorIds: [12, 27], itemAttributes: [{ code: 'condition', ids: [2] }], domesticShipmentPrice: null };
  const b = VR.buildCompletion(model, [{ id: 5, url: 'u' }, { id: 6, url: 'v' }], 'sess-1', '22');
  assert.deepEqual(Object.keys(b), ['draft', 'push_up', 'parcel', 'upload_session_id']);
  assert.deepEqual(Object.keys(b.draft), ['id', 'currency', 'temp_uuid', 'title', 'description', 'brand_id', 'brand', 'catalog_id', 'isbn', 'imei', 'price',
    'package_size_id', 'shipment_prices', 'color_ids', 'assigned_photos', 'measurement_length', 'measurement_width', 'item_attributes', 'manufacturer', 'manufacturer_labelling']);
  assert.equal(b.draft.id, 22);
  assert.equal(b.draft.temp_uuid, 'sess-1');
  assert.equal(b.upload_session_id, 'sess-1');
  assert.equal(b.push_up, false);
  assert.deepEqual(b.draft.assigned_photos, [{ id: 5, orientation: 0 }, { id: 6, orientation: 0 }]);
  assert.deepEqual(b.draft.shipment_prices, { domestic: null });
  assert.equal(b.draft.brand_id, 14803);
  assert.equal(b.draft.brand, 'Vintage Dressing');
});

test('acceptDraft : onglet inactif sur la page du brouillon, une publication à la fois, réservé au panel', async () => {
  const w = worker({ tabs: [{ id: 2, url: `${O}/` }] });
  w.local.vr_drafts = [draftRec(), draftRec({ oldId: '33', draftId: '44' })];
  assert.equal((await w.send({ type: 'acceptDraft', draftId: '22' })).ok, false, 'hors panel : refus');
  const r = await fromPanel(w, { type: 'acceptDraft', draftId: '22', deleteOld: true, origin: O });
  assert.equal(r.ok, true);
  assert.deepEqual({ ...w.calls.created[0] }, { url: 'about:blank', active: false });
  assert.ok(w.local.vr_drafts[0].publishing);
  const r2 = await fromPanel(w, { type: 'acceptDraft', draftId: '44', origin: O });
  assert.equal(r2.ok, false);
  assert.match(r2.error, /déjà en cours/);
  assert.equal((await fromPanel(w, { type: 'acceptDraft', draftId: '999' })).ok, false, 'brouillon inconnu');
});

test('getPublishJob : seulement l’onglet prévu, une seule fois ; publishDone note le résultat et ferme l’onglet', async () => {
  const w = worker({ tabs: [{ id: 2, url: `${O}/` }] });
  w.local.vr_drafts = [draftRec()];
  await fromPanel(w, { type: 'acceptDraft', draftId: '22', deleteOld: true, origin: O });
  const tabId = 500;
  const fromTab = (id, msg) => new Promise((res) => w.L.message[0](msg, { id: 'vr', tab: { id }, url: `${O}/items/22/edit` }, res));
  assert.equal((await fromTab(77, { type: 'getPublishJob', draftId: '22' })).job, null, 'autre onglet');
  assert.equal((await fromTab(tabId, { type: 'getPublishJob', draftId: '23' })).job, null, 'autre brouillon');
  const j = await fromTab(tabId, { type: 'getPublishJob', draftId: '22' });
  assert.deepEqual({ ...j.job }, { draftId: '22', oldId: '11', deleteOld: true });
  assert.equal((await fromTab(tabId, { type: 'getPublishJob', draftId: '22' })).job, null, 'jamais deux fois');
  assert.equal((await fromTab(tabId, { type: 'publishDone', draftId: '22', ok: true, deleted: true })).ok, true);
  const rec = w.local.vr_drafts[0];
  assert.equal(rec.published, true);
  assert.equal(rec.deleted, true);
  assert.equal(rec.publishing, null);
  assert.deepEqual(w.calls.removed, [tabId]);
  assert.equal((await fromPanel(w, { type: 'acceptDraft', draftId: '22' })).ok, false, 'déjà publié');
});

test('publishDone : un échec est noté, le brouillon reste à valider', async () => {
  const w = worker({ tabs: [{ id: 2, url: `${O}/` }] });
  w.local.vr_drafts = [draftRec()];
  await fromPanel(w, { type: 'acceptDraft', draftId: '22', origin: O });
  const fromTab = (msg) => new Promise((res) => w.L.message[0](msg, { id: 'vr', tab: { id: 500 } }, res));
  await fromTab({ type: 'publishDone', draftId: '22', ok: false, error: 'Publication : Vinted a refusé la requête (403).' });
  const rec = w.local.vr_drafts[0];
  assert.ok(!rec.published);
  assert.match(rec.publishError, /403/);
  assert.equal(rec.publishing, null);
});

test('pendingDrafts : un brouillon déjà en ligne (publié à la main) ou vendu n’est plus « à valider »', () => {
  const now = Date.now();
  const r = (draftId, extra = {}) => ({ oldId: '1', draftId, at: now - 3600e3, ...extra });
  const items = [{ id: '10', status: 'draft' }, { id: '11', status: 'online' }, { id: '12', status: 'sold' }];
  const ids = (list) => list.map((d) => d.draftId);
  assert.deepEqual(ids(P.pendingDrafts([r('10'), r('11'), r('12'), r('13')], items, now)), ['10', '13']); // 13 : absent de la liste, gardé
  assert.deepEqual(ids(P.pendingDrafts([r('11', { published: true, publishedAt: now - 60e3 })], items, now)), ['11']); // résultat d'« Accepter » montré 1 h
  assert.deepEqual(ids(P.pendingDrafts([r('11', { published: true, publishedAt: now - 2 * 3600e3 })], items, now)), []);
  assert.deepEqual(ids(P.pendingDrafts([r('10', { dismissed: true }), r('10', { at: now - 8 * 864e5 })], items, now)), []);
  assert.deepEqual(ids(P.pendingDrafts([r('10')], null, now)), ['10']); // liste pas encore chargée
});

test('oldStillOnline : nouvelle en ligne + ancienne encore en ligne = doublon à proposer', () => {
  const now = Date.now();
  const r = (oldId, draftId, extra = {}) => ({ oldId, draftId, at: now - 864e5, ...extra });
  const items = [
    { id: '1', status: 'online' }, { id: '10', status: 'online' }, // doublon
    { id: '2', status: 'sold' }, { id: '20', status: 'online' },   // ancienne vendue : jamais
    { id: '3', status: 'online' }, { id: '30', status: 'draft' },  // pas encore publiée
    { id: '4', status: 'online' }, { id: '40', status: 'online' },
    { id: '5', status: 'online' }, { id: '50', status: 'online' },
  ];
  const ids = (l) => l.map((d) => d.oldId);
  assert.deepEqual(ids(P.oldStillOnline([r('1', '10'), r('2', '20'), r('3', '30')], items, now)), ['1']);
  // Suppression auto prévue : le panel s'en charge ; refusée : on propose le bouton.
  assert.deepEqual(ids(P.oldStillOnline([r('4', '40', { autoDelete: true }), r('5', '50', { autoDelete: true, deleteError: '403' })], items, now)), ['5']);
  assert.deepEqual(ids(P.oldStillOnline([r('1', '10', { deleted: true }), r('1', '10', { dismissed: true }), r('1', '10', { at: now - 31 * 864e5 })], items, now)), []);
  assert.deepEqual(P.oldStillOnline([r('1', '10')], null, now), []);
});

test('panelAutoDelete manuel (clic « Supprimer l’ancienne ») : permis sans option du lot et après un refus', async () => {
  for (const rec of [draftRec({ autoDelete: false }), draftRec({ deleteError: '403' })]) {
    const w = worker({ tabs: [{ id: 2, url: `${O}/` }], pageResult: { status: 200, json: { code: 0 } } });
    w.local.vr_drafts = [rec];
    assert.equal((await fromPanel(w, { type: 'panelAutoDelete', oldId: '11', manual: true })).ok, true);
    assert.equal(w.local.vr_drafts[0].deleted, true);
  }
  // Jamais deux fois, jamais une ancienne écartée, jamais hors panel.
  for (const rec of [draftRec({ deleted: true }), draftRec({ dismissed: true })]) {
    const w = worker({ tabs: [{ id: 2, url: `${O}/` }], pageResult: { status: 200, json: { code: 0 } } });
    w.local.vr_drafts = [rec];
    assert.equal((await fromPanel(w, { type: 'panelAutoDelete', oldId: '11', manual: true })).ok, false);
    assert.equal(w.calls.scripts.length, 0);
  }
  const w = worker({ tabs: [{ id: 2, url: `${O}/` }] });
  w.local.vr_drafts = [draftRec({ autoDelete: false })];
  assert.equal((await w.send({ type: 'panelAutoDelete', oldId: '11', manual: true })).ok, false);
});
