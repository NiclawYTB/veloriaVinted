// Diagnostic : état, stockage, qualité des données et rapport d'aide. Fonctions pures, testées sous Node.
// Ne corrige et ne supprime rien : il compte, explique et dit où aller. Le rapport ne contient que des
// libellés fixes, des tailles, des nombres et des erreurs expurgées (voir scrub et maskKnown).
// Chargé AVANT les autres modules (capture d'erreurs) : leurs bibliothèques sont donc lues à l'appel, pas au chargement.
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const dep = (name, file) => (isNode ? require(file) : root[name]);
  const Sales = () => dep('VPSales', './sales-lib.js');
  const Lbc = () => dep('VPLbc', './lbc-lib.js');
  const Inv = () => dep('VPInventory', './inventory-lib.js');
  const Stock = () => dep('VPStock', './stock-lib.js');
  const Tags = () => dep('VPListingTags', './listing-tags-lib.js');
  const Panel = () => dep('VPLib', './panel-lib.js');

  const DAY = 864e5;
  const MAX_ERRORS = 20;
  const BACKUP_DAYS = 30;
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const time = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  // ------------------------------------------------------------------ erreurs expurgées
  // Du premier guillemet ouvrant au DERNIER fermant (ou à la fin si le texte est coupé) : on préfère trop masquer.
  const isWord = (c) => !!c && /[\p{L}\p{N}]/u.test(c);
  function hideQuoted(s, open, close) {
    const apostrophe = open === "'"; // « l'annonce » n'ouvre pas une citation
    let start = s.indexOf(open);
    while (apostrophe && start > 0 && isWord(s[start - 1])) start = s.indexOf(open, start + 1);
    if (start < 0) return s;
    let end = s.lastIndexOf(close);
    while (apostrophe && end > start && isWord(s[end + 1])) end = s.lastIndexOf(close, end - 1);
    return s.slice(0, start) + '[texte]' + (end > start ? s.slice(end + 1) : '');
  }
  const PATTERNS = [
    [/\S+@\S+\.\S+/g, '[email]'],
    [/@[\p{L}\p{N}_.-]+/gu, '[compte]'],
    [/[a-z][a-z\d+.-]*:\/\/\S*/gi, '[lien]'],
    [/\b(?:data|blob|mailto|javascript|file):\S+/gi, '[lien]'],
    [/\bwww\.\S+/gi, '[lien]'],
    [/(?:[\p{L}\p{N}_-]+\.)+[a-z]{2,}\/\S*/giu, '[lien]'],
    [/\b[a-z]:\\.*/gi, '[chemin]'],
    [/\/(?:home|users)\/.*/gi, '[chemin]'],
    [/\bbearer\s+\S+/gi, '[jeton]'],
    [/\b(?:token|key|clé|csrf|cookie|session|password)\s*[:=]\s*\S+/giu, '[jeton]'],
    [/\br8_\w*/gi, '[jeton]'],
    [/(?=[\p{L}\p{N}_-]*\p{N})(?=[\p{L}\p{N}_-]*\p{L})[\p{L}\p{N}_-]{6,}/gu, '[jeton]'], // lettres et chiffres mêlés
    [/[\p{L}\p{N}_-]{28,}/gu, '[jeton]'],
    [/\d[\d\s.,]*(?:€|EUR\b|euros?\b)/gi, '[montant]'],
  ];
  function scrub(text) {
    let s = String(text == null ? '' : text).slice(0, 4000).replace(/\s+/g, ' ');
    for (const [o, c] of [['«', '»'], ['“', '”'], ['"', '"'], ['`', '`'], ['‘', '’'], ["'", "'"]]) s = hideQuoted(s, o, c);
    for (const [re, by] of PATTERNS) s = s.replace(re, by);
    // Tous les nombres partent, pas seulement les longs : un prix en a deux ou trois. Seul un code « HTTP 403 » reste.
    s = s.replace(/\bHTTP [1-5]\d\d\b(?![\d.,])|\d(?:[\d.,/:\s-]*\d)?/g, (m) => (m[0] === 'H' ? m : '[nombre]'));
    return s.trim().slice(0, 200);
  }

  const FILE_RE = /^[a-z][a-z-]{0,40}\.(?:js|html)$/;
  const NAME_RE = /^(?:[A-Z][A-Za-z]{1,30})?(?:Error|Exception)$/;
  const fileName = (v) => { const f = String(v || '').split(/[?#]/)[0].split('/').pop(); return FILE_RE.test(f) ? f : ''; };
  const count = (v) => (Number.isSafeInteger(v) && v > 0 ? Math.min(v, 1e6) : null);

  // Erreur telle qu'elle est gardée : type, message expurgé, fichier et ligne du code de l'extension.
  function cleanError(raw) {
    if (!isObject(raw)) return null;
    const at = time(raw.at);
    if (!at) return null;
    const file = fileName(raw.file);
    return {
      at, name: NAME_RE.test(raw.name) ? raw.name : 'Erreur', message: scrub(raw.message) || 'sans message',
      file, line: file ? count(raw.line) : null, count: count(raw.count) || 1,
      version: /^\d[\d.]{0,19}$/.test(raw.version) ? raw.version : '',
    };
  }
  // error : ce qui a été levé (souvent une Error, parfois n'importe quoi). where : { file, line } si le navigateur les donne.
  function describeError(error, where, now, version) {
    const isErr = !!error && typeof error === 'object';
    const stack = isErr && typeof error.stack === 'string' ? /([^\s/()]+\.(?:js|html)):(\d+):\d+/.exec(error.stack) : null;
    const file = fileName(where && where.file);
    return cleanError({
      at: now, version, name: isErr ? String(error.name || '') : '',
      message: isErr ? error.message : typeof error === 'string' ? error : '',
      file: file || (stack && stack[1]), line: file ? where.line : stack && Number(stack[2]),
    });
  }
  // La même erreur en boucle compte une fois, avec son nombre de répétitions. 20 au plus, les plus récentes.
  function addError(errors, entry) {
    const list = cleanErrors(errors), e = cleanError(entry);
    if (!e) return list;
    const same = (x) => x.name === e.name && x.message === e.message && x.file === e.file && x.line === e.line && x.version === e.version;
    const old = list.find(same);
    return [...list.filter((x) => x !== old), old ? { ...e, count: old.count + 1 } : e].slice(-MAX_ERRORS);
  }
  const cleanErrors = (v) => (Array.isArray(v) ? v : []).map(cleanError).filter(Boolean).slice(-MAX_ERRORS);

  // vp_health : { backupAt, ignored: { clé de problème: date }, errors: [] }
  function cleanHealth(raw) {
    const h = isObject(raw) ? raw : {}, ignored = {};
    for (const k of ISSUE_KEYS) if (isObject(h.ignored) && own(h.ignored, k) && time(h.ignored[k])) ignored[k] = h.ignored[k];
    return { backupAt: time(h.backupAt), ignored, errors: cleanErrors(h.errors) };
  }
  function setIgnored(health, key, on, now) {
    const h = cleanHealth(health), ignored = { ...h.ignored };
    if (on && ISSUE_KEYS.includes(key)) ignored[key] = now; else delete ignored[key];
    return { ...h, ignored };
  }

  // ------------------------------------------------------------------ état
  function browserName(ua) {
    const s = String(ua || '');
    const b = [['Opera', /\bOPR\/(\d+)/], ['Edge', /\bEdg\/(\d+)/], ['Firefox', /\bFirefox\/(\d+)/], ['Chrome', /Chrome\/(\d+)/]].find(([, re]) => re.test(s));
    const os = [['Windows', /Windows/], ['Android', /Android/], ['ChromeOS', /CrOS/], ['macOS', /Mac OS X/], ['Linux', /Linux/]].find(([, re]) => re.test(s));
    return (b ? b[0] + ' ' + b[1].exec(s)[1] : 'Navigateur inconnu') + (os ? ' · ' + os[0] : '');
  }

  // Au-delà du plafond de pages, le panel s'arrête sans le dire : la liste peut être incomplète.
  function reading(cache) {
    const P = Panel(), cap = P.PER_PAGE * (P.MAX_PAGES - 1);
    if (!isObject(cache) || !Array.isArray(cache.items) || !time(cache.at)) return { state: 'none', at: null, count: 0 };
    const items = cache.items.filter((it) => isObject(it) && it.id != null);
    return { state: cache.partial ? 'partial' : items.length > cap ? 'capped' : items.length ? 'complete' : 'empty', at: cache.at, count: items.length };
  }
  const backupInfo = (at, now) => (time(at) ? { at, days: Math.max(0, Math.floor((now - at) / DAY)), old: now - at > BACKUP_DAYS * DAY } : null);
  function refusals(list, now) {
    const recent = (Array.isArray(list) ? list : []).filter((r) => isObject(r) && time(r.at) && r.at > now - 7 * DAY);
    return { count: recent.length, last: recent.length ? Math.max(...recent.map((r) => r.at)) : null, what: [...new Set(recent.map((r) => String(r.what || 'Requête')))].slice(0, 4) };
  }
  function batch(queue) {
    if (!isObject(queue) || !Array.isArray(queue.items) || !['running', 'paused'].includes(queue.state)) return null;
    return { state: queue.state, done: queue.items.filter((i) => i && i.status === 'done').length, total: queue.items.length };
  }

  // ------------------------------------------------------------------ stockage
  const STUDIO_RE = /^vr_studio_\d{1,32}$/;
  const FAMILIES = [
    ['reading', 'Dernière lecture de tes annonces', ['vp_cache']],
    ['history', 'Historique des vues et favoris', ['vp_snaps', 'vp_seen']],
    ['studio', 'Couvertures studio IA en attente', [STUDIO_RE]],
    ['sales', 'Ventes et objectifs', ['vp_sales', 'vp_sales_goals']],
    ['costs', 'Prix d’achat', ['vp_purchase_costs']],
    ['stock', 'Stock et mouvements', ['vp_stock_records', 'vp_stock_moves']],
    ['customers', 'Acheteurs', ['vp_customer_crm']],
    ['expenses', 'Dépenses', ['vp_expenses']],
    ['procurement', 'Fournisseurs et lots d’achat', ['vp_procurement']],
    ['listings', 'Étiquettes, catégories et fiches', ['vp_listing_tags', 'vp_listing_categories', 'vp_checklist']],
    ['pricing', 'Assistant de prix', ['vp_pricing_history', 'vp_pricing_settings']],
    ['ai', 'Suggestions de l’IA', ['vp_ai_suggestions']],
    ['lbc', 'Suivi Leboncoin', ['lbc_ads', 'lbc_settings']],
    ['tasks', 'Tâches et historique d’actions', ['vp_ops_state']],
    ['relist', 'Republication (lot, brouillons, historique)', ['vr_queue', 'vr_drafts', 'vr_history', 'vr_publish', 'vr_refusals', 'vr_refusals_seen', 'vr_studio_usage']],
    ['restore', 'Retour en arrière du dernier import', ['vp_restore_point']],
    ['settings', 'Réglages', ['vp_ui', 'vp_home', 'vp_modules', 'vp_reminder_settings', 'vp_studio_prefs', 'vp_replicate_key', 'vp_tab', 'vr_settings']],
    ['health', 'Ce diagnostic', ['vp_health']],
  ];
  const familyOf = (key) => FAMILIES.find(([, , keys]) => keys.some((k) => (typeof k === 'string' ? k === key : k.test(key))));

  // sizes : { clé: octets }. sections : SECTIONS de backup-lib.js, pour nommer les modules plus récents que cette liste.
  // Une clé inconnue n'est jamais montrée : elle pourrait contenir un numéro d'annonce.
  function storageRows(sizes, sections = []) {
    const rows = new Map();
    for (const [key, raw] of Object.entries(isObject(sizes) ? sizes : {})) {
      const bytes = Number(raw);
      if (!Number.isFinite(bytes) || bytes < 0) continue;
      const f = familyOf(key), s = f ? null : (Array.isArray(sections) ? sections : []).find((x) => x && x.key === key);
      const id = f ? f[0] : s ? 'section:' + key : 'other';
      const row = rows.get(id) || { id, label: f ? f[1] : s ? String(s.label) : 'Autres données', bytes: 0 };
      row.bytes += bytes; rows.set(id, row);
    }
    const list = [...rows.values()].filter((r) => r.bytes > 0).sort((a, b) => b.bytes - a.bytes || a.label.localeCompare(b.label, 'fr'));
    return { rows: list, total: list.reduce((n, r) => n + r.bytes, 0) };
  }
  // Repli si le navigateur ne sait pas donner la taille : même calcul que Chrome (clé + valeur en JSON).
  const byteSize = (key, value) => { const j = JSON.stringify(value); return new TextEncoder().encode(String(key) + (j === undefined ? '' : j)).length; };
  function formatBytes(n) {
    if (n < 1024) return n + ' o';
    const [v, u] = n < 1048576 ? [n / 1024, 'Ko'] : [n / 1048576, 'Mo'];
    return (v < 10 ? v.toFixed(1) : String(Math.round(v))).replace('.', ',') + ' ' + u;
  }

  // Couvertures studio IA qui ne servent plus : aucun lot en cours ne les attend, et elles ont plus d'une heure
  // (une fenêtre d'aperçu peut être ouverte ailleurs). C'est la SEULE famille que le diagnostic sait vider.
  function orphanCovers(covers, queue, now) {
    const waiting = new Set();
    if (batch(queue)) for (const it of queue.items) if (it && (it.status === 'pending' || it.status === 'running')) waiting.add(String(it.id));
    if (isObject(queue) && isObject(queue.current)) waiting.add(String(queue.current.itemId));
    return (Array.isArray(covers) ? covers : []).filter((c) => c && STUDIO_RE.test(c.key) && !waiting.has(c.key.slice(10)) && !(time(c.at) && c.at > now - 3600e3));
  }
  // Ce qui part vraiment : montré dans l'aperçu ET toujours inutile au moment du clic.
  const removable = (previewed, orphansNow) => orphansNow.map((c) => c.key).filter((k) => STUDIO_RE.test(k) && previewed.includes(k));

  // ------------------------------------------------------------------ qualité des données
  const LISTINGS = (status) => ({ tab: 'listings', status, manage: true });
  // needs : le contrôle s'appuie sur la liste des annonces, donc sur une lecture complète.
  const ISSUES = [
    { key: 'saleUnreadable', label: ['vente illisible', 'ventes illisibles'], why: 'Versement daté d’avant la vente, ou date ou montant invalide : l’onglet Ventes ne sait pas les lire. Elles restent enregistrées mais ne comptent nulle part : ressaisis-les.', go: { tab: 'sales' }, button: 'Ouvrir Ventes', warn: 'L’onglet Ventes n’affiche pas les ventes qu’il ne sait pas lire (elles restent enregistrées). As-tu recopié celles affichées ici ?' },
    { key: 'saleFuture', label: ['vente avec une date future', 'ventes avec une date future'], why: 'La vente ou son versement est daté après aujourd’hui : elle fausse les chiffres du mois.', go: { tab: 'sales' }, button: 'Ouvrir Ventes' },
    { key: 'saleDuplicate', label: ['vente notée peut-être deux fois', 'ventes notées peut-être deux fois'], why: 'Même annonce, même jour et même montant versé qu’une autre vente.', go: { tab: 'sales' }, button: 'Ouvrir Ventes' },
    { key: 'saleNoCost', label: ['vente sans coût d’achat', 'ventes sans coût d’achat'], why: 'Sans ce coût, le bénéfice reste inconnu.', go: { tab: 'sales' }, button: 'Ouvrir Ventes' },
    { key: 'skuDuplicate', label: ['SKU utilisé par plusieurs articles', 'SKU utilisés par plusieurs articles'], why: 'Un SKU sert à retrouver un seul article dans ton rangement.', go: LISTINGS('all'), button: 'Voir les annonces' },
    { key: 'zeroStock', needs: true, label: ['annonce en ligne avec un stock noté à 0', 'annonces en ligne avec un stock noté à 0'], why: 'Vendue ailleurs, ou quantité jamais remplie : elle vaut 0 quand tu notes seulement le SKU ou l’emplacement.', go: LISTINGS('online'), button: 'Voir les annonces' },
    { key: 'costOverPrice', needs: true, label: ['annonce affichée moins cher que son coût d’achat', 'annonces affichées moins cher que leur coût d’achat'], why: 'Vente à perte, ou faute de frappe dans le coût.', go: LISTINGS('online'), button: 'Voir les annonces' },
    { key: 'sameListing', needs: true, label: ['titre en ligne plusieurs fois au même prix', 'titres en ligne plusieurs fois au même prix'], why: 'Annonce en double, ou plusieurs exemplaires du même objet.', go: LISTINGS('online'), button: 'Voir les annonces' },
    { key: 'vanished', needs: true, label: ['annonce disparue qui a encore des données', 'annonces disparues qui ont encore des données'], why: 'Coût, stock ou étiquette d’une annonce absente de ta dernière lecture, sans vente notée ni republication connue. Peut-être une vente à noter.', go: { tab: 'sales' }, button: 'Noter une vente' },
  ];
  const ISSUE_KEYS = ISSUES.map((i) => i.key);

  // Numéros successifs d'un même objet : { oldId, draftId, at }. L'historique (500) va plus loin que les brouillons (200).
  function relistLinks(drafts, history) {
    const old = (Array.isArray(history) ? history : []).filter((h) => isObject(h) && h.id != null && h.draftId != null).map((h) => ({ oldId: String(h.id), draftId: String(h.draftId), at: Date.parse(h.at) || 0 }));
    return [...old, ...(Array.isArray(drafts) ? drafts : []).filter((d) => isObject(d) && d.oldId != null && d.draftId != null).map((d) => ({ oldId: String(d.oldId), draftId: String(d.draftId), at: time(d.at) || 0 }))];
  }
  function rootFinder(links) {
    const parent = new Map(links.map((l) => [l.draftId, l.oldId]));
    return (id) => { let cur = String(id); const seen = new Set(); while (parent.has(cur) && !seen.has(cur)) { seen.add(cur); cur = parent.get(cur); } return cur; };
  }
  const groupBy = (list, keyOf) => { const m = new Map(); for (const x of list) { const k = keyOf(x); if (k == null) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return m; };
  const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const frDate = (d) => String(d || '').split('-').reverse().join('/');

  // today : « AAAA-MM-JJ » local. Rend un résultat par contrôle : count null = non vérifié (lecture absente ou incomplète).
  // examples : 5 au plus, sauf les ventes illisibles (à recopier, donc 50).
  function analyze({ cache, costs, stock, tags, sales, drafts, history, today }) {
    const S = Sales(), read = reading(cache), full = read.state === 'complete';
    const items = read.state === 'none' ? [] : cache.items.filter((it) => isObject(it) && it.id != null);
    const byId = new Map(items.map((it) => [String(it.id), it]));
    const links = relistLinks(drafts, history), rootOf = rootFinder(links);
    const costMap = isObject(costs) ? costs : {}, stockMap = isObject(stock) ? stock : {}, tagMap = Tags().normalize(tags);
    const titleOf = (id) => { const it = byId.get(String(id)); return it && it.title ? String(it.title) : 'Annonce n° ' + id; };
    const found = {};
    const add = (key, text) => (found[key] = found[key] || []).push(text);

    // Ventes : lues une par une, une ligne illisible ne cache pas les autres.
    const good = [];
    for (const raw of Array.isArray(sales) ? sales : []) {
      try { good.push(S.normalizeSale(raw)); } catch (_) {
        const r = isObject(raw) ? raw : {};
        add('saleUnreadable', [r.title || 'Vente sans nom', r.soldAt && 'vendue le ' + frDate(r.soldAt), r.paidAt && 'versée le ' + frDate(r.paidAt), r.receivedAmount != null && r.receivedAmount !== '' && r.receivedAmount + ' € reçus'].filter(Boolean).join(' · '));
      }
    }
    const name = (s) => (s.title || 'Vente sans nom') + ' · ' + frDate(s.soldAt);
    const active = good.filter((s) => s.lifecycle.status !== 'annulation');
    for (const s of active) {
      if (s.soldAt > today || (s.paidAt && s.paidAt > today)) add('saleFuture', name(s));
      if (s.purchaseCost == null) add('saleNoCost', name(s));
    }
    // findDuplicate relit toute la liste : on ne la lui donne qu'annonce par annonce.
    for (const list of groupBy(active, (s) => s.itemId).values()) {
      list.forEach((s, i) => { if (i && S.findDuplicate(list.slice(0, i), s)) add('saleDuplicate', name(s)); });
    }

    // SKU : l'ancien et le nouveau numéro d'une annonce republiée sont le même article.
    const records = Object.entries(stockMap).filter(([, r]) => isObject(r)).map(([id, r]) => ({ id, raw: r, rec: Stock().normalizeRecord(r, id) })).filter((x) => x.rec);
    for (const list of groupBy(records, (x) => plain(x.rec.sku) || null).values()) {
      if (new Set(list.map((x) => rootOf(x.id))).size > 1) add('skuDuplicate', list[0].rec.sku + ' : ' + list.slice(0, 3).map((x) => titleOf(x.id)).join(', ') + (list.length > 3 ? '…' : ''));
    }

    if (full) {
      for (const { id, raw, rec } of records) {
        const it = byId.get(id), noted = raw.quantity != null && String(raw.quantity).trim() !== '';
        if (noted && rec.quantity === 0 && it && it.status === 'online') add('zeroStock', titleOf(id));
      }
      const forSale = items.filter((it) => it.status === 'online' || it.status === 'reserved');
      const euro = (it) => typeof it.price === 'number' && Number.isFinite(it.price) && (!it.currency || it.currency === 'EUR'); // coût noté en euros
      for (const it of forSale) {
        const cost = own(costMap, String(it.id)) ? Inv().normalizeCost(costMap[it.id]) : null;
        if (cost != null && euro(it) && cost > it.price) add('costOverPrice', titleOf(it.id) + ' · coût ' + Panel().money(cost) + ', affichée ' + Panel().money(it.price));
      }
      const online = items.filter((it) => it.status === 'online' && typeof it.price === 'number' && plain(it.title));
      for (const list of groupBy(online, (it) => plain(it.title) + '|' + it.price + '|' + (it.currency || 'EUR')).values()) if (list.length > 1) add('sameListing', list[0].title + ' · ' + list.length + ' fois');

      const soldRoots = new Set(good.filter((s) => s.itemId).map((s) => rootOf(s.itemId)));
      const lateRoots = new Set(links.filter((l) => l.at > read.at).map((l) => rootOf(l.draftId))); // republiée depuis cette lecture
      const kinds = [['coût', Object.keys(costMap).filter((id) => Inv().normalizeCost(costMap[id]) != null)], ['stock', records.map((x) => x.id)], ['étiquette', Object.keys(tagMap)]];
      const lost = new Map();
      for (const [kind, ids] of kinds) for (const id of ids) {
        if (byId.has(id) || soldRoots.has(rootOf(id)) || lateRoots.has(rootOf(id)) || Lbc().currentItem(id, byId, links)) continue;
        // Un même objet republié plusieurs fois compte une fois.
        const key = rootOf(id), e = lost.get(key) || { id, kinds: new Set() };
        e.id = id; e.kinds.add(kind); lost.set(key, e);
      }
      for (const e of lost.values()) {
        const r = isObject(stockMap[e.id]) && stockMap[e.id].sku;
        add('vanished', 'Annonce n° ' + e.id + (r ? ' (' + r + ')' : '') + ' · ' + [...e.kinds].join(', '));
      }
    }
    return { reading: read, checks: ISSUES.map((i) => ({ key: i.key, count: i.needs && !full ? null : (found[i.key] || []).length, examples: (found[i.key] || []).slice(0, i.warn ? 50 : 5) })) };
  }
  const issue = (key) => ISSUES.find((i) => i.key === key);
  const issueLabel = (key, n) => issue(key).label[n > 1 ? 1 : 0];

  // ------------------------------------------------------------------ rapport
  // Deuxième filet, au moment du rapport : tout mot d'une erreur qui existe aussi dans tes données est masqué,
  // sauf le vocabulaire courant du navigateur et de l'extension.
  const COMMON = new Set(('cannot read properties property undefined null reading setting set get not function defined object iterable invalid unexpected token json valid value the and for with after before missing failed execute from has been already closed message port response received could establish connection receiving end does exist extension context invalidated quota bytes exceeded error network request operation aborted user maximum call stack size argument assignment constant variable access initialization constructor null type string number array node element parameter input position end this that was http ' +
    'texte lien nombre montant jeton chemin email compte masque de du la le un et en au ne se des les une que qui pas est sur dans par pour avec sans annonce annonces vinted leboncoin veloria').split(' '));
  function knownWords(stored) {
    const out = new Set(), stack = [stored]; let left = 2e6;
    while (stack.length && left-- > 0) {
      const v = stack.pop();
      if (typeof v === 'string') for (const w of (v.length > 20000 ? v.slice(0, 20000) : v).match(/[\p{L}\p{N}]+/gu) || []) {
        const p = plain(w);
        if (p.length > 1 && !COMMON.has(p)) out.add(p);
        for (let i = 4; i < Math.min(p.length, 24); i++) if (!COMMON.has(p.slice(0, i))) out.add(p.slice(0, i)); // mot coupé par une troncature
      }
      else if (v && typeof v === 'object') for (const x of Object.values(v)) stack.push(x);
    }
    return out;
  }
  const PLACEHOLDER = '\\[(?:texte|lien|nombre|montant|jeton|chemin|email|compte|masqué)\\]';
  function maskKnown(message, words) {
    return String(message).replace(new RegExp(PLACEHOLDER + '|[\\p{L}\\p{N}]+', 'gu'), (m) => (m[0] !== '[' && words.has(plain(m)) ? '[masqué]' : m)).replace(/\[masqué\](?:[\s_-]*\[masqué\])+/g, '[masqué]');
  }

  // Texte exact montré dans l'aperçu, copié et téléchargé. Uniquement des libellés fixes et des nombres.
  // stored : tout le stockage, sauf vp_health, seulement pour savoir quoi masquer.
  function buildReport({ version, ua, now, health, analysis, storage, refused, lot, stored = {} }) {
    const h = cleanHealth(health), words = knownWords(stored), r = analysis.reading;
    const date = (ms) => new Date(ms).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
    const day = (ms) => { const n = Math.max(0, Math.floor((now - ms) / DAY)); return n ? 'il y a ' + n + ' jour' + (n > 1 ? 's' : '') : 'il y a moins de 24 h'; };
    const states = { none: 'aucune', empty: 'complète, liste vide', partial: 'incomplète', capped: 'peut-être incomplète (plafond de pages atteint)', complete: 'complète' };
    const lines = ['DIAGNOSTIC VELORIA VINTED', 'Fait le ' + date(now), '',
      'Version : ' + (/^\d[\d.]{0,19}$/.test(version) ? version : 'inconnue'), 'Navigateur : ' + browserName(ua),
      'Dernière lecture : ' + states[r.state] + (r.at ? ', ' + day(r.at) + ', ' + r.count + ' annonce' + (r.count > 1 ? 's' : '') : ''),
      'Dernière sauvegarde complète : ' + (h.backupAt ? day(h.backupAt) : 'jamais vue sur cet appareil'),
      'Refus de Vinted sur 7 jours : ' + refused.count,
      'Lot de republication : ' + (lot ? (lot.state === 'paused' ? 'en pause' : 'en cours') + ', ' + lot.done + '/' + lot.total : 'aucun'),
      '', 'STOCKAGE : ' + formatBytes(storage.total) + (storage.estimated ? ' (estimation)' : '')];
    for (const x of storage.rows) lines.push('- ' + x.label + ' : ' + formatBytes(x.bytes));
    lines.push('', 'QUALITÉ DES DONNÉES');
    for (const c of analysis.checks) lines.push('- ' + issueLabel(c.key, 2) + ' : ' + (c.count == null ? 'non vérifié' : c.count) + (h.ignored[c.key] ? ' (ignoré)' : ''));
    lines.push('', 'DERNIÈRES ERREURS : ' + (h.errors.length || 'aucune'));
    for (const e of h.errors.slice().reverse()) lines.push('- ' + date(e.at) + (e.version ? ' · v' + e.version : '') + (e.file ? ' · ' + e.file + (e.line ? ':' + e.line : '') : '') + (e.count > 1 ? ' · ' + e.count + ' fois' : '') + ' · ' + e.name + ' : ' + maskKnown(e.message, words));
    return lines.join('\n') + '\n';
  }

  const api = { MAX_ERRORS, BACKUP_DAYS, ISSUES, ISSUE_KEYS, FAMILIES, scrub, cleanError, describeError, addError, cleanHealth, setIgnored,
    browserName, reading, backupInfo, refusals, batch, storageRows, byteSize, formatBytes, orphanCovers, removable, isCoverKey: (k) => STUDIO_RE.test(k),
    analyze, issue, issueLabel, knownWords, maskKnown, buildReport };
  if (isNode) module.exports = api;
  else root.VPHealth = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
