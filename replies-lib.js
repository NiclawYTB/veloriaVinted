// Messages : modèles de réponses à copier, aide à la négociation et journal des offres.
// Fonctions pures, testées sous Node. RIEN n'est envoyé : l'utilisateur copie le texte et le colle lui-même.
// vp_replies ne garde que ce qui change (modèles modifiés, créés, supprimés, favoris, réglages) : les textes d'origine restent ici.
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const Lbc = isNode ? require('./lbc-lib.js') : root.VPLbc; // currentItem : suit une annonce republiée
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const LIMITS = { label: 80, text: 1000, custom: 300, offers: 20000, title: 200, pseudo: 40, note: 300, delay: 60 };

  const PLATFORMS = { all: 'Partout', vinted: 'Vinted', lbc: 'Leboncoin' };
  const SITUATIONS = [
    ['low', 'Offre trop basse'], ['accepted', 'Offre acceptée'], ['last', 'Dernier prix'], ['available', 'Encore disponible ?'],
    ['bundle', 'Demande de lot'], ['details', 'Photos ou état'], ['shipping', 'Délai d’envoi'], ['late', 'Colis en retard'],
    ['thanks', 'Merci après la vente'], ['sold', 'Article vendu'], ['handover', 'Remise en main propre'], ['offsite', 'Paiement ou échange hors du site'],
    ['other', 'Autre'],
  ].map(([key, label]) => ({ key, label }));
  const SITUATION_KEYS = new Set(SITUATIONS.map((s) => s.key));

  const t = (id, situation, platform, label, text) => ({ id, situation, platform, label, text });
  const BUILTIN = [
    t('low-counter', 'low', 'all', 'Contre-proposition', 'Bonjour, merci pour votre offre. {offre}, c’est un peu bas pour moi. Je peux descendre à {contre} si ça vous va. Bonne journée !'),
    t('low-short', 'low', 'all', 'Contre-proposition courte', 'Bonjour, merci pour l’offre. Je peux faire {contre}, mais pas moins.'),
    t('low-firm', 'low', 'all', 'Je garde mon prix', 'Bonjour, merci pour votre offre, mais je ne peux pas descendre à {offre}. Je reste à {prix}. Si vous changez d’avis, écrivez-moi.'),
    t('accepted-vinted', 'accepted', 'vinted', 'D’accord, achat sur Vinted', 'Bonjour, c’est d’accord pour {offre}. Vous pouvez finaliser l’achat sur Vinted, j’envoie le colis {delai}. Merci !'),
    t('accepted-lbc', 'accepted', 'lbc', 'D’accord, envoi ou main propre', 'Bonjour, c’est d’accord pour {offre}. On peut faire l’envoi avec le paiement sécurisé de Leboncoin, ou se voir en main propre. Dites-moi ce qui vous arrange.'),
    t('last-counter', 'last', 'all', 'Mon dernier prix', 'Bonjour, mon dernier prix est {contre}. Je ne peux pas descendre plus bas, désolé.'),
    t('last-firm', 'last', 'all', 'Déjà au plus juste', 'Bonjour, le prix est déjà au plus juste, je reste à {prix}. Merci de votre compréhension.'),
    t('available-yes', 'available', 'all', 'Oui, disponible', 'Bonjour, oui, c’est toujours disponible. Si vous avez une question, n’hésitez pas.'),
    t('available-reserved', 'available', 'all', 'Déjà réservé', 'Bonjour, c’est réservé pour le moment. Si la vente ne se fait pas, je vous le dirai.'),
    t('bundle-ask', 'bundle', 'all', 'Quels articles ?', 'Bonjour, oui, je peux vous faire un lot. Dites-moi quels articles vous intéressent et je vous fais un prix.'),
    t('bundle-price', 'bundle', 'all', 'Prix du lot', 'Bonjour, pour le lot, je peux vous faire {contre} au total. Ça vous va ?'),
    t('details-photos', 'details', 'all', 'Autres photos', 'Bonjour, bien sûr, je peux vous faire d’autres photos. Quel détail voulez-vous voir ?'),
    t('details-state', 'details', 'all', 'Question sur l’état', 'Bonjour, l’état est celui de l’annonce et des photos. Si vous avez un doute sur un point précis, dites-moi lequel et je vérifie.'),
    t('shipping-delay', 'shipping', 'all', 'Quand j’envoie', 'Bonjour, j’envoie le colis {delai} après l’achat. Vous pourrez suivre la livraison dès qu’il est déposé.'),
    t('late-carrier', 'late', 'all', 'Colis parti, livraison en retard', 'Bonjour, désolé pour l’attente. Le colis est bien parti, vous pouvez voir où il en est avec le suivi. S’il ne bouge toujours pas, dites-le-moi et on regarde ensemble.'),
    t('late-me', 'late', 'all', 'Pas encore envoyé', 'Bonjour, désolé, j’ai pris du retard. Je dépose le colis {delai}. Merci de votre patience.'),
    t('thanks', 'thanks', 'all', 'Merci pour l’achat', 'Bonjour, merci pour votre achat ! Si quelque chose ne va pas à la réception, écrivez-moi et on trouve une solution.'),
    t('thanks-name', 'thanks', 'all', 'Merci, avec le prénom', 'Merci {prenom} pour votre achat ! J’espère que tout vous plaira. Bonne journée.'),
    t('sold', 'sold', 'all', 'C’est vendu', 'Bonjour, désolé, c’est déjà vendu. Vous pouvez regarder mes autres annonces, il y a peut-être quelque chose qui vous plaira.'),
    t('handover-vinted', 'handover', 'vinted', 'Je préfère l’envoi', 'Bonjour, je préfère l’envoi par Vinted : le colis est suivi et le paiement passe par le site, c’est plus sûr pour nous deux.'),
    t('handover-lbc', 'handover', 'lbc', 'Oui, on fixe un rendez-vous', 'Bonjour, oui, la remise en main propre est possible. Quel jour et vers quelle heure ça vous arrange ? On peut se retrouver dans un lieu public.'),
    t('offsite-vinted', 'offsite', 'vinted', 'Je reste sur Vinted', 'Bonjour, je préfère rester sur Vinted pour le paiement et les messages. Ça nous protège tous les deux. Si ça vous intéresse toujours, vous pouvez acheter directement sur l’annonce.'),
    t('offsite-lbc', 'offsite', 'lbc', 'Je reste sur Leboncoin', 'Bonjour, je préfère rester sur la messagerie et le paiement sécurisé de Leboncoin. Ça nous protège tous les deux. Merci de votre compréhension.'),
  ];
  const BY_ID = new Map(BUILTIN.map((x) => [x.id, x]));

  // ---------------------------------------------------------------- variables
  const VARIABLES = [
    ['article', 'Article'], ['prix', 'Ton prix'], ['offre', 'Offre reçue'], ['contre', 'Contre-offre'], ['prenom', 'Prénom'], ['delai', 'Délai d’envoi'],
  ].map(([key, label]) => ({ key, label }));
  const VAR_LABEL = new Map(VARIABLES.map((v) => [v.key, v.label]));
  const varKey = (raw) => { const k = raw.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase(); return VAR_LABEL.has(k) ? k : null; };

  // Montant écrit par une personne. Entier seul ou en milliers (« 1 250 », « 1.250 »), puis centimes : « 25,50 », « 25.50 » (pavé numérique), « 25€50 ».
  // « € » : seulement à la fin ou comme séparateur des centimes. Tout le reste (« 25 50 », « 25€5 ») est refusé, jamais deviné.
  const AMOUNT = /^(\d+|\d{1,3}(?: \d{3})+|\d{1,3}(?:\.\d{3})+)(?:[.,](\d{1,2}) ?€?|€(\d{2})| ?€)?$/;
  function money(v) {
    let n = typeof v === 'number' ? v : NaN;
    if (typeof v === 'string') { const m = v.trim().replace(/\s/g, ' ').match(AMOUNT); if (m) n = Number(m[1].replace(/[ .]/g, '') + '.' + (m[2] || m[3] || '0')); }
    return n > 0 && n <= 1e6 && round(n) > 0 ? round(n) : null;
  }
  const euro = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace('.', ',')) + ' €';

  // Texte découpé une seule fois : une valeur (un titre d'annonce…) n'est jamais relue comme une variable.
  // Toute accolade restante est une erreur : jamais de « {prix} » copié par mégarde.
  function parts(text, values = {}) {
    const out = [];
    const push = (p) => { if (p.text) out.push(p); };
    let last = 0;
    const src = String(text ?? '');
    for (const m of src.matchAll(/\{([^{}\n]*)\}|[{}]/g)) {
      push({ type: 'text', text: src.slice(last, m.index) });
      last = m.index + m[0].length;
      const key = m[1] == null ? null : varKey(m[1]);
      const value = key && values[key] != null ? String(values[key]).trim() : '';
      if (!key) push({ type: 'unknown', text: m[0] });
      else if (value) push({ type: 'value', key, text: value });
      else push({ type: 'missing', key, text: '{' + key + '}' });
    }
    push({ type: 'text', text: src.slice(last) });
    return out;
  }
  const uniq = (list) => [...new Set(list)];
  function fill(text, values) {
    const p = parts(text, values);
    const missing = uniq(p.filter((x) => x.type === 'missing').map((x) => x.key));
    const unknown = uniq(p.filter((x) => x.type === 'unknown').map((x) => x.text));
    return { ok: !missing.length && !unknown.length, text: p.map((x) => x.text).join(''), missing, unknown, parts: p };
  }
  // Champs du formulaire → valeurs prêtes à écrire. Un montant illisible est signalé, pas deviné.
  function contextValues(fields = {}) {
    const values = {}, invalid = [];
    for (const { key } of VARIABLES) {
      const raw = String(fields[key] ?? '').trim();
      if (!raw) continue;
      if (key === 'prix' || key === 'offre' || key === 'contre') {
        const n = money(raw);
        if (n == null) invalid.push(key); else values[key] = euro(n);
      } else values[key] = raw.replace(/\s+/g, ' ');
    }
    return { values, invalid };
  }

  // ---------------------------------------------------------------- modèles et réglages
  const DEFAULTS = { step: 'half', maxDiscount: 20, minMargin: 5, delay: '' };
  const STEPS = { quarter: ['Un quart du chemin', 0.25], half: ['La moitié du chemin', 0.5], max: ['Tout de suite ma remise maximale', 1] };
  const numberIn = (v, min, max, def) => { const n = typeof v === 'string' && v.trim() ? Number(v.trim().replace(',', '.')) : typeof v === 'number' ? v : NaN; return Number.isFinite(n) ? round(Math.min(max, Math.max(min, n))) : def; };
  function normalizeSettings(raw) {
    const s = isObject(raw) ? raw : {};
    return {
      step: typeof s.step === 'string' && own(STEPS, s.step) ? s.step : DEFAULTS.step,
      maxDiscount: numberIn(s.maxDiscount, 0, 90, DEFAULTS.maxDiscount),
      minMargin: numberIn(s.minMargin, 0, 10000, DEFAULTS.minMargin),
      delay: typeof s.delay === 'string' ? s.delay.replace(/\s+/g, ' ').trim().slice(0, LIMITS.delay) : DEFAULTS.delay,
    };
  }

  const CUSTOM_RE = /^c-[a-z0-9]{1,40}$/;
  const cleanLabel = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, LIMITS.label) : '');
  const cleanText = (v) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, LIMITS.text) : '');
  function cleanTemplate(raw) {
    if (!isObject(raw)) return null;
    const label = cleanLabel(raw.label), text = cleanText(raw.text);
    if (!label || !text) return null;
    return {
      label, text, situation: SITUATION_KEYS.has(raw.situation) ? raw.situation : 'other',
      platform: typeof raw.platform === 'string' && own(PLATFORMS, raw.platform) ? raw.platform : 'all',
    };
  }
  const FIELDS = ['label', 'text', 'situation', 'platform'];

  // Contenu de vp_replies, sans rien d'inconnu ni aucun texte d'origine.
  function clean(value) {
    if (!isObject(value)) return { value: {}, skipped: 0, invalid: value != null };
    const edited = {}, custom = [], ids = new Set();
    let skipped = 0;
    for (const [id, raw] of Object.entries(isObject(value.edited) ? value.edited : {})) {
      const origin = BY_ID.get(id), tpl = origin && isObject(raw) ? cleanTemplate({ ...origin, ...raw }) : null;
      if (!tpl) { skipped++; continue; }
      const changed = FIELDS.filter((k) => tpl[k] !== origin[k]); // seulement ce qui diffère du modèle d'origine
      if (changed.length) edited[id] = Object.fromEntries(changed.map((k) => [k, tpl[k]]));
    }
    for (const raw of Array.isArray(value.custom) ? value.custom : []) {
      const tpl = isObject(raw) && CUSTOM_RE.test(raw.id) && !ids.has(raw.id) && custom.length < LIMITS.custom ? cleanTemplate(raw) : null;
      if (!tpl) { skipped++; continue; }
      ids.add(raw.id); custom.push({ id: raw.id, ...tpl });
    }
    const list = (v, ok) => { const src = Array.isArray(v) ? v : [], out = uniq(src.filter((x) => typeof x === 'string' && ok(x))); skipped += src.length - out.length; return out; };
    const removed = list(value.removed, (id) => BY_ID.has(id));
    const favourites = list(value.favourites, (id) => BY_ID.has(id) || ids.has(id));
    const out = {};
    if (Object.keys(edited).length) out.edited = edited;
    if (custom.length) out.custom = custom;
    if (removed.length) out.removed = removed;
    if (favourites.length) out.favourites = favourites;
    if (isObject(value.settings)) out.settings = normalizeSettings(value.settings);
    return { value: out, skipped };
  }

  // Tous les modèles affichables : d'origine (avec tes modifications), puis les tiens.
  function templates(state) {
    const s = clean(state).value, removed = new Set(s.removed), fav = new Set(s.favourites);
    return [
      ...BUILTIN.filter((x) => !removed.has(x.id)).map((x) => ({ ...x, ...(s.edited && s.edited[x.id]), builtin: true, edited: !!(s.edited && s.edited[x.id]) })),
      ...(s.custom || []).map((x) => ({ ...x, builtin: false, edited: false })),
    ].map((x) => ({ ...x, favourite: fav.has(x.id) }));
  }

  const fold = (v) => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase();
  const ORDER = new Map(SITUATIONS.map((s, i) => [s.key, i]));
  // Favoris d'abord, puis l'ordre des situations. platform : on garde aussi les modèles « Partout ».
  function filterTemplates(list, { q = '', situation = '', platform = '', favourites = false } = {}) {
    const words = fold(q).split(/\s+/).filter(Boolean);
    return list.map((x, i) => [x, i]).filter(([x]) => (!situation || x.situation === situation) && (!platform || x.platform === 'all' || x.platform === platform) && (!favourites || x.favourite)
      && (!words.length || ((hay) => words.every((w) => hay.includes(w)))(fold(x.label + ' ' + SITUATIONS[ORDER.get(x.situation)].label + ' ' + x.text))))
      .sort(([a, i], [b, j]) => b.favourite - a.favourite || ORDER.get(a.situation) - ORDER.get(b.situation) || i - j).map(([x]) => x);
  }

  // Erreurs d'un modèle avant de l'enregistrer, par champ.
  function templateErrors(raw) {
    const errors = {};
    if (!cleanLabel(raw && raw.label)) errors.label = 'Donne un nom à ce modèle.';
    const text = raw && typeof raw.text === 'string' ? raw.text.trim() : '';
    if (!text) errors.text = 'Écris le message.';
    else if (text.length > LIMITS.text) errors.text = `Message trop long : ${LIMITS.text} caractères au plus.`;
    else {
      const { unknown } = fill(text, {});
      if (unknown.length) errors.text = `Variable inconnue ou accolade oubliée : ${unknown.join(' ')}. Tu peux utiliser ${VARIABLES.map((v) => '{' + v.key + '}').join(', ')}.`;
    }
    return errors;
  }
  // Écritures de vp_replies : on part du contenu enregistré et on ne change que l'élément visé.
  // Ce qui est illisible ou inconnu n'est pas affiché, mais reste tel quel : une écriture ne l'efface jamais.
  function draft(state) {
    const out = isObject(state) ? { ...state } : {};
    const lost = state != null && !isObject(state) ? [state] : [];
    for (const [key, ok] of [['edited', isObject], ['settings', isObject], ['custom', Array.isArray], ['removed', Array.isArray], ['favourites', Array.isArray]]) {
      if (out[key] === undefined) continue;
      if (!ok(out[key])) { if (out[key] !== null) lost.push({ [key]: out[key] }); delete out[key]; }
      else out[key] = Array.isArray(out[key]) ? [...out[key]] : { ...out[key] };
    }
    if (lost.length) out.unreadable = [...(Array.isArray(out.unreadable) ? out.unreadable : []), ...lost];
    return out;
  }
  function tidy(out) { for (const k of ['edited', 'custom', 'removed', 'favourites']) if (out[k] && !Object.keys(out[k]).length) delete out[k]; return out; }
  const isCustom = (raw, id) => isObject(raw) && raw.id === id && !!cleanTemplate(raw);

  // id vide : nouveau modèle personnel (newId obligatoire).
  function saveTemplate(state, id, raw, newId) {
    const out = draft(state), tpl = cleanTemplate(raw), origin = BY_ID.get(id);
    if (!tpl || Object.keys(templateErrors(raw)).length) throw new Error('Modèle incomplet.');
    if (origin) {
      const changed = FIELDS.filter((k) => tpl[k] !== origin[k]); // seulement ce qui diffère du modèle d'origine
      out.edited = { ...out.edited };
      if (changed.length) out.edited[id] = Object.fromEntries(changed.map((k) => [k, tpl[k]])); else delete out.edited[id];
      return tidy(out);
    }
    const custom = out.custom || [], at = id ? custom.findIndex((x) => isCustom(x, id)) : -1;
    if (at >= 0) custom[at] = { id, ...tpl };
    else {
      if ((clean(state).value.custom || []).length >= LIMITS.custom) throw new Error(`${LIMITS.custom} modèles personnels au plus.`);
      custom.push({ id: id || newId, ...tpl });
    }
    out.custom = custom;
    return tidy(out);
  }
  function resetTemplate(state, id) { const out = draft(state); if (out.edited) delete out.edited[id]; return tidy(out); }
  function removeTemplate(state, id) {
    const out = draft(state);
    if (out.favourites) out.favourites = out.favourites.filter((x) => x !== id);
    if (BY_ID.has(id)) out.removed = uniq([...(out.removed || []), id]);
    else if (out.custom) out.custom = out.custom.filter((x) => !isCustom(x, id));
    return tidy(out);
  }
  function restoreRemoved(state) { const out = draft(state); if (out.removed) out.removed = out.removed.filter((x) => !BY_ID.has(x)); return tidy(out); }
  function toggleFavourite(state, id) {
    const out = draft(state), fav = out.favourites || [];
    out.favourites = fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id];
    return tidy(out);
  }
  function saveSettings(state, settings) { const out = draft(state); out.settings = { ...out.settings, ...normalizeSettings(settings) }; return tidy(out); }

  // ---------------------------------------------------------------- négociation
  // Coût d'achat : 0 € est un vrai coût (objet donné), différent de « inconnu ».
  function costOf(v) { if (v == null || String(v).trim() === '') return null; const n = Number(String(v).trim().replace(',', '.')); return Number.isFinite(n) && n >= 0 ? round(n) : null; }
  const profitAt = (amount, cost) => (amount == null || cost == null ? null : round(amount - cost));
  const discount = (price, amount) => (price > 0 && amount > 0 ? round((price - amount) / price * 100) : null);

  // Proposition calculée avec TES règles, jamais une décision. counter = null : rien à proposer (voir status).
  // status : unknown (prix ou offre manquant), full (offre au prix ou plus), below-cost (prix affiché déjà sous coût + marge),
  //          hold (tes règles ne laissent aucune place : garde ton prix), inside (offre déjà dans tes règles), counter.
  function negotiate({ price, offer, cost = null, settings } = {}) {
    const s = normalizeSettings(settings), p = money(price), o = money(offer), c = costOf(cost);
    const out = { price: p, offer: o, cost: c, status: 'unknown', gap: null, gapAmount: null, profit: profitAt(o, c), counter: null, counterProfit: null, floor: null, limitedBy: null };
    if (p == null || o == null) return out;
    out.gap = discount(p, o); out.gapAmount = round(p - o);
    if (o >= p) return { ...out, status: 'full' };
    const byDiscount = round(p * (100 - s.maxDiscount) / 100), byCost = c == null ? null : round(c + s.minMargin);
    out.floor = byCost == null ? byDiscount : Math.max(byDiscount, byCost);
    if (byCost != null && byCost > p) return { ...out, status: 'below-cost' };
    const wanted = p - (p - o) * STEPS[s.step][1];
    if (wanted < out.floor) out.limitedBy = byCost != null && byCost > byDiscount ? 'cost' : 'discount';
    // Montant facile à dire, arrondi vers le haut : jamais sous le plancher.
    const unit = p < 20 ? 0.5 : 1;
    const counter = round(Math.ceil(Math.max(wanted, out.floor) / unit - 1e-9) * unit);
    const inside = o >= out.floor;
    if (counter >= p || counter <= o) return { ...out, status: inside ? 'inside' : 'hold', limitedBy: inside ? null : out.limitedBy };
    return { ...out, status: inside ? 'inside' : 'counter', counter, counterProfit: profitAt(counter, c) };
  }
  // Contre-offre tapée à la main : on prévient, on ne bloque pas.
  function counterWarnings({ price, offer, counter, cost = null, settings } = {}) {
    const s = normalizeSettings(settings), p = money(price), o = money(offer), n = money(counter), c = costOf(cost), out = [];
    if (n == null) return out;
    if (p != null && n > p) out.push('Ta contre-offre dépasse ton prix affiché.');
    if (o != null && n < o) out.push('Ta contre-offre est plus basse que l’offre reçue.');
    if (c != null && n < c) out.push(`À ce prix, tu perds ${euro(round(c - n))} par rapport à ton prix d’achat.`);
    else if (c != null && n < round(c + s.minMargin)) out.push(`Sous ta marge minimale de ${euro(s.minMargin)}.`);
    return out;
  }

  const sameTitle = (a, b) => fold(a).replace(/\s+/g, ' ').trim() === fold(b).replace(/\s+/g, ' ').trim();
  // Annonces trouvées : tous les mots, dans le titre ou la marque. Les brouillons n'ont pas d'acheteur.
  function searchItems(items, q, limit = 8) {
    const words = fold(q).split(/\s+/).filter(Boolean);
    if (!words.length) return { list: [], total: 0 };
    const rank = { online: 0, reserved: 0, hidden: 1, sold: 2 };
    const found = (Array.isArray(items) ? items : []).filter((it) => it && it.status !== 'draft' && ((h) => words.every((w) => h.includes(w)))(fold(it.title + ' ' + (it.brand || ''))));
    return { list: found.sort((a, b) => (rank[a.status] ?? 1) - (rank[b.status] ?? 1)).slice(0, limit), total: found.length };
  }

  // ---------------------------------------------------------------- journal des offres
  const STATUSES = { received: 'Reçue', countered: 'Contre-offre', accepted: 'Acceptée', refused: 'Refusée', dead: 'Sans suite' };
  const ITEM_RE = /^\d{1,32}$/, OFFER_RE = /^[A-Za-z0-9-]{1,64}$/;
  function validDate(v) { if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false; const d = new Date(v + 'T00:00:00Z'); return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v; }
  // Coordonnées reconnaissables. Un nom ou une adresse ne se détecte pas : l'interface le rappelle.
  const CONTACT = /(?:\+33|0033|(?<!\d)0)[\s.()-]*[1-9](?:[\s.-]*\d{2}){4}(?!\d)|[^\s@]+@[^\s@]+\.[^\s@]+/g;
  const hasContact = (v) => String(v ?? '').search(CONTACT) >= 0;
  const line = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');

  function cleanOffer(raw) {
    if (!isObject(raw) || typeof raw.id !== 'string' || !OFFER_RE.test(raw.id) || typeof raw.status !== 'string' || !own(STATUSES, raw.status) || !validDate(raw.date)) return null;
    const title = line(raw.title, LIMITS.title), amount = money(raw.amount);
    if (!title || amount == null) return null;
    const pseudo = line(raw.pseudo, LIMITS.pseudo);
    return {
      id: raw.id, itemId: ITEM_RE.test(String(raw.itemId ?? '')) ? String(raw.itemId) : null, title, price: money(raw.price), amount,
      counter: money(raw.counter), agreed: raw.status === 'accepted' ? money(raw.agreed) : null,
      date: raw.date, platform: raw.platform === 'lbc' ? 'lbc' : 'vinted', status: raw.status,
      pseudo: hasContact(pseudo) ? '' : pseudo, note: line(raw.note, LIMITS.note).replace(CONTACT, '[retiré]'), at: Number(raw.at) > 0 ? Number(raw.at) : 0,
    };
  }
  function cleanOffers(value) {
    if (!Array.isArray(value)) return { value: [], skipped: 0, invalid: value != null };
    const seen = new Set(), out = [];
    for (const raw of value) { const o = cleanOffer(raw); if (o && !seen.has(o.id)) { seen.add(o.id); out.push(o); } }
    return { value: out, skipped: value.length - out.length };
  }
  const byDate = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.at - a.at);

  // Prix conclu proposé quand une offre devient « Acceptée » : la contre-offre si on en était là, sinon l'offre. Modifiable.
  const agreedDefault = (o) => (o.status === 'countered' && o.counter != null ? o.counter : o.amount);

  // Formulaire → { errors par champ, value }. today : AAAA-MM-JJ local.
  function readOffer(form, today) {
    const f = form || {}, errors = {}, text = (k) => String(f[k] ?? '').trim();
    if (!line(f.title, LIMITS.title)) errors.title = 'Indique l’article.';
    if (!text('amount')) errors.amount = 'Indique le montant de l’offre.';
    for (const k of ['amount', 'price', 'counter', 'agreed']) if (text(k) && money(f[k]) == null) errors[k] = 'Montant illisible : écris par exemple 25 ou 25,50.';
    if (!validDate(f.date)) errors.date = 'Choisis une date.';
    else if (today && f.date > today) errors.date = 'Cette date est dans le futur.';
    for (const k of ['pseudo', 'note']) if (hasContact(f[k])) errors[k] = 'Retire le téléphone ou l’e-mail : ils n’ont rien à faire ici.';
    // Offre et contre-offre notées toutes les deux : on ne devine pas laquelle a été conclue.
    if (f.status === 'accepted' && text('counter') && !text('agreed')) errors.agreed = 'Indique le prix conclu.';
    if (!own(STATUSES, String(f.status))) errors.status = 'Choisis un statut.';
    if (Object.keys(errors).length) return { errors, value: null };
    return { errors, value: { itemId: f.itemId || null, title: f.title, price: f.price, amount: f.amount, counter: f.counter, agreed: f.status === 'accepted' ? money(f.agreed) ?? money(f.amount) : null, date: f.date, platform: f.platform, status: f.status, pseudo: f.pseudo, note: f.note } };
  }
  // Écritures du journal : seule l'offre visée change. Les entrées illisibles ne sont pas affichées, mais restent telles quelles.
  const stored = (v) => (Array.isArray(v) ? [...v] : v == null ? [] : [v]);
  const isOffer = (raw, id) => isObject(raw) && raw.id === id && !!cleanOffer(raw);
  const unreadableOffers = (v) => stored(v).filter((raw) => raw != null && !cleanOffer(raw)).length;
  function putOffer(offers, offer) {
    const list = stored(offers), next = cleanOffer(offer);
    if (!next) throw new Error('Offre incomplète.');
    const at = list.findIndex((raw) => isOffer(raw, next.id));
    if (at >= 0) { list[at] = next; return list; }
    if (list.length >= LIMITS.offers) throw new Error('Journal plein : exporte-le puis supprime les offres anciennes.');
    return [next, ...list];
  }
  function setStatus(offers, id, status) {
    const list = stored(offers), at = list.findIndex((raw) => isOffer(raw, id)), o = at < 0 ? null : cleanOffer(list[at]);
    if (o && o.status !== status) list[at] = cleanOffer({ ...o, status, agreed: status === 'accepted' ? agreedDefault(o) : null }) || list[at];
    return list;
  }
  const removeOffer = (offers, id) => stored(offers).filter((raw) => !isOffer(raw, id));

  // Annonce republiée : vr_drafts (ancien → nouveau numéro) est limité, le lien finirait par se perdre. Après une lecture complète,
  // si l'ancienne annonce a disparu et que la nouvelle est vue (pas un brouillon), l'offre passe au nouveau numéro. null = rien à changer.
  function migrateOffers({ offers, items = [], drafts = [], partial = false }) {
    if (partial || !Array.isArray(items) || !items.length) return null;
    const byId = new Map(items.map((it) => [String(it.id), it])), found = new Map();
    const next = (id) => { if (!found.has(id)) { const it = byId.has(id) ? null : Lbc.currentItem(id, byId, drafts); found.set(id, it && it.status !== 'draft' ? String(it.id) : null); } return found.get(id); };
    let changed = false;
    const list = stored(offers).map((raw) => {
      const o = cleanOffer(raw), id = o && o.itemId && next(o.itemId);
      if (!id) return raw;
      changed = true;
      return { ...raw, itemId: id };
    });
    return changed ? list : null;
  }

  function filterOffers(offers, { q = '', status = '', platform = '' } = {}) {
    const words = fold(q).split(/\s+/).filter(Boolean);
    return cleanOffers(offers).value.filter((o) => (!status || o.status === status) && (!platform || o.platform === platform)
      && (!words.length || ((h) => words.every((w) => h.includes(w)))(fold(o.title + ' ' + o.pseudo + ' ' + o.note)))).sort(byDate);
  }

  const mean = (list) => (list.length ? round(list.reduce((a, b) => a + b, 0) / list.length) : null);
  // Remises moyennes, chacune avec son nombre de cas : seules les offres dont le prix affiché (et le prix conclu) est connu comptent.
  function measure(list) {
    const asked = list.map((o) => discount(o.price, o.amount)).filter((d) => d != null);
    const agreed = list.filter((o) => o.status === 'accepted').map((o) => discount(o.price, o.agreed)).filter((d) => d != null);
    return { count: list.length, accepted: list.filter((o) => o.status === 'accepted').length, asked: mean(asked), askedCount: asked.length, agreed: mean(agreed), agreedCount: agreed.length };
  }
  // resolve : numéro d'annonce actuel (une republication change le numéro), pour ne pas couper un objet en deux.
  function offerStats(offers, resolve = (id) => id) {
    const list = cleanOffers(offers).value.sort(byDate), groups = new Map();
    for (const o of list) {
      const key = o.itemId ? 'id:' + resolve(o.itemId) : 'titre:' + fold(o.title);
      if (!groups.has(key)) groups.set(key, { key, title: o.title, last: o.date, offers: [] });
      groups.get(key).offers.push(o);
    }
    const items = [...groups.values()].map((g) => ({ key: g.key, title: g.title, last: g.last, best: Math.max(...g.offers.map((o) => o.amount)), ...measure(g.offers) }))
      .sort((a, b) => b.count - a.count || (a.last < b.last ? 1 : -1));
    return { ...measure(list), items };
  }

  function csvCell(value, text = true) {
    let s = String(value ?? '');
    if (text && /^\s*[=+\-@]|^[\t\r]/.test(s)) s = "'" + s; // neutralise les formules à l'ouverture dans un tableur
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function toCsv(offers) {
    const n = (v) => (v == null ? '' : v.toFixed(2).replace('.', ','));
    const head = ['Date', 'Article', 'Plateforme', 'Prix affiché (EUR)', 'Offre (EUR)', 'Remise demandée (%)', 'Contre-offre (EUR)', 'Prix conclu (EUR)', 'Statut', 'Pseudo', 'Note', 'ID annonce'];
    const NUM = new Set([3, 4, 5, 6, 7]);
    const rows = cleanOffers(offers).value.map((o) => [o.date, o.title, PLATFORMS[o.platform], n(o.price), n(o.amount), n(discount(o.price, o.amount)), n(o.counter), n(o.agreed), STATUSES[o.status], o.pseudo, o.note, o.itemId]);
    return '\uFEFF' + [head.map((h) => csvCell(h)), ...rows.map((r) => r.map((v, i) => csvCell(v, !NUM.has(i))))].map((r) => r.join(';')).join('\r\n');
  }

  const api = {
    LIMITS, PLATFORMS, SITUATIONS, BUILTIN, VARIABLES, DEFAULTS, STEPS, STATUSES, money, euro, parts, fill, contextValues, normalizeSettings, clean, templates, filterTemplates,
    templateErrors, saveTemplate, resetTemplate, removeTemplate, restoreRemoved, toggleFavourite, saveSettings, sameTitle, costOf, profitAt, discount, negotiate, counterWarnings, searchItems,
    hasContact, cleanOffer, cleanOffers, agreedDefault, readOffer, putOffer, setStatus, removeOffer, unreadableOffers, migrateOffers, filterOffers, offerStats, toCsv,
  };
  if (isNode) module.exports = api;
  else root.VPReplies = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
