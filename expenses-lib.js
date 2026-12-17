// Registre local des dépenses : fonctions pures, testées sous Node.
// Ce n'est pas un logiciel comptable : aucun calcul fiscal, aucune conformité garantie.
(function (root) {
  const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
  const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

  // « stock » = achats d'articles à revendre : leur coût est déjà compté dans le bénéfice des ventes
  // (coût d'achat de chaque vente). On les garde visibles mais hors du résultat net pour ne pas les compter deux fois.
  const CATEGORIES = [
    { id: 'stock', label: 'Achat d’articles à revendre', inProfit: false },
    { id: 'packaging', label: 'Emballages', inProfit: true },
    { id: 'shipping', label: 'Envois à ta charge', inProfit: true },
    { id: 'travel', label: 'Déplacements', inProfit: true },
    { id: 'equipment', label: 'Matériel', inProfit: true },
    { id: 'subscription', label: 'Abonnements et services', inProfit: true },
    { id: 'other', label: 'Autre', inProfit: true },
  ];
  const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));
  const PAYMENTS = ['', 'carte', 'especes', 'virement', 'portefeuille', 'autre'];

  function amount(value) {
    if (value == null || String(value).trim() === '') return null;
    const n = Number(String(value).trim().replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0 || n > 1000000000) return null;
    return round(n);
  }

  function validDate(v) {
    if (typeof v !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v)) return false;
    const d = new Date(v + 'T00:00:00.000Z');
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }

  function normalizeExpense(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Dépense invalide.');
    const id = String(raw.id || '').trim();
    if (!id || id.length > 128 || RESERVED.has(id)) throw new Error('Identifiant de dépense invalide.');
    const date = String(raw.date || '');
    if (!validDate(date)) throw new Error('Date de la dépense invalide.');
    const value = amount(raw.amount);
    if (value == null) throw new Error('Le montant doit être un nombre supérieur à 0.');
    const category = String(raw.category || '');
    if (!BY_ID.has(category)) throw new Error('Choisis une catégorie.');
    const label = String(raw.label || '').trim().slice(0, 160);
    if (!label) throw new Error('Indique ce que tu as acheté ou payé.');
    const paymentMethod = PAYMENTS.includes(String(raw.paymentMethod || '')) ? String(raw.paymentMethod || '') : '';
    return {
      id, date, amount: value, category, label, paymentMethod,
      reference: String(raw.reference || '').trim().slice(0, 120),
      notes: String(raw.notes || '').trim().slice(0, 1000),
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt.slice(0, 40) : new Date().toISOString(),
    };
  }

  function normalizeCollection(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set(); const out = [];
    for (const raw of value) {
      try {
        const e = normalizeExpense(raw);
        if (!seen.has(e.id)) { seen.add(e.id); out.push(e); }
      } catch (_) { /* entrée illisible ignorée */ }
    }
    return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  function inPeriod(e, { from = '', to = '' } = {}) {
    return (!from || e.date >= from) && (!to || e.date <= to);
  }

  function filter(rows, { from = '', to = '', category = '', q = '' } = {}) {
    const query = String(q).trim().toLocaleLowerCase('fr');
    return normalizeCollection(rows).filter((e) => inPeriod(e, { from, to }) && (!category || e.category === category) &&
      (!query || [e.label, e.reference, e.notes].join(' ').toLocaleLowerCase('fr').includes(query)));
  }

  function summarize(rows, period = {}) {
    const list = normalizeCollection(rows).filter((e) => inPeriod(e, period));
    const byCategory = CATEGORIES.map((c) => {
      const items = list.filter((e) => e.category === c.id);
      return { id: c.id, label: c.label, inProfit: c.inProfit, count: items.length, total: round(items.reduce((s, e) => s + e.amount, 0)) };
    }).filter((c) => c.count > 0);
    const total = round(list.reduce((s, e) => s + e.amount, 0));
    const operating = round(list.filter((e) => BY_ID.get(e.category).inProfit).reduce((s, e) => s + e.amount, 0));
    return { count: list.length, total, operating, stockPurchases: round(total - operating), byCategory };
  }

  // Résultat net = bénéfice connu des ventes de la période − dépenses de fonctionnement de la période.
  // Les achats d'articles à revendre sont exclus (déjà comptés via le coût d'achat de chaque vente).
  function netResult(knownSalesProfit, expensesSummary) {
    if (typeof knownSalesProfit !== 'number' || !Number.isFinite(knownSalesProfit)) return null;
    return round(knownSalesProfit - expensesSummary.operating);
  }

  function csvCell(value, numeric = false) {
    let text = String(value == null ? '' : value);
    if (!numeric && /^(\s*[=+@-]|[\t\r])/.test(text)) text = "'" + text; // neutralise les formules
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function toCsv(rows) {
    const head = ['Date', 'Catégorie', 'Libellé', 'Montant (EUR)', 'Moyen de paiement', 'Référence justificatif', 'Notes'];
    const lines = normalizeCollection(rows).map((e) => [e.date, BY_ID.get(e.category).label, e.label,
      e.amount.toFixed(2).replace('.', ','), e.paymentMethod, e.reference, e.notes]);
    return '\uFEFF' + [head, ...lines].map((row, r) => row.map((v, c) => csvCell(v, r > 0 && c === 3)).join(';')).join('\r\n');
  }

  const api = { CATEGORIES, PAYMENTS, amount, validDate, normalizeExpense, normalizeCollection, filter, summarize, netResult, toCsv };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPExpenses = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
