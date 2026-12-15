// Fonctions pures pour le suivi local des coûts d'achat et l'export CSV.
(function (root) {
  function normalizeCost(value) {
    if (value == null || String(value).trim() === '') return null;
    const parsed = Number(String(value).trim().replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.round((parsed + Number.EPSILON) * 100) / 100;
  }

  function estimateDelta(price, cost) {
    const salePrice = Number(price);
    const purchaseCost = normalizeCost(cost);
    if (price == null || price === '' || !Number.isFinite(salePrice) || purchaseCost == null) return null;
    return Math.round((salePrice - purchaseCost + Number.EPSILON) * 100) / 100;
  }

  function summarize(items, costs) {
    let trackedCost = 0;
    let trackedCount = 0;
    let onlineEstimatedDelta = 0;
    let onlineTrackedCount = 0;
    for (const item of items || []) {
      const cost = normalizeCost(costs && costs[item.id]);
      if (cost == null) continue;
      trackedCost += cost;
      trackedCount++;
      if (item.status === 'online' && item.price != null && item.price !== '' && Number.isFinite(Number(item.price))) {
        onlineEstimatedDelta += Number(item.price) - cost;
        onlineTrackedCount++;
      }
    }
    return {
      trackedCost: Math.round(trackedCost * 100) / 100,
      trackedCount,
      onlineEstimatedDelta: Math.round(onlineEstimatedDelta * 100) / 100,
      onlineTrackedCount,
    };
  }

  function csvCell(value, numeric = false) {
    let text = String(value == null ? '' : value);
    // Neutralise les formules lors d'une ouverture dans un tableur.
    if (!numeric && /^\\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function csvMoney(value) {
    return value == null || value === '' ? '' : Number(value).toFixed(2).replace('.', ',');
  }

  function toCsv(items, costs) {
    const rows = [[
      'ID annonce', 'Titre', 'Statut', 'Prix affiche (EUR)', 'Prix achat (EUR)',
      'Ecart estime prix affiche - achat (EUR)', 'Vues', 'Favoris', 'URL',
    ]];
    for (const item of items || []) {
      const cost = normalizeCost(costs && costs[item.id]);
      const delta = estimateDelta(item.price, cost);
      rows.push([
        item.id, item.title, item.status, csvMoney(item.price), csvMoney(cost),
        csvMoney(delta), item.views, item.favourites, item.url,
      ]);
    }
    return '\uFEFF' + rows.map((row, rowIndex) => row.map((value, columnIndex) =>
      csvCell(value, rowIndex > 0 && [3, 4, 5, 6, 7].includes(columnIndex))
    ).join(';')).join('\r\n');
  }

  const api = { normalizeCost, estimateDelta, summarize, toCsv };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPInventory = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
