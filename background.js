// Vinted Relist — service worker (chef d'orchestre)
// - File d'attente des republications : un seul lot à la fois, état dans chrome.storage,
//   prochaines annonces programmées par chrome.alarms (survit à la mise en veille du worker).
// - Chaque annonce est traitée dans un onglet précis (l'onglet courant pour une republication
//   simple, un onglet de travail en arrière-plan pour un lot) : seule la page « Modifier »
//   de cet onglet reçoit la tâche. Une page ouverte à la main ne déclenche jamais rien.
// - Lit le flux Next.js de la page dans le monde MAIN (canal de l'extension, non falsifiable
//   par la page), télécharge les photos (images*.vinted.net), notifie, affiche un badge.
importScripts('lib.js', 'panel-lib.js', 'reminders-lib.js', 'lbc-lib.js');
const VR = self.VRLib;
const P = self.VPLib;
const Reminders = self.VPReminders;
const REMINDER_KEY = 'vp_reminder_settings';

const QUEUE_KEY = 'vr_queue';
const HISTORY_KEY = 'vr_history';
const DRAFTS_KEY = 'vr_drafts';
const COSTS_KEY = 'vp_purchase_costs'; // prix d'achat saisis dans le panel
const WATCHDOG_MS = 6 * 60 * 1000;   // une annonce qui ne répond pas en 6 min met le lot en pause
const PICKUP_MS = 90 * 1000;         // la page « Modifier » doit prendre la tâche dans les 90 s
const MAX_ITEMS = 50;
const VINTED_HOST = /^www\.vinted\.(fr|be|com|co\.uk|it|es|de|nl|at|lu|pt|pl|cz|sk|lt)$/;

// ------------------------------------------------------------------ stockage
const getQueue = async () => (await chrome.storage.local.get(QUEUE_KEY))[QUEUE_KEY] || null;
const setQueue = (q) => chrome.storage.local.set({ [QUEUE_KEY]: q });
const getList = async (k) => (await chrome.storage.local.get(k))[k] || [];

// Les messages arrivent en parallèle : toute modification de la file passe par ce verrou.
let chain = Promise.resolve();
function locked(fn) {
  const p = chain.then(fn, fn);
  chain = p.catch(() => {});
  return p;
}

const isActive = (q) => q && (q.state === 'running' || q.state === 'paused');
const vintedOrigin = (url) => {
  try { const u = new URL(url); return u.protocol === 'https:' && VINTED_HOST.test(u.hostname) ? u.origin : null; } catch (_) { return null; }
};

// ------------------------------------------------------------------ affichage
function notify(q, title, message) {
  if (!q || q.mode !== 'worker') return; // republication simple : tu as la page sous les yeux
  chrome.notifications.create(`vr-${Date.now()}`, {
    type: 'basic', iconUrl: 'icons/icon128.png', title, message, priority: 1,
  }).catch(() => {});
}

async function scheduleDailyReminder() {
  const stored = await chrome.storage.local.get(REMINDER_KEY);
  const settings = Reminders.normalizeSettings(stored[REMINDER_KEY]);
  await chrome.alarms.clear('vr-daily-reminder');
  if (settings.enabled) await chrome.alarms.create('vr-daily-reminder', { when: Reminders.nextAt(Date.now(), settings.time) });
}

async function sendDailyReminder() {
  const stored = await chrome.storage.local.get([REMINDER_KEY, 'vp_cache', 'vp_seen', 'vp_ui', HISTORY_KEY]);
  const settings = Reminders.normalizeSettings(stored[REMINDER_KEY]);
  const cache = stored.vp_cache;
  if (!settings.enabled || !cache || cache.partial || !Array.isArray(cache.items)) return;
  const now = Date.now();
  const days = Number(stored.vp_ui && stored.vp_ui.staleDays) || 14;
  const seen = stored.vp_seen || {};
  const relistAt = P.lastRelist(stored[HISTORY_KEY] || []);
  const count = cache.items.filter((item) => {
    const info = P.staleInfo(item, { relistAt: relistAt[item.id], seenAt: seen[item.id], now, days });
    return !!(info && info.stale);
  }).length;
  if (!count) return;
  const noun = count > 1 ? 'annonces endormies' : 'annonce endormie';
  await chrome.notifications.create('vr-daily-reminder', {
    type: 'basic', iconUrl: 'icons/icon128.png',
    title: 'Veloria — petit point sur tes annonces',
    message: count + ' ' + noun + ' à examiner. Ouvre Veloria pour voir lesquelles.',
    priority: 1,
  }).catch(() => {});
}

async function openReminderPanel() {
  const url = chrome.runtime.getURL('panel.html');
  const tabs = await chrome.tabs.query({ url });
  if (tabs && tabs.length) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    if (tabs[0].windowId != null) await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else await chrome.tabs.create({ url });
}

chrome.notifications.onClicked.addListener((id) => {
  if (id === 'vr-daily-reminder') openReminderPanel().catch(() => {});
});

async function badge(q) {
  try {
    if (!q || q.state === 'done' || q.state === 'stopped') { await chrome.action.setBadgeText({ text: '' }); return; }
    const done = q.items.filter((i) => i.status !== 'pending' && i.status !== 'running').length;
    await chrome.action.setBadgeBackgroundColor({ color: q.state === 'paused' ? '#d97706' : '#09b1ba' });
    await chrome.action.setBadgeText({ text: q.state === 'paused' ? '!' : `${done}/${q.items.length}` });
  } catch (_) {}
}

async function save(q) {
  await setQueue(q);
  await badge(q);
  return q;
}

// ------------------------------------------------------------------ déroulé
// L'onglet de travail est-il toujours le nôtre ? Les id d'onglet changent d'une session du
// navigateur à l'autre : on ne réutilise (ni ne ferme) qu'un onglet resté sur Vinted.
async function isWorkerTab(q, id) {
  if (id == null) return false;
  const t = await chrome.tabs.get(id).catch(() => null);
  return !!t && (t.url || t.pendingUrl || '').startsWith(`${q.origin}/`);
}

// Republication simple terminée ou impossible : rien ne doit rester en file.
async function dropTabQueue() {
  await chrome.alarms.clear('vr-next');
  await chrome.alarms.clear('vr-watchdog');
  await chrome.storage.local.remove(QUEUE_KEY);
  await badge(null);
  return null;
}

// Lance l'annonce suivante dans l'onglet prévu. La tâche est enregistrée AVANT la navigation.
async function startNext(q) {
  const item = VR.nextPending(q);
  if (!item) return finish({ ...q, state: 'done', nextAt: null });
  const url = `${q.origin}/items/${item.id}/edit`;
  let tabId;
  if (q.mode === 'tab') {
    tabId = q.tabId;
    if (!(await chrome.tabs.get(tabId).then(() => true, () => false))) return dropTabQueue();
  } else {
    tabId = (await isWorkerTab(q, q.workerTabId)) ? q.workerTabId : null;
    if (tabId == null) {
      const t = await chrome.tabs.create({ url: 'about:blank', active: false });
      tabId = t.id;
      q = { ...q, workerTabId: tabId };
    }
  }
  q = await save(VR.startItem(q, item.id, tabId, Date.now()));
  await chrome.alarms.create('vr-watchdog', { when: Date.now() + WATCHDOG_MS });
  try {
    await chrome.tabs.update(tabId, { url });
  } catch (e) {
    if (q.mode === 'tab') return dropTabQueue();
    return pause({ ...q, current: null, items: q.items.map((i) => (i.id === item.id ? { ...i, status: 'pending' } : i)) },
      'Impossible d’ouvrir la page de l’annonce.');
  }
  return q;
}

// Dernière republication connue (historique et annonces du lot) : base du délai minimal.
async function lastRelistAt(q) {
  const hist = await getList(HISTORY_KEY);
  const fromHist = hist.reduce((m, h) => Math.max(m, Date.parse(h.at) || 0), 0);
  const fromQueue = q ? q.items.reduce((m, i) => Math.max(m, i.finishedAt || 0), 0) : 0;
  return Math.max(fromHist, fromQueue) || null;
}

// Démarrage immédiat : juste après la réponse au message en cours (sinon la page qui a
// demandé la republication serait quittée avant d'avoir reçu la réponse), sinon alarme.
async function schedule(q, at) {
  q = await save({ ...q, nextAt: at });
  if (at <= Date.now() + 1000) setTimeout(kick, 50);
  else await chrome.alarms.create('vr-next', { when: at });
  return q;
}

function kick() {
  return locked(async () => {
    const q = await getQueue();
    if (q && q.state === 'running' && !q.current) await startNext(q);
  });
}

async function pause(q, reason) {
  await chrome.alarms.clear('vr-next');
  q = await save({ ...q, state: 'paused', pauseReason: reason, nextAt: null });
  notify(q, 'Vinted Relist : en pause', reason);
  return q;
}

async function finish(q) {
  await chrome.alarms.clear('vr-next');
  await chrome.alarms.clear('vr-watchdog');
  q = await save(q);
  const ok = q.items.filter((i) => i.status === 'done').length;
  const ko = q.items.filter((i) => i.status === 'error' || i.status === 'uncertain').length;
  notify(q, 'Vinted Relist : lot terminé', `${ok} brouillon${ok > 1 ? 's' : ''} créé${ok > 1 ? 's' : ''}${ko ? `, ${ko} en erreur` : ''}. Publie-les depuis ton profil (Brouillons).`);
  await closeWorker(q);
  return q;
}

async function closeWorker(q) {
  if (q.mode === 'worker' && (await isWorkerTab(q, q.workerTabId))) await chrome.tabs.remove(q.workerTabId).catch(() => {});
}

// Fin d'une annonce (rapport du content script, onglet fermé ou délai dépassé).
async function onResult(q, result) {
  await chrome.alarms.clear('vr-watchdog');
  const item = q.items.find((i) => i.id === result.itemId);
  if (item && (result.ok || result.uncertain)) {
    const hist = await getList(HISTORY_KEY);
    const at = new Date().toISOString();
    const title = result.title || item.title;
    if (result.ok) {
      const prev = hist.filter((h) => h.id === item.id && h.stats).sort((a, b) => (b.at || '').localeCompare(a.at || ''))[0];
      const delta = prev && item.stats ? {
        days: Math.max(1, Math.round((Date.now() - Date.parse(prev.at)) / 864e5)),
        views: (item.stats.views ?? 0) - (prev.stats.views ?? 0),
        favourites: (item.stats.favourites ?? 0) - (prev.stats.favourites ?? 0),
      } : null;
      hist.push({ id: item.id, title, at, stats: item.stats || null, draftId: String(result.draftId) });
      const drafts = await getList(DRAFTS_KEY);
      drafts.push({
        oldId: item.id, draftId: String(result.draftId), title, at: Date.now(),
        photos: result.photos, carried: result.carried || [], delta, deleted: false, autoDelete: !!(q.settings && q.settings.autoDelete),
      });
      await chrome.storage.local.set({ [DRAFTS_KEY]: drafts.slice(-200) });
      // Le prix d'achat (panel, inventory-ui.js) suit l'annonce : il est recopié sur le brouillon,
      // qui garde son numéro une fois publié. L'ancien reste, au cas où.
      const costs = (await chrome.storage.local.get(COSTS_KEY))[COSTS_KEY];
      if (costs && typeof costs === 'object' && costs[item.id] != null && costs[String(result.draftId)] == null) {
        await chrome.storage.local.set({ [COSTS_KEY]: { ...costs, [String(result.draftId)]: costs[item.id] } });
      }
    } else {
      // Brouillon peut-être créé : gardé en mémoire pour prévenir avant une nouvelle tentative
      // (et compté dans la limite du jour, par prudence).
      hist.push({ id: item.id, title, at, stats: null, draftId: null, uncertain: true });
    }
    await chrome.storage.local.set({ [HISTORY_KEY]: hist.slice(-500) });
  }
  const todayCount = VR.countToday(await getList(HISTORY_KEY), Date.now());
  const r = VR.applyResult(q, result, { now: Date.now(), todayCount: q.mode === 'tab' ? 0 : todayCount, rand: Math.random });
  if (r.action === 'ignore') return q;
  if (q.mode === 'tab') {
    // Republication simple : la page affiche elle-même le résultat, la file ne doit rien bloquer.
    await dropTabQueue();
    return r.queue;
  }
  if (r.action === 'next') return schedule(r.queue, r.nextAt);
  if (r.action === 'pause') return pause(r.queue, r.queue.pauseReason);
  if (r.action === 'finish') return finish(r.queue);
  if (r.action === 'stopped') { const s = await save(r.queue); await closeWorker(s); return s; }
  return save(r.queue);
}

// ------------------------------------------------------------------ messages
const HANDLERS = {
  configureReminders: (msg) => locked(async () => {
    const settings = Reminders.normalizeSettings(msg.settings);
    await chrome.storage.local.set({ [REMINDER_KEY]: settings });
    await scheduleDailyReminder();
    return { ok: true, settings };
  }),
  // Photo d'annonce (cross-origin, impossible depuis le content script en MV3).
  async fetchImage(msg) {
    let u;
    try { u = new URL(msg.url); } catch (_) { return { ok: false, status: 400, error: 'adresse invalide' }; }
    if (u.protocol !== 'https:' || !/(^|\.)vinted\.net$/.test(u.hostname)) return { ok: false, status: 400, error: 'adresse d’image refusée' };
    try {
      const r = await fetch(u.href);
      if (!r.ok) return { ok: false, status: r.status, error: 'HTTP ' + r.status };
      return { ok: true, dataUrl: await blobToDataUrl(await r.blob()) };
    } catch (e) {
      return { ok: false, status: 0, error: String(e) };
    }
  },

  // Flux Next.js de l'onglet appelant, lu dans le monde MAIN.
  async readFlight(msg, sender) {
    if (!sender.tab) return { ok: false };
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] },
      world: 'MAIN',
      func: () => {
        const a = self.__next_f;
        if (!Array.isArray(a)) return { hasNext: false, text: '' };
        return { hasNext: a.length > 0, text: a.filter((x) => x && x[0] === 1 && typeof x[1] === 'string').map((x) => x[1]).join('') };
      },
    });
    return { ok: true, ...(res && res.result) };
  },

  startQueue: (msg, sender) => locked(async () => {
    // Depuis le panel (page de l'extension) : lot en onglet de travail seulement, sur le site
    // d'où viennent les annonces affichées.
    const fromPanel = !!sender.tab && String(sender.url || '') === chrome.runtime.getURL('panel.html');
    if (fromPanel) msg = { ...msg, mode: 'worker' };
    const origin = fromPanel ? vintedOrigin(String(msg.origin || '')) : sender.tab && vintedOrigin(sender.tab.url);
    if (!origin) return { ok: false, error: fromPanel ? 'Site Vinted inconnu : actualise le panel.' : 'page Vinted attendue' };
    const old = await getQueue();
    if (isActive(old)) return { ok: false, error: 'Un lot de republications est déjà en cours : mets-le en pause ou arrête-le d’abord.' };
    if (old && old.current) return { ok: false, error: 'Arrêt en cours : l’annonce en cours se termine, réessaie dans un instant.' };
    const items = (msg.items || []).filter((it) => it && /^\d+$/.test(String(it.id))).slice(0, MAX_ITEMS).map((it) => ({
      id: String(it.id), title: String(it.title || '').slice(0, 200), thumb: typeof it.thumb === 'string' ? it.thumb : null,
      price: typeof it.price === 'string' ? it.price.slice(0, 20) : null,
      fullSize: it.fullSize && typeof it.fullSize === 'object' ? it.fullSize : {},
      stats: it.stats && typeof it.stats === 'object' ? { views: Number(it.stats.views) || 0, favourites: Number(it.stats.favourites) || 0 } : null,
      edits: VR.cleanEdits(it.edits),
      studio: it.studio === true, // couverture studio IA acceptée dans l’aperçu du panel
    }));
    if (!items.length) return { ok: false, error: 'aucune annonce valide' };
    const mode = msg.mode === 'tab' ? 'tab' : 'worker';
    const settings = VR.normalizeSettings(msg.settings);
    let q = VR.createQueue({ runId: `r${Date.now()}`, items, settings, mode, tabId: sender.tab.id, now: Date.now(), rand: Math.random });
    q = { ...q, origin };
    await chrome.alarms.clear('vr-next');
    if (mode === 'worker') {
      const today = VR.countToday(await getList(HISTORY_KEY), Date.now());
      if (today >= settings.dailyCap) {
        await pause(q, `Limite du jour déjà atteinte (${today}/${settings.dailyCap}). Reprends demain ou augmente la limite.`);
        return { ok: true };
      }
    }
    // Lot : jamais avant le délai réglé depuis la dernière republication (simple ou lot).
    await schedule(q, mode === 'tab' ? Date.now() : VR.resumeAt(Date.now(), await lastRelistAt(null), settings, Math.random));
    return { ok: true };
  }),

  // La page « Modifier » demande si elle a une tâche. Seulement l'onglet prévu, et une seule
  // prise en charge : à la première ouverture (dans les 90 s) ou juste après le rechargement
  // demandé par la tâche elle-même. Revenir plus tard sur la page ne relance jamais rien.
  getJob: (msg, sender) => locked(async () => {
    const q = await getQueue();
    const c = q && q.current;
    if (!q || q.state === 'stopped' || !c || !sender.tab || c.tabId !== sender.tab.id || c.itemId !== String(msg.itemId)) return { job: null };
    const firstPickup = !c.pickedAt && Date.now() - c.startedAt < PICKUP_MS;
    if (!firstPickup && !c.reloadPending) return { job: null };
    await setQueue({ ...q, current: { ...c, pickedAt: Date.now(), reloadPending: false } });
    const item = q.items.find((i) => i.id === c.itemId) || {};
    return {
      job: {
        runId: q.runId, itemId: c.itemId, title: item.title, fullSize: item.fullSize || {}, edits: item.edits || null, studio: !!item.studio, reloaded: c.reloaded,
        mode: q.mode, index: q.items.findIndex((i) => i.id === c.itemId) + 1, total: q.items.length,
      },
    };
  }),

  // Une autre page s'est chargée dans l'onglet de la tâche : l'annonce en cours est abandonnée.
  // Avant la prise en charge, c'est une redirection (connexion…) ou un retour arrière.
  pageSeen: (msg, sender) => locked(async () => {
    const q = await getQueue();
    const c = q && q.current;
    if (!c || !sender.tab || c.tabId !== sender.tab.id || c.reloadPending) return { ok: true };
    if (!c.pickedAt) {
      let path = '';
      try { path = new URL(sender.url).pathname; } catch (_) {}
      // Laisse à la navigation le temps de partir ; la page Modifier attendue prendra la tâche.
      if (Date.now() - c.startedAt < 3000 || new RegExp(`^/items/${c.itemId}/edit`).test(path)) return { ok: true };
      const login = /\/(signup|login|sign_in|register)\b/.test(path);
      await onResult(q, {
        itemId: c.itemId, ok: false, uncertain: false, fatal: login || q.mode === 'worker',
        error: login ? 'Session Vinted expirée : reconnecte-toi.' : 'La page Modifier de l’annonce ne s’est pas ouverte (redirection ou retour arrière).',
      });
      return { ok: true };
    }
    const sent = !!c.draftSentAt;
    await onResult(q, { itemId: c.itemId, ok: false, uncertain: sent, fatal: false, error: 'Page quittée pendant la republication.' });
    return { ok: true };
  }),

  // Avancement d'une annonce. La réponse dit s'il faut continuer (arrêt demandé → non).
  jobProgress: (msg, sender) => locked(async () => {
    let q = await getQueue();
    const c = q && q.current;
    if (!c || q.runId !== msg.runId || c.itemId !== String(msg.itemId) || !sender.tab || c.tabId !== sender.tab.id) return { alive: false };
    const current = { ...c };
    if (msg.reloaded) { current.reloaded = true; current.reloadPending = true; }
    if (msg.draftSent) current.draftSentAt = Date.now();
    q = { ...q, current, items: q.items.map((i) => (i.id === c.itemId ? { ...i, progress: String(msg.text || '').slice(0, 120) } : i)) };
    await setQueue(q);
    return { alive: q.state !== 'stopped' };
  }),

  jobDone: (msg, sender) => locked(async () => {
    const q = await getQueue();
    const c = q && q.current;
    if (!c || q.runId !== msg.runId || c.itemId !== String(msg.itemId) || !sender.tab || c.tabId !== sender.tab.id) return { openDraft: false };
    const result = {
      itemId: c.itemId, ok: !!msg.ok, draftId: msg.draftId != null ? String(msg.draftId) : null,
      error: msg.error ? String(msg.error).slice(0, 300) : null, fatal: !!msg.fatal, uncertain: !!msg.uncertain,
      photos: Number(msg.photos) || 0, carried: Array.isArray(msg.carried) ? msg.carried.map(String).slice(0, 12) : [],
      title: msg.title ? String(msg.title).slice(0, 200) : null,
    };
    await onResult(q, result);
    return { openDraft: q.mode === 'tab' && result.ok };
  }),

  control: (msg) => locked(async () => {
    let q = await getQueue();
    if (!q) return { ok: false };
    if (msg.action === 'pause' && q.state === 'running') {
      await chrome.alarms.clear('vr-next');
      q = await save({ ...q, state: 'paused', pauseReason: 'Mis en pause par toi.', nextAt: null });
    } else if (msg.action === 'resume' && q.state === 'paused') {
      q = { ...q, state: 'running', pauseReason: null, consecutiveErrors: 0 };
      const today = VR.countToday(await getList(HISTORY_KEY), Date.now());
      if (q.mode === 'worker' && today >= q.settings.dailyCap) {
        q = await pause(q, `Limite du jour atteinte (${today}/${q.settings.dailyCap}). Reprends demain.`);
      } else if (!q.current) {
        // Une pause ne raccourcit jamais le délai réglé depuis la dernière republication.
        q = await schedule(q, VR.resumeAt(Date.now(), await lastRelistAt(q), q.settings, Math.random));
      } else {
        q = await save(q);
      }
    } else if (msg.action === 'stop' && isActive(q)) {
      await chrome.alarms.clear('vr-next');
      const stopped = {
        ...q, state: 'stopped', nextAt: null, pauseReason: null,
        items: q.items.map((i) => (i.status === 'pending' ? { ...i, status: 'skipped' } : i)),
      };
      q = await save(stopped);
      if (!q.current) await closeWorker(q); // sinon : fermé quand l'annonce en cours s'arrête
    } else if (msg.action === 'clear' && !isActive(q)) {
      if (q.current) return { ok: false, error: 'Arrêt en cours : l’annonce en cours se termine.' };
      await chrome.storage.local.remove(QUEUE_KEY);
      await badge(null);
      return { ok: true };
    }
    return { ok: true };
  }),

  markDeleted: (msg) => locked(async () => {
    const drafts = await getList(DRAFTS_KEY);
    await chrome.storage.local.set({ [DRAFTS_KEY]: drafts.map((d) => (d.oldId === String(msg.oldId) ? { ...d, deleted: true } : d)) });
    return { ok: true };
  }),

  // Suppression automatique refusée ou incertaine : on ne la retente jamais d'elle-même.
  markDeleteFailed: (msg) => locked(async () => {
    const drafts = await getList(DRAFTS_KEY);
    const error = String(msg.error || 'Suppression non confirmée').slice(0, 200);
    await chrome.storage.local.set({ [DRAFTS_KEY]: drafts.map((d) => (d.oldId === String(msg.oldId) ? { ...d, deleteError: error } : d)) });
    return { ok: true };
  }),

  // Refus 403 noté pour le bandeau du panel (« Vinted a refusé… »). Jamais de nouvel essai automatique.
  noteRefusal: (msg) => locked(async () => {
    await chrome.storage.local.set({ vr_refusals: VR.noteRefusal(await getList('vr_refusals'), { what: msg.what, status: msg.status }, Date.now()) });
    return { ok: true };
  }),

  dismissDraft: (msg) => locked(async () => {
    const drafts = await getList(DRAFTS_KEY);
    await chrome.storage.local.set({ [DRAFTS_KEY]: drafts.map((d) => (d.draftId === String(msg.draftId) ? { ...d, dismissed: true } : d)) });
    return { ok: true };
  }),
};

// ------------------------------------------------------------------ panel
// Le panel (page de l'extension) lit tes annonces avec ta session : la requête est faite DANS
// un onglet Vinted (monde MAIN, même origine, mêmes cookies que le site), jamais ailleurs.
// Seules deux requêtes relevées dans les HAR sont permises (liste fermée ci-dessous).
const PANEL_TAB_KEY = 'vp_tab';
const PANEL_PATHS = [/^\/api\/v2\/users\/current$/, /^\/api\/v2\/wardrobe\/\d+\/items\?page=\d+&per_page=\d+&order=relevance$/];
const PANEL_ERRORS = {
  401: 'Session Vinted expirée : reconnecte-toi sur vinted.fr.',
  403: VR.REFUSED_403,
  429: 'Trop de requêtes (429) : attends quelques minutes avant d’actualiser.',
};

function waitTabComplete(tabId, ms = 45000) {
  return new Promise((resolve) => {
    let done = false;
    const on = (id, info) => { if (id === tabId && info.status === 'complete') end(true); };
    const t = setTimeout(() => end(false), ms);
    function end(v) { if (done) return; done = true; chrome.tabs.onUpdated.removeListener(on); clearTimeout(t); resolve(v); }
    chrome.tabs.onUpdated.addListener(on);
    chrome.tabs.get(tabId).then((tab) => { if (tab.status === 'complete') end(true); }, () => end(false));
  });
}

// Onglet Vinted à utiliser : celui ouvert par le panel s'il existe encore, sinon un onglet Vinted
// déjà ouvert (ni l'onglet d'un lot en cours, ni une page « Modifier »), sinon un onglet épinglé
// et inactif ouvert pour l'occasion (il ne passe jamais au premier plan).
async function panelTab() {
  const q = await getQueue();
  const busy = isActive(q) ? q.workerTabId : null;
  const saved = (await chrome.storage.session.get(PANEL_TAB_KEY))[PANEL_TAB_KEY];
  if (saved != null) {
    const t = await chrome.tabs.get(saved).catch(() => null);
    if (t && vintedOrigin(t.url || '')) { await waitTabComplete(t.id); return chrome.tabs.get(t.id); }
  }
  const tabs = await chrome.tabs.query({});
  const open = tabs.find((t) => t.id !== busy && vintedOrigin(t.url || '') && t.status === 'complete' && !/\/items\/\d+\/edit/.test(t.url));
  if (open) return open;
  const t = await chrome.tabs.create({ url: 'https://www.vinted.fr/', active: false, pinned: true });
  await chrome.storage.session.set({ [PANEL_TAB_KEY]: t.id });
  if (!(await waitTabComplete(t.id))) throw new Error('L’onglet Vinted ne se charge pas.');
  return chrome.tabs.get(t.id);
}

// Exécutée dans l'onglet Vinted (monde MAIN) : même origine, cookies et en-têtes du site.
async function pageGet(p, method = 'GET') {
  const cookie = (n) => (document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)')) || [])[1];
  const h = { Accept: 'application/json, text/plain, */*' };
  const anon = cookie('anon_id');
  if (anon) h['x-anon-id'] = decodeURIComponent(anon);
  const meta = document.querySelector('meta[name="csrf-token"]');
  let csrf = meta && meta.content;
  if (!csrf && Array.isArray(self.__next_f)) {
    const m = self.__next_f.map((x) => (x && typeof x[1] === 'string' ? x[1] : '')).join('').match(/"CSRF_TOKEN"\s*:\s*"([^"]+)"/);
    if (m) csrf = m[1];
  }
  if (csrf) h['x-csrf-token'] = csrf;
  try {
    if (method !== 'GET' && !csrf) return { status: 0, json: null, error: 'jeton de sécurité introuvable dans l’onglet Vinted' };
    const r = await fetch(p, { method, headers: h, credentials: 'include' });
    const type = r.headers.get('content-type') || '';
    const json = type.includes('json') ? await r.json().catch(() => null) : null;
    return { status: r.status, json, redirected: r.redirected, login: /\/member\/(signup|register|login)|\/session/.test(r.url) };
  } catch (e) { return { status: 0, json: null, error: String(e) }; }
}

async function panelFetch(msg) {
  const path = String(msg.path || '');
  if (!PANEL_PATHS.some((re) => re.test(path))) return { ok: false, status: 400, error: 'requête non autorisée' };
  let tab;
  try { tab = await panelTab(); } catch (e) { return { ok: false, status: 0, error: String((e && e.message) || e) }; }
  const origin = vintedOrigin(tab.url || '');
  if (!origin) return { ok: false, status: 0, error: 'Aucun onglet Vinted utilisable.' };
  let res;
  try {
    [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', args: [path], func: pageGet });
  } catch (e) {
    const page = /error page/i.test(String(e && e.message));
    return { ok: false, status: 0, origin, error: page ? 'L’onglet Vinted affiche une page d’erreur (connexion internet ?). Recharge-le puis actualise.' : `Lecture impossible dans l’onglet Vinted : ${(e && e.message) || e}` };
  }
  const r = (res && res.result) || { status: 0 };
  if (r.login) return { ok: false, status: 401, error: 'Tu n’es pas connecté à Vinted dans ce navigateur.', origin };
  if (r.status === 200 && r.json) return { ok: true, status: 200, json: r.json, origin };
  if (r.status === 403) await HANDLERS.noteRefusal({ what: 'Lecture des annonces', status: 403 });
  return { ok: false, status: r.status, error: PANEL_ERRORS[r.status] || r.error || `Réponse inattendue de Vinted (${r.status}).`, origin };
}
HANDLERS.panelFetch = (msg) => panelFetch(msg);

// Suppression automatique de l'ancienne annonce, demandée par le panel quand il VOIT la nouvelle en ligne
// (is_draft:false dans ta garde-robe). Seulement pour un lot lancé avec « Supprimer l'ancienne… » coché,
// une seule tentative : un refus ou un doute est noté et jamais retenté (comme sur le profil).
// POST /api/v2/items/{id}/delete : la même requête que le bouton « Supprimer l'ancienne » (content.js).
async function panelAutoDelete(msg, sender) {
  if (!sender || !sender.tab || sender.url !== chrome.runtime.getURL('panel.html')) return { ok: false, error: 'réservé au panel' };
  const oldId = String(msg.oldId || '');
  if (!/^\d+$/.test(oldId)) return { ok: false, error: 'annonce invalide' };
  const rec = (await getList(DRAFTS_KEY)).find((d) => d.oldId === oldId);
  // manual : ton clic « Supprimer l'ancienne » dans le panel (après confirmation), même sans l'option du lot
  // et même après un refus noté. Sinon (suppression automatique), un refus n'est jamais retenté seul.
  const manual = msg.manual === true;
  if (!rec || rec.deleted || rec.dismissed || (!manual && (!rec.autoDelete || rec.deleteError))) return { ok: false, error: 'suppression non demandée pour cette annonce' };
  let tab;
  try { tab = await panelTab(); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  let res;
  try {
    [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', args: [`/api/v2/items/${oldId}/delete`, 'POST'], func: pageGet });
  } catch (e) { return { ok: false, error: `onglet Vinted indisponible : ${(e && e.message) || e}` }; }
  const r = (res && res.result) || { status: 0 };
  if (r.status === 0) return { ok: false, error: r.error || 'pas de réponse' }; // rien n'est parti : on réessaiera plus tard
  const j = r.json;
  if (r.status === 200 && !r.redirected && !r.login && j && !j.errors && (j.code === undefined || j.code === 0)) {
    await HANDLERS.markDeleted({ oldId });
    return { ok: true };
  }
  if (r.status === 403) await HANDLERS.noteRefusal({ what: 'Suppression', status: 403 });
  const error = PANEL_ERRORS[r.status] || (r.status === 200 ? 'réponse inattendue, suppression non confirmée' : `échec HTTP ${r.status}`);
  await HANDLERS.markDeleteFailed({ oldId, error });
  return { ok: false, error, status: r.status };
}
HANDLERS.panelAutoDelete = (msg, sender) => panelAutoDelete(msg, sender);

// ------------------------------------------------------------------ accepter un brouillon (panel)
// Sur ton clic « Accepter » dans le panel : la page « Modifier » du brouillon s'ouvre dans un onglet
// en arrière-plan, content.js publie le brouillon (POST …/drafts/{id}/completion, relevé dans le HAR
// du 18/12) puis, si la nouvelle est confirmée en ligne, supprime l'ancienne. Une publication à la fois.
const PUBLISH_KEY = 'vr_publish';
const PUBLISH_MS = 120000;
const getPublish = async () => (await chrome.storage.session.get(PUBLISH_KEY))[PUBLISH_KEY] || null;
const fromPanelPage = (sender) => !!(sender && sender.tab && sender.url === chrome.runtime.getURL('panel.html'));

async function updateDraftRec(draftId, patch) {
  const drafts = await getList(DRAFTS_KEY);
  await chrome.storage.local.set({ [DRAFTS_KEY]: drafts.map((d) => (d.draftId === String(draftId) ? { ...d, ...patch } : d)) });
}

async function endPublish(job, patch) {
  await chrome.storage.session.remove(PUBLISH_KEY);
  await chrome.alarms.clear('vr-publish-watchdog');
  await updateDraftRec(job.draftId, { publishing: null, ...patch });
  if (job.tabId != null) await chrome.tabs.remove(job.tabId).catch(() => {});
}

HANDLERS.acceptDraft = (msg, sender) => locked(async () => {
  if (!fromPanelPage(sender)) return { ok: false, error: 'réservé au panel' };
  const draftId = String(msg.draftId || '');
  const rec = (await getList(DRAFTS_KEY)).find((d) => d.draftId === draftId);
  if (!rec || rec.dismissed) return { ok: false, error: 'brouillon inconnu de l’extension' };
  if (rec.published) return { ok: false, error: 'ce brouillon est déjà publié' };
  const cur = await getPublish();
  if (cur && Date.now() - cur.startedAt < PUBLISH_MS) return { ok: false, error: 'une publication est déjà en cours : attends qu’elle se termine' };
  if (cur) await endPublish(cur, { publishError: 'Interrompu : vérifie sur Vinted si le brouillon a été publié.' });
  const origin = vintedOrigin(msg.origin || '') || 'https://www.vinted.fr';
  // La tâche est enregistrée AVANT la navigation (comme pour le lot) : la page la trouve en arrivant.
  const t = await chrome.tabs.create({ url: 'about:blank', active: false });
  const job = { draftId, oldId: rec.oldId, deleteOld: !!msg.deleteOld, tabId: t.id, startedAt: Date.now(), picked: false };
  await chrome.storage.session.set({ [PUBLISH_KEY]: job });
  await chrome.tabs.update(t.id, { url: `${origin}/items/${draftId}/edit` });
  await chrome.alarms.create('vr-publish-watchdog', { when: Date.now() + PUBLISH_MS });
  await updateDraftRec(draftId, { publishing: job.startedAt, publishError: null });
  return { ok: true };
});

// La page « Modifier » du brouillon demande si elle doit le publier : seulement l'onglet prévu, une fois.
HANDLERS.getPublishJob = (msg, sender) => locked(async () => {
  const job = await getPublish();
  if (!job || job.picked || !sender.tab || sender.tab.id !== job.tabId || job.draftId !== String(msg.draftId)) return { job: null };
  await chrome.storage.session.set({ [PUBLISH_KEY]: { ...job, picked: true } });
  return { job: { draftId: job.draftId, oldId: job.oldId, deleteOld: job.deleteOld } };
});

HANDLERS.publishDone = (msg, sender) => locked(async () => {
  const job = await getPublish();
  if (!job || !sender.tab || sender.tab.id !== job.tabId || job.draftId !== String(msg.draftId)) return { ok: false };
  const patch = msg.ok ? { published: true, publishedAt: Date.now(), publishError: null } : { publishError: String(msg.error || 'échec').slice(0, 200) };
  if (msg.deleted) patch.deleted = true;
  if (msg.deleteError) patch.deleteError = String(msg.deleteError).slice(0, 200);
  await endPublish(job, patch);
  return { ok: true };
});

// ------------------------------------------------------------------ Leboncoin
// Aucune requête vers Leboncoin : on lit TON annonce Vinted, on ouvre la page de dépôt, et lbc-deposit.js
// y affiche les textes et photos à insérer. Le kit vit dans storage.session (oublié à la fermeture du navigateur).
const LBC_KIT_KEY = 'lbc_kits'; // { kits: { itemId: { kit, at } }, tabs: { tabId: itemId } } : plusieurs dépôts peuvent être ouverts
const LBC_KIT_MS = 3 * 60 * 60 * 1000;
const fromLbc = (sender) => { try { return !!sender.tab && new URL(sender.url).origin === 'https://www.leboncoin.fr'; } catch (_) { return false; } };
async function lbcKits() {
  const s = (await chrome.storage.session.get(LBC_KIT_KEY))[LBC_KIT_KEY] || {};
  const kits = Object.fromEntries(Object.entries(s.kits || {}).filter(([, k]) => k && Date.now() - k.at < LBC_KIT_MS));
  return { kits, tabs: s.tabs || {} };
}
// Le kit de CET onglet. Onglet ouvert par toi à la main : la dernière annonce préparée.
async function lbcKitFor(sender) {
  if (!fromLbc(sender)) return null;
  const { kits, tabs } = await lbcKits(), known = tabs[sender.tab.id];
  const entry = known ? kits[known] : Object.values(kits).sort((a, b) => b.at - a.at)[0];
  if (!entry) return null;
  // Déjà notée « En ligne » depuis le panel après la préparation : rien à proposer.
  const ad = ((await chrome.storage.local.get('lbc_ads')).lbc_ads || {})[entry.kit.itemId];
  return ad && ad.status === 'online' && ad.updatedAt > entry.at ? null : entry.kit;
}
// Chaque message du volet nomme son annonce : jamais les photos d'un objet dans l'annonce d'un autre.
async function lbcKitNamed(msg, sender) {
  const entry = fromLbc(sender) ? (await lbcKits()).kits[String(msg.itemId || '')] : null;
  return entry ? entry.kit : null;
}
const lbcForget = async (itemId) => { const s = await lbcKits(); delete s.kits[String(itemId)]; await chrome.storage.session.set({ [LBC_KIT_KEY]: s }); };

// Description et photos : seulement sur la page « Modifier » de l'annonce, ouverte une fois dans un onglet inactif puis fermée.
HANDLERS.lbcRead = async (msg, sender) => {
  if (!fromPanelPage(sender)) return { ok: false, error: 'réservé au panel' };
  const itemId = String(msg.itemId || ''), origin = vintedOrigin(String(msg.origin || ''));
  if (!/^\d+$/.test(itemId) || !origin) return { ok: false, error: 'annonce ou site Vinted inconnu : actualise le panel.' };
  const t = await chrome.tabs.create({ url: 'about:blank', active: false });
  const base = `${origin}/items/${itemId}/edit`;
  try {
    await chrome.tabs.update(t.id, { url: base });
    let ready = 0;
    for (const end = Date.now() + 30000; Date.now() < end;) {
      await new Promise((r) => setTimeout(r, 400));
      const tab = await chrome.tabs.get(t.id).catch(() => null);
      if (!tab) return { ok: false, error: 'L’onglet Vinted a été fermé.' };
      if (tab.status !== 'complete' || !/^https:/.test(tab.url || '')) continue;
      if (!tab.url.startsWith(base)) return { ok: false, error: 'Vinted n’a pas ouvert la page « Modifier » (session expirée ?).' };
      const [res] = await chrome.scripting.executeScript({
        target: { tabId: t.id }, world: 'MAIN',
        func: () => ({ status: (performance.getEntriesByType('navigation')[0] || {}).responseStatus || 0,
          text: Array.isArray(self.__next_f) ? self.__next_f.filter((x) => x && x[0] === 1 && typeof x[1] === 'string').map((x) => x[1]).join('') : '' }),
      });
      const r = (res && res.result) || {};
      if (r.status === 403) { await HANDLERS.noteRefusal({ what: 'Lecture d’une annonce', status: 403 }); return { ok: false, error: PANEL_ERRORS[403] }; }
      if (r.status >= 400) return { ok: false, error: PANEL_ERRORS[r.status] || `Réponse inattendue de Vinted (${r.status}).` };
      const page = VR.readEditPage(r.text);
      if (page && String(page.model.id) === itemId) {
        return { ok: true, description: String(page.model.description || ''), photos: page.photos.map((p) => ({ id: p.id, url: p.url })) };
      }
      if (++ready >= 8) return { ok: false, error: 'Description introuvable sur la page Vinted (format changé ?).' };
    }
    return { ok: false, error: 'Vinted met trop de temps à répondre.' };
  } catch (e) {
    return { ok: false, error: `Lecture impossible : ${(e && e.message) || e}` };
  } finally { await chrome.tabs.remove(t.id).catch(() => {}); }
};

// Ton clic « Ouvrir Leboncoin » : l'onglet passe devant, c'est voulu.
HANDLERS.lbcOpen = async (msg, sender) => {
  if (!fromPanelPage(sender)) return { ok: false, error: 'réservé au panel' };
  const kit = self.VPLbc.cleanKit(msg.kit);
  if (!kit) return { ok: false, error: 'Annonce incomplète : il faut au moins un titre.' };
  return locked(async () => {
    const s = await lbcKits();
    s.kits[kit.itemId] = { kit, at: Date.now() };
    await chrome.storage.session.set({ [LBC_KIT_KEY]: s });
    const t = await chrome.tabs.create({ url: 'about:blank' });
    await chrome.storage.session.set({ [LBC_KIT_KEY]: { ...s, tabs: { ...s.tabs, [t.id]: kit.itemId } } });
    await chrome.tabs.update(t.id, { url: self.VPLbc.DEPOSIT_URL });
    return { ok: true };
  });
};
HANDLERS.lbcKit = async (msg, sender) => ({ kit: await lbcKitFor(sender) });
HANDLERS.lbcPhoto = async (msg, sender) => {
  const kit = await lbcKitNamed(msg, sender);
  const url = kit && kit.photos[Number(msg.index)];
  if (!url) return { ok: false, error: 'photo inconnue' };
  try {
    const r = await fetch(url);
    if (!r.ok) return { ok: false, error: 'HTTP ' + r.status };
    return { ok: true, dataUrl: await blobToDataUrl(await toListingJpeg(await r.blob())) };
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
};
HANDLERS.lbcClear = (msg, sender) => locked(async () => { if (fromLbc(sender)) await lbcForget(msg.itemId); return { ok: true }; });
HANDLERS.lbcDeposited = (msg, sender) => locked(async () => {
  const kit = await lbcKitNamed(msg, sender);
  if (!kit) return { ok: false, error: 'Annonce préparée oubliée : marque-la « En ligne » dans Veloria.' };
  const ads = (await chrome.storage.local.get('lbc_ads')).lbc_ads;
  // Un prix corrigé dans le panel depuis la préparation l'emporte sur celui du kit.
  await chrome.storage.local.set({ lbc_ads: self.VPLbc.patchAd(ads, kit.itemId, { ...((ads || {})[kit.itemId] ? {} : { title: kit.title, price: kit.price }), status: 'online' }, Date.now()) });
  await lbcForget(kit.itemId);
  return { ok: true };
});

// Clic sur l'icône de l'extension : ouvre le panel, ou le remet devant s'il est déjà ouvert.
if (chrome.action.onClicked) chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('panel.html');
  const [t] = await chrome.tabs.query({ url });
  if (t) { await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); }
  else await chrome.tabs.create({ url });
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  const h = msg && HANDLERS[msg.type];
  if (!h) return;
  Promise.resolve().then(() => h(msg, sender)).then(sendResponse, (e) => sendResponse({ ok: false, error: String((e && e.message) || e) }));
  return true; // réponse asynchrone
});

// ------------------------------------------------------------------ alarmes et onglets
chrome.alarms.onAlarm.addListener((alarm) => locked(async () => {
  if (alarm.name === 'vr-publish-watchdog') {
    const job = await getPublish();
    if (job) await endPublish(job, { publishError: 'Pas de réponse à temps : vérifie sur Vinted si le brouillon a été publié.' });
    return;
  }
  if (alarm.name === 'vr-daily-reminder') {
    await sendDailyReminder();
    await scheduleDailyReminder();
    return;
  }
  const q = await getQueue();
  if (!q) return;
  if (alarm.name === 'vr-next' && q.state === 'running' && !q.current) {
    const s = q.settings;
    if (q.nextAt && q.nextAt > Date.now() + 1000) await chrome.alarms.create('vr-next', { when: q.nextAt }); // alarme en avance
    else if (s.windowOn && !VR.withinWindow(Date.now(), s.windowStart, s.windowEnd)) {
      await schedule(q, VR.startAt(Date.now(), s, Math.random)); // en retard (veille…) et hors plage horaire
    } else await startNext(q);
  }
  if (alarm.name === 'vr-watchdog' && q.current && Date.now() - q.current.startedAt >= WATCHDOG_MS - 5000) {
    const sent = !!q.current.draftSentAt;
    await onResult(q, { itemId: q.current.itemId, ok: false, uncertain: sent, fatal: !sent, error: 'L’onglet de travail ne répond plus (délai dépassé).' });
  }
}));

chrome.tabs.onRemoved.addListener((tabId) => locked(async () => {
  const pub = await getPublish();
  if (pub && pub.tabId === tabId) await endPublish({ ...pub, tabId: null }, { publishError: 'Onglet fermé avant la fin : vérifie sur Vinted si le brouillon a été publié.' });
  let q = await getQueue();
  if (!q) return;
  if (q.current && q.current.tabId === tabId && q.state !== 'done') {
    const sent = !!q.current.draftSentAt;
    q = await onResult(q, { itemId: q.current.itemId, ok: false, uncertain: sent, fatal: !sent, error: 'Onglet de la republication fermé.' });
  }
  if (q && q.workerTabId === tabId) await save({ ...q, workerTabId: null });
}));

// Remet la file d'aplomb à chaque réveil du service worker.
// chrome.storage.session est vidé quand le navigateur redémarre ou que l'extension est
// rechargée : son absence signale que les id d'onglet et la tâche en cours sont perdus
// (et que les alarmes ont pu l'être). Le lot est alors mis en pause, jamais relancé seul.
async function reconcile() {
  await scheduleDailyReminder();
  const mark = await chrome.storage.session.get('vr_session');
  const lost = !mark.vr_session;
  if (lost) await chrome.storage.session.set({ vr_session: Date.now() });
  let q = await getQueue();
  if (!q) return badge(null);
  if (lost) {
    const current = q.current;
    q = await save({ ...q, workerTabId: null, current: null });
    if (q.mode === 'tab') return dropTabQueue();
    if (current && isActive(q)) {
      const sent = !!current.draftSentAt;
      return onResult({ ...q, current }, { itemId: current.itemId, ok: false, uncertain: sent, fatal: !sent, error: 'Navigateur ou extension relancé pendant la republication.' });
    }
    if (q.state === 'running') return pause(q, 'Navigateur ou extension relancé : lot en pause. Reprends-le quand tu veux.');
    return badge(q);
  }
  if (!isActive(q)) return badge(q);
  if (q.current) {
    if (!(await chrome.alarms.get('vr-watchdog'))) {
      await chrome.alarms.create('vr-watchdog', { when: Math.max(Date.now() + 1000, q.current.startedAt + WATCHDOG_MS) });
    }
  } else if (q.state === 'running' && !(await chrome.alarms.get('vr-next'))) {
    await schedule(q, Math.max(Date.now(), q.nextAt || 0));
  }
  return badge(q);
}

chrome.runtime.onStartup.addListener(() => locked(reconcile));
chrome.runtime.onInstalled.addListener(() => locked(async () => {
  await chrome.storage.local.remove(['vr_job', 'vr_last', 'vr_payload']); // clés des versions précédentes
  return reconcile();
}));
locked(reconcile);

// Conversion blob -> data URL sans FileReader (par blocs pour éviter le
// dépassement de pile de String.fromCharCode sur les grosses images).
async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(bin)}`;
}

// ------------------------------------------------------------------ couverture studio IA (panel)
// À ta demande (case « Couverture studio IA » du panel), avec TA clé Replicate gardée sur ce PC
// (vp_replicate_key, jamais dans la sauvegarde ni ailleurs). API publique documentée :
// POST https://api.replicate.com/v1/models/{modèle}/predictions, puis GET urls.get jusqu'à la fin.
// Schémas lus sur l'API Replicate le 19/12/2026 : flux-kontext-pro/max {prompt, input_image, aspect_ratio,
// output_format jpg|png, safety_tolerance, prompt_upsampling, seed} ; recraft-crisp-upscale {image}.
// Le résultat, réencodé en JPEG de qualité, est gardé dans vr_studio_{id} jusqu'à la création du brouillon.
const STUDIO_PREFIX = 'vr_studio_';
const STUDIO_MAX_SIDE = 2048; // au-delà, Vinted réduit de toute façon

async function replicateRun(key, model, input) {
  const auth = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  let pred, r;
  try {
    r = await fetch(`https://api.replicate.com/v1/models/${model}/predictions`, { method: 'POST', headers: { ...auth, Prefer: 'wait=55' }, body: JSON.stringify({ input }) });
    pred = await r.json().catch(() => null);
  } catch (e) { return { ok: false, error: VR.replicateError(0) }; }
  if (!r.ok || !pred) return { ok: false, error: VR.replicateError(r.status, pred) };
  for (let i = 0; i < 60 && pred && !['succeeded', 'failed', 'canceled'].includes(pred.status); i++) {
    await new Promise((res) => setTimeout(res, 2000));
    try {
      const g = await fetch(pred.urls && pred.urls.get, { headers: auth });
      if (!g.ok) return { ok: false, error: VR.replicateError(g.status, await g.json().catch(() => null)) };
      pred = await g.json();
    } catch (e) { return { ok: false, error: VR.replicateError(0) }; }
  }
  if (!pred || pred.status !== 'succeeded') return { ok: false, error: pred && pred.error ? `Replicate : ${String(pred.error).slice(0, 160)}` : 'Replicate : pas de résultat à temps.' };
  const out = Array.isArray(pred.output) ? pred.output[0] : pred.output;
  let u;
  try { u = new URL(String(out)); } catch (_) { return { ok: false, error: 'Replicate : résultat illisible.' }; }
  if (u.protocol !== 'https:' || !/(^|\.)replicate\.delivery$/.test(u.hostname)) return { ok: false, error: 'Replicate : adresse du résultat inattendue.' };
  try {
    const img = await fetch(u.href);
    if (!img.ok) return { ok: false, error: `Replicate : téléchargement du résultat (HTTP ${img.status}).` };
    return { ok: true, blob: await img.blob() };
  } catch (e) { return { ok: false, error: 'Replicate : téléchargement du résultat impossible.' }; }
}

// PNG/WebP/très grand → JPEG 95 % d'au plus 2048 px : net, accepté par Vinted, pas trop lourd.
async function toListingJpeg(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, STUDIO_MAX_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    return await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
  } catch (_) { return blob; }
}

// Chaque génération réussie est comptée (vr_studio_usage) pour suivre la dépense du mois.
async function noteStudioUsage(kind) {
  const cur = (await chrome.storage.local.get('vr_studio_usage')).vr_studio_usage;
  await chrome.storage.local.set({ vr_studio_usage: VR.studioUsage(cur, kind, Date.now()) });
}

async function studioCover(msg, sender) {
  if (!sender || !sender.tab || sender.url !== chrome.runtime.getURL('panel.html')) return { ok: false, error: 'réservé au panel' };
  const itemId = String(msg.itemId || '');
  if (!/^\d+$/.test(itemId)) return { ok: false, error: 'annonce invalide' };
  const key = String((await chrome.storage.local.get('vp_replicate_key')).vp_replicate_key || '').trim();
  if (!key) return { ok: false, error: 'Ajoute ta clé Replicate dans la fenêtre Republier.' };
  const src = await HANDLERS.fetchImage({ url: String(msg.url || '') });
  if (!src.ok) return { ok: false, error: `photo de couverture introuvable (${src.error || src.status})` };
  const model = VR.STUDIO_MODELS[msg.quality] || VR.STUDIO_MODEL;
  // PNG en sortie : pas de double compression JPEG (on réencode une seule fois, à la fin).
  const gen = await replicateRun(key, model, {
    prompt: VR.studioPrompt(msg.background, { title: msg.title, extra: msg.extra }),
    input_image: src.dataUrl, aspect_ratio: 'match_input_image', output_format: 'png', safety_tolerance: 2,
  });
  if (!gen.ok) return gen;
  await noteStudioUsage(msg.quality === 'max' ? 'max' : 'standard');
  let blob = gen.blob, sharpened = false, warning = null;
  if (msg.sharpen) {
    const up = await replicateRun(key, VR.STUDIO_UPSCALE, { image: await blobToDataUrl(blob) });
    if (up.ok) { blob = up.blob; sharpened = true; await noteStudioUsage('sharpen'); } else warning = `Netteté + non appliquée : ${up.error}`;
  }
  const dataUrl = await blobToDataUrl(await toListingJpeg(blob));
  // save:false (« ✨ Studio » d'une carte) : juste à voir et télécharger, ne remplace pas une couverture en attente.
  if (msg.save !== false) await chrome.storage.local.set({ [STUDIO_PREFIX + itemId]: { dataUrl, at: Date.now(), background: String(msg.background || ''), model, sharpened } });
  return { ok: true, dataUrl, sharpened, warning, note: VR.studioNote(msg.background, msg.title) };
}
HANDLERS.studioCover = (msg, sender) => studioCover(msg, sender);
// Couverture refusée dans l'aperçu, ou lot annulé : on l'oublie.
HANDLERS.dropStudioCover = async (msg) => { if (/^\d+$/.test(String(msg.itemId || ''))) await chrome.storage.local.remove(STUDIO_PREFIX + String(msg.itemId)); return { ok: true }; };
