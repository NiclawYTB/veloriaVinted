const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../sales-bundle-lib.js');
const S = require('../sales-lib.js');
const Backup = require('../backup-lib.js');

const cents = (list) => list.reduce((a, n) => a + Math.round(n * 100), 0);
const draft = (extra = {}) => ({
  id: 'lot-1', method: 'proportional', soldAt: '2026-12-10', saleAmount: '30', createdAt: '2026-12-10T10:00:00.000Z',
  items: [
    { itemId: '1', title: 'Veste', sku: 'VL-1', listedPrice: '20', purchaseCost: '5' },
    { itemId: '2', title: 'Pull', sku: 'VL-2', listedPrice: '15', purchaseCost: '4' },
    { itemId: '', title: 'Écharpe', listedPrice: '5', purchaseCost: '1' },
  ], ...extra,
});

test('répartition égale : les centimes restants sont distribués, le total est exact', () => {
  assert.deepEqual(B.allocate(10, [1, 1, 1]), [3.34, 3.33, 3.33]);
  assert.deepEqual(B.allocate(0.02, [1, 1, 1]), [0.01, 0.01, 0]);
  assert.deepEqual(B.allocate(0, [1, 1]), [0, 0]);
  assert.deepEqual(B.allocate(null, [1, 1]), [null, null]);
});

test('répartition proportionnelle : suit les prix, plus grands restes d’abord', () => {
  assert.deepEqual(B.allocate(30, [2000, 1500, 500]), [15, 11.25, 3.75]);
  assert.deepEqual(B.allocate(1, [1, 2, 3]), [0.17, 0.33, 0.5]);
});

test('le total de contrôle reste égal à la transaction sur de nombreux cas', () => {
  for (let total = 0; total < 700; total += 7) for (let n = 1; n <= 9; n++) {
    const weights = Array.from({ length: n }, (_, i) => (i * 977 + total * 13) % 5000 + 1);
    assert.equal(cents(B.allocate(total / 100, weights)), total);
  }
  assert.equal(cents(B.allocate(999999999.99, [99999999999, 33333333333, 1])), 99999999999);
});

test('poids ou montants invalides refusés', () => {
  assert.throws(() => B.allocate(10, []));
  assert.throws(() => B.allocate(10, [0, 0]));
  assert.throws(() => B.allocate(10, [1.5]));
  assert.throws(() => B.allocate(-1, [1]));
});

test('build : une vente par article, coûts propres à chacun, totaux partagés exacts', () => {
  const r = B.build(draft({ receivedAmount: '28,01', platformFees: '1', shippingCost: '0', discount: '10' }));
  assert.deepEqual(r.sales.map((s) => s.id), ['lot-1-1', 'lot-1-2', 'lot-1-3']);
  assert.deepEqual(r.sales.map((s) => s.saleAmount), [15, 11.25, 3.75]);
  assert.deepEqual(r.sales.map((s) => s.purchaseCost), [5, 4, 1]);
  assert.equal(cents(r.sales.map((s) => s.receivedAmount)), 2801);
  assert.equal(cents(r.sales.map((s) => s.platformFees)), 100);
  assert.equal(cents(r.sales.map((s) => s.discount)), 1000);
  assert.equal(r.receivedTotal, 28.01);
  assert.equal(r.profitTotal, 17.01); // 28,01 − 10 de coûts − 1 de frais
  assert.equal(S.summarize(r.sales).revenue, 28.01);
  assert.ok(r.sales.every((s) => s.financialStatus === 'received' && s.bundle.id === 'lot-1' && s.bundle.size === 3));
});

test('build : un montant absent reste inconnu, jamais 0', () => {
  const r = B.build(draft({ financialStatus: 'pending' }));
  assert.ok(r.sales.every((s) => s.receivedAmount === null && s.platformFees === null));
  assert.equal(r.receivedTotal, null);
  assert.equal(r.profitTotal, null);
});

test('build : erreurs claires', () => {
  const items = draft().items;
  assert.throws(() => B.build(draft({ items: items.slice(0, 1) })), /au moins 2/);
  assert.throws(() => B.build(draft({ items: [items[0], items[0]] })), /deux fois/);
  assert.throws(() => B.build(draft({ items: [items[0], { ...items[1], listedPrice: '' }] })), /Pull/);
  assert.throws(() => B.build(draft({ items: [items[0], { listedPrice: '3' }] })), /Donne un nom/);
  assert.throws(() => B.build(draft({ method: 'hasard' })), /Méthode/);
  assert.throws(() => B.build(draft({ saleAmount: '' })), /montant de la vente/);
  assert.throws(() => B.build(draft({ saleAmount: 'abc' })), /Montant invalide/);
  assert.doesNotThrow(() => B.build(draft({ method: 'equal', items: [items[0], { ...items[1], listedPrice: '' }] })));
});

test('settle : versement global réparti sur un lot en attente, les autres ventes ne bougent pas', () => {
  const other = S.normalizeSale({ id: 'x', soldAt: '2026-12-01', receivedAmount: 9 });
  const rows = [...B.build(draft({ financialStatus: 'pending' })).sales, other];
  assert.equal(B.pending(rows).length, 1);
  const out = B.settle(rows, 'lot-1', { receivedAmount: '29,99', paidAt: '2026-12-12' });
  assert.equal(cents(out.slice(0, 3).map((s) => s.receivedAmount)), 2999);
  assert.ok(out.slice(0, 3).every((s) => s.financialStatus === 'received' && s.paidAt === '2026-12-12'));
  assert.deepEqual(out[3], other);
  assert.equal(B.pending(out).length, 0);
  assert.throws(() => B.settle(out, 'lot-1', { receivedAmount: 5 }), /déjà été modifié/);
});

test('settle : refuse un lot incomplet, un article annulé ou un montant vide', () => {
  const rows = B.build(draft({ financialStatus: 'pending' })).sales;
  assert.throws(() => B.settle(rows.slice(1), 'lot-1', { receivedAmount: 5 }), /un par un/);
  assert.throws(() => B.settle([S.updateLifecycle(rows[0], { status: 'annulation' }), ...rows.slice(1)], 'lot-1', { receivedAmount: 5 }), /un par un/);
  assert.throws(() => B.settle(rows, 'lot-1', { receivedAmount: '' }), /Indique le montant/);
  assert.throws(() => B.settle(rows, 'inconnu', { receivedAmount: 5 }), /introuvable/);
});

test('le lien de lot survit à la modification, à la sauvegarde complète et à l’export CSV', () => {
  const rows = B.build(draft({ receivedAmount: '30' })).sales;
  assert.deepEqual(S.normalizeSale({ ...rows[0], privateNotes: 'ok' }).bundle, { id: 'lot-1', method: 'proportional', size: 3 });
  const section = Backup.SECTIONS.find((s) => s.key === 'vp_sales');
  assert.deepEqual(section.clean(JSON.parse(JSON.stringify(rows))).value, rows);
  assert.match(S.toCSV(rows).split('\r\n')[1], /"lot-1"/);
});

test('une ancienne vente ou un lien de lot abîmé reste une vente simple', () => {
  const base = { id: 'a', soldAt: '2026-12-01' };
  for (const bundle of [undefined, null, 'x', [], {}, { id: 'l', method: 'autre', size: 3 }, { id: 'l', method: 'equal', size: 1 }, { id: '', method: 'equal', size: 2 }]) assert.equal(S.normalizeSale({ ...base, bundle }).bundle, null);
});
