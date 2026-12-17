const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../report-lib.js');

const sales = [
  { id: 'a', title: 'Pull', soldAt: '2026-12-03', saleAmount: 30, receivedAmount: 28, purchaseCost: 10, platformFees: 0, shippingCost: 0, category: 'Vêtements' },
  { id: 'b', title: '=Jean', soldAt: '2026-12-10', saleAmount: 20 },
  { id: 'c', title: 'Veste', soldAt: '2026-11-20', receivedAmount: 15, purchaseCost: 5, platformFees: 0, shippingCost: 0 },
  { id: 'd', title: 'Annulée', soldAt: '2026-12-12', receivedAmount: 40, purchaseCost: 5, platformFees: 0, shippingCost: 0, lifecycle: { status: 'annulation' } },
];
const expenses = [{ id: 'e', date: '2026-12-05', category: 'packaging', amount: 5, label: 'Cartons' }, { id: 'f', date: '2026-11-05', category: 'packaging', amount: 9, label: 'Autre mois' }];

test('rapport du mois : ventes, encaissé, dépenses du mois seulement, annulées exclues, comparaison au mois précédent', () => {
  const r = R.monthlyReport({ month: '2026-12', sales, expenses, items: [{ status: 'online', price: 12 }, { status: 'online', price: 8 }, { status: 'sold', price: 3 }] });
  assert.equal(r.label, 'décembre 2026');
  assert.deepEqual(r.sales.map((s) => s.id), ['a', 'b']);
  assert.equal(r.cancelledCount, 1);
  assert.equal(r.collected, 28);
  assert.equal(r.summary.knownProfit, 18);
  assert.equal(r.expenses.total, 5);
  assert.equal(r.summary.net, 13);
  assert.equal(r.pendingCount, 1);
  assert.equal(r.previous.label, 'novembre 2026');
  assert.equal(r.previous.salesCount, 1);
  assert.deepEqual(r.best.map((b) => b.id), ['a']);
  assert.deepEqual(r.listings, { online: 2, value: 20, sold: 1 });
});

test('mois précédent de janvier et mois invalide refusé', () => {
  assert.equal(R.prevMonth('2027-01'), '2026-12');
  assert.throws(() => R.monthlyReport({ month: '2026-13' }), /Mois invalide/);
});

test('CSV : montants à virgule, formules neutralisées, détail des ventes', () => {
  const csv = R.toCsv(R.monthlyReport({ month: '2026-12', sales, expenses }));
  assert.ok(csv.startsWith('\uFEFF"Rapport décembre 2026"'));
  assert.ok(csv.includes('"Ventes";"Encaissé, versements reçus (EUR)";"28,00"'));
  assert.ok(csv.includes('"Résultat";"Résultat net (EUR)";"13,00"'));
  assert.ok(csv.includes('"\'=Jean"'));
  assert.ok(!csv.includes('Annulée'));
});