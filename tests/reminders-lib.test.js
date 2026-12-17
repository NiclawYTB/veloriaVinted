const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../reminders-lib.js');

test('normalise les réglages et refuse les heures invalides', () => {
  assert.deepEqual(R.normalizeSettings({ enabled: true, time: '09:45' }), { enabled: true, time: '09:45' });
  assert.deepEqual(R.normalizeSettings({ enabled: 1, time: '25:70' }), { enabled: false, time: '18:00' });
  assert.deepEqual(R.normalizeSettings(null), { enabled: false, time: '18:00' });
});

test('programme le rappel à la prochaine occurrence de l’heure locale', () => {
  const now = new Date(2026, 11, 17, 10, 30, 45, 0).getTime();
  assert.equal(R.nextAt(now, '11:15'), new Date(2026, 11, 17, 11, 15, 0, 0).getTime());
  assert.equal(R.nextAt(now, '09:00'), new Date(2026, 11, 18, 9, 0, 0, 0).getTime());
  assert.equal(R.nextAt(now, '10:30'), new Date(2026, 11, 18, 10, 30, 0, 0).getTime());
});
