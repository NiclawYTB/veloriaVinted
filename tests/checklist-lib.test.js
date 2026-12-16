const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../checklist-lib.js');
const B = require('../backup-lib.js');

const ready = { id: '1', status: 'online', photoCount: 5, price: 20, brand: 'Nintendo', condition: 'Très bon état' };
const allManual = { description: true, defects: true, measurements: true };

test('fiche complète : tous les points cochés', () => {
  const r = C.evaluate(ready, { cost: 8, stock: { location: 'A1' }, manual: allManual });
  assert.equal(r.complete, true);
  assert.equal(r.done, r.total);
  assert.deepEqual(r.missing, []);
});

test('points manquants listés, sans rien inventer', () => {
  const r = C.evaluate({ ...ready, photoCount: 1, brand: '' }, { cost: null, stock: { location: '' }, manual: { description: true } });
  assert.equal(r.complete, false);
  assert.deepEqual(r.checks.filter((c) => !c.ok).map((c) => c.key), ['photos', 'brand', 'cost', 'location', 'defects', 'measurements']);
  assert.match(r.checks[0].label, /\(1\)/);
});

test('un prix d’achat de 0 € compte comme noté', () => {
  assert.equal(C.evaluate(ready, { cost: 0 }).checks.find((c) => c.key === 'cost').ok, true);
});

test('chaque point indique sa source (annonce, données locales, manuel)', () => {
  const sources = C.evaluate(ready).checks.map((c) => c.source);
  assert.deepEqual([...new Set(sources)], ['vinted', 'local', 'manual']);
});

test('seules les annonces en ligne et les brouillons sont concernées', () => {
  assert.equal(C.applies({ status: 'online' }), true);
  assert.equal(C.applies({ status: 'draft' }), true);
  assert.equal(C.applies({ status: 'sold' }), false);
  assert.equal(C.applies({ status: 'reserved' }), false);
});

test('synthèse : fiches prêtes et à compléter', () => {
  const items = [ready, { ...ready, id: '2' }, { ...ready, id: '3', status: 'sold' }];
  const s = C.summarize(items, { costs: { 1: 5, 2: 5 }, stock: { 1: { location: 'A' }, 2: { location: 'B' } }, manual: { 1: allManual } });
  assert.deepEqual(s, { applicable: 2, complete: 1, incomplete: 1 });
});

test('cocher / décocher un point manuel, clés inconnues ou dangereuses refusées', () => {
  let m = C.toggle({}, '42', 'defects', true);
  assert.deepEqual(m, { 42: { defects: true } });
  m = C.toggle(m, '42', 'defects', false);
  assert.deepEqual(m, {});
  assert.deepEqual(C.toggle({}, '42', 'photos', true), {});
  assert.deepEqual(C.toggle({}, '__proto__', 'defects', true), {});
});

test('stockage validé : valeurs non booléennes et identifiants invalides ignorés', () => {
  const r = C.normalizeManual({ 1: { description: true, defects: 'oui', other: true }, 'a b': { description: true }, 2: 'x' });
  assert.deepEqual(r.value, { 1: { description: true } });
  assert.equal(r.skipped, 2);
});

test('la sauvegarde complète inclut les listes de contrôle', () => {
  const parsed = B.parseFullBackup(B.createFullBackup({ vp_checklist: { 1: allManual } }));
  assert.deepEqual(parsed.data.vp_checklist, { 1: allManual });
});
