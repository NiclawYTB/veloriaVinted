// Interface du journal de stock. Les mouvements restent locaux et sont toujours saisis manuellement.
(() => {
  const M = self.VPStockMoves;
  const KEY = 'vp_stock_moves';
  const STOCK_KEY = 'vp_stock_records';
  const $ = (selector, root = document) => root.querySelector(selector);
  const labels = { purchase: 'Achat / entrée', sale: 'Vente / sortie', return: 'Retour', lost: 'Perte', damaged: 'Endommagé', correction: 'Correction', exceptional: 'Exceptionnel' };
  let moves = [];
  let records = {};
  let items = [];

  const escape = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const formatDate = (value) => new Date(value).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  const show = (message, error = false) => {
    const node = $('#msg');
    if (!node) return;
    node.hidden = !message;
    node.className = error ? 'msg' : 'msg info';
    node.textContent = message;
  };

  async function load() {
    const stored = await chrome.storage.local.get([KEY, STOCK_KEY, 'vp_cache']);
    moves = M.normalizeCollection(stored[KEY]);
    records = stored[STOCK_KEY] && typeof stored[STOCK_KEY] === 'object' ? stored[STOCK_KEY] : {};
    items = stored.vp_cache && Array.isArray(stored.vp_cache.items) ? stored.vp_cache.items : [];
    render();
  }

  function itemOptions() {
    const byId = new Map(items.map((item) => [String(item.id), item]));
    Object.keys(records).forEach((id) => { if (!byId.has(id)) byId.set(id, { id, title: 'Article du stock' }); });
    return [...byId.values()].map((item) => {
      const id = String(item.id);
      const record = records[id] || { sku: 'VL-' + id, quantity: 0 };
      return '<option value="' + escape(id) + '">' + escape(record.sku || ('VL-' + id)) + ' · ' + escape(item.title || 'Article') + ' (' + Number(record.quantity || 0) + ' en stock)</option>';
    }).join('');
  }

  function render() {
    const root = $('#stock-moves-history');
    if (!root) return;
    const total = Object.values(records).reduce((sum, record) => sum + (M.quantity(record && record.quantity) || 0), 0);
    $('#stock-moves-balance').textContent = String(total);
    const select = $('#stock-moves-form select[name="itemId"]');
    if (select) {
      const selected = select.value;
      select.innerHTML = itemOptions();
      if ([...select.options].some((option) => option.value === selected)) select.value = selected;
    }
    const rows = M.history(moves, { type: $('#stock-moves-type')?.value || '', query: $('#stock-moves-search')?.value || '', records });
    if (!rows.length) {
      root.innerHTML = '<p class="empty">Aucun mouvement pour ces filtres. Les prochains mouvements apparaîtront ici.</p>';
      return;
    }
    root.innerHTML = rows.map((move) => {
      const record = records[move.itemId] || {};
      const sign = move.direction === 'in' ? '+' : '−';
      const amountClass = move.direction === 'in' ? 'is-in' : 'is-out';
      return '<details class="stock-move-row"><summary><span><strong>' + escape(labels[move.type]) + '</strong><small>' + escape(record.sku || ('VL-' + move.itemId)) + ' · ' + escape(formatDate(move.at)) + '</small></span><b class="' + amountClass + '">' + sign + move.quantity + '</b></summary><div class="stock-move-detail"><span>Solde avant : <strong>' + move.quantityBefore + '</strong></span><span>Solde après : <strong>' + move.quantityAfter + '</strong></span>' + (move.reason ? '<p>' + escape(move.reason) + '</p>' : '') + '<small>ID : ' + escape(move.id) + '</small></div></details>';
    }).join('');
  }

  function updateDirection() {
    const type = $('#stock-moves-form select[name="type"]').value;
    const field = $('.stock-moves-direction');
    const fixed = { purchase: 'in', sale: 'out', return: 'in', lost: 'out', damaged: 'out' };
    field.hidden = !['correction', 'exceptional'].includes(type);
    const direction = $('#stock-moves-form select[name="direction"]');
    if (fixed[type]) direction.value = fixed[type];
  }

  $('#stock-moves-add')?.addEventListener('click', () => {
    const form = $('#stock-moves-form');
    if (!form) return;
    form.hidden = !form.hidden;
    if (!form.hidden) { form.reset(); updateDirection(); form.querySelector('[name="itemId"]').focus(); }
  });
  $('#stock-moves-cancel')?.addEventListener('click', () => { $('#stock-moves-form').hidden = true; });
  $('#stock-moves-form select[name="type"]')?.addEventListener('change', updateDirection);
  $('#stock-moves-search')?.addEventListener('input', render);
  $('#stock-moves-type')?.addEventListener('change', render);

  $('#stock-moves-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const itemId = String(data.get('itemId') || '');
    const currentStored = await chrome.storage.local.get([KEY, STOCK_KEY]);
    const currentRecords = currentStored[STOCK_KEY] && typeof currentStored[STOCK_KEY] === 'object' ? currentStored[STOCK_KEY] : {};
    const currentRecord = self.VPStock.normalizeRecord(currentRecords[itemId], itemId) || { sku: 'VL-' + itemId, quantity: 0, location: '' };
    const currentMoves = M.normalizeCollection(currentStored[KEY]);
    if (!M.isBalanceConsistent(currentMoves, itemId, currentRecord.quantity)) {
      $('#stock-moves-form-message').textContent = 'Le solde actuel ne correspond pas au dernier mouvement. Vérifie le stock avant de continuer.';
      return;
    }
    try {
      const latest = M.latestForItem(currentMoves, itemId);
      const now = Date.now();
      const movementAt = new Date(latest && Date.parse(latest.at) >= now ? Date.parse(latest.at) + 1 : now).toISOString();
      const movement = M.createMovement({
        id: crypto.randomUUID(), itemId, type: data.get('type'),
        direction: data.get('direction'), quantity: data.get('quantity'),
        at: movementAt, reason: data.get('reason'),
      }, currentRecord.quantity);
      const nextMoves = [...currentMoves, movement];
      const nextRecords = { ...currentRecords, [itemId]: { ...currentRecord, quantity: movement.quantityAfter } };
      await chrome.storage.local.set({ [KEY]: nextMoves, [STOCK_KEY]: nextRecords });
      moves = nextMoves;
      records = nextRecords;
      $('#stock-moves-form-message').textContent = 'Mouvement enregistré. Le stock a été mis à jour.';
      form.reset();
      updateDirection();
      render();
      document.dispatchEvent(new CustomEvent('vp:stock-updated'));
      show('Mouvement enregistré : le stock est à jour.');
    } catch (error) {
      $('#stock-moves-form-message').textContent = error.message || 'Impossible d’enregistrer ce mouvement.';
    }
  });

  document.addEventListener('vp:tab', (event) => { if (event.detail?.tab === 'listings') load(); });
  const observer = new MutationObserver(() => {
    const section = $('#stock-movements');
    if (section) section.classList.toggle('is-manage', document.body.classList.contains('manage'));
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  const section = $('#stock-movements');
  if (section) section.classList.toggle('is-manage', document.body.classList.contains('manage'));
  load();
})();
