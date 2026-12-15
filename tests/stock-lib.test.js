const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../stock-lib.js');

test('normalizeQuantity accepte les entiers positifs et refuse les valeurs invalides', () => {
  assert.equal(S.normalizeQuantity('4'), 4);
  assert.equal(S.normalizeQuantity('0'), 0);
  assert.equal(S.normalizeQuantity('-1'), null);
  assert.equal(S.normalizeQuantity('1.5'), null);
  assert.equal(S.normalizeQuantity('abc'), null);
});

test('normalizeRecord fournit un SKU par défaut et borne les champs', () => {
  assert.deepEqual(S.normalizeRecord({ quantity: 3, location: 'Étagère A' }, '123'), {
    sku: 'VL-123', quantity: 3, location: 'Étagère A',
  });
  assert.equal(S.normalizeRecord({ quantity: -2 }, '123'), null);
});

test('summarize calcule le nombre de références et unités', () => {
  assert.deepEqual(S.summarize({
    a: { quantity: 2 }, b: { quantity: 5 }, c: { quantity: 0 },
  }), { trackedItems: 3, totalUnits: 7, lowStock: 1 });
});

test('toCsv exporte SKU, quantité et emplacement avec neutralisation CSV', () => {
  const csv = S.toCsv([{ id: '1', title: '=FORMULA', status: 'online', price: 12.5 }], {
    '1': { sku: '+SKU', quantity: 2, location: 'Étagère A' },
  });
  assert.match(csv, /^\\uFEFF/);
  assert.match(csv, /'=FORMULA/);
  assert.match(csv, /'\+SKU/);
  assert.match(csv, /Étagère A/);
});
