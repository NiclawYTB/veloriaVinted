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
  // Texte saisi → { value } en euros (null si vide) ou { error }. Jamais d'arrondi ni d'interprétation silencieuse :
  // « € » seulement à la fin ou à la place de la virgule (25€50), espaces et points seulement entre groupes de trois chiffres.
  const UNREADABLE = { error: 'Montant illisible : écris par exemple 25 ou 25,50.' };
  function parseMoney(text) {
    let t = String(text ?? '').replace(/[\s\u00a0\u202f]/g, ' ').trim();
    if (!t) return { value: null };
    if (/^[-−]/.test(t)) return { error: 'Le montant ne peut pas être négatif.' };
    t = /^[^,€]*\d ?€ ?\d{2}$/.test(t) && !/\.\d{1,2} ?€/.test(t) ? t.replace(/ ?€ ?/, ',') : t.replace(/ ?€$/, '');
    if (/^\d+,\d{3,}$/.test(t) || /^(0\d*|\d{4,})\.\d{3,}$/.test(t) || /^\d+\.\d{4,}$/.test(t)) return { error: 'Deux chiffres au plus après la virgule.' };
    const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(t) || /^([1-9]\d{0,2}(?: \d{3})+)(?:[.,](\d{1,2}))?$/.exec(t) || /^([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(t);
    if (!m) return UNREADABLE;
    const n = Number(m[1].replace(/[ .]/g, '') + '.' + (m[2] || '0'));
    return n > MAX_EURO ? { error: 'Montant trop élevé (1 000 000 € au plus).' } : { value: Math.round(n * 100) / 100 };
  }
  function parsePercent(text) {
    const t = String(text ?? '').trim(), r = t.includes('€') || t === '%' ? UNREADABLE : parseMoney(t.replace(/%$/, ''));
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
  // Principe : un faux rapprochement fausse la médiane, donc le verdict. En cas de doute, le cas est écarté et compté comme tel.
  const words = (t) => new Set(t.split(' '));
  // Mots sans valeur pour reconnaître l'article (langue, état, envoi).
  const STOP = words('a au aux avec ce cette comme complet complete compatible d de des du en est et etat excellent facture fonctionne fonctionnel fonctionnelle garantie generation il je jeu jeux l la le les ma mes mon n neuf neuve '
    + 'non occasion officiel officielle original originale ou par parfait parfaite parfaitement plus pour propre qualite que rapide rare s sa se ses son sous sur teste testee tout toute tres un une vend vendu vends version video y '
    + 'console bon bonne beau belle c gen vf fr of the and marche nickel impeccable superbe envoi livraison possible prix peu servi comprise compris inclus incluse accessoire ensemble pack edition cartouche blister');
  const COLORS = words('noir noire blanc blanche rouge bleu bleue vert verte gris grise rose jaune violet violette orange argent dore doree');
  const LOOK = words('slim fat stockage hdmi cuh pal salon portable reconditionne reconditionnee revise revisee nettoye nettoyee charge usb origine');
  const MAKERS = words('sony nintendo microsoft sega nvidia amd');
  const PLATFORMS = words('ps psp vita switch xbox wii wiiu ds 3ds 2ds n64 nes snes gameboy gba gamecube megadrive dreamcast saturn');
  // Objets vendus à part : « Manette PS4 » n'est ni une PS4, ni un jeu PS4.
  const TYPES = words('manette joycon cable chargeur coque housse sacoche boite boitier notice casque micro clavier souris tapis webcam camera moniteur waterblock ventilateur ventirad support station dock skin '
    + 'adaptateur telecommande batterie alimentation figurine amiibo peluche poster puzzle lego autocollant sticker steelbook guide livre memoire volant carte vitre verre film protection pochette etui sangle bracelet lecteur grip joystick jaquette');
  const INSIDE = words('boite boitier notice jaquette steelbook'); // après le titre : « Zelda Switch avec boîte » reste le jeu
  const MINOR = words('boite boitier notice jaquette cable chargeur housse');
  const PC = words('pc ordinateur setup config configuration tour laptop macbook legion loq omen victus predator katana pavilion ideapad thinkpad zenbook vivobook alienware inspiron');
  const GPU = words('rtx gtx rx'), PART = words('rtx gtx rx ryzen xeon intel processeur cpu ssd nvme ddr ram barrette');
  const DECISIVE = words('edge elite scuf digital digitale numerique collector feu feuille'); // même nom, tout autre prix
  const AFTER_NUMBER = words('ti super xt xtx gre max plus ultra mini pro lite oled');
  const AFTER_PLATFORM = words('pro lite oled advance color sp one serie mini');
  const AFTER_VARIANT = words('x s super max ti');
  const ROMAN = { ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9', xii: '12', xiii: '13', xv: '15', xvi: '16' };
  const TYPOS = ['manette', 'console', 'playstation', 'chargeur', 'portable', 'ordinateur', 'gamecube', 'dreamcast'];
  const ALIASES = [[/\b\d{3,4} ?p\b|\b\d{2,3} ?hz\b|\b4 ?k\b/g, ' '], // 1080p n'est pas une GTX 1080
    [/\bsw(ich|itsh|icth|tich)\b/g, 'switch'], [/play ?stations?/g, 'ps'], [/\bps ?one\b/g, 'ps1'], [/game ?boy/g, 'gameboy'], [/\bgameboy advance\b/g, 'gba'], [/game ?cube/g, 'gamecube'], [/mega ?drive/g, 'megadrive'],
    [/\bsuper (nintendo|nes)\b/g, 'snes'], [/\b(nintendo|n) ?64\b/g, 'n64'], [/\bwii u\b/g, 'wiiu'], [/\bjoy con/g, 'joycon'], [/\becrans?\b/g, 'moniteur'],
    // « DualShock 4 » = manette PS4, « DualSense » = manette PS5.
    [/\b(manettes? )?dual ?shock ?([1-4])\b/g, ' manette ps$2 '], [/\b(manettes? )?dual ?shock\b/g, ' manette '], [/\b(manettes? )?dual ?sense\b/g, ' manette ps5 '],
    [/\bgta (v|5)\b/g, 'gta 5'], [/\b(pour|compatibles?( avec)?|sur) pc\b/g, ' '], [/(\bps ?\d\b.*?)\bcompatibles?( avec)? ps ?\d\b/g, '$1'],
    [/\b(cartes? graphiques?|gpu|cg|geforce|radeon)\b/g, ' ']];
  const singular = (w) => (w.length > 3 && !PLATFORMS.has(w) ? w.replace(/s$/, '') : w);
  const plain = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe');
  // Une seule faute (lettre en trop, en moins, changée ou inversée), même première lettre.
  function oneTypo(a, b) {
    if (a === b) return true;
    if (a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
    let i = 0, x = a.length, y = b.length;
    while (i < x && i < y && a[i] === b[i]) i++;
    while (x > i && y > i && a[x - 1] === b[y - 1]) { x--; y--; }
    return (x - i <= 1 && y - i <= 1) || (x - i === 2 && y - i === 2 && a[i] === b[i + 1] && a[i + 1] === b[i]);
  }

  function describe(text) {
    const pad = /dual ?(shock|sense)/i.test(text); // manette nommée : « PS4 DualShock 4 »
    let s = ' ' + plain(text).replace(/[+&]/g, ' avec ').replace(/[^a-z0-9]+/g, ' ') + ' ';
    s = s.replace(/[a-z]{6,}/g, (w) => TYPOS.find((k) => oneTypo(singular(w), k)) || w);
    for (const [re, to] of ALIASES) s = s.replace(re, to);
    const BROKEN = /\b(hs|en panne|defectueu\w*|pour pieces?|a reparer|ne (marche|fonctionne) (pas|plus)|non fonctionnel\w*)\b/g;
    // « Lot de 3 manettes », « 2 manettes PS4 » : un autre prix que l'objet seul. Le nombre compte.
    const LOT = /\blots?\b(?: de)?(?: (\d+))?|^ *([2-9]|\d\d|deux|trois|quatre)(?= (?:manettes?|jeux)\b)|\bx ?([2-9])\b(?= *$)/;
    const broken = s.search(BROKEN) >= 0, lotMatch = LOT.exec(s);
    const lot = lotMatch ? 'lot' + (lotMatch[1] || { deux: 2, trois: 3, quatre: 4 }[lotMatch[2]] || lotMatch[2] || lotMatch[3] || '') : '';
    s = s.replace(BROKEN, ' ').replace(LOT, ' ').replace(/\bsans (la |le |les |sa |son |ses )?[a-z]+/g, ' ');
    const raw = s.match(/(?:n64|[23]ds)(?![a-z0-9])|[a-z]+|\d+/g) || [];
    const found = [], numbers = new Set(), caps = new Set(), variants = new Set(), follows = new Map(), seq = [];
    let prev = '', prevKind = '';
    for (let i = 0; i < raw.length; i++) {
      const t = ROMAN[raw[i]] || raw[i], unit = raw[i + 1], w = STOP.has(t) ? t : singular(t);
      if (/^\d+$/.test(t)) {
        if (/^(go|gb|to|tb)$/.test(unit || '')) { caps.add(Number(t) * (unit[0] === 't' ? 1000 : 1)); i++; continue; } // 500 Go, 1 To
        // « PS4 2 manettes » : un nombre d'accessoires fournis, pas un modèle.
        if (unit && /^[1-9]$/.test(t) && prevKind && !PLATFORMS.has(prev) && /^(manettes?|jeux?)$/.test(unit)) { seq.push('avec'); prev = 'avec'; prevKind = 'word'; continue; }
        const n = String(Number(t));
        numbers.add(n);
        if (prevKind === 'word') follows.set(prev, (follows.get(prev) || new Set()).add(n));
        prev = n; prevKind = 'number'; continue;
      }
      if ((prevKind === 'number' && AFTER_NUMBER.has(w)) || (prevKind === 'word' && (PLATFORMS.has(prev) || prev === 'manette') && AFTER_PLATFORM.has(w)) || (prevKind === 'variant' && AFTER_VARIANT.has(w))) {
        variants.add(w); prev = w; prevKind = 'variant'; continue;
      }
      prev = w; prevKind = 'word'; seq.push(w);
      if (w.length > 1 && !STOP.has(w) && !found.includes(w)) found.push(w);
    }
    const d = { numbers, caps, variants, follows, broken, lot, ...classify(seq, s, { caps, numbers, variants, pad }) };
    if (d.kind !== 'part') for (const w of seq) if (DECISIVE.has(w)) variants.add(w.replace(/^(digitale|numerique)$/, 'digital'));
    // Couleur et aspect ne comptent pas pour une console ou un accessoire, mais « Pokémon Rouge » n'est pas « Pokémon Bleu ».
    const loose = d.kind === 'console' || d.kind === 'pc' || d.kind === 'part' || d.kind.startsWith('acc:');
    // « Nintendo Switch » et « Switch » : le fabricant ne compte pas quand il reste autre chose.
    const kept = found.filter((w) => !MAKERS.has(w) && !DECISIVE.has(w) && !(loose && COLORS.has(w)) && !LOOK.has(w) && !(d.kind === 'pc' && PC.has(w)));
    return { ...d, words: kept.length ? kept : found.filter((w) => MAKERS.has(w)) };
  }

  // Ce qui est vendu : console, game, acc:…, pc, part (composant) ou other. multi = vendu avec autre chose de valeur, ou doute.
  function classify(seq, s, { caps, numbers, variants, pad }) {
    const at = (test) => seq.findIndex(test), before = (a, b) => a >= 0 && (b < 0 || a < b);
    const unknown = (w) => w.length > 1 && ![STOP, COLORS, LOOK, MAKERS, PLATFORMS, TYPES, DECISIVE].some((set) => set.has(w));
    const platform = at((w) => PLATFORMS.has(w)), type = at((w) => TYPES.has(w)), jeu = at((w) => w === 'jeu' || w === 'jeux'), box = at((w) => w === 'console');
    const link = seq.findIndex((w, i) => i > 0 && (w === 'avec' || (w === 'et' && before(platform, i)))), computer = at((w) => PC.has(w)), start = at((w) => unknown(w) || PLATFORMS.has(w));
    const head = link < 0 ? seq : seq.slice(0, link), rest = link < 0 ? [] : seq.slice(link + 1);
    const extra = (allowed) => rest.some((w) => unknown(w) || w === 'jeu' || w === 'jeux' || PLATFORMS.has(w) || (TYPES.has(w) && !allowed(w)));
    const accessory = type >= 0 && !before(link, type) && !before(box, type) && !(INSIDE.has(seq[type]) && before(start, type));
    // « PS4 slim manette » : console ou manette ? Sans « avec » ni « manette » en tête, on ne tranche pas.
    if (accessory && before(platform, type) && /^(manette|joycon)$/.test(seq[type]) && !(pad && !caps.size && !variants.size && !seq.includes('slim') && !seq.includes('fat'))) return { kind: 'console', multi: true, portable: false };
    if (accessory && !before(computer, type)) return { kind: 'acc:' + seq[type], multi: extra((w) => MINOR.has(w)), portable: false };
    const parts = seq.filter((w) => PART.has(w)), gpu = parts.some((w) => GPU.has(w));
    const laptop = seq.includes('portable') && platform < 0 && box < 0;
    if ((computer >= 0 && !before(jeu, computer)) || (gpu && (laptop || parts.some((w) => !GPU.has(w)) || /\bi ?[3579]\b/.test(s) || caps.size > 1 || [...caps].some((c) => c >= 32) || ['14', '15', '16', '17'].some((n) => numbers.has(n))))) return { kind: 'pc', multi: false, portable: seq.includes('portable') || seq.includes('laptop') };
    if (parts.length) return { kind: 'part', multi: extra(() => true), portable: false };
    if (platform >= 0 || box >= 0) {
      const special = seq.includes('edition') && before(platform, seq.indexOf('edition')); // « Switch édition Zelda » : console ou jeu, on ne tranche pas
      const game = head.includes('jeu') || head.includes('jeux'), named = head.some(unknown);
      if (before(box, jeu) && head.includes('console') && !before(at(unknown), box)) return { kind: 'console', multi: named || game || special || extra(() => true), portable: false };
      return game || named ? { kind: 'game', multi: special || extra((w) => MINOR.has(w)), portable: false } : { kind: 'console', multi: special || extra(() => true), portable: false };
    }
    return { kind: jeu >= 0 ? 'game' : 'other', multi: false, portable: false };
  }
  const bigNumbers = (d) => [...d.numbers].filter((n) => n.length >= 3);
  const searchable = (d) => d.words.length > 0 || bigNumbers(d).length > 0;
  const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
  // Numéro collé à un mot que l'on n'a pas tapé : « Switch 2 » n'est pas « Switch ». Une taille (34 à 50) ou une année ne change pas le modèle.
  const modelNumber = (n) => !((n >= 34 && n <= 50) || (n >= 1970 && n <= 2039));

  // q, c : describe(). 'yes' = ressemblant ; 'near' = proche mais autre modèle, objet ou état, ou doute ; 'no'.
  function match(q, c, extraWords = []) {
    if (!searchable(q)) return 'no';
    const all = new Set([...c.words, ...extraWords]);
    const known = (w) => all.has(w) || (w.length >= 6 && !PLATFORMS.has(w) && !TYPES.has(w) && [...all].some((x) => x.length >= 6 && oneTypo(w, x)));
    const missing = q.words.filter((w) => !known(w)), common = q.words.length - missing.length, big = bigNumbers(q).length * 2;
    if ((q.words.length && !common && !big) || (common + big) / (q.words.length + big) < 0.6) return 'no';
    for (const n of q.numbers) if (!c.numbers.has(n)) return common ? 'near' : 'no';
    if (!q.words.length && c.kind !== 'part') return 'near'; // « 3060 » tout seul : seulement un composant
    if (missing.length) return 'near'; // tous les mots distinctifs du nom tapé, pas seulement la plupart
    for (const w of q.words) {
      const theirs = c.follows.get(w), mine = q.follows.get(w);
      if (!theirs) continue;
      if (mine ? ![...mine].some((n) => theirs.has(n)) : [...theirs].some((n) => !q.numbers.has(n) && modelNumber(Number(n)))) return 'near';
    }
    if (q.kind !== c.kind && !(q.kind === 'other' && (c.kind === 'game' || c.kind === 'part'))) return 'near';
    if (q.multi !== c.multi || q.portable !== c.portable || q.broken !== c.broken || q.lot !== c.lot || !sameSet(q.variants, c.variants)) return 'near';
    if (q.caps.size && c.caps.size && ![...q.caps].some((x) => c.caps.has(x))) return 'near';
    if (!q.kind.startsWith('acc:')) { // « Pokémon Rouge » : ni « Rouge et Bleu », ni « Rouge Feu »
      const asked = q.words.filter((w) => COLORS.has(w));
      if (asked.length && c.words.some((w) => COLORS.has(w) && !asked.some((x) => w.startsWith(x.slice(0, 4))))) return 'near';
    }
    // « Call of Duty » n'est pas « Call of Duty Black Ops 3 » : un épisode numéroté que l'on n'a pas tapé.
    if (c.kind === 'game' && [...c.follows].some(([w, ns]) => !PLATFORMS.has(w) && [...ns].some((n) => !q.numbers.has(n) && modelNumber(Number(n))))) return 'near';
    // « Jeu PS4 » sans titre : seulement d'autres jeux sans titre, pas le prix d'un jeu précis.
    if (q.kind === 'game' && !q.words.some((w) => !PLATFORMS.has(w)) && c.words.some((w) => !PLATFORMS.has(w))) return 'near';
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
