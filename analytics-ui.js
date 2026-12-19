// Onglet Analyse : lecture seule des statistiques, catégories privées stockées localement.
(() => {
  const A = self.VPAnalytics;
  const root = document.getElementById('analytics-app');
  if (!root || !A) return;
  const KEYS = ['vp_cache', 'vp_snaps', 'vp_sales', 'vp_listing_categories', 'vp_seen', 'vr_history'];
  const state = { days: 7, category: 'all', status: 'online', ranking: 'views' };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const number = (v) => Number(v || 0).toLocaleString('fr-FR');
  const signed = (v) => v == null ? '—' : (v > 0 ? '+' : '') + number(v);
  const pct = (v) => v == null ? 'Comparaison indisponible' : (v > 0 ? '+' : '') + String(v).replace('.', ',') + ' %';
  const date = (v) => v == null ? '—' : new Date(v).toLocaleDateString('fr-FR');

  function card(value, label, detail = '') {
    return '<article class="analytics-kpi"><strong>' + esc(value) + '</strong><span>' + esc(label) + '</span>' +
      (detail ? '<small>' + esc(detail) + '</small>' : '') + '</article>';
  }
  function table(rows, metric, label) {
    if (!rows.length) return '<p class="analytics-empty">Aucune annonce à afficher.</p>';
    return '<div class="analytics-table-wrap"><table class="analytics-table"><thead><tr><th>Annonce</th><th>' + label + '</th><th>Favoris</th><th>Évolution vues</th><th>Évolution favoris</th></tr></thead><tbody>' +
      rows.map((r) => '<tr><td><b>' + esc(r.title) + '</b><small>' + esc(r.brand) + ' · ' + esc(r.category) + '</small></td><td>' + number(r[metric]) + '</td><td>' + number(r.favourites) + '</td><td>' + esc(signed(r.viewsGain)) + '</td><td>' + esc(signed(r.favouritesGain)) + '</td></tr>').join('') +
      '</tbody></table></div>';
  }
  function groups(rows) {
    if (!rows.length) return '<p class="analytics-empty">Aucune donnée disponible.</p>';
    return '<div class="analytics-groups">' + rows.map((r) => '<div class="analytics-group"><b>' + esc(r.name) + '</b><span>' + r.count + ' annonce(s)</span><span>' + number(r.avgViews) + ' vues moy. · ' + number(r.avgFavourites) + ' favoris moy.</span><small>Évolution moyenne : ' + esc(signed(r.avgViewsGain)) + ' vues · ' + esc(signed(r.avgFavouritesGain)) + ' favoris</small></div>').join('') + '</div>';
  }

  async function render() {
    const data = await chrome.storage.local.get(KEYS);
    const items = data.vp_cache && Array.isArray(data.vp_cache.items) ? data.vp_cache.items : [];
    const result = A.analyze({ items, snaps: data.vp_snaps || [], sales: data.vp_sales || [], categories: data.vp_listing_categories || {}, days: state.days });
    const relistAt = self.VPLib && typeof self.VPLib.lastRelist === 'function' ? self.VPLib.lastRelist(data.vr_history || []) : {};
    const visibility = A.visibilityScores({ items, seen: data.vp_seen || {}, relistAt, now: Date.now() });
    const filteredIds = new Set(result.rows.filter((r) => (state.status === 'all' || r.status === state.status) && (state.category === 'all' || r.category === state.category)).map((r) => r.id));
    const visibilityRows = visibility.rows.filter((r) => filteredIds.has(r.id));
    const visibilityMeasured = visibilityRows.filter((r) => r.score != null);
    const visibilityInsufficient = visibilityRows.length - visibilityMeasured.length;
    const matches = (r) => (state.status === 'all' || r.status === state.status) &&
      (state.category === 'all' || r.category === state.category);
    const filtered = result.rows.filter(matches);
    const ranking = state.ranking === 'favourites' ? 'byFavourites' : 'byViews';
    const rankRows = result[ranking].filter(matches).slice(0, 20);
    const lowGrowth = result.lowGrowth.filter(matches);
    const viewsNoFavourites = result.viewsNoFavourites.filter(matches);
    const favouritesNoSale = result.favouritesNoSale.filter(matches);
    root.innerHTML =
      '<div class="analytics-head"><div><h2>Performance des annonces</h2><p class="muted">Données observées dans ton historique local. Aucun chiffre n’est estimé.</p></div>' +
      '<div class="analytics-filters"><label>Période<select id="analytics-period"><option value="7">7 jours</option><option value="14">14 jours</option><option value="30">30 jours</option></select></label>' +
      '<label>Catégorie<select id="analytics-category"><option value="all">Toutes</option>' + result.categories.map((c) => '<option value="' + esc(c) + '">' + esc(c) + '</option>').join('') + '<option value="Non classée">Non classées</option></select></label>' +
      '<label>Statut<select id="analytics-status"><option value="online">En ligne</option><option value="all">Tous</option><option value="draft">Brouillons</option><option value="reserved">Réservées</option><option value="sold">Vendues</option></select></label></div></div>' +
      (!result.measured ? '<div class="analytics-notice">Il faut au moins deux relevés espacés de ' + state.days + ' jours pour calculer une évolution sur cette période. Les classements actuels restent disponibles.</div>' : '<p class="analytics-period-note">Comparaison : ' + date(result.baselineAt) + ' → ' + date(result.latestAt) + '. La comparaison avec la période précédente est calculée uniquement si un relevé plus ancien existe.</p>') +
      '<div class="analytics-kpis">' +
      card(number(result.summary.online), 'Annonces en ligne') + card(number(result.summary.views), 'Vues cumulées') +
      card(number(result.summary.favourites), 'Favoris cumulés') +
      card(signed(result.summary.viewsGain), 'Vues gagnées', pct(result.summary.viewsChangePercent) + ' · ' + result.summary.measuredViewsCount + ' annonces suivies') +
      card(signed(result.summary.favouritesGain), 'Favoris gagnés', pct(result.summary.favouritesChangePercent) + ' · ' + result.summary.measuredFavouritesCount + ' annonces suivies') + '</div>' +
      '<section class="analytics-section"><h3>Classement des annonces</h3><div class="analytics-tabs"><button class="btn ' + (state.ranking === 'views' ? 'primary' : '') + '" data-ranking="views">Plus de vues</button><button class="btn ' + (state.ranking === 'favourites' ? 'primary' : '') + '" data-ranking="favourites">Plus de favoris</button></div>' +
      table(rankRows, state.ranking === 'views' ? 'views' : 'favourites', state.ranking === 'views' ? 'Vues' : 'Favoris') + '</section>' +
      '<section class="analytics-section visibility-section"><h3>Indice de visibilité</h3>' +
      '<p class="muted">Vues par jour comparées à la médiane des annonces de la même marque. L’âge commence à la première observation locale ou à la dernière republication connue : ce n’est pas une date de mise en ligne officielle, ni une probabilité de vente. 50 correspond à la médiane ; 75 représente environ deux fois ce rythme et 25 environ la moitié.</p>' +
      '<div class="visibility-summary"><strong>' + visibilityMeasured.length + ' évaluée(s)</strong><span>' + visibilityInsufficient + ' sans référence suffisante</span></div>' +
      (visibilityMeasured.length ? '<div class="visibility-list">' + visibilityMeasured.slice(0, 15).map((r) => '<div class="visibility-row"><span class="visibility-name"><b>' + esc(r.title) + '</b><small>' + esc(r.brand) + ' · ' + number(r.viewsPerDay) + ' vues/j · médiane ' + number(r.medianViewsPerDay) + '</small></span><span class="visibility-status ' + esc(r.band) + '">' + r.score + '/100 · ' + (r.band === 'low' ? 'À surveiller' : r.band === 'high' ? 'Au-dessus' : 'Dans la référence') + '</span></div>').join('') + '</div>' : '<p class="analytics-empty">Pas encore assez d’annonces comparables avec un historique d’observation suffisant.</p>') +
      '<p class="analytics-footnote">La comparaison exige au moins 3 annonces comparables de la même marque et 3 jours d’observation. Les annonces sans données fiables ne reçoivent aucun score.</p></section>' +
      '<section class="analytics-section"><h3>Signaux à examiner</h3>' +
      '<div class="analytics-alert-grid"><article><h4>Peu ou pas de nouvelles vues</h4><p>' + lowGrowth.length + ' annonce(s) sans progression de vues sur la période.</p><p>À tester : vérifier le titre, la catégorie renseignée sur Vinted, le prix et la qualité de la première photo.</p>' + (lowGrowth.length ? '<ul>' + lowGrowth.slice(0, 8).map((r) => '<li>' + esc(r.title) + ' · ' + signed(r.viewsGain) + ' vues</li>').join('') + '</ul>' : '') + '</article>' +
      '<article><h4>Des vues, peu de favoris</h4><p>' + viewsNoFavourites.length + ' annonce(s) ont gagné des vues sans nouveau favori.</p><p>À tester : améliorer la photo principale, rendre le titre plus précis et comparer le prix demandé aux annonces similaires.</p>' + (viewsNoFavourites.length ? '<ul>' + viewsNoFavourites.slice(0, 8).map((r) => '<li>' + esc(r.title) + ' · +' + number(r.viewsGain) + ' vues</li>').join('') + '</ul>' : '') + '</article>' +
      '<article><h4>Des favoris, aucune vente liée</h4><p>' + favouritesNoSale.length + ' annonce(s) en ligne ont gagné des favoris sans vente enregistrée pour cet article.</p><p>À tester : revoir le prix, préciser l’état et les défauts, et vérifier les options de livraison.</p>' + (favouritesNoSale.length ? '<ul>' + favouritesNoSale.slice(0, 8).map((r) => '<li>' + esc(r.title) + ' · +' + number(r.favouritesGain) + ' favoris</li>').join('') + '</ul>' : '') + '</article></div>' +
      '<p class="analytics-footnote">Ces signaux sont des pistes d’analyse, pas des diagnostics automatiques. Une vente n’est reconnue que si elle figure dans ton historique local.</p></section>' +
      '<section class="analytics-section"><h3>Performances par marque</h3>' + groups(result.byBrand) + '</section>' +
      '<section class="analytics-section"><h3>Performances par catégorie</h3><p class="muted">Les catégories sont privées et définies par toi sur chaque annonce.</p>' + groups(result.byCategory) + '</section>' +
      '<section class="analytics-section"><h3>Classer tes annonces</h3><p class="muted">Cette classification reste sur cet appareil et ne modifie jamais Vinted.</p><div class="analytics-category-list">' +
      filtered.map((r) => '<label><span>' + esc(r.title) + '<small>' + esc(r.brand) + '</small></span><select data-category-id="' + esc(r.id) + '"><option value="">Non classée</option>' + result.categories.map((c) => '<option value="' + esc(c) + '"' + (r.category === c ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></label>').join('') +
      '</div></section>';
    root.querySelector('#analytics-period').value = String(state.days);
    root.querySelector('#analytics-category').value = state.category;
    root.querySelector('#analytics-status').value = state.status;
  }

  root.addEventListener('change', async (e) => {
    if (e.target.id === 'analytics-period') state.days = Number(e.target.value) || 7;
    else if (e.target.id === 'analytics-category') state.category = e.target.value;
    else if (e.target.id === 'analytics-status') state.status = e.target.value;
    else if (e.target.matches('[data-category-id]')) {
      const id = e.target.dataset.categoryId;
      const stored = await chrome.storage.local.get('vp_listing_categories');
      const categories = A.normalizeCategories(stored.vp_listing_categories || {});
      if (e.target.value) categories[id] = e.target.value;
      else delete categories[id];
      await chrome.storage.local.set({ vp_listing_categories: categories });
      return render();
    } else return;
    render();
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ranking]');
    if (!b) return;
    state.ranking = b.dataset.ranking;
    render();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && KEYS.some((k) => changes[k])) render();
  });
  document.addEventListener('vp:tab', (e) => { if (e.detail.tab === 'analytics') render(); });
  render();
})();
