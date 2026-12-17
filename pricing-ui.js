// Assistant de prix : estimation locale, sans API de marché ni écriture sur Vinted.
(() => {
  const P = self.VPPricing;
  const KEY = 'vp_pricing_settings';
  const HISTORY_KEY = 'vp_pricing_history';
  const COSTS_KEY = 'vp_purchase_costs';
  const STOCK_KEY = 'vp_stock_records';
  const $ = (id) => document.getElementById(id);
  const fields = ['cost', 'fixedFees', 'feePercent', 'marginPercent', 'discountPercent', 'minimumPrice', 'askingPrice', 'offerPrice', 'counterPrice'];
  let items = [], costs = {}, stock = {}, sales = [], history = [], currentResult = null;

  const money = (value) => value == null || !Number.isFinite(Number(value)) ? '—' :
    new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(value);
  const value = (id) => $(id).value;
  const setValue = (id, raw) => { $(id).value = raw == null ? '' : String(raw).replace('.', ','); };
  const make = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  function showMessage(text, error = false) {
    const node = $('pricing-message');
    node.hidden = !text;
    node.className = error ? 'pricing-message error' : 'pricing-message';
    node.textContent = text || '';
  }
  function inputData() {
    return {
      cost: value('pricing-cost'), fixedFees: value('pricing-fixed-fees'),
      feePercent: value('pricing-fee-percent'), marginPercent: value('pricing-margin'),
      discountPercent: value('pricing-discount'), minimumPrice: value('pricing-floor'),
      askingPrice: value('pricing-asking'), offerPrice: value('pricing-offer'), counterPrice: value('pricing-counter'),
      itemId: $('pricing-item').value || null,
      title: items.find((x) => String(x.id) === $('pricing-item').value)?.title || 'Estimation manuelle',
    };
  }
  function render() {
    const input = inputData();
    const result = P.calculate(input);
    currentResult = result;
    const root = $('pricing-results');
    root.replaceChildren();
    if (!result.valid) {
      root.append(make('p', 'pricing-error', result.error));
      $('pricing-suggestions').replaceChildren();
      $('pricing-negotiation').replaceChildren();
      return;
    }
    const metrics = make('div', 'pricing-metrics');
    for (const [label, amount] of [
      ['Plancher de vente après réduction', result.minimumPrice],
      ['Prix affiché minimum', result.minimumListingPrice],
      ['Prix affiché conseillé', result.recommendedPrice],
      ['Bénéfice potentiel après réduction', result.potentialProfit],
      ['Marge estimée', result.potentialMargin],
    ]) {
      const tile = make('div', 'pricing-metric');
      tile.append(make('span', '', label), make('strong', '', label === 'Marge estimée' ? amount.toFixed(1).replace('.', ',') + ' %' : money(amount)));
      metrics.append(tile);
    }
    root.append(metrics);
    root.append(make('p', 'pricing-note', 'Le plancher correspond au montant de vente après réduction, avant frais variables. Le prix affiché minimum compense la réduction anticipée pour préserver ce plancher. Scénario conseillé : ' + result.discountPercent + ' % de réduction, soit ' + money(result.effectiveSalePrice) + ' encaissés avant frais.'));
    const range = make('div', 'pricing-range');
    range.append(make('h3', '', 'Fourchette indicative — calculée, pas issue du marché'));
    result.range.forEach((entry) => {
      const row = make('div', 'pricing-range-row');
      row.append(make('b', '', entry.label), make('strong', '', money(entry.price)), make('span', '', entry.factor + ' · bénéfice estimé : ' + money(entry.profit)));
      range.append(row);
    });
    root.append(range);
    const details = make('details', 'pricing-explain');
    details.append(make('summary', '', 'Voir les paramètres du calcul'));
    const list = make('ul');
    result.explanation.forEach((line) => list.append(make('li', '', line)));
    list.append(make('li', '', 'Fourchette : 90 %, 100 % et 110 % du prix conseillé, avec plancher appliqué au scénario bas.'));
    details.append(list);
    root.append(details);
    const selected = items.find((item) => String(item.id) === String(input.itemId));
    const sku = selected && stock[selected.id] ? stock[selected.id].sku : '';
    const comparison = P.compareSales(sales, input.itemId, sku);
    const salesBox = make('div', 'pricing-range');
    salesBox.append(make('h3', '', 'Comparaison avec tes ventes précédentes'));
    if (comparison) {
      salesBox.append(make('p', 'pricing-note',
        comparison.count + ' vente(s) réellement enregistrée(s) · moyenne encaissée : ' + money(comparison.average) +
        ' · médiane : ' + money(comparison.median) + ' · fourchette observée : ' + money(comparison.minimum) +
        ' à ' + money(comparison.maximum) + (comparison.latestDate ? ' · dernière vente : ' + comparison.latestDate : '')));
    } else {
      salesBox.append(make('p', 'pricing-note', 'Aucune vente réelle liée à cet article ou à son SKU. Aucune valeur n’est inventée.'));
    }
    root.append(salesBox);

    const suggestions = $('pricing-suggestions');
    suggestions.replaceChildren();
    P.suggestions(input, result, comparison).forEach((line) => suggestions.append(make('li', '', line)));

    const negotiation = $('pricing-negotiation');
    negotiation.replaceChildren();
    const sim = P.simulateOffers(input);
    sim.proposals.forEach((entry) => {
      const row = make('div', 'pricing-offer-row');
      row.append(make('b', '', entry.label), make('span', '', money(entry.price)),
        make('strong', entry.profit < 0 ? 'down' : 'up', 'Bénéfice : ' + money(entry.profit)),
        make('small', '', 'Marge ' + (entry.margin == null ? '—' : entry.margin.toFixed(1).replace('.', ',') + ' %') + ' · ROI ' + (entry.roi == null ? '—' : entry.roi.toFixed(1).replace('.', ',') + ' %') + ' · écart bénéfice cible ' + money(entry.gapToTarget)),
        make('em', entry.belowFloor ? 'down' : 'up', entry.belowFloor ? 'Sous le plancher' : 'Au-dessus du plancher'));
      negotiation.append(row);
      if (entry.label === 'Prix affiché' && result.discountPercent > 0) {
        negotiation.append(make('p', 'pricing-note', 'Prix affiché après réduction anticipée : ' + money(entry.effectivePrice) + '.'));
      }
    });
    const asking = P.normalizeMoney(input.askingPrice);
    if (asking != null) {
      const askingAfterDiscount = asking * (1 - result.discountPercent / 100);
      negotiation.append(make('p', askingAfterDiscount < result.minimumPrice ? 'pricing-warning' : 'pricing-note',
        'Comparaison après réduction : le prix demandé est ' + money(askingAfterDiscount - result.minimumPrice) +
        (askingAfterDiscount < result.minimumPrice ? ' sous le plancher.' : ' au-dessus du plancher.')));
    }
  }
  async function saveSettings() {
    const settings = {};
    fields.forEach((key) => { settings[key] = value('pricing-' + (key === 'cost' ? 'cost' : key === 'fixedFees' ? 'fixed-fees' : key === 'feePercent' ? 'fee-percent' : key === 'marginPercent' ? 'margin' : key === 'discountPercent' ? 'discount' : key === 'minimumPrice' ? 'floor' : key === 'askingPrice' ? 'asking' : 'offer')); });
    await chrome.storage.local.set({ [KEY]: settings });
  }
  function populateItems(selectedId) {
    const select = $('pricing-item');
    select.replaceChildren(new Option('Estimation manuelle', ''));
    items.forEach((item) => {
      const option = new Option((item.title || 'Article') + ' · ' + (item.price == null ? 'prix indisponible' : money(item.price)), String(item.id));
      select.add(option);
    });
    if (selectedId && items.some((x) => String(x.id) === String(selectedId))) select.value = String(selectedId);
  }
  function renderHistory() {
    const root = $('pricing-history');
    root.replaceChildren();
    if (!history.length) {
      root.append(make('p', 'muted', 'Aucune estimation enregistrée pour le moment.'));
      return;
    }
    history.slice(0, 10).forEach((entry) => {
      const row = make('div', 'pricing-history-row');
      const date = entry.at ? new Date(entry.at).toLocaleString('fr-FR') : 'Date inconnue';
      row.append(make('span', '', entry.title + ' · ' + date),
        make('strong', '', money(entry.recommendedPrice)),
        make('small', '', 'Plancher ' + money(entry.minimumPrice) + ' · bénéfice ' + money(entry.potentialProfit)));
      const remove = make('button', 'btn', 'Supprimer');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        history = history.filter((candidate) => candidate !== entry);
        await chrome.storage.local.set({ [HISTORY_KEY]: history });
        renderHistory();
        showMessage('Simulation supprimée de l’historique.');
      });
      row.append(remove);
      root.append(row);
    });
  }
  async function load() {
    const stored = await chrome.storage.local.get([KEY, HISTORY_KEY, COSTS_KEY, STOCK_KEY, 'vp_cache', 'vp_sales']);
    const prefs = stored[KEY] && typeof stored[KEY] === 'object' ? stored[KEY] : {};
    costs = stored[COSTS_KEY] && typeof stored[COSTS_KEY] === 'object' ? stored[COSTS_KEY] : {};
    stock = stored[STOCK_KEY] && typeof stored[STOCK_KEY] === 'object' ? stored[STOCK_KEY] : {};
    items = stored.vp_cache && Array.isArray(stored.vp_cache.items) ? stored.vp_cache.items : [];
    history = P.trimHistory(stored[HISTORY_KEY]);
    sales = Array.isArray(stored.vp_sales) ? stored.vp_sales : [];
    populateItems();
    const ids = { cost: 'cost', fixedFees: 'fixed-fees', feePercent: 'fee-percent', marginPercent: 'margin', discountPercent: 'discount', minimumPrice: 'floor', askingPrice: 'asking', offerPrice: 'offer', counterPrice: 'counter' };
    for (const [key, id] of Object.entries(ids)) if (prefs[key] != null) setValue('pricing-' + id, prefs[key]);
    renderHistory();
    render();
  }

  function syncSelectedItem() {
    const id = $('pricing-item').value;
    const item = items.find((x) => String(x.id) === id);
    if (item) {
      setValue('pricing-cost', Object.prototype.hasOwnProperty.call(costs, id) ? costs[id] : '');
      setValue('pricing-asking', item.price == null ? '' : item.price);
      const record = stock[id];
      $('pricing-sku').textContent = record && record.sku ? 'SKU : ' + record.sku : 'SKU : non renseigné';
      $('pricing-item-name').textContent = item.title || 'Article sélectionné';
    } else {
      $('pricing-sku').textContent = '';
      $('pricing-item-name').textContent = 'Estimation manuelle';
    }
  }

  $('pricing-item').addEventListener('change', () => {
    syncSelectedItem();
    render();
    saveSettings();
  });
  fields.forEach((key) => {
    const id = { cost: 'cost', fixedFees: 'fixed-fees', feePercent: 'fee-percent', marginPercent: 'margin', discountPercent: 'discount', minimumPrice: 'floor', askingPrice: 'asking', offerPrice: 'offer', counterPrice: 'counter' }[key];
    $('pricing-' + id).addEventListener('input', () => { render(); saveSettings(); });
  });
  $('pricing-save').addEventListener('click', async () => {
    if (!currentResult || !currentResult.valid) return showMessage('Corrige les paramètres avant d’enregistrer.', true);
    const savedInput = inputData();
    const entry = P.createHistoryEntry(savedInput, currentResult);
    entry.scenarios = P.simulateOffers(savedInput).proposals;
    history = P.trimHistory([entry, ...history]);
    await chrome.storage.local.set({ [HISTORY_KEY]: history });
    renderHistory();
    showMessage('Estimation enregistrée localement sur cet appareil.');
  });
  async function reloadItems() {
    const previousId = $('pricing-item').value;
    const stored = await chrome.storage.local.get(['vp_cache', COSTS_KEY, STOCK_KEY, 'vp_sales']);
    items = stored.vp_cache && Array.isArray(stored.vp_cache.items) ? stored.vp_cache.items : [];
    costs = stored[COSTS_KEY] && typeof stored[COSTS_KEY] === 'object' ? stored[COSTS_KEY] : {};
    stock = stored[STOCK_KEY] && typeof stored[STOCK_KEY] === 'object' ? stored[STOCK_KEY] : {};
    sales = Array.isArray(stored.vp_sales) ? stored.vp_sales : [];
    const retainedId = items.some((item) => String(item.id) === previousId) ? previousId : '';
    populateItems(retainedId);
    if (previousId && !retainedId) {
      setValue('pricing-cost', '');
      setValue('pricing-asking', '');
    }
    syncSelectedItem();
    render();
  }
  $('pricing-reload-items').addEventListener('click', async () => {
    await reloadItems();
    showMessage('Articles, coûts, stock et ventes actualisés depuis les données locales.');
  });
  // La liste des articles se remplit dès que le panel a lu les annonces (premier lancement,
  // bouton Actualiser), sans attendre un clic sur « Actualiser les articles ».
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.vp_cache) reloadItems().catch(() => {});
  });
  load().catch((error) => showMessage(error.message || 'Impossible de charger les données de prix.', true));
})();
