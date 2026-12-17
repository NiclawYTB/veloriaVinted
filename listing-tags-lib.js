// Étiquettes privées des annonces : données locales uniquement, jamais envoyées à Vinted.
(function (root) {
  const DEFINITIONS = [
    { id: 'to-photo', label: 'À photographier' },
    { id: 'to-check', label: 'À vérifier' },
    { id: 'lower-price', label: 'À baisser' },
    { id: 'bundle', label: 'À vendre en lot' },
    { id: 'priority', label: 'Prioritaire' },
  ];
  const ALLOWED = new Set(DEFINITIONS.map((tag) => tag.id));
  const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
  const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
  function clean(value) {
    const out = {};
    let skipped = 0;
    if (!isObject(value)) return { value: {}, skipped: 0, invalid: value != null };
    for (const [id, tag] of Object.entries(value)) {
      if (!ID_RE.test(id) || id === '__proto__' || id === 'constructor' || id === 'prototype' || !ALLOWED.has(tag)) {
        skipped++;
        continue;
      }
      Object.defineProperty(out, id, { value: tag, enumerable: true, configurable: true, writable: true });
    }
    return { value: out, skipped };
  }
  function normalize(value) { return clean(value).value; }
  function setTag(value, itemId, tagId) {
    const tags = normalize(value);
    const id = String(itemId ?? '');
    if (!ID_RE.test(id) || id === '__proto__' || id === 'constructor' || id === 'prototype') return tags;
    if (tagId === '' || tagId == null) delete tags[id];
    else if (ALLOWED.has(tagId)) tags[id] = tagId;
    return tags;
  }
  function filter(items, tags, tagId) {
    if (!Array.isArray(items)) return [];
    if (!ALLOWED.has(tagId)) return items.slice();
    const cleanTags = normalize(tags);
    return items.filter((item) => item && cleanTags[String(item.id)] === tagId);
  }
  function label(tagId) {
    const found = DEFINITIONS.find((tag) => tag.id === tagId);
    return found ? found.label : '';
  }
  const api = { DEFINITIONS, clean, normalize, setTag, filter, label };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPListingTags = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
