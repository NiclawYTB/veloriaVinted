const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../analytics-lib.js');

const DAY = A.DAY;
const at = (days) => 1_800_000_000_000 + days * DAY;
const snap = (days, views, favourites) => ({ at: at(days), views, favourites, totals: { views: Object.values(views).reduce((a,b)=>a+b,0), favourites: Object.values(favourites).reduce((a,b)=>a+b,0) } });

test('normalise les catégories privées et ignore les clés invalides', () => {
  assert.deepEqual(A.normalizeCategories({ '12': 'Jeux vidéo', 'bad/id': 'Autre', '13': 'hors liste' }), { '12': 'Jeux vidéo' });
});

test('compare les gains d’une période avec la période précédente sans inventer de relevé', () => {
  const items = [{ id: '1', title: 'Console', brand: 'Nintendo', status: 'online', views: 130, favourites: 12 }];
  const snaps = [
    snap(0, { 1: 50 }, { 1: 3 }),
    snap(7, { 1: 70 }, { 1: 5 }),
    snap(14, { 1: 100 }, { 1: 8 }),
    snap(21, { 1: 130 }, { 1: 12 }),
  ];
  const r = A.analyze({ items, snaps, days: 7, categories: { 1: 'Jeux vidéo' } });
  assert.equal(r.measured, true);
  assert.equal(r.previousMeasured, true);
  assert.equal(r.rows[0].viewsGain, 30);
  assert.equal(r.rows[0].favouritesGain, 4);
  assert.equal(r.summary.viewsChangePercent, 0);
  assert.equal(r.rows[0].category, 'Jeux vidéo');
  assert.equal(r.byBrand[0].name, 'Nintendo');
  assert.equal(r.byCategory[0].name, 'Jeux vidéo');
});

test('repère les signaux sans confondre absence de données et zéro', () => {
  const items = [
    { id: '1', title: 'Sans vues', status: 'online', views: 10, favourites: 1 },
    { id: '2', title: 'Vues sans favoris', status: 'online', views: 40, favourites: 1 },
    { id: '3', title: 'Favoris sans vente', status: 'online', views: 30, favourites: 5 },
  ];
  const snaps = [
    snap(0, { 1: 10, 2: 20, 3: 20 }, { 1: 1, 2: 1, 3: 2 }),
    snap(7, { 1: 10, 2: 40, 3: 30 }, { 1: 1, 2: 1, 3: 5 }),
  ];
  const r = A.analyze({ items, snaps, days: 7 });
  assert.deepEqual(r.lowGrowth.map((x) => x.id), ['1']);
  assert.deepEqual(r.viewsNoFavourites.map((x) => x.id), ['2']);
  assert.deepEqual(r.favouritesNoSale.map((x) => x.id), ['3']);
  assert.equal(A.analyze({ items, snaps: [snaps[1]], days: 7 }).measured, false);
});

test('classements incluent les annonces sans historique mais ne leur attribuent aucun gain', () => {
  const r = A.analyze({ items: [{ id: '1', views: 90, favourites: 8, status: 'online' }, { id: '2', views: 10, favourites: 1, status: 'online' }], snaps: [] });
  assert.equal(r.byViews[0].id, '1');
  assert.equal(r.rows[0].viewsGain, null);
  assert.equal(r.summary.viewsGain, null);
});

test('les annonces vendues et les statuts hors ligne ne sont pas incluses dans les alertes', () => {
  const items = [{ id: '1', views: 0, favourites: 0, status: 'sold' }];
  const snaps = [snap(0, { 1: 1 }, { 1: 0 }), snap(7, { 1: 1 }, { 1: 0 })];
  const r = A.analyze({ items, snaps, days: 7 });
  assert.equal(r.lowGrowth.length, 0);
});

test('ignore les clés de prototype dans les catégories privées', () => {
  const r = A.normalizeCategories({ '__proto__': 'Autre', constructor: 'Maison', prototype: 'Autre', '9': 'Maison' });
  assert.deepEqual(r, { '9': 'Maison' });
});
