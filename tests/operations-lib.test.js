const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../operations-lib.js');

const item = (id, extra = {}) => ({ id, title: 'Article ' + id, status: 'online', price: 30, views: 100, favourites: 2, ...extra });
const snap = (at, views, favourites) => ({ at, views, favourites, totals: { views: 100, favourites: 2 } });

test('normalise et borne les tâches, états terminés et historique', () => {
  const state = O.normalizeState({ tasks: [{ id: 't1', title: 'Contrôle', priority: 'high' }, { id: '__proto__', title: 'bad' }], completed: { 'alert-1': '2026-12-01T10:00:00Z' }, history: [] });
  assert.equal(state.tasks.length, 1);
  assert.equal(state.tasks[0].priority, 'high');
  assert.ok(state.completed['alert-1']);
});

test('détecte une annonce marquée à vérifier et un stock incohérent', () => {
  const alerts = O.buildAlerts({ items: [item('1'), item('2')], tags: { '1': 'to-check' }, stock: { '2': { quantity: 0 } } });
  assert.ok(alerts.some((a) => a.id === 'listing-update-1'));
  assert.ok(alerts.some((a) => a.id === 'stock-zero-2' && a.priority === 'critical'));
  assert.ok(O.buildAlerts({ items: [item('3')], stock: { '3': { quantity: 1 } } }).some((a) => a.id === 'stock-low-3'));
});

test('performance : exige deux relevés réels, un gain de vues et zéro favori gagné', () => {
  const items = [item('1')], snaps = [
    snap(1_800_000_000_000, { 1: 50 }, { 1: 1 }),
    snap(1_800_000_000_000 + 7 * 864e5, { 1: 80 }, { 1: 1 }),
  ];
  assert.ok(O.buildAlerts({ items, snaps }).some((a) => a.id === 'conversion-1'));
  assert.ok(!O.buildAlerts({ items, snaps: [snaps[1]] }).some((a) => a.category === 'conversion'));
});

test('prix : utilise uniquement une recommandation préalablement enregistrée', () => {
  const alerts = O.buildAlerts({ items: [item('1', { price: 50 })], pricingHistory: [{ itemId: '1', at: '2026-12-01T00:00:00Z', recommendedPrice: 40 }] });
  assert.ok(alerts.some((a) => a.id === 'price-1'));
  assert.ok(!O.buildAlerts({ items: [item('1', { price: 50 })] }).some((a) => a.category === 'price'));
});

test('vente : signale le versement et les retours à suivre sans recréer les statuts', () => {
  const sale = { id: 's1', itemId: '1', title: 'Console', soldAt: '2026-12-01', saleAmount: 20, financialStatus: 'pending', lifecycle: { status: 'conclue' } };
  const alerts = O.buildAlerts({ sales: [sale] });
  assert.ok(alerts.some((a) => a.id === 'sale-followup-s1' && a.targetTab === 'sales'));
});

test('ajoute une tâche, conserve sa création puis enregistre sa clôture', () => {
  const created = O.addManualTask({}, { title: 'Préparer un colis', priority: 'high' }, { id: 'manual-1', now: '2026-12-01T10:00:00Z' });
  assert.equal(created.state.tasks.length, 1);
  assert.equal(created.state.history[0].action, 'created');
  const done = O.completeTask(created.state, created.task, '2026-12-01T11:00:00Z');
  assert.equal(done.tasks[0].completedAt, '2026-12-01T11:00:00Z');
  assert.equal(done.history.at(-1).action, 'completed');
});

test('une alerte terminée reste masquée après reconstruction et la clôture est historisée', () => {
  const alert = { id: 'stale-1', title: 'Annonce ancienne', priority: 'normal' };
  const state = O.completeTask({}, alert, '2026-12-01T11:00:00Z');
  assert.deepEqual(O.openAlerts([alert], state), []);
  assert.equal(state.history[0].title, alert.title);
});

test('refuse les tâches vides et les identifiants invalides', () => {
  assert.throws(() => O.addManualTask({}, { title: ' ' }, { id: 'manual-2' }), /titre/);
  assert.throws(() => O.completeTask({}, { id: '__proto__' }), /invalide/);
});
