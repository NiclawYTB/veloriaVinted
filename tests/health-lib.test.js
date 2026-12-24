const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../health-lib.js');
const B = require('../backup-lib.js');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const NOW = Date.parse('2026-12-24T12:00:00Z'), DAY = 864e5, TODAY = '2026-12-24';
const it = (id, o = {}) => ({ id: String(id), title: 'Article ' + id, price: 20, currency: 'EUR', status: 'online', ...o });
const cache = (items, o = {}) => ({ uid: 1, at: NOW - 3600e3, items, ...o });
const sale = (id, o = {}) => ({ id, itemId: null, title: 'Vente ' + id, soldAt: '2026-12-01', purchaseCost: 5, ...o });
const run = (o) => H.analyze({ today: TODAY, cache: cache([it(1)]), ...o });
const n = (r, key) => r.checks.find((c) => c.key === key).count;
const ex = (r, key) => r.checks.find((c) => c.key === key).examples;

// ---------------------------------------------------------------- erreurs expurgées
test('erreurs : liens, textes entre guillemets, nombres, montants, jetons, adresses et chemins retirés', () => {
  const cases = {
    'Failed to fetch https://www.vinted.fr/items/123456-pull?x=1 now': 'Failed to fetch [lien] now',
    'Voir vinted.fr/member/42-nico et www.exemple.com': 'Voir [lien] et [lien]',
    "Cannot read properties of undefined (reading 'price')": 'Cannot read properties of undefined (reading [texte])',
    'Article « Manette DualShock » introuvable': 'Article [texte] introuvable',
    'Objet “Pull d’hiver” et "Jeu "Zelda"" perdu': 'Objet [texte] et [texte] perdu',
    "L'annonce 'Pull d'hiver' a disparu": "L'annonce [texte] a disparu",
    'Texte coupé : "Manette Dual': 'Texte coupé : [texte]',
    'Annonce 9876543210 refusée': 'Annonce [nombre] refusée',
    'Prix 12,50 € trop bas, 45 EUR aussi': 'Prix [montant] trop bas, [montant] aussi',
    'Clé r8_AbCdEf refusée, bearer abcdef': 'Clé [jeton] refusée, [jeton]',
    'csrf: 75f6c9fa-dc8e-4e52-a000-e09dd4084b3e fin': '[jeton] fin',
    'Écrire à nico.test@exemple.com ou @nico_test': 'Écrire à [email] ou [compte]',
    'Fichier C:\\Users\\Jean Dupont\\x.json': 'Fichier [chemin]',
    'Clé vr_studio_987654 absente': 'Clé [jeton] absente',
    'Vinted : HTTP 403 après 3 essais': 'Vinted : HTTP 403 après [nombre] essais',
    'Tél 06 12 34 56 78': 'Tél [nombre]',
  };
  for (const [from, to] of Object.entries(cases)) {
    assert.equal(H.scrub(from), to);
    assert.equal(H.scrub(H.scrub(from)), H.scrub(from), 'stable : ' + from); // relu à chaque chargement
  }
  assert.equal(H.scrub(null), '');
  assert.ok(H.scrub('mot '.repeat(500)).length <= 200);
});

test('erreurs : type, fichier et ligne gardés, seulement s’ils viennent de l’extension', () => {
  const e = new TypeError("x is not a function 'secret'");
  e.stack = 'TypeError: x\n    at f (chrome-extension://abcdefgh/sales-ui.js:12:34)\n    at g (chrome-extension://abcdefgh/panel.js:1:1)';
  assert.deepEqual(H.describeError(e, null, NOW, '1.30.0'), { at: NOW, name: 'TypeError', message: 'x is not a function [texte]', file: 'sales-ui.js', line: 12, count: 1, version: '1.30.0' });
  const w = H.describeError('texte levé', { file: 'chrome-extension://abc/panel.js?x=1', line: 9 }, NOW, '');
  assert.deepEqual([w.name, w.message, w.file, w.line], ['Erreur', 'texte levé', 'panel.js', 9]);
  const odd = new Error('x'); odd.name = 'Manette Dual'; odd.stack = 'https://site.fr/MonPseudo.js:1:1';
  assert.deepEqual([H.describeError(odd, null, NOW).name, H.describeError(odd, null, NOW).file], ['Erreur', '']);
  assert.equal(H.describeError({ prix: 45 }, null, NOW).message, 'sans message');
  assert.equal(H.describeError(undefined, null, NOW).message, 'sans message');
});

test('erreurs : 20 au plus, répétitions comptées, stockage illisible ignoré', () => {
  let list = [];
  const words = 'abcdefghijklmnopqrstuvwxy';
  for (const c of words) list = H.addError(list, H.describeError(new Error('panne ' + c), null, NOW));
  assert.equal(list.length, H.MAX_ERRORS);
  assert.equal(list.at(-1).message, 'panne y');
  list = H.addError(list, H.describeError(new Error('panne m'), null, NOW + 5));
  assert.deepEqual([list.length, list.at(-1).message, list.at(-1).count, list.at(-1).at], [20, 'panne m', 2, NOW + 5]);
  assert.deepEqual(H.cleanHealth('x'), { backupAt: null, ignored: {}, errors: [] });
  assert.deepEqual(H.cleanHealth({ backupAt: '1', ignored: { pirate: 1, saleFuture: 5, saleNoCost: 'x' }, errors: [null, { at: 'x' }, 3] }), { backupAt: null, ignored: { saleFuture: 5 }, errors: [] });
});

// ---------------------------------------------------------------- état
test('état : navigateur, lecture, sauvegarde de plus de 30 jours, refus et lot', () => {
  assert.equal(H.browserName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 OPR/124.0.0.0'), 'Opera 124 · Windows');
  assert.equal(H.browserName('Mozilla/5.0 (X11; Linux x86_64) Chrome/141.0.0.0 Safari/537.36'), 'Chrome 141 · Linux');
  assert.equal(H.browserName(''), 'Navigateur inconnu');
  assert.deepEqual([H.reading(null).state, H.reading({ at: 1 }).state, H.reading(cache([])).state, H.reading(cache([it(1)])).state, H.reading(cache([it(1)], { partial: true })).state], ['none', 'none', 'empty', 'complete', 'partial']);
  assert.equal(H.reading(cache(Array.from({ length: 1200 }, (_, i) => it(i)))).state, 'capped');
  assert.equal(H.backupInfo(null, NOW), null);
  assert.deepEqual([H.backupInfo(NOW - 30 * DAY, NOW).old, H.backupInfo(NOW - 31 * DAY, NOW).old, H.backupInfo(NOW + DAY, NOW).days], [false, true, 0]);
  assert.deepEqual(H.refusals([{ at: NOW - DAY, what: 'Suppression' }, { at: NOW - 8 * DAY, what: 'x' }, null], NOW), { count: 1, last: NOW - DAY, what: ['Suppression'] });
  assert.deepEqual(H.batch({ state: 'paused', items: [{ status: 'done' }, { status: 'pending' }] }), { state: 'paused', done: 1, total: 2 });
  for (const q of [null, {}, { state: 'done', items: [] }, { state: 'stopped', items: [] }]) assert.equal(H.batch(q), null);
});

// ---------------------------------------------------------------- stockage
test('stockage : familles lisibles, plus gros d’abord, clé inconnue jamais montrée', () => {
  const s = H.storageRows({ vp_cache: 5000, vr_studio_123456: 9000, vr_studio_777777: 1000, vp_sales: 10, vp_sales_goals: 5, vr_studio_usage: 7, vp_nouveau: 50, pirate_123456: 3, vp_ui: NaN }, [{ key: 'vp_nouveau', label: 'Nouveau module' }]);
  assert.deepEqual(s.rows.map((r) => [r.label, r.bytes]), [['Couvertures studio IA en attente', 10000], ['Dernière lecture de tes annonces', 5000], ['Nouveau module', 50], ['Ventes et objectifs', 15], ['Republication (lot, brouillons, historique)', 7], ['Autres données', 3]]);
  assert.equal(s.total, 15075);
  assert.deepEqual(H.storageRows(null), { rows: [], total: 0 });
  assert.equal(H.byteSize('ab', 'é'), 6);
  assert.deepEqual([H.formatBytes(12), H.formatBytes(1536), H.formatBytes(20480), H.formatBytes(1572864)], ['12 o', '1,5 Ko', '20 Ko', '1,5 Mo']);
});

test('stockage : toutes les clés de la sauvegarde complète ont une famille ou un libellé', () => {
  const s = H.storageRows(Object.fromEntries(B.KEYS.map((k) => [k, 1])), B.SECTIONS);
  assert.ok(!s.rows.some((r) => r.id === 'other'));
});

test('vider : seulement les couvertures studio orphelines, jamais une autre clé', () => {
  const c = (id, at = NOW - DAY) => ({ key: 'vr_studio_' + id, at, bytes: 10 });
  const covers = [c(1), c(2), c(3), c(4, NOW - 60e3), c(5, undefined), { key: 'vp_sales', at: 1 }, { key: 'vr_studio_usage', at: 1 }];
  const ids = (q) => H.orphanCovers(covers, q, NOW).map((x) => x.key.slice(10));
  assert.deepEqual(ids(null), ['1', '2', '3', '5']);
  const items = [{ id: '1', status: 'pending' }, { id: '2', status: 'done' }, { id: '3', status: 'running' }];
  assert.deepEqual(ids({ state: 'paused', items }), ['2', '5']);
  assert.deepEqual(ids({ state: 'stopped', items, current: { itemId: '3' } }), ['1', '2', '5']); // l'annonce en cours se termine
  assert.deepEqual(ids({ state: 'done', items }), ['1', '2', '3', '5']);
  // Effacé = montré dans l'aperçu ET encore orphelin au clic.
  assert.deepEqual(H.removable(['vr_studio_1', 'vr_studio_2', 'vp_sales'], [c(2), c(5), { key: 'vp_sales' }]), ['vr_studio_2']);
  for (const k of [...B.KEYS, 'vp_cache', 'vp_health', 'vr_history', 'vr_drafts', 'vp_replicate_key', 'vr_studio_usage', 'vp_studio_prefs']) assert.equal(H.isCoverKey(k), false, k);
});

// ---------------------------------------------------------------- qualité
test('ventes : date future, versement avant la vente, sans coût, doublon probable', () => {
  const r = run({ sales: [
    sale('a', { soldAt: '2026-12-25' }), sale('b', { soldAt: TODAY }), sale('c', { soldAt: '2026-12-20', receivedAmount: 10, paidAt: '2026-12-30' }),
    sale('d', { soldAt: '2026-12-10', receivedAmount: 10, paidAt: '2026-12-05' }), null, sale('e', { purchaseCost: null }), sale('f', { purchaseCost: 0 }),
    sale('g', { purchaseCost: null, lifecycle: { status: 'annulation' } }),
    sale('h', { itemId: '9', receivedAmount: 30, paidAt: '2026-12-02' }), sale('i', { itemId: '9', receivedAmount: 30, paidAt: '2026-12-03' }), sale('j', { itemId: '9', receivedAmount: 31 }), sale('k', { itemId: '8', receivedAmount: 30 }),
  ] });
  assert.equal(n(r, 'saleFuture'), 2);
  assert.equal(n(r, 'saleUnreadable'), 2);
  assert.match(ex(r, 'saleUnreadable')[0], /Vente d · vendue le 10\/12\/2026 · versée le 05\/12\/2026 · 10 € reçus/);
  assert.equal(n(r, 'saleNoCost'), 1); // un coût de 0 est un coût ; une vente annulée ne compte pas
  assert.equal(n(r, 'saleDuplicate'), 1);
});

test('vente annulée puis refaite le même jour : pas un doublon', () => {
  const o = { itemId: '9', receivedAmount: 30 };
  assert.equal(n(run({ sales: [sale('a', { ...o, lifecycle: { status: 'annulation' } }), sale('b', o)] }), 'saleDuplicate'), 0);
});

test('stock : SKU en double sans la casse, stock à 0 seulement s’il est noté et en ligne', () => {
  const r = run({ cache: cache([it(1), it(2), it(3, { status: 'sold' }), it(4)]), stock: { 1: { sku: 'A-1', quantity: 0 }, 2: { sku: ' a-1 ', quantity: 2 }, 3: { sku: 'B', quantity: 0 }, 4: { sku: 'C' } } });
  assert.equal(n(r, 'skuDuplicate'), 1);
  assert.match(ex(r, 'skuDuplicate')[0], /A-1 : Article 1, Article 2/);
  assert.deepEqual(ex(r, 'zeroStock'), ['Article 1']);
});

test('prix : coût supérieur au prix affiché, prix inconnu ou autre monnaie ignorés', () => {
  const r = run({ cache: cache([it(1), it(2), it(3, { price: null }), it(4, { currency: 'PLN' }), it(5, { status: 'sold' })]), costs: { 1: 25, 2: 20, 3: 99, 4: 99, 5: 99 } });
  assert.deepEqual(ex(r, 'costOverPrice'), ['Article 1 · coût 25,00 €, affichée 20,00 €']);
});

test('annonces en ligne : même titre et même prix', () => {
  const r = run({ cache: cache([it(1, { title: 'Pull  Noël' }), it(2, { title: 'pull noel' }), it(3, { title: 'Pull Noël', price: 21 }), it(4, { title: 'Pull Noël', status: 'draft' }), it(5, { title: '' }), it(6, { title: '' })]) });
  assert.deepEqual(ex(r, 'sameListing'), ['Pull  Noël · 2 fois']);
});

test('annonce disparue : pas une republiée, pas une vendue notée, pas une republiée depuis la lecture', () => {
  const drafts = [{ oldId: '10', draftId: '11', at: 5 }, { oldId: '11', draftId: '12', at: 6 }, { oldId: '50', draftId: '51', at: NOW }];
  const history = [{ id: '20', draftId: '21', at: '2026-10-01T10:00:00Z' }]; // sortie des 200 derniers brouillons
  const r = run({
    cache: cache([it(12), it(21), it(99, { status: 'sold' })]), drafts, history, sales: [sale('s', { itemId: '30' })],
    costs: { 10: 5, 11: 5, 12: 5, 20: 5, 30: 5, 40: 5, 50: 5, 99: 5, 41: 'abc' }, stock: { 40: { sku: 'XX', quantity: 1 }, 10: { sku: 'S', quantity: 1 }, 12: { sku: 'S', quantity: 1 } }, tags: { 40: 'priority', 42: 'to-check', 43: 'pirate' },
  });
  assert.deepEqual(ex(r, 'vanished'), ['Annonce n° 40 (XX) · coût, stock, étiquette', 'Annonce n° 42 · étiquette']);
  assert.equal(n(r, 'skuDuplicate'), 0); // 10 et 12 : le même objet republié
  // Une boucle dans l'historique ne bloque rien.
  assert.ok(n(run({ drafts: [{ oldId: '7', draftId: '8' }, { oldId: '8', draftId: '7' }], costs: { 7: 1, 8: 1 } }), 'vanished') > 0);
});

test('lecture incomplète, absente ou vide : rien n’en est conclu, les ventes restent vérifiées', () => {
  const data = { costs: { 1: 99, 5: 1 }, stock: { 1: { sku: 'A', quantity: 0 } }, sales: [sale('a', { purchaseCost: null })] };
  for (const c of [cache([it(1), it(2, { title: 'Article 1' })], { partial: true }), null, 'x', cache([]), { at: NOW, items: 'x' }]) {
    const r = run({ ...data, cache: c });
    for (const i of H.ISSUES) assert.equal(n(r, i.key) == null, !!i.needs, i.key);
    assert.equal(n(r, 'saleNoCost'), 1);
  }
});

test('données illisibles : aucune erreur, aucun problème inventé', () => {
  const r = run({ costs: 'x', stock: [null], tags: 4, sales: { a: 1 }, drafts: [null, 3], history: 'x', cache: cache([null, 3, it(1, { title: null })]) });
  for (const c of r.checks) assert.equal(c.count, 0, c.key);
});

test('800 annonces et 2 000 ventes : analyse rapide', () => {
  const items = Array.from({ length: 800 }, (_, i) => it(i + 1)), sales = Array.from({ length: 2000 }, (_, i) => sale('s' + i, { itemId: String(i % 900) }));
  const t = Date.now();
  run({ cache: cache(items), sales, costs: Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [i, 5])), drafts: Array.from({ length: 200 }, (_, i) => ({ oldId: String(i + 900), draftId: String(i + 1), at: 1 })) });
  assert.ok(Date.now() - t < 2000, Date.now() - t + ' ms');
});

test('ignorer un problème : réversible, clé inconnue refusée', () => {
  const h = H.setIgnored({ backupAt: 5 }, 'saleNoCost', true, NOW);
  assert.deepEqual([h.backupAt, h.ignored], [5, { saleNoCost: NOW }]);
  assert.deepEqual(H.setIgnored(h, 'pirate', true, NOW).ignored, { saleNoCost: NOW });
  assert.deepEqual(H.setIgnored(h, 'saleNoCost', false, NOW).ignored, {});
});

// ---------------------------------------------------------------- rapport
// Un stockage rempli de fausses données toutes reconnaissables. Aucune ne doit sortir, même citée telle quelle dans une erreur.
const SECRET = {
  title: 'Zorgluflex Manette', title2: 'Brakmuche', login: 'pseudozinc', note: 'Kravoline rendez-vous derrière Plombignac', price: 7319.47, cost: 6283.31, itemId: '900012345', soldId: '900054321',
  uid: '800077777', key: 'r8_QwErTyUiOpAsDf', short: 'tokenzaz', url: 'https://www.vinted.fr/items/900012345-zorgluflex', buyer: 'Gertrudine Vlopp', sku: 'ZQX-77', place: 'étagère Moufflon', supplier: 'Brocantix', supplierMail: 'brok@brocantix.example', smallPrice: 47,
};
const stored = () => ({
  vp_cache: { uid: SECRET.uid, login: SECRET.login, origin: 'https://www.vinted.fr', at: NOW - DAY, items: [it(SECRET.itemId, { title: SECRET.title, price: SECRET.price, url: SECRET.url, brand: SECRET.title2 }), it('900000001', { title: SECRET.title, price: SECRET.price, url: SECRET.url }), it('900000002', { price: SECRET.smallPrice })] },
  vp_purchase_costs: { [SECRET.itemId]: 9999, 900099999: SECRET.cost, 900000002: SECRET.smallPrice + 1 }, vp_stock_records: { [SECRET.itemId]: { sku: SECRET.sku, quantity: 0, location: SECRET.place }, 900099999: { sku: SECRET.sku, quantity: 1 } },
  vp_sales: [sale('u1', { title: SECRET.title2, itemId: SECRET.soldId, purchaseCost: null, saleAmount: SECRET.price, notes: SECRET.note, privateNotes: SECRET.short }), sale('u2', { title: SECRET.title, soldAt: '2027-01-01', paidAt: '2026-01-01', receivedAmount: SECRET.cost })],
  vp_customer_crm: { customers: [{ id: 'c1', name: SECRET.buyer }] }, vp_procurement: { suppliers: [{ name: SECRET.supplier, contact: SECRET.supplierMail }] }, vp_listing_tags: { 900099999: 'priority' },
  vp_replicate_key: SECRET.key, ['vr_studio_' + SECRET.itemId]: { dataUrl: 'data:image/jpeg;base64,AAAA', at: 1 }, ['pirate_' + SECRET.itemId]: SECRET.note,
  vr_drafts: [{ oldId: '900000009', draftId: '900000010', title: SECRET.title, at: 1 }], vr_queue: { state: 'paused', items: [{ id: SECRET.itemId, title: SECRET.title, status: 'pending' }], pauseReason: SECRET.note }, vr_refusals: [{ at: NOW - 1, what: SECRET.title }],
});
function reportFor(errors) {
  const s = stored(), sizes = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, H.byteSize(k, v)]));
  const analysis = H.analyze({ cache: s.vp_cache, costs: s.vp_purchase_costs, stock: s.vp_stock_records, tags: s.vp_listing_tags, sales: s.vp_sales, drafts: s.vr_drafts, today: TODAY });
  return { analysis, text: H.buildReport({ version: '1.30.0', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0.0.0 ' + SECRET.login, now: NOW, health: { backupAt: NOW - 3 * DAY, ignored: { saleNoCost: 1 }, errors }, analysis, storage: H.storageRows(sizes, B.SECTIONS), refused: H.refusals(s.vr_refusals, NOW), lot: H.batch(s.vr_queue), stored: s }) };
}

test('rapport : aucune donnée personnelle, même quand une erreur les cite sans guillemets', () => {
  const values = Object.values(SECRET).map(String), wrap = [(v) => v, (v) => 'Annonce ' + v + ' introuvable', (v) => `Erreur « ${v} »`, (v) => `x"${v}"y '${v}`, (v) => 'refusé (' + v + ')', (v) => v.toUpperCase(), (v) => 'id=' + v + ';prix:' + v, (v) => '…' + v.slice(0, -1).split(' ')[0] + ' fin', (v) => v.replace('.', ',') + ' €'];
  // Mots, nombres et morceaux qui trahiraient une donnée, cherchés sans casse ni accents.
  const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const banned = ['zorgl', 'manette', 'brakm', 'pseudoz', 'kravo', 'plomb', 'derriere', '7319', '6283', '9000', '80007', 'r8_', 'qwerty', 'tokenza', 'http', 'vinted.fr', 'gertru', 'vlopp', 'zqx', 'moufflon', 'brocanti', 'brok', '@', 'vp_', 'vr_', 'pirate', 'u1'];
  for (const w of wrap) for (let i = 0; i < values.length; i += 1) {
    const made = H.describeError(new Error(w(values[i])), null, NOW, '1.30.0');
    const text = plain(reportFor([made]).text);
    for (const b of banned) assert.ok(!text.includes(b), b + ' dans : ' + text.split('\n').at(-2));
    const line = text.split('\n').filter((l) => l.includes('error :')).at(-1);
    assert.ok(!/(^|\D)47(\D|$)/.test(line.split('error :')[1]), line);
  }
});

test('rapport : contenu utile présent, partie non vérifiée dite telle quelle', () => {
  const { text, analysis } = reportFor([H.describeError(new TypeError('Cannot read properties of undefined'), { file: 'chrome-extension://a/sales-ui.js', line: 42 }, NOW, '1.30.0')]);
  for (const part of ['Version : 1.30.0', 'Chrome 140 · Windows', 'complète, il y a 1 jour, 3 annonces', 'sauvegarde complète : il y a 3 jours', 'en pause, 0/1', 'Refus de Vinted sur 7 jours : 1', 'ventes sans coût d’achat : 1 (ignoré)', 'sales-ui.js:42 · TypeError : Cannot read properties of undefined']) assert.ok(text.includes(part), part + '\n' + text);
  // Les contrôles ont bien trouvé quelque chose : le test ci-dessus ne passe pas parce que tout est vide.
  for (const key of ['saleUnreadable', 'saleNoCost', 'skuDuplicate', 'zeroStock', 'costOverPrice', 'sameListing']) assert.ok(n(analysis, key) > 0, key);
  const none = H.buildReport({ version: '<b>', ua: '', now: NOW, health: null, analysis: run({ cache: null }), storage: H.storageRows({}), refused: H.refusals(null, NOW), lot: null });
  for (const part of ['Version : inconnue', 'lecture : aucune', 'jamais vue sur cet appareil', 'annonces disparues qui ont encore des données : non vérifié', 'ERREURS : aucune']) assert.ok(none.includes(part), part);
});

test('panel : capture chargée avant les autres modules, vp_health hors sauvegarde, aucune requête', () => {
  const scripts = [...src('panel.html').matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(scripts.slice(0, 2), ['health-lib.js', 'health-log.js']);
  assert.ok(scripts.indexOf('health-ui.js') > scripts.indexOf('backup-lib.js') && scripts.indexOf('health-ui.js') < scripts.indexOf('nav-ui.js'));
  assert.ok(!B.KEYS.includes('vp_health'));
  for (const f of ['health-lib.js', 'health-log.js', 'health-ui.js']) assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|sendMessage/.test(src(f)), f);
  // Une seule suppression possible dans l'interface : les clés rendues par removable().
  assert.deepEqual(src('health-ui.js').match(/local\.(?:remove|clear|set)\([^)]*\)/g), ['local.remove(keys)']);
  const css = src('health.css');
  assert.equal(css.split('{').length, css.split('}').length);
  assert.ok(!/#[0-9a-f]{3,8}\b(?![-\w])|rgba?\(|body\.dark/i.test(css.replace(/#health[\w-]*/g, '')));
});
