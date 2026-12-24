const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../repricing-lib.js');
const B = require('../backup-lib.js');

const DAY = 864e5, NOW = Date.UTC(2026, 11, 24, 12);
const ago = (n) => NOW - n * DAY;
const it = (id, price, o = {}) => ({ id: String(id), title: 'Article ' + id, price, status: 'online', views: 40, favourites: 1, url: 'https://www.vinted.fr/items/' + id, canEdit: true, ...o });
const read = (at, items, o = {}) => ({ at, items, ...o });
const rec = (log, cache, o = {}) => R.record({ log, cache, now: NOW, ...o });

// ------------------------------------------------------------------ historique
test('historique : un point au premier relevé, puis seulement quand le prix change', () => {
  let log = rec(undefined, read(ago(10), [it(1, 20)])).log;
  assert.deepEqual(log, { 1: [[ago(10), 20]] });
  log = rec(log, read(ago(8), [it(1, 20)])).log;
  assert.deepEqual(log[1].length, 1);
  log = rec(log, read(ago(5), [it(1, 18)])).log;
  assert.deepEqual(log[1], [[ago(10), 20], [ago(5), 18]]);
  assert.deepEqual(rec(log, read(ago(5), [it(1, 18)])).log, log); // même lecture rejouée
  assert.deepEqual(rec(log, read(ago(7), [it(1, 25)])).log, log); // lecture plus ancienne que l'historique (sauvegarde restaurée)
});

test('historique : lecture partielle notée, mais elle ne dit rien des absentes', () => {
  const log = rec(undefined, read(ago(9), [it(1, 20), it(2, 30)])).log;
  const next = rec(log, read(ago(3), [it(1, 15)], { partial: true })).log;
  assert.deepEqual(next, { 1: [[ago(9), 20], [ago(3), 15]], 2: [[ago(9), 30]] });
  assert.deepEqual(rec(log, read(ago(3), [])).log, log); // lecture vide
});

test('historique : absente notée, effacée après 90 jours avec ses réglages, reprise si elle revient', () => {
  const state = { items: { 2: { floor: 9 } } };
  const old = R.record({ log: { 2: [[ago(200), 30]] }, state, cache: read(ago(95), [it(1, 20)]), now: ago(95) });
  assert.deepEqual(old.log[2], [[ago(200), 30], [ago(95), null]]);
  assert.deepEqual(old.state.items, { 2: { floor: 9 } });
  const back = rec(old.log, read(ago(1), [it(1, 20), it(2, 30)]), { state, now: ago(40) });
  assert.deepEqual(back.log[2], [[ago(200), 30]]);
  const gone = rec(old.log, read(ago(1), [it(1, 20)]), { state });
  assert.ok(!gone.log[2] && !gone.state.items[2] && gone.log[1]);
  assert.ok(rec({ 2: [[ago(200), 30], [ago(89), null]] }, read(ago(1), [it(1, 20)])).log[2]); // 89 jours : gardée
});

test('historique : 20 points au plus, le premier prix observé est toujours gardé', () => {
  let log = {};
  for (let i = 0; i < 30; i++) log = rec(log, read(ago(60 - i), [it(1, 100 - i)])).log;
  assert.equal(log[1].length, R.MAX_POINTS);
  assert.deepEqual(log[1][0], [ago(60), 100]);
  assert.deepEqual(log[1].at(-1), [ago(31), 71]);
});

test('historique : brouillon, annonce vendue et prix absent ne sont pas relevés', () => {
  const log = rec({ 2: [[ago(9), 30]] }, read(ago(1), [it(1, 20, { status: 'draft' }), it(2, 5, { status: 'sold' }), it(3, null), it(4, 0)])).log;
  assert.deepEqual(log, { 2: [[ago(9), 30]] });
});

test('republication : l’historique et les réglages passent sous le nouveau numéro, même deux fois de suite', () => {
  const log = { 1: [[ago(60), 30], [ago(50), 25]], 2: [[ago(40), 24]] }, state = { items: { 1: { floor: 12 } } };
  const drafts = [{ oldId: '1', draftId: '2' }, { oldId: '2', draftId: '3' }];
  const r = rec(log, read(ago(1), [it(3, 20)]), { drafts, state });
  assert.deepEqual(r.log, { 3: [[ago(60), 30], [ago(50), 25], [ago(40), 24], [ago(1), 20]] });
  assert.deepEqual(r.state.items, { 3: { floor: 12 } });
  // Encore un brouillon : l'ancienne reste la référence.
  const wait = rec({ 1: [[ago(60), 30]] }, read(ago(1), [it(1, 30), it(2, 20, { status: 'draft' })]), { drafts: drafts.slice(0, 1) });
  assert.deepEqual(wait.log, { 1: [[ago(60), 30]] });
  // Les deux en ligne en même temps : l'ancienne n'est plus relevée et ne pollue pas l'historique.
  const both = rec({ 1: [[ago(60), 30]] }, read(ago(1), [it(1, 30), it(2, 20)]), { drafts: drafts.slice(0, 1) });
  assert.deepEqual(both.log, { 2: [[ago(60), 30], [ago(1), 20]] });
  assert.deepEqual(rec(both.log, read(ago(0), [it(1, 30), it(2, 20)]), { drafts: drafts.slice(0, 1) }).log, both.log);
});

test('historique lu : premier prix observé, baisses, dernier changement ; tracé dès 2 prix', () => {
  const pts = [[ago(30), 25], [ago(20), 27], [ago(10), 22], [ago(5), 20], [ago(1), null]];
  const h = R.history(pts);
  assert.deepEqual([h.first[1], h.last[1], h.drops, h.diff, h.changedAt], [25, 20, 2, -5, ago(5)]);
  assert.equal(R.history([]), null);
  assert.equal(R.history([[ago(3), 9]]).changedAt, null);
  assert.equal(R.chart([[ago(3), 9]], NOW), null);
  const c = R.chart(pts, NOW);
  assert.equal(c.dots.length, 4);
  assert.ok(c.dots.every((d) => d.x >= 0 && d.x <= c.width && d.y >= 0 && d.y <= c.height) && !/NaN/.test(c.path));
  assert.ok(c.dots[1].y < c.dots[0].y && c.dots[3].y > c.dots[2].y); // plus cher = plus haut
});

// ------------------------------------------------------------------ prix proposé
const propose = (item, o = {}) => R.propose(item, { settings: o.settings, cost: o.cost, manual: o.manual });

test('proposition : normale, petite si beaucoup de favoris, plus franche si personne ne l’a vue', () => {
  const p = (o) => propose(it(1, 20, o), { cost: 5 });
  assert.deepEqual([p({}).level, p({}).price], ['drop', 18]);
  assert.deepEqual([p({ favourites: 5 }).level, p({ favourites: 5 }).price], ['small', 19]);
  assert.deepEqual([p({ favourites: 0, views: 20 }).level, p({ favourites: 0, views: 20 }).price], ['big', 17]);
  assert.equal(p({ favourites: 0, views: 21 }).level, 'drop'); // vue, mais n'a pas plu
  assert.equal(propose(it(1, 20), { cost: 5, settings: { unit: 'euro', dropEur: 3 } }).price, 17);
});

test('proposition : jamais sous le coût + marge, ni sous le plancher saisi', () => {
  const a = propose(it(1, 20), { cost: 17 });
  assert.deepEqual([a.price, a.limited, a.floor, a.floorFrom], [19, true, 19, 'cost']);
  const b = propose(it(1, 20), { cost: 5, manual: 19.5 });
  assert.deepEqual([b.price, b.floorFrom], [19.5, 'manual']);
  assert.equal(propose(it(1, 20), { cost: 17, manual: 10 }).floor, 19); // le plus haut des deux gagne
  for (const cost of [18, 25]) { const c = propose(it(1, 20), { cost }); assert.deepEqual([c.price, c.blocked], [null, 'floor']); }
  assert.equal(propose(it(1, 1), {}).blocked, 'min');
});

test('proposition : coût inconnu signalé, proposée quand même ; un coût de 0 € est connu', () => {
  const p = propose(it(1, 20));
  assert.deepEqual([p.price, p.costUnknown, p.floor], [18, true, null]);
  assert.equal(propose(it(1, 20), { cost: 'illisible' }).costUnknown, true);
  assert.deepEqual([propose(it(1, 20), { cost: 0 }).costUnknown, propose(it(1, 20), { cost: 0 }).floor], [false, 2]);
});

test('proposition : arrondi au plus proche, toujours sous le prix actuel et au-dessus du plancher', () => {
  const r = (price, rounding, cost = 0, o = {}) => propose(it(1, price), { cost, settings: { rounding, margin: 0, ...o } }).price;
  assert.equal(r(21, 'ninety'), 18.9);
  assert.equal(r(21, 'ninetynine'), 18.99);
  assert.equal(r(21, 'euro'), 19);
  assert.equal(r(3, 'ninety'), 2.9); // pas 1,90 €
  assert.equal(r(20, 'ninety', 18.5), 18.9);
  assert.equal(r(20, 'euro', 19.2), 19.2); // aucune terminaison possible entre plancher et prix : le plancher
  for (const rounding of ['none', 'ninety', 'ninetynine', 'euro']) for (const unit of ['percent', 'euro']) for (let c = 101; c < 9000; c += 37) for (const cost of [null, 0, c / 200, c / 101]) {
    const price = c / 100, p = propose(it(1, price), { cost, settings: { rounding, unit } });
    if (p.price == null) { assert.ok(p.blocked); continue; }
    assert.ok(p.price < price && p.price >= 1 && p.price >= (p.floor || 0) - 1e-9, JSON.stringify([price, cost, rounding, unit, p]));
    assert.ok(Math.abs(p.price * 100 - Math.round(p.price * 100)) < 1e-6);
  }
});

test('proposition : une baisse en euros ne coupe jamais plus de la moitié du prix', () => {
  assert.equal(propose(it(1, 5), { settings: { unit: 'euro', dropEur: 30 } }).price, 2.5);
});

// ------------------------------------------------------------------ liste de travail
const over = (items, o = {}) => R.overview({ cache: read(NOW, items), seen: Object.fromEntries(items.map((x) => [x.id, ago(30)])), now: NOW, ...o });

test('liste : après N jours sans vente, seulement les annonces en ligne, la plus en retard d’abord', () => {
  const items = [it(1, 20), it(2, 20), it(3, 20), it(4, 20, { status: 'reserved' }), it(5, 20, { status: 'sold' }), it(6, 20)];
  const v = over(items, { seen: { 1: ago(21), 2: ago(50), 3: ago(20), 4: ago(90), 5: ago(90) } });
  assert.deepEqual(v.due.map((r) => r.id), ['2', '1']);
  assert.deepEqual([v.due[0].urgent, v.due[1].urgent, v.undated, v.online], [true, false, 1, 4]);
  assert.match(v.due[0].reason, /^Au moins 50 jours en ligne, 1 favori, 40 vues$/);
  assert.equal(over(items.slice(0, 3), { seen: { 3: ago(20) }, state: { settings: { days: 20 } } }).due.length, 1);
});

test('liste : une republication relance le délai, une date inconnue n’est pas inventée', () => {
  const v = over([it(1, 20)], { relists: [{ id: '9', draftId: '1', at: new Date(ago(25)).toISOString() }] });
  assert.match(v.due[0].reason, /^25 jours depuis sa republication/);
  assert.equal(over([it(1, 20)], { relists: [{ id: '1', at: new Date(ago(2)).toISOString() }] }).due.length, 0);
  assert.deepEqual([over([it(1, 20)], { seen: {} }).due.length, over([it(1, 20)], { seen: {} }).undated], [0, 1]);
});

test('liste : prix baissé à la lecture suivante, l’annonce sort et le délai repart', () => {
  const log = { 1: [[ago(60), 20]] }, seen = { 1: ago(60) };
  assert.equal(over([it(1, 20)], { log, seen }).due.length, 1);
  assert.equal(over([it(1, 18)], { log, seen }).due.length, 0); // même si l'historique n'est pas encore écrit
  const later = R.overview({ cache: read(NOW, [it(1, 18)]), seen, log: { 1: [[ago(60), 20], [ago(22), 18]] }, now: NOW });
  assert.match(later.due[0].reason, /^22 jours depuis le dernier changement de prix/);
  assert.equal(later.due[0].past.drops, 1);
});

test('liste : « Plus tard » et « Laisser ce prix » mettent de côté, jusqu’à la date ou au changement de prix', () => {
  const items = [it(1, 20), it(2, 20)];
  let state = R.patchItem(undefined, '1', { later: { until: NOW + 7 * DAY, price: 20 } });
  state = R.patchItem(state, '2', { keep: 20 });
  const v = over(items, { state });
  assert.deepEqual([v.due.length, v.aside.map((r) => r.aside)], [0, ['later', 'keep']]);
  assert.deepEqual(R.overview({ cache: read(NOW, items), seen: { 1: ago(30), 2: ago(30) }, state, now: NOW + 7 * DAY }).due.map((r) => r.id), ['1']);
  assert.equal(over([it(2, 21)], { state }).due.length, 1); // prix changé sans relevé antérieur : de nouveau suivie
  assert.deepEqual(R.patchItem(state, '2', { keep: null }).items, { 1: state.items[1] });
});

test('liste : déjà au plancher à part, l’ancienne version republiée ignorée, coût suivi', () => {
  const v = over([it(1, 20)], { costs: { 1: 19 } });
  assert.deepEqual([v.due.length, v.blocked.length], [0, 1]);
  const dup = over([it(1, 20), it(2, 20)], { drafts: [{ oldId: '1', draftId: '2' }], costs: { 1: 17 } });
  assert.deepEqual(dup.due.map((r) => [r.id, r.proposal.floor]), [['2', 19]]);
});

test('données absentes ou illisibles : liste vide, sans erreur', () => {
  for (const x of [undefined, null, 'x', 3, [], { items: 'x' }, { items: [null, {}, { id: 1 }] }]) {
    const v = R.overview({ cache: x, seen: x, relists: x, drafts: x, costs: x, log: x, state: x, now: NOW });
    assert.deepEqual([v.due.length, v.settings], [0, R.DEFAULTS]);
  }
});

test('800 annonces et 200 brouillons : calcul rapide', () => {
  const items = Array.from({ length: 800 }, (_, i) => it(1000 + i, 10 + (i % 50)));
  const drafts = Array.from({ length: 200 }, (_, i) => ({ oldId: String(i + 1), draftId: String(1000 + i) }));
  const t = process.hrtime.bigint();
  assert.equal(over(items, { drafts }).due.length, 800);
  assert.ok(Number(process.hrtime.bigint() - t) / 1e6 < 1000);
});

// ------------------------------------------------------------------ règles et sauvegarde
test('règles : valeurs françaises acceptées, erreurs par champ, unité masquée jamais bloquante', () => {
  const ok = R.parseSettings({ days: '30', dropPct: '12,5', margin: '0', unit: 'percent', rounding: 'ninety', dropEur: 'abc' }, { dropEur: 7 });
  assert.deepEqual(ok.errors, {});
  assert.deepEqual([ok.value.days, ok.value.dropPct, ok.value.margin, ok.value.rounding, ok.value.dropEur], [30, 12.5, 0, 'ninety', 7]);
  const bad = R.parseSettings({ days: '2,5', dropPct: '80', margin: '', favHigh: '0' });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['days', 'dropPct', 'favHigh', 'margin']);
  assert.match(bad.errors.days, /entier entre 1 et 365/);
  assert.deepEqual(bad.value, R.DEFAULTS);
  assert.deepEqual(R.cleanSettings({ days: 1e9, unit: 'yen', dropPct: NaN, pirate: 1 }), R.DEFAULTS);
});

test('sauvegarde complète : règles, planchers et historique gardés, le reste nettoyé', () => {
  const vp_price_log = { 1: [[1000, 20], [2000, 18]], 2: [[1000, 5], [3000, null]], x: [[1, 2]], 3: 'x', 4: [[5, -1], ['a', 3], [9e15, 4]], 5: [[2000, 9], [1000, 10], [2500, 9]] };
  const vp_repricing = { settings: { days: 30, pirate: 1 }, items: { 1: { floor: 12, extra: 1 }, 2: { keep: 'x' }, y: { floor: 3 }, 3: { later: { until: 5000, price: 9 } } }, autre: 1 };
  const p = B.parseFullBackup(B.createFullBackup({ vp_price_log, vp_repricing }));
  assert.deepEqual(p.data.vp_price_log, { 1: [[1000, 20], [2000, 18]], 2: [[1000, 5], [3000, null]], 5: [[1000, 10], [2000, 9]] });
  assert.deepEqual(p.data.vp_repricing, { settings: { ...R.DEFAULTS, days: 30 }, items: { 1: { floor: 12 }, 3: { later: { until: 5000, price: 9 } } } });
  assert.deepEqual([R.cleanLog(vp_price_log).skipped, R.cleanState(vp_repricing).skipped], [3, 2]);
  assert.equal(R.cleanLog(JSON.parse('{"__proto__":[[1,2]]}')).skipped, 1);
  for (const key of ['vp_price_log', 'vp_repricing']) assert.throws(() => B.parseFullBackup(JSON.stringify({ app: 'veloria-vinted', kind: 'full', schemaVersion: 1, data: { [key]: [1] } })), /illisible/);
});

// ------------------------------------------------------------------ relecture : saisies, arrondi, données illisibles
test('prix saisi : écritures françaises acceptées, tout ce qui est ambigu est refusé', () => {
  for (const [text, value] of [['25', 25], ['25,5', 25.5], ['25.50', 25.5], ['25€50', 25.5], ['25 €', 25], ['25,50€', 25.5], ['1 200', 1200], ['1\u202f200,50 €', 1200.5], ['1.200', 1200], ['1.200,50', 1200.5], ['0', 0], [' 7 ', 7]])
    assert.equal(R.money(text), value, text);
  for (const text of ['25 50', '25 5', '1 20', '12 3456', '1.2.3', '1.200 300', '1.200.50', '1,250', '1,250.00', '0.100', '€25', '25€5', '25€€', '25 € 50', '2€5€', '25,', ',5', '-3', '+3', '1e3', '0x10', '12 euros', 'abc', '', ' ', '€', '. 5'])
    assert.equal(R.money(text), null, JSON.stringify(text));
  const bad = R.parseSettings({ days: '2 1', margin: '2 50', viewsLow: '1 200', smallEur: '1€50', dropPct: '10€' });
  assert.deepEqual(Object.keys(bad.errors).sort(), ['days', 'dropPct', 'margin']);
  assert.deepEqual([bad.value.viewsLow, bad.value.smallEur], [1200, 1.5]);
});

test('arrondi : ignoré s’il dépasse 1,5 fois la baisse voulue, le plancher reste respecté', () => {
  const r = (price, rounding, o = {}) => propose(it(1, price, o.item), { cost: o.cost, manual: o.manual, settings: { rounding, ...o.settings } });
  assert.deepEqual([r(2, 'euro').price, r(3, 'euro').price], [1.8, 2.7]);
  const small = { item: { favourites: 9 } };
  assert.deepEqual([r(2.9, 'ninety', small).price, r(4.9, 'ninety', small).price], [2.76, 4.66]);
  assert.deepEqual([r(21, 'euro').price, r(20, 'ninety').price], [19, 17.9]); // arrondi raisonnable : gardé
  const p = r(3, 'euro', { manual: 2.8 });
  assert.deepEqual([p.price, p.limited, p.blocked], [2.8, true, null]);
  for (const rounding of ['ninety', 'ninetynine', 'euro']) for (const unit of ['percent', 'euro']) for (let c = 101; c < 20000; c += 7) for (const manual of [null, Math.round(c / 1.07) / 100]) {
    const price = c / 100, plain = r(price, 'none', { manual, settings: { unit } }), x = r(price, rounding, { manual, settings: { unit } });
    if (x.price == null) { assert.equal(plain.price, null); continue; }
    const wanted = price - (unit === 'euro' ? price - 2 : price * 0.9);
    assert.ok(price - x.price <= 1.5 * wanted + 0.011 && x.price >= Math.max(1, x.floor || 0) - 1e-9 && x.price < price, JSON.stringify([price, rounding, unit, manual, x]));
  }
});

test('historique ou réglages d’une forme illisible : rendus tels quels, jamais remplacés', () => {
  const cache = read(ago(1), [it(1, 20)]);
  for (const bad of ['v2', 7, true, [], [[1, 2]]]) {
    const r = rec(bad, cache);
    assert.deepEqual([r.log, r.unreadable.log], [bad, true]);
    const s = rec({}, cache, { state: bad });
    assert.deepEqual([s.state, s.unreadable.state, s.log], [bad, true, { 1: [[ago(1), 20]] }]);
    assert.throws(() => R.patchItem(bad, '1', { floor: 5 }), /illisibles/);
    assert.throws(() => R.saveSettings(bad, R.DEFAULTS), /illisibles/);
  }
  for (const bad of [{ items: 'x' }, { items: [] , settings: {} }, { settings: 'x', items: { 1: { floor: 19 } } }]) {
    assert.deepEqual(rec({}, cache, { state: bad }).state, bad);
    assert.throws(() => R.patchItem(bad, '1', { floor: 5 }), /illisibles/);
    const v = over([it(1, 20)], { state: bad }); // plancher peut-être perdu : aucune proposition
    assert.deepEqual([v.unreadable.state, v.due.length], [true, 0]);
  }
  assert.deepEqual([over([it(1, 20)], { log: 'v2' }).unreadable, over([it(1, 20)], { log: 'v2' }).due.length], [{ log: true, state: false }, 1]);
  assert.equal(over([it(1, 20)], { log: 'v2' }).due[0].past, null); // pas de « aucun changement observé »
  assert.deepEqual(rec(undefined, cache).unreadable, { log: false, state: false }); // absent n'est pas illisible
});

test('historique : une entrée isolée illisible est gardée telle quelle, les autres continuent', () => {
  const log = { 1: [[ago(9), 20]], 2: 'v2', 3: [[ago(9), 5], ['hier', 6], [ago(8), 'x']], x: [[1, 2]], 4: [[9e15, 4]], 5: { a: 1 } };
  const same = rec(log, read(ago(9), []));
  assert.deepEqual(same.log, log); // simple ouverture
  const next = rec(log, read(ago(1), [it(1, 18), it(2, 20), it(3, 4), it(4, 7), it(5, 9)])).log;
  assert.deepEqual(next, { 1: [[ago(9), 20], [ago(1), 18]], 2: 'v2', 3: [['hier', 6], [ago(8), 'x'], [ago(9), 5], [ago(1), 4]], x: [[1, 2]], 4: [[9e15, 4], [ago(1), 7]], 5: { a: 1 } });
  assert.deepEqual(rec(next, read(ago(1), [it(1, 18), it(3, 4)])).log, next);
  // Republication : les points illisibles suivent, un historique d'une autre forme n'est pas écrasé.
  const moved = rec(log, read(ago(1), [it(7, 4), it(2, 20)]), { drafts: [{ oldId: '3', draftId: '7' }, { oldId: '1', draftId: '2' }] }).log;
  assert.deepEqual([moved[7], moved[3], moved[2], moved[1]], [[['hier', 6], [ago(8), 'x'], [ago(9), 5], [ago(1), 4]], undefined, 'v2', log[1].concat([[ago(1), null]])]);
  const v = over([it(1, 20), it(2, 20)], { log });
  assert.deepEqual(v.due.map((r) => [r.id, r.badLog]).sort(), [['1', false], ['2', true]]);
});

test('réglages : une entrée isolée illisible est gardée et signalée, même quand on enregistre à côté', () => {
  const items = { 1: { floor: 12, extra: 1 }, 2: 'x', 3: { floor2: 1 }, 4: { floor: 9, keep: 'x' }, y: { floor: 3 } }, state = { settings: { days: 9, pirate: 1 }, items, autre: 1 };
  assert.deepEqual(rec({}, read(ago(1), [it(1, 20)]), { state }).state, state);
  assert.deepEqual(R.patchItem(state, '5', { floor: 4 }), { ...state, items: { ...items, 5: { floor: 4 } } });
  assert.deepEqual(R.patchItem(state, '2', { floor: 4 }).items[2], { illisible: 'x', floor: 4 });
  assert.deepEqual(R.patchItem(state, '1', { floor: null }).items[1], { extra: 1 });
  const saved = R.saveSettings(state, { ...R.DEFAULTS, days: 30 });
  assert.deepEqual([saved.items, saved.settings.days, saved.settings.pirate, saved.autre], [items, 30, 1, 1]);
  const v = over([it(1, 20), it(2, 20), it(3, 20), it(4, 20)], { state });
  assert.deepEqual(v.due.map((r) => [r.id, r.badEntry]).sort(), [['1', false], ['2', true], ['3', true], ['4', true]]);
  const moved = rec({}, read(ago(1), [it(8, 20)]), { state, drafts: [{ oldId: '4', draftId: '8' }, { oldId: '2', draftId: '8' }] }).state.items;
  assert.deepEqual([moved[8], moved[4], moved[2]], [{ floor: 9, keep: 'x' }, undefined, 'x']);
});
