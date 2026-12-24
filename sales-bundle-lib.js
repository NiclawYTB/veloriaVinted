// Vente en lot : plusieurs articles vendus dans une seule transaction (fonctions pures).
// Chaque article devient une vente normale de vp_sales, reliée aux autres par `bundle`.
// Règle : la somme des parts est toujours égale, au centime près, au montant de la transaction.
(function (root) {
  const Sales = typeof module !== 'undefined' && module.exports ? require('./sales-lib.js') : root.VPSales;
  const METHODS = Sales.BUNDLE_METHODS;
  const MAX_ITEMS = 50;
  const SHARED = ['saleAmount', 'receivedAmount', 'discount', 'platformFees', 'shippingCost'];
  const LABELS = { saleAmount: 'montant de la vente', receivedAmount: 'montant versé', discount: 'réduction', platformFees: 'frais de plateforme', shippingCost: 'port' };

  const isBlank = (v) => v == null || String(v).trim() === '';
  const cents = (n) => Math.round(n * 100);

  function readAmount(raw, label) {
    if (isBlank(raw)) return null;
    const n = Sales.amount(raw);
    if (n == null) throw Error('Montant invalide : ' + label + '.');
    return n;
  }

  // Répartit `total` selon des poids entiers. Les centimes restants vont aux plus grands restes,
  // puis dans l'ordre de la liste. BigInt : aucun arrondi, même sur de très gros montants.
  function allocate(total, weights) {
    if (!Array.isArray(weights) || !weights.length) throw Error('Aucun article à répartir.');
    if (weights.some((w) => !Number.isSafeInteger(w) || w < 0)) throw Error('Poids de répartition invalide.');
    if (total == null) return weights.map(() => null);
    const amount = Sales.amount(total);
    if (amount == null) throw Error('Montant à répartir invalide.');
    const big = weights.map(BigInt);
    const sum = big.reduce((a, b) => a + b, 0n);
    if (sum === 0n) throw Error('Poids de répartition invalide.');
    const totalCents = BigInt(cents(amount));
    const shares = big.map((w, index) => ({ index, value: (totalCents * w) / sum, rest: (totalCents * w) % sum }));
    let left = Number(totalCents - shares.reduce((a, s) => a + s.value, 0n));
    const order = shares.slice().sort((a, b) => (a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1));
    for (const s of order) { if (left <= 0) break; s.value += 1n; left--; }
    return shares.map((s) => Number(s.value) / 100);
  }

  function weightsFor(rows, method) {
    if (!METHODS.includes(method)) throw Error('Méthode de répartition invalide.');
    if (method === 'equal') return rows.map(() => 1);
    return rows.map((row, i) => {
      const price = readAmount(row.listedPrice, 'prix de l’article ' + (i + 1));
      if (!price) throw Error('Répartition proportionnelle : indique un prix supérieur à 0 pour « ' + (row.title || 'article ' + (i + 1)) + ' », ou choisis les parts égales.');
      return cents(price);
    });
  }

  // draft : { id, method, soldAt, platform?, createdAt?, financialStatus?, paidAt?, notes?, montants partagés, items: [{ itemId, title, sku, listedPrice, purchaseCost, … }] }
  function build(draft) {
    const items = Array.isArray(draft && draft.items) ? draft.items : [];
    if (items.length < 2) throw Error('Ajoute au moins 2 articles pour une vente en lot.');
    if (items.length > MAX_ITEMS) throw Error('Un lot est limité à ' + MAX_ITEMS + ' articles.');
    const ids = items.map((it) => String(it.itemId || '').trim()).filter(Boolean);
    if (new Set(ids).size !== ids.length) throw Error('Le même article est présent deux fois dans le lot.');
    items.forEach((it, i) => { if (isBlank(it.title) && isBlank(it.itemId)) throw Error('Donne un nom à l’article ' + (i + 1) + '.'); });
    const weights = weightsFor(items, draft.method);
    const totals = {}, shares = {};
    for (const key of SHARED) {
      totals[key] = readAmount(draft[key], LABELS[key]);
      shares[key] = allocate(totals[key], weights);
    }
    if (totals.saleAmount == null && totals.receivedAmount == null) throw Error('Indique le montant de la vente ou le montant versé.');
    const createdAt = draft.createdAt || new Date().toISOString();
    const sales = items.map((it, i) => {
      const sale = {
        id: draft.id + '-' + (i + 1), itemId: it.itemId, title: it.title, sku: it.sku, category: it.category, listedAt: it.listedAt,
        listedPrice: it.listedPrice, purchaseCost: it.purchaseCost, quantity: 1,
        soldAt: draft.soldAt, platform: draft.platform, financialStatus: draft.financialStatus, paidAt: draft.paidAt, notes: draft.notes, createdAt,
        bundle: { id: draft.id, method: draft.method, size: items.length },
      };
      for (const key of SHARED) sale[key] = shares[key][i];
      return Sales.normalizeSale(sale);
    });
    return { sales, totals, ...summary(sales) };
  }

  // Totaux recalculés depuis les ventes ; bénéfice connu seulement si celui de chaque article l'est.
  function summary(sales) {
    const add = (read) => {
      const values = sales.map(read);
      return values.some((v) => v == null) ? null : values.reduce((a, v) => a + cents(v), 0) / 100;
    };
    return {
      saleTotal: add((s) => s.saleAmount), receivedTotal: add((s) => s.receivedAmount),
      costTotal: add((s) => s.purchaseCost), profitTotal: add((s) => Sales.calculate(s).profit),
    };
  }

  function groups(rows) {
    const map = new Map();
    for (const sale of Sales.normalizeCollection(rows)) {
      if (!sale.bundle) continue;
      if (!map.has(sale.bundle.id)) map.set(sale.bundle.id, []);
      map.get(sale.bundle.id).push(sale);
    }
    return [...map.entries()].map(([id, sales]) => ({ id, method: sales[0].bundle.method, size: sales[0].bundle.size, soldAt: sales[0].soldAt, sales, ...summary(sales) }));
  }

  // Un versement global n'est réparti que sur un lot intact : complet, rien de reçu, aucun dossier après-vente.
  function canSettle(group) {
    return group.sales.length === group.size && group.sales.every((s) => s.financialStatus !== 'received' && s.receivedAmount == null && s.lifecycle.status === 'conclue');
  }
  const pending = (rows) => groups(rows).filter(canSettle);

  function settle(rows, bundleId, { receivedAmount, paidAt } = {}) {
    const all = Sales.normalizeCollection(rows);
    const group = groups(all).find((g) => g.id === bundleId);
    if (!group) throw Error('Lot introuvable.');
    if (!canSettle(group)) throw Error('Ce lot a déjà été modifié : complète ses articles un par un.');
    const total = readAmount(receivedAmount, 'montant versé');
    if (total == null) throw Error('Indique le montant réellement versé pour le lot.');
    const shares = allocate(total, weightsFor(group.sales, group.method));
    const updated = new Map(group.sales.map((s, i) => [s.id, Sales.normalizeSale({ ...s, financialStatus: 'received', receivedAmount: shares[i], paidAt })]));
    return all.map((s) => updated.get(s.id) || s);
  }

  const api = { MAX_ITEMS, allocate, build, groups, pending, settle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VPSalesBundle = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
