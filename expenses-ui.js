// Registre des dépenses, affiché sous la vue Ventes. Données locales uniquement (vp_expenses).
(() => {
  const E = self.VPExpenses;
  const S = self.VPSales;
  const KEY = 'vp_expenses';
  const $ = (id) => document.getElementById(id);
  const root = $('expenses-app');
  if (!root) return;

  const PAYMENT_LABELS = { '': 'Non précisé', carte: 'Carte', especes: 'Espèces', virement: 'Virement', portefeuille: 'Porte-monnaie Vinted / PayPal…', autre: 'Autre' };
  const money = (n) => (n == null ? 'Inconnu' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const catLabel = (id) => (E.CATEGORIES.find((c) => c.id === id) || {}).label || id;

  let expenses = [];
  let sales = [];
  let month = today().slice(0, 7);

  async function load() {
    const d = await chrome.storage.local.get([KEY, 'vp_sales']);
    expenses = E.normalizeCollection(d[KEY]);
    sales = Array.isArray(d.vp_sales) ? d.vp_sales : [];
    render();
  }

  const persist = () => chrome.storage.local.set({ [KEY]: expenses });

  function render() {
    const catOptions = E.CATEGORIES.map((c) => '<option value="' + c.id + '">' + esc(c.label) + '</option>').join('');
    const payOptions = E.PAYMENTS.map((p) => '<option value="' + p + '">' + esc(PAYMENT_LABELS[p]) + '</option>').join('');
    root.innerHTML =
      '<div class="sales-head"><h2>Dépenses</h2><span class="sales-hint">Registre privé · stocké sur cet appareil · ce n’est pas un logiciel comptable</span></div>' +
      '<div class="expenses-month"><label class="sales-field">Mois affiché<input id="expense-month" type="month"></label>' +
      '<button id="export-expenses-csv" class="btn" type="button">Exporter les dépenses (CSV)</button></div>' +
      '<div id="expense-summary" class="sales-summary"></div>' +
      '<p id="expense-net-hint" class="sales-hint"></p>' +
      '<form id="expense-form" class="sales-form"><h3>Ajouter une dépense</h3>' +
      '<label class="sales-field">Date<input name="date" type="date" required value="' + today() + '"></label>' +
      '<label class="sales-field">Catégorie<select name="category" required><option value="">Choisir…</option>' + catOptions + '</select></label>' +
      '<label class="sales-field">Montant (€)<input name="amount" inputmode="decimal" required placeholder="Ex. 4,90"></label>' +
      '<label class="sales-field sales-wide">Libellé<input name="label" maxlength="160" required placeholder="Ex. 50 enveloppes bulles"></label>' +
      '<label class="sales-field">Moyen de paiement<select name="paymentMethod">' + payOptions + '</select></label>' +
      '<label class="sales-field">Référence du justificatif<input name="reference" maxlength="120" placeholder="Ex. n° de facture"></label>' +
      '<label class="sales-field sales-wide">Notes<textarea name="notes" maxlength="1000"></textarea></label>' +
      '<div class="sales-form-actions"><span id="expense-message" class="sales-hint" role="status"></span><button class="btn primary" type="submit">Ajouter la dépense</button></div></form>' +
      '<div class="sales-filters"><input id="expense-search" type="search" placeholder="Rechercher un libellé, une référence…" aria-label="Rechercher une dépense">' +
      '<select id="expense-category" aria-label="Filtrer par catégorie"><option value="">Toutes les catégories</option>' + catOptions + '</select></div>' +
      '<div id="expense-list" class="sales-list"></div>';
    $('expense-month').value = month;
    $('expense-month').addEventListener('change', () => { month = $('expense-month').value || today().slice(0, 7); renderSummary(); list(); });
    $('expense-form').addEventListener('submit', save);
    $('expense-search').addEventListener('input', list);
    $('expense-category').addEventListener('change', list);
    $('export-expenses-csv').addEventListener('click', exportCsv);
    renderSummary();
    list();
  }

  function period() {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { from: month + '-01', to: month + '-' + String(last).padStart(2, '0') };
  }

  function renderSummary() {
    const sum = E.summarize(expenses, period());
    let profit = null; let incomplete = 0;
    try { const p = S.monthlyProgress(sales, {}, month); profit = p.knownProfit; incomplete = p.incompleteProfitCount; } catch (_) { /* mois invalide */ }
    const net = E.netResult(profit, sum);
    const tile = (value, label) => '<div class="sales-stat"><b>' + value + '</b><span>' + label + '</span></div>';
    $('expense-summary').innerHTML =
      tile(money(sum.total), 'Total des dépenses (' + sum.count + ')') +
      tile(money(sum.operating), 'Dépenses de fonctionnement') +
      tile(money(sum.stockPurchases), 'Achats d’articles à revendre') +
      tile(money(net), 'Résultat net du mois');
    $('expense-net-hint').textContent = 'Résultat net = bénéfice connu des ventes du mois (' + money(profit) + ') − dépenses de fonctionnement. ' +
      'Les achats d’articles à revendre n’en sont pas retirés : leur coût est déjà compté dans le bénéfice de chaque vente.' +
      (incomplete ? ' ' + incomplete + ' vente(s) du mois sans toutes les données de coût ou de frais ne sont pas comptées.' : '');
  }

  function list() {
    const target = $('expense-list');
    const rows = E.filter(expenses, { ...period(), category: $('expense-category').value, q: $('expense-search').value });
    if (!rows.length) { target.innerHTML = '<div class="sale-empty">Aucune dépense pour ce mois et ces filtres.</div>'; return; }
    target.innerHTML = rows.map((e) =>
      '<article class="sale-row"><div><h4>' + esc(e.label) + '</h4>' +
      '<div class="sale-meta">' + esc(e.date) + ' · ' + esc(catLabel(e.category)) + ' · ' + esc(PAYMENT_LABELS[e.paymentMethod] || 'Non précisé') +
      (e.reference ? ' · Réf. ' + esc(e.reference) : '') + '</div>' +
      (e.notes ? '<div class="sale-breakdown">' + esc(e.notes) + '</div>' : '') + '</div>' +
      '<div><div class="sale-profit">' + money(e.amount) + '</div>' +
      '<div class="sale-actions"><button class="btn" type="button" data-expense-delete="' + esc(e.id) + '">Supprimer</button></div></div></article>').join('');
    target.querySelectorAll('[data-expense-delete]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Supprimer cette dépense enregistrée localement ?')) return;
      expenses = expenses.filter((e) => e.id !== b.dataset.expenseDelete);
      await persist();
      renderSummary();
      list();
    }));
  }

  async function save(event) {
    event.preventDefault();
    const raw = Object.fromEntries(new FormData(event.currentTarget).entries());
    raw.id = globalThis.crypto?.randomUUID ? crypto.randomUUID() : 'exp-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    raw.createdAt = new Date().toISOString();
    let expense;
    try { expense = E.normalizeExpense(raw); } catch (error) { $('expense-message').textContent = error.message; return; }
    expenses = E.normalizeCollection([expense, ...expenses]);
    await persist();
    month = expense.date.slice(0, 7);
    render();
    $('expense-message').textContent = 'Dépense ajoutée.';
  }

  function exportCsv() {
    const rows = E.filter(expenses, { ...period(), category: $('expense-category').value, q: $('expense-search').value });
    if (!rows.length) { $('expense-message').textContent = 'Aucune dépense à exporter pour ce mois et ces filtres.'; return; }
    const url = URL.createObjectURL(new Blob([E.toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'veloria-depenses-' + today() + '.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Affiché avec la vue Ventes (bouton « Ventes » de l'en-tête).
  const sync = () => {
    const on = document.body.classList.contains('sales-mode');
    if (on && root.hidden) { root.hidden = false; load(); } else if (!on) root.hidden = true;
  };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || root.hidden) return;
    if (changes.vp_sales) { sales = Array.isArray(changes.vp_sales.newValue) ? changes.vp_sales.newValue : []; renderSummary(); }
    if (changes[KEY]) { expenses = E.normalizeCollection(changes[KEY].newValue); renderSummary(); list(); }
  });
  sync();
})();
