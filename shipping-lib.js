// Préparation des expéditions (fonctions pures). Un colis = une vente, ou toutes les ventes d'un même lot.
// Le suivi vit dans `sale.shipping` (vp_sales) ; null = vente non suivie. Rien n'est déduit ni récupéré :
// aucune adresse, aucune étiquette, aucune requête. Le numéro de suivi et la date limite sont saisis à la main.
(function (root) {
  const Sales = typeof module !== 'undefined' && module.exports ? require('./sales-lib.js') : root.VPSales;
  const DAY = 86400000;
  const parcelId = (sale) => (sale.bundle ? sale.bundle.id : sale.id);
  const days = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY);

  function allParcels(rows) {
    const map = new Map();
    for (const sale of Sales.normalizeCollection(rows)) {
      if (Sales.isCancelled(sale)) continue;
      const id = parcelId(sale);
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(sale);
    }
    return [...map.entries()].map(([id, sales]) => ({
      id, sales, soldAt: sales[0].soldAt,
      title: sales.map((s) => s.title || s.itemId || 'Article sans nom').join(', '),
      shipping: (sales.find((s) => s.shipping) || {}).shipping || null,
    }));
  }

  // late / today / soon (2 jours) / planned / none, d'après la date limite saisie.
  function urgency(shipping, today) {
    if (!shipping.deadline) return 'none';
    const left = days(today, shipping.deadline);
    return left < 0 ? 'late' : left === 0 ? 'today' : left <= 2 ? 'soon' : 'planned';
  }

  function board(rows, today) {
    if (!Sales.validDate(today)) throw Error('Date du jour invalide.');
    const all = allParcels(rows), tracked = all.filter((p) => p.shipping);
    const toShip = tracked.filter((p) => !p.shipping.shippedAt)
      .map((p) => ({ ...p, urgency: urgency(p.shipping, today) }))
      .sort((a, b) => (a.shipping.deadline || '9999').localeCompare(b.shipping.deadline || '9999') || a.soldAt.localeCompare(b.soldAt));
    const shipped = tracked.filter((p) => p.shipping.shippedAt).sort((a, b) => b.shipping.shippedAt.localeCompare(a.shipping.shippedAt));
    // Ventes que l'utilisateur peut ajouter : aucun dossier après-vente. `waiting` : versement pas encore reçu.
    const candidates = all.filter((p) => !p.shipping && p.sales.every((s) => s.lifecycle.status === 'conclue'))
      .map((p) => ({ ...p, waiting: p.sales.every((s) => s.financialStatus !== 'received') }))
      .sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.soldAt.localeCompare(a.soldAt));
    return { toShip, shipped, candidates, lateCount: toShip.filter((p) => p.urgency === 'late').length };
  }

  const toShipCount = (rows) => allParcels(rows).filter((p) => p.shipping && !p.shipping.shippedAt).length;

  function apply(rows, ids, change) {
    const wanted = new Set(ids), all = Sales.normalizeCollection(rows);
    let found = false;
    const out = all.map((sale) => {
      if (!wanted.has(parcelId(sale)) || Sales.isCancelled(sale)) return sale;
      found = true;
      return Sales.normalizeSale({ ...sale, shipping: change(sale) });
    });
    if (!found) throw Error('Colis introuvable.');
    return Sales.withUnreadable(out, rows);
  }

  const track = (rows, ids) => apply(rows, ids, (sale) => sale.shipping || {});
  const untrack = (rows, id) => apply(rows, [id], () => null);

  function update(rows, id, changes) {
    const parcel = allParcels(rows).find((p) => p.id === id);
    if (!parcel || !parcel.shipping) throw Error('Colis introuvable.');
    for (const [key, label] of [['deadline', 'La date limite'], ['shippedAt', 'La date d’envoi']]) {
      const value = changes[key];
      if (value && (!Sales.validDate(value) || value < parcel.soldAt)) throw Error(label + ' doit être valide et pas avant la vente.');
    }
    const next = { ...parcel.shipping, ...changes };
    return apply(rows, [id], () => next);
  }

  const api = { board, toShipCount, track, untrack, update };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VPShipping = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
