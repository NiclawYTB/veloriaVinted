// Onglet Accueil : chiffres du mois et liste « À faire ». Lecture seule des données locales.
(() => {
  const D = self.VPDashboard;
  const H = self.VPHome;
  const L = self.VPLbc;
  const P = self.VPLib;
  const R = self.VPRepricing;
  const root = document.getElementById('dash');
  if (!root) return;
  const KEYS = ['vp_cache', 'vp_snaps', 'vp_sales', 'vp_sales_goals', 'vp_expenses', 'vp_purchase_costs', 'vp_stock_records', 'vp_checklist', 'vp_seen', 'vp_ui', 'vr_history', 'vr_drafts', 'lbc_ads', 'vp_price_log', 'vp_repricing', 'vp_home', 'vp_modules', 'vp_procurement', 'vp_customer_crm', 'vp_ops_state'];
  const money = (n) => (n == null ? '—' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const monthName = (m) => new Date(m + '-01T12:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

  let hidden = new Set(); // éléments masqués (vp_home), repris à chaque rendu
  let queue = Promise.resolve(); // un enregistrement à la fois : deux clics rapides ne s'écrasent pas
  const change = (work) => { queue = queue.then(work).catch(() => {}); return queue; };

  // Les tuiles de #stats sont dessinées par d'autres modules : on masque seulement, sans y toucher.
  const stats = document.getElementById('stats');
  function applyTiles() {
    if (!stats) return;
    const tiles = [...stats.querySelectorAll('[data-tile]')];
    for (const t of tiles) t.hidden = hidden.has('tile:' + t.dataset.tile);
    const none = tiles.length > 0 && tiles.every((t) => t.hidden);
    stats.hidden = none;
    const title = stats.parentElement.querySelector('.pane-title');
    if (title) title.hidden = none;
  }
  if (stats) new MutationObserver(applyTiles).observe(stats, { childList: true });

  async function render() {
    const d = await chrome.storage.local.get(KEYS);
    const items = d.vp_cache && Array.isArray(d.vp_cache.items) ? d.vp_cache.items : [];
    const month = thisMonth();
    const m = D.monthSummary({ sales: d.vp_sales || [], goals: d.vp_sales_goals || {}, expenses: d.vp_expenses || [], month });

    const days = (d.vp_ui && Number(d.vp_ui.staleDays)) || 14;
    const relistAt = P.lastRelist(d.vr_history || []);
    const seen = d.vp_seen || {};
    const now = Date.now();
    const staleIds = items.filter((it) => { const s = P.staleInfo(it, { relistAt: relistAt[it.id], seenAt: seen[it.id], now, days }); return s && s.stale; }).map((it) => it.id);
    hidden = H.hidden(d.vp_home);
    applyTiles();
    const allTodo = D.todo({ items, staleIds, costs: d.vp_purchase_costs || {}, stock: d.vp_stock_records || {}, manual: (self.VPChecklist.normalizeManual(d.vp_checklist).value), sales: d.vp_sales || [],
      crossSold: L.summary(L.overview({ ads: d.lbc_ads, items, drafts: d.vr_drafts, partial: !!(d.vp_cache && d.vp_cache.partial) })).urgent,
      repricing: R.overview({ cache: d.vp_cache, seen, relists: d.vr_history, drafts: d.vr_drafts, costs: d.vp_purchase_costs, log: d.vp_price_log, state: d.vp_repricing, now }).due.length });
    const { visible: todo, masked } = H.splitTodo(allTodo, d.vp_home);

    const ui = d.vp_ui || {};
    const mods = D.modules(d.vp_modules, d);
    const activity = '<section class="dash-activity" aria-label="Mon activité"><b>Mon activité</b>' +
      D.MODULES.map((x) => '<label title="' + esc(x.hint) + '"><input type="checkbox" data-module="' + x.key + '" ' + (mods[x.key] ? 'checked' : '') + '> ' + esc(x.label) + '</label>').join('') +
      '<span class="dash-note">Coche seulement ce qui te concerne : le reste n’est pas affiché (rien n’est effacé).</span></section>';
    const widgets = ui.dashboardWidgets || { month: true, todo: true };
    const showMonth = widgets.month !== false;
    const showTodo = widgets.todo !== false;
    const showHistory = widgets.history !== false;
    const history = D.snapshotHistory(d.vp_snaps || [], 45);
    const historyChart = (key, label) => {
      if (history.length < 2) return '<p class="dash-note">Il faut au moins deux lectures à des jours différents pour afficher cette courbe.</p>';
      const values = history.map((x) => x[key]);
      const min = Math.min(...values), max = Math.max(...values);
      const points = values.map((v, i) => {
        const x = 8 + (i / (values.length - 1)) * 284;
        const y = 52 - (max === min ? 0.5 : (v - min) / (max - min)) * 42;
        return x.toFixed(1) + ',' + y.toFixed(1);
      }).join(' ');
      const delta = values[values.length - 1] - values[0];
      const deltaLabel = (delta > 0 ? '+' : '') + delta.toLocaleString('fr-FR');
      const dots = values.map((v, i) => {
        const x = 8 + (i / (values.length - 1)) * 284;
        const y = 52 - (max === min ? 0.5 : (v - min) / (max - min)) * 42;
        return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="2.2"/>';
      }).join('');
      return '<div class="dash-history-series"><div class="dash-history-heading"><b>' + esc(label) + '</b><span class="dash-history-value">' + esc(values[values.length - 1].toLocaleString('fr-FR')) + '</span></div><div class="dash-history-meta"><span>' + esc(deltaLabel) + ' depuis le ' + esc(history[0].day) + '</span><span>' + history.length + ' lectures</span></div><svg viewBox="0 0 300 60" role="img" aria-label="' + esc(label) + ' : ' + esc(deltaLabel) + ' depuis le ' + esc(history[0].day) + ', valeur actuelle ' + esc(values[values.length - 1].toLocaleString('fr-FR')) + '"><polyline class="dash-history-line" points="' + points + '"/>' + dots.replace(/<circle/g, '<circle class="dash-history-dot"') + '</svg></div>';
    };

    const tile = (value, label, cls = '') => '<div class="dash-tile ' + cls + '"><b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>';
    const goalBars = ['salesCount', 'revenue', 'profit'].filter((k) => m.goals[k] != null).map((k) => {
      const actual = k === 'salesCount' ? m.salesCount : k === 'revenue' ? m.revenue : (m.knownProfit || 0);
      const fmt = k === 'salesCount' ? String : money;
      const pct = m.progress[k] == null ? 0 : Math.max(0, Math.min(100, m.progress[k]));
      const label = { salesCount: 'Ventes', revenue: 'Chiffre d’affaires', profit: 'Bénéfice' }[k];
      return '<div class="dash-goal"><div class="dash-goal-head"><span>' + label + '</span><span>' + esc(fmt(actual)) + ' / ' + esc(fmt(m.goals[k])) + '</span></div>' +
        '<div class="goal-track"><i style="width:' + pct + '%"></i></div></div>';
    }).join('');

    const monthTiles = [
      ['sales', tile(m.salesCount, 'Ventes')], ['revenue', tile(money(m.revenue), 'Encaissé')], ['profit', tile(money(m.knownProfit), 'Bénéfice des ventes')],
      ['net', mods.pro ? tile(money(m.net), 'Résultat net (après dépenses)', m.net != null && m.net < 0 ? 'neg' : '') : ''],
    ].filter(([key]) => !hidden.has('month:' + key)).map(([, html]) => html).join('');
    // « Résultat net » n'a de sens qu'en micro-entreprise : pas de case pour une tuile qui n'existe pas.
    const choices = H.GROUPS.map((g) => '<fieldset><legend>' + esc(g.title) + '</legend>' + g.options.filter((o) => o.key !== 'month:net' || mods.pro)
      .map((o) => '<label><input type="checkbox" data-home-key="' + o.key + '" ' + (hidden.has(o.key) ? '' : 'checked') + '> ' + esc(o.label) + '</label>').join('') + '</fieldset>').join('');
    // Le rendu suit chaque case cochée : le volet reste ouvert et le clavier garde sa place.
    const open = root.querySelector('.dash-customize details')?.open;
    const active = root.contains(document.activeElement) ? document.activeElement.dataset : {};
    const focus = active.homeKey ? '[data-home-key="' + active.homeKey + '"]' : active.dashboardWidget ? '[data-dashboard-widget="' + active.dashboardWidget + '"]' : 'dashboardReset' in active ? '[data-dashboard-reset]' : null;

    root.innerHTML = activity +
      '<div class="dash-customize"><details' + (open ? ' open' : '') + '><summary>Personnaliser l’accueil</summary>' +
        '<p class="dash-note">Choisis ce qui s’affiche. Masquer une ligne ou un chiffre n’efface aucune donnée.</p>' +
        '<fieldset><legend>Blocs</legend>' +
        '<label><input type="checkbox" data-dashboard-widget="month" ' + (showMonth ? 'checked' : '') + '> Ce mois-ci</label>' +
        '<label><input type="checkbox" data-dashboard-widget="todo" ' + (showTodo ? 'checked' : '') + '> À faire</label>' +
        '<label><input type="checkbox" data-dashboard-widget="history" ' + (showHistory ? 'checked' : '') + '> Évolution des annonces</label></fieldset>' + choices +
        '<button class="link" type="button" data-dashboard-reset>Tout réafficher</button>' +
      '</details></div>' +
      '<div class="dash-grid">' +
        (showMonth ? '<section class="dash-card dash-month"><h2>Ce mois-ci <small>' + esc(monthName(month)) + '</small></h2>' +
          (monthTiles ? '<div class="dash-tiles">' + monthTiles + '</div>' : '') +
          (m.incompleteProfitCount ? '<p class="dash-note">' + m.incompleteProfitCount + ' vente(s) sans tous les coûts ne comptent pas dans le bénéfice.</p>' : '') +
          (goalBars ? '<div class="dash-goals">' + goalBars + '</div>' : '<button class="link dash-link" data-go=\'{"tab":"sales"}\'>Fixer des objectifs pour le mois →</button>') +
          '<div class="dash-actions"><button class="btn" data-go=\'{"tab":"sales"}\'>+ Noter une vente</button>' + (mods.pro ? '<button class="btn" data-go=\'{"tab":"expenses"}\'>+ Noter une dépense</button>' : '') + '<a class="btn" href="report.html?month=' + esc(month) + '" target="_blank" data-report-link>📄 Rapport du mois</a></div></section>' : '') +
        (showTodo ? '<section class="dash-card dash-todo"><h2>À faire</h2>' +
          (!items.length ? '<p class="dash-note">Clique sur « Actualiser » en haut à droite pour lire tes annonces Vinted.</p>' :
            todo.length ? '<ul>' + todo.map((t) => '<li><button class="dash-todo-row" data-todo="' + t.key + '" data-go=\'' + esc(JSON.stringify(t.go)) + '\'><b>' + t.count + '</b><span>' + esc(t.label) + '</span><i aria-hidden="true">→</i></button></li>').join('') + '</ul>' :
            masked ? '<p class="dash-note">Rien à signaler dans les lignes affichées, mais ' + masked + (masked > 1 ? ' lignes masquées ont' : ' ligne masquée a') + ' quelque chose à traiter (« Personnaliser l’accueil »).</p>' :
            '<p class="dash-ok">✓ Rien d’urgent : tout est à jour.</p>') + '</section>' : '') +
        (!showMonth && !showTodo && !showHistory ? '<p class="dash-note">Aucun bloc affiché. Réactive-en un dans « Personnaliser l’accueil ».</p>' : '') +
      '</div>' +
      (showHistory ? '<section class="dash-card dash-history"><h2>Évolution des annonces</h2><p class="dash-note">Historique local des 45 dernières lectures, sans estimation des données manquantes.</p>' +
        historyChart('views', 'Vues') + historyChart('favourites', 'Favoris') +
        (history.length ? '<small class="muted">' + esc(history[0].day) + ' → ' + esc(history[history.length - 1].day) + '</small>' : '') +
      '</section>' : '');
    if (focus) root.querySelector(focus)?.focus({ preventScroll: true });
  }

  root.addEventListener('change', async (e) => {
    const mod = e.target.closest('[data-module]');
    if (mod) {
      const d = await chrome.storage.local.get(D.MODULE_KEYS);
      await chrome.storage.local.set({ vp_modules: { ...D.modules(d.vp_modules, d), [mod.dataset.module]: mod.checked } });
      return;
    }
    const choice = e.target.closest('[data-home-key]');
    if (choice) {
      const key = choice.dataset.homeKey, visible = choice.checked;
      await change(async () => chrome.storage.local.set({ vp_home: H.toggle((await chrome.storage.local.get('vp_home')).vp_home, key, visible) }));
      return;
    }
    const input = e.target.closest('[data-dashboard-widget]');
    if (!input) return;
    const stored = await chrome.storage.local.get('vp_ui');
    const ui = stored.vp_ui && typeof stored.vp_ui === 'object' ? stored.vp_ui : {};
    const current = ui.dashboardWidgets || { month: true, todo: true };
    await chrome.storage.local.set({ vp_ui: { ...ui, dashboardWidgets: { ...current, [input.dataset.dashboardWidget]: input.checked } } });
  });

  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-dashboard-reset]')) {
      const stored = await chrome.storage.local.get('vp_ui');
      const ui = stored.vp_ui && typeof stored.vp_ui === 'object' ? stored.vp_ui : {};
      const next = { ...ui }; delete next.dashboardWidgets;
      await chrome.storage.local.set({ vp_ui: next });
      await change(() => chrome.storage.local.remove('vp_home'));
      return;
    }
    const b = e.target.closest('[data-go]');
    if (!b) return;
    let go;
    try { go = JSON.parse(b.dataset.go); } catch (_) { return; }
    document.dispatchEvent(new CustomEvent('vp:go', { detail: go }));
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && KEYS.some((k) => changes[k])) render();
  });
  document.addEventListener('vp:tab', (e) => { if (e.detail.tab === 'home') render(); });
  render();
})();
