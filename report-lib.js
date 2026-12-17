// Rapport mensuel : récapitulatif d'un mois (ventes, dépenses, résultat net, objectifs, annonces).
// Fonctions pures, testées. Rien n'est envoyé : le rapport s'imprime ou s'exporte en CSV par l'utilisateur.
// Mots-clés : monthlyReport, toCsv, prevMonth, monthLabel.
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const Sales = isNode ? require('./sales-lib.js') : root.VPSales;
  const Expenses = isNode ? require('./expenses-lib.js') : root.VPExpenses;
  const Dash = isNode ? require('./dashboard-lib.js') : root.VPDashboard;
  const r2 = (n) => Math.round(n * 100) / 100;
  const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const validMonth = (m) => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
  const monthLabel = (m) => MONTHS[Number(m.slice(5, 7)) - 1] + ' ' + m.slice(0, 4);
  const prevMonth = (m) => { const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)); return mo === 1 ? (y - 1) + '-12' : y + '-' + String(mo - 1).padStart(2, '0'); };

  function monthlyReport({ month, sales = [], expenses = [], goals = {}, items = [], generatedAt = null } = {}) {
    if (!validMonth(month)) throw new Error('Mois invalide : utilise le format AAAA-MM.');
    const bounds = Dash.monthBounds(month);
    const summary = Dash.monthSummary({ sales, goals, expenses, month });
    const previous = Dash.monthSummary({ sales, goals: {}, expenses, month: prevMonth(month) });
    const all = Sales.normalizeCollection(sales).filter((s) => s.soldAt >= bounds.from && s.soldAt <= bounds.to);
    const cancelled = all.filter((s) => Sales.isCancelled(s));
    const rows = all.filter((s) => !Sales.isCancelled(s)).map((s) => {
      const c = Sales.calculate(s);
      return { id: s.id, soldAt: s.soldAt, title: s.title, category: s.category || '', revenue: c.revenue, profit: c.complete ? c.profit : null, financialStatus: s.financialStatus };
    }).sort((a, b) => (a.soldAt < b.soldAt ? -1 : a.soldAt > b.soldAt ? 1 : 0));
    const fin = Sales.financialSummary(sales, bounds);
    const exp = Expenses.summarize(expenses, bounds);
    const best = rows.filter((r) => r.profit != null).sort((a, b) => b.profit - a.profit).slice(0, 3);
    const list = Array.isArray(items) ? items : [];
    const online = list.filter((it) => it && it.status === 'online');
    return {
      month, label: monthLabel(month), from: bounds.from, to: bounds.to, generatedAt,
      summary, previous: { label: monthLabel(prevMonth(month)), salesCount: previous.salesCount, revenue: previous.revenue, knownProfit: previous.knownProfit, net: previous.net },
      sales: rows, cancelledCount: cancelled.length,
      collected: fin.collectedAmount == null ? 0 : fin.collectedAmount, pendingCount: fin.pendingCount || 0, refundedAmount: fin.refundedAmount || 0, refundPendingCount: fin.refundPendingCount || 0,
      expenses: { total: exp.total, operating: exp.operating, stockPurchases: exp.stockPurchases, count: exp.count, byCategory: exp.byCategory },
      best,
      listings: { online: online.length, value: r2(online.reduce((a, it) => a + (Number.isFinite(it.price) ? it.price : 0), 0)), sold: list.filter((it) => it && it.status === 'sold').length },
    };
  }

  // CSV : une ligne par chiffre, puis le détail des ventes. Formules neutralisées, montants avec virgule.
  function cell(v, numeric) {
    if (v == null) return '""';
    let text = typeof v === 'number' ? (numeric ? v.toFixed(2).replace('.', ',') : String(v)) : String(v);
    if (!numeric && /^(\s*[=+@-]|[\t\r])/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }
  function toCsv(r) {
    const lines = [['Rubrique', 'Libellé', 'Valeur']];
    const add = (sec, label, v, numeric = true) => lines.push([sec, label, v == null ? null : v, numeric]);
    const s = r.summary;
    add('Ventes', 'Nombre de ventes', s.salesCount, false);
    add('Ventes', 'Encaissé, versements reçus (EUR)', r.collected);
    add('Ventes', 'Bénéfice des ventes connu (EUR)', s.knownProfit);
    add('Ventes', 'Ventes au bénéfice inconnu', s.incompleteProfitCount, false);
    add('Ventes', 'Versements en attente', r.pendingCount, false);
    add('Ventes', 'Remboursements effectués (EUR)', r.refundedAmount);
    add('Ventes', 'Ventes annulées (exclues)', r.cancelledCount, false);
    add('Dépenses', 'Total (EUR)', r.expenses.total);
    add('Dépenses', 'Fonctionnement (EUR)', r.expenses.operating);
    add('Dépenses', 'Achats de stock (EUR)', r.expenses.stockPurchases);
    for (const c of r.expenses.byCategory || []) add('Dépenses', c.label + ' (EUR)', c.total);
    add('Résultat', 'Résultat net (EUR)', s.net);
    for (const [k, label] of [['salesCount', 'ventes'], ['revenue', 'chiffre d’affaires'], ['profit', 'bénéfice']]) {
      if (s.goals && s.goals[k] != null) add('Objectifs', 'Objectif ' + label, s.goals[k], k !== 'salesCount');
    }
    add('Annonces', 'En ligne à la date du rapport', r.listings.online, false);
    add('Annonces', 'Valeur en ligne (EUR)', r.listings.value);
    const head = lines.map(([a, b, c, n], i) => [cell(a), cell(b), i === 0 ? cell(c) : cell(c, n)].join(';'));
    const detail = [['Date', 'Article', 'Catégorie', 'Encaissé (EUR)', 'Bénéfice (EUR)'].map((x) => cell(x)).join(';'),
      ...r.sales.map((x) => [cell(x.soldAt), cell(x.title), cell(x.category), cell(x.revenue, true), cell(x.profit, true)].join(';'))];
    return '\uFEFF' + [cell('Rapport ' + r.label), '', ...head, '', ...detail].join('\r\n');
  }

  const api = { monthlyReport, toCsv, prevMonth, monthLabel, validMonth };
  if (isNode) module.exports = api;
  else root.VPReport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);