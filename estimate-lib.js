// Estimation du prix d'une annonce avec l'estimateur de Cote (cote/estim.js).
// Fonctions pures, testées. Aucune requête : les comparables viennent de tes autres annonces (vp_cache)
// et de tes ventes enregistrées (vp_sales). Mots-clés : infoFor, comparables, estimateListing, searchUrl.
(function (root) {
  const E = (root.VH && root.VH.estim) || (typeof require !== 'undefined' ? require('./cote/estim.js') : null);
  const MIN_COMPS = 3;
  const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  // Ce que l'estimateur doit chercher, d'après le titre, la marque et l'état de l'annonce.
  function infoFor(item) {
    const title = String((item && item.title) || '').trim();
    const brand = String((item && item.brand) || '').trim();
    const info = E.parseQuery([brand, title].filter(Boolean).join(' '));
    if (!info.marque && brand) info.marque = brand;
    info.etat = String((item && item.condition) || '');
    info.typed = title;
    return info;
  }

  // Tes autres annonces (prix demandés) et tes ventes (prix partis). Les brouillons n'ont pas de prix de marché.
  function comparables(item, listings, sales) {
    const self = String(item && item.id);
    const active = [];
    const sold = [];
    for (const it of Array.isArray(listings) ? listings : []) {
      if (!it || String(it.id) === self || it.status === 'draft' || !(finite(it.price) > 0)) continue;
      const c = { id: 'l' + it.id, title: String(it.title || ''), price: it.price, brand: it.brand || '', cond: it.condition || '', fav: finite(it.favourites) };
      if (it.status === 'sold') sold.push(c); else active.push(c);
    }
    for (const s of Array.isArray(sales) ? sales : []) {
      if (!s || (s.lifecycle && s.lifecycle.status === 'annulation')) continue;
      if (s.itemId != null && String(s.itemId) === self) continue;
      const price = finite(s.receivedAmount) > 0 ? s.receivedAmount : finite(s.saleAmount);
      if (!(price > 0) || !s.title) continue;
      sold.push({ id: 's' + s.id, title: String(s.title), price, brand: '', cond: '', goneAt: s.soldAt || null });
    }
    return { active, sold };
  }

  // Lien de recherche Vinted pour vérifier à la main (ouvert par toi, jamais par l'extension).
  function searchUrl(item, info) {
    let origin = 'https://www.vinted.fr';
    try { if (item && item.url) origin = new URL(item.url).origin; } catch (_) {}
    if (!/^https:\/\/([a-z0-9-]+\.)*vinted\.[a-z.]+$/i.test(origin)) origin = 'https://www.vinted.fr';
    const q = (E.searchQueries(info || infoFor(item), (item && item.title) || '') || [])[0] || (item && item.title) || '';
    return origin + '/catalog?search_text=' + encodeURIComponent(q);
  }

  function estimateListing(item, listings, sales, opt = {}) {
    const info = infoFor(item);
    const { active, sold } = comparables(item, listings, sales);
    const r = E.estimate(info, active, { sold, now: opt.now });
    const nSold = r.nSold || 0;
    const nActive = Math.max(0, (r.n || 0) - nSold);
    const url = searchUrl(item, info);
    if (r.est == null) {
      return { ok: false, reason: (r.n || 0) < MIN_COMPS ? 'Pas assez d’articles comparables dans tes annonces et tes ventes (il en faut au moins ' + MIN_COMPS + ').' : 'Prix des articles comparables trop dispersés pour estimer.', n: r.n || 0, searchUrl: url, flags: r.flags || [] };
    }
    const parts = [];
    if (nActive) parts.push(nActive + ' annonce' + (nActive > 1 ? 's' : ''));
    if (nSold) parts.push(nSold + ' vente' + (nSold > 1 ? 's' : ''));
    const price = finite(item && item.price);
    return {
      ok: true, est: r.est, quick: r.quick, patient: r.patient, conf: r.conf, confWhy: r.confWhy || [],
      n: r.n, nSold, basis: 'D’après ' + parts.join(' et ') + ' à toi, comparables',
      gap: price == null ? null : Math.round((price - r.est) * 100) / 100,
      flags: (r.flags || []).filter((f) => !/ventes repérées/.test(f)), searchUrl: url,
    };
  }

  const api = { MIN_COMPS, infoFor, comparables, searchUrl, estimateListing };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPEstimate = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);