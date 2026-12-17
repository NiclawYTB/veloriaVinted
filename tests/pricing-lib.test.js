const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../pricing-lib.js');

const base = { cost: '15', fixedFees: '1', feePercent: '5', marginPercent: '30', discountPercent: '10', minimumPrice: '20' };

test('calcul du prix minimum : seuil de rentabilité et plancher utilisateur', () => {
  const r = P.calculate(base);
  assert.equal(r.valid, true);
  assert.equal(r.breakEvenPrice, 17);
  assert.equal(r.minimumPrice, 20);
  assert.equal(P.calculate({ ...base, minimumPrice: '' }).minimumPrice, 17);
});
test('marge cible et prix conseillé tiennent compte des frais variables', () => {
  const r = P.calculate(base);
  assert.equal(r.recommendedPrice, 27.5);
  assert.ok(r.potentialProfit > 0);
  assert.ok(Math.abs(r.potentialMargin - 30) < 1);
});
test('frais variables changent le prix conseillé', () => {
  assert.ok(P.calculate({ ...base, feePercent: 15 }).recommendedPrice > P.calculate({ ...base, feePercent: 0 }).recommendedPrice);
});
test('réduction anticipée est intégrée au prix affiché conseillé', () => {
  const a = P.calculate({ ...base, discountPercent: 0 });
  const b = P.calculate({ ...base, discountPercent: 20 });
  assert.ok(b.recommendedPrice > a.recommendedPrice);
  assert.ok(Math.abs(b.effectiveSalePrice - a.effectiveSalePrice) <= 0.5);
});
test('arrondis au demi-euro supérieur et montants aux centimes', () => {
  assert.equal(P.calculate({ cost: 10, fixedFees: 0, feePercent: 0, marginPercent: 0, discountPercent: 0 }).recommendedPrice, 10);
  assert.equal(P.normalizeMoney('1,239'), 1.24);
});
test('données manquantes ou invalides refusées proprement', () => {
  assert.equal(P.calculate({}).valid, false);
  assert.equal(P.calculate({ ...base, cost: '-1' }).valid, false);
  assert.equal(P.calculate({ ...base, marginPercent: '99' }).valid, false);
});
test('propositions bas/intermédiaire/haut sont ordonnées et expliquées', () => {
  const r = P.calculate(base);
  assert.equal(r.range.length, 3);
  assert.ok(r.range[0].price <= r.range[1].price && r.range[1].price <= r.range[2].price);
  assert.ok(r.range.every((x) => x.factor && Number.isFinite(x.profit)));
});
test('simulation compare prix affiché, offre et plancher', () => {
  const r = P.simulateOffers({ ...base, askingPrice: 40, offerPrice: 30 });
  assert.deepEqual(r.proposals.map((x) => x.label), ['Prix affiché', 'Offre reçue', 'Prix idéal', 'Prix minimum']);
  assert.deepEqual(r.proposals.map((x) => x.price), [40, 30, r.recommendedPrice ?? P.calculate(base).recommendedPrice, 20]);
  assert.equal(r.proposals[0].profit, 18.2);
  assert.equal(r.proposals[1].profit, 12.5);
  assert.equal(r.proposals[3].belowFloor, false);
});
test('un prix inférieur au coût est signalé comme une perte', () => {
  const r = P.simulateOffers({ ...base, askingPrice: 10, offerPrice: 12 });
  assert.equal(r.proposals[0].profit, -7.45);
  assert.equal(r.proposals[0].belowFloor, true);
});
test('historique sauvegardé localement : entrée et limite', () => {
  const r = P.calculate(base);
  const entry = P.createHistoryEntry({ itemId: '42', title: 'Jeu vidéo' }, r, '2026-12-16T00:00:00Z');
  assert.equal(entry.itemId, '42');
  assert.equal(P.trimHistory([entry, null, {}, ...Array(60).fill(entry)]).length, 50);
});
test('historique : une estimation sans offre ni données de simulation ne plante pas', () => {
  const entry = P.createHistoryEntry({ itemId: '42' }, P.calculate(base), '2026-12-16T00:00:00Z');
  assert.deepEqual(entry.scenarios, []);
});

test('le prix conseillé et toute la fourchette respectent un plancher supérieur à la cible', () => {
  const r = P.calculate({ ...base, minimumPrice: 60 });
  assert.equal(r.recommendedPrice, 67);
  assert.ok(r.range.every((entry) => entry.price * 0.9 >= 60));
  assert.ok(r.range[0].price <= r.range[1].price && r.range[1].price <= r.range[2].price);
});

test('comparaison avec les ventes réellement encaissées pour le même article ou SKU', () => {
  const sales = [
    { itemId: '42', sku: 'VL-42', receivedAmount: '20', soldAt: '2026-01-02' },
    { itemId: '42', sku: 'VL-42', receivedAmount: '30', soldAt: '2026-02-02' },
    { itemId: 'old-id', sku: 'VL-42', receivedAmount: '25', soldAt: '2026-03-02' },
    { itemId: 'other', sku: 'VL-other', receivedAmount: '99', soldAt: '2026-04-02' },
  ];
  assert.deepEqual(P.compareSales(sales, '42', 'VL-42'), {
    count: 3, average: 25, median: 25, minimum: 20, maximum: 30, latestDate: '2026-03-02',
  });
  assert.equal(P.compareSales(sales, 'missing', 'VL-missing'), null);
});

test('la réduction ne fait jamais passer le prix encaissé sous le plancher', () => {
  const r = P.calculate({ ...base, minimumPrice: 28 });
  assert.ok(r.effectiveSalePrice >= 28);
  assert.ok(r.range.every((entry) => entry.price * 0.9 >= 28));
});

test('le prix affiché est simulé après la réduction, mais une offre reçue reste brute', () => {
  const r = P.simulateOffers({ ...base, askingPrice: 40, offerPrice: 30, minimumPrice: 28 });
  assert.equal(r.proposals[0].effectivePrice, 36);
  assert.equal(r.proposals[0].profit, 18.2);
  assert.equal(r.proposals[1].effectivePrice, 30);
  assert.equal(r.proposals[1].profit, 12.5);
  assert.equal(r.proposals[1].belowFloor, false);
});
test('la suggestion tient compte de la réduction sur le prix affiché', () => {
  const input = { ...base, askingPrice: 30, discountPercent: 20, minimumPrice: 28 };
  const result = P.calculate(input);
  assert.ok(P.suggestions(input, result).some((line) => line.includes('Après la réduction anticipée')));
});


test('simulation de négociation compare offre, contre-proposition, prix idéal et plancher', () => {
  const r = P.simulateOffers({ ...base, askingPrice: 40, offerPrice: 18, counterPrice: 25 });
  assert.deepEqual(r.proposals.map((x) => x.label), ['Prix affiché', 'Offre reçue', 'Contre-proposition', 'Prix idéal', 'Prix minimum']);
  assert.ok(r.proposals.every((x) => Number.isFinite(x.profit) && Number.isFinite(x.margin) && Number.isFinite(x.roi) && Number.isFinite(x.gapToTarget)));
  assert.equal(r.proposals[1].belowFloor, true);
  assert.equal(r.proposals[3].belowFloor, false);
});

test('historique conserve les scénarios de négociation associés à l’article', () => {
  const input = { ...base, itemId: 'item-7', title: 'Console', askingPrice: 40, offerPrice: 22, counterPrice: 25 };
  const entry = P.createHistoryEntry(input, P.calculate(input), '2026-12-17T10:00:00Z');
  assert.equal(entry.itemId, 'item-7');
  assert.equal(entry.offerPrice, 22);
  assert.equal(entry.counterPrice, 25);
  assert.ok(entry.scenarios.some((scenario) => scenario.label === 'Contre-proposition'));
});
