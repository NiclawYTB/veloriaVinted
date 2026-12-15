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
      if (f.status && f.status !== 'all' && it.status !== f.status) return false;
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
    }[f.sort];
    if (by) out = out.slice().sort(by);
    return out;
  }

  const money = (n) => (n == null ? '—' : `${n.toFixed(2).replace('.', ',')} €`);

  const api = { PER_PAGE, MAX_PAGES, wardrobeUrl, normalizeItem, hasNextPage, mergeItems, stats, filterSort, money, statusOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
