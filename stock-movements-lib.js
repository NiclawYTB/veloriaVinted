// Journal pur des mouvements de stock. Aucun accès au DOM ni à chrome.*.
(function (root) {
  const TYPES = Object.freeze(['purchase', 'sale', 'return', 'lost', 'damaged', 'correction', 'exceptional']);
  const DIRECTIONS = Object.freeze(['in', 'out']);
  const REQUIRED_DIRECTION = Object.freeze({ purchase: 'in', sale: 'out', return: 'in', lost: 'out', damaged: 'out' });
  const MAX_QUANTITY = 1000000;
  const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
  const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);

  function quantity(value) {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 && n <= MAX_QUANTITY ? n : null;
  }

  function normalizeMovement(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const id = String(raw.id || '');
    const itemId = String(raw.itemId || '');
    const type = String(raw.type || '');
    const direction = String(raw.direction || '');
    const qty = quantity(raw.quantity);
    const before = quantity(raw.quantityBefore);
    const after = quantity(raw.quantityAfter);
    const at = typeof raw.at === 'string' ? raw.at : '';
    if (!ID_RE.test(id) || RESERVED.has(id) || !ID_RE.test(itemId) || RESERVED.has(itemId) || !TYPES.includes(type) || !DIRECTIONS.includes(direction)) return null;
    if (qty == null || qty < 1 || before == null || after == null || !Number.isFinite(Date.parse(at))) return null;
    if (REQUIRED_DIRECTION[type] && REQUIRED_DIRECTION[type] !== direction) return null;
    const expected = before + (direction === 'in' ? qty : -qty);
    if (expected < 0 || expected > MAX_QUANTITY || after !== expected) return null;
    return {
      id, itemId, type, direction, quantity: qty, at: new Date(at).toISOString(),
      reason: String(raw.reason || '').trim().slice(0, 300),
      quantityBefore: before, quantityAfter: after,
    };
  }

  function normalizeCollection(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    return value.map(normalizeMovement).filter((move) => {
      if (!move || seen.has(move.id)) return false;
      seen.add(move.id);
      return true;
    }).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }

  function createMovement(input, currentQuantity) {
    const source = input && typeof input === 'object' ? input : {};
    const before = quantity(currentQuantity);
    const qty = quantity(source.quantity);
    const type = String(source.type || '');
    const direction = String(source.direction || REQUIRED_DIRECTION[type] || '');
    const itemId = String(source.itemId || '');
    const id = String(source.id || '');
    const at = String(source.at || '');
    if (before == null) throw new Error('Le stock actuel est invalide.');
    if (!ID_RE.test(itemId) || RESERVED.has(itemId)) throw new Error('Article invalide.');
    if (!ID_RE.test(id) || RESERVED.has(id)) throw new Error('Identifiant de mouvement invalide.');
    if (!TYPES.includes(type)) throw new Error('Type de mouvement invalide.');
    if (!DIRECTIONS.includes(direction)) throw new Error('Sens du mouvement invalide.');
    if (REQUIRED_DIRECTION[type] && REQUIRED_DIRECTION[type] !== direction) throw new Error('Le sens ne correspond pas à ce type de mouvement.');
    if (qty == null || qty < 1) throw new Error('La quantité doit être un entier strictement positif.');
    if (!Number.isFinite(Date.parse(at))) throw new Error('Date de mouvement invalide.');
    const after = before + (direction === 'in' ? qty : -qty);
    if (after < 0) throw new Error('Stock insuffisant : ce mouvement rendrait la quantité négative.');
    if (after > MAX_QUANTITY) throw new Error('La quantité dépasse la limite autorisée.');
    return normalizeMovement({
      id, itemId, type, direction, quantity: qty, at,
      reason: source.reason, quantityBefore: before, quantityAfter: after,
    });
  }

  function latestForItem(moves, itemId) {
    return normalizeCollection(moves).filter((move) => move.itemId === String(itemId))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] || null;
  }

  function isBalanceConsistent(moves, itemId, currentQuantity) {
    const latest = latestForItem(moves, itemId);
    return !latest || latest.quantityAfter === quantity(currentQuantity);
  }

  function history(moves, { itemId = '', type = '', sku = '', query = '', records = {} } = {}) {
    const needle = String(query || sku || '').trim().toLocaleLowerCase('fr');
    return normalizeCollection(moves).filter((move) => {
      if (itemId && move.itemId !== String(itemId)) return false;
      if (type && move.type !== type) return false;
      if (!needle) return true;
      const record = records[move.itemId] || {};
      return String(record.sku || '').toLocaleLowerCase('fr').includes(needle) ||
        move.itemId.toLocaleLowerCase('fr').includes(needle) ||
        move.reason.toLocaleLowerCase('fr').includes(needle);
    });
  }

  const api = { TYPES, DIRECTIONS, MAX_QUANTITY, quantity, normalizeMovement, normalizeCollection, createMovement, latestForItem, isBalanceConsistent, history };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPStockMoves = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
