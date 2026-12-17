// Calculs purs de l'assistant de prix. Aucune référence de marché ni requête réseau.
(function (root) {
  const roundMoney = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
  function normalizeMoney(value) {
    if (value == null || String(value).trim() === '') return null;
    const n = Number(String(value).trim().replace(',', '.'));
    return Number.isFinite(n) && n >= 0 ? roundMoney(n) : null;
  }
  function normalizePercent(value, fallback = null) {
    if (value == null || String(value).trim() === '') return fallback;
    const n = Number(String(value).trim().replace(',', '.'));
    return Number.isFinite(n) && n >= 0 && n <= 95 ? n : null;
  }
  function ceilHalf(value) { return Math.ceil((value - 1e-9) * 2) / 2; }
  function profitAtPrice(price, cost, fixedFees = 0, variableFeePercent = 0) {
    const p = normalizeMoney(price), c = normalizeMoney(cost), f = normalizeMoney(fixedFees);
    const rate = normalizePercent(variableFeePercent, 0);
    if (p == null || c == null || f == null || rate == null) return null;
    return roundMoney(p * (1 - rate / 100) - c - f);
  }
  function calculate(input = {}) {
    const cost = normalizeMoney(input.cost);
    const fixedFees = normalizeMoney(input.fixedFees == null ? 0 : input.fixedFees);
    const feePercent = normalizePercent(input.feePercent == null ? 0 : input.feePercent, 0);
    const marginPercent = normalizePercent(input.marginPercent);
    const discountPercent = normalizePercent(input.discountPercent == null ? 0 : input.discountPercent, 0);
    const userFloor = input.minimumPrice == null || String(input.minimumPrice).trim() === '' ? 0 : normalizeMoney(input.minimumPrice);
    if (cost == null || fixedFees == null || feePercent == null || marginPercent == null || discountPercent == null || userFloor == null) {
      return { valid: false, error: 'Renseigne un coût d’achat et des pourcentages valides (0 à 95 %).' };
    }
    const denominator = 1 - (feePercent + marginPercent) / 100;
    if (denominator <= 0) return { valid: false, error: 'La marge et les frais variables ne peuvent pas atteindre 100 %.' };
    const breakEven = ceilHalf((cost + fixedFees) / (1 - feePercent / 100));
    const minimumPrice = Math.max(breakEven, userFloor);
    const discountedTarget = (cost + fixedFees) / denominator;
    const minimumListingPrice = ceilHalf(minimumPrice / (1 - discountPercent / 100));
    const recommendedPrice = Math.max(minimumListingPrice, ceilHalf(discountedTarget / (1 - discountPercent / 100)));
    const actualTarget = recommendedPrice * (1 - discountPercent / 100);
    const potentialProfit = profitAtPrice(actualTarget, cost, fixedFees, feePercent);
    const potentialMargin = actualTarget > 0 ? roundMoney(potentialProfit / actualTarget * 100) : 0;
    const range = [
      { label: 'Bas', price: Math.max(minimumListingPrice, ceilHalf(recommendedPrice * 0.9)), factor: '90 % du prix conseillé, sans descendre sous le plancher' },
      { label: 'Intermédiaire', price: recommendedPrice, factor: 'prix conseillé calculé avec la marge et la réduction saisies' },
      { label: 'Haut', price: Math.max(minimumListingPrice, ceilHalf(recommendedPrice * 1.1)), factor: '110 % du prix conseillé, pour laisser davantage de place à la négociation' },
    ].map((entry) => ({ ...entry, profit: profitAtPrice(entry.price * (1 - discountPercent / 100), cost, fixedFees, feePercent) }));
    return {
      valid: true, cost, fixedFees, feePercent, marginPercent, discountPercent, userFloor,
      breakEvenPrice: breakEven, minimumPrice: roundMoney(minimumPrice), minimumListingPrice: roundMoney(minimumListingPrice),
      recommendedPrice: roundMoney(recommendedPrice), potentialProfit,
      potentialMargin, effectiveSalePrice: roundMoney(actualTarget), range,
      explanation: [
        'Coût d’achat : ' + cost.toFixed(2) + ' €',
        'Frais fixes : ' + fixedFees.toFixed(2) + ' €',
        'Frais variables : ' + feePercent + ' % du prix encaissé',
        'Marge visée : ' + marginPercent + ' % du prix encaissé',
        'Réduction anticipée : ' + discountPercent + ' %',
        'Prix affiché minimum pour préserver le plancher après réduction : ' + minimumListingPrice.toFixed(2) + ' €',
        'Arrondi : demi-euro supérieur',
      ],
    };
  }
  function simulateOffers(input = {}) {
    const result = calculate(input);
    if (!result.valid) return result;
    const asking = normalizeMoney(input.askingPrice);
    const offer = normalizeMoney(input.offerPrice);
    const counter = normalizeMoney(input.counterPrice);
    const prices = [
      { label: 'Offre reçue', price: offer, effectivePrice: offer },
      { label: 'Contre-proposition', price: counter, effectivePrice: counter },
      { label: 'Prix idéal', price: result.recommendedPrice, effectivePrice: result.recommendedPrice },
      { label: 'Prix minimum', price: result.minimumPrice, effectivePrice: result.minimumPrice },
    ].filter((x) => x.price != null);
    if (asking != null) prices.unshift({ label: 'Prix affiché', price: asking, effectivePrice: asking * (1 - result.discountPercent / 100) });
    return {
      valid: true,
      proposals: prices.map((entry) => ({
        ...entry,
        effectivePrice: roundMoney(entry.effectivePrice),
        profit: profitAtPrice(entry.effectivePrice, result.cost, result.fixedFees, result.feePercent),
        targetProfit: roundMoney(entry.effectivePrice * result.marginPercent / 100),
        gapToTarget: roundMoney(profitAtPrice(entry.effectivePrice, result.cost, result.fixedFees, result.feePercent) - entry.effectivePrice * result.marginPercent / 100),
        margin: entry.effectivePrice > 0 ? roundMoney(profitAtPrice(entry.effectivePrice, result.cost, result.fixedFees, result.feePercent) / entry.effectivePrice * 100) : null,
        roi: result.cost > 0 ? roundMoney(profitAtPrice(entry.effectivePrice, result.cost, result.fixedFees, result.feePercent) / result.cost * 100) : null,
        belowFloor: entry.effectivePrice < result.minimumPrice,
      })),
      minimumPrice: result.minimumPrice,
    };
  }
  function compareSales(sales, itemId, sku = '') {
    if (itemId == null && !sku) return null;
    const id = itemId == null ? '' : String(itemId);
    const code = String(sku || '');
    const matches = (Array.isArray(sales) ? sales : []).filter((sale) =>
      sale && ((id && String(sale.itemId || '') === id) || (code && String(sale.sku || '') === code))
    ).map((sale) => ({ amount: normalizeMoney(sale.receivedAmount), soldAt: String(sale.soldAt || '') }))
      .filter((sale) => sale.amount != null).sort((a, b) => a.amount - b.amount);
    if (!matches.length) return null;
    const amounts = matches.map((sale) => sale.amount);
    const middle = Math.floor(amounts.length / 2);
    const median = amounts.length % 2 ? amounts[middle] : roundMoney((amounts[middle - 1] + amounts[middle]) / 2);
    const latest = matches.map((sale) => sale.soldAt).filter(Boolean).sort().pop() || null;
    return { count: amounts.length, average: roundMoney(amounts.reduce((sum, amount) => sum + amount, 0) / amounts.length),
      median, minimum: amounts[0], maximum: amounts[amounts.length - 1], latestDate: latest };
  }
  function suggestions(input = {}, result, salesComparison = null) {
    if (!result || !result.valid) return [];
    const out = [];
    if (result.recommendedPrice >= result.minimumPrice) out.push('Le prix conseillé respecte le prix plancher calculé.');
    if (result.potentialProfit < 0) out.push('Attention : le scénario retenu génère une perte.');
    if (input.askingPrice != null && String(input.askingPrice).trim() !== '') {
      const asking = normalizeMoney(input.askingPrice);
      const afterDiscount = asking == null ? null : asking * (1 - result.discountPercent / 100);
      if (asking != null && afterDiscount < result.minimumPrice) out.push('Après la réduction anticipée, le prix demandé passe sous le plancher : une vente à ce montant ferait perdre de l’argent.');
      else if (asking != null && asking > result.recommendedPrice * 1.15) out.push('Le prix demandé dépasse de plus de 15 % le prix calculé : vérifie si cette stratégie est volontaire.');
      else if (asking != null) out.push('Le prix demandé est cohérent avec le prix calculé.');
    }
    if (salesComparison) {
      out.push(salesComparison.count + ' vente(s) précédente(s) liée(s) à cet article / SKU : moyenne encaissée ' + salesComparison.average.toFixed(2) + ' € (médiane ' + salesComparison.median.toFixed(2) + ' €).');
    } else {
      out.push('Aucune vente précédente liée à cet article / SKU.');
    }
    out.push('Aucune comparaison avec le marché : cette estimation utilise uniquement tes paramètres et tes ventes enregistrées.');
    return out;
  }
  function createHistoryEntry(input, result, at = new Date().toISOString()) {
    if (!result || !result.valid) return null;
    return {
      at, itemId: input.itemId == null ? null : String(input.itemId),
      title: String(input.title || 'Estimation manuelle').slice(0, 160),
      cost: result.cost, recommendedPrice: result.recommendedPrice,
      minimumPrice: result.minimumPrice, potentialProfit: result.potentialProfit,
      marginPercent: result.marginPercent, discountPercent: result.discountPercent,
      askingPrice: normalizeMoney(input.askingPrice), offerPrice: normalizeMoney(input.offerPrice), counterPrice: normalizeMoney(input.counterPrice),
      scenarios: (simulateOffers(input).proposals || []).map((scenario) => ({ label: scenario.label, price: scenario.price, profit: scenario.profit, targetProfit: scenario.targetProfit, gapToTarget: scenario.gapToTarget, margin: scenario.margin, roi: scenario.roi, belowFloor: scenario.belowFloor })),
    };
  }
  function trimHistory(history, limit = 50) {
    return (Array.isArray(history) ? history : []).filter((x) => x && typeof x === 'object').slice(0, Math.max(1, limit));
  }
  const api = { normalizeMoney, normalizePercent, profitAtPrice, calculate, simulateOffers, compareSales, suggestions, createHistoryEntry, trimHistory };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPPricing = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
