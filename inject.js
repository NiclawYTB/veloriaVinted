// Vinted Relist — intercepteur (monde MAIN)
// But : Vinted signe ses propres appels /api/v2 avec des en-têtes custom
// (x-csrf-token, x-anon-id…) qu'un fetch d'extension n'a pas → 401/403.
// Ici on tourne dans le contexte de la page, on capte ces en-têtes (+ locale) ET
// les réponses JSON des articles (penderie : toutes les photos en grande taille,
// vues, favoris, can_edit / is_draft pour savoir lesquelles sont à toi), puis on
// les transmet au content script. Le contenu du brouillon n'en vient pas (il est lu
// dans le flux de la page par le service worker) ; seules les adresses grande taille
// des photos en viennent, et le service worker n'accepte que *.vinted.net.

(() => {
  const TAG = '__VR__';
  const REQ = '__VR_REQ__';
  const buffer = { headers: {}, items: {} };

  const post = (payload) => {
    try { window.postMessage({ source: TAG, ...payload }, location.origin); } catch (_) {}
  };
  const isApi = (url) => typeof url === 'string' && url.indexOf('/api/v2/') !== -1;

  const keepHeaders = (obj) => {
    let touched = false;
    for (const k in obj) {
      const lk = String(k).toLowerCase();
      if (lk.indexOf('x-') === 0 || lk === 'authorization' || lk === 'locale') { buffer.headers[lk] = obj[k]; touched = true; }
    }
    if (touched) post({ type: 'headers', headers: buffer.headers });
  };

  const headersToObj = (h) => {
    const o = {};
    if (!h) return o;
    if (typeof Headers !== 'undefined' && h instanceof Headers) { h.forEach((v, k) => (o[k] = v)); }
    else if (Array.isArray(h)) { h.forEach(([k, v]) => (o[k] = v)); }
    else Object.assign(o, h);
    return o;
  };

  const cacheFromJson = (j) => {
    if (!j || typeof j !== 'object') return;
    let arr = [];
    if (Array.isArray(j.items)) arr = j.items;
    else if (j.item) arr = [j.item];
    else if (j.id && j.photos) arr = [j];
    for (const it of arr) {
      if (it && it.id && it.photos) {
        buffer.items[String(it.id)] = it;
        post({ type: 'item', id: String(it.id), item: it });
      }
    }
  };

  // ---- fetch ----
  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    let url;
    try {
      url = typeof input === 'string' ? input : (input && input.url);
      if (isApi(url)) keepHeaders(headersToObj((init && init.headers) || (input && input.headers)));
    } catch (_) {}
    const p = origFetch.apply(this, arguments);
    try {
      if (isApi(url)) {
        p.then((res) => { res.clone().json().then(cacheFromJson).catch(() => {}); }).catch(() => {});
      }
    } catch (_) {}
    return p;
  };

  // ---- XHR ----
  const XP = XMLHttpRequest.prototype;
  const origOpen = XP.open, origSend = XP.send, origSet = XP.setRequestHeader;
  XP.open = function (m, url) { this.__vrUrl = url; this.__vrH = {}; return origOpen.apply(this, arguments); };
  XP.setRequestHeader = function (k, v) { try { if (this.__vrH) this.__vrH[k] = v; } catch (_) {} return origSet.apply(this, arguments); };
  XP.send = function () {
    try { if (isApi(this.__vrUrl)) keepHeaders(this.__vrH || {}); } catch (_) {}
    this.addEventListener('load', () => {
      try { if (isApi(this.__vrUrl) && this.responseText) cacheFromJson(JSON.parse(this.responseText)); } catch (_) {}
    });
    return origSend.apply(this, arguments);
  };

  // ---- rejeu (le content script arrive après le premier appel de la page) ----
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== REQ) return;
    post({ type: 'flush', headers: buffer.headers, items: buffer.items });
  });

  post({ type: 'ready' });
})();
