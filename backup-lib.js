// Sauvegarde complète des données locales du panel : fonctions pures, testées sous Node.
// Aucune donnée Vinted récupérable (vp_cache), aucun cookie, jeton ni état de republication n'est exporté.
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const Inv = isNode ? require('./inventory-lib.js') : root.VPInventory;
  const Stock = isNode ? require('./stock-lib.js') : root.VPStock;
  const StockMoves = isNode ? require('./stock-movements-lib.js') : root.VPStockMoves;
  const Sales = isNode ? require('./sales-lib.js') : root.VPSales;
  const CustomerCRM = isNode ? require('./customer-crm-lib.js') : root.VPCustomerCRM;
  const Expenses = isNode ? require('./expenses-lib.js') : root.VPExpenses;
  const Checklist = isNode ? require('./checklist-lib.js') : root.VPChecklist;
  const ListingTags = isNode ? require('./listing-tags-lib.js') : root.VPListingTags;
  const Ai = isNode ? require('./ai-lib.js') : root.VPAi;
  const Home = isNode ? require('./home-lib.js') : root.VPHome;
  const Lbc = isNode ? require('./lbc-lib.js') : root.VPLbc;
  const Sourcing = isNode ? require('./sourcing-lib.js') : root.VPSourcing;
  const Repricing = isNode ? require('./repricing-lib.js') : root.VPRepricing;
  const Replies = isNode ? require('./replies-lib.js') : root.VPReplies;
  const Money = isNode ? require('./money-lib.js') : root.VPMoney;
  const Operations = isNode ? require('./operations-lib.js') : root.VPOperations;

  const APP = 'veloria-vinted';
  const KIND = 'full';
  const SCHEMA_VERSION = 1;
  const MAX_BYTES = 10 * 1024 * 1024;
  const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
  const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

  const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const validId = (id) => ID_RE.test(id) && !RESERVED.has(id);

  // ---- Ventes illisibles gardées telles quelles : l'onglet Ventes ne les efface jamais, la sauvegarde non plus.
  // Un fichier importé n'est pas fiable : taille et profondeur bornées, clés dangereuses refusées. Ces entrées ne sont
  // jamais affichées sans esc().
  const MAX_ENTRY = 256 * 1024, MAX_DEPTH = 8, MAX_KEPT = 1000;
  function safeRaw(value, max = MAX_ENTRY) {
    const stack = [[value, 0]]; let size = 0;
    while (stack.length) {
      const [v, depth] = stack.pop();
      size += 8 + (typeof v === 'string' ? v.length : 0);
      if (size > max || depth > MAX_DEPTH) return false;
      if (v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) continue;
      if (typeof v !== 'object') return false;
      for (const k of Object.keys(v)) {
        if (RESERVED.has(k)) return false;
        size += k.length; stack.push([v[k], depth + 1]);
      }
    }
    return true;
  }
  // Liste : les entrées lisibles nettoyées, puis les illisibles (readable(raw) faux) telles quelles.
  function keepRows(value, cleaned, readable) {
    const kept = value.filter((raw) => raw != null && !readable(raw) && safeRaw(raw)).slice(0, MAX_KEPT);
    return { value: [...cleaned, ...kept], kept: kept.length, skipped: value.length - cleaned.length - kept.length };
  }

  function cleanCosts(value) {
    const out = {}; let skipped = 0;
    if (!isPlainObject(value)) return { value: out, skipped: 0, invalid: value != null };
    for (const [id, raw] of Object.entries(value)) {
      if (raw == null || raw === '') continue; // coût effacé, pas illisible
      const cost = Inv.normalizeCost(raw);
      if (!validId(id) || cost == null) { skipped++; continue; }
      out[id] = cost;
    }
    return { value: out, skipped };
  }

  function cleanStock(value) {
    const out = {}; let skipped = 0;
    if (!isPlainObject(value)) return { value: out, skipped: 0, invalid: value != null };
    for (const [id, raw] of Object.entries(value)) {
      const record = validId(id) ? Stock.normalizeRecord(raw, id) : null;
      if (!record) { skipped++; continue; }
      out[id] = record;
    }
    return { value: out, skipped };
  }

  function cleanStockMoves(value) {
    if (!Array.isArray(value)) return { value: [], skipped: 0, invalid: value != null };
    const out = StockMoves.normalizeCollection(value);
    return { value: out, skipped: value.length - out.length };
  }

  function cleanSales(value) {
    if (!Array.isArray(value)) return { value: [], skipped: 0, invalid: value != null };
    return keepRows(value, Sales.normalizeCollection(value), (raw) => { if (typeof raw !== 'object') return true; try { Sales.normalizeSale(raw); return true; } catch (_) { return false; } });
  }

  function cleanCustomerCRM(value) {
    if (!isPlainObject(value)) return { value: { schemaVersion: 1, customers: [], saleLinks: {}, interactions: [] }, skipped: 0, invalid: value != null };
    const cleaned = CustomerCRM.normalizeState(value);
    const before = (Array.isArray(value.customers) ? value.customers.length : 0) + (Array.isArray(value.interactions) ? value.interactions.length : 0) + (isPlainObject(value.saleLinks) ? Object.keys(value.saleLinks).length : 0);
    const after = cleaned.customers.length + cleaned.interactions.length + Object.keys(cleaned.saleLinks).length;
    return { value: cleaned, skipped: Math.max(0, before - after) };
  }

  function cleanExpenses(value) {
    if (!Array.isArray(value)) return { value: [], skipped: 0, invalid: value != null };
    const out = Expenses.normalizeCollection(value);
    return { value: out, skipped: value.length - out.length };
  }

  function cleanGoals(value) {
    try { return { value: Sales.normalizeGoals(value || {}), skipped: 0 }; }
    catch (_) { return { value: { salesCount: null, revenue: null, profit: null }, skipped: 1 }; }
  }

  const PRICING_FIELDS = ['cost', 'fixedFees', 'feePercent', 'marginPercent', 'discountPercent', 'minimumPrice', 'askingPrice', 'offerPrice', 'counterPrice'];
  function cleanPricingSettings(value) {
    const out = {}; let skipped = 0;
    if (!isPlainObject(value)) return { value: out, skipped: 0, invalid: value != null };
    for (const key of PRICING_FIELDS) {
      if (value[key] == null) continue;
      if (typeof value[key] === 'string' || typeof value[key] === 'number') out[key] = String(value[key]).slice(0, 32);
      else skipped++;
    }
    return { value: out, skipped };
  }

  function cleanPricingHistory(value) {
    if (!Array.isArray(value)) return { value: [], skipped: 0, invalid: value != null };
    const out = [];
    for (const raw of value.slice(0, 50)) {
      if (!isPlainObject(raw)) continue;
      const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
      out.push({
        at: typeof raw.at === 'string' ? raw.at.slice(0, 40) : null,
        itemId: raw.itemId == null ? null : String(raw.itemId).slice(0, 128),
        title: String(raw.title || 'Estimation manuelle').slice(0, 160),
        cost: num(raw.cost), recommendedPrice: num(raw.recommendedPrice), minimumPrice: num(raw.minimumPrice),
        potentialProfit: num(raw.potentialProfit), marginPercent: num(raw.marginPercent), discountPercent: num(raw.discountPercent),
        askingPrice: num(raw.askingPrice), offerPrice: num(raw.offerPrice), counterPrice: num(raw.counterPrice),
        scenarios: Array.isArray(raw.scenarios) ? raw.scenarios.slice(0, 8).filter((s) => isPlainObject(s)).map((s) => ({
          label: String(s.label || '').slice(0, 40), price: num(s.price), profit: num(s.profit),
          targetProfit: num(s.targetProfit), gapToTarget: num(s.gapToTarget),
          margin: num(s.margin), roi: num(s.roi), belowFloor: s.belowFloor === true,
        })) : [],
      });
    }
    return { value: out, skipped: value.length - out.length };
  }

  const UI_FIELDS = {
    status: (v) => typeof v === 'string' && /^[a-z]{1,20}$/.test(v),
    sort: (v) => typeof v === 'string' && /^[a-z-]{1,20}$/.test(v),
    view: (v) => v === 'grid' || v === 'list',
    theme: (v) => v === 'dark' || v === 'light',
    manage: (v) => typeof v === 'boolean',
    staleDays: (v) => Number.isInteger(v) && v >= 1 && v <= 365,
    dashboardWidgets: (v) => isPlainObject(v) && Object.keys(v).every((k) => ['month', 'todo', 'history'].includes(k) && typeof v[k] === 'boolean'),
  };
  function cleanUi(value) {
    const out = {}; let skipped = 0;
    if (!isPlainObject(value)) return { value: out, skipped: 0, invalid: value != null };
    for (const [key, ok] of Object.entries(UI_FIELDS)) {
      if (value[key] === undefined) continue;
      if (ok(value[key])) out[key] = value[key]; else skipped++;
    }
    return { value: out, skipped };
  }

  function cleanReminderSettings(value) {
    if (!isPlainObject(value)) return { value: { enabled: false, time: '18:00' }, skipped: 0, invalid: value != null };
    const out = { enabled: value.enabled === true, time: '18:00' };
    let skipped = 0;
    if (typeof value.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.time)) out.time = value.time;
    else if (value.time !== undefined) skipped++;
    if (value.enabled !== undefined && typeof value.enabled !== 'boolean') skipped++;
    return { value: out, skipped };
  }

  function cleanSeen(value) {
    const out = {}; let skipped = 0;
    if (!isPlainObject(value)) return { value: out, skipped: 0, invalid: value != null };
    for (const [id, at] of Object.entries(value)) {
      if (!validId(id) || typeof at !== 'number' || !Number.isFinite(at) || at < 0) { skipped++; continue; }
      out[id] = at;
    }
    return { value: out, skipped };
  }

  function cleanSnaps(value) {
    if (!Array.isArray(value)) return { value: [], skipped: 0, invalid: value != null };
    const numberMap = (m) => {
      const out = {};
      if (isPlainObject(m)) for (const [k, v] of Object.entries(m)) if (!RESERVED.has(k) && typeof v === 'number' && Number.isFinite(v)) out[k] = v;
      return out;
    };
    const out = value.filter((s) => isPlainObject(s) && typeof s.at === 'number' && Number.isFinite(s.at)).slice(-60)
      .map((s) => ({ at: s.at, day: typeof s.day === 'number' ? s.day : null, views: numberMap(s.views), favourites: numberMap(s.favourites), totals: numberMap(s.totals) }));
    return { value: out, skipped: value.length - out.length };
  }

  function cleanListingCategories(value) {
    const allowed = new Set(['Vêtements', 'Chaussures', 'Accessoires', 'Jeux vidéo', 'Électronique', 'Maison', 'Autre']);
    const out = {}; let skipped = 0;
    if (!isPlainObject(value)) return { value: out, skipped: 0, invalid: value != null };
    for (const [id, category] of Object.entries(value)) {
      if (!validId(id) || typeof category !== 'string' || !allowed.has(category)) { skipped++; continue; }
      out[id] = category;
    }
    return { value: out, skipped };
  }

  // Ordre d'affichage de l'aperçu. Chaque section : clé de stockage, libellé, nettoyage.
  function cleanProcurement(value) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const suppliers = Array.isArray(source.suppliers) ? source.suppliers.filter(x => x && typeof x === 'object' && !Array.isArray(x)).slice(0, 10000) : [];
    const lots = Array.isArray(source.lots) ? source.lots.filter(x => x && typeof x === 'object' && !Array.isArray(x)).slice(0, 50000) : [];
    const links = source.links && typeof source.links === 'object' && !Array.isArray(source.links) ? source.links : {};
    return { value: { schemaVersion: 1, suppliers, lots, links }, warnings: [] };
  }

  const SECTIONS = [
    { key: 'vp_ops_state', label: 'Centre de contrôle (tâches et historique)', clean: (v) => ({ value: Operations.normalizeState(v), skipped: 0 }) },
    { key: 'vp_purchase_costs', label: 'Prix d’achat', clean: cleanCosts },
    { key: 'vp_stock_records', label: 'Stock (SKU, quantités, emplacements)', clean: cleanStock },
    { key: 'vp_stock_moves', label: 'Journal des mouvements de stock', clean: cleanStockMoves },
    { key: 'vp_procurement', label: 'Fournisseurs et approvisionnements', clean: cleanProcurement },
    { key: 'vp_sales', label: 'Ventes enregistrées', clean: cleanSales },
    { key: 'vp_customer_crm', label: 'CRM acheteurs et historique commercial', clean: cleanCustomerCRM },
    { key: 'vp_sales_goals', label: 'Objectifs mensuels', clean: cleanGoals },
    { key: 'vp_expenses', label: 'Dépenses', clean: cleanExpenses },
    { key: 'vp_checklist', label: 'Listes de contrôle des annonces', clean: (v) => Checklist.normalizeManual(v) },
    { key: 'vp_listing_tags', label: 'Étiquettes privées des annonces', clean: (v) => ListingTags.clean(v) },
    { key: 'vp_pricing_settings', label: 'Réglages de l’assistant de prix', clean: cleanPricingSettings },
    { key: 'vp_pricing_history', label: 'Historique des estimations de prix', clean: cleanPricingHistory },
    { key: 'vp_sourcing', label: 'Avant d’acheter (objectif et trouvailles)', clean: (v) => Sourcing.clean(v) },
    { key: 'vp_repricing', label: 'Prix à revoir (règles, planchers, mises de côté)', clean: (v) => Repricing.cleanState(v) },
    { key: 'vp_price_log', label: 'Historique des prix observés', clean: (v) => Repricing.cleanLog(v) },
    { key: 'vp_ui', label: 'Préférences d’affichage', clean: cleanUi },
    { key: 'vp_home', label: 'Accueil (lignes et tuiles masquées)', clean: (v) => Home.clean(v) },
    { key: 'lbc_ads', label: 'Annonces suivies sur Leboncoin', clean: (v) => Lbc.cleanAds(v) },
    { key: 'lbc_settings', label: 'Réglages Leboncoin', clean: (v) => (isPlainObject(v) ? { value: Lbc.normalizeSettings(v), skipped: 0 } : { value: {}, skipped: 0, invalid: v != null }) },
    { key: 'vp_replies', label: 'Modèles de messages (modifiés, créés, réglages)', clean: (v) => Replies.clean(v) },
    { key: 'vp_offers', label: 'Journal des offres', clean: (v) => Replies.cleanOffers(v) },
    { key: 'vp_money', label: 'Période du bloc Argent', clean: (v) => Money.clean(v) },
    { key: 'vp_modules', label: 'Mon activité (modules affichés)', clean: (v) => { const out = {}; let skipped = 0; if (!isPlainObject(v)) return { value: out, skipped: 0, invalid: v != null }; for (const k of ['pro', 'procurement', 'customers', 'operations']) { if (v[k] === undefined) continue; if (typeof v[k] === 'boolean') out[k] = v[k]; else skipped++; } return { value: out, skipped }; } },
    { key: 'vp_reminder_settings', label: 'Rappels quotidiens', clean: cleanReminderSettings },
    { key: 'vp_seen', label: 'Dates de première observation des annonces', clean: cleanSeen },
    { key: 'vp_snaps', label: 'Historique des vues et favoris', clean: cleanSnaps },
    { key: 'vp_listing_categories', label: 'Catégories privées des annonces', clean: cleanListingCategories },
    { key: 'vp_ai_suggestions', label: 'Suggestions de l’IA', clean: (v) => Ai.clean(v) },
  ];
  const KEYS = SECTIONS.map((s) => s.key);

  function count(value) {
    if (Array.isArray(value)) return value.length;
    if (isPlainObject(value)) return Object.values(value).filter((v) => v != null).length;
    return 0;
  }

  function createFullBackup(stored, { exportedAt = new Date().toISOString(), extensionVersion = '' } = {}) {
    const data = {};
    for (const s of SECTIONS) {
      if (stored == null || stored[s.key] === undefined) continue;
      const cleaned = s.clean(stored[s.key]);
      if (!cleaned.invalid) data[s.key] = cleaned.value; // illisible en entier : dite par exportNotes, jamais exportée vide
    }
    return JSON.stringify({ app: APP, kind: KIND, schemaVersion: SCHEMA_VERSION, exportedAt, extensionVersion: String(extensionVersion).slice(0, 20), data }, null, 2);
  }

  // Ce que la sauvegarde ne contient pas normalement, à dire au moment de l'export : gardé tel quel, ou laissé de côté.
  function exportNotes(stored) {
    const rows = SECTIONS.filter((s) => stored && stored[s.key] != null).map((s) => { const c = s.clean(stored[s.key]); return { label: s.label, kept: c.kept || 0, skipped: c.skipped || 0, invalid: !!c.invalid }; });
    return { kept: rows.filter((r) => r.kept), lost: rows.filter((r) => r.invalid || r.skipped > 0) };
  }

  function parseFullBackup(text) {
    if (typeof text !== 'string' || text.length > MAX_BYTES) throw new Error('Fichier invalide ou trop volumineux (10 Mo maximum).');
    let payload;
    try { payload = JSON.parse(text); } catch (_) { throw new Error('Le fichier ne contient pas un JSON valide.'); }
    if (!isPlainObject(payload) || payload.app !== APP) throw new Error('Ce fichier n’est pas une sauvegarde Veloria.');
    // Ancienne sauvegarde « prix d'achat seulement » (PR #2) : acceptée, convertie.
    if (payload.kind === undefined && payload.schemaVersion === 1 && isPlainObject(payload.costs)) {
      payload = { app: APP, kind: KIND, schemaVersion: 1, exportedAt: payload.exportedAt, data: { vp_purchase_costs: payload.costs } };
    }
    if (payload.kind !== KIND) throw new Error('Ce fichier n’est pas une sauvegarde Veloria compatible.');
    if (typeof payload.schemaVersion !== 'number' || payload.schemaVersion > SCHEMA_VERSION) {
      throw new Error('Cette sauvegarde vient d’une version plus récente de l’extension : mets l’extension à jour avant de l’importer.');
    }
    if (payload.schemaVersion !== SCHEMA_VERSION || !isPlainObject(payload.data)) throw new Error('Ce fichier n’est pas une sauvegarde Veloria compatible.');
    const data = {}; const sections = [];
    for (const s of SECTIONS) {
      if (payload.data[s.key] === undefined) continue;
      const cleaned = s.clean(payload.data[s.key]);
      if (cleaned.invalid) throw new Error('Section illisible dans la sauvegarde : ' + s.label + '.');
      data[s.key] = cleaned.value;
      sections.push({ key: s.key, label: s.label, count: count(cleaned.value), skipped: cleaned.skipped, kept: cleaned.kept || 0 });
    }
    if (!sections.length) throw new Error('Cette sauvegarde ne contient aucune donnée à importer.');
    const ignored = Object.keys(payload.data).filter((k) => !KEYS.includes(k));
    return { data, sections, ignored, exportedAt: typeof payload.exportedAt === 'string' ? payload.exportedAt : null };
  }

  // Aperçu avant import : ce qui sera remplacé, section par section.
  function compare(current, incoming) {
    return SECTIONS.filter((s) => incoming && incoming[s.key] !== undefined).map((s) => {
      const before = current ? current[s.key] : undefined;
      return {
        key: s.key, label: s.label,
        currentCount: count(before), incomingCount: count(incoming[s.key]),
        changed: JSON.stringify(before === undefined ? null : before) !== JSON.stringify(incoming[s.key]),
      };
    });
  }

  // Point de restauration : les valeurs actuelles des sections remplacées (null = absente avant).
  function restorePoint(current, keys, at = new Date().toISOString()) {
    const data = {};
    for (const key of keys) if (KEYS.includes(key)) data[key] = current && current[key] !== undefined ? current[key] : null;
    return { at, data };
  }

  const api = { SCHEMA_VERSION, KEYS, SECTIONS, count, safeRaw, createFullBackup, exportNotes, parseFullBackup, compare, restorePoint };
  if (isNode) module.exports = api;
  else root.VPBackup = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
