// Vente en lot dans l'onglet Ventes. sales-ui.js reconstruit toute la rubrique à chaque rendu et émet
// « vp:sales-render » : la saisie en cours est donc gardée ici, pas dans le DOM.
(() => {
  const B = self.VPSalesBundle, S = self.VPSales, KEY = 'vp_sales';
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => (n == null ? 'Inconnu' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n));
  const comma = (n) => (n == null ? '' : String(n).replace('.', ','));
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const METHODS = { equal: 'Parts égales', proportional: 'Proportionnelle au prix de chaque article' };
  const emptyFields = () => ({ method: 'proportional', soldAt: today(), platform: '', financialStatus: '', saleAmount: '', receivedAmount: '', paidAt: '', discount: '', platformFees: '', shippingCost: '', notes: '' });
  let open = false, rows = [], fields = emptyFields(), message = '', saving = false;
  let source = { items: [], costs: {}, stock: {}, sales: [] };

  const field = (name, label, attrs = '') => '<label class="sales-field">' + label + '<input name="' + name + '" value="' + esc(fields[name]) + '" ' + attrs + '></label>';
  const euros = (name, label, hint = 'Inconnu') => field(name, label, 'inputmode="decimal" placeholder="' + hint + '"');
  const options = (map, selected) => Object.entries(map).map(([v, l]) => '<option value="' + v + '"' + (v === selected ? ' selected' : '') + '>' + l + '</option>').join('');

  function rowHtml(row, i) {
    const input = (name, label, attrs) => '<label class="sales-field">' + label + '<input data-bundle-field="' + name + '" value="' + esc(row[name]) + '" ' + attrs + '></label>';
    return '<div class="bundle-item" data-bundle-row="' + i + '">' + input('title', 'Article ' + (i + 1), 'maxlength="240"') +
      input('listedPrice', 'Prix seul (€)', 'inputmode="decimal" placeholder="Inconnu"') + input('purchaseCost', 'Coût d’achat (€)', 'inputmode="decimal" placeholder="Inconnu"') +
      '<button class="btn" type="button" data-bundle-remove aria-label="Retirer l’article ' + (i + 1) + ' du lot">Retirer</button></div>';
  }

  function pendingHtml() {
    const list = B.pending(source.sales);
    if (!list.length) return '';
    return '<div class="bundle-pending"><h4>Lots en attente de versement</h4>' + list.map((g) => '<form class="bundle-settle" data-bundle-settle="' + esc(g.id) + '"><div><b>Lot de ' + g.size + ' articles</b><span class="sales-hint">' + esc(g.soldAt) + ' · vendu ' + money(g.saleTotal) + ' · ' + esc(g.sales.map((s) => s.title || s.itemId).join(', ')) + '</span></div>' +
      '<label class="sales-field">Total versé (€)<input name="receivedAmount" inputmode="decimal" placeholder="Montant reçu"></label><label class="sales-field">Date de versement<input name="paidAt" type="date" value="' + today() + '"></label><button class="btn primary" type="submit">Confirmer le versement</button><span class="sales-hint bundle-settle-message" role="status"></span></form>').join('') + '</div>';
  }

  function render() {
    const host = $('#sale-bundle');
    if (!host) return;
    const chosen = new Set(rows.map((r) => r.itemId));
    const available = source.items.filter((it) => !chosen.has(String(it.id)));
    host.innerHTML = '<details class="bundle-box"' + (open ? ' open' : '') + '><summary>📦 Enregistrer une vente en lot (plusieurs articles, un seul paiement)</summary>' +
      '<form id="bundle-form" class="sales-form">' +
      '<div class="bundle-add sales-wide"><label class="sales-field">Ajouter un article du stock<select id="bundle-pick"><option value="">Choisir une annonce…</option>' + available.map((it) => '<option value="' + esc(it.id) + '">' + esc(it.title || 'Annonce ' + it.id) + ' · ' + money(it.price == null ? null : Number(it.price)) + '</option>').join('') + '</select></label><button id="bundle-manual" class="btn" type="button">+ Article hors annonces</button></div>' +
      '<div id="bundle-items" class="bundle-items sales-wide">' + (rows.map(rowHtml).join('') || '<p class="sales-hint">Aucun article pour l’instant. Il en faut au moins 2.</p>') + '</div>' +
      '<label class="sales-field sales-wide">Répartition<select name="method">' + options(METHODS, fields.method) + '</select></label>' +
      euros('saleAmount', 'Montant total de la vente (€)') + euros('receivedAmount', 'Total réellement versé (€)') +
      '<label class="sales-field">Statut financier<select name="financialStatus">' + options({ '': 'Automatique : reçu si un montant versé est saisi', concluded: 'Vente conclue', pending: 'Paiement en attente', received: 'Versement reçu' }, fields.financialStatus) + '</select></label>' +
      '<label class="sales-field">Plateforme<select name="platform">' + options({ '': S.NO_PLATFORM_LABEL, ...S.PLATFORMS }, fields.platform) + '</select></label>' +
      field('soldAt', 'Date de vente', 'type="date" required') + field('paidAt', 'Date de versement', 'type="date"') +
      euros('discount', 'Réduction totale (€)', 'Inconnue') + euros('platformFees', 'Frais de plateforme du lot (€)', 'Inconnus') + euros('shippingCost', 'Port à ta charge pour le lot (€)') +
      '<label class="sales-field sales-wide">Notes<textarea name="notes" maxlength="2000">' + esc(fields.notes) + '</textarea></label>' +
      '<div id="bundle-preview" class="bundle-preview sales-wide" aria-live="polite"></div>' +
      '<div class="sales-form-actions"><span id="bundle-message" class="sales-hint" role="status">' + esc(message) + '</span><button class="btn primary" type="submit">Enregistrer le lot</button></div></form></details>' + pendingHtml();
    host.querySelector('.bundle-box').addEventListener('toggle', (e) => { open = e.target.open; });
    preview();
  }

  const draft = (id) => ({ ...fields, id, items: rows });

  function preview() {
    const target = $('#bundle-preview');
    if (!target) return;
    let result;
    try { result = B.build(draft('apercu')); } catch (err) { target.innerHTML = '<p class="sales-hint">' + esc(err.message) + '</p>'; return; }
    const cells = (list) => list.map((v) => '<td>' + money(v) + '</td>').join('');
    target.innerHTML = '<table><thead><tr><th>Article</th><th>Part de la vente</th><th>Part versée</th><th>Coût d’achat</th><th>Bénéfice</th></tr></thead><tbody>' +
      result.sales.map((s) => '<tr><th scope="row">' + esc(s.title || s.itemId) + '</th>' + cells([s.saleAmount, s.receivedAmount, s.purchaseCost, S.calculate(s).profit]) + '</tr>').join('') +
      '</tbody><tfoot><tr><th scope="row">Total de contrôle</th>' + cells([result.saleTotal, result.receivedTotal, result.costTotal, result.profitTotal]) + '</tr></tfoot></table>';
  }

  function addRow(row) {
    if (rows.length >= B.MAX_ITEMS) { message = 'Un lot est limité à ' + B.MAX_ITEMS + ' articles.'; render(); return; }
    rows.push(row); message = ''; render();
  }

  async function saveBundle() {
    if (saving) return;
    saving = true;
    try {
      const id = 'lot-' + (globalThis.crypto?.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
      const { sales } = B.build(draft(id));
      const stored = (await chrome.storage.local.get(KEY))[KEY];
      const current = S.normalizeCollection(stored);
      const again = sales.filter((s) => s.itemId && current.some((c) => c.itemId === s.itemId && !S.isCancelled(c)));
      if (again.length && !confirm('Déjà vendu d’après ton historique : ' + again.map((s) => s.title || s.itemId).join(', ') + '. Enregistrer quand même ?')) return;
      await chrome.storage.local.set({ [KEY]: S.withUnreadable([...sales, ...current], stored) }); // sales-ui.js se redessine sur ce changement
      rows = []; fields = emptyFields(); message = 'Lot de ' + sales.length + ' articles enregistré.';
      render();
    } catch (err) {
      const box = $('#bundle-message');
      if (box) box.textContent = err.message;
    } finally { saving = false; }
  }

  async function settle(form) {
    const data = Object.fromEntries(new FormData(form).entries());
    try {
      const stored = (await chrome.storage.local.get(KEY))[KEY];
      await chrome.storage.local.set({ [KEY]: S.withUnreadable(B.settle(stored, form.dataset.bundleSettle, data), stored) });
    } catch (err) { form.querySelector('.bundle-settle-message').textContent = err.message; }
  }

  document.addEventListener('vp:sales-render', (e) => { source = e.detail; render(); });
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'bundle-form') { e.preventDefault(); saveBundle(); }
    else if (e.target.matches('[data-bundle-settle]')) { e.preventDefault(); settle(e.target); }
  });
  document.addEventListener('click', (e) => {
    const remove = e.target.closest('[data-bundle-remove]');
    if (remove) { rows.splice(Number(remove.closest('[data-bundle-row]').dataset.bundleRow), 1); render(); }
    else if (e.target.closest('#bundle-manual')) addRow({ itemId: '', title: '', sku: '', listedPrice: '', purchaseCost: '' });
  });
  document.addEventListener('input', (e) => {
    if (!e.target.closest('#bundle-form')) return;
    const row = e.target.closest('[data-bundle-row]');
    if (row) rows[Number(row.dataset.bundleRow)][e.target.dataset.bundleField] = e.target.value;
    else if (e.target.name in fields) fields[e.target.name] = e.target.value;
    else return;
    preview();
  });
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'bundle-pick') return;
    const it = source.items.find((x) => String(x.id) === e.target.value);
    if (!it) return;
    const id = String(it.id);
    addRow({ itemId: id, title: it.title || '', sku: source.stock[id]?.sku || 'VL-' + id, listedPrice: comma(it.price), purchaseCost: Object.hasOwn(source.costs, id) ? comma(source.costs[id]) : '' });
  });
})();
