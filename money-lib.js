// Bloc « Argent » (onglet Analyse) : plateformes comparées, argent bloqué, mouvements. Fonctions pures, testées sous Node.
// Règle : ce qui manque est compté et expliqué (`reasons`), jamais remplacé par 0 en silence.
// Datation (comme l'historique des ventes) : une vente encaissée est datée de son versement, sinon de la vente.
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const Sales = isNode ? require('./sales-lib.js') : root.VPSales;
  const Expenses = isNode ? require('./expenses-lib.js') : root.VPExpenses;
  const Inventory = isNode ? require('./inventory-lib.js') : root.VPInventory;
  const Stock = isNode ? require('./stock-lib.js') : root.VPStock;

  const PRESETS = { month: 'Ce mois', '3m': '3 mois', '12m': '12 mois', all: 'Tout', custom: 'Dates libres' };
  const MIN_SALES = 5;        // en dessous, d'un côté ou de l'autre, aucun « gagnant »
  const MAX_MONTHS = 24;      // barres affichées au plus
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const cents = (n) => Math.round(n * 100);
  const sum = (list, read) => list.reduce((n, x) => n + cents(read(x)), 0) / 100;
  const many = (n, one, more) => n + ' ' + (n > 1 ? more : one);

  // ------------------------------------------------------------------ période
  function normalizeSettings(raw) {
    const s = isObject(raw) ? raw : {};
    const date = (v) => (Sales.validDate(v) ? v : '');
    const preset = Object.prototype.hasOwnProperty.call(PRESETS, s.preset) ? s.preset : '12m';
    const from = date(s.from), to = date(s.to);
    // Des dates libres à l'envers ou vides ne veulent rien dire : période par défaut.
    if (preset === 'custom' && ((!from && !to) || (from && to && from > to))) return { preset: '12m', from: '', to: '' };
    return { preset, from, to };
  }
  function clean(value) {
    if (!isObject(value)) return { value: normalizeSettings(null), skipped: 0, invalid: value != null };
    return { value: normalizeSettings(value), skipped: 0 };
  }
  const lastDay = (month) => { const [y, m] = month.split('-').map(Number); return month + '-' + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0'); };
  // Mois calendaires entiers : « 3 mois » = le mois en cours et les 2 précédents. '' = pas de borne.
  function bounds(settings, today) {
    const s = normalizeSettings(settings), month = today.slice(0, 7);
    if (s.preset === 'all') return { from: '', to: '' };
    if (s.preset === 'custom') return { from: s.from, to: s.to };
    return { from: Sales.shiftMonth(month, { month: 0, '3m': -2, '12m': -11 }[s.preset]) + '-01', to: lastDay(month) };
  }
  const inside = (date, { from = '', to = '' }) => (!from || date >= from) && (!to || date <= to);

  // ------------------------------------------------------------------ plateformes
  // Chaque chiffre porte son nombre de cas : { value, count, total, reasons }.
  function platformRow(key, label, list) {
    const calcs = list.map((s) => Sales.calculate(s));
    const received = calcs.filter((c) => c.revenue != null), known = calcs.filter((c) => c.profit != null);
    const withMargin = known.filter((c) => c.revenue > 0);
    const time = Sales.analyzeTimeToSale(list), n = list.length;
    const metric = (value, count, reason) => ({ value: count ? value : null, count, total: n, reasons: count < n ? [reason(n - count)] : [] });
    const profitTotal = sum(known, (c) => c.profit), revenueOfKnown = sum(withMargin, (c) => c.revenue);
    const noProfit = (k) => many(k, 'vente sans coût, frais ou versement connu', 'ventes sans coût, frais ou versement connu');
    return {
      key, label, count: n,
      revenue: metric(sum(received, (c) => c.revenue), received.length, (k) => many(k, 'vente sans versement confirmé', 'ventes sans versement confirmé')),
      profitTotal: known.length ? profitTotal : null,
      averageProfit: metric(known.length ? Math.round(cents(profitTotal) / known.length) / 100 : null, known.length, noProfit),
      margin: metric(revenueOfKnown > 0 ? Math.round((sum(withMargin, (c) => c.profit) / revenueOfKnown) * 1000) / 10 : null, withMargin.length, (k) => many(k, 'vente sans bénéfice connu ou encaissée à 0 €', 'ventes sans bénéfice connu ou encaissées à 0 €')),
      delay: metric(time.medianDays, time.measuredCount, (k) => many(k, 'vente sans date de mise en ligne', 'ventes sans date de mise en ligne')),
    };
  }

  function comparePlatforms(sales, period = {}) {
    const list = Sales.filterSales(Sales.normalizeCollection(sales), { from: period.from, to: period.to }).filter((s) => !Sales.isCancelled(s));
    const groups = new Map([...Object.keys(Sales.PLATFORMS), Sales.NO_PLATFORM].map((k) => [k, []]));
    for (const s of list) groups.get(s.platform || Sales.NO_PLATFORM).push(s);
    const rows = [...groups].filter(([k, g]) => g.length || k === 'vinted' || k === 'leboncoin')
      .map(([k, g]) => platformRow(k, Sales.platformLabel(k === Sales.NO_PLATFORM ? '' : k), g));
    return { total: list.length, unspecified: groups.get(Sales.NO_PLATFORM).length, rows, verdict: verdict(rows) };
  }

  // Compare le bénéfice moyen connu par vente. Il faut MIN_SALES ventes au bénéfice connu de chaque côté.
  function verdict(rows) {
    const v = rows.find((r) => r.key === 'vinted'), l = rows.find((r) => r.key === 'leboncoin');
    const known = { vinted: v.averageProfit.count, leboncoin: l.averageProfit.count };
    if (known.vinted < MIN_SALES || known.leboncoin < MIN_SALES) return { status: 'insufficient', known, min: MIN_SALES };
    const best = (read) => (cents(read(v)) === cents(read(l)) ? null : read(v) > read(l) ? 'vinted' : 'leboncoin');
    // Moins de 10 % d'écart sur quelques ventes ne veut rien dire : pas de gagnant.
    const a = v.averageProfit.value, b = l.averageProfit.value, close = cents(a) !== cents(b) && Math.abs(a - b) < 0.1 * Math.max(Math.abs(a), Math.abs(b));
    const winner = close ? null : best((r) => r.averageProfit.value);
    return { status: winner ? 'winner' : close ? 'close' : 'tie', winner, totalWinner: best((r) => r.profitTotal), known, min: MIN_SALES };
  }

  // ------------------------------------------------------------------ argent bloqué
  const RANK = { reserved: 3, online: 2, draft: 1 };
  const RETURNED = new Set(['recu', 'inspecte', 'recuperable']);

  // Une republication laisse l'ancienne annonce, la nouvelle et le prix d'achat recopié (background.js) :
  // toutes les annonces d'une même chaîne de vr_drafts forment UN objet.
  function sameObject(items, drafts) {
    const parent = new Map();
    for (const d of Array.isArray(drafts) ? drafts : []) if (d && d.oldId != null && d.draftId != null && String(d.oldId) !== String(d.draftId)) parent.set(String(d.draftId), { id: String(d.oldId), at: Number(d.at) || 0 });
    const groups = new Map();
    for (const it of Array.isArray(items) ? items : []) {
      if (!it || it.id == null) continue;
      const chain = [String(it.id)], seen = new Set(chain);
      for (let p = parent.get(chain[0]); p && !seen.has(p.id); p = parent.get(p.id)) { seen.add(p.id); chain.push(p.id); }
      const rootId = chain[chain.length - 1], g = groups.get(rootId) || { items: [], ids: new Set() };
      g.items.push(it); chain.forEach((id) => g.ids.add(id));
      groups.set(rootId, g);
    }
    return { groups: [...groups.values()], bornAt: (id) => (parent.get(String(id)) || {}).at || 0 };
  }

  // items : vp_cache.items. staleIds : annonces endormies (VPLib.staleInfo). soldIds : notées vendues sur Leboncoin.
  function blocked({ items = [], costs = {}, stock = {}, drafts = [], staleIds = [], sales = [], soldIds = [], partialRead = false }) {
    const stale = new Set(staleIds.map(String)), sold = new Map();
    for (const s of Sales.normalizeCollection(sales)) {
      if (!s.itemId || Sales.isCancelled(s) || s.lifecycle.restock.applied || RETURNED.has(s.lifecycle.returnState)) continue;
      if (!(sold.get(s.itemId) > s.soldAt)) sold.set(s.itemId, s.soldAt);
    }
    for (const id of soldIds) sold.set(String(id), '9999');
    const own = (o, id) => (isObject(o) && Object.prototype.hasOwnProperty.call(o, id) ? o[id] : null);
    const { groups, bornAt } = sameObject(items, drafts);
    const statuses = { online: [], reserved: [], draft: [] }, out = [];
    let duplicates = 0, alreadySold = 0, hidden = 0, zeroStock = 0;
    for (const g of groups) {
      const live = g.items.filter((it) => RANK[it.status]).sort((a, b) => RANK[b.status] - RANK[a.status] || bornAt(b.id) - bornAt(a.id));
      if (!live.length) { if (g.items.some((it) => it.status === 'hidden')) hidden++; continue; }
      const it = live[0], id = String(it.id);
      const ids = [id, ...[...g.ids].filter((x) => x !== id)];
      const record = ids.map((x) => own(stock, x)).find(Boolean);
      const quantity = record ? Stock.normalizeQuantity(record.quantity) : null;
      const units = quantity > 1 ? quantity : 1;
      // Un seul exemplaire, déjà vendu : plus d'argent bloqué, même si l'annonce traîne encore en ligne.
      // Une vente plus ancienne que la republication concernait un autre exemplaire.
      const born = bornAt(id) ? localDay(bornAt(id)) : '';
      const wasSold = ids.some((x) => sold.has(x) && (x === id || sold.get(x) >= born)) || (it.status === 'draft' && g.items.some((x) => x.status === 'sold'));
      if (units === 1 && wasSold) { alreadySold++; continue; }
      duplicates += live.length - 1;
      if (quantity === 0) zeroStock++;
      const unit = ids.map((x) => Inventory.normalizeCost(own(costs, x))).find((c) => c != null);
      const row = { id, title: String(it.title || ''), status: it.status, units, cost: unit == null ? null : cents(unit) * units / 100, stale: live.some((x) => stale.has(String(x.id))) };
      statuses[it.status].push(row); out.push(row);
    }
    const total = (list) => { const known = list.filter((r) => r.cost != null); return { cost: known.length || !list.length ? sum(known, (r) => r.cost) : null, objects: list.length, units: list.reduce((n, r) => n + r.units, 0), unknown: list.length - known.length }; };
    const all = total(out), reasons = [];
    if (all.unknown) reasons.push(many(all.unknown, 'article au prix d’achat inconnu, pas compté', 'articles au prix d’achat inconnu, pas comptés'));
    if (partialRead) reasons.push('la dernière lecture de tes annonces Vinted est incomplète');
    return { ...all, stale: total(out.filter((r) => r.stale)), byStatus: { online: total(statuses.online), reserved: total(statuses.reserved), draft: total(statuses.draft) }, duplicates, alreadySold, hidden, zeroStock, reasons };
  }

  // ------------------------------------------------------------------ mouvements
  function localDay(value) {
    if (Sales.validDate(value)) return value;
    const d = new Date(value);
    return value == null || value === '' || !Number.isFinite(d.getTime()) ? null : d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  // refundedAmount est un cumul : chaque hausse dans l'historique est un remboursement, daté de cette étape.
  function refundsOf(sale) {
    const total = sale.lifecycle.refundedAmount, out = [];
    let done = 0;
    for (const e of sale.lifecycle.history) {
      const upTo = Math.min(e.refundedAmount, total);
      if (cents(upTo) > cents(done)) { out.push({ date: localDay(e.at), amount: (cents(upTo) - cents(done)) / 100 }); done = upTo; }
    }
    if (cents(total) > cents(done)) out.push({ date: localDay(sale.lifecycle.updatedAt), amount: (cents(total) - cents(done)) / 100 });
    return out;
  }

  // Tout l'argent qui a bougé : { type: 'in'|'refund'|'expense', date, amount, stock?, guessed? }.
  // Un prix d'achat noté sur une annonce ou une vente n'est JAMAIS un mouvement : seul le registre des dépenses compte,
  // un achat noté aux deux endroits n'est donc soustrait qu'une fois.
  function entries(sales, expenses) {
    const out = [];
    for (const s of Sales.normalizeCollection(sales)) {
      if (Sales.isCancelled(s) || s.financialStatus !== 'received') continue;
      out.push({ type: 'in', date: s.paidAt || s.soldAt, amount: s.receivedAmount, guessed: !s.paidAt });
      for (const r of refundsOf(s)) out.push({ type: 'refund', ...r });
    }
    for (const e of Expenses.normalizeCollection(expenses)) out.push({ type: 'expense', date: e.date, amount: e.amount, stock: e.category === 'stock' });
    return out;
  }
  const totals = (list) => {
    const of = (type) => list.filter((e) => e.type === type);
    const received = sum(of('in'), (e) => e.amount), refunds = sum(of('refund'), (e) => e.amount), expenses = sum(of('expense'), (e) => e.amount);
    return { received, refunds, expenses, out: (cents(refunds) + cents(expenses)) / 100, balance: (cents(received) - cents(refunds) - cents(expenses)) / 100 };
  };
  const unreadable = (raw, read) => (Array.isArray(raw) ? raw.length : raw == null ? 0 : 1) - read.length;

  function movements({ sales = [], expenses = [], costs = {} }, period = {}) {
    const all = entries(sales, expenses), free = !period.from && !period.to;
    const list = all.filter((e) => (e.date ? inside(e.date, period) : free));
    const read = Sales.normalizeCollection(sales), kept = Sales.filterSales(read, { from: period.from, to: period.to });
    const live = kept.filter((s) => !Sales.isCancelled(s)), exp = Expenses.normalizeCollection(expenses);
    const reasons = { received: [], expenses: [], refunds: [], balance: [] };
    const waiting = live.filter((s) => s.financialStatus !== 'received').length;
    const guessed = list.filter((e) => e.guessed).length;
    const cancelled = kept.filter((s) => Sales.isCancelled(s) && cents(s.receivedAmount || 0) !== cents(s.lifecycle.refundedAmount)).length;
    const undated = all.filter((e) => !e.date).length, badSales = unreadable(sales, read), badExpenses = unreadable(expenses, exp);
    if (waiting) reasons.received.push(many(waiting, 'vente sans versement confirmé', 'ventes sans versement confirmé'));
    if (guessed) reasons.received.push(many(guessed, 'versement sans date, rangé à la date de vente', 'versements sans date, rangés à la date de vente'));
    if (cancelled) reasons.received.push(many(cancelled, 'vente annulée dont le versement n’est pas noté remboursé en entier, pas comptée', 'ventes annulées dont le versement n’est pas noté remboursé en entier, pas comptées'));
    if (badSales) reasons.received.push(many(badSales, 'vente illisible ignorée', 'ventes illisibles ignorées'));
    if (undated) reasons.refunds.push(many(undated, 'remboursement sans date lisible', 'remboursements sans date lisible') + (free ? '' : ', pas compté ici'));
    if (badExpenses) reasons.expenses.push(many(badExpenses, 'dépense illisible ignorée', 'dépenses illisibles ignorées'));
    const stockPurchases = sum(list.filter((e) => e.stock), (e) => e.amount);
    const hasCosts = live.some((s) => s.purchaseCost > 0) || Object.values(isObject(costs) ? costs : {}).some((c) => Inventory.normalizeCost(c) > 0);
    if (!exp.length) reasons.expenses.push('aucune dépense notée dans Veloria');
    else if (!stockPurchases && hasCosts) reasons.expenses.push('aucun achat d’article noté en dépense sur la période, alors que tu as des prix d’achat');
    const fees = sum(live.filter((s) => s.financialStatus === 'received'), (s) => Sales.calculate(s).feesTotal || 0);
    if (fees) reasons.balance.push('frais et ports notés sur tes ventes pas déduits');
    for (const key of ['received', 'expenses', 'refunds']) reasons.balance.unshift(...reasons[key]);
    return { ...totals(list), stockPurchases, fees, count: list.length, expenseCount: list.filter((e) => e.type === 'expense').length, reasons };
  }

  // Un mois par barre, trous compris (0 = rien noté). « Ce mois » seul ne montre pas d'évolution : 6 mois, pour comparer.
  function monthly({ sales = [], expenses = [] }, settings, today) {
    const s = normalizeSettings(settings), period = s.preset === 'month' ? { from: Sales.shiftMonth(today.slice(0, 7), -5) + '-01', to: lastDay(today.slice(0, 7)) } : bounds(s, today);
    const list = entries(sales, expenses).filter((e) => e.date && inside(e.date, period));
    const dates = list.map((e) => e.date.slice(0, 7)).sort();
    if (!dates.length) return { months: [], hiddenMonths: 0, extended: s.preset === 'month' };
    const first = s.preset === 'all' || !period.from ? dates[0] : period.from.slice(0, 7);
    const last = s.preset === 'all' || !period.to ? dates[dates.length - 1] : period.to.slice(0, 7);
    const by = new Map();
    for (const e of list) { const m = e.date.slice(0, 7); if (!by.has(m)) by.set(m, []); by.get(m).push(e); }
    const all = [];
    for (let m = last; m >= first && all.length < 1200; m = Sales.shiftMonth(m, -1)) all.push(m);
    const shown = all.slice(0, MAX_MONTHS).reverse();
    return { months: shown.map((month) => ({ month, ...totals(by.get(month) || []) })), hiddenMonths: all.length - shown.length, extended: s.preset === 'month' };
  }

  // Graduations rondes (0, milieu, haut) pour l'axe des barres.
  function scale(max) {
    if (!(max > 0)) return [0, 1];
    const pow = 10 ** Math.floor(Math.log10(max)), top = [1, 2, 4, 5, 10].find((k) => k * pow >= max - 1e-9) * pow;
    return [0, top / 2, top];
  }

  const api = { PRESETS, MIN_SALES, MAX_MONTHS, normalizeSettings, clean, bounds, comparePlatforms, blocked, refundsOf, movements, monthly, scale };
  if (isNode) module.exports = api;
  else root.VPMoney = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
