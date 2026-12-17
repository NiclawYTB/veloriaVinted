const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../ai-lib.js');

const items = [
  { id: '1', title: 'Pull', brand: 'Zara', size: 'M', condition: 'Très bon état', price: 5, views: 2, favourites: 0, status: 'online', age: 40, stale: true, photoCount: 3, url: 'https://www.vinted.fr/items/1' },
  { id: '2', title: 'Jean', brand: '', price: 12, views: 30, favourites: 4, status: 'sold' },
];

test('export : consignes, JSON lisible, seulement ce que le panel sait', () => {
  const r = A.buildExport({ items, costs: { 1: 2 }, tags: { 1: 'to-photo' }, now: Date.parse('2026-12-17') });
  assert.equal(r.count, 2);
  assert.ok(r.text.startsWith('# Mes annonces Vinted — 2 articles (export du 2026-12-17)'));
  assert.ok(r.text.includes('N\'invente jamais'));
  const data = A.extractJson(r.text);
  assert.equal(data.length, 2);
  assert.deepEqual(data[0], { id: '1', titre: 'Pull', marque: 'Zara', taille: 'M', etat: 'Très bon état', statut: 'en ligne', prix: 5, vues: 2, favoris: 0, photos: 3, en_ligne_depuis_jours: 40, endormie: true, prix_achat: 2, etiquette: 'to-photo', url: 'https://www.vinted.fr/items/1' });
  assert.equal(data[1].marque, null);
  assert.equal(data[1].statut, 'vendue');
});

test('export sans prix d’achat si l’utilisateur ne veut pas les partager', () => {
  const data = A.extractJson(A.buildExport({ items, costs: { 1: 2 }, includeCosts: false }).text);
  assert.equal('prix_achat' in data[0], false);
});

test('réponse de l’IA : dernier bloc JSON lu, prix « 7,50 € » compris, identifiants inconnus ignorés', () => {
  const reply = 'Bilan : …\n```json\n{"exemple":true}\n```\nPropositions :\n```json\n{"version":1,"articles":[{"id":"1","titre":"Pull Zara laine  taille M","prix":"7,50 €","conseil":"Prix trop bas."},{"id":"99","titre":"x"},{"id":"2"}]}\n```';
  const r = A.parseSuggestions(reply, ['1', '2'], Date.parse('2026-12-17T10:00:00Z'));
  assert.equal(r.error, null);
  assert.equal(r.count, 1);
  assert.equal(r.skipped, 2);
  assert.deepEqual(r.suggestions['1'], { titre: 'Pull Zara laine taille M', prix: 7.5, conseil: 'Prix trop bas.', at: '2026-12-17T10:00:00.000Z' });
  assert.deepEqual(A.editsFor(r.suggestions['1']), { title: 'Pull Zara laine taille M', price: 7.5 });
});

test('réponse illisible, titre trop long ou prix absurde : refusés', () => {
  assert.match(A.parseSuggestions('Désolé, je ne peux pas.', ['1']).error, /Aucun bloc JSON/);
  const r = A.parseSuggestions(JSON.stringify([{ id: '1', titre: 'x'.repeat(101), prix: 0, description: '' }]), ['1']);
  assert.equal(r.count, 0);
  assert.equal(A.editsFor(null), null);
});

test('sauvegarde : suggestions valides gardées, le reste écarté', () => {
  const r = A.clean({ 1: { titre: 'Pull', at: '2026-12-17T10:00:00.000Z' }, abc: { titre: 'x' }, 2: { prix: -1 } });
  assert.deepEqual(r.value, { 1: { titre: 'Pull', at: '2026-12-17T10:00:00.000Z' } });
  assert.equal(r.skipped, 2);
});