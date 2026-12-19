// Vinted Relist — panel : fonctions pures (aucun accès réseau ni DOM), testées sous Node : npm test
// Données : GET /api/v2/users/current (user.id) puis GET /api/v2/wardrobe/{uid}/items?page=N&per_page=20&order=relevance
// (format relevé dans les HAR : items[] avec can_edit, is_draft, is_closed, is_reserved, photos[], price{amount},
//  view_count, favourite_count, brand/size/status en texte).
(function (root) {
  const PER_PAGE = 20;
  const MAX_PAGES = 60; // 1 200 annonces au plus

  const wardrobeUrl = (origin, uid, page) =>
    `${origin}/api/v2/wardrobe/${encodeURIComponent(uid)}/items?page=${page}&per_page=${PER_PAGE}&order=relevance`;

  const txt = (v) => (v == null ? '' : typeof v === 'object' ? String(v.title || v.name || '') : String(v));

  function statusOf(it) {
    if (it.is_draft) return 'draft';
    if (it.is_closed) return 'sold';
    if (it.is_reserved) return 'reserved';
    if (it.is_hidden) return 'hidden';
    return 'online';
  }

  // Photos grande taille (comme la sélection du profil) : la republication s'en sert si elle les a.
  function fullSizeOf(photos) {
    const o = {};
    for (const p of photos) if (p && p.id != null && typeof p.full_size_url === 'string' && /^https:\/\/[^/]*vinted\.net\//.test(p.full_size_url)) o[p.id] = p.full_size_url;
    return o;
  }

  // Annonce brute -> forme compacte gardée dans le stockage.
  function normalizeItem(it, origin) {
    const photos = Array.isArray(it.photos) ? it.photos : [];
    const p0 = photos[0] || {};
    const thumbs = p0.thumbnails || [];
    const thumb = (thumbs.find((t) => t.type === 'thumb310x430') || thumbs.find((t) => t.type === 'thumb150x210') || {}).url || p0.url || null;
    const amount = it.price == null ? NaN : typeof it.price === 'object' ? Number(it.price.amount) : Number(it.price);
    const id = String(it.id);
    const rel = typeof it.url === 'string' && it.url ? it.url : `/items/${id}`;
    return {
      id,
      title: String(it.title || ''),
      price: Number.isFinite(amount) ? amount : null,
      currency: (it.price && it.price.currency_code) || it.currency || 'EUR',
      thumb,
      photoCount: photos.length,
      brand: txt(it.brand_title || it.brand),
      size: txt(it.size_title || it.size),
      condition: txt(it.status),
      views: Number(it.view_count) || 0,
      favourites: Number(it.favourite_count) || 0,
      status: statusOf(it),
      url: /^https?:/.test(rel) ? rel : origin + (rel.startsWith('/') ? rel : '/' + rel),
      canEdit: it.can_edit !== false,
      fullSize: fullSizeOf(photos),
    };
  }

  // Une page de penderie : faut-il demander la suivante ?
  function hasNextPage(json, page, got) {
    const p = json && json.pagination;
    if (p && Number(p.total_pages) > 0) return page < Number(p.total_pages) && page < MAX_PAGES;
    return got >= PER_PAGE && page < MAX_PAGES;
  }

  // Fusionne en gardant l'ordre de Vinted et sans doublon.
  function mergeItems(list, more) {
    const seen = new Set(list.map((x) => x.id));
    const out = list.slice();
    for (const x of more) if (!seen.has(x.id)) { seen.add(x.id); out.push(x); }
    return out;
  }

  function stats(items) {
    const s = { total: items.length, online: 0, draft: 0, reserved: 0, sold: 0, hidden: 0, value: 0, views: 0, favourites: 0 };
    for (const it of items) {
      s[it.status] = (s[it.status] || 0) + 1;
      if (it.status === 'online') { s.value += it.price || 0; s.views += it.views; s.favourites += it.favourites; }
    }
    s.value = Math.round(s.value * 100) / 100;
    return s;
  }

  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  // f = { q, status: 'all'|'online'|…, sort: 'vinted'|'price-asc'|'price-desc'|'views'|'favourites'|'title' }
  function filterSort(items, f = {}) {
    const words = norm(f.q).split(/\s+/).filter(Boolean);
    let out = items.filter((it) => {
      if (f.status === 'stale') { if (!it.stale) return false; }
      else if (f.status && f.status !== 'all' && it.status !== f.status) return false;
      if (!words.length) return true;
      const hay = norm(`${it.title} ${it.brand} ${it.size} ${it.condition}`);
      return words.every((w) => hay.includes(w));
    });
    const by = {
      'price-asc': (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity),
      'price-desc': (a, b) => (b.price ?? -1) - (a.price ?? -1),
      views: (a, b) => b.views - a.views,
      favourites: (a, b) => b.favourites - a.favourites,
      title: (a, b) => a.title.localeCompare(b.title, 'fr'),
      age: (a, b) => (b.age ?? -1) - (a.age ?? -1),
      gain: (a, b) => (b.gain ?? -Infinity) - (a.gain ?? -Infinity),
    }[f.sort];
    if (by) out = out.slice().sort(by);
    return out;
  }

  // ------------------------------------------------------------------ suivi entre deux lectures
  const DAY = 864e5;

  // Première fois qu'on voit chaque annonce (le site ne donne pas sa date de mise en ligne).
  function updateSeen(seen, items, now) {
    const out = {};
    for (const it of items) out[it.id] = (seen && seen[it.id]) || now;
    return out;
  }

  // Vues et favoris à chaque lecture : { at, views: {id: n}, favourites: {id: n} }.
  function snapshot(items, now) {
    const views = {}, favourites = {};
    for (const it of items) { views[it.id] = it.views; favourites[it.id] = it.favourites; }
    return { at: now, views, favourites };
  }

  // Historique des lectures : une photo par jour (la dernière du jour la remplace), 45 jours au plus.
  const dayOf = (ms) => { const d = new Date(ms); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
  function pushSnapshot(snaps, items, now) {
    const st = stats(items);
    const snap = { ...snapshot(items, now), day: dayOf(now), totals: { online: st.online, value: st.value, views: st.views, favourites: st.favourites } };
    const list = (snaps || []).filter((x) => x && x.day !== snap.day);
    list.push(snap);
    return list.sort((a, b) => a.at - b.at).slice(-45);
  }
  // Point de comparaison : la dernière lecture d'au moins 20 h avant `now`.
  function baseline(snaps, now) {
    const old = (snaps || []).filter((x) => x && x.at <= now - 20 * 3600e3);
    return old.length ? old[old.length - 1] : null;
  }

  // Écart avec la lecture précédente, annonce par annonce (null si elle n'y était pas).
  function gains(prev, items) {
    const out = {};
    if (!prev || !prev.views) return out;
    for (const it of items) {
      if (prev.views[it.id] == null) continue;
      out[it.id] = { views: it.views - prev.views[it.id], favourites: it.favourites - (prev.favourites[it.id] || 0) };
    }
    return out;
  }

  // Dernière republication connue de chaque annonce, d'après l'historique de l'extension
  // (vr_history : { id, at, draftId }). Le brouillon publié garde son numéro : sa date
  // de republication compte aussi pour lui.
  function lastRelist(history) {
    const out = {};
    for (const h of history || []) {
      if (!h || !h.at || h.uncertain) continue;
      const t = Date.parse(h.at);
      if (!Number.isFinite(t)) continue;
      for (const id of [h.id, h.draftId]) if (id != null && !(out[id] >= t)) out[id] = t;
    }
    return out;
  }

  // Annonce « endormie » : en ligne depuis au moins `days` jours (depuis sa dernière
  // republication, sinon depuis qu'on la voit) et avec peu de favoris.
  function staleInfo(it, { relistAt, seenAt, now, days = 14, maxFav = 2 }) {
    if (it.status !== 'online') return null;
    const since = relistAt || seenAt;
    if (!since) return null;
    const age = Math.floor((now - since) / DAY);
    return { age, from: relistAt ? 'relist' : 'seen', stale: age >= days && it.favourites <= maxFav };
  }

  // Marques des annonces en ligne : nombre, valeur, vues et favoris moyens.
  function brandStats(items, limit = 8) {
    const m = new Map();
    for (const it of items) {
      if (it.status !== 'online') continue;
      const k = it.brand || 'Sans marque';
      const b = m.get(k) || { brand: k, count: 0, value: 0, views: 0, favourites: 0 };
      b.count++; b.value += it.price || 0; b.views += it.views; b.favourites += it.favourites;
      m.set(k, b);
    }
    return [...m.values()].map((b) => ({ ...b, value: Math.round(b.value * 100) / 100, avgViews: Math.round(b.views / b.count), avgFav: Math.round((b.favourites / b.count) * 10) / 10 }))
      .sort((a, b) => b.count - a.count || b.value - a.value).slice(0, limit);
  }

  // Ce que le service worker attend pour un lot (même forme que la sélection du profil).
  function relistPayload(it) {
    return {
      id: it.id, title: it.title, thumb: it.thumb, fullSize: it.fullSize || {},
      price: it.price == null ? null : money(it.price),
      stats: { views: it.views, favourites: it.favourites },
    };
  }

  // Brouillons à valider (panel). Un brouillon publié à la main sur Vinted (ou vendu, masqué…) n'est plus
  // un brouillon : on se fie à son état dans ta liste, pas seulement au marqueur posé par « Accepter ».
  // Publié depuis le panel : gardé 1 h pour montrer le résultat. Absent de la liste : gardé (état inconnu).
  function pendingDrafts(drafts, items, now) {
    const byId = new Map((Array.isArray(items) ? items : []).map((it) => [String(it.id), it]));
    return (Array.isArray(drafts) ? drafts : []).filter((d) => {
      if (!d || d.dismissed || !(d.at > now - 7 * 864e5)) return false;
      if (d.published) return now - (d.publishedAt || 0) < 3600e3;
      const it = byId.get(String(d.draftId));
      return !it || it.status === 'draft';
    });
  }

  // Doublons : la nouvelle version est en ligne (publiée à la main sur Vinted, ou suppression auto
  // refusée) mais l'ancienne l'est encore. Le panel propose alors « Supprimer l'ancienne » (sur clic).
  // Jamais une ancienne vendue, réservée ou masquée : seulement « online ».
  function oldStillOnline(drafts, items, now) {
    const byId = new Map((Array.isArray(items) ? items : []).map((it) => [String(it.id), it]));
    return (Array.isArray(drafts) ? drafts : []).filter((d) => {
      if (!d || d.dismissed || d.deleted || !(d.at > now - 30 * 864e5)) return false;
      if (d.autoDelete && !d.deleteError) return false; // le panel la supprime tout seul à l'actualisation
      const neu = byId.get(String(d.draftId)), old = byId.get(String(d.oldId));
      return !!neu && neu.status !== 'draft' && !!old && old.status === 'online';
    });
  }

  const money = (n) => (n == null ? '—' : `${n.toFixed(2).replace('.', ',')} €`);

  const api = { PER_PAGE, MAX_PAGES, wardrobeUrl, normalizeItem, hasNextPage, mergeItems, stats, filterSort, money, statusOf,
    updateSeen, snapshot, pushSnapshot, baseline, gains, lastRelist, staleInfo, brandStats, relistPayload, pendingDrafts, oldStillOnline };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
