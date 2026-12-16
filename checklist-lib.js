// Liste de contrôle de préparation d'une annonce : fonctions pures, testées sous Node.
// Elle signale ce qui manque ; elle ne complète ni n'invente jamais une caractéristique.
(function (root) {
  const MIN_PHOTOS = 3;
  const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
  const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

  // Points cochés par l'utilisateur : l'extension ne peut pas les vérifier elle-même.
  const MANUAL = [
    { key: 'description', label: 'Description relue' },
    { key: 'defects', label: 'Défauts vérifiés et décrits (ou aucun défaut)' },
    { key: 'measurements', label: 'Mesures ou détails utiles indiqués' },
  ];
  const MANUAL_KEYS = MANUAL.map((m) => m.key);

  // Annonces concernées : celles qu'on prépare ou qui sont en vente.
  const applies = (item) => !!item && (item.status === 'online' || item.status === 'draft');
  const filled = (v) => v != null && String(v).trim() !== '';

  function evaluate(item, { cost = null, stock = null, manual = null } = {}) {
    const m = manual && typeof manual === 'object' ? manual : {};
    const photos = Number(item && item.photoCount) || 0;
    const checks = [
      { key: 'photos', label: 'Au moins ' + MIN_PHOTOS + ' photos (' + photos + ')', ok: photos >= MIN_PHOTOS, source: 'vinted' },
      { key: 'price', label: 'Prix affiché', ok: typeof (item && item.price) === 'number' && item.price > 0, source: 'vinted' },
      { key: 'brand', label: 'Marque renseignée', ok: filled(item && item.brand), source: 'vinted' },
      { key: 'condition', label: 'État renseigné', ok: filled(item && item.condition), source: 'vinted' },
      { key: 'cost', label: 'Prix d’achat noté', ok: cost != null && Number.isFinite(Number(cost)), source: 'local' },
      { key: 'location', label: 'Emplacement de rangement noté', ok: !!(stock && filled(stock.location)), source: 'local' },
      ...MANUAL.map((x) => ({ key: x.key, label: x.label, ok: m[x.key] === true, source: 'manual' })),
    ];
    const done = checks.filter((c) => c.ok).length;
    return { checks, done, total: checks.length, complete: done === checks.length, missing: checks.filter((c) => !c.ok).map((c) => c.label) };
  }

  function summarize(items, { costs = {}, stock = {}, manual = {} } = {}) {
    let applicable = 0; let complete = 0;
    for (const item of items || []) {
      if (!applies(item)) continue;
      applicable++;
      const id = String(item.id);
      if (evaluate(item, { cost: costs[id], stock: stock[id], manual: manual[id] }).complete) complete++;
    }
    return { applicable, complete, incomplete: applicable - complete };
  }

  // Validation du stockage local vp_checklist : { id: { description: true, ... } }
  function normalizeManual(value) {
    const out = {}; let skipped = 0;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { value: out, skipped: 0, invalid: value != null };
    for (const [id, raw] of Object.entries(value)) {
      if (!ID_RE.test(id) || RESERVED.has(id) || !raw || typeof raw !== 'object' || Array.isArray(raw)) { skipped++; continue; }
      const entry = {};
      for (const key of MANUAL_KEYS) if (raw[key] === true) entry[key] = true;
      if (Object.keys(entry).length) out[id] = entry;
    }
    return { value: out, skipped };
  }

  function toggle(manualMap, id, key, on) {
    if (!ID_RE.test(String(id)) || RESERVED.has(String(id)) || !MANUAL_KEYS.includes(key)) return manualMap;
    const next = { ...(manualMap || {}) };
    const entry = { ...(next[id] || {}) };
    if (on) entry[key] = true; else delete entry[key];
    if (Object.keys(entry).length) next[id] = entry; else delete next[id];
    return next;
  }

  const api = { MIN_PHOTOS, MANUAL, applies, evaluate, summarize, normalizeManual, toggle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPChecklist = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
