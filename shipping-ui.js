// « À expédier » dans l'onglet Ventes. Se redessine sur « vp:sales-render » (voir sales-ui.js).
(() => {
  const P = self.VPShipping, KEY = 'vp_sales', RECENT = 5;
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const day = (iso) => iso.split('-').reverse().join('/');
  const URGENCY = { late: 'En retard', today: 'À envoyer aujourd’hui', soon: 'Bientôt', planned: '', none: '' };
  let sales = [], message = '', focusKey = null, queue = Promise.resolve();

  const lot = (p) => (p.sales.length > 1 ? ' · 📦 ' + p.sales.length + ' articles' : '');
  const key = (p, name) => 'data-ship-field="' + name + '" data-ship-key="' + esc(p.id + ':' + name) + '"';

  function parcelHtml(p) {
    const s = p.shipping;
    const box = (name, label) => '<label class="ship-check"><input type="checkbox" ' + key(p, name) + (s[name] ? ' checked' : '') + '> ' + label + '</label>';
    return '<article class="ship-parcel" data-ship="' + esc(p.id) + '"><div class="ship-title"><b>' + esc(p.title) + '</b><span class="sales-hint">Vendu le ' + day(p.soldAt) + lot(p) + '</span>' +
      (URGENCY[p.urgency] ? '<span class="ship-badge is-' + p.urgency + '">' + URGENCY[p.urgency] + '</span>' : '') + '</div>' +
      '<div class="ship-checks">' + box('packed', 'Emballé') + box('labelled', 'Étiquette collée') + '</div>' +
      '<label class="sales-field">À envoyer avant le<input type="date" ' + key(p, 'deadline') + ' value="' + esc(s.deadline || '') + '"></label>' +
      '<label class="sales-field">Numéro de suivi<input maxlength="80" placeholder="Facultatif" ' + key(p, 'tracking') + ' value="' + esc(s.tracking) + '"></label>' +
      '<div class="ship-actions"><button class="btn primary" type="button" data-ship-act="sent">Colis déposé</button><button class="btn" type="button" data-ship-act="untrack" aria-label="Retirer de la liste : ' + esc(p.title) + '">Retirer</button></div></article>';
  }

  function render() {
    const host = $('#sale-shipping');
    if (!host) return;
    const b = P.board(sales, today()), waiting = b.candidates.filter((p) => p.waiting);
    host.innerHTML = '<div class="goals-head"><h3>🚚 À expédier' + (b.toShip.length ? ' (' + b.toShip.length + ')' : '') + '</h3>' +
      (b.candidates.length ? '<div class="ship-add"><select id="ship-pick" aria-label="Ajouter une vente à expédier"><option value="">Ajouter une vente…</option>' + b.candidates.map((p) => '<option value="' + esc(p.id) + '">' + esc(p.title.slice(0, 90)) + ' · ' + day(p.soldAt) + '</option>').join('') + '</select>' +
        (waiting.length ? '<button id="ship-waiting" class="btn" type="button">Ajouter celles en attente de versement (' + waiting.length + ')</button>' : '') + '</div>' : '') + '</div>' +
      '<p id="ship-message" class="sales-hint" role="status">' + esc(message) + '</p>' +
      (b.toShip.map(parcelHtml).join('') || '<p class="sales-hint">Aucun colis à préparer. Ajoute une vente pour suivre son envoi.</p>') +
      (b.shipped.length ? '<details class="ship-done"' + '><summary>Envoyés récemment</summary>' + b.shipped.slice(0, RECENT).map((p) => '<div class="ship-sent" data-ship="' + esc(p.id) + '"><span><b>' + esc(p.title) + '</b> · envoyé le ' + day(p.shipping.shippedAt) + lot(p) + (p.shipping.tracking ? ' · suivi ' + esc(p.shipping.tracking) : '') + '</span><button class="btn" type="button" data-ship-act="unsent">Annuler l’envoi</button></div>').join('') + '</details>' : '');
    // Le redessin suit chaque enregistrement : on garde la place du clavier.
    if (focusKey && document.activeElement === document.body) [...host.querySelectorAll('[data-ship-key]')].find((el) => el.dataset.shipKey === focusKey)?.focus({ preventScroll: true });
  }

  // Un enregistrement à la fois, toujours à partir des données stockées.
  function write(change) {
    queue = queue.then(async () => {
      try {
        const next = change((await chrome.storage.local.get(KEY))[KEY]);
        message = '';
        await chrome.storage.local.set({ [KEY]: next });
      } catch (err) { message = err.message; render(); }
    });
  }

  document.addEventListener('vp:sales-render', (e) => { sales = e.detail.sales; render(); });
  document.addEventListener('focusin', (e) => { focusKey = e.target.dataset?.shipKey || null; });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'ship-pick') { const id = t.value; if (id) write((rows) => P.track(rows, [id])); return; }
    if (!t.dataset.shipField) return;
    const id = t.closest('[data-ship]').dataset.ship, value = t.type === 'checkbox' ? t.checked : t.value;
    write((rows) => P.update(rows, id, { [t.dataset.shipField]: value }));
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('#ship-waiting')) { write((rows) => P.track(rows, P.board(rows, today()).candidates.filter((p) => p.waiting).map((p) => p.id))); return; }
    const b = e.target.closest('[data-ship-act]');
    if (!b) return;
    const id = b.closest('[data-ship]').dataset.ship, act = b.dataset.shipAct;
    if (act === 'untrack' && !confirm('Retirer ce colis de la liste ? Ses cases, sa date limite et son numéro de suivi seront effacés. La vente est gardée.')) return;
    write((rows) => (act === 'untrack' ? P.untrack(rows, id) : P.update(rows, id, { shippedAt: act === 'sent' ? today() : null })));
  });
})();
