const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../stock-movements-lib.js');

const make = (overrides = {}) => M.createMovement({
  id: 'move-1', itemId: 'item-1', type: 'purchase', quantity: 3,
  at: '2026-12-17T10:00:00.000Z', reason: 'Achat initial', ...overrides,
}, overrides.before ?? 0);

test('entrée achat : enregistre quantité positive et soldes avant/après', () => {
  const move = make();
  assert.equal(move.direction, 'in');
  assert.equal(move.quantity, 3);
  assert.equal(move.quantityBefore, 0);
  assert.equal(move.quantityAfter, 3);
});

test('sortie vente et perte diminuent le stock', () => {
  const sale = M.createMovement({ id: 'm2', itemId: 'i1', type: 'sale', quantity: 2, at: '2026-12-17T10:00:00Z' }, 5);
  const loss = M.createMovement({ id: 'm3', itemId: 'i1', type: 'lost', quantity: 1, at: '2026-12-17T11:00:00Z' }, 3);
  const damaged = M.createMovement({ id: 'm7', itemId: 'i1', type: 'damaged', quantity: 1, at: '2026-12-17T12:00:00Z' }, 2);
  assert.equal(sale.quantityAfter, 3);
  assert.equal(loss.quantityAfter, 2);
  assert.equal(damaged.quantityAfter, 1);
});

test('retour : entrée en stock', () => {
  const move = M.createMovement({ id: 'm4', itemId: 'i1', type: 'return', quantity: 1, at: '2026-12-17T10:00:00Z' }, 0);
  assert.equal(move.direction, 'in');
  assert.equal(move.quantityAfter, 1);
});

test('correction et ajout/retrait exceptionnel acceptent un sens explicite', () => {
  const correction = M.createMovement({ id: 'm5', itemId: 'i1', type: 'correction', direction: 'out', quantity: 2, at: '2026-12-17T10:00:00Z' }, 4);
  const exceptional = M.createMovement({ id: 'm6', itemId: 'i1', type: 'exceptional', direction: 'in', quantity: 5, at: '2026-12-17T10:00:00Z' }, 4);
  assert.equal(correction.quantityAfter, 2);
  assert.equal(exceptional.quantityAfter, 9);
});

test('quantités nulles, négatives, décimales, excessives et sorties en rupture refusées', () => {
  for (const quantity of [0, -1, 1.5, 'abc', 1000001]) {
    assert.throws(() => M.createMovement({ id: 'm', itemId: 'i', type: 'purchase', quantity, at: '2026-12-17T10:00:00Z' }, 0));
  }
  assert.throws(() => M.createMovement({ id: 'm', itemId: 'i', type: 'sale', quantity: 2, at: '2026-12-17T10:00:00Z' }, 1), /négative/);
});

test('types imposés dans le mauvais sens et dates invalides refusés', () => {
  assert.throws(() => M.createMovement({ id: 'm', itemId: 'i', type: 'sale', direction: 'in', quantity: 1, at: '2026-12-17' }, 1));
  assert.throws(() => M.createMovement({ id: 'm', itemId: 'i', type: 'purchase', quantity: 1, at: 'pas une date' }, 1));
});

test('historique trié du plus récent au plus ancien et filtré par type / SKU', () => {
  const older = M.createMovement({ id: 'old', itemId: 'i', type: 'purchase', quantity: 2, at: '2026-12-16T10:00:00Z' }, 0);
  const newer = M.createMovement({ id: 'new', itemId: 'i', type: 'sale', quantity: 1, at: '2026-12-17T10:00:00Z' }, 2);
  assert.deepEqual(M.history([older, newer]).map((m) => m.id), ['new', 'old']);
  assert.equal(M.history([older, newer], { type: 'sale' }).length, 1);
  assert.equal(M.history([older, newer], { query: 'vl-42', records: { i: { sku: 'VL-42' } } }).length, 2);
});

test('cohérence du solde courant et normalisation des mouvements invalides', () => {
  const move = make();
  assert.equal(M.isBalanceConsistent([move], 'item-1', 3), true);
  assert.equal(M.isBalanceConsistent([move], 'item-1', 2), false);
  const reserved = { id: '__proto__', itemId: 'i', type: 'purchase', direction: 'in', quantity: 1, at: '2026-12-17T10:00:00Z', quantityBefore: 0, quantityAfter: 1 };
  assert.equal(M.normalizeCollection([move, reserved]).length, 1);
  assert.equal(M.normalizeCollection([move, { ...move, at: '2026-12-18T10:00:00Z' }]).length, 1);
});
