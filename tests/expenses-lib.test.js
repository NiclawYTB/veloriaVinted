const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../expenses-lib.js');
const B = require('../backup-lib.js');

const base = { id: 'e1', date: '2026-12-05', amount: '4,90', category: 'packaging', label: 'Enveloppes bulles', paymentMethod: 'carte', reference: 'F-001' };

test('une dépense valide est normalisée (virgule, montant arrondi)', () => {
  const e = E.normalizeExpense(base);
  assert.equal(e.amount, 4.9);
  assert.equal(e.category, 'packaging');
  assert.equal(e.paymentMethod, 'carte');
});

test('refus : montant nul ou négatif, date impossible, catégorie inconnue, libellé vide', () => {
  assert.throws(() => E.normalizeExpense({ ...base, amount: '0' }), /supérieur à 0/);
  assert.throws(() => E.normalizeExpense({ ...base, amount: '-2' }), /supérieur à 0/);
  assert.throws(() => E.normalizeExpense({ ...base, date: '2026-02-30' }), /Date/);
  assert.throws(() => E.normalizeExpense({ ...base, category: 'impots' }), /catégorie/);
  assert.throws(() => E.normalizeExpense({ ...base, label: '  ' }), /Indique/);
  assert.throws(() => E.normalizeExpense({ ...base, id: '__proto__' }), /Identifiant/);
});

test('moyen de paiement inconnu ramené à « non précisé »', () => {
  assert.equal(E.normalizeExpense({ ...base, paymentMethod: 'bitcoin' }).paymentMethod, '');
});

test('collection : entrées illisibles ignorées, doublons d’identifiant retirés, tri du plus récent', () => {
  const rows = E.normalizeCollection([base, { ...base, id: 'e2', date: '2026-12-20' }, { ...base }, { id: 'bad' }]);
  assert.deepEqual(rows.map((e) => e.id), ['e2', 'e1']);
});

const month = [
  base,
  { ...base, id: 'e2', amount: 20, category: 'stock', label: 'Lot de jeux en brocante' },
  { ...base, id: 'e3', amount: 6, category: 'travel', label: 'Essence brocante' },
  { ...base, id: 'e4', date: '2026-11-30', amount: 100, category: 'equipment', label: 'Lampe photo' },
];

test('synthèse de la période : total, fonctionnement et achats de stock séparés', () => {
  const s = E.summarize(month, { from: '2026-12-01', to: '2026-12-31' });
  assert.equal(s.count, 3);
  assert.equal(s.total, 30.9);
  assert.equal(s.operating, 10.9);
  assert.equal(s.stockPurchases, 20);
  assert.deepEqual(s.byCategory.map((c) => [c.id, c.total]), [['stock', 20], ['packaging', 4.9], ['travel', 6]]);
});

test('résultat net : les achats de stock ne sont pas retirés une deuxième fois', () => {
  const s = E.summarize(month, { from: '2026-12-01', to: '2026-12-31' });
  assert.equal(E.netResult(50, s), 39.1);
  assert.equal(E.netResult(null, s), null);
});

test('filtres : catégorie et recherche dans libellé, référence et notes', () => {
  assert.deepEqual(E.filter(month, { category: 'travel' }).map((e) => e.id), ['e3']);
  assert.deepEqual(E.filter(month, { q: 'BROCANTE', from: '2026-12-01' }).map((e) => e.id).sort(), ['e2', 'e3']);
  assert.deepEqual(E.filter(month, { q: 'f-001', to: '2026-11-30' }).map((e) => e.id), ['e4']);
});

test('export CSV : montants au format français et formules neutralisées', () => {
  const csv = E.toCsv([{ ...base, label: '=HYPERLINK("x")', notes: '+1' }]);
  assert.ok(csv.startsWith('\uFEFF"Date";"Catégorie"'));
  assert.ok(csv.includes('"4,90"'));
  assert.ok(csv.includes('"\'=HYPERLINK(""x"")"'));
  assert.ok(csv.includes('"\'+1"'));
});

test('la sauvegarde complète inclut les dépenses', () => {
  const parsed = B.parseFullBackup(B.createFullBackup({ vp_expenses: [base, { id: 'bad' }] }));
  assert.equal(parsed.data.vp_expenses.length, 1);
  assert.equal(parsed.sections[0].label, 'Dépenses');
});

test('export CSV filtré : mois, catégorie et recherche respectés', () => {
  const rows = E.filter(month, { from: '2026-12-01', to: '2026-12-31', category: 'travel', q: 'brocante' });
  const csv = E.toCsv(rows);
  assert.equal(rows.length, 1);
  assert.ok(csv.includes('"Essence brocante"'));
  assert.ok(!csv.includes('"Enveloppes bulles"'));
  assert.ok(!csv.includes('"Lot de jeux en brocante"'));
});

test('export CSV filtré : aucun résultat ne génère que les en-têtes', () => {
  const rows = E.filter(month, { from: '2026-12-01', to: '2026-12-31', category: 'equipment' });
  assert.equal(rows.length, 0);
  assert.equal(E.toCsv(rows).split('\\r\\n').length, 1);
});
