// Fonctions pures pour le suivi local du stock et des SKU.
(function (root) {
  function normalizeQuantity(value) {
    if (value == null || String(value).trim() === '') return 0;
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < 0 || n > 1000000) return null;
    return n;
  }

  function normalizeRecord(record, id) {
    const source = record && typeof record === 'object' ? record : {};
    const quantity = normalizeQuantity(source.quantity);
    if (quantity == null) return null;
    const sku = String(source.sku || ('VL-' + id)).trim().slice(0, 64);
    const location = String(source.location || '').trim().slice(0, 100);
    return { sku, quantity, location };
  }

  function summarize(records) {
    const rows = Object.values(records || {});
    return {
      trackedItems: rows.length,
      totalUnits: rows.reduce((sum, row) => sum + (normalizeQuantity(row && row.quantity) || 0), 0),
      lowStock: rows.filter((row) => row && normalizeQuantity(row.quantity) === 0).length,
    };
  }

  function csvCell(value) {
    let text = String(value == null ? '' : value);
    if (/^\\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function toCsv(items, records) {
    const rows = [['ID annonce', 'SKU', 'Titre', 'Quantité', 'Emplacement', 'Statut Vinted', 'Prix affiché (EUR)']];
    for (const item of items || []) {
      const record = normalizeRecord(records && records[item.id], item.id) || { sku: 'VL-' + item.id, quantity: 0, location: '' };
      rows.push([item.id, record.sku, item.title, record.quantity, record.location, item.status, item.price == null ? '' : Number(item.price).toFixed(2).replace('.', ',')]);
    }
    return '\\uFEFF' + rows.map((row) => row.map(csvCell).join(';')).join('\\r\\n');
  }

  const api = { normalizeQuantity, normalizeRecord, summarize, toCsv };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPStock = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
