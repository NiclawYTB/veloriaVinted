// Tableau de bord (onglet Accueil) : fonctions pures, testées sous Node.
// Il ne fait que regrouper des chiffres déjà calculés ailleurs (ventes, dépenses, liste de contrôle).
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const Sales = isNode ? require('./sales-lib.js') : root.VPSales;
  const Shipping = isNode ? require('./shipping-lib.js') : root.VPShipping; // absent de report.html : utilisé par todo() seulement
  const Expenses = isNode ? require('./expenses-lib.js') : root.VPExpenses;
  const Checklist = isNode ? require('./checklist-lib.js') : root.VPChecklist;

  const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

  function monthBounds(month) {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: month + '-01', to: month + '-' + String(last).padStart(2, '0') };
  }

  // Chiffres du mois : ventes, chiffre d'affaires encaissé, bénéfice connu, dépenses, résultat net, objectifs.
  function monthSummary({ sales = [], goals = {}, expenses = [], month }) {
    let p;
    try { p = Sales.monthlyProgress(sales, goals || {}, month); }
    catch (_) { p = Sales.monthlyProgress(sales, {}, month); }
    const exp = Expenses.summarize(expenses, monthBounds(month));
    return {
      month,
      salesCount: p.salesCount,
      revenue: p.unknownReceiptCount ? null : p.revenue,
      knownProfit: p.completeProfitCount ? p.knownProfit : null,
      incompleteProfitCount: p.incompleteProfitCount,
      expenses: exp.total,
      operatingExpenses: exp.operating,
      net: p.completeProfitCount || exp.count ? round(p.knownProfit - exp.operating) : null,
      goals: p.goals,
      progress: p.progress,
    };
  }

  // Liste « À faire » : chaque ligne dit combien, quoi, et où aller pour le traiter.
  function todo({ items = [], staleIds = [], costs = {}, stock = {}, manual = {}, sales = [], crossSold = 0, repricing = 0 }) {
    const list = Array.isArray(items) ? items : [];
    const online = list.filter((it) => it.status === 'online');
    const has = (o, id) => Object.prototype.hasOwnProperty.call(o || {}, id) && o[id] != null;
    const checklist = Checklist.summarize(list, { costs, stock, manual });
    let incompleteSales = 0, pendingPayments = 0;
    for (const s of Sales.normalizeCollection(sales)) { if (!Sales.calculate(s).complete) incompleteSales++; if ((s.financialStatus === 'concluded' || s.financialStatus === 'pending') && !(s.lifecycle && s.lifecycle.status === 'annulation')) pendingPayments++; }
    const rows = [
      { key: 'reserved', count: list.filter((it) => it.status === 'reserved').length, label: ['annonce réservée : pense à préparer l’envoi', 'annonces réservées : pense à préparer les envois'], go: { tab: 'listings', status: 'reserved' } },
      // Vendue sur un site, encore en vente sur l'autre (compté par lbc-lib.js).
      { key: 'crossSold', count: crossSold, label: ['annonce vendue encore en ligne sur l’autre site : à retirer', 'annonces vendues encore en ligne sur l’autre site : à retirer'], go: { tab: 'lbc' } },
      { key: 'toShip', count: Shipping.toShipCount(sales), label: ['colis à expédier', 'colis à expédier'], go: { tab: 'sales' } },
      { key: 'stale', count: staleIds.length, label: ['annonce endormie à relancer', 'annonces endormies à relancer'], go: { tab: 'listings', status: 'stale' } },
      // Compté par repricing-lib.js : en ligne sans vente depuis le délai choisi.
      { key: 'repricing', count: repricing, label: ['annonce dont le prix est à revoir', 'annonces dont le prix est à revoir'], go: { tab: 'pricing', anchor: 'repricing-app' } },
      { key: 'drafts', count: list.filter((it) => it.status === 'draft').length, label: ['brouillon à publier sur Vinted', 'brouillons à publier sur Vinted'], go: { tab: 'listings', status: 'draft' } },
      { key: 'checklist', count: checklist.incomplete, label: ['fiche à compléter (photos, prix d’achat, défauts…)', 'fiches à compléter (photos, prix d’achat, défauts…)'], go: { tab: 'listings', status: 'all', manage: true } },
      { key: 'noCost', count: online.filter((it) => !has(costs, String(it.id))).length, label: ['annonce en ligne sans prix d’achat', 'annonces en ligne sans prix d’achat'], go: { tab: 'listings', status: 'online', manage: true } },
      { key: 'noStock', count: online.filter((it) => stock && stock[it.id] && Number(stock[it.id].quantity) === 0).length, label: ['annonce en ligne avec un stock noté à 0', 'annonces en ligne avec un stock noté à 0'], go: { tab: 'listings', status: 'online', manage: true } },
      { key: 'pendingPayments', count: pendingPayments, label: ['vente en attente de versement', 'ventes en attente de versement'], go: { tab: 'sales' } },
      { key: 'incompleteSales', count: incompleteSales, label: ['vente sans tous les coûts : bénéfice inconnu', 'ventes sans tous les coûts : bénéfice inconnu'], go: { tab: 'sales' } },
    ];
    // Singulier ou pluriel selon le nombre.
    return rows.filter((r) => r.count > 0).map((r) => ({ ...r, label: r.label[r.count > 1 ? 1 : 0] }));
  }

  // Historique des totaux observés : uniquement les snapshots réellement enregistrés.
  function snapshotHistory(snaps, limit = 45) {
    return (Array.isArray(snaps) ? snaps : [])
      .filter((s) => s && Number.isFinite(s.at) && s.totals &&
        Number.isFinite(s.totals.views) && Number.isFinite(s.totals.favourites))
      .sort((a, b) => a.at - b.at)
      .slice(-Math.max(1, Math.min(45, Number(limit) || 45)))
      .map((s) => ({
        at: s.at,
        day: new Date(s.at).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }),
        views: s.totals.views,
        favourites: s.totals.favourites,
      }));
  }

  // « Mon activité » (Accueil) : le panel de base ne montre que l'essentiel Vinted (annonces, analyse,
  // ventes, prix). Le reste relève d'une activité de revente déclarée et s'active par une case.
  // Stocké dans vp_modules (jamais dans vp_ui, que l'onglet Annonces réécrit).
  const MODULES = [
    { key: 'pro', label: 'Je suis en micro-entreprise', hint: 'onglet Dépenses et résultat net après dépenses', tabs: ['expenses'] },
    { key: 'procurement', label: 'J’achète auprès de fournisseurs', hint: 'onglet Approvisionnement : fournisseurs et lots', tabs: ['procurement'] },
    { key: 'customers', label: 'Je suis mes acheteurs', hint: 'onglet Acheteurs : fiches et notes privées', tabs: ['customers'] },
    { key: 'operations', label: 'Centre de contrôle', hint: 'onglet Opérations : tâches et alertes', tabs: ['operations'] },
  ];
  const filled = (v) => Array.isArray(v) && v.length > 0;
  // Un module jamais réglé reste visible s'il contient déjà des données : rien ne disparaît sans prévenir.
  function modules(saved, data = {}) {
    const s = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    const has = {
      pro: filled(data.vp_expenses),
      procurement: !!data.vp_procurement && (filled(data.vp_procurement.suppliers) || filled(data.vp_procurement.lots)),
      customers: !!data.vp_customer_crm && filled(data.vp_customer_crm.customers),
      operations: !!data.vp_ops_state && filled(data.vp_ops_state.tasks),
    };
    const out = {};
    for (const m of MODULES) out[m.key] = typeof s[m.key] === 'boolean' ? s[m.key] : has[m.key];
    return out;
  }
  const MODULE_KEYS = ['vp_modules', 'vp_expenses', 'vp_procurement', 'vp_customer_crm', 'vp_ops_state'];
  function hiddenTabs(mods) {
    return MODULES.filter((m) => !(mods && mods[m.key])).flatMap((m) => m.tabs);
  }

  const api = { monthBounds, monthSummary, todo, snapshotHistory, MODULES, MODULE_KEYS, modules, hiddenTabs };
  if (isNode) module.exports = api;
  else root.VPDashboard = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
