const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../analytics-lib.js');

const DAY = A.DAY;
const now = 1_800_000_000_000;
const item = (id, views, brand = 'Nintendo', status = 'online') => ({ id: String(id), title: 'Article ' + id, brand, views, status });

test('compare les vues quotidiennes à la médiane de la même marque', () => {
  const items = [item(1, 30), item(2, 60), item(3, 90), item(4, 120)];
  const seen = { 1: now - 3 * DAY, 2: now - 3 * DAY, 3: now - 3 * DAY, 4: now - 3 * DAY };
  const result = A.visibilityScores({ items, seen, now });
  assert.equal(result.measured, 4);
  assert.equal(result.insufficient, 0);
  assert.equal(result.rows[0].id, '1');
  assert.equal(result.rows[0].band, 'low');
  assert.equal(result.rows[3].band, 'high');
  assert.equal(result.rows[0].medianViewsPerDay, 25);
});

test('exige au moins trois annonces comparables en plus de l’annonce évaluée', () => {
  const items = [item(1, 30), item(2, 60), item(3, 90)];
  const seen = { 1: now - 5 * DAY, 2: now - 5 * DAY, 3: now - 5 * DAY };
  const result = A.visibilityScores({ items, seen, now });
  assert.equal(result.measured, 0);
  assert.equal(result.rows.every((row) => row.score === null), true);
});

test('refuse de calculer avant trois jours d’observation', () => {
  const items = [item(1, 30), item(2, 60), item(3, 90), item(4, 120)];
  const seen = Object.fromEntries(items.map((entry) => [entry.id, now - 2 * DAY]));
  const result = A.visibilityScores({ items, seen, now });
  assert.equal(result.measured, 0);
  assert.equal(result.rows[0].band, 'insufficient');
});

test('la dernière republication connue remplace la première observation pour l’âge', () => {
  const items = [item(1, 30), item(2, 60), item(3, 90), item(4, 120)];
  const seen = Object.fromEntries(items.map((entry) => [entry.id, now - 30 * DAY]));
  const relistAt = { 1: now - DAY };
  const result = A.visibilityScores({ items, seen, relistAt, now });
  const first = result.rows.find((row) => row.id === '1');
  assert.equal(first.ageDays, 1);
  assert.equal(first.score, null);
});

test('isole les marques et exclut les annonces sans marque comparable', () => {
  const items = [item(1, 30), item(2, 60), item(3, 90), item(4, 120), item(5, 50, '')];
  const seen = Object.fromEntries(items.map((entry) => [entry.id, now - 5 * DAY]));
  const result = A.visibilityScores({ items, seen, now });
  assert.equal(result.rows.find((row) => row.id === '5').score, null);
});

test('ne calcule pas un ratio lorsque la médiane de référence est nulle', () => {
  const items = [item(1, 0), item(2, 0), item(3, 0), item(4, 0)];
  const seen = Object.fromEntries(items.map((entry) => [entry.id, now - 5 * DAY]));
  const result = A.visibilityScores({ items, seen, now });
  assert.equal(result.measured, 0);
});

test('ignore les annonces hors ligne et les compteurs inconnus', () => {
  const items = [item(1, 30), item(2, 60), item(3, 90), item(4, 120), item(5, 20, 'Nintendo', 'sold'), item(6, null)];
  const seen = Object.fromEntries(items.map((entry) => [entry.id, now - 5 * DAY]));
  const result = A.visibilityScores({ items, seen, now });
  assert.equal(result.rows.length, 5);
  assert.equal(result.rows.find((row) => row.id === '5'), undefined);
  assert.equal(result.rows.find((row) => row.id === '6').score, null);
});
