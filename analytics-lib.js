// Analyse locale des performances des annonces : aucune requête réseau ni statistique extrapolée.
(function (root) {
  const DAY = 864e5;
  const CATEGORIES = ['Vêtements', 'Chaussures', 'Accessoires', 'Jeux vidéo', 'Électronique', 'Maison', 'Autre'];
  const round = (n) => Math.round((n + Number.EPSILON) * 10) / 10;
  const validNumber = (n) => typeof n === 'number' && Number.isFinite(n);

  function normalizeCategories(value) {
    const out = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
    for (const [id, category] of Object.entries(value)) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || ['__proto__', 'constructor', 'prototype'].includes(id) || typeof category !== 'string') continue;
      const clean = category.trim().slice(0, 40);
      if (CATEGORIES.includes(clean)) out[id] = clean;
    }
    return out;
  }

  function orderedSnapshots(snaps) {
    return (Array.isArray(snaps) ? snaps : [])
      .filter((s) => s && validNumber(s.at) && s.views && s.favourites)
      .slice().sort((a, b) => a.at - b.at);
  }

  function selectBaselines(snaps, days) {
    const list = orderedSnapshots(snaps);
    if (!list.length) return { latest: null, baseline: null, previous: null };
    const latest = list[list.length - 1];
    const baseline = list.filter((s) => s.at <= latest.at - days * DAY).at(-1) || null;
    const previous = baseline
      ? list.filter((s) => s.at <= baseline.at - days * DAY).at(-1) || null
      : null;
    return { latest, baseline, previous };
  }

  function delta(current, previous, id, key) {
    if (!previous || !previous[key] || !Object.prototype.hasOwnProperty.call(previous[key], id)) return null;
    if (!current || !current[key] || !Object.prototype.hasOwnProperty.call(current[key], id)) return null;
    const a = current[key][id], b = previous[key][id];
    return validNumber(a) && validNumber(b) ? a - b : null;
  }

  function aggregate(rows, field) {
    const groups = new Map();
    for (const row of rows) {
      const name = row[field] || (field === 'brand' ? 'Sans marque' : 'Non classée');
      const g = groups.get(name) || { name, count: 0, views: 0, favourites: 0, viewsGain: 0, favouritesGain: 0, measured: 0 };
      g.count++;
      g.views += row.views;
      g.favourites += row.favourites;
      if (row.viewsGain != null && row.favouritesGain != null) {
        g.viewsGain += row.viewsGain;
        g.favouritesGain += row.favouritesGain;
        g.measured++;
      }
      groups.set(name, g);
    }
    return [...groups.values()].map((g) => ({
      ...g,
      avgViews: round(g.views / g.count),
      avgFavourites: round(g.favourites / g.count),
      avgViewsGain: g.measured ? round(g.viewsGain / g.measured) : null,
      avgFavouritesGain: g.measured ? round(g.favouritesGain / g.measured) : null,
    })).sort((a, b) => b.viewsGain - a.viewsGain || b.count - a.count);
  }

  // Indice relatif de visibilité, comparé à la médiane des annonces de même marque.
  // L'âge repose sur l'observation locale ou la dernière republication connue, pas sur une date officielle Vinted.
  function visibilityScores({ items = [], seen = {}, relistAt = {}, now = Date.now(), minAgeDays = 3, minPeers = 3 } = {}) {
    const groups = new Map();
    const rows = (Array.isArray(items) ? items : []).filter((it) => it && String(it.status) === 'online').map((it) => {
      const id = String(it.id);
      const brand = String(it.brand || '').trim();
      const seenAt = seen && Number.isFinite(seen[id]) ? seen[id] : null;
      const relistedAt = relistAt && Number.isFinite(relistAt[id]) ? relistAt[id] : null;
      const since = Math.max(seenAt || 0, relistedAt || 0);
      const ageDays = since > 0 && since <= now ? (now - since) / DAY : null;
      const views = typeof it.views === 'number' && Number.isFinite(it.views) && it.views >= 0 ? it.views : null;
      const viewsPerDay = ageDays != null && ageDays >= minAgeDays && views != null ? views / ageDays : null;
      const row = { id, title: String(it.title || 'Annonce sans titre'), brand, ageDays, views, viewsPerDay, score: null, band: 'insufficient', peerCount: 0, medianViewsPerDay: null };
      if (brand && viewsPerDay != null) { if (!groups.has(brand)) groups.set(brand, []); groups.get(brand).push(row); }
      return row;
    });
    for (const row of rows) {
      if (!row.brand || row.viewsPerDay == null) continue;
      const peers = groups.get(row.brand) || [];
      row.peerCount = Math.max(0, peers.length - 1);
      if (row.peerCount < minPeers) continue;
      const rates = peers.map((peer) => peer.viewsPerDay).sort((a, b) => a - b);
      const middle = Math.floor(rates.length / 2);
      const median = rates.length % 2 ? rates[middle] : (rates[middle - 1] + rates[middle]) / 2;
      if (!(median > 0)) continue;
      row.medianViewsPerDay = round(median);
      const ratio = row.viewsPerDay / median;
      row.score = Math.max(0, Math.min(100, Math.round(50 + 25 * Math.log2(Math.max(ratio, 0.0001)))));
      row.band = ratio < 0.75 ? 'low' : ratio > 1.25 ? 'high' : 'typical';
    }
    rows.sort((a, b) => a.score == null && b.score != null ? 1 : a.score != null && b.score == null ? -1 : (a.score ?? 0) - (b.score ?? 0) || a.title.localeCompare(b.title, 'fr'));
    return { rows, measured: rows.filter((row) => row.score != null).length, insufficient: rows.filter((row) => row.score == null).length };
  }

  function analyze({ items = [], snaps = [], sales = [], categories = {}, days = 7 } = {}) {
    const period = Math.max(1, Math.min(45, Number(days) || 7));
    const { latest, baseline, previous } = selectBaselines(snaps, period);
    const categoryMap = normalizeCategories(categories);
    const soldIds = new Set((Array.isArray(sales) ? sales : [])
      .filter((s) => s && s.itemId != null && !['annulee', 'remboursee', 'cancelled', 'refunded'].includes(s.status))
      .map((s) => String(s.itemId)));
    const rows = (Array.isArray(items) ? items : []).map((it) => {
      const id = String(it.id);
      const viewsGain = delta(latest, baseline, id, 'views');
      const favouritesGain = delta(latest, baseline, id, 'favourites');
      const previousViewsGain = delta(baseline, previous, id, 'views');
      const previousFavouritesGain = delta(baseline, previous, id, 'favourites');
      return {
        id, title: String(it.title || 'Annonce sans titre'), brand: String(it.brand || '').trim() || 'Sans marque',
        category: categoryMap[id] || 'Non classée', status: String(it.status || 'unknown'),
        views: Number.isFinite(Number(it.views)) ? Number(it.views) : 0,
        favourites: Number.isFinite(Number(it.favourites)) ? Number(it.favourites) : 0,
        viewsGain, favouritesGain, previousViewsGain, previousFavouritesGain,
        hasSale: soldIds.has(id),
      };
    });
    const measured = !!(latest && baseline);
    const onlineRows = rows.filter((r) => r.status === 'online');
    const sumKnown = (list, key) => {
      const known = list.map((r) => r[key]).filter((v) => v != null);
      return { count: known.length, value: known.length ? known.reduce((n, v) => n + v, 0) : null };
    };
    const currentViews = sumKnown(onlineRows, 'viewsGain');
    const currentFavourites = sumKnown(onlineRows, 'favouritesGain');
    const previousMeasured = !!(baseline && previous);
    const previousViews = previousMeasured ? sumKnown(onlineRows, 'previousViewsGain') : { count: 0, value: null };
    const previousFavourites = previousMeasured ? sumKnown(onlineRows, 'previousFavouritesGain') : { count: 0, value: null };
    const compare = (current, old) => current == null || old == null || old === 0 ? null : round(((current - old) / Math.abs(old)) * 100);
    const online = rows.filter((r) => r.status === 'online');
    const ranked = (key) => rows.slice().sort((a, b) => b[key] - a[key] || a.title.localeCompare(b.title, 'fr'));
    return {
      days: period, measured, previousMeasured,
      latestAt: latest ? latest.at : null, baselineAt: baseline ? baseline.at : null,
      summary: {
        online: online.length, views: online.reduce((n, r) => n + r.views, 0),
        favourites: online.reduce((n, r) => n + r.favourites, 0),
        viewsGain: currentViews.value, favouritesGain: currentFavourites.value,
        measuredViewsCount: currentViews.count, measuredFavouritesCount: currentFavourites.count,
        previousViewsGain: previousViews.value, previousFavouritesGain: previousFavourites.value,
        viewsChangePercent: compare(currentViews.value, previousViews.value),
        favouritesChangePercent: compare(currentFavourites.value, previousFavourites.value),
      },
      rows, byViews: ranked('views'), byFavourites: ranked('favourites'),
      lowGrowth: measured ? online.filter((r) => r.viewsGain != null && r.viewsGain <= 0) : [],
      viewsNoFavourites: measured ? online.filter((r) => r.viewsGain > 0 && r.favouritesGain === 0) : [],
      favouritesNoSale: measured ? online.filter((r) => r.favouritesGain > 0 && !r.hasSale) : [],
      byBrand: aggregate(online, 'brand'), byCategory: aggregate(online, 'category'),
      categories: CATEGORIES.slice(),
    };
  }

  const api = { DAY, CATEGORIES, normalizeCategories, selectBaselines, visibilityScores, analyze };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPAnalytics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
