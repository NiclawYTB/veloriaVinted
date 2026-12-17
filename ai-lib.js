// Échange avec une IA (Claude, ChatGPT) : export des annonces avec les consignes, puis lecture de sa réponse.
// Fonctions pures, testées. Rien n'est envoyé par l'extension : l'utilisateur transmet le fichier lui-même.
// Mots-clés : buildExport, parseSuggestions, LIMITS.
(function (root) {
  const LIMITS = { title: 100, description: 2000, advice: 1000, priceMin: 1, priceMax: 100000 };
  const STATUS = { online: 'en ligne', draft: 'brouillon', reserved: 'réservée', sold: 'vendue', hidden: 'masquée' };
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const str = (v) => (typeof v === 'string' ? v.trim() : '');

  // Une annonce telle que l'IA la reçoit : seulement ce que le panel sait, rien d'inventé.
  function articleOf(it, ctx = {}) {
    const id = String(it.id);
    const cost = ctx.costs && ctx.costs[id] != null ? num(Number(ctx.costs[id])) : null;
    const stock = (ctx.stock && ctx.stock[id]) || {};
    const a = {
      id, titre: str(it.title), marque: str(it.brand) || null, taille: str(it.size) || null, etat: str(it.condition) || null,
      statut: STATUS[it.status] || it.status || null, prix: num(it.price), vues: num(it.views) ?? 0, favoris: num(it.favourites) ?? 0,
      photos: num(it.photoCount) ?? null, en_ligne_depuis_jours: num(it.age), endormie: !!it.stale,
    };
    if (ctx.includeCosts && cost != null) a.prix_achat = cost;
    if (ctx.tags && ctx.tags[id]) a.etiquette = ctx.tags[id];
    if (ctx.categories && ctx.categories[id]) a.categorie = ctx.categories[id];
    if (stock.sku) a.sku = String(stock.sku);
    if (it.url) a.url = it.url;
    return a;
  }

  const INSTRUCTIONS = (n, date) => `# Mes annonces Vinted — ${n} article${n > 1 ? 's' : ''} (export du ${date})

Tu es un conseiller pour un revendeur sur Vinted. Voici toutes mes annonces au format JSON (bloc plus bas).

## Ce que je te demande
1. Un **bilan court** : ce qui marche, ce qui bloque (annonces sans vues, sans favoris, endormies, prix incohérents).
2. Pour **chaque annonce qui peut être améliorée** : un meilleur titre, un prix conseillé et, si utile, une description.
3. À la fin, **un seul bloc \`\`\`json** avec tes propositions, exactement dans ce format :

\`\`\`json
{"version":1,"articles":[{"id":"123","titre":"…","prix":12.5,"description":"…","conseil":"…"}]}
\`\`\`

## Règles
- \`id\` : recopie exactement l'identifiant de l'annonce. N'ajoute que les champs que tu changes ; \`conseil\` explique en une ou deux phrases pourquoi.
- \`titre\` : ${LIMITS.title} caractères au plus, marque, type d'article, taille ou modèle et un détail qui fait vendre. Pas de majuscules partout, pas d'emojis en série, pas de mots-clés répétés.
- \`prix\` : un nombre en euros. Tiens compte de l'état, des vues et des favoris${''} ; si \`prix_achat\` est donné, ne propose pas en dessous sans le dire dans \`conseil\`.
- \`description\` : ${LIMITS.description} caractères au plus. Je ne t'envoie pas la description actuelle : n'écris une description qu'à partir des informations fournies. **N'invente jamais** un état, un défaut, une matière, une mesure ou une marque.
- \`etat\`, \`statut\`, \`vues\`, \`favoris\`, \`endormie\` (en ligne depuis longtemps avec peu de favoris) sont des observations, pas des choses à modifier.
- Ignore les annonces vendues pour les propositions.

## Mes annonces
`;

  function buildExport({ items = [], costs = {}, stock = {}, tags = {}, categories = {}, includeCosts = true, now = Date.now() } = {}) {
    const list = (Array.isArray(items) ? items : []).filter((it) => it && it.id != null);
    const date = new Date(now).toISOString().slice(0, 10);
    const articles = list.map((it) => articleOf(it, { costs, stock, tags, categories, includeCosts }));
    const text = INSTRUCTIONS(articles.length, date) + '\n```json\n' + JSON.stringify(articles, null, 1) + '\n```\n';
    return { text, count: articles.length, date };
  }

  // Le dernier bloc JSON de la réponse (ou la réponse entière si c'est du JSON).
  function extractJson(text) {
    const s = String(text || '');
    const blocks = [...s.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1].trim()).filter(Boolean);
    // le dernier ```json` d'abord : une mention de ```json` dans le texte décale les paires de clôtures
    const k = s.toLowerCase().lastIndexOf('```json');
    const last = k >= 0 ? s.slice(k + 7).split('```')[0].trim() : '';
    const candidates = [last, ...blocks.reverse(), s.trim()].filter(Boolean);
    for (const c of candidates) {
      try { return JSON.parse(c); } catch (_) {}
      const i = c.indexOf('{'), j = c.lastIndexOf('}');
      if (i >= 0 && j > i) { try { return JSON.parse(c.slice(i, j + 1)); } catch (_) {} }
    }
    return null;
  }

  function cleanText(v, max) {
    if (typeof v !== 'string') return null;
    const t = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
    return t && t.length <= max ? t : null;
  }

  // Réponse de l'IA → { suggestions: { id: { titre?, prix?, description?, conseil? } }, count, skipped, error }
  function parseSuggestions(text, knownIds, now = Date.now()) {
    const data = extractJson(text);
    const list = Array.isArray(data) ? data : data && Array.isArray(data.articles) ? data.articles : null;
    if (!list) return { suggestions: {}, count: 0, skipped: 0, error: 'Aucun bloc JSON lisible : colle toute la réponse de l’IA, avec le bloc ```json de la fin.' };
    const known = new Set((knownIds || []).map(String));
    const out = {};
    let skipped = 0;
    for (const raw of list) {
      const id = raw && raw.id != null ? String(raw.id).trim() : '';
      if (!id || !known.has(id)) { skipped++; continue; }
      const s = {};
      const titre = cleanText(raw.titre ?? raw.title, LIMITS.title);
      if (titre) s.titre = titre.replace(/\s+/g, ' ');
      const description = cleanText(raw.description, LIMITS.description);
      if (description) s.description = description;
      const p = Number(typeof raw.prix === 'string' ? raw.prix.replace(',', '.').replace(/[^\d.]/g, '') : raw.prix ?? raw.price);
      if (Number.isFinite(p) && p >= LIMITS.priceMin && p <= LIMITS.priceMax) s.prix = Math.round(p * 100) / 100;
      const conseil = cleanText(raw.conseil ?? raw.advice, LIMITS.advice);
      if (conseil) s.conseil = conseil;
      if (!Object.keys(s).length) { skipped++; continue; }
      out[id] = { ...s, at: new Date(now).toISOString() };
    }
    const count = Object.keys(out).length;
    return { suggestions: out, count, skipped, error: count ? null : 'Aucune proposition reconnue pour tes annonces (identifiants inconnus ou champs vides).' };
  }

  // Validation d'une sauvegarde (clé vp_ai_suggestions).
  function clean(value) {
    const out = {}; let skipped = 0;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { value: out, skipped: 0, invalid: value != null };
    for (const [id, s] of Object.entries(value)) {
      if (!/^\d{1,20}$/.test(id) || !s || typeof s !== 'object') { skipped++; continue; }
      const r = parseSuggestions(JSON.stringify([{ id, ...s }]), [id], Date.parse(s.at) || Date.now()).suggestions[id];
      if (r) out[id] = { ...r, at: typeof s.at === 'string' ? s.at : r.at }; else skipped++;
    }
    return { value: out, skipped };
  }

  // Modifications à reporter dans le brouillon d'une republication : { title?, description?, price? }.
  function editsFor(s) {
    if (!s) return null;
    const e = {};
    if (s.titre) e.title = s.titre;
    if (s.description) e.description = s.description;
    if (s.prix != null) e.price = s.prix;
    return Object.keys(e).length ? e : null;
  }

  const api = { LIMITS, articleOf, buildExport, extractJson, parseSuggestions, clean, editsFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPAi = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);