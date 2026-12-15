// Vinted Relist — content script (monde ISOLATED)
// Bouton "Republier" sur tes annonces (page article + grille de ton profil),
// retraitement des photos, pré-remplissage de /items/new, garde-fous + stats.

(() => {
  const STORAGE_KEY = 'vr_payload';
  const HISTORY_KEY = 'vr_history';
  const SELL_PATH = '/items/new';
  const MAX_SIDE = 1600;
  const DAILY_CAP = 8;      // au-delà : confirmation demandée
  const RECENT_DAYS = 14;   // republier la même annonce avant ça : confirmation

  const rand = (a, b) => a + Math.random() * (b - a);
  const randInt = (n) => Math.floor(Math.random() * n);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

  // ----------------------------------------------- pont avec l'intercepteur
  const capturedHeaders = {};
  const itemCache = new Map();
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin || !e.data || e.data.source !== '__VR__') return;
    const d = e.data;
    if (d.type === 'headers') Object.assign(capturedHeaders, d.headers || {});
    else if (d.type === 'item') itemCache.set(d.id, d.item);
    else if (d.type === 'flush') {
      Object.assign(capturedHeaders, d.headers || {});
      Object.entries(d.items || {}).forEach(([id, it]) => itemCache.set(id, it));
    }
  });
  const requestFlush = () => window.postMessage({ source: '__VR_REQ__' }, location.origin);
  requestFlush();

  // ---------------------------------------------------------------- routeur
  let currentUrl = null;
  let listingBtn = null;
  function route() {
    const changed = location.href !== currentUrl;
    if (changed) { currentUrl = location.href; removeListingButton(); }
    if (location.pathname.startsWith(SELL_PATH)) { if (changed) initSellPage(); }
    else if (/^\/items\/\d+/.test(location.pathname)) { if (changed) initListingPage(); }
    if (/^\/member\/\d+/.test(location.pathname)) scanProfileGrid(); // rescan continu (grille paginée)
  }
  route();
  setInterval(route, 1000);

  // ========================================================== PAGE ARTICLE
  function removeListingButton() { if (listingBtn) listingBtn.remove(); listingBtn = null; }

  async function initListingPage() {
    removeListingButton();
    const id = location.pathname.match(/^\/items\/(\d+)/)[1];
    const url = location.href;
    const ownRe = /modifier l.annonce|indiquer comme vendu|marquer comme r[ée]serv/i;
    const textOwn = () =>
      !!document.querySelector(`a[href*="/items/${id}/edit"]`) ||
      [...document.querySelectorAll('button, a')].some((el) => ownRe.test(el.textContent));

    // On attend l'identité (en-tête) et l'article capté au réseau (id vendeur).
    let me = null, sellerId = null;
    for (let i = 0; i < 16; i++) {
      if (!me) me = currentUserId();
      const c = itemCache.get(id);
      if (c) sellerId = c.user_id || (c.user && c.user.id) || sellerId;
      if (me && sellerId) break;
      if (textOwn() && i >= 3) break;
      requestFlush();
      await sleep(500);
    }
    if (url !== location.href) return;

    // 'own' ou 'unknown' → on affiche ; 'other' seulement → on cache.
    let verdict;
    if (me && sellerId) verdict = String(sellerId) === String(me) ? 'own' : 'other';
    else if (me && document.querySelectorAll(`a[href*="/member/${me}"]`).length >= 2) verdict = 'own';
    else if (textOwn()) verdict = 'own';
    else verdict = 'unknown';
    console.log('[Vinted Relist] article', id, '| moi', me, '| vendeur', sellerId, '| verdict', verdict);
    if (verdict === 'other') return;

    const btn = document.createElement('button');
    btn.id = 'vr-relist-btn';
    btn.type = 'button';
    btn.textContent = '↻ Republier';
    Object.assign(btn.style, {
      position: 'fixed', right: '20px', bottom: '24px', zIndex: 2147483647,
      padding: '12px 18px', border: 0, borderRadius: '999px',
      background: '#09b1ba', color: '#fff', font: '600 14px/1 system-ui, sans-serif',
      boxShadow: '0 4px 14px rgba(0,0,0,.2)', cursor: 'pointer', maxWidth: '280px',
    });
    btn.addEventListener('click', () => relist(id, btn, '↻ Republier'));
    document.body.appendChild(btn);
    listingBtn = btn;
  }

  // ==================================================== GRILLE DU PROFIL
  function currentUserId() {
    const a = document.querySelector('header a[href*="/member/"]') ||
      document.querySelector('nav a[href*="/member/"]');
    const m = a && (a.getAttribute('href') || '').match(/\/member\/(\d+)/);
    return m ? m[1] : null;
  }
  function scanProfileGrid() {
    const profileId = (location.pathname.match(/^\/member\/(\d+)/) || [])[1];
    if (!profileId || profileId !== currentUserId()) return; // seulement mon profil
    const links = document.querySelectorAll('a[href*="/items/"]');
    const seen = new Set();
    links.forEach((a) => {
      const m = (a.getAttribute('href') || '').match(/\/items\/(\d+)/);
      if (!m) return;
      const id = m[1];
      if (seen.has(id)) return; seen.add(id);
      const card = a.closest('[class]') || a;
      if (card.querySelector('.vr-grid-btn')) return;
      if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
      const b = document.createElement('button');
      b.className = 'vr-grid-btn';
      b.type = 'button';
      b.textContent = '↻';
      b.title = 'Republier';
      Object.assign(b.style, {
        position: 'absolute', top: '6px', left: '6px', zIndex: 50,
        width: '30px', height: '30px', borderRadius: '50%', border: 0,
        background: 'rgba(9,177,186,.92)', color: '#fff', font: '600 14px/1 system-ui',
        cursor: 'pointer', boxShadow: '0 2px 6px rgba(0,0,0,.25)',
      });
      b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); relist(id, b, '↻'); });
      card.appendChild(b);
    });
  }

  // ============================================================== RELIST
  async function relist(id, btn, label) {
    const setStatus = (t) => { btn.textContent = t; btn.title = t; };
    btn.disabled = true;
    try {
      const hist = await getHistory();
      const todayStr = new Date().toISOString().slice(0, 10);
      const todayCount = hist.filter((h) => (h.at || '').slice(0, 10) === todayStr).length;
      if (todayCount >= DAILY_CAP &&
          !confirm(`Déjà ${todayCount} republications aujourd'hui. Vinted repère les republications massives. Continuer ?`)) {
        setStatus(label); btn.disabled = false; return;
      }
      const prev = hist.filter((h) => h.id === id).sort((a, b) => (b.at || '').localeCompare(a.at || ''))[0];
      if (prev) {
        const days = (Date.now() - new Date(prev.at)) / 864e5;
        if (days < RECENT_DAYS &&
            !confirm(`Cette annonce a déjà été republiée il y a ${Math.round(days)} j. Republier à nouveau ?`)) {
          setStatus(label); btn.disabled = false; return;
        }
      }

      setStatus('Lecture…');
      const item = await fetchItem(id);
      if (!item.photoUrls.length) throw new Error('aucune photo trouvée');
      item.photoUrls = item.photoUrls.slice(0, 20);

      const photos = [];
      for (let i = 0; i < item.photoUrls.length; i++) {
        setStatus(`Photo ${i + 1}/${item.photoUrls.length}`);
        const res = await chrome.runtime.sendMessage({ type: 'fetchImage', url: item.photoUrls[i] });
        if (!res || !res.ok) throw new Error('téléchargement photo : ' + (res && res.error));
        photos.push(await processPhoto(res.dataUrl));
      }
      // On garde la photo principale en tête, on mélange le reste.
      const rest = photos.slice(1);
      for (let i = rest.length - 1; i > 0; i--) { const j = randInt(i + 1); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      const finalPhotos = photos.length ? [photos[0], ...rest] : photos;

      let delta = null;
      if (prev && prev.stats && item.stats) {
        delta = {
          days: Math.max(1, Math.round((Date.now() - new Date(prev.at)) / 864e5)),
          views: (item.stats.views ?? 0) - (prev.stats.views ?? 0),
          favourites: (item.stats.favourites ?? 0) - (prev.stats.favourites ?? 0),
        };
      }

      const payload = {
        id: item.id, title: item.title, description: item.description, price: item.price,
        brand: item.brand, size: item.size, condition: item.condition, color: item.color,
        ids: item.ids, photos: finalPhotos, delta,
        sourceUrl: `${location.origin}/items/${id}`, createdAt: Date.now(),
      };
      await chrome.storage.local.set({ [STORAGE_KEY]: payload });

      hist.push({ id, title: item.title, at: new Date().toISOString(), stats: item.stats });
      await setHistory(hist.slice(-500));

      setStatus('Ouverture…');
      await chrome.runtime.sendMessage({ type: 'openSellPage' });
      setStatus(label);
    } catch (e) {
      console.error('[Vinted Relist]', e);
      setStatus('Erreur : ' + e.message);
      setTimeout(() => setStatus(label), 8000);
    } finally {
      btn.disabled = false;
    }
  }

  // ------------------------------------------------- lecture de l'article
  async function fetchItem(id) {
    requestFlush();
    await sleep(150);
    if (itemCache.has(id)) {
      const it = itemCache.get(id);
      if (it && it.photos && it.photos.length) return normalizeItem(it, id, 'réseau intercepté');
    }
    for (const url of [`/api/v2/items/${id}`, `/api/v2/item_upload/items/${id}`]) {
      try {
        const r = await fetch(url, { headers: { Accept: 'application/json', ...capturedHeaders } });
        const text = await r.text();
        if (!r.ok) throw new Error(`HTTP ${r.status} — ${text.slice(0, 160)}`);
        const j = JSON.parse(text);
        const it = j.item || j;
        if (it && it.title && it.photos && it.photos.length) return normalizeItem(it, id, 'API ' + url);
        throw new Error('réponse sans titre/photos');
      } catch (e) {
        console.warn('[Vinted Relist] API KO', url, e.message);
      }
    }
    const ld = readJsonLd();
    if (ld && ld.photoUrls.length) { console.log('[Vinted Relist] source JSON-LD', ld.photoUrls.length); return { id, brand: '', size: '', condition: '', color: '', ids: {}, stats: null, ...ld }; }
    console.warn('[Vinted Relist] repli DOM');
    return await scrapeItemFromDom(id);
  }

  function normalizeItem(it, id, source) {
    const priceRaw = it.price && typeof it.price === 'object' ? it.price.amount : it.price;
    const photoUrls = (it.photos || []).map((p) => p.full_size_url || p.url).filter(Boolean);
    console.log('[Vinted Relist] source', source, photoUrls.length, 'photos');
    return {
      id: String(it.id || id),
      title: it.title || '',
      description: it.description || '',
      price: formatPrice(priceRaw),
      brand: it.brand_title || (it.brand && it.brand.title) || '',
      size: it.size_title || (it.size && it.size.title) || '',
      condition: it.status || (it.item_status && it.item_status.title) || '',
      color: it.color1 || '',
      ids: {
        catalog_id: it.catalog_id, brand_id: it.brand_id, size_id: it.size_id,
        status_id: it.status_id, color1_id: it.color1_id, color2_id: it.color2_id,
        package_size_id: it.package_size_id, is_unisex: it.is_unisex,
      },
      stats: { views: it.view_count, favourites: it.favourite_count },
      photoUrls,
    };
  }

  function readJsonLd() {
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      let data; try { data = JSON.parse(s.textContent); } catch { continue; }
      const nodes = [].concat(data, data['@graph'] || []).filter(Boolean);
      const prod = nodes.find((n) => n && /Product/i.test(String(n['@type'])));
      if (!prod) continue;
      const images = [].concat(prod.image || []).map((i) => (typeof i === 'string' ? i : i && i.url)).filter(Boolean);
      const offer = [].concat(prod.offers || [])[0] || {};
      return { title: prod.name || '', description: prod.description || '', price: formatPrice(offer.price), photoUrls: [...new Set(images)] };
    }
    return null;
  }

  async function scrapeItemFromDom(id) {
    const h1 = document.querySelector('h1');
    const descEl = document.querySelector('[itemprop="description"], [data-testid="item-description"]');
    if (descEl) {
      const more = [...descEl.querySelectorAll('button, a, span')].find((el) => /^\W*plus\W*$/i.test(el.textContent.trim()));
      if (more) { more.click(); await sleep(300); }
    }
    const priceEl = document.querySelector('[data-testid="item-price"]');
    let imgEls = [...document.querySelectorAll('img[data-testid^="item-photo"]')];
    if (!imgEls.length) {
      const stop = [...document.querySelectorAll('h2, h3')].find((h) => /similaire|articles du membre|autres articles/i.test(h.textContent));
      imgEls = [...document.querySelectorAll('img[src*="vinted.net"]')].filter((img) => {
        if (img.closest('a[href*="/items/"], a[href*="/member/"]')) return false;
        if (stop && stop.compareDocumentPosition(img) & Node.DOCUMENT_POSITION_FOLLOWING) return false;
        if (/avatar|\/f50|\/50x50/.test(img.currentSrc || img.src)) return false;
        return img.naturalWidth >= 200 || img.width >= 200;
      });
    }
    const photoUrls = [...new Set(imgEls.map((i) => i.currentSrc || i.src).filter(Boolean))];
    console.log('[Vinted Relist] source DOM', photoUrls.length, 'photos');
    return {
      id, title: h1 ? h1.textContent.trim() : document.title,
      description: descEl ? descEl.textContent.replace(/\W*plus\W*$/i, '').trim() : '',
      price: priceEl ? formatPrice(priceEl.textContent.replace(/[^\d,.]/g, '')) : '',
      brand: '', size: '', condition: '', color: '', ids: {}, stats: null, photoUrls,
    };
  }

  function formatPrice(raw) {
    const n = parseFloat(String(raw ?? '').replace(',', '.'));
    if (isNaN(n)) return '';
    return Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',');
  }

  // ------------------------------------------------- retraitement photo
  async function processPhoto(dataUrl) {
    const img = await loadImage(dataUrl);
    let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
    const cropPct = rand(0.05, 0.08);
    const dx = Math.round(sw * cropPct), dy = Math.round(sh * cropPct);
    switch (randInt(4)) {
      case 0: sx = dx; sw -= dx; break;
      case 1: sw -= dx; break;
      case 2: sy = dy; sh -= dy; break;
      default: sh -= dy;
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
    const w = Math.round(sw * scale), h = Math.round(sh * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');

    // rotation 0,4–1° + léger sur-cadrage pour ne pas révéler les coins
    const angle = rand(-1, 1) * Math.PI / 180;
    const over = 1.05;
    ctx.fillStyle = '#f3f3f3';
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    ctx.rotate(angle);
    ctx.drawImage(img, sx, sy, sw, sh, -w / 2 * over, -h / 2 * over, w * over, h * over);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // luminosité, contraste, température de couleur
    const brightness = rand(-8, 8), contrast = rand(0.97, 1.03), warm = rand(-6, 6);
    const im = ctx.getImageData(0, 0, w, h), d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = clamp((d[i] - 128) * contrast + 128 + brightness + warm);
      d[i + 1] = clamp((d[i + 1] - 128) * contrast + 128 + brightness);
      d[i + 2] = clamp((d[i + 2] - 128) * contrast + 128 + brightness - warm);
    }
    ctx.putImageData(im, 0, 0);
    return canvas.toDataURL('image/jpeg', rand(0.85, 0.93));
  }

  function loadImage(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image illisible')); i.src = src; });
  }

  // -------------------------------------------------------- historique
  async function getHistory() { const o = await chrome.storage.local.get(HISTORY_KEY); return o[HISTORY_KEY] || []; }
  async function setHistory(h) { await chrome.storage.local.set({ [HISTORY_KEY]: h }); }

  // ======================================================= PAGE /items/new
  async function initSellPage() {
    const { [STORAGE_KEY]: payload } = await chrome.storage.local.get(STORAGE_KEY);
    if (!payload) return;
    if (Date.now() - payload.createdAt > 24 * 3600 * 1000) return;
    if (document.getElementById('vr-panel')) return;
    buildPanel(payload);
    await sleep(1500);
    fillForm(payload);
  }

  function buildPanel(p) {
    const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const panel = document.createElement('div');
    panel.id = 'vr-panel';
    Object.assign(panel.style, {
      position: 'fixed', top: '90px', right: '16px', width: '310px', zIndex: 2147483647,
      background: '#fff', color: '#222', border: '1px solid #ddd', borderRadius: '10px',
      boxShadow: '0 6px 24px rgba(0,0,0,.15)', font: '13px/1.4 system-ui, sans-serif',
      padding: '12px 14px', maxHeight: '85vh', overflow: 'auto',
    });
    const meta = [p.brand && `Marque : ${p.brand}`, p.size && `Taille : ${p.size}`,
      p.condition && `État : ${p.condition}`, p.color && `Couleur : ${p.color}`]
      .filter(Boolean).map(esc).join('<br>');
    const deltaHtml = p.delta
      ? `<div style="margin:6px 0;padding:6px 8px;background:#eef9fa;border-radius:6px">
           Depuis la dernière republication (${p.delta.days} j) :
           <b>${p.delta.views >= 0 ? '+' : ''}${p.delta.views}</b> vues,
           <b>${p.delta.favourites >= 0 ? '+' : ''}${p.delta.favourites}</b> favoris</div>`
      : '';

    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
        <strong>Vinted Relist</strong>
        <button id="vr-close" type="button" title="Fermer" style="border:0;background:none;font-size:18px;cursor:pointer">×</button>
      </div>
      <div id="vr-status" style="color:#09b1ba;min-height:18px;margin-bottom:6px">Chargement du formulaire…</div>
      ${deltaHtml}
      <div style="margin-bottom:8px">${meta || '<em>Catégorie, marque, taille et état : à resélectionner à la main.</em>'}</div>
      <div style="margin-bottom:8px"><b>Titre</b> <button data-copy="title" type="button">copier</button><br>${esc(p.title)}</div>
      <div style="margin-bottom:8px"><b>Prix</b> <button data-copy="price" type="button">copier</button><br>${esc(p.price)} €</div>
      <div style="margin-bottom:8px"><b>Description</b> <button data-copy="description" type="button">copier</button>
        <div style="max-height:90px;overflow:auto;white-space:pre-wrap;color:#555;margin-top:2px">${esc(p.description)}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
        <button id="vr-fill" type="button">Remplir à nouveau</button>
        <button id="vr-del" type="button" style="color:#c00">Supprimer l'ancienne</button>
        <button id="vr-clear" type="button">Effacer</button>
      </div>
      <div style="margin-top:8px;font-size:12px">
        <a href="${esc(p.sourceUrl)}" target="_blank" rel="noopener">Ancienne annonce</a> — à supprimer une fois la nouvelle publiée.
      </div>`;

    panel.querySelectorAll('button[data-copy]').forEach((b) =>
      b.addEventListener('click', () => navigator.clipboard.writeText(p[b.dataset.copy] || '')));
    panel.querySelector('#vr-fill').addEventListener('click', () => fillForm(p));
    panel.querySelector('#vr-close').addEventListener('click', () => panel.remove());
    panel.querySelector('#vr-del').addEventListener('click', () => deleteOld(p));
    panel.querySelector('#vr-clear').addEventListener('click', async () => { await chrome.storage.local.remove(STORAGE_KEY); panel.remove(); });
    document.body.appendChild(panel);
  }

  const setSellStatus = (t) => { const s = document.getElementById('vr-status'); if (s) s.textContent = t; };

  async function deleteOld(p) {
    if (!confirm('Supprimer DÉFINITIVEMENT l’ancienne annonce ? Action irréversible — fais-le seulement une fois la nouvelle publiée.')) return;
    try {
      requestFlush(); await sleep(150);
      const r = await fetch(`/api/v2/items/${p.id}`, { method: 'DELETE', headers: { Accept: 'application/json', ...capturedHeaders } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      setSellStatus('Ancienne annonce supprimée.');
    } catch (e) {
      console.warn('[Vinted Relist] suppression KO', e);
      setSellStatus('Suppression auto impossible (' + e.message + ') — ouvre l’ancienne annonce pour la supprimer.');
      window.open(p.sourceUrl, '_blank');
    }
  }

  async function fillForm(p) {
    try {
      setSellStatus('Recherche du champ photos…');
      const fileInput = await waitFor(() => [...document.querySelectorAll('input[type="file"]')].find((i) => !i.accept || /image/i.test(i.accept)));
      if (fileInput) {
        setSellStatus('Ajout des photos…');
        const dt = new DataTransfer();
        p.photos.forEach((d, i) => dt.items.add(dataUrlToFile(d, `photo_${i + 1}.jpg`)));
        fileInput.files = dt.files;
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        await sleep(800);
      }
      setSellStatus('Remplissage du texte…');
      const titleEl = await waitFor(() => findField(['input[name="title"]', '#title', 'input[data-testid="title--input"]'], /titre/i, 'input'), 6000);
      if (titleEl) setNativeValue(titleEl, p.title);
      const descEl = await waitFor(() => findField(['textarea[name="description"]', '#description', 'textarea[data-testid="description--input"]'], /d[ée]cri/i, 'textarea'), 4000);
      if (descEl) setNativeValue(descEl, p.description);
      const priceEl = await waitFor(() => findField(['input[name="price"]', '#price', 'input[data-testid="price-input--input"]', 'input[inputmode="decimal"]'], /prix/i, 'input'), 4000);
      if (priceEl) setNativeValue(priceEl, p.price);

      // Best-effort sur les listes déroulantes recherchables (marque, taille).
      let combo = 0;
      if (p.brand) combo += (await tryCombobox(/marque/i, p.brand)) ? 1 : 0;
      if (p.size) combo += (await tryCombobox(/taille|pointure/i, p.size)) ? 1 : 0;

      const missing = [['photos', fileInput], ['titre', titleEl], ['description', descEl], ['prix', priceEl]].filter(([, el]) => !el).map(([n]) => n);
      setSellStatus(missing.length
        ? `Introuvable : ${missing.join(', ')} — copie depuis le panneau. Envoie-moi le DOM du champ pour fiabiliser.`
        : `Pré-rempli${combo ? ` (+${combo} liste)` : ''}. Vérifie catégorie / marque / taille / état, retouche, puis publie.`);
    } catch (e) {
      console.error('[Vinted Relist]', e);
      setSellStatus('Erreur : ' + e.message);
    }
  }

  // liste déroulante recherchable : ouvrir, taper la valeur, cliquer la 1re option
  async function tryCombobox(labelRe, value) {
    try {
      const input = findField([], labelRe, 'input');
      if (!input) return false;
      input.focus();
      setNativeValue(input, value);
      await sleep(600);
      const opt = [...document.querySelectorAll('[role="option"], li[role="option"], [data-testid*="option"]')]
        .find((o) => o.offsetParent !== null && o.textContent.trim().length);
      if (opt) { opt.click(); await sleep(300); return true; }
    } catch (_) {}
    return false;
  }

  // ---------------------------------------------------------------- utils
  async function waitFor(fn, timeout = 12000, step = 300) {
    const end = Date.now() + timeout;
    while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(step); }
    return null;
  }
  function findField(selectors, labelRe, tag) {
    for (const s of selectors) { const el = document.querySelector(s); if (el) return el; }
    const cands = [...document.querySelectorAll(tag)].filter((el) => el.type !== 'file' && el.type !== 'hidden' && el.offsetParent !== null);
    for (const el of cands) {
      const lab = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : el.closest('label');
      const txt = [el.placeholder, el.getAttribute('aria-label'), lab && lab.textContent, el.name].filter(Boolean).join(' ');
      if (labelRe.test(txt)) return el;
    }
    return null;
  }
  function setNativeValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    el.focus(); setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
  }
  function dataUrlToFile(dataUrl, name) {
    const [meta, b64] = dataUrl.split(',');
    const mime = (meta.match(/data:(.*?);/) || [])[1] || 'image/jpeg';
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], name, { type: mime, lastModified: Date.now() });
  }
})();
