const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../money-lib.js');
const S = require('../sales-lib.js');
const Bundle = require('../sales-bundle-lib.js');
const Backup = require('../backup-lib.js');

const sale = (id, o = {}) => ({ id, soldAt: '2026-12-10', receivedAmount: 20, paidAt: '2026-12-12', purchaseCost: 8, actualFees: 2, createdAt: '2026-12-10T10:00:00.000Z', ...o });
const DEC = { from: '2026-12-01', to: '2026-12-31' };
const row = (c, key) => c.rows.find((r) => r.key === key);

// ---------------------------------------------------------------- champ « plateforme » des ventes
test('plateforme : valeurs connues gardées, ancienne vente ou valeur illisible = non précisée', () => {
  assert.equal(S.normalizeSale(sale('a', { platform: 'leboncoin' })).platform, 'leboncoin');
  assert.equal(S.normalizeSale(sale('a', { platform: ' Vinted ' })).platform, 'vinted');
  for (const platform of [undefined, null, '', 'ebay', 'constructor', 3, {}]) assert.equal(S.normalizeSale(sale('a', { platform })).platform, '');
  assert.equal(S.platformLabel(''), 'Non précisée');
  assert.equal(S.normalizeSale(sale('a', { notes: 'Vendu sur Leboncoin' })).platform, '', 'jamais deviné depuis la note');
});

test('plateforme : filtre, compteurs et cumul avec les autres filtres', () => {
  const rows = S.normalizeCollection([sale('v', { platform: 'vinted', category: 'Jeux' }), sale('l', { platform: 'leboncoin', category: 'Jeux' }), sale('n')]);
  const ids = (f) => S.filterSales(rows, f).map((s) => s.id);
  assert.deepEqual(ids({ platform: 'vinted' }), ['v']);
  assert.deepEqual(ids({ platform: S.NO_PLATFORM }), ['n']);
  assert.deepEqual(ids({ platform: 'autre' }), []);
  assert.deepEqual(ids({}), ['v', 'l', 'n']);
  assert.deepEqual(ids({ category: S.categoryKey('jeux'), platform: 'leboncoin' }), ['l']);
  assert.deepEqual(S.salePlatforms(rows).map((p) => [p.key, p.count]), [['vinted', 1], ['leboncoin', 1], ['autre', 0], ['sans', 1]]);
});

test('plateforme : dernière colonne du CSV, vide si non précisée, les autres colonnes ne bougent pas', () => {
  const cells = S.toCSV([sale('a', { platform: 'leboncoin' }), sale('b')]).split('\r\n').map((l) => l.split(';'));
  assert.equal(cells[0].at(-1), '"Plateforme"');
  assert.equal(cells[0].at(-2), '"Lot"');
  assert.equal(cells[1].at(-1), '"Leboncoin"');
  assert.equal(cells[2].at(-1), '""');
});

test('plateforme : proposition groupée, Leboncoin à part, seules les ventes encore vides changent, annulable', () => {
  const rows = S.normalizeCollection([sale('1'), sale('2', { notes: 'Vendu sur Leboncoin' }), sale('3', { platform: 'autre' }), sale('4', { notes: 'livré' })]);
  assert.deepEqual(S.platformProposals(rows), { vinted: ['1', '4'], leboncoin: ['2'] });
  const r = S.setPlatform(rows, ['1', '3', '4', 'inconnu'], 'vinted');
  assert.deepEqual(r.changed, ['1', '4']);
  assert.deepEqual(r.rows.map((s) => s.platform), ['vinted', '', 'autre', 'vinted']);
  const undo = S.setPlatform(r.rows.map((s) => (s.id === '4' ? { ...s, platform: 'autre' } : s)), r.changed, '', 'vinted');
  assert.deepEqual(undo.rows.map((s) => s.platform), ['', '', 'autre', 'autre'], 'une correction faite entre-temps est gardée');
  assert.deepEqual(S.platformProposals(null), { vinted: [], leboncoin: [] });
});

test('plateforme : gardée par la vente en lot, son versement, l’après-vente et la sauvegarde complète', () => {
  const lot = Bundle.build({ id: 'lot', method: 'equal', soldAt: '2026-12-01', saleAmount: 20, financialStatus: 'pending', platform: 'leboncoin', items: [{ title: 'A' }, { title: 'B' }] }).sales;
  const paid = Bundle.settle(lot, 'lot', { receivedAmount: 20, paidAt: '2026-12-02' });
  assert.deepEqual(paid.map((s) => s.platform), ['leboncoin', 'leboncoin']);
  assert.equal(S.updateLifecycle(paid[0], { status: 'retour_demande' }).platform, 'leboncoin');
  const back = Backup.parseFullBackup(Backup.createFullBackup({ vp_sales: paid, vp_money: { preset: '3m' } }));
  assert.deepEqual(back.data.vp_sales.map((s) => s.platform), ['leboncoin', 'leboncoin']);
  assert.equal(back.data.vp_money.preset, '3m');
});

// ---------------------------------------------------------------- période
test('période : réglage illisible ou dates à l’envers = 12 mois ; mauvaise section de sauvegarde refusée', () => {
  for (const raw of [undefined, null, 'x', [], { preset: 'constructor' }, { preset: 'custom' }, { preset: 'custom', from: '2026-12-02', to: '2026-12-01' }]) assert.equal(M.normalizeSettings(raw).preset, '12m');
  assert.deepEqual(M.normalizeSettings({ preset: 'custom', from: '2026-12-01', to: '2026-02-30' }), { preset: 'custom', from: '2026-12-01', to: '' });
  assert.equal(M.clean([]).invalid, true);
});
test('période : mois calendaires entiers, passage d’année et février', () => {
  assert.deepEqual(M.bounds({ preset: 'month' }, '2028-02-10'), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(M.bounds({ preset: '3m' }, '2027-01-31'), { from: '2026-11-01', to: '2027-01-31' });
  assert.deepEqual(M.bounds({ preset: '12m' }, '2026-12-24'), { from: '2026-01-01', to: '2026-12-31' });
  assert.deepEqual(M.bounds({ preset: 'all' }, '2026-12-24'), { from: '', to: '' });
  assert.deepEqual(M.bounds({ preset: 'custom', to: '2026-05-02' }, '2026-12-24'), { from: '', to: '2026-05-02' });
});

// ---------------------------------------------------------------- plateformes
test('comparaison : chaque chiffre a son nombre de cas et la raison de ce qui manque', () => {
  const c = M.comparePlatforms([
    sale('1', { platform: 'vinted', listedAt: '2026-12-01' }), sale('2', { platform: 'vinted', receivedAmount: 30, purchaseCost: null }),
    sale('3', { platform: 'vinted', receivedAmount: null, paidAt: null, financialStatus: 'pending', saleAmount: 99 }),
    sale('4', { platform: 'vinted', lifecycle: { status: 'annulation' } }), sale('5'),
  ], DEC);
  const v = row(c, 'vinted');
  assert.equal(v.count, 3, 'annulée exclue');
  assert.deepEqual([v.revenue.value, v.revenue.count], [50, 2]);
  assert.match(v.revenue.reasons[0], /^1 vente sans versement/);
  assert.deepEqual([v.averageProfit.value, v.averageProfit.count, v.margin.value], [10, 1, 50]);
  assert.match(v.averageProfit.reasons[0], /^2 ventes/);
  assert.deepEqual([v.delay.value, v.delay.count], [9, 1]);
  assert.equal(row(c, 'leboncoin').count, 0);
  assert.equal(row(c, 'leboncoin').averageProfit.value, null, 'inconnu, pas 0');
  assert.equal(c.unspecified, 1);
  assert.equal(row(c, 'sans').label, 'Non précisée');
  assert.equal(row(c, 'autre'), undefined);
});
test('comparaison : mêmes ventes que l’historique filtré (datées du versement), remboursement déduit', () => {
  const rows = [sale('nov', { platform: 'vinted', soldAt: '2026-11-30', paidAt: '2026-12-02', lifecycle: { status: 'remboursement_effectue', refundedAmount: 5 } }), sale('jan', { platform: 'vinted', paidAt: '2027-01-02' })];
  const c = M.comparePlatforms(rows, DEC);
  assert.equal(c.total, S.filterSales(S.normalizeCollection(rows), DEC).length);
  assert.equal(row(c, 'vinted').revenue.value, 15);
});
test('gagnant : jamais sous 5 ventes au bénéfice connu de chaque côté', () => {
  const many = (platform, n, received, extra = {}) => Array.from({ length: n }, (_, i) => sale(platform + i, { platform, receivedAmount: received, ...extra }));
  assert.equal(M.comparePlatforms([...many('vinted', 9, 20), ...many('leboncoin', 4, 90)], DEC).verdict.status, 'insufficient');
  assert.equal(M.comparePlatforms([...many('vinted', 9, 20), ...many('leboncoin', 9, 90, { purchaseCost: null })], DEC).verdict.status, 'insufficient', 'bénéfice inconnu ne compte pas');
  const v = M.comparePlatforms([...many('vinted', 20, 20), ...many('leboncoin', 5, 30)], DEC).verdict;
  assert.deepEqual([v.status, v.winner, v.totalWinner], ['winner', 'leboncoin', 'vinted'], 'plus par vente ≠ plus au total');
  assert.equal(M.comparePlatforms([...many('vinted', 5, 20), ...many('leboncoin', 5, 20)], DEC).verdict.status, 'tie');
  assert.equal(M.comparePlatforms([...many('vinted', 7, 40), ...many('leboncoin', 7, 39)], DEC).verdict.status, 'close', 'moins de 10 % : pas de gagnant');
  assert.equal(M.comparePlatforms(null, DEC).verdict.status, 'insufficient');
});

// ---------------------------------------------------------------- argent bloqué
const item = (id, status = 'online') => ({ id: String(id), title: 'Objet ' + id, status, price: 20 });
test('argent bloqué : en ligne, réservé, brouillon ; quantité > 1 ; coût inconnu compté à part', () => {
  const b = M.blocked({ items: [item(1), item(2, 'reserved'), item(3, 'draft'), item(4), item(5, 'sold'), item(6, 'hidden'), item(7)],
    costs: { 1: 10.1, 2: 5, 3: '2,5', 5: 100, 6: 100, 7: 0 }, stock: { 1: { quantity: 3 }, 2: { quantity: 1 }, 3: { quantity: 0 } }, staleIds: ['1', 4] });
  assert.deepEqual([b.cost, b.objects, b.units, b.unknown], [37.8, 5, 7, 1]);
  assert.deepEqual([b.byStatus.online.cost, b.byStatus.reserved.cost, b.byStatus.draft.cost], [30.3, 5, 2.5]);
  assert.deepEqual([b.stale.cost, b.stale.objects, b.stale.unknown], [30.3, 2, 1]);
  assert.deepEqual([b.hidden, b.zeroStock], [1, 1]);
  assert.match(b.reasons[0], /^1 article au prix d’achat inconnu/);
});
test('argent bloqué : tout inconnu = inconnu, rien en vente = 0, données illisibles acceptées', () => {
  assert.equal(M.blocked({ items: [item(1)] }).cost, null);
  assert.equal(M.blocked({ items: [] }).cost, 0);
  assert.equal(M.blocked({ items: [item(1), null], costs: 'x', stock: [], drafts: {}, sales: 'x', partialRead: true }).reasons.length, 2);
});
test('argent bloqué : un objet republié n’est compté qu’une fois, même en chaîne ou en deux brouillons', () => {
  const drafts = [{ oldId: '1', draftId: '2', at: Date.parse('2026-12-05T12:00:00') }, { oldId: '2', draftId: '3', at: Date.parse('2026-12-08T12:00:00') }, { oldId: '1', draftId: '9', at: Date.parse('2026-12-09T12:00:00') }];
  const b = M.blocked({ items: [item(1), item(3), item(9, 'draft')], costs: { 1: 10, 2: 10, 3: 10, 9: 10 }, stock: { 1: { quantity: 2 } }, drafts });
  assert.deepEqual([b.objects, b.cost, b.duplicates], [1, 20, 2], 'le stock noté sur l’ancien numéro est repris');
  assert.equal(M.blocked({ items: [item(3)], costs: { 1: 7 }, drafts }).cost, 7, 'coût resté sur l’ancien numéro');
  const loop = [{ oldId: 'a', draftId: 'b' }, { oldId: 'b', draftId: 'a' }];
  assert.ok(M.blocked({ items: [item('a'), item('b')], costs: { a: 1, b: 1 }, drafts: loop }).objects >= 1, 'une boucle ne bloque pas');
});
test('argent bloqué : un article déjà vendu ne compte plus, sauf retour, annulation ou autre exemplaire', () => {
  const run = (o, extra = {}) => M.blocked({ items: [item(1)], costs: { 1: 10 }, sales: [sale('s', { itemId: '1', ...o })], ...extra }).objects;
  assert.equal(run({}), 0);
  assert.equal(run({ lifecycle: { status: 'annulation' } }), 1);
  assert.equal(run({ lifecycle: { status: 'retour_recu', returnState: 'recu' } }), 1);
  assert.equal(run({}, { stock: { 1: { quantity: 2 } } }), 1, 'plusieurs exemplaires : la quantité du stock fait foi');
  const drafts = [{ oldId: '1', draftId: '2', at: Date.parse('2026-12-20T12:00:00') }];
  assert.equal(M.blocked({ items: [item(2)], costs: { 2: 10 }, drafts, sales: [sale('s', { itemId: '1' })] }).objects, 1, 'republié après la vente : un autre exemplaire');
  assert.equal(M.blocked({ items: [item(1, 'sold'), item(2, 'draft')], costs: { 2: 10 }, drafts }).alreadySold, 1, 'vendu pendant que le brouillon attendait');
  assert.equal(M.blocked({ items: [item(1)], costs: { 1: 10 }, soldIds: ['1'] }).alreadySold, 1, 'vendu sur Leboncoin');
});

// ---------------------------------------------------------------- mouvements
const expense = (id, o = {}) => ({ id, date: '2026-12-05', amount: 10, category: 'packaging', label: 'Enveloppes', ...o });
test('mouvements : encaissé brut, remboursements à leur date, dépenses, solde', () => {
  const refunded = sale('r', { soldAt: '2026-11-01', paidAt: '2026-11-03', receivedAmount: 50, lifecycle: { status: 'remboursement_effectue', refundedAmount: 30, updatedAt: '2026-12-20T12:00:00.000Z', history: [
    { status: 'remboursement_effectue', at: '2026-11-20T12:00:00.000Z', refundedAmount: 10 }, { status: 'remboursement_effectue', at: '2026-12-20T12:00:00.000Z', refundedAmount: 30 }] } });
  const data = { sales: [sale('a'), refunded], expenses: [expense('e'), expense('hors', { date: '2026-10-01' })] };
  const dec = M.movements(data, DEC), all = M.movements(data);
  assert.deepEqual([dec.received, dec.refunds, dec.expenses, dec.balance], [20, 20, 10, -10]);
  assert.deepEqual([all.received, all.refunds, all.expenses, all.balance], [70, 30, 20, 20]);
});
test('mouvements : un achat noté en dépense ET en coût d’article n’est soustrait qu’une fois', () => {
  const m = M.movements({ sales: [sale('a', { purchaseCost: 8 })], expenses: [expense('e', { category: 'stock', amount: 8, label: 'Lot' })], costs: { 1: 8 } }, DEC);
  assert.deepEqual([m.expenses, m.stockPurchases, m.balance], [8, 8, 12]);
  assert.deepEqual(m.reasons.expenses, []);
  assert.equal(m.fees, 2);
});
test('mouvements : ce qui manque est expliqué', () => {
  const m = M.movements({ sales: [sale('a', { paidAt: null }), sale('b', { receivedAmount: null, paidAt: null }), sale('c', { lifecycle: { status: 'annulation' } }), { id: 'x' }], expenses: [] }, DEC);
  assert.equal(m.received, 20);
  const text = m.reasons.received.join(' | ');
  for (const re of [/1 vente sans versement/, /1 versement sans date/, /1 vente annulée/, /1 vente illisible/]) assert.match(text, re);
  assert.match(m.reasons.expenses[0], /aucune dépense notée/);
  assert.match(M.movements({ sales: [sale('a')], expenses: [expense('e')] }, DEC).reasons.expenses[0], /aucun achat d’article/);
  assert.deepEqual(M.movements({}).balance, 0);
});
test('mouvements : centimes exacts', () => {
  const m = M.movements({ sales: [sale('a', { receivedAmount: 0.1 }), sale('b', { receivedAmount: 0.2 })], expenses: [expense('e', { amount: 0.3 })] }, DEC);
  assert.deepEqual([m.received, m.balance], [0.3, 0]);
});

// ---------------------------------------------------------------- évolution
test('évolution : la somme des mois égale les mouvements de la période, mois vides compris', () => {
  const data = { sales: [sale('a'), sale('b', { soldAt: '2026-10-01', paidAt: '2026-10-02' })], expenses: [expense('e', { date: '2026-10-31' })] };
  const e = M.monthly(data, { preset: '3m' }, '2026-12-24');
  assert.deepEqual(e.months.map((m) => [m.month, m.received, m.out]), [['2026-10', 20, 10], ['2026-11', 0, 0], ['2026-12', 20, 0]]);
  assert.equal(e.months.reduce((n, m) => n + m.balance, 0), M.movements(data, M.bounds({ preset: '3m' }, '2026-12-24')).balance);
});
test('évolution : 6 mois pour « ce mois », 24 mois au plus pour « tout », rien sans mouvement', () => {
  const one = M.monthly({ sales: [sale('a')] }, { preset: 'month' }, '2026-12-24');
  assert.deepEqual([one.months.length, one.extended], [6, true]);
  const all = M.monthly({ sales: [sale('a'), sale('b', { soldAt: '2024-01-01', paidAt: '2024-01-01' })] }, { preset: 'all' }, '2026-12-24');
  assert.deepEqual([all.months.length, all.hiddenMonths, all.months.at(-1).month], [24, 12, '2026-12']);
  assert.deepEqual(M.monthly({}, { preset: 'all' }, '2026-12-24').months, []);
});
test('échelle : graduations rondes au-dessus du maximum', () => {
  for (const max of [0.4, 7, 20, 21, 99, 100, 101, 4321]) { const t = M.scale(max); assert.ok(t.at(-1) >= max && t[1] * 2 === t[2], String(max)); }
  assert.deepEqual(M.scale(0), [0, 1]);
});
