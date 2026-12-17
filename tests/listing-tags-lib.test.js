const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../listing-tags-lib.js');

test('normalise les étiquettes autorisées et écarte les données invalides', () => {
  const result = T.clean({ 1001: 'to-photo', 1002: 'priority', 1003: 'unknown', 'bad id': 'bundle' });
  assert.deepEqual(result.value, { 1001: 'to-photo', 1002: 'priority' });
  assert.equal(result.skipped, 2);
});

test('attribue, remplace et retire une étiquette sans modifier la source', () => {
  const original = { 1001: 'to-photo' };
  const replaced = T.setTag(original, '1001', 'to-check');
  assert.deepEqual(original, { 1001: 'to-photo' });
  assert.deepEqual(replaced, { 1001: 'to-check' });
  assert.deepEqual(T.setTag(replaced, '1001', ''), {});
});

test('refuse les identifiants dangereux et les étiquettes inconnues', () => {
  assert.deepEqual(T.setTag({}, '__proto__', 'priority'), {});
  assert.deepEqual(T.setTag({}, '1001', 'unknown'), {});
  assert.equal(T.label('to-photo'), 'À photographier');
  assert.equal(T.label('unknown'), '');
});

test('filtre les annonces sans modifier la liste source', () => {
  const items = [{ id: '1' }, { id: '2' }, { id: '3' }];
  const tags = { 1: 'bundle', 2: 'priority' };
  assert.deepEqual(T.filter(items, tags, 'priority'), [{ id: '2' }]);
  assert.deepEqual(T.filter(items, tags, 'all'), items);
  assert.equal(items.length, 3);
});
