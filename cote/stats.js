// cote/stats — petites fonctions de texte et de statistiques utilisées par l'estimateur (cote/estim.js).
// Fonctions pures, sans réseau. Mots-clés : fold, tokens, relevance, stats, MIN_REL.
(function (root) {
  // minuscules sans accents
  const fold = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const STOP = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'un', 'une', 'et', 'en', 'a', 'au', 'aux', 'pour', 'avec', 'sans', 'the', 'of', 'and', 'for', 'with']);
  // mots utiles d'un texte (chiffres gardés même d'un seul caractère)
  const tokens = (s) => fold(s).split(/[^a-z0-9+]+/).filter((w) => w && !STOP.has(w) && (w.length > 1 || /\d/.test(w)));
  // variantes qui changent l'article : présentes dans le titre sans être demandées → autre modèle
  const VARIANTS = new Set(['pro', 'max', 'plus', 'mini', 'lite', 'ultra', 'slim', 'xl']);
  const MIN_REL = 0.5;
  // Part des mots de la recherche retrouvés dans le titre (0 à 1). Un numéro demandé absent, ou une variante
  // en plus, donne 0 : « iPhone 12 » ≠ « iPhone 13 », « Air Max 90 » ≠ « Air Max 90 Pro ».
  function relevance(query, title) {
    const q = tokens(query);
    if (!q.length) return 0;
    const t = new Set(tokens(title));
    const qs = new Set(q);
    for (const w of q) if (/\d/.test(w) && !t.has(w)) return 0;
    for (const w of t) if (VARIANTS.has(w) && !qs.has(w)) return 0;
    return q.filter((w) => t.has(w)).length / q.length;
  }
  const qt = (a, q) => { const p = (a.length - 1) * q, b = Math.floor(p); return a[b + 1] !== undefined ? a[b] + (p - b) * (a[b + 1] - a[b]) : a[b]; };
  const r2 = (n) => Math.round(n * 100) / 100;
  // médiane et quartiles d'une liste de prix
  function stats(values) {
    const a = (values || []).filter(Number.isFinite).sort((x, y) => x - y);
    if (!a.length) return null;
    return { n: a.length, min: a[0], max: a[a.length - 1], q1: r2(qt(a, 0.25)), med: r2(qt(a, 0.5)), q3: r2(qt(a, 0.75)) };
  }
  const api = { fold, tokens, relevance, stats, MIN_REL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.VH = root.VH || {}).stats = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);