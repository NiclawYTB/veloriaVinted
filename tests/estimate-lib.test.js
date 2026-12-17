const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('../estimate-lib.js');
const St = require('../cote/stats.js');

const mk = (id, price, extra = {}) => ({ id, title: 'Nike Air Max 90 baskets', brand: 'Nike', price, condition: 'Très bon état', status: 'online', url: 'https://www.vinted.fr/items/' + id, ...extra });
const item = mk(1, 45);

test('stats : un numéro de modèle différent ou une variante en plus ne compte pas', () => {
  assert.equal(St.relevance('air max 90', 'nike air max 90 blanc'), 1);
  assert.equal(St.relevance('air max 90', 'nike air max 95'), 0);
  assert.equal(St.relevance('iphone 12', 'iphone 12 pro'), 0);
  assert.deepEqual(St.stats([4, 1, 3, 2]), { n: 4, min: 1, max: 4, q1: 1.75, med: 2.5, q3: 3.25 });
});

test('estimation à partir de tes annonces et ventes comparables, avec l’écart à ton prix', () => {
  const listings = [item, mk(2, 28), mk(3, 30), mk(4, 32), mk(5, 27), mk(6, 35)];
  const sales = [{ id: 'v1', title: 'Nike Air Max 90 baskets', saleAmount: 30, receivedAmount: 29, soldAt: '2026-12-01' }];
  const r = X.estimateListing(item, listings, sales, { now: Date.parse('2026-12-17') });
  assert.equal(r.ok, true);
  assert.ok(r.est >= 27 && r.est <= 35, 'estimation dans la fourchette des comparables : ' + r.est);
  assert.ok(r.quick <= r.est && r.patient >= r.est);
  assert.equal(r.nSold, 1);
  assert.match(r.basis, /5 annonces et 1 vente à toi/);
  assert.equal(r.gap, Math.round((45 - r.est) * 100) / 100);
  assert.match(r.searchUrl, /^https:\/\/www\.vinted\.fr\/catalog\?search_text=.*Air%20Max%2090/i);
});

test('l’annonce estimée, les brouillons, les autres marques et les ventes annulées sont exclus', () => {
  const listings = [item, mk(2, 28, { status: 'draft' }), mk(3, 30, { brand: 'Adidas', title: 'Adidas Superstar' }), mk(4, 31)];
  const sales = [{ id: 'x', title: 'Nike Air Max 90 baskets', saleAmount: 30, lifecycle: { status: 'annulation' } }, { id: 'y', itemId: 1, title: 'Nike Air Max 90 baskets', saleAmount: 30 }];
  const { active, sold } = X.comparables(item, listings, sales);
  assert.deepEqual(active.map((c) => c.id), ['l3', 'l4']);
  assert.equal(sold.length, 0);
  const r = X.estimateListing(item, listings, sales);
  assert.equal(r.ok, false);
  assert.match(r.reason, /Pas assez d’articles comparables/);
  assert.match(r.searchUrl, /catalog\?search_text=/);
});

test('lien de comparaison : reste sur le domaine Vinted de l’annonce, jamais un autre site', () => {
  assert.match(X.searchUrl(mk(9, 10, { url: 'https://www.vinted.be/items/9' })), /^https:\/\/www\.vinted\.be\/catalog/);
  assert.match(X.searchUrl(mk(9, 10, { url: 'https://evil.example/items/9' })), /^https:\/\/www\.vinted\.fr\/catalog/);
});