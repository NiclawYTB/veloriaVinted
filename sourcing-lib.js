// « Avant d'acheter » : bénéfice, prix d'achat maximum et cas ressemblants. Fonctions pures, testées sous Node.
// Tous les calculs se font en centimes entiers ; les montants enregistrés dans vp_sourcing sont en euros.
// Pour une quantité N : prix demandé, port et remise en état valent pour LE TOUT ; revente, frais de revente
// et bénéfice minimum valent PAR ARTICLE.
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const Sales = isNode ? require('./sales-lib.js') : root.VPSales;
  const STATUSES = { pending: 'À décider', bought: 'Acheté', passed: 'Laissé' };
  const MAX_EURO = 1e6, MAX_QTY = 1000, MAX_FINDS = 2000, MAX_ROI = 10000;
  const DROP_PERCENT = 50; // au-delà de cette remise à obtenir, on ne conseille plus de négocier
  const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  // ---------------------------------------------------------------- lecture des montants
  // Texte saisi → { value } en euros (null si vide) ou { error }. Jamais d'arrondi silencieux.
  function parseMoney(text) {
    const t = String(text ?? '').replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.');
    if (!t) return String(text ?? '').trim() ? { error: 'Montant illisible : écris par exemple 25 ou 25,50.' } : { value: null };
    if (/^\d+\.\d{3,}$/.test(t)) return { error: 'Deux chiffres au plus après la virgule.' };
    if (/^-/.test(t)) return { error: 'Le montant ne peut pas être négatif.' };
    if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return { error: 'Montant illisible : écris par exemple 25 ou 25,50.' };
    const n = Number(t);
    return n > MAX_EURO ? { error: 'Montant trop élevé (1 000 000 € au plus).' } : { value: Math.round(n * 100) / 100 };
  }
  function parsePercent(text) {
    const r = parseMoney(String(text ?? '').replace('%', ''));
    if (r.error) return { error: 'Pourcentage illisible : écris par exemple 50 ou 33,5.' };
    return r.value != null && r.value > MAX_ROI ? { error: 'Pourcentage trop élevé (10 000 % au plus).' } : r;
  }
  function parseQuantity(text) {
    const t = String(text ?? '').trim();
    if (!t) return { value: 1 };
    return /^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= MAX_QTY ? { value: Number(t) } : { error: 'Quantité : un nombre entier de 1 à 1 000.' };
  }
  const MONEY_FIELDS = ['ask', 'resale', 'shipping', 'repair', 'fees'];
  function readForm(raw) {
    const values = { name: String(raw.name ?? '').trim().slice(0, 200) }, errors = {};
    const take = (key, r) => { values[key] = r.error ? null : r.value; if (r.error) errors[key] = r.error; };
    for (const key of MONEY_FIELDS) take(key, parseMoney(raw[key]));
    take('quantity', parseQuantity(raw.quantity));
    return { values, errors };
  }

  // ---------------------------------------------------------------- calcul
  const cents = (euros) => (typeof euros === 'number' && Number.isFinite(euros) ? Math.round(euros * 100) : null);
  // Division entière vers le bas, exacte (Math.floor(a / b) peut se tromper d'une unité sur de grands nombres).
  const floorDiv = (a, b) => { const r = a % b; return (a - r) / b - (r < 0 ? 1 : 0); };
  function euro(c) {
    if (c == null) return 'Inconnu';
    const abs = Math.abs(c), whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+$)/g, '\u202f');
    return (c < 0 ? '−' : '') + whole + ',' + String(abs % 100).padStart(2, '0') + '\u00a0€';
  }
  const percent = (v) => (v == null ? 'Inconnu' : (v < 0 ? '−' : '') + String(Math.abs(v)).replace('.', ',') + '\u00a0%');

  function normalizeSettings(raw) {
    const s = isObject(raw) ? raw : {};
    const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v * 100) / 100 : null);
    return { minProfit: num(s.minProfit, MAX_EURO), minRoi: num(s.minRoi, MAX_ROI) };
  }

  // input : montants en euros (null = inconnu). Résultat : montants en centimes.
  function compute(input, settings) {
    const goal = normalizeSettings(settings), quantity = input.quantity || 1;
    const ask = cents(input.ask), resale = cents(input.resale);
    const extra = (cents(input.shipping) || 0) + (cents(input.repair) || 0);
    const out = { quantity, ask, resale, extra, cost: ask == null ? null : ask + extra, net: null, profit: null, roi: null, max: null, maxEach: null, breakEven: null, rules: [], goal,
      assumed: ['shipping', 'repair', 'fees'].filter((k) => input[k] == null) };
    if (resale == null) return out;
    // Ce qui reste en poche à la revente, avant de retirer l'achat, le port et la remise en état.
    const net = out.net = (resale - (cents(input.fees) || 0)) * quantity;
    out.breakEven = net - extra;
    if (goal.minProfit != null) out.rules.push({ key: 'profit', max: net - extra - cents(goal.minProfit) * quantity });
    if (goal.minRoi != null) {
      // (net − coût) / coût ≥ ROI  ⇔  coût ≤ net × 10000 / (10000 + ROI en centièmes de %). Sans gain, un ROI positif est impossible.
      const bp = cents(goal.minRoi);
      out.rules.push({ key: 'roi', max: (net <= 0 && bp > 0 ? -1 : floorDiv(net * 10000, 10000 + bp)) - extra });
    }
    const max = out.rules.length ? Math.min(...out.rules.map((r) => r.max)) : out.breakEven;
    if (max >= 0) { out.max = max; out.maxEach = floorDiv(max, quantity); }
    if (ask != null) {
      out.profit = net - out.cost;
      out.profitEach = floorDiv(out.profit, quantity);
      // Arrondi vers le bas : un ROI de 49,97 % ne s'affiche jamais « 50 % » quand l'objectif de 50 % est manqué.
      out.roi = out.cost > 0 ? floorDiv(out.profit * 1000, out.cost) / 10 : null;
      for (const r of out.rules) r.ok = ask <= r.max;
    }
    const strict = Math.min(...out.rules.map((r) => r.max));
    for (const r of out.rules) r.strictest = r.max === strict;
    return out;
  }

  const each = (r) => (r.quantity > 1 ? ' par article' : '');
  const RULES = { profit: (r) => `bénéfice minimum de ${euro(cents(r.goal.minProfit))}${each(r)}`, roi: (r) => `ROI minimum de ${percent(r.goal.minRoi)}` };
  function whyNot(r) {
    return r.rules.filter((x) => !x.ok).map((x) => (x.key === 'profit'
      ? (r.profit < 0 ? `perte de ${euro(-r.profit)}` : `bénéfice de ${euro(r.profitEach)}${each(r)}`) + ` au lieu de ${euro(cents(r.goal.minProfit))} minimum${r.profit < 0 ? ' de bénéfice' + each(r) : ''}`
      : r.roi == null ? 'aucun gain à attendre' : `ROI de ${percent(r.roi)} au lieu de ${percent(r.goal.minRoi)} minimum`)).join(' et ');
  }
  const strictest = (r) => r.rules.filter((x) => x.strictest).map((x) => RULES[x.key](r)).join(' et ');
  // Une phrase de verdict, et la règle qui bloque. kind : none | nogoal | max | good | negotiate | drop.
  function verdict(r) {
    const forAll = r.quantity > 1 ? ' pour le tout' : '';
    if (r.resale == null) return { kind: 'none', title: 'Pas encore de verdict', text: 'Indique le prix de revente visé : sans lui, impossible de savoir si l’achat est bon.' };
    if (!r.rules.length) {
      return { kind: 'nogoal', title: 'Fixe ton objectif', text: (r.profit != null && r.profit < 0 ? `À ce prix, tu perds ${euro(-r.profit)}. ` : '') + 'Indique un bénéfice ou un ROI minimum pour avoir un verdict.' };
    }
    if (r.max == null) return { kind: 'drop', title: 'Laisse tomber', text: `Même gratuit, ton objectif n’est pas tenu (${strictest(r)}).` };
    if (r.ask == null) return r.max === 0
      ? { kind: 'drop', title: 'Laisse tomber', text: `Il faudrait l’avoir gratuitement (${strictest(r)}).` }
      : { kind: 'max', title: `Paie ${euro(r.max)} ou moins`, text: `C’est le maximum${forAll} pour tenir ton objectif (${strictest(r)}).` };
    if (r.ask <= r.max) return { kind: 'good', title: 'Bon achat', text: r.ask === r.max ? `Ton objectif est tenu, tout juste : c’est ton prix maximum${forAll}.` : `Ton objectif est tenu. Ne dépasse pas ${euro(r.max)}${forAll} (${strictest(r)}).` };
    const why = whyNot(r);
    if (r.max * 100 < r.ask * (100 - DROP_PERCENT)) {
      return { kind: 'drop', title: 'Laisse tomber', text: `Ce qui bloque : ${why}. ` + (r.max === 0 ? 'Il faudrait l’avoir gratuitement.' : `Il faudrait l’avoir à ${euro(r.max)}${forAll}, plus de ${DROP_PERCENT} % moins cher.`) };
    }
    return { kind: 'negotiate', title: `Négocie à ${euro(r.max)} ou moins`, text: `Ce qui bloque au prix demandé : ${why}.` };
  }

  // ---------------------------------------------------------------- rapprochement par nom
  const STOP = new Set(('a au aux avec ce cette comme complet complete d de des du en est et etat excellent facture fonctionne fonctionnel fonctionnelle garantie generation il je jeu jeux l la le les ma mes mon n neuf neuve '
    + 'non occasion officiel officielle original originale ou par parfait parfaite plus pour propre qualite que rapide rare s se son super sur teste testee tout tres un une vend vends version video y '
    + 'console bon bonne beau belle c gen vf fr').split(' '));
  const MAKERS = new Set(['sony', 'nintendo', 'microsoft', 'sega', 'nvidia', 'amd']);
  const PLATFORMS = new Set(['ps', 'psp', 'vita', 'switch', 'xbox', 'wii', 'wiiu', 'ds', '3ds', '2ds', 'n64', 'nes', 'snes', 'gameboy', 'gamecube', 'megadrive', 'dreamcast', 'saturn']);
  // Objets vendus à part : « Manette PS4 » n'est pas une « PS4 ».
  const TYPES = new Set(['manette', 'joycon', 'pc', 'ordinateur', 'tour', 'cable', 'chargeur', 'coque', 'housse', 'boite', 'boitier', 'notice', 'casque', 'waterblock', 'ventilateur', 'ventirad', 'support', 'station', 'dock',
    'adaptateur', 'telecommande', 'batterie', 'alimentation', 'figurine', 'autocollant', 'sticker', 'steelbook', 'guide', 'memoire', 'volant', 'ecran']);
  const AFTER_NUMBER = new Set(['ti', 'super', 'xt', 'xtx', 'gre', 'max', 'plus', 'ultra', 'mini', 'pro', 'lite', 'oled']);
  const AFTER_PLATFORM = new Set(['pro', 'lite', 'oled', 'advance', 'color', 'sp', 'one', 'serie', 'mini']);
  const AFTER_VARIANT = new Set(['x', 's', 'super', 'max', 'ti']);
  const singular = (w) => (w.length > 3 && !PLATFORMS.has(w) ? w.replace(/s$/, '') : w);
  const plain = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe');

  function describe(text) {
    let s = ' ' + plain(text).replace(/[^a-z0-9]+/g, ' ') + ' ';
    for (const [re, to] of [[/play ?station/g, 'ps'], [/\bps ?one\b/g, 'ps1'], [/game ?boy/g, 'gameboy'], [/game ?cube/g, 'gamecube'], [/mega ?drive/g, 'megadrive'], [/\bsuper (nintendo|nes)\b/g, 'snes'],
      [/\b(nintendo|n) ?64\b/g, 'n64'], [/\bwii u\b/g, 'wiiu'], [/dual ?shock/g, 'dualshock'], [/dual ?sense/g, 'dualsense'], [/\bjoy con/g, 'joycon'], [/\b(cartes? graphiques?|gpu|cg|geforce|radeon)\b/g, ' ']]) s = s.replace(re, to);
    const BROKEN = /\b(hs|en panne|defectueu\w*|pour pieces?|a reparer|ne (marche|fonctionne) (pas|plus)|non fonctionnel\w*)\b/g, LOT = /\blots?\b( de)?( \d+)?/g;
    const broken = s.search(BROKEN) >= 0, lot = s.search(LOT) >= 0;
    s = s.replace(BROKEN, ' ').replace(LOT, ' ').replace(/\bsans (la |le |les |sa |son |ses )?[a-z]+/g, ' ');
    const raw = s.match(/(?:n64|[23]ds)(?![a-z0-9])|[a-z]+|\d+/g) || [];
    const words = [], numbers = new Set(), caps = new Set(), variants = new Set(), follows = new Map();
    let prev = '', prevKind = '';
    for (let i = 0; i < raw.length; i++) {
      const t = raw[i], unit = raw[i + 1];
      if (/^\d+$/.test(t)) {
        if (/^(go|gb|to|tb)$/.test(unit || '')) { caps.add(Number(t) * (unit[0] === 't' ? 1000 : 1)); i++; continue; } // 500 Go, 1 To
        const n = String(Number(t));
        numbers.add(n);
        if (prevKind === 'word') follows.set(prev, (follows.get(prev) || new Set()).add(n));
        prev = n; prevKind = 'number'; continue;
      }
      const w = singular(t);
      if ((prevKind === 'number' && AFTER_NUMBER.has(w)) || (prevKind === 'word' && (PLATFORMS.has(prev) || prev === 'manette') && AFTER_PLATFORM.has(w)) || (prevKind === 'variant' && AFTER_VARIANT.has(w))) {
        variants.add(w); prev = w; prevKind = 'variant'; continue;
      }
      prev = w; prevKind = 'word';
      if (w.length > 1 && !STOP.has(w) && !words.includes(w)) words.push(w);
    }
    // « Nintendo Switch » et « Switch » : le fabricant ne compte pas quand il reste autre chose.
    const kept = words.filter((w) => !MAKERS.has(w));
    return { words: kept.length ? kept : words, numbers, caps, variants, follows, broken, lot };
  }
  const bigNumbers = (d) => [...d.numbers].filter((n) => n.length >= 3);
  const searchable = (d) => d.words.length > 0 || bigNumbers(d).length > 0;
  const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
  // Numéro collé à un mot que l'on n'a pas tapé : « Switch 2 » n'est pas « Switch ». Une taille (34 à 50) ou une année ne change pas le modèle.
  const modelNumber = (n) => !((n >= 34 && n <= 50) || (n >= 1970 && n <= 2039));

  // q, c : describe(). 'yes' = ressemblant ; 'near' = mêmes mots mais autre modèle, objet ou état ; 'no'.
  function match(q, c, extraWords = []) {
    if (!searchable(q)) return 'no';
    const own = new Set(c.words), all = new Set([...c.words, ...extraWords]);
    const big = bigNumbers(q).length * 2;
    const common = q.words.filter((w) => all.has(w)).length;
    if ((q.words.length && !common && !big) || (common + big) / (q.words.length + big) < 0.6) return 'no';
    for (const n of q.numbers) if (!c.numbers.has(n)) return common ? 'near' : 'no';
    for (const w of q.words) {
      const theirs = c.follows.get(w), mine = q.follows.get(w);
      if (!theirs) continue;
      if (mine ? ![...mine].some((n) => theirs.has(n)) : [...theirs].some((n) => !q.numbers.has(n) && modelNumber(Number(n)))) return 'near';
    }
    if (!sameSet(q.variants, c.variants) || q.broken !== c.broken || q.lot !== c.lot) return 'near';
    if (q.caps.size && c.caps.size && ![...q.caps].some((x) => c.caps.has(x))) return 'near';
    const platforms = (d) => d.words.filter((w) => PLATFORMS.has(w)), mine = platforms(q), theirs = platforms(c);
    if (mine.length && theirs.length && !mine.some((p) => theirs.includes(p))) return 'near';
    if (q.words.some((w) => TYPES.has(w) && !own.has(w))) return 'near';
    const first = c.words.findIndex((w) => q.words.includes(w)), before = first < 0 ? c.words : c.words.slice(0, first);
    if (before.some((w) => TYPES.has(w))) return 'near';
    // Nom réduit à une console (« PS4 ») : « FIFA 21 PS4 » est un jeu, pas la console.
    if (mine.length && mine.length === q.words.length && before.length) return 'near';
    return 'yes';
  }

  // Préparé une fois au chargement ; la recherche à chaque pause de saisie reste légère avec 800 annonces.
  function prepare(sales, items) {
    const perUnit = (v, s) => (v == null ? null : Math.round(Math.round(v * 100) / s.quantity));
    return {
      sales: Sales.normalizeCollection(sales).filter((s) => !Sales.isCancelled(s)).map((s) => {
        const amount = Sales.effectiveRevenue(s);
        return { sale: s, d: describe(s.title), refunded: s.lifecycle.refundedAmount > 0 && !(amount > 0), amount: perUnit(amount, s), agreed: perUnit(s.saleAmount, s), profit: perUnit(Sales.calculate(s).profit, s),
          days: s.listedAt ? Math.round((Date.parse(s.soldAt) - Date.parse(s.listedAt)) / 86400000) : null };
      }).filter((x) => !x.refunded),
      items: (Array.isArray(items) ? items : []).filter((it) => isObject(it) && (it.status === 'online' || it.status === 'reserved')).map((it) => ({ item: it, d: describe(it.title), extra: describe(it.brand).words, amount: cents(it.price) })),
    };
  }
  function median(values) {
    if (!values.length) return null;
    const a = [...values].sort((x, y) => x - y), m = a.length >> 1;
    return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
  }
  function group(entries, q) {
    const cases = [], amounts = []; let near = 0;
    for (const e of entries) {
      const m = match(q, e.d, e.extra);
      if (m === 'near') near++;
      if (m === 'yes') { cases.push(e); if (e.amount != null) amounts.push(e.amount); }
    }
    return { cases, near, count: amounts.length, median: median(amounts), min: amounts.length ? Math.min(...amounts) : null, max: amounts.length ? Math.max(...amounts) : null };
  }
  function evidence(name, prepared) {
    const q = describe(name);
    if (!searchable(q)) return null;
    const sales = group(prepared.sales, q), items = group(prepared.items, q);
    const days = sales.cases.map((e) => e.days).filter((v) => v != null), profits = sales.cases.map((e) => e.profit).filter((v) => v != null);
    sales.cases.sort((a, b) => b.sale.soldAt.localeCompare(a.sale.soldAt));
    items.cases.sort((a, b) => (a.amount ?? Infinity) - (b.amount ?? Infinity));
    return { sales: { ...sales, daysCount: days.length, medianDays: median(days), profitCount: profits.length, medianProfit: median(profits) }, items, vague: q.words.length + q.numbers.size < 2 };
  }

  // ---------------------------------------------------------------- « Mes trouvailles »
  // Lien facultatif : '' si vide, null s'il n'est pas en http ou https.
  function cleanLink(value) {
    const t = String(value ?? '').trim();
    if (!t) return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(t) && !/^https?:\/\//i.test(t)) return null;
    try {
      const u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t);
      return u.hostname.includes('.') && !u.username && !u.password && u.href.length <= 2000 ? u.href : null;
    } catch (_) { return null; }
  }
  const storedMoney = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= MAX_EURO ? Math.round(v * 100) / 100 : null);
  const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  const time = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e14 ? Math.floor(v) : 0);
  function cleanFind(raw) {
    if (!isObject(raw) || typeof raw.id !== 'string' || !ID_RE.test(raw.id) || !text(raw.name, 200) || typeof raw.status !== 'string' || !has(STATUSES, raw.status)) return null;
    const out = { id: raw.id, name: text(raw.name, 200) };
    for (const key of MONEY_FIELDS) out[key] = storedMoney(raw[key]);
    return { ...out, quantity: Number.isInteger(raw.quantity) && raw.quantity >= 1 && raw.quantity <= MAX_QTY ? raw.quantity : 1, status: raw.status, paid: storedMoney(raw.paid),
      url: cleanLink(typeof raw.url === 'string' ? raw.url : '') || '', note: text(raw.note, 1000), at: time(raw.at), updatedAt: time(raw.updatedAt) };
  }
  function clean(value) {
    if (!isObject(value)) return { value: { settings: normalizeSettings(), finds: [] }, skipped: 0, invalid: value != null };
    const list = Array.isArray(value.finds) ? value.finds : [], seen = new Set(), finds = [];
    for (const raw of list) {
      const f = finds.length < MAX_FINDS ? cleanFind(raw) : null;
      if (f && !seen.has(f.id)) { seen.add(f.id); finds.push(f); }
    }
    return { value: { settings: normalizeSettings(value.settings), finds }, skipped: list.length - finds.length + (value.finds !== undefined && !Array.isArray(value.finds) ? 1 : 0) };
  }
  function addFind(state, find) {
    const s = clean(state).value, f = cleanFind(find);
    if (!f) throw Error('Donne au moins un nom à l’article.');
    if (s.finds.length >= MAX_FINDS) throw Error('Ta liste est pleine (2 000 trouvailles) : supprime les plus anciennes.');
    return { ...s, finds: [f, ...s.finds.filter((x) => x.id !== f.id)] };
  }
  function patchFind(state, id, patch, now) {
    const s = clean(state).value, old = s.finds.find((f) => f.id === id);
    if (!old) throw Error('Cette trouvaille n’existe plus : elle a été supprimée ailleurs.');
    if ((patch.status || old.status) === 'bought' && (patch.paid === undefined ? old.paid : patch.paid) == null) throw Error('Indique le prix réellement payé.');
    const next = cleanFind({ ...old, ...patch, id, at: old.at, updatedAt: now });
    if (!next) throw Error('Donne au moins un nom à l’article.');
    return { ...s, finds: s.finds.map((f) => (f.id === id ? next : f)) };
  }
  function removeFind(state, id) { const s = clean(state).value; return { ...s, finds: s.finds.filter((f) => f.id !== id) }; }

  // Une fois acheté, c'est le prix réellement payé qui compte, plus le prix demandé.
  const evaluate = (find, settings) => compute({ ...find, ask: find.status === 'bought' ? find.paid : find.ask }, settings);
  // Une ligne par trouvaille, recalculée avec l'objectif actuel. Bénéfice inconnu : à la fin.
  function rows(state, { status = 'all', sort = 'profit' } = {}) {
    const s = clean(state).value;
    const list = s.finds.filter((f) => status === 'all' || f.status === status).map((find) => { const result = evaluate(find, s.settings); return { find, result, verdict: verdict(result) }; });
    const recent = (a, b) => b.find.at - a.find.at;
    return list.sort(sort === 'date' ? recent : (a, b) => (a.result.profit == null) - (b.result.profit == null) || (b.result.profit || 0) - (a.result.profit || 0) || recent(a, b));
  }

  const api = { STATUSES, MAX_FINDS, DROP_PERCENT, parseMoney, parsePercent, parseQuantity, readForm, cents, euro, percent, normalizeSettings, compute, verdict, strictest, describe, match, prepare, evidence, cleanLink, clean, addFind, patchFind, removeFind, evaluate, rows };
  if (isNode) module.exports = api;
  else root.VPSourcing = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
