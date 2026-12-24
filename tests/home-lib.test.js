const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../home-lib.js');
const D = require('../dashboard-lib.js');
const B = require('../backup-lib.js');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('Accueil : chaque ligne « À faire » peut être masquée (mêmes clés que todo())', () => {
  const body = src('dashboard-lib.js').split('const rows = [')[1].split('];')[0];
  const keys = [...body.matchAll(/\{ key: '(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(H.TODO.map(([k]) => k), keys);
});

test('Accueil : chaque tuile proposée existe dans le panel', () => {
  const code = ['panel.js', 'inventory-ui.js', 'stock-ui.js', 'checklist-ui.js'].map(src).join('\n');
  for (const [key] of H.LISTING_TILES) assert.ok(code.includes("['" + key + "', ") || code.includes("dataset.tile = '" + key + "'"), key);
});

test('Accueil : rien de masqué par défaut, bascule sans doublon ni clé inconnue', () => {
  assert.equal(H.hidden(undefined).size, 0);
  const one = H.toggle(undefined, 'todo:stale', false);
  assert.deepEqual(one, ['todo:stale']);
  assert.deepEqual(H.toggle(one, 'todo:stale', false), ['todo:stale']);
  assert.deepEqual(H.toggle(one, 'todo:inconnue', false), ['todo:stale']);
  assert.deepEqual(H.toggle(one, 'todo:stale', true), []);
  assert.deepEqual(H.clean(['tile:value', 'tile:value', 'x', 3]), { value: ['tile:value'], skipped: 3 });
});

test('Accueil : une ligne masquée qui a quelque chose à signaler est comptée', () => {
  const rows = D.todo({ items: [{ id: '1', status: 'draft' }, { id: '2', status: 'reserved' }] });
  const { visible, masked } = H.splitTodo(rows, ['todo:drafts', 'todo:stale']);
  assert.ok(visible.some((r) => r.key === 'reserved') && !visible.some((r) => r.key === 'drafts'));
  assert.equal(masked, 1); // « stale » est masquée aussi, mais n'avait rien à signaler
});

test('sauvegarde complète : choix de l’Accueil gardés, section illisible refusée', () => {
  const parsed = B.parseFullBackup(B.createFullBackup({ vp_home: ['todo:stale', 'tile:value', 'pirate'] }));
  assert.deepEqual(parsed.data.vp_home, ['todo:stale', 'tile:value']);
  assert.throws(() => B.parseFullBackup(JSON.stringify({ app: 'veloria-vinted', kind: 'full', schemaVersion: 1, data: { vp_home: { a: 1 } } })), /illisible/);
});
