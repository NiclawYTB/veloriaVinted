// Liste de contrôle de préparation, sur chaque carte en mode Gestion. Données locales (vp_checklist).
(() => {
  const C = self.VPChecklist;
  const KEY = 'vp_checklist';
  const $ = (selector, root = document) => root.querySelector(selector);
  let items = new Map();
  let costs = {};
  let stock = {};
  let manual = {};
  const open = new Set(); // cartes dont la liste est dépliée, gardées après un nouveau rendu

  const SOURCE = { vinted: 'annonce Vinted', local: 'tes données', manual: 'à cocher toi-même' };

  async function load() {
    const d = await chrome.storage.local.get(['vp_cache', 'vp_purchase_costs', 'vp_stock_records', KEY]);
    const list = d.vp_cache && Array.isArray(d.vp_cache.items) ? d.vp_cache.items : [];
    items = new Map(list.map((it) => [String(it.id), it]));
    costs = d.vp_purchase_costs && typeof d.vp_purchase_costs === 'object' ? d.vp_purchase_costs : {};
    stock = d.vp_stock_records && typeof d.vp_stock_records === 'object' ? d.vp_stock_records : {};
    manual = C.normalizeManual(d[KEY]).value;
    redraw();
  }

  const ctx = (id) => ({ cost: Object.prototype.hasOwnProperty.call(costs, id) ? costs[id] : null, stock: stock[id], manual: manual[id] });

  function decorateCard(card) {
    if ($('.checklist', card)) return;
    const id = String(card.dataset.itemId || '');
    const item = items.get(id);
    const body = $('.body', card);
    const actions = body && $('.acts', body);
    if (!item || !actions || !C.applies(item)) return;
    const result = C.evaluate(item, ctx(id));
    const box = document.createElement('details');
    box.className = 'checklist' + (result.complete ? ' complete' : '');
    box.dataset.checklistId = id;
    box.open = open.has(id);
    const summary = document.createElement('summary');
    summary.textContent = (result.complete ? '✓ Fiche prête' : 'Préparation') + ' · ' + result.done + '/' + result.total;
    box.append(summary);
    const list = document.createElement('ul');
    for (const check of result.checks) {
      const li = document.createElement('li');
      li.className = check.ok ? 'ok' : 'todo';
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = check.ok;
      if (check.source === 'manual') { input.dataset.checkId = id; input.dataset.checkKey = check.key; }
      else { input.disabled = true; label.title = 'Vérifié automatiquement à partir de ' + SOURCE[check.source]; }
      const text = document.createElement('span');
      text.textContent = check.label;
      const src = document.createElement('small');
      src.textContent = SOURCE[check.source];
      label.append(input, text, src);
      li.append(label);
      list.append(li);
    }
    box.append(list);
    box.addEventListener('toggle', () => { if (box.open) open.add(id); else open.delete(id); });
    body.insertBefore(box, actions);
  }

  function addStats() {
    const root = $('#stats');
    if (!root || $('.checklist-stats', root)) return;
    const s = C.summarize([...items.values()], { costs, stock, manual });
    if (!s.applicable) return;
    const card = document.createElement('div');
    card.className = 'stat checklist-stats';
    card.dataset.tile = 'checklist';
    const value = document.createElement('b');
    value.textContent = String(s.incomplete);
    const label = document.createElement('span');
    label.textContent = 'Fiches à compléter · ' + s.complete + ' prête(s) sur ' + s.applicable;
    card.append(value, label);
    root.append(card);
  }

  function decorate() {
    document.querySelectorAll('#grid .card[data-item-id]').forEach(decorateCard);
    addStats();
  }

  function redraw() {
    document.querySelectorAll('#grid .checklist, #stats .checklist-stats').forEach((n) => n.remove());
    decorate();
  }

  $('#grid')?.addEventListener('change', async (event) => {
    const input = event.target.closest('[data-check-key]');
    if (!input) return;
    manual = C.toggle(manual, input.dataset.checkId, input.dataset.checkKey, input.checked);
    await chrome.storage.local.set({ [KEY]: manual });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.vp_cache || changes.vp_purchase_costs || changes.vp_stock_records || changes[KEY]) load();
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
