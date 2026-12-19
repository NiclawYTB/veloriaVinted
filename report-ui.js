// Page « Rapport mensuel » : lit les données locales, affiche le mois choisi, impression et export CSV.
(() => {
  const R = self.VPReport;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => (Number.isFinite(n) ? n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }) : '—');
  const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  let report = null;
  let pro = false; // « Je suis en micro-entreprise » (Accueil) : dépenses et résultat net

  const tile = (v, label, cls = '') => '<div class="report-tile ' + cls + '"><b>' + esc(v) + '</b><span>' + esc(label) + '</span></div>';
  const diff = (a, b, isMoney) => (a == null || b == null ? '' : ' <small>(' + (a - b >= 0 ? '+' : '−') + (isMoney ? money(Math.abs(a - b)) : Math.abs(a - b)) + ' vs ' + esc(report.previous.label) + ')</small>');

  function render() {
    const r = report, s = r.summary, p = r.previous;
    const goalRows = [['salesCount', 'Ventes', false], ['revenue', 'Chiffre d’affaires', true], ['profit', 'Bénéfice', true]]
      .filter(([k]) => s.goals && s.goals[k] != null)
      .map(([k, label, m]) => '<li>' + esc(label) + ' : ' + (m ? money(s.goals[k]) : s.goals[k]) + ' visés · ' + (s.progress[k] == null ? '—' : Math.round(s.progress[k]) + ' %') + '</li>').join('');
    $('#report-body').innerHTML =
      '<h1>Rapport de ' + esc(r.label) + '</h1>' +
      '<p class="report-note">Du ' + esc(r.from) + ' au ' + esc(r.to) + ' · d’après les ventes et dépenses que tu as notées dans l’extension. Ce n’est pas un document comptable.</p>' +
      '<section><h2>Ventes</h2><div class="report-tiles">' +
        tile(s.salesCount, 'Ventes') + tile(money(r.collected), 'Encaissé (versements reçus)') +
        tile(money(s.knownProfit), 'Bénéfice des ventes connu') + (pro ? tile(money(s.net), 'Résultat net après dépenses', s.net != null && s.net < 0 ? 'neg' : '') : '') + '</div>' +
        '<p class="report-note">Ventes' + diff(s.salesCount, p.salesCount, false) + ' · bénéfice' + diff(s.knownProfit, p.knownProfit, true) + (pro ? ' · résultat net' + diff(s.net, p.net, true) : '') + '</p>' +
        '<ul class="report-list">' +
          (s.incompleteProfitCount ? '<li>' + s.incompleteProfitCount + ' vente(s) sans tous les coûts : bénéfice inconnu, non compté.</li>' : '') +
          (r.pendingCount ? '<li>' + r.pendingCount + ' versement(s) encore en attente.</li>' : '') +
          (r.refundedAmount ? '<li>Remboursements effectués : ' + money(r.refundedAmount) + '.</li>' : '') +
          (r.cancelledCount ? '<li>' + r.cancelledCount + ' vente(s) annulée(s), exclue(s) des chiffres.</li>' : '') +
        '</ul></section>' +
      (!pro ? '' : '<section><h2>Dépenses</h2><div class="report-tiles">' + tile(money(r.expenses.total), 'Total') + tile(money(r.expenses.operating), 'Fonctionnement') + tile(money(r.expenses.stockPurchases), 'Achats de stock') + '</div>') +
        (r.expenses.byCategory.length ? '<table class="report-table"><tbody>' + r.expenses.byCategory.map((c) => '<tr><td>' + esc(c.label) + '</td><td>' + money(c.total) + '</td></tr>').join('') + '</tbody></table>' : '<p class="report-note">Aucune dépense notée ce mois-ci.</p>') + '</section>' +
      (goalRows ? '<section><h2>Objectifs</h2><ul class="report-list">' + goalRows + '</ul></section>' : '') +
      (r.best.length ? '<section><h2>Meilleures ventes</h2><ol class="report-list">' + r.best.map((b) => '<li>' + esc(b.title) + ' · ' + money(b.profit) + ' de bénéfice</li>').join('') + '</ol></section>' : '') +
      '<section><h2>Détail des ventes</h2>' + (r.sales.length ? '<table class="report-table"><thead><tr><th>Date</th><th>Article</th><th>Encaissé</th><th>Bénéfice</th></tr></thead><tbody>' +
        r.sales.map((x) => '<tr><td>' + esc(x.soldAt) + '</td><td>' + esc(x.title) + '</td><td>' + money(x.revenue) + '</td><td>' + money(x.profit) + '</td></tr>').join('') + '</tbody></table>' : '<p class="report-note">Aucune vente notée ce mois-ci.</p>') + '</section>' +
      '<section><h2>Annonces aujourd’hui</h2><p>' + r.listings.online + ' en ligne, pour ' + money(r.listings.value) + ' de prix affichés (dernière lecture du panel).</p></section>';
  }

  async function load() {
    const month = $('#report-month').value || thisMonth();
    const d = await chrome.storage.local.get(['vp_sales', 'vp_expenses', 'vp_sales_goals', 'vp_cache', 'vp_ui', ...self.VPDashboard.MODULE_KEYS]);
    pro = self.VPDashboard.modules(d.vp_modules, d).pro;
    document.body.classList.toggle('dark', !!(d.vp_ui && d.vp_ui.theme === 'dark'));
    report = R.monthlyReport({ month, sales: d.vp_sales || [], expenses: d.vp_expenses || [], goals: d.vp_sales_goals || {}, items: d.vp_cache && Array.isArray(d.vp_cache.items) ? d.vp_cache.items : [], generatedAt: new Date().toISOString() });
    document.title = 'Rapport ' + report.label;
    render();
  }

  const param = new URLSearchParams(location.search).get('month');
  $('#report-month').value = R.validMonth(param) ? param : thisMonth();
  $('#report-month').addEventListener('change', load);
  $('#report-print').addEventListener('click', () => window.print());
  $('#report-csv').addEventListener('click', () => {
    if (!report) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([R.toCsv(report)], { type: 'text/csv;charset=utf-8' }));
    a.download = 'rapport-' + report.month + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  load();
})();