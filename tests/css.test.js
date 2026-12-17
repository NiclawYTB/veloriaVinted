const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Une accolade oubliée fait passer tout le reste du fichier dans un bloc @media : les styles
// suivants ne s'appliquent plus sur grand écran (bug de la v1.8.0, styles du journal de stock).
test('panel.css : toutes les accolades sont fermées, aucun bloc ne déborde', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'panel.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  css.split('\n').forEach((line, i) => {
    for (const ch of line) { if (ch === '{') depth++; else if (ch === '}') depth--; }
    assert.ok(depth >= 0, 'accolade fermante en trop ligne ' + (i + 1));
  });
  assert.equal(depth, 0, 'accolade(s) non fermée(s)');
});