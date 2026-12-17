// Tests du service worker (background.js) avec un faux chrome.* : file d'attente, onglet de
// travail, redémarrage du navigateur, rechargement de l'extension, arrêt, délais, plage horaire.
// Lancer : npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const SRC_BG = fs.readFileSync(process.env.VR_BG || path.join(ROOT, 'background.js'), 'utf8'); // VR_BG : variante à tester
const SRC_LIB = fs.readFileSync(path.join(ROOT, 'lib.js'), 'utf8');
const SRC_PANEL = fs.readFileSync(path.join(ROOT, 'panel-lib.js'), 'utf8');
const SRC_REMINDERS = fs.readFileSync(path.join(ROOT, 'reminders-lib.js'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ORIGIN = 'https://www.vinted.fr';

// Faux navigateur. `state` survit à un « redémarrage » (stockage local, onglets, alarmes),
// le stockage de session non (comme dans Chrome).
function browser(state = { local: {}, tabs: new Map(), alarms: new Map(), nextTab: 100 }) {
  const calls = { creates: [], updates: [], removes: [], notifications: [] };
  const L = { message: [], alarm: [], removed: [], startup: [], installed: [] };
  const session = {};
  const area = (obj) => ({
    async get(k) {
      const keys = k == null ? Object.keys(obj) : Array.isArray(k) ? k : [k];
      const o = {};
      for (const x of keys) if (x in obj) o[x] = structuredClone(obj[x]);
      return o;
    },
    async set(o) { Object.assign(obj, structuredClone(o)); },
    async remove(k) { for (const x of Array.isArray(k) ? k : [k]) delete obj[x]; },
  });
  const chrome = {
    runtime: {
      id: 'vr', getURL: (p) => `chrome-extension://vr/${p}`,
      onMessage: { addListener: (f) => L.message.push(f) },
      onStartup: { addListener: (f) => L.startup.push(f) },
      onInstalled: { addListener: (f) => L.installed.push(f) },
    },
    storage: { local: area(state.local), session: area(session) },
    alarms: {
      async create(name, o) { state.alarms.set(name, o.when); },
      async clear(name) { return state.alarms.delete(name); },
      async get(name) { return state.alarms.has(name) ? { name, scheduledTime: state.alarms.get(name) } : undefined; },
      onAlarm: { addListener: (f) => L.alarm.push(f) },
    },
    tabs: {
      async get(id) { if (!state.tabs.has(id)) throw new Error('No tab'); return { id, ...state.tabs.get(id) }; },
      async create(o) { const id = state.nextTab++; state.tabs.set(id, { url: o.url }); calls.creates.push({ id, ...o }); return { id }; },
      async update(id, o) { if (!state.tabs.has(id)) throw new Error('No tab'); state.tabs.get(id).url = o.url; calls.updates.push([id, o.url]); return {}; },
      async remove(id) { state.tabs.delete(id); calls.removes.push(id); },
      onRemoved: { addListener: (f) => L.removed.push(f) },
    },
    scripting: { async executeScript() { return [{ result: { hasNext: false, text: '' } }]; } },
    notifications: { async create(id, o) { calls.notifications.push(o); }, onClicked: { addListener: (f) => L.notificationClicked = f } },
    action: { async setBadgeText() {}, async setBadgeBackgroundColor() {} },
  };
  const ctx = vm.createContext({ chrome, console, URL, setTimeout, clearTimeout, structuredClone, btoa, Date, Math, Promise });
  ctx.self = vm.runInContext('this', ctx);
  ctx.importScripts = (...files) => {
    for (const file of files) {
      if (file === 'lib.js') vm.runInContext(SRC_LIB, ctx);
      if (file === 'panel-lib.js') vm.runInContext(SRC_PANEL, ctx);
      if (file === 'reminders-lib.js') vm.runInContext(SRC_REMINDERS, ctx);
    }
  };
  vm.runInContext(SRC_BG, ctx);
  const send = (msg, tab) => new Promise((res) => L.message[0](msg, { id: 'vr', tab: tab && { id: tab, url: state.tabs.get(tab)?.url }, url: tab && state.tabs.get(tab)?.url, frameId: 0 }, res));
  const queue = () => structuredClone(state.local.vr_queue || null);
  const fire = (name) => Promise.all(L.alarm.map((f) => f({ name })));
  return { state, calls, send, queue, fire, L };
}

const PROFILE = 5;
async function startLot(b, settings = {}, ids = ['1', '2', '3']) {
  b.state.tabs.set(PROFILE, { url: `${ORIGIN}/member/42` });
  const r = await b.send({ type: 'startQueue', mode: 'worker', items: ids.map((id) => ({ id, title: `Annonce ${id}` })),
    settings: { minDelayMin: 1, maxDelayMin: 1, shuffle: false, ...settings } }, PROFILE);
  assert.equal(r.ok, true, r.error);
  await sleep(120); // démarrage juste après la réponse
}
async function finishCurrent(b, ok = true) {
  const q = b.queue();
  const tab = q.current.tabId;
  await b.send({ type: 'getJob', itemId: q.current.itemId }, tab);
  return b.send({ type: 'jobDone', runId: q.runId, itemId: q.current.itemId, ok, draftId: ok ? '9' + q.current.itemId : null, error: ok ? null : 'refus' }, tab);
}

test('lot : onglet de travail en arrière-plan, tâche prise en charge une seule fois', async () => {
  const b = browser();
  await sleep(20);
  await startLot(b);
  assert.equal(b.calls.creates.length, 1);
  assert.equal(b.calls.creates[0].active, false);
  const q = b.queue();
  assert.equal(q.current.itemId, '1');
  assert.equal(b.state.tabs.get(q.current.tabId).url, `${ORIGIN}/items/1/edit`);
  const j1 = await b.send({ type: 'getJob', itemId: '1' }, q.current.tabId);
  assert.ok(j1.job, 'première prise en charge');
  const j2 = await b.send({ type: 'getJob', itemId: '1' }, q.current.tabId);
  assert.equal(j2.job, null, 'revenir sur la page ne relance rien');
  const other = await b.send({ type: 'getJob', itemId: '1' }, PROFILE);
  assert.equal(other.job, null, 'un autre onglet ne reçoit jamais la tâche');
});

test('republication : le prix d’achat suit l’annonce sur le brouillon, sans écraser une valeur existante', async () => {
  const b = browser();
  b.state.local.vp_purchase_costs = { 1: 12.5, 2: 3, 92: 99 };
  await sleep(20);
  await startLot(b, {}, ['1']);
  await finishCurrent(b);
  assert.equal(b.state.local.vp_purchase_costs['91'], 12.5);
  assert.equal(b.state.local.vp_purchase_costs['1'], 12.5, 'l’ancien est gardé');
  const b2 = browser();
  b2.state.local.vp_purchase_costs = { 2: 3, 92: 99 };
  await sleep(20);
  await startLot(b2, {}, ['2']);
  await finishCurrent(b2);
  assert.equal(b2.state.local.vp_purchase_costs['92'], 99);
  const b3 = browser();
  await sleep(20);
  await startLot(b3, {}, ['3']);
  await finishCurrent(b3);
  assert.equal(b3.state.local.vp_purchase_costs, undefined, 'rien créé sans prix d’achat');
});

test('lot : un 2e lot est refusé tant que le premier tourne', async () => {
  const b = browser();
  await sleep(20);
  await startLot(b);
  const r = await b.send({ type: 'startQueue', mode: 'worker', items: [{ id: '7' }], settings: {} }, PROFILE);
  assert.equal(r.ok, false);
});

test('fin d’annonce : la suivante attend le délai réglé (alarme), pas de démarrage immédiat', async () => {
  const b = browser();
  await sleep(20);
  await startLot(b);
  const t0 = Date.now();
  await finishCurrent(b);
  const q = b.queue();
  assert.equal(q.current, null);
  assert.ok(q.nextAt >= t0 + 59000, 'au moins 1 min');
  assert.ok(b.state.alarms.has('vr-next'));
  assert.equal(q.items[0].status, 'done');
});

test('reprendre après une pause ne raccourcit pas le délai', async () => {
  const b = browser();
  await sleep(20);
  await startLot(b);
  const t0 = Date.now();
  await finishCurrent(b);
  await b.send({ type: 'control', action: 'pause' });
  await b.send({ type: 'control', action: 'resume' });
  await sleep(120);
  const q = b.queue();
  assert.equal(q.state, 'running');
  assert.equal(q.current, null, 'pas de démarrage immédiat');
  assert.ok(q.nextAt >= t0 + 59000);
});

test('redémarrage du navigateur pendant le délai : lot en pause, l’ancien id d’onglet n’est jamais réutilisé', async () => {
  const b1 = browser();
  await sleep(20);
  await startLot(b1);
  await finishCurrent(b1);
  const workerId = b1.queue().workerTabId;
  // Nouvelle session : l'id de l'ancien onglet de travail est maintenant un onglet de l'utilisateur.
  const state = b1.state;
  state.tabs = new Map([[PROFILE, { url: `${ORIGIN}/member/42` }], [workerId, { url: `${ORIGIN}/catalog` }]]);
  const b2 = browser(state);
  await sleep(50);
  let q = b2.queue();
  assert.equal(q.state, 'paused');
  assert.equal(q.workerTabId, null);
  await b2.send({ type: 'control', action: 'resume' });
  state.alarms.delete('vr-next');
  q = b2.queue();
  // Force l'échéance pour démarrer tout de suite.
  state.local.vr_queue = { ...state.local.vr_queue, nextAt: Date.now() - 1 };
  await b2.fire('vr-next');
  await sleep(50);
  assert.ok(!b2.calls.updates.some(([id]) => id === workerId), 'l’onglet de l’utilisateur n’est pas touché');
  assert.equal(b2.calls.creates.length, 1, 'un nouvel onglet de travail est créé');
});

test('onglet de travail parti sur un autre site : jamais réutilisé ni fermé, un nouveau est ouvert', async () => {
  const b = browser();
  await sleep(20);
  await startLot(b);
  await finishCurrent(b);
  const workerId = b.queue().workerTabId;
  b.state.tabs.get(workerId).url = 'https://mail.google.com/mail/u/0/';
  b.state.local.vr_queue = { ...b.state.local.vr_queue, nextAt: Date.now() - 1 };
  await b.fire('vr-next');
  await sleep(20);
  assert.ok(!b.calls.updates.some(([id, url]) => id === workerId && url.includes('/items/2/')), 'l’onglet de l’utilisateur n’est pas détourné');
  assert.equal(b.calls.creates.length, 2, 'nouvel onglet de travail');
  assert.equal(b.queue().current.itemId, '2');
});

test('rechargement de l’extension pendant une annonce : annonce perdue, lot en pause', async () => {
  const b1 = browser();
  await sleep(20);
  await startLot(b1);
  const b2 = browser(b1.state); // stockage de session vide = extension rechargée
  await sleep(50);
  const q = b2.queue();
  assert.equal(q.state, 'paused');
  assert.equal(q.current, null);
  assert.equal(q.items[0].status, 'error');
  assert.match(q.pauseReason, /relancé/);
});

test('Arrêter pendant une annonce : « Fermer » refusé tant qu’elle n’est pas finie, puis brouillon noté', async () => {
  const b = browser();
  await sleep(20);
  await startLot(b);
  const tab = b.queue().current.tabId;
  await b.send({ type: 'getJob', itemId: '1' }, tab);
  await b.send({ type: 'control', action: 'stop' });
  const clear = await b.send({ type: 'control', action: 'clear' });
  assert.equal(clear.ok, false);
  assert.ok(b.queue(), 'file conservée');
  const alive = await b.send({ type: 'jobProgress', runId: b.queue().runId, itemId: '1', text: 'x' }, tab);
  assert.equal(alive.alive, false, 'la page est priée d’arrêter');
  await b.send({ type: 'jobDone', runId: b.queue().runId, itemId: '1', ok: true, draftId: '91' }, tab);
  assert.equal(b.queue().items[0].status, 'done');
  assert.equal(b.state.local.vr_drafts.length, 1, 'le brouillon créé reste noté');
  assert.ok(b.calls.removes.includes(tab), 'onglet de travail fermé');
  assert.equal((await b.send({ type: 'control', action: 'clear' })).ok, true);
});

test('alarme en retard (veille) hors plage horaire : reportée à l’ouverture', async () => {
  const b = browser();
  await sleep(20);
  const now = new Date();
  const hh = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const start = new Date(now.getTime() + 2 * 3600e3), end = new Date(now.getTime() + 3 * 3600e3);
  await startLot(b, { windowOn: true, windowStart: hh(start), windowEnd: hh(end) });
  assert.equal(b.queue().current, null, 'hors plage : rien ne démarre');
  b.state.local.vr_queue = { ...b.state.local.vr_queue, nextAt: Date.now() - 1 }; // alarme « en retard »
  await b.fire('vr-next');
  const q = b.queue();
  assert.equal(q.current, null);
  assert.ok(q.nextAt > Date.now() + 3600e3, 'reportée à l’ouverture de la plage');
});

test('page Modifier redirigée vers la connexion avant prise en charge : pause « session expirée »', async () => {
  const b = browser();
  await sleep(20);
  await startLot(b);
  const q = b.queue();
  b.state.local.vr_queue = { ...q, current: { ...q.current, startedAt: Date.now() - 5000 } };
  b.state.tabs.get(q.current.tabId).url = `${ORIGIN}/member/signup/select_type`;
  await b.send({ type: 'pageSeen' }, q.current.tabId);
  const after = b.queue();
  assert.equal(after.state, 'paused');
  assert.match(after.pauseReason, /Session Vinted expirée/);
});

test('deux échecs de suite : pause (les photos ne sont pas renvoyées pour chaque annonce)', async () => {
  const b = browser();
  await sleep(20);
  await startLot(b);
  await finishCurrent(b, false);
  b.state.local.vr_queue = { ...b.state.local.vr_queue, nextAt: Date.now() - 1 };
  await b.fire('vr-next');
  await sleep(20);
  await finishCurrent(b, false);
  const q = b.queue();
  assert.equal(q.state, 'paused');
  assert.match(q.pauseReason, /2 échecs de suite/);
});

test('republication simple : la file disparaît à la fin, même en cas d’échec', async () => {
  const b = browser();
  await sleep(20);
  b.state.tabs.set(8, { url: `${ORIGIN}/items/55-x` });
  const r = await b.send({ type: 'startQueue', mode: 'tab', items: [{ id: '55' }], settings: {} }, 8);
  assert.equal(r.ok, true);
  await sleep(120);
  assert.equal(b.state.tabs.get(8).url, `${ORIGIN}/items/55/edit`, 'le même onglet ouvre la page Modifier');
  const q = b.queue();
  await b.send({ type: 'getJob', itemId: '55' }, 8);
  const done = await b.send({ type: 'jobDone', runId: q.runId, itemId: '55', ok: false, fatal: true, error: '429' }, 8);
  assert.equal(done.openDraft, false);
  assert.equal(b.queue(), null);
});

test('rappel quotidien : notifie uniquement les annonces endormies et reprogramme', async () => {
  const now = Date.now();
  const b = browser({
    local: {
      vp_reminder_settings: { enabled: true, time: '18:00' },
      vp_cache: { at: now, items: [
        { id: 'old', status: 'online', favourites: 0 },
        { id: 'active', status: 'online', favourites: 8 },
        { id: 'draft', status: 'draft', favourites: 0 },
      ] },
      vp_seen: { old: now - 20 * 864e5, active: now - 20 * 864e5, draft: now - 20 * 864e5 },
      vp_ui: { staleDays: 14 }, vr_history: [],
    },
    tabs: new Map(), alarms: new Map(), nextTab: 100,
  });
  await sleep(30);
  assert.ok(b.state.alarms.has('vr-daily-reminder'));
  await b.fire('vr-daily-reminder');
  assert.equal(b.calls.notifications.length, 1);
  assert.match(b.calls.notifications[0].message, /1 annonce endormie/);
  assert.ok(b.state.alarms.has('vr-daily-reminder'));
});

test('rappel quotidien : aucun message avec un cache partiel', async () => {
  const now = Date.now();
  const b = browser({
    local: {
      vp_reminder_settings: { enabled: true, time: '18:00' },
      vp_cache: { at: now, partial: true, items: [{ id: 'old', status: 'online', favourites: 0 }] },
      vp_seen: { old: now - 20 * 864e5 }, vp_ui: { staleDays: 14 }, vr_history: [],
    },
    tabs: new Map(), alarms: new Map(), nextTab: 100,
  });
  await sleep(30);
  await b.fire('vr-daily-reminder');
  assert.equal(b.calls.notifications.length, 0);
});

test('lot avec « supprimer l’ancienne dès que la nouvelle est en ligne » : noté sur le brouillon ; échec noté, jamais retenté', async () => {
  const b = browser();
  await sleep(20);
  await startLot(b, { autoDelete: true }, ['1']);
  const tab = b.queue().current.tabId;
  await b.send({ type: 'getJob', itemId: '1' }, tab);
  await b.send({ type: 'jobDone', runId: b.queue().runId, itemId: '1', ok: true, draftId: '91' }, tab);
  assert.equal(b.state.local.vr_drafts[0].autoDelete, true);
  await b.send({ type: 'markDeleteFailed', oldId: '1', error: 'Suppression refusée (403)' });
  assert.equal(b.state.local.vr_drafts[0].deleteError, 'Suppression refusée (403)');
  assert.equal(b.state.local.vr_drafts[0].deleted, false);
});
test('lot avec suggestions de l’IA : modifications validées gardées dans la file et transmises à la page', async () => {
  const b = browser();
  await sleep(20);
  b.state.tabs.set(PROFILE, { url: `${ORIGIN}/member/42` });
  const r = await b.send({ type: 'startQueue', mode: 'worker', settings: { minDelayMin: 1, maxDelayMin: 1, shuffle: false },
    items: [{ id: '1', title: 'Annonce 1', edits: { title: 'Pull Zara laine', price: 18.5, description: 'x'.repeat(5000) } }, { id: '2', title: 'Annonce 2', edits: { foo: 1 } }] }, PROFILE);
  assert.equal(r.ok, true, r.error);
  await sleep(120);
  assert.deepEqual(b.queue().items[0].edits, { title: 'Pull Zara laine', price: 18.5 });
  assert.equal(b.queue().items[1].edits, null);
  const tab = b.queue().current.tabId;
  const job = (await b.send({ type: 'getJob', itemId: '1' }, tab)).job;
  assert.deepEqual(job.edits, { title: 'Pull Zara laine', price: 18.5 });
});