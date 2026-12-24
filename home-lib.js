// Accueil personnalisé : lignes « À faire » et tuiles de chiffres masquées. Fonctions pures, testées sous Node.
// Stocké dans vp_home : liste des éléments masqués (« todo:stale », « tile:value »). Ce qui n'y est pas
// est affiché : une nouvelle ligne ou tuile apparaît donc d'elle-même. Jamais dans vp_ui (voir AGENTS.md).
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;

  // Mêmes clés que VPDashboard.todo() (vérifié par les tests).
  const TODO = [
    ['reserved', 'Annonces réservées'], ['crossSold', 'Double vente à éviter (Leboncoin)'], ['toShip', 'Colis à expédier'], ['stale', 'Annonces endormies'], ['repricing', 'Prix à revoir'],
    ['drafts', 'Brouillons à publier'], ['checklist', 'Fiches à compléter'], ['noCost', 'Sans prix d’achat'],
    ['noStock', 'Stock noté à 0'], ['pendingPayments', 'Versements en attente'], ['incompleteSales', 'Ventes au bénéfice inconnu'],
  ];
  const MONTH_TILES = [['sales', 'Ventes'], ['revenue', 'Encaissé'], ['profit', 'Bénéfice des ventes'], ['net', 'Résultat net']];
  // Clés = attribut data-tile des tuiles de #stats (panel.js, inventory-ui.js, stock-ui.js, checklist-ui.js).
  const LISTING_TILES = [
    ['online', 'En ligne'], ['value', 'Valeur en ligne'], ['views', 'Vues'], ['favourites', 'Favoris'], ['stale', 'Endormies'],
    ['draft', 'Brouillons'], ['reserved', 'Réservées'], ['sold', 'Vendues'], ['cost', 'Coût d’achat suivi'],
    ['delta', 'Écart estimé'], ['stock', 'Unités en stock'], ['checklist', 'Fiches à compléter'],
  ];
  const group = (prefix, title, list) => ({ title, options: list.map(([key, label]) => ({ key: prefix + ':' + key, label })) });
  const GROUPS = [
    group('todo', 'Lignes « À faire »', TODO),
    group('month', 'Chiffres du mois', MONTH_TILES),
    group('tile', 'Chiffres des annonces', LISTING_TILES),
  ];
  const KNOWN = new Set(GROUPS.flatMap((g) => g.options.map((o) => o.key)));

  // Liste sans doublon ni clé inconnue, prête à être enregistrée.
  function clean(value) {
    if (!Array.isArray(value)) return { value: [], skipped: 0, invalid: value != null };
    const out = [...new Set(value.filter((k) => KNOWN.has(k)))];
    return { value: out, skipped: value.length - out.length };
  }
  const hidden = (value) => new Set(clean(value).value);
  function toggle(value, key, visible) {
    const set = hidden(value);
    if (visible) set.delete(key); else set.add(key);
    return clean([...set]).value;
  }
  // Lignes « À faire » visibles, et nombre de lignes masquées qui avaient quelque chose à signaler.
  function splitTodo(rows, value) {
    const off = hidden(value);
    const visible = rows.filter((r) => !off.has('todo:' + r.key));
    return { visible, masked: rows.length - visible.length };
  }

  const api = { TODO, MONTH_TILES, LISTING_TILES, GROUPS, clean, hidden, toggle, splitTodo };
  if (isNode) module.exports = api;
  else root.VPHome = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
