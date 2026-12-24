// Deux modules ne doivent pas partager un identifiant ni une classe CSS à préfixe : l'un viserait le bloc de l'autre.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
test('panel : aucun identifiant créé par deux modules différents', () => {
  const owners = new Map();
  for (const f of ['panel.html', ...fs.readdirSync(ROOT).filter((x) => /-ui\.js$/.test(x))]) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    if (f.startsWith('report')) continue; // page à part
    for (const [, id] of src.matchAll(/\bid="([A-Za-z][\w-]*)"/g)) owners.set(id, (owners.get(id) || new Set()).add(f));
  }
  const dup = [...owners].filter(([, s]) => s.size > 1).map(([id, s]) => id + ' : ' + [...s].join(', '));
  assert.deepEqual(dup, []);
});
test('panel : une feuille de style de module ne réutilise pas les classes d’une autre', () => {
  const owners = new Map();
  for (const f of ['sourcing.css', 'repricing.css', 'replies.css', 'money.css', 'health.css']) {
    const css = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, c] of css.matchAll(/\.((?:[a-z]+-)[\w-]+)/g)) owners.set(c, (owners.get(c) || new Set()).add(f));
  }
  const shared = /^(btn|sales|dlg|sale|muted|is)-?/;
  assert.deepEqual([...owners].filter(([c, s]) => s.size > 1 && !shared.test(c)).map(([c, s]) => c + ' : ' + [...s].join(', ')), []);
});
