// Gestion locale du stock : SKU, quantité et emplacement.
(() => {
  const S = self.VPStock;
  const KEY = 'vp_stock_records';
  const $ = (selector, root = document) => root.querySelector(selector);
  let records = {};

  const showMessage = (text, error = false) => {
    const node = $('#msg');
    if (!node) return;
    node.hidden = !text;
    node.className = error ? 'msg' : 'msg info';
    node.textContent = text;
  };

  async function load() {
    const stored = await chrome.storage.local.get(KEY);
    records = stored[KEY] && typeof stored[KEY] === 'object' ? stored[KEY] : {};
    decorate();
  }

  function addStats() {
    const root = $('#stats');
    if (!root || $('.stock-stats', root)) return;
    const summary = S.summarize(records);
    const card = document.createElement('div');
    card.className = 'stat stock-stats';
    card.dataset.tile = 'stock';
    const value = document.createElement('b');
    value.textContent = String(summary.totalUnits);
    const label = document.createElement('span');
    label.textContent = 'Unités en stock · ' + summary.trackedItems + ' références suivies';
    card.append(value, label);
    root.append(card);
  }

  function decorateCard(card) {
    if ($('.stock-fields', card)) return;
    const id = String(card.dataset.itemId || '');
    if (!id) return;
    const body = $('.body', card);
    const actions = $('.acts', body);
    if (!body || !actions) return;
    const record = S.normalizeRecord(records[id], id) || { sku: 'VL-' + id, quantity: 0, location: '' };
    const wrap = document.createElement('fieldset');
    wrap.className = 'stock-fields';
    const legend = document.createElement('legend');
    legend.textContent = 'Stock interne';
    wrap.append(legend);

    for (const [labelText, key, type] of [
      ['SKU', 'sku', 'text'],
      ['Quantité', 'quantity', 'number'],
      ['Emplacement', 'location', 'text'],
    ]) {
      const label = document.createElement('label');
      label.className = 'stock-field';
      label.textContent = labelText;
      const input = document.createElement('input');
      input.type = type;
      input.dataset.stockId = id;
      input.dataset.stockKey = key;
      input.value = String(record[key]);
      if (key === 'quantity') { input.min = '0'; input.max = '1000000'; input.step = '1'; input.inputMode = 'numeric'; input.readOnly = true; input.title = 'Modifie la quantité depuis le journal des mouvements'; input.setAttribute('aria-label', 'Quantité actuelle, à modifier depuis le journal des mouvements'); }
      if (key === 'sku') input.maxLength = 64;
      if (key === 'location') input.maxLength = 100;
      label.append(input);
      wrap.append(label);
    }
    body.insertBefore(wrap, actions);
  }

  async function decorate() {
    document.querySelectorAll('#grid .card[data-item-id]').forEach(decorateCard);
    addStats();
  }

  $('#grid')?.addEventListener('change', async (event) => {
    const input = event.target.closest('[data-stock-key]');
    if (!input) return;
    const id = input.dataset.stockId;
    const key = input.dataset.stockKey;
    const current = S.normalizeRecord(records[id], id) || { sku: 'VL-' + id, quantity: 0, location: '' };
    let value = input.value.trim();
    if (key === 'quantity') {
      value = S.normalizeQuantity(value);
      if (value == null) {
        input.value = String(current.quantity);
        showMessage('La quantité doit être un entier positif ou nul.', true);
        return;
      }
    }
    if (key === 'sku') value = value.slice(0, 64);
    if (key === 'location') value = value.slice(0, 100);
    const updated = S.normalizeRecord({ ...current, [key]: value }, id);
    if (!updated) return;
    records = { ...records, [id]: updated };
    await chrome.storage.local.set({ [KEY]: records });
    document.querySelectorAll('#stats .stock-stats').forEach((node) => node.remove());
    addStats();
    showMessage('Stock enregistré localement.');
  });

  document.addEventListener('vp:stock-updated', async () => {
    document.querySelectorAll('#stats .stock-stats').forEach((node) => node.remove());
    await load();
    document.querySelectorAll('#grid [data-stock-key="quantity"]').forEach((input) => {
      const id = input.dataset.stockId;
      const record = S.normalizeRecord(records[id], id);
      if (record) input.value = String(record.quantity);
    });
  });

  $('#export-stock-csv')?.addEventListener('click', async () => {
    const stored = await chrome.storage.local.get('vp_cache');
    const items = stored.vp_cache && Array.isArray(stored.vp_cache.items) ? stored.vp_cache.items : [];
    if (!items.length) return showMessage('Actualise tes annonces avant l’export.', true);
    const blob = new Blob([S.toCsv(items, records)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'veloria-stock-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  const observer = new MutationObserver(() => decorate());
  const start = () => {
    const grid = $('#grid');
    const stats = $('#stats');
    if (grid) observer.observe(grid, { childList: true, subtree: true });
    if (stats) observer.observe(stats, { childList: true });
    load();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
