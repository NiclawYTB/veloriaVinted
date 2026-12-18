// Interface du centre de contrôle. Les alertes sont locales et les actions restent manuelles.
(() => {
  const O = self.VPOperations, P = self.VPLib;
  const KEY = 'vp_ops_state';
  const host = document.getElementById('operations-app');
  if (!host || !O) return;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const priorityLabel = { critical: 'Critique', high: 'Élevée', normal: 'Normale' };
  const labels = { 'listing-update':'Mise à jour', stale:'Ancienneté', conversion:'Performance', price:'Prix', stock:'Stock', sale:'Vente', manual:'Tâche manuelle' };
  let busy = false, filter = 'all', snapshot = null;

  async function load() {
    if (busy) return;
    busy = true;
    try {
      const keys = ['vp_cache','vp_seen','vp_snaps','vp_purchase_costs','vp_stock_records','vp_listing_tags','vp_sales','vp_pricing_history','vp_ops_state','vr_history'];
      const d = await chrome.storage.local.get(keys);
      const cache = d.vp_cache || {}, now = Date.now(), items = Array.isArray(cache.items) ? cache.items : [];
      const relist = P.lastRelist(d.vr_history || []);
      const enriched = items.map((item) => {
        const stale = P.staleInfo(item, { relistAt: relist[item.id], seenAt: d.vp_seen && d.vp_seen[item.id], now, days: staleDays });
        return { ...item, age: stale ? stale.age : null, stale: !!(stale && stale.stale) };
      });
      const state = O.normalizeState(d[KEY]);
      const staleDays = Number(d.vp_ui && d.vp_ui.staleDays) || 14;
      const derived = O.buildAlerts({ items: enriched, snaps: d.vp_snaps || [], stock: d.vp_stock_records || {}, tags: d.vp_listing_tags || {}, sales: d.vp_sales || [], pricingHistory: d.vp_pricing_history || [], now });
      const manual = state.tasks.filter((task) => !task.completedAt).map((task) => ({ ...task, source: 'manual', category: 'manual', targetTab: 'operations' }));
      const alerts = O.openAlerts([...derived, ...manual], state);
      snapshot = { state, alerts, items: enriched, history: state.history.slice().reverse(), counts: O.summary(alerts), cacheAt: cache.at || null };
      render();
    } catch (error) {
      host.innerHTML = '<div class="ops-empty">Impossible de lire les données locales : ' + esc(error.message || error) + '</div>';
    } finally { busy = false; }
  }

  function render() {
    if (!snapshot) return;
    const { alerts, counts, history, cacheAt } = snapshot;
    const visible = filter === 'all' ? alerts : alerts.filter((a) => a.priority === filter);
    const cards = visible.map((a) => {
      const href = a.itemId && (snapshotItemUrl(a.itemId));
      return '<article class="ops-row ops-' + esc(a.priority) + '">' +
        '<div class="ops-priority"><span class="ops-dot"></span>' + esc(priorityLabel[a.priority]) + '</div>' +
        '<div class="ops-main"><div class="ops-heading">' + esc(a.title) + '<span class="ops-type">' + esc(labels[a.category] || 'Opération') + '</span></div>' +
        '<p>' + esc(a.detail) + '</p>' + (href ? '<a href="' + esc(href) + '" target="_blank" rel="noopener">Ouvrir l’annonce ↗</a>' : '') + '</div>' +
        '<div class="ops-actions"><button class="btn" type="button" data-complete="' + esc(a.id) + '">Terminer</button></div></article>';
    }).join('');
    host.innerHTML =
      '<div class="ops-header"><div><p class="muted">CENTRE DE CONTRÔLE</p><h2>Opérations à traiter</h2><p class="muted">Des signaux issus de tes données locales. Aucune action n’est envoyée à Vinted.</p></div><button class="btn" type="button" id="ops-refresh">Actualiser</button></div>' +
      '<div class="ops-summary"><div><b>' + counts.total + '</b><span>À traiter</span></div><div><b>' + counts.critical + '</b><span>Critiques</span></div><div><b>' + counts.high + '</b><span>Élevées</span></div><div><b>' + counts.normal + '</b><span>Normales</span></div></div>' +
      '<section class="ops-compose"><form id="ops-task-form"><label>Nouvelle tâche<input name="title" maxlength="120" required placeholder="Ex. Vérifier les photos du lot Nintendo"></label><label>Détail facultatif<input name="detail" maxlength="500" placeholder="Contexte ou prochaine étape"></label><label>Priorité<select name="priority"><option value="normal">Normale</option><option value="high">Élevée</option><option value="critical">Critique</option></select></label><button class="btn primary" type="submit">Ajouter une tâche</button></form></section>' +
      '<div class="ops-toolbar"><h3>File d’intervention <span>' + alerts.length + '</span></h3><div class="ops-filters">' +
      ['all','critical','high','normal'].map((key) => '<button type="button" class="chip' + (filter === key ? ' on' : '') + '" data-filter="' + key + '">' + (key === 'all' ? 'Toutes' : priorityLabel[key]) + '</button>').join('') +
      '</div></div>' +
      (cards || '<div class="ops-empty">Aucune intervention pour ce filtre. Rien à signaler.</div>') +
      '<details class="ops-history"><summary>Historique des actions <span>' + history.length + '</span></summary>' +
      (history.length ? '<ol>' + history.map((h) => '<li><span>' + esc(h.action === 'created' ? 'Tâche créée' : 'Tâche terminée') + '</span><b>' + esc(h.title || h.id) + '</b><time>' + esc(new Date(h.at).toLocaleString('fr-FR')) + '</time></li>').join('') + '</ol>' : '<p class="muted">Aucune action enregistrée.</p>') + '</details>' +
      '<p class="ops-footnote">Dernière lecture du compte : ' + (cacheAt ? esc(new Date(cacheAt).toLocaleString('fr-FR')) : 'aucune donnée en cache') + '. Les alertes de performance et de prix restent masquées si les données nécessaires manquent.</p>';
    host.querySelector('#ops-refresh').addEventListener('click', load);
    host.querySelector('#ops-task-form').addEventListener('submit', addTask);
    host.querySelectorAll('[data-complete]').forEach((button) => button.addEventListener('click', () => complete(button.dataset.complete)));
    host.querySelectorAll('[data-filter]').forEach((button) => button.addEventListener('click', () => { filter = button.dataset.filter; render(); }));
  }

  function snapshotItemUrl(id) {
    const item = (snapshot && snapshot.items || []).find((x) => String(x.id) === String(id));
    return item && item.url && /^https:\/\//.test(item.url) ? item.url : null;
  }

  async function addTask(event) {
    event.preventDefault();
    const form = event.currentTarget, data = Object.fromEntries(new FormData(form).entries());
    try {
      const state = O.addManualTask(snapshot.state, data).state;
      await chrome.storage.local.set({ [KEY]: state });
      form.reset();
      await load();
    } catch (error) { alert(error.message); }
  }

  async function complete(id) {
    const alert = snapshot.alerts.find((item) => item.id === id);
    if (!alert || !confirm('Marquer cette intervention comme terminée ? Aucune modification Vinted ne sera effectuée.')) return;
    const state = O.completeTask(snapshot.state, alert);
    await chrome.storage.local.set({ [KEY]: state });
    await load();
  }

  document.addEventListener('vp:tab', (event) => { if (event.detail && event.detail.tab === 'operations') load(); });
  host.addEventListener('click', (event) => { if (event.target.closest('#ops-refresh')) load(); });
  // La vue est aussi initialisée si le navigateur restaure directement l'onglet.
  if (document.body.dataset.tab === 'operations') load();
})();
