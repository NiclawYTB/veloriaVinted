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
    if (!numeric && /^(\s*[=+@-]|[\t\r])/.test(text)) text = "'" + text;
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

  function createBackup(costs, exportedAt = new Date().toISOString()) {
    const cleanCosts = {};
    for (const [id, raw] of Object.entries(costs || {})) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || ['__proto__', 'constructor', 'prototype'].includes(id)) continue;
      const value = normalizeCost(raw);
      if (value != null) cleanCosts[id] = value;
    }
    return JSON.stringify({ app: 'veloria-vinted', schemaVersion: 1, exportedAt, costs: cleanCosts }, null, 2);
  }

  function parseBackup(text) {
    if (typeof text !== 'string' || text.length > 1024 * 1024) {
      throw new Error('Fichier invalide ou trop volumineux (1 Mo maximum).');
    }
    let payload;
    try { payload = JSON.parse(text); }
    catch { throw new Error('Le fichier ne contient pas un JSON valide.'); }
    if (!payload || payload.app !== 'veloria-vinted' || payload.schemaVersion !== 1 ||
        !payload.costs || typeof payload.costs !== 'object' || Array.isArray(payload.costs)) {
      throw new Error('Ce fichier n’est pas une sauvegarde Veloria compatible.');
    }
    const cleanCosts = {};
    let skipped = 0;
    for (const [id, raw] of Object.entries(payload.costs)) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || ['__proto__', 'constructor', 'prototype'].includes(id)) { skipped++; continue; }
      const value = normalizeCost(raw);
      if (value == null) { skipped++; continue; }
      cleanCosts[id] = value;
    }
    return { costs: cleanCosts, imported: Object.keys(cleanCosts).length, skipped };
  }

  const api = { normalizeCost, estimateDelta, summarize, toCsv, createBackup, parseBackup };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPInventory = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
