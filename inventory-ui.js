// Suivi des coûts d'achat du panel. Toutes les données restent dans chrome.storage.local.
(() => {
  const V = self.VPInventory;
  const COSTS_KEY = 'vp_purchase_costs';
  const $ = (selector, root = document) => root.querySelector(selector);
  let costs = {};

  const money = (value) => value == null ? '—' : `${Number(value).toFixed(2).replace('.', ',')} €`;

  async function loadCosts() {
    const stored = await chrome.storage.local.get(COSTS_KEY);
    costs = stored[COSTS_KEY] && typeof stored[COSTS_KEY] === 'object' ? stored[COSTS_KEY] : {};
    decorate();
  }

  function addFinancialStats() {
    const root = $('#stats');
    if (!root || $('.inventory-stats', root)) return;
    const items = [...(window.__vpItems || [])];
    const totals = V.summarize(items, costs);
    for (const [key, value, label] of [
      ['cost', money(totals.trackedCost), `Coût d'achat suivi (${totals.trackedCount})`],
      ['delta', money(totals.onlineEstimatedDelta), `Écart estimé en ligne (${totals.onlineTrackedCount})`],
    ]) {
      const card = document.createElement('div');
      card.className = 'stat inventory-stats';
      card.dataset.tile = key;
      const strong = document.createElement('b');
      strong.textContent = value;
      const span = document.createElement('span');
      span.textContent = label;
      card.append(strong, span);
      root.appendChild(card);
    }
  }

  function decorateCard(card, items) {
    if ($('.inventory-cost', card)) return;
    const id = card.dataset.itemId;
    const item = items.get(String(id));
    const body = $('.body', card);
    const actions = $('.acts', body);
    if (!item || !body || !actions) return;

    const field = document.createElement('label');
    field.className = 'inventory-cost';
    field.textContent = "Prix d'achat (€)";
    const input = document.createElement('input');
    input.type = 'text'; // « number » refuse la virgule selon la langue du navigateur
    input.inputMode = 'decimal';
    input.className = 'inventory-cost-input';
    input.dataset.costId = String(id);
    input.placeholder = '—';
    input.title = 'Prix d’achat de l’article (vide = non renseigné)';
    input.value = Object.prototype.hasOwnProperty.call(costs, id) ? String(costs[id]).replace('.', ',') : '';
    field.appendChild(input);

    const delta = document.createElement('div');
    delta.className = 'inventory-delta';
    const value = V.estimateDelta(item.price, costs[id]);
    delta.textContent = `Écart estimé : ${money(value)}`;
    body.insertBefore(field, actions);
    body.insertBefore(delta, actions);
  }

  async function decorate() {
    const stored = await chrome.storage.local.get('vp_cache');
    const items = stored.vp_cache && Array.isArray(stored.vp_cache.items) ? stored.vp_cache.items : [];
    window.__vpItems = items;
    const map = new Map(items.map((item) => [String(item.id), item]));
    document.querySelectorAll('#grid .card[data-item-id]').forEach((card) => decorateCard(card, map));
    addFinancialStats();
  }

  function updateCard(id) {
    const card = document.querySelector(`#grid .card[data-item-id="${CSS.escape(id)}"]`);
    if (!card) return;
    const item = [...(window.__vpItems || [])].find((entry) => String(entry.id) === String(id));
    const delta = $('.inventory-delta', card);
    if (item && delta) delta.textContent = `Écart estimé : ${money(V.estimateDelta(item.price, costs[id]))}`;
  }

  $('#grid')?.addEventListener('change', async (event) => {
    const input = event.target.closest('.inventory-cost-input');
    if (!input) return;
    const id = input.dataset.costId;
    const value = V.normalizeCost(input.value);
    if (input.value.trim() !== '' && value == null) {
      const message = $('#msg');
      if (message) {
        message.hidden = false;
        message.className = 'msg';
        message.textContent = "Entre un prix d'achat positif ou nul.";
      }
      input.value = Object.prototype.hasOwnProperty.call(costs, id) ? String(costs[id]).replace('.', ',') : '';
      return;
    }
    if (value == null) delete costs[id];
    else costs[id] = value;
    await chrome.storage.local.set({ [COSTS_KEY]: costs });
    updateCard(id);
    document.querySelectorAll('#stats .inventory-stats').forEach((node) => node.remove());
    addFinancialStats();
    const message = $('#msg');
    if (message) {
      message.hidden = false;
      message.className = 'msg info';
      message.textContent = 'Prix d’achat enregistré localement sur cet appareil.';
    }
  });

  function downloadText(content, type, filename) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function showBackupMessage(text, kind = 'info') {
    const message = $('#msg');
    if (!message) return;
    message.hidden = false;
    message.className = kind === 'error' ? 'msg' : 'msg info';
    message.textContent = text;
  }

  $('#export-backup')?.addEventListener('click', () => {
    const content = V.createBackup(costs);
    const date = new Date().toISOString().slice(0, 10);
    downloadText(content, 'application/json;charset=utf-8', 'veloria-sauvegarde-' + date + '.json');
    showBackupMessage('Sauvegarde des prix d’achat téléchargée. Elle ne contient pas tes annonces ni tes identifiants Vinted.');
  });

  $('#import-backup')?.addEventListener('click', () => $('#backup-file')?.click());

  $('#backup-file')?.addEventListener('change', async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) {
      showBackupMessage('Fichier trop volumineux : limite de 1 Mo.', 'error');
      return;
    }
    try {
      const parsed = V.parseBackup(await file.text());
      if (!parsed.imported) {
        showBackupMessage('Aucun prix valide trouvé dans cette sauvegarde.', 'error');
        return;
      }
      const accepted = window.confirm(
        'Importer ' + parsed.imported + ' prix d’achat ? Les identifiants présents dans la sauvegarde remplaceront les valeurs locales correspondantes. Les autres seront conservés.'
      );
      if (!accepted) return;
      costs = { ...costs, ...parsed.costs };
      await chrome.storage.local.set({ [COSTS_KEY]: costs });
      document.querySelectorAll('.inventory-cost-input').forEach((input) => {
        const id = input.dataset.costId;
        input.value = Object.prototype.hasOwnProperty.call(costs, id) ? String(costs[id]).replace('.', ',') : '';
        updateCard(id);
      });
      document.querySelectorAll('#stats .inventory-stats').forEach((node) => node.remove());
      addFinancialStats();
      showBackupMessage('Import terminé : ' + parsed.imported + ' prix importés' +
        (parsed.skipped ? ', ' + parsed.skipped + ' entrée(s) ignorée(s).' : '.'));
    } catch (error) {
      showBackupMessage(error.message || 'Impossible de lire cette sauvegarde.', 'error');
    }
  });

  $('#export-csv')?.addEventListener('click', async () => {
    const stored = await chrome.storage.local.get('vp_cache');
    const items = stored.vp_cache && Array.isArray(stored.vp_cache.items) ? stored.vp_cache.items : [];
    if (!items.length) return;
    const blob = new Blob([V.toCsv(items, costs)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `veloria-inventaire-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  const observer = new MutationObserver(() => { decorate(); });
  const start = () => {
    const grid = $('#grid');
    const stats = $('#stats');
    if (grid) observer.observe(grid, { childList: true, subtree: true });
    if (stats) observer.observe(stats, { childList: true });
    loadCosts();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
