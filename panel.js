// Vinted Relist — panel « Mes annonces » (page de l'extension).
// Les données viennent du service worker (message panelFetch), qui fait la requête dans un
// onglet Vinted avec ta session. La seule action vers Vinted lancée d'ici est un lot de
// republication (brouillons), confié au service worker avec ses garde-fous habituels.
(() => {
  const P = self.VPLib;
  const VR = self.VRLib;
  const Tags = self.VPListingTags;
  const CACHE_KEY = 'vp_cache';
  const UI_KEY = 'vp_ui';
  const SEEN_KEY = 'vp_seen';         // { id: première lecture (ms) }
  const SNAPS_KEY = 'vp_snaps';       // une photo des vues/favoris par jour
  const TAGS_KEY = 'vp_listing_tags'; // étiquettes privées, jamais transmises à Vinted
  const QUEUE_KEY = 'vr_queue';
  const HISTORY_KEY = 'vr_history';
  const SETTINGS_KEY = 'vr_settings'; // mêmes réglages que le formulaire du profil
  const REMINDER_KEY = 'vp_reminder_settings';
  const MAX_SELECTION = 50;
  const $ = (s) => document.querySelector(s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LABEL = { online: 'En ligne', draft: 'Brouillon', reserved: 'Réservée', sold: 'Vendue', hidden: 'Masquée' };
  const CHIPS = [['all', 'Toutes'], ['online', 'En ligne'], ['stale', '💤 Endormies'], ['draft', 'Brouillons'], ['reserved', 'Réservées'], ['sold', 'Vendues']];
  const fmt = (n) => new Intl.NumberFormat('fr-FR').format(n);
  const signed = (n) => (n > 0 ? `+${fmt(n)}` : fmt(n));

  let data = null; // { uid, login, origin, items, at }
  let ui = { q: '', status: 'all', sort: 'vinted', view: 'grid', theme: null, manage: false, staleDays: 14 };
  let seen = {}, snaps = [], relistAt = {}, queue = null, listingTags = {}, lbcAds = {}, lbcOnline = new Set(), lastShown = null, anchoring = null; // lbc_ads : annonces suivies sur Leboncoin (lbc-ui.js)
  let acceptingAll = false, stopAll = false; // « Tout accepter » en cours / arrêt demandé
  let drafts = []; // vr_drafts : brouillons créés par la republication
  let tagFilter = 'all';
  let selecting = false;
  const selected = new Set();
  let loading = false;

  const send = (msg) => chrome.runtime.sendMessage(msg);

  function showMsg(text, kind = 'error') {
    const m = $('#msg');
    m.hidden = !text;
    m.className = 'msg' + (kind === 'info' ? ' info' : '');
    m.textContent = text || '';
  }

  function ago(ms) {
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 1) return 'à l’instant';
    if (m < 60) return `il y a ${m} min`;
    const h = Math.round(m / 60);
    return h < 24 ? `il y a ${h} h` : new Date(ms).toLocaleString('fr-FR');
  }

  // ------------------------------------------------------------------ chargement
  async function load() {
    if (loading) return;
    loading = true;
    const btn = $('#refresh');
    btn.disabled = true;
    btn.textContent = 'Chargement…';
    showMsg('Lecture de ton compte Vinted…', 'info');
    try {
      const me = await send({ type: 'panelFetch', path: '/api/v2/users/current' });
      if (!me || !me.ok) throw new Error((me && me.error) || 'Pas de réponse de l’extension.');
      const user = me.json.user || me.json;
      if (!user || !user.id) throw new Error('Compte Vinted introuvable : es-tu connecté sur vinted.fr ?');
      let items = [];
      for (let page = 1; ; page++) {
        showMsg(`Lecture de tes annonces… page ${page} (${items.length} pour l’instant)`, 'info');
        const r = await send({ type: 'panelFetch', path: P.wardrobeUrl('', user.id, page) });
        if (!r || !r.ok) {
          if (items.length) await save({ uid: user.id, login: user.login, origin: me.origin, items, at: Date.now(), partial: true });
          throw new Error(`${(r && r.error) || 'Erreur'}${items.length ? ` — ${items.length} annonces lues avant l’arrêt.` : ''}`);
        }
        const got = Array.isArray(r.json.items) ? r.json.items : [];
        items = P.mergeItems(items, got.map((it) => P.normalizeItem(it, me.origin)));
        if (!P.hasNextPage(r.json, page, got.length)) break;
        await sleep(700 + Math.random() * 700); // rythme d'un humain qui fait défiler
      }
      const now = Date.now();
      seen = P.updateSeen(seen, items, now);
      snaps = P.pushSnapshot(snaps, items, now);
      await chrome.storage.local.set({ [SEEN_KEY]: seen, [SNAPS_KEY]: snaps });
      await save({ uid: user.id, login: user.login, origin: me.origin, items, at: now });
      showMsg('');
      await autoDeleteOld(items);
    } catch (e) {
      showMsg(String(e.message || e));
    } finally {
      loading = false;
      btn.disabled = false;
      btn.textContent = 'Actualiser';
      render();
    }
  }

  // Lots lancés avec « Supprimer l’ancienne annonce dès que la nouvelle est en ligne » : dès que le panel
  // VOIT la nouvelle en ligne dans ta garde-robe, il supprime l’ancienne (une à la fois, arrêt au premier échec).
  // Sur un doute (nouvelle absente de la liste ou encore brouillon), rien n’est supprimé.
  async function autoDeleteOld(items) {
    const byId = new Map(items.map((it) => [String(it.id), it]));
    const publishedOf = (id) => { const it = byId.get(String(id)); return !it ? null : it.status === 'online' ? true : it.status === 'draft' ? false : null; };
    const drafts = (await chrome.storage.local.get('vr_drafts')).vr_drafts || [];
    const list = VR.autoDeleteCandidates(drafts, publishedOf, Date.now(), 7).filter((d) => { const old = byId.get(String(d.oldId)); return old && old.status === 'online'; }); // jamais une vendue ou réservée
    let done = 0;
    for (let i = 0; i < list.length; i++) {
      if (i) await sleep(4000 + Math.random() * 6000);
      showMsg(`Suppression de l’ancienne annonce « ${list[i].title || list[i].oldId} » (la nouvelle est en ligne)…`, 'info');
      const r = await send({ type: 'panelAutoDelete', oldId: list[i].oldId });
      if (!r || !r.ok) { showMsg(`L’ancienne annonce « ${list[i].title || list[i].oldId} » n’a pas été supprimée : ${String((r && r.error) || 'erreur').replace(/\.$/, '')}. Supprime-la à la main.`); return; }
      done++;
      data.items = data.items.filter((it) => String(it.id) !== String(list[i].oldId));
    }
    if (done) { await save(data); showMsg(`${done} ancienne${done > 1 ? 's' : ''} annonce${done > 1 ? 's' : ''} supprimée${done > 1 ? 's' : ''} : la nouvelle version est en ligne.`, 'info'); }
  }

  async function save(d) {
    data = d;
    await chrome.storage.local.set({ [CACHE_KEY]: d });
  }

  // Annonces enrichies : âge, endormie, vues gagnées depuis la veille.
  function enriched() {
    if (!data) return [];
    const now = Date.now();
    const base = P.baseline(snaps, now);
    const g = P.gains(base, data.items);
    return data.items.map((it) => {
      const s = P.staleInfo(it, { relistAt: relistAt[it.id], seenAt: seen[it.id], now, days: ui.staleDays });
      return { ...it, age: s ? s.age : null, ageFrom: s ? s.from : null, stale: !!(s && s.stale), gain: g[it.id] ? g[it.id].views : null, favGain: g[it.id] ? g[it.id].favourites : null };
    });
  }

  self.VPPanel = { enriched: () => enriched() };

  // ------------------------------------------------------------------ affichage
  function render() {
    document.body.classList.toggle('dark', ui.theme === 'dark');
    document.body.classList.toggle('manage', !!ui.manage);
    document.body.classList.toggle('selecting', selecting);
    $('#theme').textContent = ui.theme === 'dark' ? '☀️' : '🌙';
    $('#manage').classList.toggle('on', !!ui.manage);
    $('#select').classList.toggle('on', selecting);
    $('#who').textContent = data ? (data.login || `compte ${data.uid}`) : '';
    $('#when').textContent = data ? `· mis à jour ${ago(data.at)}${data.partial ? ' (incomplet)' : ''}` : '';

    const items = enriched();
    const s = P.stats(items);
    const staleN = items.filter((x) => x.stale).length;
    const base = P.baseline(snaps, Date.now());
    const gainTot = base && base.totals ? s.views - base.totals.views : null;
    const favTot = base && base.totals ? s.favourites - base.totals.favourites : null;
    const tiles = [
      ['online', s.online, 'En ligne'],
      ['value', P.money(s.value), 'Valeur en ligne'],
      ['views', fmt(s.views), 'Vues (en ligne)', gainTot, sparkline(snaps.map((x) => x.totals && x.totals.views))],
      ['favourites', fmt(s.favourites), 'Favoris (en ligne)', favTot],
      ['stale', staleN, `Endormies (${ui.staleDays} j et +)`, null, null, staleN ? 'warn' : ''],
      ['draft', s.draft, 'Brouillons'], ['reserved', s.reserved, 'Réservées'], ['sold', s.sold, 'Vendues'],
    ];
    $('#stats').innerHTML = tiles.map(([key, v, l, d, spark, cls]) => `<div class="stat ${cls || ''}" data-tile="${key}"><b>${esc(v)}</b><span>${l}</span>${
      d != null ? `<em class="${d >= 0 ? 'up' : 'down'}" title="depuis ${esc(ago(base.at))}">${esc(signed(d))}</em>` : ''}${spark || ''}</div>`).join('');

    $('#brands-body').innerHTML = brandsTable(items);
    renderPending();

    $('#chips').innerHTML = CHIPS.map(([k, l]) => {
      const n = k === 'all' ? s.total : k === 'stale' ? staleN : s[k] || 0;
      return `<button class="chip${ui.status === k ? ' on' : ''}${k === 'stale' ? ' stale' : ''}" data-status="${k}">${l} · ${n}</button>`;
    }).join('');

    // Suit aussi une annonce republiée (nouveau numéro).
    lbcOnline = new Set(self.VPLbc.overview({ ads: lbcAds, items, drafts }).filter((r) => r.status === 'online' && r.item).map((r) => String(r.item.id)));
    const list = Tags.filter(P.filterSort(items, ui), listingTags, tagFilter);
    $('#tag-filter').value = tagFilter;
    $('#count').textContent = data ? `${list.length} annonce${list.length > 1 ? 's' : ''} affichée${list.length > 1 ? 's' : ''}` : '';
    const grid = $('#grid');
    grid.className = 'grid' + (ui.view === 'list' ? ' list' : '');
    // Même liste redessinée (étiquette, suivi…) : la carte en haut de l'écran ne doit pas bouger.
    const shown = list.map((it) => it.id).join(), top = shown === lastShown && window.scrollY > 0 ? [...grid.children].find((c) => c.getBoundingClientRect().bottom > 0) : null;
    // Deux redessins de suite (enregistrement puis notification) : on garde le repère du premier.
    const anchor = top && (anchoring || { id: top.dataset.itemId, y: top.getBoundingClientRect().top });
    lastShown = shown;
    grid.innerHTML = list.map(card).join('');
    if (anchor) keepInPlace(grid, anchor);
    const empty = $('#empty');
    empty.hidden = !!list.length;
    empty.textContent = !data ? 'Clique sur « Actualiser » pour lire tes annonces Vinted.'
      : ui.status === 'stale' ? `Aucune annonce endormie : rien n’est en ligne depuis ${ui.staleDays} jours ou plus avec 2 favoris ou moins.` : 'Aucune annonce ne correspond.';
    renderSelbar();
    renderQueue();
  }

  // Les modules (stock, prix d'achat…) complètent les cartes juste après : on recale aussi à l'image suivante.
  function keepInPlace(grid, { id, y }) {
    const fix = () => { const c = grid.querySelector(`[data-item-id="${CSS.escape(id)}"]`); const d = c ? c.getBoundingClientRect().top - y : 0; if (Math.abs(d) > 1) window.scrollBy(0, d); };
    const mine = anchoring = { id, y };
    let frames = 10; // les cartes proches prennent leur vraie hauteur en quelques images (content-visibility)
    for (const ev of ['wheel', 'touchmove', 'keydown']) window.addEventListener(ev, () => { if (anchoring === mine) anchoring = null; }, { once: true, passive: true }); // tu défiles : on ne retient plus
    const next = () => { if (anchoring !== mine) return; fix(); if (frames-- > 0) requestAnimationFrame(next); else anchoring = null; };
    next();
  }

  function sparkline(values) {
    const v = values.filter((x) => Number.isFinite(x));
    if (v.length < 2) return '';
    const min = Math.min(...v), max = Math.max(...v), w = 80, h = 22;
    const pts = v.map((x, i) => `${(i / (v.length - 1)) * w},${max === min ? h / 2 : h - ((x - min) / (max - min)) * h}`).join(' ');
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}"/></svg>`;
  }

  function brandsTable(items) {
    const rows = P.brandStats(items);
    if (!rows.length) return '<p class="muted">Aucune annonce en ligne.</p>';
    const max = Math.max(...rows.map((r) => r.count));
    return `<table class="brand-table"><thead><tr><th>Marque</th><th>Annonces</th><th>Valeur</th><th>Vues moy.</th><th>Favoris moy.</th></tr></thead><tbody>${
      rows.map((r) => `<tr><td><button class="link" data-brand="${esc(r.brand)}">${esc(r.brand)}</button></td>
        <td><span class="bar" style="--w:${Math.round((r.count / max) * 100)}%"></span>${r.count}</td>
        <td>${esc(P.money(r.value))}</td><td>${r.avgViews}</td><td>${String(r.avgFav).replace('.', ',')}</td></tr>`).join('')
    }</tbody></table>`;
  }

  function card(it) {
    const meta = [it.brand, it.size, it.condition].filter(Boolean).join(' · ');
    const edit = `${data.origin}/items/${it.id}/edit`;
    const can = it.canEdit && it.status === 'online';
    const ageTxt = it.age == null ? '' : `${it.ageFrom === 'relist' ? 'republiée' : 'vue'} il y a ${it.age} j`;
    const onLbc = lbcOnline.has(String(it.id));
    const tagId = listingTags[String(it.id)] || '';
    const tagOptions = '<option value="">Aucune</option>' + Tags.DEFINITIONS.map((tag) => `<option value="${tag.id}"${tag.id === tagId ? ' selected' : ''}>${esc(tag.label)}</option>`).join('');
    return `<article class="card${selected.has(it.id) ? ' picked' : ''}${it.stale ? ' is-stale' : ''}" data-item-id="${esc(it.id)}">
      <div class="photo">${it.thumb ? `<img src="${esc(it.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
        <span class="badge ${it.status}">${LABEL[it.status] || ''}</span>
        ${it.stale ? `<span class="badge zz" title="${esc(ageTxt)} · peu de favoris : à relancer">💤 ${it.age} j</span>` : ''}
        ${it.photoCount > 1 ? `<span class="nphotos">${it.photoCount} 📷</span>` : ''}
        ${can ? `<label class="pick" title="Sélectionner pour republier"><input type="checkbox" data-pick="${esc(it.id)}"${selected.has(it.id) ? ' checked' : ''}></label>` : ''}</div>
      <div class="body">
        <div class="price">${esc(P.money(it.price))}</div>
        <a class="title" href="${esc(it.url)}" target="_blank" rel="noopener" title="Voir sur Vinted : ${esc(it.title)}">${esc(it.title)}</a>
        <div class="meta">${esc(meta) || '&nbsp;'}</div>
        <label class="private-tag-control"><span>Étiquette privée</span><select data-private-tag="${esc(it.id)}" aria-label="Étiquette privée pour ${esc(it.title)}">${tagOptions}</select></label>
        <div class="eng"><span>👁 ${it.views}${it.gain ? ` <b class="${it.gain > 0 ? 'up' : 'down'}">${esc(signed(it.gain))}</b>` : ''}</span><span>♥ ${it.favourites}${it.favGain ? ` <b class="${it.favGain > 0 ? 'up' : 'down'}">${esc(signed(it.favGain))}</b>` : ''}</span>${ageTxt && !it.stale && it.age >= 3 ? `<span class="age">${esc(ageTxt)}</span>` : ''}</div>
        <div class="acts">
          ${it.canEdit && it.status !== 'sold' ? `<a href="${esc(edit)}" target="_blank" rel="noopener" title="Ouvrir la page Modifier sur Vinted">Modifier ↗</a>` : ''}
          ${it.thumb ? `<button type="button" data-studio-one="${esc(it.id)}" title="Couverture studio IA : voir et télécharger, sans republier (payant, ta clé Replicate)">✨ Studio</button>` : ''}
          ${can ? `<button type="button" data-relist-one="${esc(it.id)}" title="Republier cette annonce (brouillon à valider ensuite)">↻ Republier</button>` : ''}
          ${can ? `<button type="button" data-lbc-card="${esc(it.id)}" title="${onLbc ? 'Déjà suivie en ligne sur Leboncoin' : 'Préparer cette annonce pour Leboncoin'}">${onLbc ? '✓' : '→'} Leboncoin</button>` : ''}
        </div>
      </div></article>`;
  }

  // ------------------------------------------------------------------ sélection et lot
  function renderSelbar() {
    const bar = $('#selbar');
    bar.hidden = !selecting;
    $('#selcount').textContent = selected.size ? `${selected.size} annonce${selected.size > 1 ? 's' : ''} à republier` : 'Coche les annonces à republier';
    $('#sel-go').disabled = !selected.size;
  }

  function toggleSelecting(on) {
    selecting = on;
    if (!on) selected.clear();
    render();
  }

  async function openRelist() {
    const items = enriched().filter((it) => selected.has(it.id));
    if (!items.length) return;
    const st = await chrome.storage.local.get([SETTINGS_KEY, HISTORY_KEY]);
    const s = VR.normalizeSettings(st[SETTINGS_KEY] || {});
    const today = VR.countToday(st[HISTORY_KEY] || [], Date.now());
    const f = $('#relist-form');
    for (const k of ['minDelayMin', 'maxDelayMin', 'dailyCap', 'windowStart', 'windowEnd']) f.elements[k].value = s[k];
    f.elements.windowOn.checked = !!s.windowOn;
    f.elements.shuffle.checked = !!s.shuffle;
    f.elements.pauseAfterEach.checked = !!s.pauseAfterEach;
    f.elements.autoDelete.checked = st[SETTINGS_KEY] && st[SETTINGS_KEY].autoDelete !== undefined ? !!s.autoDelete : true;
    $('#relist-title').textContent = `Republier ${items.length} annonce${items.length > 1 ? 's' : ''}`;
    $('#relist-today').textContent = `· déjà ${today} aujourd’hui`;
    $('#relist-list').innerHTML = items.map((it) => `<li>${it.thumb ? `<img src="${esc(it.thumb)}" alt="" referrerpolicy="no-referrer">` : '<span class="ph"></span>'}
      <span class="t">${esc(it.title)}</span><span class="muted">${esc(P.money(it.price))}${it.age != null ? ` · ${it.age} j` : ''}</span></li>`).join('');
    const ai = (await chrome.storage.local.get('vp_ai_suggestions')).vp_ai_suggestions || {};
    const withAi = items.filter((it) => VPAi.editsFor(ai[String(it.id)])).length;
    $('#relist-ai-row').hidden = !withAi;
    f.elements.applyAi.checked = !!withAi;
    $('#relist-ai-label').textContent = `Mettre les suggestions de l’IA dans les nouveaux brouillons (${withAi} annonce${withAi > 1 ? 's' : ''})`;
    $('#relist-err').hidden = true;
    f.elements.studio.checked = false;
    const sp = (await chrome.storage.local.get('vp_studio_prefs')).vp_studio_prefs || {};
    if (sp.background && [...f.elements.studioBg.options].some((o) => o.value === sp.background)) f.elements.studioBg.value = sp.background;
    f.elements.studioQuality.value = sp.quality === 'max' ? 'max' : 'standard';
    f.elements.studioSharpen.checked = !!sp.sharpen;
    f.elements.studioExtra.value = typeof sp.extra === 'string' ? sp.extra : '';
    $('#studio-usage').textContent = '📊 ' + VR.studioUsageText((await chrome.storage.local.get('vr_studio_usage')).vr_studio_usage, Date.now());
    $('#studio-opts').hidden = true;
    f.elements.replicateKey.placeholder = (await chrome.storage.local.get('vp_replicate_key')).vp_replicate_key ? 'Clé enregistrée ✓ (colle une autre clé pour la remplacer)' : 'r8_…';
    $('#relist').showModal();
  }

  // ------------------------------------------------------------------ couverture studio IA
  // Sur ta demande seulement : la couverture de chaque annonce est refaite par l'IA (ta clé Replicate),
  // tu compares avant/après et tu gardes celles qui sont fidèles. Une génération à la fois.
  const coverUrl = (it) => Object.values(it.fullSize || {})[0] || it.thumb || '';
  // solo : depuis « ✨ Studio » d'une carte, juste pour voir et télécharger (rien n'est republié ni gardé).
  function studioPreview(list, opts, solo = false) {
    const dlg = $('#studio'), box = $('#studio-list'), go = $('#studio-go'), st = $('#studio-status');
    dlg.classList.toggle('solo', solo);
    $('#studio-cancel').hidden = solo;
    box.innerHTML = list.map((it) => `<div class="studio-row" data-studio-id="${esc(it.id)}">
      <figure>${coverUrl(it) ? `<img src="${esc(coverUrl(it))}" alt="" referrerpolicy="no-referrer">` : '<span class="ph"></span>'}<figcaption>Avant</figcaption></figure>
      <figure class="after"><span class="ph"></span><figcaption>Studio IA</figcaption></figure>
      <div class="studio-main"><b>${esc(it.title)}</b><span class="studio-state muted">En attente…</span>
        <label class="studio-keep" hidden><input type="checkbox" data-keep="${esc(it.id)}" checked> Garder cette couverture</label>
        <div class="studio-acts" hidden><button type="button" class="btn" data-redo="${esc(it.id)}" title="Nouvelle génération (payante) : l’IA donne un résultat différent à chaque fois">↻ Refaire</button><a class="btn" data-dl="${esc(it.id)}" download="couverture-${esc(it.id)}.jpg">⬇ Télécharger</a></div></div></div>`).join('');
    go.disabled = true;
    go.textContent = solo ? 'Terminé' : 'Lancer la republication';
    st.textContent = `0/${list.length} générée(s)…`;
    dlg.showModal();
    return new Promise((resolve) => {
      let over = false, busy = 0;
      const made = new Set();
      const byId = new Map(list.map((it) => [String(it.id), it]));
      const finish = (value) => { over = true; dlg.close(); resolve(value); };
      const drop = (ids) => { if (!solo) ids.forEach((itemId) => send({ type: 'dropStudioCover', itemId })); };
      $('#studio-cancel').onclick = () => { drop([...made]); finish(null); };
      dlg.oncancel = (e) => { e.preventDefault(); $('#studio-cancel').click(); };
      const keepCount = () => [...box.querySelectorAll('[data-keep]:checked')].length;
      const label = () => { if (solo) { go.textContent = 'Terminé'; return; } const n = keepCount(); go.textContent = n ? `Lancer la republication (${n} couverture${n > 1 ? 's' : ''} IA)` : 'Lancer sans couverture IA'; };
      box.onchange = label;
      go.onclick = () => {
        if (solo) { finish(null); return; } // rien n'a été gardé
        const kept = new Set([...box.querySelectorAll('[data-keep]:checked')].map((b) => b.dataset.keep));
        drop([...made].filter((itemId) => !kept.has(itemId)));
        finish(kept);
      };
      // Une génération pour une ligne ; renvoie false s'il est inutile d'insister (clé, crédit).
      async function generate(it) {
        const id = String(it.id);
        const row = box.querySelector(`[data-studio-id="${CSS.escape(id)}"]`);
        const state = row.querySelector('.studio-state');
        const acts = row.querySelector('.studio-acts');
        state.textContent = 'Génération… (jusqu’à 1 min)';
        acts.hidden = true;
        busy++; go.disabled = true;
        const r = await send({ type: 'studioCover', itemId: it.id, url: coverUrl(it), title: it.title, ...opts, save: !solo });
        busy--;
        if (over) { if (r && r.ok) drop([id]); return false; }
        if (r && r.ok) {
          made.add(id);
          const after = row.querySelector('.after img, .after .ph');
          after.outerHTML = `<img src="${esc(r.dataUrl)}" alt="Couverture studio IA">`;
          row.querySelector('[data-dl]').href = r.dataUrl;
          state.textContent = (r.note ? r.note + ' ' : '') + (r.warning ? `⚠ ${r.warning} — ` : '') + 'Compare avec l’original : l’article doit être identique (logos, couleurs, défauts).';
          row.querySelector('.studio-keep').hidden = false;
          row.querySelector('[data-keep]').checked = true;
          acts.hidden = false;
          return true;
        }
        const err = (r && r.error) || 'pas de réponse de l’extension';
        state.textContent = `⚠ ${err}`;
        if (!made.has(id)) row.querySelector('[data-keep]').checked = false;
        else acts.hidden = false; // l'ancienne couverture reste utilisable
        row.querySelector('[data-dl]').hidden = !made.has(id);
        if (/Clé Replicate|Crédit Replicate|clé Replicate/.test(err)) { st.textContent = `Arrêt : ${err}`; return false; }
        acts.hidden = false;
        return true;
      }
      const ready = () => { if (!over && !busy) { go.disabled = false; label(); } };
      box.onclick = async (e) => {
        const b = e.target.closest('[data-redo]');
        if (!b || busy) return;
        await generate(byId.get(b.dataset.redo));
        ready();
      };
      (async () => {
        let n = 0;
        for (const it of list) {
          if (over) return;
          const goOn = await generate(it);
          if (over) return;
          n++;
          st.textContent = `${n}/${list.length} traitée(s).`;
          if (!goOn) break;
        }
        ready();
      })();
    });
  }

  async function launchRelist() {
    const f = $('#relist-form');
    const raw = {};
    for (const k of ['minDelayMin', 'maxDelayMin', 'dailyCap', 'windowStart', 'windowEnd']) raw[k] = f.elements[k].value;
    raw.windowOn = f.elements.windowOn.checked;
    raw.shuffle = f.elements.shuffle.checked;
    raw.pauseAfterEach = f.elements.pauseAfterEach.checked;
    raw.autoDelete = f.elements.autoDelete.checked;
    const settings = VR.normalizeSettings(raw);
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
    const ai = f.elements.applyAi.checked ? (await chrome.storage.local.get('vp_ai_suggestions')).vp_ai_suggestions || {} : {};
    let items = data.items.filter((it) => selected.has(it.id)).map((it) => ({ ...P.relistPayload(it), edits: VPAi.editsFor(ai[String(it.id)]) }));
    if (f.elements.studio.checked) {
      const typed = f.elements.replicateKey.value.trim();
      if (typed) { await chrome.storage.local.set({ vp_replicate_key: typed }); f.elements.replicateKey.value = ''; }
      if (!typed && !(await chrome.storage.local.get('vp_replicate_key')).vp_replicate_key) {
        const e = $('#relist-err'); e.hidden = false; e.textContent = 'Colle ta clé Replicate (replicate.com/account/api-tokens) pour la couverture studio IA.'; return;
      }
      const opts = { background: f.elements.studioBg.value, quality: f.elements.studioQuality.value, sharpen: f.elements.studioSharpen.checked, extra: f.elements.studioExtra.value.trim() };
      await chrome.storage.local.set({ vp_studio_prefs: opts }); // retenus pour la prochaine fois
      const kept = await studioPreview(data.items.filter((it) => selected.has(it.id)), opts);
      if (!kept) return; // annulé : rien n'est lancé
      items = items.map((it) => ({ ...it, studio: kept.has(String(it.id)) }));
    }
    const r = await send({ type: 'startQueue', mode: 'worker', items, settings, origin: data.origin });
    if (!r || !r.ok) {
      const e = $('#relist-err');
      e.hidden = false;
      e.textContent = (r && r.error) || 'Le lot n’a pas pu démarrer.';
      return;
    }
    $('#relist').close();
    toggleSelecting(false);
    showMsg('Lot lancé : suis l’avancement ici ou sur ton profil Vinted.', 'info');
  }

  // Bandeau du lot en cours (même file que le profil Vinted).
  // Brouillons à valider : créés par la republication, pas encore publiés depuis le panel.
  // « Accepter » publie le brouillon puis supprime l’ancienne (si elle est encore simplement en ligne).
  const pendingDrafts = () => P.pendingDrafts(drafts, data && data.items, Date.now());
  function renderPending() {
    const box = $('#pending');
    const list = pendingDrafts();
    const dups = P.oldStillOnline(drafts, data && data.items, Date.now());
    box.hidden = !list.length && !dups.length;
    if (box.hidden) { box.innerHTML = ''; return; }
    const byId = new Map(((data && data.items) || []).map((it) => [String(it.id), it]));
    const origin = (data && data.origin) || 'https://www.vinted.fr';
    const isBusy = (d) => d.publishing && Date.now() - d.publishing < 150000;
    const acceptable = list.filter((d) => !d.published && !isBusy(d));
    const waiting = list.filter((d) => !d.published).length;
    const head = `<h2>${list.length ? 'Brouillons à valider' : 'À finir'} <span class="muted">· ${waiting + dups.length}</span>
      ${acceptable.length >= 2 && !acceptingAll ? `<button class="btn" data-accept-all>Tout accepter (${acceptable.length})</button>` : ''}
      ${acceptingAll ? '<span class="muted">Publication une par une…</span> <button class="btn" data-accept-stop>Arrêter</button>' : ''}</h2>`;
    const rows = list.map((d) => {
      const it = byId.get(String(d.draftId));
      const old = byId.get(String(d.oldId));
      let state = '', btn = '';
      if (d.published) state = d.deleted ? '✓ Publiée · ancienne supprimée' : d.deleteError ? `✓ Publiée · ancienne NON supprimée : ${esc(d.deleteError)}` : '✓ Publiée';
      else if (isBusy(d)) state = 'Publication en cours…';
      else {
        if (d.publishError) state = `⚠ ${esc(d.publishError)}`;
        btn = `<button class="btn primary" data-accept="${esc(d.draftId)}">Accepter</button>`;
      }
      const oldNote = d.deleted ? '' : !old ? 'ancienne introuvable dans ta liste' : old.status !== 'online' ? `ancienne ${({ sold: 'vendue', reserved: 'réservée', hidden: 'masquée', draft: 'en brouillon' })[old.status] || esc(old.status)} : elle sera gardée` : 'l’ancienne sera supprimée';
      return `<div class="pend ${d.published ? 'ok' : ''}">
        ${it && it.thumb ? `<img src="${esc(it.thumb)}" alt="">` : '<span class="ph"></span>'}
        <div class="pend-main"><b>${esc((it && it.title) || d.title || 'Brouillon ' + d.draftId)}</b>
          <span class="muted">${it && it.price != null ? esc(P.money(it.price)) + ' · ' : ''}${d.published ? '' : oldNote}</span>
          ${state ? `<span class="pend-state">${state}</span>` : ''}</div>
        <a class="btn" href="${esc(origin)}/items/${esc(d.draftId)}/edit" target="_blank" rel="noopener">Vérifier ↗</a>${btn}</div>`;
    });
    // Doublons : la nouvelle est en ligne (souvent publiée à la main sur Vinted), l'ancienne aussi.
    const dupRows = dups.map((d) => {
      const it = byId.get(String(d.draftId)), old = byId.get(String(d.oldId));
      return `<div class="pend dup">
        ${old && old.thumb ? `<img src="${esc(old.thumb)}" alt="">` : '<span class="ph"></span>'}
        <div class="pend-main"><b>${esc((old && old.title) || d.title || 'Annonce ' + d.oldId)}</b>
          <span class="muted">Nouvelle version en ligne${it && it.price != null ? ' (' + esc(P.money(it.price)) + ')' : ''} · l’ancienne est encore en ligne : doublon</span>
          ${d.deleteError ? `<span class="pend-state">⚠ suppression refusée : ${esc(d.deleteError)}</span>` : ''}</div>
        <a class="btn" href="${esc(old && old.url ? old.url : origin + '/items/' + d.oldId)}" target="_blank" rel="noopener">Voir l’ancienne ↗</a>
        <button class="btn" data-dup-keep="${esc(d.draftId)}" title="Ne plus proposer">Garder</button>
        <button class="btn danger" data-dup-delete="${esc(d.oldId)}">Supprimer l’ancienne</button></div>`;
    });
    box.innerHTML = head + rows.join('') + dupRows.join('');
  }

  // Confirmation et choix de suppression d'un brouillon (une ancienne vendue ou réservée n'est jamais supprimée).
  function acceptPlan(d) {
    const items = (data && data.items) || [];
    const mine = items.find((it) => String(it.id) === String(d.draftId));
    if (mine && mine.status !== 'draft') return { online: true };
    const old = items.find((it) => String(it.id) === String(d.oldId));
    return { deleteOld: !!old && old.status === 'online' && !d.deleted, title: (old && old.title) || d.title || '' };
  }

  // Bandeau : Vinted a refusé (403) des actions ces dernières 24 h. Rien n'est retenté tout seul.
  async function renderRefusal() {
    const st = await chrome.storage.local.get(['vr_refusals', 'vr_refusals_seen']);
    const s = VR.refusalSummary(st.vr_refusals, st.vr_refusals_seen, Date.now());
    const box = $('#refusal');
    box.hidden = !s;
    if (!s) return;
    const at = new Date(s.since).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    box.innerHTML = `<b>⚠ Vinted a refusé ${s.count} action${s.count > 1 ? 's' : ''} depuis ${esc(at)}</b> (${esc(s.what.join(', '))}).
      <span>${esc(VR.REFUSED_403.replace(/^Vinted a refusé \(403\)\. /, ''))}</span> <button class="btn" type="button" data-refusal-ok>Compris</button>`;
  }
  $('#refusal').addEventListener('click', (e) => { if (e.target.closest('[data-refusal-ok]')) chrome.storage.local.set({ vr_refusals_seen: Date.now() }); });

  async function acceptDraft(draftId) {
    const d = drafts.find((x) => x.draftId === draftId);
    if (!d || acceptingAll) return;
    const plan = acceptPlan(d);
    if (plan.online) { showMsg('Cette annonce est déjà en ligne sur Vinted : rien à publier.', 'info'); renderPending(); return; }
    if (plan.deleteOld && !confirm(`Publier ce brouillon et supprimer DÉFINITIVEMENT l’ancienne annonce « ${plan.title} » ?`)) return;
    if (!plan.deleteOld && !confirm('Publier ce brouillon ? (l’ancienne annonce n’est pas supprimée : elle est introuvable, vendue ou réservée)')) return;
    const r = await send({ type: 'acceptDraft', draftId, deleteOld: plan.deleteOld, origin: data && data.origin });
    if (!r || !r.ok) showMsg(`Publication impossible : ${(r && r.error) || 'pas de réponse de l’extension'}.`);
  }

  // « Tout accepter » : une seule confirmation, puis un brouillon à la fois (le suivant attend la fin du
  // précédent, puis 6 à 12 s). Arrêt net à la première erreur ou sur « Arrêter ».
  const recOf = async (draftId) => ((await chrome.storage.local.get('vr_drafts')).vr_drafts || []).find((x) => x.draftId === draftId);
  async function acceptAll() {
    const todo = pendingDrafts().filter((d) => !d.published && !(d.publishing && Date.now() - d.publishing < 150000));
    if (todo.length < 2 || acceptingAll) return;
    const plans = todo.map((d) => ({ d, plan: acceptPlan(d) })).filter((x) => !x.plan.online);
    const dels = plans.filter((x) => x.plan.deleteOld).length;
    if (!confirm(`Publier ${plans.length} brouillons, un par un ?\n${dels ? `${dels} ancienne${dels > 1 ? 's' : ''} encore en ligne ${dels > 1 ? 'seront supprimées' : 'sera supprimée'} DÉFINITIVEMENT après chaque publication confirmée.\n` : ''}Une ancienne vendue ou réservée est toujours gardée. Tu peux arrêter à tout moment.`)) return;
    acceptingAll = true; stopAll = false; renderPending();
    let done = 0;
    try {
      for (let i = 0; i < plans.length && !stopAll; i++) {
        const { d, plan } = plans[i];
        if (i) await sleep(6000 + Math.random() * 6000);
        if (stopAll) break;
        showMsg(`Publication ${i + 1}/${plans.length} : « ${plan.title || d.title || d.draftId} »…`, 'info');
        const r = await send({ type: 'acceptDraft', draftId: d.draftId, deleteOld: plan.deleteOld, origin: data && data.origin });
        if (!r || !r.ok) { showMsg(`Arrêt : ${(r && r.error) || 'pas de réponse de l’extension'}.`); return; }
        let rec;
        for (let t = 0; t < 85; t++) { // jusqu'à ~170 s (le service worker abandonne à 120 s)
          await sleep(2000);
          rec = await recOf(d.draftId);
          if (!rec || rec.published || rec.publishError || !rec.publishing) break;
        }
        if (!rec || !rec.published) { showMsg(`Arrêt : « ${plan.title || d.draftId} » n’a pas été publié${rec && rec.publishError ? ` (${rec.publishError})` : ''}.`); return; }
        done++;
      }
      showMsg(stopAll ? `Arrêté : ${done} brouillon${done > 1 ? 's' : ''} publié${done > 1 ? 's' : ''}.` : `${done} brouillon${done > 1 ? 's' : ''} publié${done > 1 ? 's' : ''}.`, 'info');
    } finally { acceptingAll = false; renderPending(); }
  }

  async function deleteDuplicate(oldId) {
    const d = drafts.find((x) => x.oldId === oldId && !x.deleted);
    const old = ((data && data.items) || []).find((it) => String(it.id) === String(oldId));
    if (!d || !old || old.status !== 'online') return;
    if (!confirm(`La nouvelle version est en ligne. Supprimer DÉFINITIVEMENT l’ancienne annonce « ${old.title} » ?`)) return;
    const r = await send({ type: 'panelAutoDelete', oldId, manual: true });
    if (!r || !r.ok) { showMsg(`L’ancienne annonce n’a pas été supprimée : ${String((r && r.error) || 'erreur').replace(/\.$/, '')}.`); return; }
    data.items = data.items.filter((it) => String(it.id) !== String(oldId));
    await save(data);
    showMsg('Ancienne annonce supprimée : plus de doublon.', 'info');
    render();
  }

  function renderQueue() {
    const box = $('#queue');
    const q = queue;
    const endAt = q && q.items ? q.items.reduce((m, i) => Math.max(m, i.finishedAt || 0), 0) : 0;
    if (!q || !q.items || q.state === 'stopped' || (q.state === 'done' && Date.now() - endAt > 6 * 3600e3)) { box.hidden = true; return; }
    const done = q.items.filter((i) => i.status === 'done').length;
    const failed = q.items.filter((i) => i.status === 'error' || i.status === 'uncertain').length;
    const cur = q.current && q.items.find((i) => i.id === q.current.itemId);
    const state = { running: 'En cours', paused: 'En pause', done: 'Terminé' }[q.state] || q.state;
    let line = `${state} · ${done}/${q.items.length} brouillon${done > 1 ? 's' : ''}${failed ? ` · ${failed} échec${failed > 1 ? 's' : ''}` : ''}`;
    if (cur) line += ` · maintenant : ${cur.title || cur.id}`;
    else if (q.state === 'running' && q.nextAt) line += ` · prochaine à ${new Date(q.nextAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    if (q.state === 'paused' && q.pauseReason) line += ` — ${q.pauseReason}`;
    const pct = Math.round((done / q.items.length) * 100);
    box.hidden = false;
    box.className = `queue ${q.state}`;
    box.innerHTML = `<div class="qbar" style="--w:${pct}%"></div><span>↻ ${esc(line)}</span>
      <span class="qacts">${q.state === 'running' ? '<button class="btn" data-q="pause">Pause</button>' : ''}
      ${q.state === 'paused' ? '<button class="btn" data-q="resume">Reprendre</button>' : ''}
      ${q.state === 'running' || q.state === 'paused' ? '<button class="btn" data-q="stop">Arrêter</button>' : '<button class="btn" data-q="clear">Fermer</button>'}</span>`;
  }

  // ------------------------------------------------------------------ événements
  // Fusion avec l’existant : vp_ui porte aussi les blocs de l’Accueil (dashboardWidgets), qu’on effaçait.
  const saveUi = async () => { const prev = (await chrome.storage.local.get(UI_KEY))[UI_KEY]; await chrome.storage.local.set({ [UI_KEY]: { ...(prev && typeof prev === 'object' ? prev : {}), status: ui.status, sort: ui.sort, view: ui.view, theme: ui.theme, manage: ui.manage, staleDays: ui.staleDays } }); };
  $('#refresh').onclick = load;
  // Redessiner toute la grille à chaque lettre bloquait la saisie avec beaucoup d'annonces : une seule fois, à la pause.
  let typing = null;
  $('#q').oninput = (e) => { ui.q = e.target.value; clearTimeout(typing); typing = setTimeout(render, 150); };
  $('#sort').onchange = (e) => { ui.sort = e.target.value; saveUi(); render(); };
  $('#chips').onclick = (e) => { const b = e.target.closest('[data-status]'); if (b) { ui.status = b.dataset.status; saveUi(); render(); } };
  $('#tag-filter').onchange = (e) => { tagFilter = e.target.value; render(); };
  $('#theme').onclick = () => { ui.theme = ui.theme === 'dark' ? 'light' : 'dark'; saveUi(); render(); };
  $('#manage').onclick = () => { ui.manage = !ui.manage; saveUi(); render(); };
  $('#select').onclick = () => toggleSelecting(!selecting);
  $('#stale-days').onchange = (e) => { ui.staleDays = Number(e.target.value) || 14; saveUi(); render(); };
  async function saveReminderSettings() {
    const settings = self.VPReminders.normalizeSettings({ enabled: $('#daily-reminder').checked, time: $('#reminder-time').value });
    $('#reminder-time').disabled = !settings.enabled;
    await chrome.storage.local.set({ [REMINDER_KEY]: settings });
    const result = await send({ type: 'configureReminders', settings });
    if (!result || !result.ok) showMsg('Impossible d’enregistrer le rappel quotidien.');
    else showMsg(settings.enabled ? 'Rappel quotidien activé à ' + settings.time + '.' : 'Rappel quotidien désactivé.', 'info');
  }
  $('#daily-reminder').onchange = saveReminderSettings;
  $('#reminder-time').onchange = saveReminderSettings;
  $('#sel-none').onclick = () => { selected.clear(); render(); };
  $('#sel-stale').onclick = () => {
    for (const it of enriched()) if (it.stale && it.canEdit && selected.size < MAX_SELECTION) selected.add(it.id);
    render();
  };
  $('#sel-go').onclick = openRelist;
  $('#relist-form').addEventListener('change', (e) => { if (e.target.name === 'studio') $('#studio-opts').hidden = !e.target.checked; });
  $('#relist-form').addEventListener('submit', (e) => {
    if (e.submitter && e.submitter.value === 'go') { e.preventDefault(); launchRelist(); }
  });
  $('#brands-body').onclick = (e) => {
    const b = e.target.closest('[data-brand]');
    if (!b) return;
    ui.q = b.dataset.brand === 'Sans marque' ? '' : b.dataset.brand;
    $('#q').value = ui.q;
    render();
    $('#q').scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  // « ↻ Republier » sur une carte : la fenêtre Republier, pour cette annonce seule.
  let oneShot = false;
  // « ✨ Studio » sur une carte : couverture IA à voir et télécharger, avec les derniers réglages studio.
  $('#grid').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-studio-one]');
    if (!b) return;
    const st = await chrome.storage.local.get(['vp_replicate_key', 'vp_studio_prefs']);
    if (!st.vp_replicate_key) { showMsg('Studio IA : colle d’abord ta clé Replicate dans la fenêtre « ↻ Republier » (case ✨ Couverture studio IA).', 'info'); return; }
    const it = data.items.find((x) => String(x.id) === b.dataset.studioOne);
    const sp = st.vp_studio_prefs || {};
    if (it) await studioPreview([it], { background: sp.background || 'blanc', quality: sp.quality === 'max' ? 'max' : 'standard', sharpen: !!sp.sharpen, extra: typeof sp.extra === 'string' ? sp.extra : '' }, true);
  });
  $('#grid').addEventListener('click', (e) => {
    const b = e.target.closest('[data-relist-one]');
    if (!b) return;
    if (selecting) toggleSelecting(false);
    selected.clear(); selected.add(b.dataset.relistOne); oneShot = true;
    openRelist();
  });
  $('#relist').addEventListener('close', () => { if (oneShot) { oneShot = false; if (!selecting && selected.size) { selected.clear(); render(); } } });
  $('#grid').addEventListener('change', async (e) => {
    const tagSelect = e.target.closest('[data-private-tag]');
    if (tagSelect) {
      listingTags = Tags.setTag(listingTags, tagSelect.dataset.privateTag, tagSelect.value);
      await chrome.storage.local.set({ [TAGS_KEY]: listingTags });
      showMsg('Étiquette privée enregistrée.', 'info');
      render();
      return;
    }
    const box = e.target.closest('[data-pick]');
    if (!box) return;
    const id = box.dataset.pick;
    if (box.checked) {
      if (selected.size >= MAX_SELECTION) { box.checked = false; showMsg(`${MAX_SELECTION} annonces au plus par lot.`); return; }
      if (!selecting) selecting = true;
      selected.add(id);
    } else selected.delete(id);
    box.closest('.card').classList.toggle('picked', box.checked);
    document.body.classList.toggle('selecting', selecting);
    $('#select').classList.toggle('on', selecting);
    renderSelbar();
  });
  // Une vignette qui ne charge pas laisse place au fond neutre.
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG' && e.target.closest('#grid, #relist-list')) e.target.remove(); }, true);
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG' && e.target.closest('#pending')) { const ph = document.createElement('span'); ph.className = 'ph'; e.target.replaceWith(ph); } }, true);
  $('#queue').onclick = async (e) => {
    const b = e.target.closest('[data-q]');
    if (!b) return;
    b.disabled = true;
    await send({ type: 'control', action: b.dataset.q });
  };
  document.querySelector('.view').onclick = (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    ui.view = b.dataset.view;
    document.querySelectorAll('.view button').forEach((x) => x.classList.toggle('on', x === b));
    saveUi();
    render();
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); $('#q').focus(); }
    if (e.key === 'Escape' && selecting && !$('#relist').open) toggleSelecting(false);
  });
  // Depuis l'Accueil : ouvrir les annonces avec un filtre (et le mode Gestion si besoin).
  document.addEventListener('vp:filter', (e) => {
    const f = e.detail || {};
    if (f.status) { ui.status = f.status; ui.q = ''; $('#q').value = ''; }
    if (f.manage != null) ui.manage = !!f.manage;
    saveUi();
    render();
  });
  // Hors de l'onglet Annonces, la sélection en cours est abandonnée (la barre flottante disparaît).
  document.addEventListener('vp:tab', (e) => { if (e.detail.tab !== 'listings' && selecting) toggleSelecting(false); });
  document.addEventListener('click', (e) => { const m = $('#tools-menu'); if (m.open && !m.contains(e.target)) m.open = false; });

  // File de republication et historique : suivis en direct.
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    if (ch[QUEUE_KEY]) { queue = ch[QUEUE_KEY].newValue || null; renderQueue(); }
    if (ch.vr_refusals || ch.vr_refusals_seen) renderRefusal();
    if (ch.vr_drafts) {
      const was = new Set(drafts.filter((d) => d.published).map((d) => d.draftId));
      drafts = ch.vr_drafts.newValue || [];
      renderPending();
      if (drafts.some((d) => d.published && !was.has(d.draftId)) && !loading) setTimeout(load, 1500); // la nouvelle en ligne, l’ancienne retirée
    }
    if (ch[TAGS_KEY]) { listingTags = Tags.normalize(ch[TAGS_KEY].newValue); render(); }
    if (ch.lbc_ads) { lbcAds = ch.lbc_ads.newValue || {}; render(); }
    if (ch[HISTORY_KEY]) { relistAt = P.lastRelist(ch[HISTORY_KEY].newValue || []); render(); }
  });
  setInterval(renderQueue, 30000);
  setInterval(renderPending, 30000);
  $('#pending').addEventListener('click', (e) => {
    const b = e.target.closest('[data-accept]');
    if (b) { b.disabled = true; acceptDraft(b.dataset.accept).finally(() => { b.disabled = false; }); return; }
    if (e.target.closest('[data-accept-all]')) { acceptAll(); return; }
    if (e.target.closest('[data-accept-stop]')) { stopAll = true; showMsg('Arrêt après la publication en cours…', 'info'); return; }
    const del = e.target.closest('[data-dup-delete]');
    if (del) { del.disabled = true; deleteDuplicate(del.dataset.dupDelete).finally(() => { del.disabled = false; }); return; }
    const keep = e.target.closest('[data-dup-keep]');
    if (keep) send({ type: 'dismissDraft', draftId: keep.dataset.dupKeep });
  });

  // Au démarrage : affiche la dernière lecture tout de suite, relit si elle date de plus de 30 min.
  (async () => {
    const st = await chrome.storage.local.get([CACHE_KEY, UI_KEY, SEEN_KEY, SNAPS_KEY, QUEUE_KEY, HISTORY_KEY, REMINDER_KEY, TAGS_KEY, 'vr_drafts', 'lbc_ads']);
    data = st[CACHE_KEY] || null;
    drafts = st.vr_drafts || [];
    renderRefusal();
    ui = { ...ui, ...(st[UI_KEY] || {}) };
    if (!ui.theme) ui.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    seen = st[SEEN_KEY] || {};
    snaps = st[SNAPS_KEY] || [];
    listingTags = Tags.normalize(st[TAGS_KEY]);
    lbcAds = st.lbc_ads || {};
    queue = st[QUEUE_KEY] || null;
    relistAt = P.lastRelist(st[HISTORY_KEY] || []);
    $('#sort').value = ui.sort;
    $('#stale-days').value = String(ui.staleDays);
    const reminder = self.VPReminders.normalizeSettings(st[REMINDER_KEY]);
    $('#daily-reminder').checked = reminder.enabled;
    $('#reminder-time').value = reminder.time;
    $('#reminder-time').disabled = !reminder.enabled;
    document.querySelectorAll('.view button').forEach((x) => x.classList.toggle('on', x.dataset.view === ui.view));
    render();
    requestAnimationFrame(() => document.body.classList.add('ready'));
    if (!data || Date.now() - data.at > 30 * 60 * 1000) load();
  })();
})();
