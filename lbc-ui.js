// Onglet Leboncoin : préparer une annonce, suivre où chaque objet est en vente, éviter la double vente.
(() => {
  const L = self.VPLbc, P = self.VPLib;
  const root = document.getElementById('lbc-app'), dlg = document.getElementById('lbc-prep');
  if (!root || !dlg) return;
  const KEYS = ['lbc_ads', 'lbc_settings', 'vp_cache', 'vp_seen', 'vp_ui', 'vr_history', 'vr_drafts'];
  const ADS = 'lbc_ads', SETTINGS = 'lbc_settings', PAGE = 12;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const euro = (v) => (v == null ? '—' : P.money(v));
  const send = (msg) => chrome.runtime.sendMessage(msg).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
  const visible = () => document.body.dataset.tab === 'lbc';
  let data = {}, rows = [], filter = 'all', query = '', limit = PAGE, prep = null, note = '', settingsNote = '';

  // Un enregistrement à la fois : relire avant d'écrire, deux clics rapides ne s'écrasent pas.
  let queue = Promise.resolve();
  const save = (fn) => (queue = queue.then(async () => {
    const ads = (await chrome.storage.local.get(ADS))[ADS];
    await chrome.storage.local.set({ [ADS]: fn(ads) });
  }).catch((e) => { note = 'Non enregistré : ' + ((e && e.message) || e); render(); }));
  const patch = (id, p) => save((ads) => L.patchAd(ads, id, p, Date.now()));

  async function load() {
    data = await chrome.storage.local.get(KEYS);
    const c = data.vp_cache || {}, items = Array.isArray(c.items) ? c.items : [];
    rows = L.overview({ ads: data[ADS], items, drafts: data.vr_drafts, partial: !!c.partial });
    if (visible()) render();
  }
  // Annonces republiées : le suivi passe sous le nouveau numéro dès que la lecture le permet, onglet ouvert ou non.
  async function follow() {
    const d = await chrome.storage.local.get([ADS, 'vp_cache', 'vr_drafts']), c = d.vp_cache || {};
    const arg = { items: Array.isArray(c.items) ? c.items : [], drafts: d.vr_drafts, partial: !!c.partial };
    if (L.migrate({ ads: d[ADS], ...arg })) await save((ads) => L.migrate({ ads, ...arg }) || ads);
  }
  // Entre l'appui et le relâchement de la souris, redessiner ferait disparaître le bouton visé et perdrait le clic.
  let pressing = false, waiting = null;
  root.addEventListener('pointerdown', (e) => { if (e.button === 0) pressing = true; }); // clic droit : son relâchement peut ne jamais arriver
  for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, () => { if (pressing) setTimeout(() => { pressing = false; const w = waiting; waiting = null; if (w) render(w); }, 0); });

  const ACTIONS = {
    double: ['bad', 'Vendue sur Vinted : retire-la de Leboncoin.'],
    vinted: ['bad', 'Vendue sur Leboncoin : retire-la de Vinted.'],
    reserved: ['warn', 'Réservée sur Vinted : préviens tes acheteurs Leboncoin.'],
    missing: ['warn', 'Introuvable sur Vinted : vérifie si elle est vendue ou supprimée.'],
    price: ['warn', ''],
  };
  function adRow(r) {
    const it = r.item, thumb = it && it.thumb;
    const act = r.action && ACTIONS[r.action];
    const text = r.action === 'price' ? `Prix Vinted passé de ${euro(r.vintedPrice)} à ${euro(it.price)}. Avec tes réglages : ${euro(L.price(it.price, data[SETTINGS]))} sur Leboncoin.` : act && act[1];
    const btn = (what, label, main) => `<button type="button" class="btn${main ? ' primary' : ''}" data-lbc-act="${what}">${label}</button>`;
    const buttons = {
      prepared: btn('online', 'Elle est en ligne', true) + btn('open', 'Reprendre') + btn('forget', 'Oublier'),
      online: btn('sold', 'Vendue ici', !r.action || r.action === 'price') + btn('removed', 'Retirée', r.action && r.action !== 'price') + (r.action === 'price' ? btn('price-ok', 'C’est ajusté') : ''),
      sold: (r.action === 'vinted' && it ? `<a class="btn primary" href="${esc(it.url)}" target="_blank" rel="noopener">Voir sur Vinted ↗</a>` : '') + btn('sale', 'Noter la vente') + btn('forget', 'Oublier'),
      removed: btn('open', 'Remettre en vente') + btn('forget', 'Oublier'),
    }[r.status];
    return `<article class="lbc-row${act ? ' is-' + act[0] : ''}" data-lbc-id="${esc(r.itemId)}">
      ${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="lbc-ph"></span>'}
      <div class="lbc-main"><div class="lbc-line"><b class="lbc-title">${esc(r.title || (it && it.title) || 'Annonce ' + r.itemId)}</b><span class="lbc-status s-${r.status}">${L.STATUSES[r.status]}</span></div>
        ${text ? `<p class="lbc-alert">${esc(text)}</p>` : ''}
        <div class="lbc-fields"><span class="muted">Vinted ${esc(euro(it ? it.price : r.vintedPrice))}</span>
          <label>Leboncoin (€) <input data-lbc-field="price" inputmode="decimal" value="${r.price == null ? '' : esc(String(r.price).replace('.', ','))}"></label>
          <label class="lbc-link">Lien <input data-lbc-field="url" type="url" placeholder="https://www.leboncoin.fr/ad/…" value="${esc(r.url)}"></label>
          ${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">Ouvrir ↗</a>` : ''}</div></div>
      <div class="lbc-acts">${buttons}</div></article>`;
  }

  const staleIds = () => {
    const c = data.vp_cache || {}, relistAt = P.lastRelist(data.vr_history || []), seen = data.vp_seen || {}, days = Number(data.vp_ui && data.vp_ui.staleDays) || 14;
    return (c.items || []).filter((it) => { const s = P.staleInfo(it, { relistAt: relistAt[it.id], seenAt: seen[it.id], now: Date.now(), days }); return s && s.stale; }).map((it) => it.id);
  };
  function candidatesHtml() {
    const list = L.candidates({ rows, items: (data.vp_cache && data.vp_cache.items) || [], staleIds: staleIds(), q: query });
    if (!list.length) return `<p class="muted">${query ? 'Aucune annonce ne correspond.' : 'Toutes tes annonces en ligne sont déjà suivies ici.'}</p>`;
    return '<div class="lbc-candidates">' + list.slice(0, limit).map((it) => `<article class="lbc-cand">${it.thumb ? `<img src="${esc(it.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="lbc-ph"></span>'}
      <div><b class="lbc-title">${esc(it.title)}</b><span class="muted">${esc(euro(it.price))} → ${esc(euro(L.price(it.price, data[SETTINGS])))}${it.stale ? ' · 💤 endormie' : ''}</span></div>
      <button type="button" class="btn" data-lbc-prep="${esc(it.id)}">Préparer</button></article>`).join('') + '</div>' +
      (list.length > limit ? `<button type="button" class="btn" data-lbc-more>Voir plus (${list.length - limit})</button>` : '');
  }

  function render({ keepSettings = true } = {}) {
    if (pressing) { waiting = { keepSettings: keepSettings && (!waiting || waiting.keepSettings) }; return; }
    const s = L.summary(rows), set = L.normalizeSettings(data[SETTINGS]);
    const active = root.contains(document.activeElement) ? document.activeElement : null;
    const holder = active && active.closest('[data-lbc-id]');
    // Une saisie en cours n'est jamais effacée par un rafraîchissement.
    if (keepSettings && active && active.matches('input, textarea, select') && active.value !== active.defaultValue && !active.matches('select, #lbc-q, [type=checkbox]') && !active.closest('#lbc-settings-form')) return;
    const focus = active && (active.id ? '#' + active.id : holder && active.dataset.lbcField ? `[data-lbc-id="${holder.dataset.lbcId}"] [data-lbc-field="${active.dataset.lbcField}"]` : active.name && active.closest('#lbc-settings-form') ? `#lbc-settings-form [name="${active.name}"]` : null);
    const line = holder && holder.dataset.lbcId; // bouton d'une ligne : le clavier reste sur cette ligne
    let caret = null; try { caret = active && active.selectionStart; } catch (_) {}
    const open = $('#lbc-settings', root)?.open;
    const typed = keepSettings && open ? [...$('#lbc-settings-form', root).elements].filter((el) => el.name).map((el) => [el.name, el.type === 'checkbox' ? 'checked' : 'value', el.type === 'checkbox' ? el.checked : el.value]) : [];
    const count = (k) => (k === 'all' ? rows.length : k === 'todo' ? rows.filter((r) => r.action || r.status === 'prepared').length : rows.filter((r) => r.status === k).length);
    const shown = rows.filter((r) => filter === 'all' || (filter === 'todo' ? r.action || r.status === 'prepared' : r.status === filter));
    root.innerHTML = `<div class="sales-head"><h2>Leboncoin</h2><span class="sales-hint">Veloria prépare, tu déposes. Rien n’est lu ni envoyé sur ton compte Leboncoin.</span></div>
      ${s.urgent ? `<p class="lbc-urgent" role="status"><b>${s.urgent} annonce${s.urgent > 1 ? 's' : ''} à retirer</b> : déjà vendue${s.urgent > 1 ? 's' : ''} sur l’autre site.</p>` : ''}
      ${note ? `<p class="msg" role="status">${esc(note)}</p>` : ''}
      <div class="sales-summary"><div class="sales-stat"><b>${s.online}</b><span>En ligne</span></div><div class="sales-stat"><b>${esc(euro(s.value))}</b><span>Valeur en ligne</span></div><div class="sales-stat"><b>${s.prepared}</b><span>Préparées</span></div><div class="sales-stat"><b>${s.sold}</b><span>Vendues ici</span></div></div>
      <section class="lbc-block"><div class="lbc-line"><h3>Mes annonces suivies</h3><select id="lbc-filter" aria-label="Filtrer les annonces suivies">${[['all', 'Toutes'], ['todo', 'À traiter'], ['online', 'En ligne'], ['prepared', 'Préparées'], ['sold', 'Vendues'], ['removed', 'Retirées']].map(([k, l]) => `<option value="${k}"${k === filter ? ' selected' : ''}>${l} (${count(k)})</option>`).join('')}</select></div>
        ${shown.length ? shown.map(adRow).join('') : `<p class="muted">${rows.length ? 'Rien dans ce filtre.' : 'Aucune annonce suivie. Prépare la première ci-dessous.'}</p>`}</section>
      <section class="lbc-block"><div class="lbc-line"><h3>Pas encore sur Leboncoin</h3><input id="lbc-q" type="search" placeholder="Chercher un article" aria-label="Chercher un article à préparer" value="${esc(query)}"></div><div id="lbc-cands">${candidatesHtml()}</div></section>
      <details id="lbc-settings" class="lbc-block"${open ? ' open' : ''}><summary>Réglages des annonces préparées</summary><form id="lbc-settings-form" class="lbc-settings">
        <label>Prix par rapport à Vinted (%) <input name="markup" type="number" min="-50" max="200" step="1" value="${set.markup}"></label>
        <label>Arrondi <select name="rounding">${[['euro', 'À l’euro supérieur'], ['five', 'Au multiple de 5 € supérieur'], ['none', 'Sans arrondi']].map(([k, l]) => `<option value="${k}"${k === set.rounding ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Photos au plus <input name="photos" type="number" min="1" max="20" step="1" value="${set.photos}"></label>
        <label class="lbc-check"><input name="hashtags" type="checkbox"${set.hashtags ? ' checked' : ''}> Retirer les hashtags</label>
        <label class="lbc-wide">Texte ajouté à la fin de chaque description <textarea name="footer" rows="3" maxlength="1000" placeholder="Ex. Remise en main propre possible, envoi rapide.">${esc(set.footer)}</textarea></label>
        <button class="btn primary" type="submit">Enregistrer</button><span id="lbc-settings-msg" class="sales-hint" role="status">${settingsNote}</span></form></details>`;
    for (const [name, prop, value] of typed) $('#lbc-settings-form', root).elements[name][prop] = value; // réglages pas encore enregistrés
    const to = (focus && $(focus, root)) || (line && ($(`[data-lbc-id="${line}"] .lbc-acts :is(button, a)`, root) || $('#lbc-filter', root)));
    if (to) { to.focus({ preventScroll: true }); try { if (focus && caret != null) to.setSelectionRange(caret, caret); } catch (_) {} }
  }

  // ---------------------------------------------------------------- préparation
  const form = $('form', dlg);
  function fill(kit) {
    form.elements.title.value = kit.title;
    form.elements.price.value = kit.price == null ? '' : String(kit.price).replace('.', ',');
    form.elements.description.value = kit.description;
    prep.kit = kit;
    showWarnings();
  }
  const current = () => ({ ...prep.kit, title: form.elements.title.value.trim(), price: L.money(form.elements.price.value), description: form.elements.description.value.trim() });
  function showWarnings() {
    const list = prep.reading ? [] : L.warnings(current());
    $('#lbc-prep-warn').innerHTML = list.map((w) => `<li>${esc(w)}</li>`).join('');
    const n = prep.kit.photos.length;
    $('#lbc-prep-photos').innerHTML = prep.kit.photos.map((u) => `<img src="${esc(u)}" alt="" referrerpolicy="no-referrer">`).join('');
    $('#lbc-prep-count').textContent = `${n} photo${n > 1 ? 's' : ''}, converties en JPEG à l’ajout`;
  }
  // adId : annonce déjà suivie, reprise sous un nouveau numéro après une republication sur Vinted.
  let reading = false;
  async function prepare(id, adId = null) {
    if (reading || dlg.open) return; // double-clic : une seule lecture sur Vinted
    reading = true;
    try { await openPrep(id, adId); } finally { reading = false; }
  }
  async function openPrep(id, adId) {
    data = await chrome.storage.local.get(KEYS);
    const c = data.vp_cache || {}, it = (c.items || []).find((x) => String(x.id) === String(id));
    if (!it) { note = 'Annonce absente de la dernière lecture : actualise le panel.'; render(); return; }
    const me = prep = { item: it, adId, kit: null, reading: true };
    fill(L.buildKit(it, null, data[SETTINGS]));
    $('#lbc-prep-status').textContent = 'Lecture de la description et des photos sur Vinted…';
    form.elements.go.disabled = true;
    dlg.showModal();
    const typed = form.elements.description.value, priceBefore = form.elements.price.value;
    const r = await send({ type: 'lbcRead', itemId: String(it.id), origin: c.origin || new URL(it.url).origin });
    if (prep !== me || !dlg.open) return; // fermé, ou une autre annonce entre-temps
    me.reading = false;
    form.elements.go.disabled = false;
    if (r && r.ok) {
      const kit = L.buildKit(it, r, data[SETTINGS]), now = current();
      const touched = form.elements.description.value !== typed, price = form.elements.price.value;
      fill({ ...kit, title: now.title || kit.title, description: touched ? now.description : kit.description });
      if (price !== priceBefore) { form.elements.price.value = price; showWarnings(); } // tapé pendant la lecture : gardé tel quel
      $('#lbc-prep-status').textContent = 'Relis, corrige si besoin, puis ouvre Leboncoin.';
    } else {
      showWarnings();
      $('#lbc-prep-status').textContent = ((r && r.error) || 'Description non lue.') + ' Tu peux la coller ci-dessous et continuer.';
    }
  }
  form.addEventListener('input', () => { if (prep) showWarnings(); });
  $('#lbc-prep-cancel').onclick = () => dlg.close();
  dlg.addEventListener('close', () => { prep = null; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const kit = L.cleanKit(current()), item = prep.item, adId = prep.adId;
    if (!kit) { $('#lbc-prep-status').textContent = 'Il faut au moins un titre.'; return; }
    if (form.elements.price.value.trim() && kit.price == null) { $('#lbc-prep-status').textContent = 'Prix illisible : écris par exemple 25 ou 25,50.'; return; }
    form.elements.go.disabled = true;
    const r = await send({ type: 'lbcOpen', kit });
    form.elements.go.disabled = false;
    if (!r || !r.ok) { $('#lbc-prep-status').textContent = (r && r.error) || 'Impossible d’ouvrir Leboncoin.'; return; }
    await save((ads) => {
      if (adId && adId !== kit.itemId) ads = L.removeAd(ads, adId);
      const old = L.cleanAds(ads).value[kit.itemId];
      // Déjà en ligne (dépôt confirmé entre-temps) : on ne revient pas en arrière.
      return L.patchAd(ads, kit.itemId, { title: kit.title, price: kit.price, vintedPrice: item.price, ...(old && old.status !== 'online' ? { url: '' } : {}), status: old && old.status === 'online' ? 'online' : 'prepared' }, Date.now());
    });
    dlg.close();
  });

  // ---------------------------------------------------------------- événements
  root.addEventListener('click', async (e) => {
    const go = e.target.closest('[data-lbc-prep]');
    if (go) return prepare(go.dataset.lbcPrep);
    if (e.target.closest('[data-lbc-more]')) { limit += PAGE * 2; $('#lbc-cands').innerHTML = candidatesHtml(); return; }
    const b = e.target.closest('[data-lbc-act]');
    if (!b) return;
    const id = b.closest('[data-lbc-id]').dataset.lbcId, r = rows.find((x) => x.itemId === id);
    if (!r) return;
    const act = b.dataset.lbcAct;
    note = '';
    if (act === 'online') return patch(id, { status: 'online', vintedPrice: r.item ? r.item.price : r.vintedPrice });
    if (act === 'removed') return patch(id, { status: 'removed' });
    if (act === 'price-ok') return patch(id, { vintedPrice: r.item.price, price: L.price(r.item.price, data[SETTINGS]) });
    if (act === 'open') return prepare(r.item ? r.item.id : id, id);
    if (act === 'forget') { if (confirm('Oublier cette annonce dans Veloria ? Rien ne change sur Leboncoin.')) await save((ads) => L.removeAd(ads, id)); return; }
    if (act === 'sold') await patch(id, { status: 'sold' });
    if (act === 'sold' || act === 'sale') {
      const d = await chrome.storage.local.get([ADS, 'vp_sales']), S = self.VPSales, ids = [id, r.item && String(r.item.id)];
      const done = S.normalizeCollection(d.vp_sales).find((s) => ids.includes(s.itemId) && !S.isCancelled(s));
      if (done && !confirm('Une vente de cette annonce est déjà notée (' + done.soldAt.split('-').reverse().join('/') + '). En noter une autre ?')) return;
      const price = (L.cleanAds(d[ADS]).value[id] || r).price; // relu : le prix a pu être corrigé juste avant
      document.dispatchEvent(new CustomEvent('vp:sale-prefill', { detail: { itemId: r.item ? String(r.item.id) : id, title: r.title, saleAmount: price, platform: 'leboncoin', notes: 'Vendu sur Leboncoin' } }));
      document.dispatchEvent(new CustomEvent('vp:go', { detail: { tab: 'sales' } }));
    }
  });
  root.addEventListener('change', async (e) => {
    if (e.target.id === 'lbc-filter') { filter = e.target.value; render(); return; }
    const f = e.target.closest('[data-lbc-field]');
    if (!f) return;
    const id = f.closest('[data-lbc-id]').dataset.lbcId, text = f.value.trim();
    const value = f.dataset.lbcField === 'price' ? (text ? L.money(text) : null) : L.cleanUrl(text);
    if (text && value == null) {
      f.setCustomValidity(f.dataset.lbcField === 'price' ? 'Prix illisible : écris par exemple 25 ou 25,50.' : 'Colle le lien d’une annonce leboncoin.fr.');
      f.reportValidity(); return;
    }
    f.setCustomValidity('');
    f.defaultValue = f.value;
    await patch(id, { [f.dataset.lbcField]: value });
  });
  root.addEventListener('input', (e) => {
    if (e.target.id === 'lbc-q') { query = e.target.value; limit = PAGE; $('#lbc-cands').innerHTML = candidatesHtml(); }
    else if (e.target.dataset.lbcField) e.target.setCustomValidity('');
  });
  root.addEventListener('submit', async (e) => {
    if (e.target.id !== 'lbc-settings-form') return;
    e.preventDefault();
    const f = e.target.elements;
    data[SETTINGS] = L.normalizeSettings({ markup: f.markup.value, rounding: f.rounding.value, photos: f.photos.value, hashtags: f.hashtags.checked, footer: f.footer.value });
    settingsNote = 'Réglages enregistrés.'; // gardé après le rafraîchissement qui suit l'écriture
    await chrome.storage.local.set({ [SETTINGS]: data[SETTINGS] });
    render({ keepSettings: false });
  });
  document.addEventListener('error', (e) => { if (e.target.tagName !== 'IMG' || !e.target.closest('#lbc-app, #lbc-prep')) return; const ph = document.createElement('span'); ph.className = 'lbc-ph'; e.target.replaceWith(ph); }, true);
  // « → Leboncoin » sur une carte de l'onglet Annonces.
  document.getElementById('grid')?.addEventListener('click', (e) => { const b = e.target.closest('[data-lbc-card]'); if (b) fromCard(b.dataset.lbcCard); });
  async function fromCard(id) {
    await load();
    const r = rows.find((x) => x.itemId === id || (x.item && String(x.item.id) === id)); // peut être suivie sous son ancien numéro
    if (!r || r.status !== 'online') return prepare(id, r ? r.itemId : null);
    filter = 'all';
    document.dispatchEvent(new CustomEvent('vp:go', { detail: { tab: 'lbc' } }));
    await load();
    const line = $(`[data-lbc-id="${r.itemId}"]`, root);
    if (line) { line.scrollIntoView({ block: 'center' }); $('input', line).focus({ preventScroll: true }); }
  }

  document.addEventListener('vp:tab', (e) => { if (e.detail.tab === 'lbc') { note = settingsNote = ''; load(); } });
  follow();
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.vp_cache) follow(); });
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && visible() && KEYS.some((k) => ch[k])) load(); });
})();
