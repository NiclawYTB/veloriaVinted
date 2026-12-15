const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../inventory-lib.js');

test('normalizeCost accepte les décimales françaises et arrondit aux centimes', () => {
  assert.equal(V.normalizeCost('12,345'), 12.35);
  assert.equal(V.normalizeCost(' 8.5 '), 8.5);
  assert.equal(V.normalizeCost(''), null);
  assert.equal(V.normalizeCost(null), null);
});

test('normalizeCost refuse les montants négatifs et non numériques', () => {
  assert.equal(V.normalizeCost('-2'), null);
  assert.equal(V.normalizeCost('abc'), null);
});

test('estimateDelta calcule un écart uniquement avec deux montants valides', () => {
  assert.equal(V.estimateDelta(25, 12.5), 12.5);
  assert.equal(V.estimateDelta(10, 12), -2);
  assert.equal(V.estimateDelta(10, ''), null);
});

test('summarize distingue le coût suivi de l’écart estimé des annonces en ligne', () => {
  const items = [
    { id: 'a', status: 'online', price: 25 },
    { id: 'b', status: 'online', price: 10 },
    { id: 'c', status: 'sold', price: 30 },
  ];
  assert.deepEqual(V.summarize(items, { a: 12, b: 4, c: 15 }), {
    trackedCost: 31,
    trackedCount: 3,
    onlineEstimatedDelta: 19,
    onlineTrackedCount: 2,
  });
});

test('toCsv exporte les coûts et neutralise les formules de tableur', () => {
  const csv = V.toCsv([
    { id: '1', title: '=HYPERLINK("x")', status: 'online', price: 20, views: 3, favourites: 2, url: 'https://vinted.fr/items/1' },
  ], { '1': 8.5 });
  assert.match(csv, /^\uFEFF/);
  assert.match(csv, /'=HYPERLINK/);
  assert.match(csv, /20,00/);
  assert.match(csv, /8,50/);
  assert.match(csv, /11,50/);
});


test('createBackup exporte uniquement les coûts valides dans un format versionné', () => {
  const backup = JSON.parse(V.createBackup({ '123': '12,50', bad: '-1' }, '2026-12-16T00:00:00.000Z'));
  assert.equal(backup.app, 'veloria-vinted');
  assert.equal(backup.schemaVersion, 1);
  assert.deepEqual(backup.costs, { '123': 12.5 });
  assert.equal(backup.exportedAt, '2026-12-16T00:00:00.000Z');
});

test('parseBackup valide le format et ignore les entrées invalides', () => {
  const result = V.parseBackup(JSON.stringify({
    app: 'veloria-vinted',
    schemaVersion: 1,
    costs: JSON.parse('{"123":8.5,"bad id":4,"456":-2,"__proto__":7}'),
  }));
  assert.deepEqual(result, { costs: { '123': 8.5 }, imported: 1, skipped: 3 });
});

test('parseBackup refuse les fichiers étrangers, JSON invalides et trop volumineux', () => {
  assert.throws(() => V.parseBackup('{'), /JSON valide/);
  assert.throws(() => V.parseBackup(JSON.stringify({ app: 'other', schemaVersion: 1, costs: {} })), /compatible/);
  assert.throws(() => V.parseBackup('x'.repeat(1024 * 1024 + 1)), /1 Mo maximum/);
});

test('toCsv neutralise aussi les cellules qui commencent par une tabulation ou un retour chariot', () => {
  const csv = V.toCsv([{ id: '1', title: '\t=1+1', status: 'online', price: 1, views: 0, favourites: 0, url: '' }], {});
  assert.match(csv, /"'\t=1\+1"/);
});
