// « Prix à revoir » : historique local des prix, règles personnelles et prix proposés. Fonctions pures, testées sous Node.
// Une proposition n'est qu'un calcul sur tes propres données : aucun prix de marché, rien n'est modifié sur Vinted.
// vp_price_log : { id: [[date, prix], …] }, un point seulement quand le prix change. Un dernier point [date, null]
// veut dire « absente des lectures complètes depuis cette date » (sert à l'effacer après 90 jours).
// vp_repricing : { settings, items: { id: { floor, keep, later: { until, price } } } }.
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const P = isNode ? require('./panel-lib.js') : root.VPLib;
  const L = isNode ? require('./lbc-lib.js') : root.VPLbc;

  const DAY = 864e5, MAX_POINTS = 20, GONE_DAYS = 90;
  const MIN_PRICE = 1;  // jamais de proposition sous 1 €
  const MAX_CUT = 0.5;  // ni de baisse de plus de la moitié d'un coup (baisse en € sur un petit prix)
  const ID_RE = /^\d{1,32}$/;
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const same = (a, b) => a != null && b != null && Math.abs(a - b) < 0.005;
  // Nombre écrit à la française, sans deviner : « 12,5 », « 1 200,50 », « 1.200 ». Avec euro : « 25 € » et « 25€50 ».
  // Espace ou point ne séparent que des groupes de 3 chiffres : « 25 50 » est refusé, pas lu 2550.
  function num(v, euro = false) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v !== 'string') return null;
    let t = v.trim().replace(/\s/g, ' ');
    if (euro) t = t.replace(/^([\d .]+)€(\d{2})$/, '$1,$2').replace(/ ?€$/, '');
    const m = /^(\d+|[1-9]\d{0,2}(?: \d{3})+)(?:[.,](\d{1,2}))?$/.exec(t) || /^([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(t);
    return m ? Number(m[1].replace(/[ .]/g, '') + '.' + (m[2] || '0')) : null;
  }
  const validPrice = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1e6;
  // Prix saisi (« 12,50 ») : null si illisible, négatif ou trop grand.
  const money = (v) => { const n = num(v, true); return n != null && n >= 0 && n <= 1e6 ? round(n) : null; };

  // ------------------------------------------------------------------ règles
  const DEFAULTS = {
    days: 21, unit: 'percent',
    dropPct: 10, smallPct: 5, bigPct: 15,
    dropEur: 2, smallEur: 1, bigEur: 4,
    favHigh: 5, viewsLow: 20, rounding: 'none', margin: 2,
  };
  // min, max, entier ? Les baisses en % s'arrêtent à 50.
  const LIMITS = {
    days: [1, 365, true], dropPct: [1, 50], smallPct: [1, 50], bigPct: [1, 50],
    dropEur: [0.1, 1000], smallEur: [0.1, 1000], bigEur: [0.1, 1000],
    favHigh: [1, 1000, true], viewsLow: [0, 100000, true], margin: [0, 10000],
  };
  const EUROS = ['dropEur', 'smallEur', 'bigEur', 'margin'];
  const CHOICES = { unit: ['percent', 'euro'], rounding: ['none', 'ninety', 'ninetynine', 'euro'] };
  const FIELDS = { percent: { drop: 'dropPct', small: 'smallPct', big: 'bigPct' }, euro: { drop: 'dropEur', small: 'smallEur', big: 'bigEur' } };

  // Saisie du formulaire → { value, errors: { champ: message } }. Les champs de l'unité non choisie
  // sont masqués : illisibles, ils gardent leur valeur d'avant au lieu de bloquer l'envoi en silence.
  function parseSettings(raw, base = DEFAULTS) {
    const s = isObject(raw) ? raw : {}, value = { ...DEFAULTS, ...base }, errors = {};
    for (const [key, list] of Object.entries(CHOICES)) if (list.includes(s[key])) value[key] = s[key];
    const off = Object.values(FIELDS[value.unit === 'euro' ? 'percent' : 'euro']);
    for (const [key, [min, max, integer]] of Object.entries(LIMITS)) {
      if (s[key] === undefined) continue;
      const n = num(s[key], EUROS.includes(key));
      if (n == null || n < min || n > max || (integer && !Number.isInteger(n))) {
        if (!off.includes(key)) errors[key] = `Écris un nombre ${integer ? 'entier ' : ''}entre ${String(min).replace('.', ',')} et ${max}.`;
      } else value[key] = round(n);
    }
    return { value, errors };
  }
  const cleanSettings = (raw) => parseSettings(raw).value;

  // ------------------------------------------------------------------ nettoyage (stockage et sauvegarde)
  // Points dans l'ordre, sans prix répété. Au-delà de 20 : le premier prix observé et les plus récents.
  function tidy(points) {
    const out = [];
    for (const p of points.slice().sort((a, b) => a[0] - b[0])) {
      const last = out[out.length - 1];
      if (last && last[1] == null) out.pop(); // revue depuis : elle n'était pas partie
      const prev = out[out.length - 1];
      if (prev && (p[1] == null ? false : same(prev[1], p[1]))) continue;
      if (!prev && p[1] == null) continue;
      out.push([p[0], p[1]]);
    }
    return out.length > MAX_POINTS ? [out[0], ...out.slice(1 - MAX_POINTS)] : out;
  }

  // Forme illisible : on n'y touche jamais (ni lecture forcée, ni écriture par-dessus). Absente n'est pas illisible.
  const badShape = (value) => value != null && !isObject(value);
  const badState = (value) => badShape(value) || (value != null && (badShape(value.items) || badShape(value.settings)));

  // Une date dans le futur bloquerait tous les relevés suivants.
  const goodPoint = (p, now) => Array.isArray(p) && Number.isFinite(p[0]) && p[0] > 0 && p[0] <= now + DAY && (p[1] === null || validPrice(p[1]));
  function cleanLog(value, now = Date.now()) {
    if (!isObject(value)) return { value: {}, skipped: 0, invalid: value != null };
    const out = {}; let skipped = 0;
    for (const [id, raw] of Object.entries(value)) {
      const points = ID_RE.test(id) && Array.isArray(raw) ? tidy(raw.filter((p) => goodPoint(p, now)).map((p) => [p[0], p[1] === null ? null : round(p[1])])) : [];
      if (points.length) out[id] = points; else skipped++;
    }
    return { value: out, skipped };
  }

  function cleanEntry(raw) {
    if (!isObject(raw)) return null;
    const out = {}, positive = (v) => (validPrice(v) ? round(v) : null);
    if (positive(raw.floor)) out.floor = positive(raw.floor);
    if (positive(raw.keep)) out.keep = positive(raw.keep);
    if (isObject(raw.later) && Number.isFinite(raw.later.until) && raw.later.until > 0 && positive(raw.later.price)) out.later = { until: raw.later.until, price: positive(raw.later.price) };
    return Object.keys(out).length ? out : null;
  }
  function cleanState(value) {
    if (value == null || badState(value)) return { value: { settings: { ...DEFAULTS }, items: {} }, skipped: 0, invalid: value != null };
    const items = {}; let skipped = 0;
    for (const [id, raw] of Object.entries(isObject(value.items) ? value.items : {})) {
      const entry = ID_RE.test(id) ? cleanEntry(raw) : null;
      if (entry) items[id] = entry; else skipped++;
    }
    return { value: { settings: cleanSettings(value.settings), items }, skipped };
  }
  // Écritures dans vp_repricing : elles partent de ce qui est enregistré et ne changent que ce qui est demandé.
  // Le reste, même illisible, est gardé tel quel. Forme illisible : refus, l'appelant affiche l'erreur.
  function writable(state) {
    if (badState(state)) throw new Error('tes règles enregistrées sont illisibles, elles sont laissées telles quelles.');
    return { ...state, settings: (state && state.settings) || { ...DEFAULTS }, items: { ...(state && state.items) } };
  }
  // patch : { floor } | { keep } | { later }, null pour effacer.
  function patchItem(state, id, patch) {
    const out = writable(state), old = out.items[id], clean = cleanEntry(patch) || {};
    const entry = isObject(old) ? { ...old } : old == null ? {} : { illisible: old }; // valeur d'une autre forme : gardée à côté
    for (const key of Object.keys(patch)) if (clean[key] == null) delete entry[key]; else entry[key] = clean[key];
    if (Object.keys(entry).length) out.items[id] = entry; else delete out.items[id];
    return out;
  }
  const saveSettings = (state, settings) => { const out = writable(state); return { ...out, settings: { ...out.settings, ...cleanSettings(settings) } }; };
  // Réglages d'une annonce en partie illisibles : un plancher a pu être perdu.
  function damagedEntry(raw) {
    if (raw == null) return false;
    const clean = cleanEntry(raw);
    return !isObject(raw) || ['floor', 'keep', 'later'].some((k) => raw[k] != null && (!clean || clean[k] == null)) || (!clean && Object.keys(raw).length > 0);
  }

  // ------------------------------------------------------------------ historique des prix
  // Annonces remplacées par leur version republiée : ancien numéro → nouveau (jamais vers un brouillon).
  function successors(items, drafts) {
    const byId = new Map(items.map((it) => [String(it.id), it])), out = new Map();
    for (const old of new Set((Array.isArray(drafts) ? drafts : []).filter((d) => d && d.oldId != null).map((d) => String(d.oldId)))) {
      const it = L.currentItem(old, byId, drafts);
      if (it && it.status !== 'draft' && String(it.id) !== old) out.set(old, String(it.id));
    }
    return out;
  }
  const listOf = (cache) => (isObject(cache) && Array.isArray(cache.items) ? cache.items.filter((it) => it && it.id != null) : []);

  // Reporte une lecture (vp_cache) dans l'historique. La rejouer ne change rien : la date est celle de la lecture.
  // Les réglages par annonce passent sous le nouveau numéro après une republication.
  // log, state : à enregistrer (tout ce qui est illisible y reste tel quel ; forme illisible = rendue sans changement).
  // points, items, settings : les mêmes données nettoyées, pour l'affichage.
  function record({ log, state, cache, drafts, now = Date.now() }) {
    const before = cleanLog(log, now).value, next = { ...before }, cleaned = cleanState(state).value, entries = cleaned.items, items = listOf(cache);
    const unreadable = { log: badShape(log), state: badState(state) };
    const rawLog = !unreadable.log && log ? log : {}, rawItems = new Map(Object.entries((!unreadable.state && state && state.items) || {}));
    const lost = new Map(); // points illisibles d'un historique, gardés devant les autres
    for (const [id, raw] of Object.entries(rawLog)) if (ID_RE.test(id) && Array.isArray(raw)) { const bad = raw.filter((p) => !goodPoint(p, now)); if (bad.length) lost.set(id, bad); }
    const locked = (id) => rawLog[id] != null && !Array.isArray(rawLog[id]); // historique d'une autre forme : intouchable
    const at = isObject(cache) && Number(cache.at) > 0 ? Number(cache.at) : null;
    const moved = successors(items, drafts);
    // Du plus récent au plus ancien : une annonce republiée deux fois garde toute sa chaîne.
    const order = [...moved].sort((a, b) => (next[b[0]] ? next[b[0]][0][0] : 0) - (next[a[0]] ? next[a[0]][0][0] : 0));
    for (const [old, id] of order) {
      if (next[old] && !locked(id)) {
        const own = next[id] || [], earlier = next[old].filter((p) => p[1] != null && (!own.length || p[0] < own[0][0]));
        if (earlier.length) next[id] = tidy([...earlier, ...own]);
        delete next[old];
        if (lost.has(old)) { lost.set(id, [...lost.get(old), ...(lost.get(id) || [])]); lost.delete(old); }
      }
      if (isObject(rawItems.get(old)) && (rawItems.get(id) == null || isObject(rawItems.get(id)))) {
        rawItems.set(id, { ...rawItems.get(old), ...rawItems.get(id), ...entries[old], ...entries[id] });
        rawItems.delete(old);
        if (entries[old]) { entries[id] = { ...entries[old], ...entries[id] }; delete entries[old]; }
      }
    }
    if (at != null) {
      for (const it of items) {
        const id = String(it.id), price = typeof it.price === 'number' ? round(it.price) : null;
        // Brouillon : pas encore en vente. Vendue : le montant n'est plus un prix demandé.
        if (moved.has(id) || locked(id) || !ID_RE.test(id) || !validPrice(price) || it.status === 'draft' || it.status === 'sold') continue;
        const points = next[id] || [], last = points[points.length - 1];
        if (last && at <= last[0]) continue; // lecture déjà notée, ou plus ancienne que l'historique
        if (!last || !same(last[1], price)) next[id] = tidy([...points, [at, price]]);
      }
      // Une lecture partielle ou vide ne dit rien des annonces absentes.
      if (items.length && !cache.partial) {
        const present = new Set(items.map((it) => String(it.id)));
        for (const [id, points] of Object.entries(next)) {
          const last = points[points.length - 1];
          if (present.has(id)) { if (last[1] == null && at > last[0]) next[id] = points.slice(0, -1); }
          else if (last[1] != null && at > last[0]) next[id] = tidy([...points, [at, null]]);
        }
      }
    }
    for (const [id, points] of Object.entries(next)) {
      const last = points[points.length - 1];
      if (last[1] == null && now - last[0] > GONE_DAYS * DAY && !lost.has(id)) {
        delete next[id]; delete entries[id];
        if (!damagedEntry(rawItems.get(id))) rawItems.delete(id);
      }
    }
    // Une annonce sans rien de neuf garde sa valeur enregistrée, à l'identique.
    const unchanged = (id) => before[id] && next[id] && JSON.stringify(before[id]) === JSON.stringify(next[id]);
    const kept = Object.entries(rawLog).filter(([id]) => !next[id] && (locked(id) || !ID_RE.test(id) || lost.has(id)));
    const out = new Map([...kept, ...Object.entries(next).map(([id, points]) => [id, unchanged(id) && Array.isArray(rawLog[id]) ? rawLog[id] : [...(lost.get(id) || []), ...points]])]);
    return {
      log: unreadable.log ? log : Object.fromEntries(out), state: unreadable.state ? state : { ...state, items: Object.fromEntries(rawItems) },
      points: next, items: entries, settings: cleaned.settings, moved, unreadable,
      damaged: { log: (id) => locked(id) || lost.has(id), item: (id) => damagedEntry(rawItems.get(id)) },
    };
  }

  // Ce que l'historique permet de dire : premier prix OBSERVÉ (pas forcément le prix de départ), baisses, dernier changement.
  function history(points) {
    const list = (Array.isArray(points) ? points : []).filter((p) => p[1] != null);
    if (!list.length) return null;
    let drops = 0;
    for (let i = 1; i < list.length; i++) if (list[i][1] < list[i - 1][1]) drops++;
    const last = list[list.length - 1];
    return { points: list, first: list[0], last, drops, diff: round(last[1] - list[0][1]), changedAt: list.length > 1 ? last[0] : null };
  }

  // Tracé en escalier : un prix reste le même jusqu'au changement suivant. null s'il n'y a pas au moins 2 prix.
  function chart(points, until, { width = 120, height = 36, pad = 5 } = {}) {
    const h = history(points);
    if (!h || h.points.length < 2) return null;
    const t0 = h.first[0], t1 = Math.max(h.last[0], Number(until) || 0), prices = h.points.map((p) => p[1]);
    const min = Math.min(...prices), max = Math.max(...prices);
    const x = (t) => round(pad + ((t - t0) / (t1 - t0 || 1)) * (width - 2 * pad)), y = (p) => round(height - pad - (max === min ? 0.5 : (p - min) / (max - min)) * (height - 2 * pad));
    const dots = h.points.map(([t, p]) => ({ x: x(t), y: y(p), at: t, price: p }));
    const path = dots.map((d, i) => (i ? `H${d.x}V${d.y}` : `M${d.x} ${d.y}`)).join('') + 'H' + x(t1);
    return { width, height, path, dots };
  }

  // ------------------------------------------------------------------ prix proposé
  const ENDINGS = { ninety: 0.9, ninetynine: 0.99, euro: 0 };
  // Prix le plus proche de `raw` avec la terminaison voulue, entre `low` et le prix actuel (exclu).
  function endingNear(raw, mode, low, price) {
    if (!(mode in ENDINGS)) return null;
    const base = Math.floor(raw);
    return [-1, 0, 1].map((k) => round(base + k + ENDINGS[mode]))
      .filter((p) => p >= low - 1e-9 && p < price - 0.005)
      .sort((a, b) => Math.abs(a - raw) - Math.abs(b - raw) || a - b)[0] ?? null;
  }

  // floor : prix plancher et d'où il vient. Coût inconnu : seul le plancher saisi protège.
  function floorOf(cost, manual, margin) {
    const c = money(cost), byCost = c == null ? null : round(c + margin), m = validPrice(manual) ? manual : null;
    if (byCost == null && m == null) return { floor: null, from: null };
    return m != null && (byCost == null || m >= byCost) ? { floor: m, from: 'manual' } : { floor: byCost, from: 'cost' };
  }

  function propose(item, { settings, cost = null, manual = null }) {
    const s = cleanSettings(settings), price = round(item.price), f = FIELDS[s.unit];
    const level = item.favourites >= s.favHigh ? 'small' : item.favourites === 0 && item.views <= s.viewsLow ? 'big' : 'drop';
    const { floor, from } = floorOf(cost, manual, s.margin);
    const base = { level, floor, floorFrom: from, costUnknown: money(cost) == null, price: null, limited: false };
    const limit = Math.max(MIN_PRICE, floor || 0);
    if (price <= limit + 0.005) return { ...base, blocked: floor != null && floor >= MIN_PRICE ? 'floor' : 'min' };
    const wanted = round(s.unit === 'euro' ? price - s[f[level]] : price * (1 - s[f[level]] / 100));
    const low = Math.max(limit, round(price * (1 - MAX_CUT)));
    let out = Math.max(low, wanted);
    // Sur un petit prix, l'arrondi peut doubler la baisse (2 € → 1 €) : au-delà de 1,5 fois la baisse voulue, on s'en passe.
    const ending = endingNear(out, s.rounding, low, price);
    if (ending != null && price - ending <= 1.5 * (price - wanted) + 0.001) out = ending;
    out = round(Math.min(out, price - 0.01));
    if (out < limit - 0.005) return { ...base, blocked: floor != null ? 'floor' : 'min' };
    return { ...base, price: out, limited: floor != null && wanted < floor - 0.005, blocked: null, percent: Math.round((1 - out / price) * 1000) / 10 };
  }

  const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;
  // Raison en clair. « Au moins » : Vinted ne donne pas la date de mise en ligne, seulement vue par le panel.
  function reason(row) {
    const since = row.from === 'price' ? `${plural(row.wait, 'jour')} depuis le dernier changement de prix`
      : row.from === 'relist' ? `${plural(row.wait, 'jour')} depuis sa republication` : `au moins ${plural(row.wait, 'jour')} en ligne`;
    return `${since[0].toUpperCase()}${since.slice(1)}, ${plural(row.item.favourites, 'favori')}, ${plural(row.item.views, 'vue')}`;
  }
  const ADVICE = {
    small: 'Elle plaît : une petite baisse peut suffire.',
    big: 'Presque personne ne l’a vue : revois d’abord la photo de couverture et le titre.',
    drop: '',
  };

  // Toutes les annonces en ligne, réparties : à revoir, déjà au plancher, mises de côté. « undated » : âge inconnu.
  function overview({ cache, seen, relists, drafts, costs, log, state, now = Date.now() }) {
    const rec = record({ log, state, cache, drafts, now }), s = rec.settings;
    const relistAt = P.lastRelist(Array.isArray(relists) ? relists : []), costMap = isObject(costs) ? costs : {}, seenMap = isObject(seen) ? seen : {};
    const ancestors = new Map([...rec.moved].map(([old, id]) => [id, old]));
    const out = { settings: s, due: [], blocked: [], aside: [], undated: 0, online: 0, unreadable: rec.unreadable };
    if (rec.unreadable.state) return out; // planchers inconnus : aucune proposition plutôt qu'un prix trop bas
    for (const item of listOf(cache)) {
      const id = String(item.id);
      if (item.status !== 'online' || rec.moved.has(id) || !validPrice(item.price)) continue;
      out.online++;
      const info = P.staleInfo(item, { relistAt: relistAt[id], seenAt: seenMap[id], now });
      if (!info) { out.undated++; continue; }
      const badLog = rec.damaged.log(id), entry = rec.items[id] || {}, points = rec.unreadable.log ? [] : rec.points[id] || [], past = history(points);
      const changed = past && past.changedAt ? Math.floor((now - past.changedAt) / DAY) : null;
      const row = {
        id, item, entry, past, points, badLog, badEntry: rec.damaged.item(id), age: info.age,
        wait: changed != null && changed < info.age ? changed : info.age, from: changed != null && changed < info.age ? 'price' : info.from,
      };
      const kept = same(entry.keep, item.price), later = !!entry.later && entry.later.until > now && same(entry.later.price, item.price);
      if (kept || later) { out.aside.push({ ...row, aside: kept ? 'keep' : 'later', until: later ? entry.later.until : null }); continue; }
      if (row.wait < s.days) continue;
      row.proposal = propose(item, { settings: s, cost: costMap[id] ?? costMap[ancestors.get(id)], manual: entry.floor });
      row.urgent = row.wait >= 2 * s.days;
      row.reason = reason(row);
      row.advice = ADVICE[row.proposal.level];
      (row.proposal.blocked ? out.blocked : out.due).push(row);
    }
    // Les plus en retard d'abord, puis les moins aimées, puis les plus chères.
    const urgency = (a, b) => b.wait - a.wait || a.item.favourites - b.item.favourites || b.item.price - a.item.price;
    out.due.sort(urgency); out.blocked.sort(urgency);
    out.aside.sort((a, b) => (a.until || Infinity) - (b.until || Infinity));
    return out;
  }

  const api = { DAY, MAX_POINTS, GONE_DAYS, DEFAULTS, LIMITS, FIELDS, money, parseSettings, cleanSettings, cleanLog, cleanState, patchItem, saveSettings, record, history, chart, floorOf, propose, reason, overview };
  if (isNode) module.exports = api;
  else root.VPRepricing = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
