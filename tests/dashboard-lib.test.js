const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../dashboard-lib.js');

const sale = (id, soldAt, receivedAmount, purchaseCost = 5) => ({ id, soldAt, receivedAmount, purchaseCost, platformFees: 0, shippingCost: 0 });

test('bornes du mois, y compris février et mois de 30 jours', () => {
  assert.deepEqual(D.monthBounds('2026-02'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(D.monthBounds('2024-02'), { from: '2024-02-01', to: '2024-02-29' });
  assert.deepEqual(D.monthBounds('2026-11'), { from: '2026-11-01', to: '2026-11-30' });
});

test('chiffres du mois : ventes, encaissé, bénéfice, dépenses et résultat net', () => {
  const m = D.monthSummary({
    month: '2026-12',
    sales: [sale('a', '2026-12-02', 20), sale('b', '2026-12-10', 15), sale('c', '2026-11-30', 99)],
    expenses: [
      { id: 'e1', date: '2026-12-03', amount: 4, category: 'packaging', label: 'Enveloppes' },
      { id: 'e2', date: '2026-12-04', amount: 30, category: 'stock', label: 'Lot' },
    ],
    goals: { salesCount: 4 },
  });
  assert.equal(m.salesCount, 2);
  assert.equal(m.revenue, 35);
  assert.equal(m.knownProfit, 25);
  assert.equal(m.expenses, 34);
  assert.equal(m.operatingExpenses, 4);
  assert.equal(m.net, 21); // les achats de stock (30) ne sont pas retirés une deuxième fois
  assert.equal(m.progress.salesCount, 50);
});

test('mois vide : bénéfice et résultat inconnus plutôt que 0', () => {
  const m = D.monthSummary({ month: '2026-12', sales: [], expenses: [], goals: {} });
  assert.equal(m.salesCount, 0);
  assert.equal(m.knownProfit, null);
  assert.equal(m.net, null);
});

test('objectifs illisibles : le tableau de bord s’affiche quand même', () => {
  const m = D.monthSummary({ month: '2026-12', sales: [sale('a', '2026-12-02', 20)], goals: { revenue: -5 } });
  assert.equal(m.revenue, 20);
  assert.equal(m.goals.revenue, null);
});

const items = [
  { id: '1', status: 'online', photoCount: 5, price: 10, brand: 'A', condition: 'Bon' },
  { id: '2', status: 'online', photoCount: 1, price: 10, brand: 'A', condition: 'Bon' },
  { id: '3', status: 'draft' },
  { id: '4', status: 'reserved' },
  { id: '5', status: 'sold' },
];

test('À faire : chaque ligne compte, explique et dit où aller', () => {
  const rows = D.todo({ items, staleIds: ['2'], costs: { 1: 3 }, stock: { 1: { quantity: 0, location: 'A' } }, sales: [{ id: 's', soldAt: '2026-12-01', receivedAmount: 5 }] });
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(byKey.reserved.count, 1);
  assert.equal(byKey.stale.count, 1);
  assert.deepEqual(byKey.stale.go, { tab: 'listings', status: 'stale' });
  assert.equal(byKey.drafts.count, 1);
  assert.equal(byKey.noCost.count, 1);
  assert.equal(byKey.noStock.count, 1);
  assert.equal(byKey.checklist.count, 3); // 2 en ligne + 1 brouillon, aucun complet
  assert.equal(byKey.incompleteSales.count, 1);
  assert.deepEqual(byKey.incompleteSales.go, { tab: 'sales' });
});

test('À faire : rien à signaler, liste vide', () => {
  const allManual = { description: true, defects: true, measurements: true };
  const rows = D.todo({ items: [items[0]], costs: { 1: 3 }, stock: { 1: { quantity: 1, location: 'A' } }, manual: { 1: allManual } });
  assert.deepEqual(rows, []);
});

test('À faire : singulier pour 1, pluriel au-delà', () => {
  const one = D.todo({ items: [{ id: '1', status: 'draft' }] }).find((r) => r.key === 'drafts');
  const two = D.todo({ items: [{ id: '1', status: 'draft' }, { id: '2', status: 'draft' }] }).find((r) => r.key === 'drafts');
  assert.equal(one.label, 'brouillon à publier sur Vinted');
  assert.equal(two.label, 'brouillons à publier sur Vinted');
});


test('historique des lectures : filtre, tri, limite et ignore les snapshots invalides', () => {
  const snaps = [
    { at: 3000, totals: { views: 30, favourites: 3 } },
    { at: 1000, totals: { views: 10, favourites: 1 } },
    { at: 2000, totals: { views: 20, favourites: 2 } },
    { at: 4000, totals: { views: 'inconnu', favourites: 4 } },
    null,
  ];
  assert.deepEqual(D.snapshotHistory(snaps, 2).map((x) => [x.at, x.views, x.favourites]), [
    [2000, 20, 2], [3000, 30, 3],
  ]);
  assert.equal(D.snapshotHistory(null).length, 0);
});

test('historique des lectures : limite maximale de 45 points', () => {
  const snaps = Array.from({ length: 60 }, (_, i) => ({
    at: i + 1, totals: { views: i, favourites: i / 2 },
  }));
  const result = D.snapshotHistory(snaps, 100);
  assert.equal(result.length, 45);
  assert.equal(result[0].at, 16);
  assert.equal(result.at(-1).at, 60);
});
test('À faire : ventes conclues et paiements en attente comptés comme versements à recevoir',()=>{const rows=D.todo({sales:[{id:'a',soldAt:'2026-12-01',financialStatus:'concluded'},{id:'b',soldAt:'2026-12-02',financialStatus:'pending'},{id:'c',soldAt:'2026-12-03',financialStatus:'received',receivedAmount:4}]});const row=rows.find(x=>x.key==='pendingPayments');assert.equal(row.count,2);assert.equal(row.label,'ventes en attente de versement');assert.deepEqual(row.go,{tab:'sales'})});

test('Mon activité : par défaut, seulement l’essentiel Vinted', () => {
  const m = D.modules(undefined, {});
  assert.deepEqual(m, { pro: false, procurement: false, customers: false, operations: false });
  assert.deepEqual(D.hiddenTabs(m).sort(), ['customers', 'expenses', 'operations', 'procurement']);
});

test('Mon activité : un module déjà rempli reste visible tant qu’il n’a pas été réglé', () => {
  const data = { vp_expenses: [{ id: 'e1' }], vp_procurement: { suppliers: [{ id: 's' }], lots: [] }, vp_customer_crm: { customers: [] }, vp_ops_state: { tasks: [] } };
  assert.deepEqual(D.modules(null, data), { pro: true, procurement: true, customers: false, operations: false });
  // Le choix enregistré l'emporte, dans les deux sens.
  assert.deepEqual(D.modules({ pro: false, customers: true }, data), { pro: false, procurement: true, customers: true, operations: false });
  assert.deepEqual(D.hiddenTabs(D.modules({ pro: true, procurement: true, customers: true, operations: true })), []);
  assert.deepEqual(D.modules(['x'], {}).pro, false);
});
