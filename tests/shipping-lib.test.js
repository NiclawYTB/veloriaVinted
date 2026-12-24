const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../shipping-lib.js');
const S = require('../sales-lib.js');
const D = require('../dashboard-lib.js');
const Backup = require('../backup-lib.js');

const TODAY = '2026-12-20';
const bundle = { id: 'lot-1', method: 'equal', size: 2 };
const rows = () => [
  { id: 'a', title: 'Veste', soldAt: '2026-12-15', financialStatus: 'pending' },
  { id: 'l1', title: 'Pull', soldAt: '2026-12-16', financialStatus: 'pending', bundle },
  { id: 'l2', title: 'Robe', soldAt: '2026-12-16', financialStatus: 'pending', bundle },
  { id: 'old', title: 'Vieille vente', soldAt: '2026-11-01', receivedAmount: 5 },
  { id: 'x', title: 'Annulée', soldAt: '2026-12-15', lifecycle: { status: 'annulation' } },
].map((s) => S.normalizeSale({ createdAt: '2026-12-15T00:00:00.000Z', ...s }));

test('rien n’est suivi tout seul ; un lot forme un seul colis, une vente annulée aucun', () => {
  const b = P.board(rows(), TODAY);
  assert.deepEqual([b.toShip.length, b.shipped.length], [0, 0]);
  assert.deepEqual(b.candidates.map((p) => [p.id, p.waiting]), [['lot-1', true], ['a', true], ['old', false]]);
});

test('suivi d’un lot : toutes ses ventes avancent ensemble', () => {
  let r = P.track(rows(), ['lot-1']);
  r = P.update(r, 'lot-1', { packed: true, tracking: ' AB12 ' });
  assert.ok(r.filter((s) => s.bundle).every((s) => s.shipping.packed && s.shipping.tracking === 'AB12'));
  assert.equal(r.find((s) => s.id === 'a').shipping, null);
  assert.equal(P.board(r, TODAY).toShip[0].title, 'Pull, Robe');
});

test('tri par date limite et niveau d’urgence', () => {
  let r = P.track(rows(), ['a', 'lot-1', 'old']);
  r = P.update(r, 'a', { deadline: '2026-12-21' });
  r = P.update(r, 'lot-1', { deadline: '2026-12-19' });
  const b = P.board(r, TODAY);
  assert.deepEqual(b.toShip.map((p) => [p.id, p.urgency]), [['lot-1', 'late'], ['a', 'soon'], ['old', 'none']]);
  assert.equal(b.lateCount, 1);
  assert.equal(P.board(P.update(r, 'a', { deadline: TODAY }), TODAY).toShip[1].urgency, 'today');
});

test('colis déposé puis annulé, retrait : la vente et son argent ne changent pas', () => {
  const start = rows();
  let r = P.update(P.track(start, ['a']), 'a', { shippedAt: TODAY });
  assert.equal(P.board(r, TODAY).toShip.length, 0);
  assert.equal(P.board(r, TODAY).shipped[0].id, 'a');
  r = P.update(r, 'a', { shippedAt: null });
  assert.equal(P.board(r, TODAY).toShip.length, 1);
  assert.deepEqual(P.untrack(r, 'a'), start);
});

test('dates impossibles et colis inconnus refusés', () => {
  const r = P.track(rows(), ['a']);
  assert.throws(() => P.update(r, 'a', { deadline: '2026-12-01' }), /date limite/);
  assert.throws(() => P.update(r, 'a', { shippedAt: '2026-02-30' }), /date d’envoi/);
  assert.throws(() => P.update(r, 'old', { packed: true }), /introuvable/);
  assert.throws(() => P.track(r, ['x']), /introuvable/);
  assert.equal(P.update(r, 'a', { deadline: '' }).find((s) => s.id === 'a').shipping.deadline, null);
});

test('suivi abîmé toléré ; gardé par la sauvegarde ; compté dans « À faire »', () => {
  const s = S.normalizeSale({ id: 'z', soldAt: '2026-12-01', shipping: { packed: 'oui', deadline: 'demain', shippedAt: '2026-11-01', tracking: 5 } });
  assert.deepEqual(s.shipping, { packed: false, labelled: false, deadline: null, shippedAt: null, tracking: '5' });
  for (const shipping of [undefined, 'x', []]) assert.equal(S.normalizeSale({ id: 'z', soldAt: '2026-12-01', shipping }).shipping, null);
  const r = P.track(rows(), ['a', 'lot-1']);
  assert.deepEqual(Backup.SECTIONS.find((x) => x.key === 'vp_sales').clean(JSON.parse(JSON.stringify(r))).value, r);
  const line = D.todo({ sales: r }).find((x) => x.key === 'toShip');
  assert.deepEqual([line.count, line.label], [2, 'colis à expédier']);
  assert.equal(D.todo({ sales: rows() }).some((x) => x.key === 'toShip'), false);
});
