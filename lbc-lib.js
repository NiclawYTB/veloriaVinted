// Leboncoin : préparation d'une annonce et suivi des deux plateformes. Fonctions pures, testées sous Node.
// AUCUNE requête Leboncoin n'est connue ni utilisée (voir AGENTS.md) : on prépare les textes et les photos,
// l'utilisateur dépose lui-même l'annonce, et on note localement où chaque objet est en vente.
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const DEPOSIT_URL = 'https://www.leboncoin.fr/deposer-une-annonce';
  const DEFAULTS = { markup: 0, rounding: 'euro', photos: 10, hashtags: true, footer: '' };
  const STATUSES = { prepared: 'Préparée', online: 'En ligne', sold: 'Vendue', removed: 'Retirée' };
  const ID_RE = /^\d{1,32}$/;
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  // « 25,50 », « 25.50 » (pavé numérique), « 25€50 », « 1 200 € », « 1.200,50 ». Tout le reste (« 25 50 ») est refusé, jamais deviné.
  function readAmount(text) {
    const m = /^(\d+|\d{1,3}(?:[ .\u00a0\u202f]\d{3})+)(?:[.,](\d{1,2})|€(\d{2}))?$/.exec(String(text).trim().replace(/\s*€$/, ''));
    return m ? Number(m[1].replace(/\D/g, '') + '.' + (m[2] || m[3] || '0')) : NaN;
  }
  const money = (v) => { const n = typeof v === 'string' ? readAmount(v) : typeof v === 'number' ? v : NaN; return Number.isFinite(n) && n >= 0 && n <= 1e6 ? Math.round(n * 100) / 100 : null; };
  const clamp = (v, min, max, def) => (v !== '' && v != null && Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : def);

  function normalizeSettings(raw) {
    const s = isObject(raw) ? raw : {};
    return {
      markup: clamp(s.markup, -50, 200, DEFAULTS.markup),
      rounding: ['none', 'euro', 'five'].includes(s.rounding) ? s.rounding : DEFAULTS.rounding,
      photos: clamp(s.photos, 1, 20, DEFAULTS.photos),
      hashtags: typeof s.hashtags === 'boolean' ? s.hashtags : DEFAULTS.hashtags,
      footer: typeof s.footer === 'string' ? s.footer.replace(/\r\n?/g, '\n').trim().slice(0, 1000) : DEFAULTS.footer,
    };
  }

  // Prix proposé sur Leboncoin : prix Vinted ± marge, arrondi vers le haut (jamais moins que la règle demandée).
  function price(vinted, settings) {
    const base = money(vinted);
    if (base == null) return null;
    const s = normalizeSettings(settings);
    const raw = Math.round(base * (100 + s.markup)) / 100;
    if (s.rounding === 'euro') return Math.ceil(raw - 1e-9);
    if (s.rounding === 'five') return Math.ceil(raw / 5 - 1e-9) * 5;
    return raw;
  }

  // Les hashtags Vinted n'ont pas de sens ailleurs. « #1 » ou « C# » ne sont pas des hashtags.
  function describe(text, settings) {
    const s = normalizeSettings(settings);
    let out = String(text || '').replace(/\r\n?/g, '\n');
    if (s.hashtags) out = out.replace(/(^|\s)(?:#(?=[^\s#]*\p{L})[\p{L}\p{N}_-]+)+/gu, '$1');
    out = out.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return s.footer ? (out ? out + '\n\n' + s.footer : s.footer) : out;
  }

  const photoUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)vinted\.net$/.test(x.hostname) ? x.href : null; } catch (_) { return null; } };

  // item : annonce du panel. page : { description, photos: [{id,url}] } lue sur « Modifier », ou null.
  function buildKit(item, page, settings) {
    const s = normalizeSettings(settings);
    const full = isObject(item.fullSize) ? item.fullSize : {};
    const listed = page && Array.isArray(page.photos) ? page.photos.map((p) => full[p.id] || p.url) : [];
    const photos = (listed.length ? listed : Object.values(full).length ? Object.values(full) : [item.thumb]).map(photoUrl).filter(Boolean);
    return {
      itemId: String(item.id), title: String(item.title || '').trim(), price: price(item.price, s),
      description: describe(page && page.description, s), photos: [...new Set(photos)].slice(0, s.photos),
    };
  }

  // Kit reçu par le service worker ou la page de dépôt : seulement ce qui est attendu.
  function cleanKit(raw) {
    if (!isObject(raw) || !ID_RE.test(String(raw.itemId))) return null;
    const title = String(raw.title || '').trim().slice(0, 200);
    if (!title) return null;
    return {
      itemId: String(raw.itemId), title, price: money(raw.price), description: String(raw.description || '').trim().slice(0, 10000),
      photos: (Array.isArray(raw.photos) ? raw.photos : []).map(photoUrl).filter(Boolean).slice(0, 20),
    };
  }

  // Points à relire avant de déposer.
  function warnings(kit) {
    const out = [];
    if (/vinted/i.test(kit.title + ' ' + kit.description)) out.push('Le texte cite « Vinted » : retire-le, ça n’a pas de sens sur Leboncoin.');
    if (!kit.description) out.push('Description vide.');
    if (kit.price == null) out.push('Prix manquant.');
    if (!kit.photos.length) out.push('Aucune photo.');
    return out;
  }

  // Lien d'une annonce Leboncoin, sans ses paramètres de suivi. null si ce n'est pas leboncoin.fr.
  function cleanUrl(value) {
    const t = String(value || '').trim();
    if (!t) return '';
    try {
      const u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t);
      if (!/^(www\.)?leboncoin\.fr$/.test(u.hostname) || !/\d{6,}/.test(u.pathname)) return null;
      return 'https://www.leboncoin.fr' + u.pathname;
    } catch (_) { return null; }
  }

  function cleanAds(value) {
    if (!isObject(value)) return { value: {}, skipped: 0, invalid: value != null };
    const out = {}; let skipped = 0;
    for (const [id, a] of Object.entries(value)) {
      if (!ID_RE.test(id) || !isObject(a) || !Object.prototype.hasOwnProperty.call(STATUSES, a.status)) { skipped++; continue; }
      out[id] = {
        itemId: id, title: String(a.title || '').slice(0, 200), price: money(a.price), vintedPrice: money(a.vintedPrice), status: a.status,
        url: cleanUrl(a.url) || '', at: Number(a.at) > 0 ? Number(a.at) : 0, updatedAt: Number(a.updatedAt) > 0 ? Number(a.updatedAt) : 0,
      };
    }
    return { value: out, skipped };
  }

  function patchAd(ads, id, patch, now) {
    const cur = cleanAds(ads).value, old = cur[String(id)];
    const next = { at: now, ...old, ...patch, updatedAt: now };
    if (next.status === 'online' && (!old || old.status !== 'online')) next.at = now;
    return cleanAds({ ...cur, [String(id)]: next }).value;
  }
  function removeAd(ads, id) { const out = { ...cleanAds(ads).value }; delete out[String(id)]; return out; }

  // Une republication donne un nouveau numéro : on suit le brouillon issu de l'annonce, puis le suivant.
  // Toutes les annonces connues du même objet, de la plus ancienne à la plus récente. Une étape absente (annonce
  // supprimée, brouillon jeté) n'arrête pas la recherche : une même annonce peut avoir donné plusieurs brouillons.
  function chain(id, byId, drafts) {
    const next = new Map();
    for (const d of Array.isArray(drafts) ? drafts : []) if (d && d.oldId != null && d.draftId != null) { const k = String(d.oldId); if (!next.has(k)) next.set(k, []); next.get(k).push(String(d.draftId)); }
    const seen = new Set([String(id)]);
    for (const cur of seen) for (const n of next.get(cur) || []) seen.add(n); // un Set se parcourt avec ce qu'on y ajoute
    return [...seen].map((x) => byId.get(x)).filter(Boolean);
  }
  function currentItem(id, byId, drafts) {
    const list = chain(id, byId, drafts);
    return list.filter((it) => it.status !== 'draft').pop() || list[0] || null; // l'ancienne reste la référence tant que la nouvelle est un brouillon
  }

  const same = (a, b) => a != null && b != null && Math.abs(a - b) < 0.005;
  // Une ligne par annonce suivie, avec ce qu'il faut faire. « partial » : lecture Vinted incomplète, on ne conclut rien d'une absence.
  function overview({ ads, items = [], drafts = [], partial = false }) {
    const byId = new Map(items.map((it) => [String(it.id), it]));
    const order = { double: 0, reserved: 1, missing: 2, price: 3 };
    return Object.values(cleanAds(ads).value).map((ad) => {
      const all = chain(ad.itemId, byId, drafts), having = (...st) => all.filter((it) => st.includes(it.status)).pop();
      // L'ancienne annonce peut se vendre alors que la nouvelle est encore en ligne : la vente l'emporte.
      const item = (ad.status === 'online' ? having('sold') || having('reserved') : ad.status === 'sold' ? having('online', 'reserved') : null) || currentItem(ad.itemId, byId, drafts);
      let action = null;
      if (ad.status === 'online') {
        if (item && item.status === 'sold') action = 'double';
        else if (item && item.status === 'reserved') action = 'reserved';
        else if (!item && items.length && !partial) action = 'missing';
        else if (item && ad.vintedPrice != null && item.price != null && !same(item.price, ad.vintedPrice)) action = 'price';
      } else if (ad.status === 'sold' && item && (item.status === 'online' || item.status === 'reserved')) action = 'vinted';
      return { ...ad, item, action };
    }).sort((a, b) => rank(a, order) - rank(b, order) || b.updatedAt - a.updatedAt);
  }
  // Le lien ancien → nouveau numéro (vr_drafts) est limité et n'est pas sauvegardé : une fois la nouvelle annonce vue en
  // ligne et l'ancienne disparue, le suivi passe sous le nouveau numéro. Renvoie null s'il n'y a rien à changer.
  function migrate({ ads, items = [], drafts = [], partial = false }) {
    if (partial || !items.length) return null;
    const cur = cleanAds(ads).value, byId = new Map(items.map((it) => [String(it.id), it])), out = { ...cur };
    let changed = false;
    for (const ad of Object.values(cur)) {
      if (byId.has(ad.itemId)) continue;
      const it = currentItem(ad.itemId, byId, drafts);
      if (!it || it.status === 'draft') continue;
      const id = String(it.id);
      // Une fiche « En ligne » n'est jamais remplacée par une simple préparation.
      if (!out[id] || (ad.status === 'online' && out[id].status === 'prepared') || (out[id].updatedAt < ad.updatedAt && !(out[id].status === 'online' && ad.status === 'prepared'))) out[id] = { ...ad, itemId: id };
      delete out[ad.itemId];
      changed = true;
    }
    return changed ? out : null;
  }
  const rank = (r, order) => (r.action === 'vinted' ? 0 : r.action ? order[r.action] : r.status === 'prepared' ? 4 : r.status === 'online' ? 5 : 6);

  function summary(rows) {
    const online = rows.filter((r) => r.status === 'online');
    return {
      online: online.length, value: Math.round(online.reduce((n, r) => n + (r.price || 0), 0) * 100) / 100,
      prepared: rows.filter((r) => r.status === 'prepared').length, sold: rows.filter((r) => r.status === 'sold').length,
      // Le même objet encore en vente d'un côté alors qu'il est vendu de l'autre.
      urgent: rows.filter((r) => r.action === 'double' || r.action === 'vinted').length,
    };
  }

  // Annonces Vinted pas encore déposées : les endormies d'abord, puis les plus chères.
  function candidates({ rows, items = [], staleIds = [], q = '' }) {
    const stale = new Set(staleIds.map(String));
    const taken = new Set(rows.filter((r) => r.status !== 'removed').flatMap((r) => [r.itemId, r.item && String(r.item.id)]));
    const text = String(q).trim().toLocaleLowerCase('fr');
    return items.filter((it) => it.status === 'online' && !taken.has(String(it.id)) && (!text || (it.title + ' ' + it.brand).toLocaleLowerCase('fr').includes(text)))
      .map((it) => ({ ...it, stale: stale.has(String(it.id)) }))
      .sort((a, b) => b.stale - a.stale || (b.price || 0) - (a.price || 0));
  }

  const api = { DEPOSIT_URL, DEFAULTS, STATUSES, readAmount, money, normalizeSettings, price, describe, buildKit, cleanKit, warnings, cleanUrl, cleanAds, patchAd, removeAd, chain, currentItem, migrate, overview, summary, candidates };
  if (isNode) module.exports = api;
  else root.VPLbc = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
