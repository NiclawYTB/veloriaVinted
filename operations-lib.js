// Centre de contrôle : transforme les données locales existantes en interventions actionnables.
// Aucune requête réseau, aucun calcul de marché et aucune action Vinted.
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const Analytics = isNode ? require('./analytics-lib.js') : root.VPAnalytics;
  const Sales = isNode ? require('./sales-lib.js') : root.VPSales;
  const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
  const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
  const PRIORITIES = ['critical', 'high', 'normal'];
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const cleanText = (v, max = 240) => String(v == null ? '' : v).trim().slice(0, max);
  const validId = (v) => ID_RE.test(String(v)) && !RESERVED.has(String(v));

  function normalizeState(raw) {
    const source = isObject(raw) ? raw : {};
    const tasks = [];
    for (const t of Array.isArray(source.tasks) ? source.tasks.slice(-200) : []) {
      if (!isObject(t) || !validId(t.id) || !cleanText(t.title, 120)) continue;
      tasks.push({
        id: String(t.id), title: cleanText(t.title, 120), detail: cleanText(t.detail, 500),
        priority: PRIORITIES.includes(t.priority) ? t.priority : 'normal',
        createdAt: cleanText(t.createdAt, 40) || new Date(0).toISOString(),
        completedAt: t.completedAt ? cleanText(t.completedAt, 40) : null,
        source: 'manual',
      });
    }
    const completed = {};
    if (isObject(source.completed)) for (const [id, at] of Object.entries(source.completed)) {
      if (validId(id) && typeof at === 'string' && Number.isFinite(Date.parse(at))) completed[id] = at.slice(0, 40);
    }
    const history = (Array.isArray(source.history) ? source.history : []).filter((e) =>
      isObject(e) && validId(e.id) && typeof e.at === 'string' && Number.isFinite(Date.parse(e.at))
    ).slice(-200).map((e) => ({
      id: String(e.id), title: cleanText(e.title, 120), action: e.action === 'created' ? 'created' : 'completed',
      at: e.at.slice(0, 40), priority: PRIORITIES.includes(e.priority) ? e.priority : 'normal',
    }));
    return { tasks, completed, history };
  }

  function buildAlerts({ items = [], snaps = [], stock = {}, tags = {}, sales = [], pricingHistory = [], now = Date.now() } = {}) {
    const out = [];
    const add = (alert) => {
      if (!alert || !validId(alert.id)) return;
      out.push({ source: 'derived', targetTab: 'listings', ...alert });
    };
    const byItem = new Map((Array.isArray(items) ? items : []).map((item) => [String(item.id), item]));
    const online = [...byItem.values()].filter((item) => item.status === 'online');
    const perf = Analytics.analyze({ items: online, snaps, sales, days: 7 });
    for (const item of online) {
      const id = String(item.id), tag = tags[id];
      if (tag === 'to-photo' || tag === 'to-check' || tag === 'priority' || tag === 'lower-price') {
        add({ id: 'listing-update-' + id, itemId: id, title: tag === 'to-photo' ? 'Photos à compléter' : tag === 'priority' ? 'Annonce prioritaire à vérifier' : tag === 'lower-price' ? 'Prix signalé à réexaminer' : 'Annonce à vérifier',
          detail: item.title, priority: tag === 'priority' ? 'high' : 'normal', category: tag === 'lower-price' ? 'price' : 'listing-update', targetTab: tag === 'lower-price' ? 'pricing' : 'listings' });
      }
      if (item.stale === true) {
        add({ id: 'stale-' + id, itemId: id, title: 'Annonce en stock depuis longtemps',
          detail: (item.title || 'Annonce') + ' · ' + (Number.isFinite(item.age) ? item.age + ' jours observés' : 'ancienneté à vérifier'),
          priority: Number(item.age) >= 30 ? 'high' : 'normal', category: 'stale' });
      }
      const signal = perf.rows.find((row) => row.id === id);
      if (perf.measured && signal && signal.viewsGain >= 20 && signal.favouritesGain === 0) {
        add({ id: 'conversion-' + id, itemId: id, title: 'Vues sans nouveaux favoris',
          detail: item.title + ' · +' + signal.viewsGain + ' vues sur 7 jours, aucun nouveau favori',
          priority: signal.viewsGain >= 60 ? 'high' : 'normal', category: 'conversion' });
      }
      const record = stock[id];
      if (record && Number.isFinite(Number(record.quantity)) && Number(record.quantity) <= 1) {
        const zero = Number(record.quantity) === 0;
        add({ id: (zero ? 'stock-zero-' : 'stock-low-') + id, itemId: id, title: zero ? 'Stock incohérent' : 'Stock faible',
          detail: item.title + (zero ? ' est en ligne alors que la quantité locale est à 0.' : ' · il ne reste qu’une unité en stock.'),
          priority: zero ? 'critical' : 'normal', category: 'stock' });
      }
    }
    // Une recommandation de prix n'est signalée que si l'utilisateur a enregistré un calcul.
    const latestPrice = new Map();
    for (const entry of Array.isArray(pricingHistory) ? pricingHistory : []) {
      if (!entry || entry.itemId == null || !Number.isFinite(Number(entry.recommendedPrice))) continue;
      const key = String(entry.itemId), at = Date.parse(entry.at || '') || 0;
      if (!latestPrice.has(key) || at > latestPrice.get(key).at) latestPrice.set(key, { at, price: Number(entry.recommendedPrice) });
    }
    for (const item of online) {
      const saved = latestPrice.get(String(item.id));
      if (saved && Number.isFinite(Number(item.price)) && saved.price > 0 && item.price > saved.price * 1.1) {
        add({ id: 'price-' + item.id, itemId: String(item.id), title: 'Prix à réexaminer',
          detail: item.title + ' · affiché ' + item.price.toFixed(2) + ' €, calcul enregistré ' + saved.price.toFixed(2) + ' €.',
          priority: item.price > saved.price * 1.25 ? 'high' : 'normal', category: 'price', targetTab: 'pricing' });
      }
    }
    for (const sale of Sales.normalizeCollection(sales)) {
      if (sale.lifecycle.status === 'annulation' || sale.lifecycle.status === 'dossier_cloture') continue;
      const paymentPending = sale.financialStatus !== 'received';
      const lifecyclePending = ['retour_demande', 'retour_recu', 'remboursement_en_attente'].includes(sale.lifecycle.status);
      if (!paymentPending && !lifecyclePending) continue;
      add({ id: 'sale-followup-' + sale.id, itemId: sale.itemId, title: lifecyclePending ? 'Après-vente à suivre' : 'Versement à vérifier',
        detail: (sale.title || 'Vente') + (paymentPending ? ' · versement non confirmé' : '') + (lifecyclePending ? ' · ' + sale.lifecycle.status.replaceAll('_', ' ') : ''),
        priority: lifecyclePending ? 'high' : 'normal', category: 'sale', targetTab: 'sales' });
    }
    return out.sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || a.title.localeCompare(b.title, 'fr'));
  }

  function addManualTask(raw, input, { now = new Date().toISOString(), id = 'task-' + Date.now() } = {}) {
    const state = normalizeState(raw), title = cleanText(input && input.title, 120);
    if (!title) throw new Error('Donne un titre à la tâche.');
    if (!validId(id) || state.tasks.some((task) => task.id === id)) throw new Error('Identifiant de tâche invalide.');
    const task = { id, title, detail: cleanText(input.detail, 500), priority: PRIORITIES.includes(input.priority) ? input.priority : 'normal', createdAt: now, completedAt: null, source: 'manual' };
    state.tasks.push(task);
    state.history.push({ id, title, action: 'created', at: now, priority: task.priority });
    return { state: normalizeState(state), task };
  }

  function completeTask(raw, alert, now = new Date().toISOString()) {
    const state = normalizeState(raw), id = String(alert && alert.id || '');
    if (!validId(id)) throw new Error('Tâche invalide.');
    const manual = state.tasks.find((task) => task.id === id);
    if (manual) {
      if (manual.completedAt) return state;
      manual.completedAt = now;
      state.history.push({ id, title: manual.title, action: 'completed', at: now, priority: manual.priority });
    } else {
      if (state.completed[id]) return state;
      state.completed[id] = now;
      state.history.push({ id, title: cleanText(alert.title, 120), action: 'completed', at: now, priority: PRIORITIES.includes(alert.priority) ? alert.priority : 'normal' });
    }
    return normalizeState(state);
  }

  function openAlerts(alerts, state) {
    const done = normalizeState(state);
    return (Array.isArray(alerts) ? alerts : []).filter((alert) => !done.completed[alert.id]);
  }

  function summary(alerts) {
    const counts = { critical: 0, high: 0, normal: 0, total: 0 };
    for (const a of alerts || []) { counts[a.priority] = (counts[a.priority] || 0) + 1; counts.total++; }
    return counts;
  }

  const api = { PRIORITIES, normalizeState, buildAlerts, addManualTask, completeTask, openAlerts, summary };
  if (isNode) module.exports = api;
  else root.VPOperations = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
