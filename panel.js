// Vinted Relist — panel « Mes annonces » (page de l'extension).
// Les données viennent du service worker (message panelFetch), qui fait la requête dans un
// onglet Vinted avec ta session. Rien n'est modifié sur Vinted depuis cette page.
(() => {
  const P = self.VPLib;
  const CACHE_KEY = 'vp_cache';
  const UI_KEY = 'vp_ui';
  const $ = (s) => document.querySelector(s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LABEL = { online: 'En ligne', draft: 'Brouillon', reserved: 'Réservée', sold: 'Vendue', hidden: 'Masquée' };
  const CHIPS = [['all', 'Toutes'], ['online', 'En ligne'], ['draft', 'Brouillons'], ['reserved', 'Réservées'], ['sold', 'Vendues']];

  let data = null; // { uid, login, origin, items, at }
  let ui = { q: '', status: 'all', sort: 'vinted', view: 'grid' };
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
          if (items.length) { save({ uid: user.id, login: user.login, origin: me.origin, items, at: Date.now(), partial: true }); }
          throw new Error(`${(r && r.error) || 'Erreur'}${items.length ? ` — ${items.length} annonces lues avant l’arrêt.` : ''}`);
        }
        const got = Array.isArray(r.json.items) ? r.json.items : [];
        items = P.mergeItems(items, got.map((it) => P.normalizeItem(it, me.origin)));
        if (!P.hasNextPage(r.json, page, got.length)) break;
        await sleep(700 + Math.random() * 700); // rythme d'un humain qui fait défiler
      }
      await save({ uid: user.id, login: user.login, origin: me.origin, items, at: Date.now() });
      showMsg('');
    } catch (e) {
      showMsg(String(e.message || e));
    } finally {
      loading = false;
      btn.disabled = false;
      btn.textContent = 'Actualiser';
      render();
    }
  }

  async function save(d) {
    data = d;
    await chrome.storage.local.set({ [CACHE_KEY]: d });
  }

  // ------------------------------------------------------------------ affichage
  function render() {
    $('#who').textContent = data ? (data.login || `compte ${data.uid}`) : '';
    $('#when').textContent = data ? `· mis à jour ${ago(data.at)}${data.partial ? ' (incomplet)' : ''}` : '';
    const items = data ? data.items : [];
    const s = P.stats(items);
    $('#stats').innerHTML = [
      [s.online, 'En ligne'], [P.money(s.value), 'Valeur en ligne'], [s.views, 'Vues (en ligne)'],
      [s.favourites, 'Favoris (en ligne)'], [s.draft, 'Brouillons'], [s.reserved, 'Réservées'], [s.sold, 'Vendues'],
    ].map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${l}</span></div>`).join('');

    $('#chips').innerHTML = CHIPS.map(([k, l]) => {
      const n = k === 'all' ? s.total : s[k] || 0;
      return `<button class="chip${ui.status === k ? ' on' : ''}" data-status="${k}">${l} · ${n}</button>`;
    }).join('');

    const list = P.filterSort(items, ui);
    $('#count').textContent = data ? `${list.length} annonce${list.length > 1 ? 's' : ''} affichée${list.length > 1 ? 's' : ''}` : '';
    const grid = $('#grid');
    grid.className = 'grid' + (ui.view === 'list' ? ' list' : '');
    grid.innerHTML = list.map(card).join('');
    const empty = $('#empty');
    empty.hidden = !!list.length;
    empty.textContent = !data ? 'Clique sur « Actualiser » pour lire tes annonces Vinted.' : 'Aucune annonce ne correspond.';
  }

  function card(it) {
    const meta = [it.brand, it.size, it.condition].filter(Boolean).join(' · ');
    const edit = `${data.origin}/items/${it.id}/edit`;
    return `<article class="card" data-item-id="${esc(it.id)}">
      <div class="photo">${it.thumb ? `<img src="${esc(it.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
        <span class="badge ${it.status}">${LABEL[it.status] || ''}</span>
        ${it.photoCount > 1 ? `<span class="nphotos">${it.photoCount} 📷</span>` : ''}</div>
      <div class="body">
        <div class="price">${esc(P.money(it.price))}</div>
        <div class="title" title="${esc(it.title)}">${esc(it.title)}</div>
        <div class="meta">${esc(meta) || '&nbsp;'}</div>
        <div class="eng"><span>👁 ${it.views}</span><span>♥ ${it.favourites}</span></div>
        <div class="acts">
          <a href="${esc(it.url)}" target="_blank" rel="noopener">Voir</a>
          ${it.canEdit && it.status !== 'sold' ? `<a href="${esc(edit)}" target="_blank" rel="noopener" title="Le bouton ↻ Republier est sur cette page">Modifier / ↻</a>` : ''}
        </div>
      </div></article>`;
  }

  // ------------------------------------------------------------------ événements
  const saveUi = () => chrome.storage.local.set({ [UI_KEY]: { status: ui.status, sort: ui.sort, view: ui.view } });
  $('#refresh').onclick = load;
  $('#q').oninput = (e) => { ui.q = e.target.value; render(); };
  $('#sort').onchange = (e) => { ui.sort = e.target.value; saveUi(); render(); };
  $('#chips').onclick = (e) => { const b = e.target.closest('[data-status]'); if (b) { ui.status = b.dataset.status; saveUi(); render(); } };
  document.querySelector('.view').onclick = (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    ui.view = b.dataset.view;
    document.querySelectorAll('.view button').forEach((x) => x.classList.toggle('on', x === b));
    saveUi();
    render();
  };

  // Au démarrage : affiche la dernière lecture tout de suite, relit si elle date de plus de 30 min.
  (async () => {
    const st = await chrome.storage.local.get([CACHE_KEY, UI_KEY]);
    data = st[CACHE_KEY] || null;
    ui = { ...ui, ...(st[UI_KEY] || {}) };
    $('#sort').value = ui.sort;
    document.querySelectorAll('.view button').forEach((x) => x.classList.toggle('on', x.dataset.view === ui.view));
    render();
    if (!data || Date.now() - data.at > 30 * 60 * 1000) load();
  })();
})();
