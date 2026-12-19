// Approvisionnement local : fournisseurs, lots et rattachement aux articles existants.
(function (root) {
  const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
  const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
  const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  function money(value) {
    if (value == null || String(value).trim() === '') return null;
    const n = Number(String(value).trim().replace(',', '.'));
    return Number.isFinite(n) && n >= 0 && n <= 1000000000 ? round(n) : null;
  }
  function cleanText(value, max) { return String(value == null ? '' : value).trim().slice(0, max); }
  function normalizeSupplier(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const id = String(raw.id || '');
    const name = cleanText(raw.name, 120);
    if (!ID_RE.test(id) || RESERVED.has(id) || !name) return null;
    return { id, name, contact: cleanText(raw.contact, 180), email: cleanText(raw.email, 180), phone: cleanText(raw.phone, 80), notes: cleanText(raw.notes, 2000), createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date(0).toISOString() };
  }
  function normalizeLot(raw, supplierIds) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const id = String(raw.id || ''), supplierId = String(raw.supplierId || '');
    const totalCost = money(raw.totalCost), date = String(raw.date || '');
    if (!ID_RE.test(id) || RESERVED.has(id) || !supplierIds.has(supplierId) || totalCost == null || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z'))) return null;
    const itemIds = [...new Set((Array.isArray(raw.itemIds) ? raw.itemIds : []).map(String).filter(x => ID_RE.test(x) && !RESERVED.has(x)))];
    return { id, supplierId, date, totalCost, itemIds, notes: cleanText(raw.notes, 1000), createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date(0).toISOString() };
  }
  function normalizeData(raw) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const seenSuppliers = new Set();
    const suppliers = (Array.isArray(source.suppliers) ? source.suppliers : []).map(normalizeSupplier).filter(x => {
      if (!x || seenSuppliers.has(x.id)) return false;
      seenSuppliers.add(x.id); return true;
    });
    const supplierIds = new Set(suppliers.map(x => x.id));
    const seenLots = new Set();
    const lots = (Array.isArray(source.lots) ? source.lots : []).map(x => normalizeLot(x, supplierIds)).filter(x => {
      if (!x || seenLots.has(x.id)) return false;
      seenLots.add(x.id); return true;
    });
    const lotMap = new Map(lots.map(x => [x.id, x]));
    const links = {};
    for (const [itemId, rawLink] of Object.entries(source.links && typeof source.links === 'object' ? source.links : {})) {
      if (!ID_RE.test(itemId) || RESERVED.has(itemId) || !rawLink || !supplierIds.has(String(rawLink.supplierId || ''))) continue;
      const lotId = rawLink.lotId == null || rawLink.lotId === '' ? null : String(rawLink.lotId);
      if (lotId && (!lotMap.has(lotId) || lotMap.get(lotId).supplierId !== rawLink.supplierId || !lotMap.get(lotId).itemIds.includes(itemId))) continue;
      links[itemId] = { supplierId: String(rawLink.supplierId), lotId };
    }
    // Les lots servent aussi de source de rattachement lors d'une restauration ancienne/incomplète.
    for (const lot of lots) for (const itemId of lot.itemIds) {
      if (!links[itemId]) links[itemId] = { supplierId: lot.supplierId, lotId: lot.id };
    }
    return { schemaVersion: 1, suppliers, lots, links };
  }
  function createSupplier(data, id, at = new Date().toISOString()) {
    const supplier = normalizeSupplier({ ...data, id, createdAt: at });
    if (!supplier) throw new Error('Renseigne au minimum un nom de fournisseur valide.');
    return supplier;
  }
  function createLot(data, id, at = new Date().toISOString()) {
    const supplierId = String(data && data.supplierId || '');
    const totalCost = money(data && data.totalCost);
    const date = String(data && data.date || '');
    if (!ID_RE.test(id) || RESERVED.has(id)) throw new Error('Identifiant de lot invalide.');
    if (!supplierId) throw new Error('Choisis un fournisseur.');
    if (totalCost == null) throw new Error('Le montant du lot doit être un montant positif ou nul.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z'))) throw new Error('Date d’achat invalide.');
    const itemIds = [...new Set((Array.isArray(data.itemIds) ? data.itemIds : []).map(String).filter(x => ID_RE.test(x) && !RESERVED.has(x)))];
    if (!itemIds.length) throw new Error('Associe au moins un article au lot.');
    return { id, supplierId, date, totalCost, itemIds, notes: cleanText(data.notes, 1000), createdAt: at };
  }
  function assignItem(data, itemId, supplierId, lotId = null) {
    const normalized = normalizeData(data);
    if (!ID_RE.test(String(itemId)) || RESERVED.has(String(itemId))) throw new Error('Article invalide.');
    if (!normalized.suppliers.some(x => x.id === supplierId)) throw new Error('Fournisseur introuvable.');
    if (lotId) {
      const lot = normalized.lots.find(x => x.id === lotId);
      if (!lot || lot.supplierId !== supplierId) throw new Error('Lot incompatible avec ce fournisseur.');
      if (!lot.itemIds.includes(String(itemId))) throw new Error('Cet article ne figure pas dans le lot sélectionné.');
    }
    normalized.links[String(itemId)] = { supplierId, lotId: lotId || null };
    return normalized;
  }
  function summarize(data, sales, salesApi, purchaseCosts = {}) {
    const d = normalizeData(data), rows = Array.isArray(sales) ? sales : [];
    return d.suppliers.map(supplier => {
      const supplierLots = d.lots.filter(x => x.supplierId === supplier.id);
      const itemIds = new Set(Object.entries(d.links).filter(([, link]) => link.supplierId === supplier.id).map(([id]) => id));
      const spent = round(supplierLots.reduce((sum, lot) => sum + lot.totalCost, 0));
      let profit = 0, knownSales = 0, incompleteSales = 0, soldCount = 0;
      for (const raw of rows) {
        try {
          const sale = salesApi.normalizeSale(raw);
          if (!sale.itemId || !itemIds.has(String(sale.itemId)) || salesApi.isCancelled(sale)) continue;
          soldCount += sale.quantity || 1;
          const purchaseCost = sale.purchaseCost == null ? money(purchaseCosts[String(sale.itemId)]) : sale.purchaseCost;
          const calc = salesApi.calculate(purchaseCost == null ? sale : { ...sale, purchaseCost });
          if (calc.profit == null) incompleteSales++;
          else { profit += calc.profit; knownSales++; }
        } catch (_) {}
      }
      profit = round(profit);
      return { supplier, lotCount: supplierLots.length, itemCount: itemIds.size, spent, profit, roiPercent: spent > 0 && knownSales && incompleteSales === 0 ? round(profit / spent * 100) : null, knownSales, incompleteSales, soldCount };
    }).sort((a, b) => b.profit - a.profit || b.roiPercent - a.roiPercent || a.supplier.name.localeCompare(b.supplier.name, 'fr'));
  }
  function csvCell(value, text = false) {
    let s = String(value == null ? '' : value);
    if (text && /^[\s]*[=+@\-\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function toCsv(data, sales, salesApi, purchaseCosts = {}) {
    const d = normalizeData(data), summary = summarize(d, sales, salesApi, purchaseCosts);
    const rows = [['Type','Fournisseur','Date','Lot','Articles','Dépensé EUR','Bénéfice connu EUR','ROI %','Contact','Email','Téléphone','Notes']];
    for (const stat of summary) {
      rows.push(['Fournisseur',stat.supplier.name,'','','',stat.spent.toFixed(2).replace('.',','),stat.profit.toFixed(2).replace('.',','),stat.roiPercent == null ? '' : stat.roiPercent.toFixed(2).replace('.',','),stat.supplier.contact,stat.supplier.email,stat.supplier.phone,stat.supplier.notes]);
      for (const lot of d.lots.filter(x => x.supplierId === stat.supplier.id)) {
        rows.push(['Lot',stat.supplier.name,lot.date,lot.id,lot.itemIds.join(', '),lot.totalCost.toFixed(2).replace('.',','),'','','','','',lot.notes]);
      }
    }
    return '\uFEFF' + rows.map(row => row.map((v,i)=>csvCell(v,i!==5&&i!==6&&i!==7)).join(';')).join('\r\n');
  }
  const api = { money, normalizeSupplier, normalizeLot, normalizeData, createSupplier, createLot, assignItem, summarize, toCsv };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VPProcurement = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
