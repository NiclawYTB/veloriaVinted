// Bloc « Argent » en haut de l'onglet Analyse : lecture seule des ventes, dépenses, prix d'achat et annonces.
// Les réglages (période) sont dessinés une fois ; un rafraîchissement ne redessine que #money-results.
(() => {
  const M = self.VPMoney, P = self.VPLib, L = self.VPLbc, S = self.VPSales;
  const root = document.getElementById('money-app');
  if (!root || !M) return;
  const KEY = 'vp_money';
  const KEYS = [KEY, 'vp_sales', 'vp_expenses', 'vp_purchase_costs', 'vp_stock_records', 'vp_cache', 'vp_seen', 'vp_ui', 'vr_history', 'vr_drafts', 'lbc_ads'];
  const NBSP = '\u00a0';
  const $ = (s) => root.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const euroFormat = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
  const euro = (n) => (n == null ? 'Inconnu' : euroFormat.format(n));
  const axisEuro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
  const plural = (n, one, more) => n + NBSP + (n > 1 ? more : one);
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const dayLabel = (d) => d.split('-').reverse().join('/');
  const monthDate = (m) => new Date(m + '-15T12:00:00');
  const monthLabel = (m) => monthDate(m).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const visible = () => document.body.dataset.tab === 'analytics';
  let data = {}, settings = M.normalizeSettings(null), chart = [], active = null, tableOpen = false, error = '', width = 0;

  // Relire puis écrire, une écriture à la fois.
  let queue = Promise.resolve();
  const save = (patch) => (queue = queue.then(async () => {
    const cur = (await chrome.storage.local.get(KEY))[KEY];
    await chrome.storage.local.set({ [KEY]: M.normalizeSettings({ ...M.normalizeSettings(cur), ...patch }) });
  }).catch((e) => showError('Période non enregistrée : ' + ((e && e.message) || e))));

  root.innerHTML = `<div class="money-head"><div><h2>Argent</h2><p class="muted">Calculé avec ce que tu as noté dans Veloria. Rien n’est deviné.</p></div>
    <div class="money-period"><label>Période<select id="money-preset">${Object.entries(M.PRESETS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <span id="money-dates" class="money-dates" hidden><label>Du<input id="money-from" type="date" aria-describedby="money-error"></label><label>Au<input id="money-to" type="date" aria-describedby="money-error"></label></span></div></div>
    <p id="money-error" class="money-error" role="alert" hidden></p><div id="money-results" class="money-results"></div>`;
  const preset = $('#money-preset'), from = $('#money-from'), to = $('#money-to');

  function showError(text) {
    error = text;
    $('#money-error').textContent = text; $('#money-error').hidden = !text;
    for (const el of [from, to]) el.setAttribute('aria-invalid', String(!!text));
  }
  // Remet les champs sur le réglage enregistré, sauf pendant une saisie ou tant qu'une date est à corriger.
  function syncControls() {
    if (error || document.activeElement === from || document.activeElement === to) return;
    preset.value = settings.preset; from.value = settings.from; to.value = settings.to;
    $('#money-dates').hidden = settings.preset !== 'custom';
  }

  async function load() {
    data = await chrome.storage.local.get(KEYS);
    settings = M.normalizeSettings(data[KEY]);
    syncControls();
    if (visible()) draw();
  }

  // ---------------------------------------------------------------- morceaux
  const partial = (reasons) => (reasons.length ? `<p class="money-why"><b class="money-partial">Partiel</b> ${esc(reasons.join(' · '))}</p>` : '');
  const cases = (m) => 'sur ' + (m.count === m.total ? '' : m.count + ' des ') + plural(m.total, 'vente', 'ventes');
  // Aucun cas connu : « Inconnu » et pourquoi, pas « partiel ».
  const metric = (label, m, text) => `<div class="money-metric"><dt>${label}</dt><dd>${m.count ? `<b>${esc(text)}</b> <span>${cases(m)}</span>${partial(m.reasons)}` : `<b>Inconnu</b><p class="money-why">${esc(m.reasons.join(' · '))}</p>`}</dd></div>`;
  const percent = (n) => (n == null ? '' : String(n).replace('.', ',') + NBSP + '%');

  function platformCard(r) {
    if (!r.count) return `<article class="money-platform" data-money-platform="${r.key}"><h4>${esc(r.label)}</h4><p class="muted">Aucune vente notée sur la période.</p></article>`;
    return `<article class="money-platform" data-money-platform="${r.key}"><h4>${esc(r.label)}</h4><dl><div class="money-metric"><dt>Ventes</dt><dd><b>${r.count}</b></dd></div>
      ${metric('Encaissé', r.revenue, euro(r.revenue.value))}${metric('Bénéfice moyen', r.averageProfit, euro(r.averageProfit.value))}${metric('Marge', r.margin, percent(r.margin.value))}${metric('Délai de vente médian', r.delay, String(r.delay.value).replace('.', ',') + NBSP + (r.delay.value >= 2 ? 'jours' : 'jour'))}</dl></article>`;
  }
  function verdictHtml(c) {
    const v = c.verdict, row = (k) => c.rows.find((r) => r.key === k), name = (k) => S.platformLabel(k), other = (k) => (k === 'vinted' ? 'leboncoin' : 'vinted');
    let text;
    if (v.status === 'insufficient') text = `<b>Pas encore de comparaison fiable.</b> Il faut au moins ${v.min} ventes au bénéfice connu de chaque côté (Vinted : ${v.known.vinted}, Leboncoin : ${v.known.leboncoin}).`;
    else if (v.status === 'close') text = `<b>À peu près pareil</b> : ${esc(euro(row('vinted').averageProfit.value))} de bénéfice moyen par vente sur Vinted, ${esc(euro(row('leboncoin').averageProfit.value))} sur Leboncoin. Trop peu d’écart pour choisir.`;
    else if (v.status === 'tie') text = `<b>Égalité</b> : ${esc(euro(row('vinted').averageProfit.value))} de bénéfice moyen par vente des deux côtés.`;
    else text = `<b>${name(v.winner)} rapporte plus par vente</b> : ${esc(euro(row(v.winner).averageProfit.value))} de bénéfice moyen, contre ${esc(euro(row(other(v.winner)).averageProfit.value))} sur ${name(other(v.winner))}.`;
    if (v.status !== 'insufficient') text += ` Au total, bénéfice connu : Vinted ${esc(euro(row('vinted').profitTotal))}, Leboncoin ${esc(euro(row('leboncoin').profitTotal))}.`;
    const reasons = c.unspecified ? [plural(c.unspecified, 'vente sans plateforme peut', 'ventes sans plateforme peuvent') + ' changer ce résultat'] : [];
    return `<p id="money-verdict" class="money-verdict">${text}</p>${partial(reasons)}${c.unspecified ? '<button type="button" class="link" data-money-go="sales">Indiquer la plateforme dans l’onglet Ventes →</button>' : ''}`;
  }

  function blockedHtml() {
    const cache = data.vp_cache || {}, items = Array.isArray(cache.items) ? cache.items : [];
    const title = '<h3>Argent bloqué dans ton stock</h3>';
    if (!data.vp_cache) return title + '<p class="muted">Inconnu : clique sur « Actualiser » en haut à droite pour lire tes annonces Vinted.</p>';
    const relistAt = P.lastRelist(data.vr_history || []), seen = data.vp_seen || {}, days = Number(data.vp_ui && data.vp_ui.staleDays) || 14, now = Date.now();
    const staleIds = items.filter((it) => { const s = P.staleInfo(it, { relistAt: relistAt[it.id], seenAt: seen[it.id], now, days }); return s && s.stale; }).map((it) => it.id);
    const soldIds = Object.values(L.cleanAds(data.lbc_ads).value).filter((a) => a.status === 'sold').map((a) => a.itemId);
    const b = M.blocked({ items, costs: data.vp_purchase_costs, stock: data.vp_stock_records, drafts: data.vr_drafts, staleIds, sales: data.vp_sales, soldIds, partialRead: !!cache.partial });
    const tile = (key, label, t) => `<div class="money-tile" data-money-tile="${key}"><span>${label}</span><b>${esc(euro(t.cost))}</b><small>${plural(t.objects, 'article', 'articles')}${t.units > t.objects ? ' · ' + t.units + NBSP + 'unités' : ''}</small>${t.unknown ? `<small><b class="money-partial">Partiel</b> ${plural(t.unknown, 'coût inconnu', 'coûts inconnus')}</small>` : ''}</div>`;
    const notes = [];
    if (b.duplicates) notes.push(plural(b.duplicates, 'annonce republiée est comptée', 'annonces republiées sont comptées') + ' une seule fois avec sa nouvelle version');
    if (b.alreadySold) notes.push(plural(b.alreadySold, 'article déjà noté vendu, pas compté', 'articles déjà notés vendus, pas comptés'));
    if (b.hidden) notes.push(plural(b.hidden, 'annonce masquée, pas comptée', 'annonces masquées, pas comptées'));
    if (b.zeroStock) notes.push(plural(b.zeroStock, 'article au stock noté 0 mais encore en vente, compté', 'articles au stock noté 0 mais encore en vente, comptés') + ' pour 1');
    return title + `<p class="muted">Ce que tes articles pas encore vendus t’ont coûté : prix d’achat × quantité en stock. C’est la situation actuelle, elle ne dépend pas de la période. Endormi : en ligne depuis ${days} jours ou plus avec 2 favoris au plus.</p>
      <div class="money-tiles">${tile('all', 'Total', b)}${tile('stale', 'Dont endormi', b.stale)}${tile('online', 'En ligne', b.byStatus.online)}${tile('reserved', 'Réservé', b.byStatus.reserved)}${tile('draft', 'Brouillons', b.byStatus.draft)}</div>
      ${partial(b.reasons)}${b.unknown ? '<button type="button" class="link" data-money-go="costs">Compléter les prix d’achat →</button>' : ''}${notes.length ? `<p class="money-note">${esc(notes.join(' · '))}.</p>` : ''}`;
  }

  function movementsHtml(period) {
    const m = M.movements({ sales: data.vp_sales, expenses: data.vp_expenses, costs: data.vp_purchase_costs }, period);
    const tile = (key, label, value, reasons, detail = '') => `<div class="money-tile" data-money-tile="${key}"><span>${label}</span><b>${esc(euro(value))}</b>${detail ? `<small>${esc(detail)}</small>` : ''}${partial(reasons)}</div>`;
    // Le solde reprend les mêmes raisons : on ne les répète pas, on renvoie aux cases voisines.
    const others = m.reasons.received.length + m.reasons.expenses.length + m.reasons.refunds.length;
    const balanceReasons = [...(others ? ['dépend des chiffres partiels à côté'] : []), ...(m.fees ? [euro(m.fees) + ' de frais et ports notés sur tes ventes ne sont pas déduits'] : [])];
    return `<h3>Mouvements de la période</h3><p class="muted">Le solde n’est pas ton bénéfice : c’est l’argent entré moins l’argent sorti, sans regarder ce que valent les articles encore en stock.</p>
      <div class="money-tiles money-flow">${tile('received', 'Encaissé', m.received, m.reasons.received)}${tile('expenses', 'Dépenses', m.expenses, m.reasons.expenses, m.stockPurchases ? 'dont ' + euro(m.stockPurchases) + ' d’achats d’articles' : '')}${tile('refunds', 'Remboursé', m.refunds, m.reasons.refunds)}${tile('balance', 'Solde', m.balance, balanceReasons)}</div>
      <p class="money-note">Seul l’onglet Dépenses compte comme argent sorti. Le prix d’achat noté sur une annonce ou une vente n’est pas soustrait en plus : un même achat n’est jamais compté deux fois.${document.querySelector('.tabs [data-tab="expenses"]')?.hidden ? ' L’onglet Dépenses s’active dans l’Accueil, « Mon activité ».' : ''}</p>`;
  }

  function evolutionHtml() {
    const e = M.monthly({ sales: data.vp_sales, expenses: data.vp_expenses }, settings, today());
    chart = e.months;
    if (!chart.length) return '<h3>Évolution mensuelle</h3><p class="muted">Aucun mouvement noté sur la période.</p>';
    const why = M.movements({ sales: data.vp_sales, expenses: data.vp_expenses, costs: data.vp_purchase_costs }, { from: chart[0].month + '-01', to: chart[chart.length - 1].month + '-31' }).reasons.balance;
    const partialText = partial([...(e.hiddenMonths ? [plural(e.hiddenMonths, 'mois plus ancien n’est pas affiché', 'mois plus anciens ne sont pas affichés')] : []), ...why]);
    return `<h3>Évolution mensuelle</h3>${e.extended ? '<p class="muted">Les 6 derniers mois, pour comparer avec ce mois.</p>' : ''}
      <div class="money-legend" aria-hidden="true"><span><i class="in"></i>Encaissé</span><span><i class="out"></i>Sorti (dépenses et remboursements)</span></div>
      <div id="money-chart" class="money-chart"></div><p id="money-tip" class="money-tip"></p>${partialText}
      <details id="money-table"${tableOpen ? ' open' : ''}><summary>Voir les chiffres en tableau</summary><div class="money-table-wrap"><table><caption>Mouvements par mois</caption><thead><tr><th scope="col">Mois</th><th scope="col">Encaissé</th><th scope="col">Dépenses</th><th scope="col">Remboursé</th><th scope="col">Solde</th></tr></thead><tbody>
      ${chart.map((r) => `<tr><th scope="row">${esc(monthLabel(r.month))}</th><td>${esc(euro(r.received))}</td><td>${esc(euro(r.expenses))}</td><td>${esc(euro(r.refunds))}</td><td>${esc(euro(r.balance))}</td></tr>`).join('')}</tbody></table></div></details>`;
  }

  const sentence = (r) => `${monthLabel(r.month)} : encaissé ${euro(r.received)}, sorti ${euro(r.out)}, solde ${euro(r.balance)}`;
  function tip(month) {
    const el = $('#money-tip'), r = chart.find((x) => x.month === month) || chart[chart.length - 1];
    if (el && r) el.textContent = sentence(r);
    root.querySelectorAll('[data-money-month]').forEach((g) => { const on = !!r && g.dataset.moneyMonth === r.month; g.classList.toggle('is-on', on); g.setAttribute('tabindex', on ? '0' : '-1'); }); // un seul arrêt de Tab, puis les flèches
  }
  // Barre posée sur la ligne de base, coins arrondis en haut seulement. Un montant non nul reste visible (2 px).
  function bar(cls, x, w, base, h) {
    if (h <= 0) return '';
    const r = Math.min(4, h, w / 2);
    return `<path class="${cls}" d="M${x} ${base}V${base - h + r}Q${x} ${base - h} ${x + r} ${base - h}H${x + w - r}Q${x + w} ${base - h} ${x + w} ${base - h + r}V${base}Z"/>`;
  }
  function drawChart() {
    const box = $('#money-chart');
    if (!box || !chart.length || !box.clientWidth) return;
    width = box.clientWidth;
    const ticks = M.scale(Math.max(...chart.map((r) => Math.max(r.received, r.out)))), top = ticks[ticks.length - 1];
    const labels = ticks.map((t) => axisEuro.format(t)), left = Math.max(...labels.map((t) => t.length)) * 7 + 10;
    const W = Math.max(width, left + chart.length * 26 + 4), H = 180, base = H - 24, head = 10, step = (W - left - 4) / chart.length;
    const w = Math.min(20, Math.max(8, (step - 8) / 2)), y = (v) => (v > 0 ? Math.max(2, (v / top) * (base - head)) : 0);
    const every = Math.ceil(56 / step), focused = box.contains(document.activeElement) ? document.activeElement.dataset.moneyMonth : null, scroll = box.scrollLeft;
    box.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="Encaissé et sorti, mois par mois. Flèches gauche et droite pour changer de mois ; le tableau en dessous donne les mêmes chiffres.">
      <g aria-hidden="true">${ticks.map((t, i) => `<line class="grid" x1="${left}" x2="${W}" y1="${base - (t / top) * (base - head)}" y2="${base - (t / top) * (base - head)}"/><text x="${left - 6}" y="${base - (t / top) * (base - head) + 4}" text-anchor="end">${esc(labels[i])}</text>`).join('')}</g>
      ${chart.map((r, i) => {
        const x = left + i * step, mid = x + step / 2, d = monthDate(r.month);
        const show = (chart.length - 1 - i) % every === 0, short = d.toLocaleDateString('fr-FR', { month: 'short' });
        return `<g tabindex="-1" role="img" data-money-month="${r.month}" aria-label="${esc(sentence(r))}"><rect class="hit" x="${x}" y="2" width="${step}" height="${H - 4}" rx="6"/>${bar('in', mid - w - 1, w, base, y(r.received))}${bar('out', mid + 1, w, base, y(r.out))}${show ? `<text x="${mid + 24 > W ? W - 2 : mid}" y="${H - 8}" text-anchor="${mid + 24 > W ? 'end' : 'middle'}">${esc(short)}${every === 1 && step < 60 ? '' : ' ' + String(d.getFullYear()).slice(2)}</text>` : ''}</g>`;
      }).join('')}</svg>`;
    box.scrollLeft = focused ? scroll : W; // le mois le plus récent d'abord
    if (focused) box.querySelector(`[data-money-month="${focused}"]`)?.focus({ preventScroll: true });
    tip(active);
  }

  function draw() {
    const results = $('#money-results'), period = M.bounds(settings, today());
    const focus = results.contains(document.activeElement) ? document.activeElement : null;
    const back = focus && (focus.dataset.moneyMonth ? `[data-money-month="${focus.dataset.moneyMonth}"]` : focus.dataset.moneyGo ? `[data-money-go="${focus.dataset.moneyGo}"]` : focus.matches('summary') ? '#money-table summary' : null);
    const c = M.comparePlatforms(data.vp_sales, period);
    const label = period.from && period.to ? `du ${dayLabel(period.from)} au ${dayLabel(period.to)}` : period.from ? `depuis le ${dayLabel(period.from)}` : period.to ? `jusqu’au ${dayLabel(period.to)}` : 'depuis le début';
    results.innerHTML = `<p id="money-range" class="money-note">Période affichée : ${label}. Une vente encaissée est rangée à la date de son versement.</p>
      <section class="money-card" data-money-block="platforms"><h3>Vinted ou Leboncoin ?</h3>${c.total ? verdictHtml(c) + `<div class="money-platforms">${c.rows.map(platformCard).join('')}</div><p class="money-note">Encaissé : versements reçus, remboursements déduits. Bénéfice : seulement les ventes avec versement, coût d’achat et frais connus. Les ventes annulées ne comptent pas.</p>` : '<p class="muted">Aucune vente notée sur la période.</p>'}</section>
      <section class="money-card" data-money-block="blocked">${blockedHtml()}</section>
      <section class="money-card" data-money-block="movements">${movementsHtml(period)}</section>
      <section class="money-card" data-money-block="evolution">${evolutionHtml()}</section>`;
    drawChart();
    if (back) $(back)?.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- événements
  async function setPeriod(patch) {
    showError('');
    settings = M.normalizeSettings({ ...settings, ...patch });
    active = null;
    draw();
    await save(patch);
  }
  root.addEventListener('change', (e) => {
    if (e.target === preset) {
      const custom = preset.value === 'custom';
      $('#money-dates').hidden = !custom;
      if (custom && !from.value && !to.value) { const now = M.bounds(settings, today()); from.value = now.from || today().slice(0, 7) + '-01'; to.value = now.to || today(); }
      if (!custom) return setPeriod({ preset: preset.value });
    } else if (e.target !== from && e.target !== to) return;
    // Dates libres : une date fausse est expliquée, l'ancienne période reste affichée.
    if (from.validity.badInput || to.validity.badInput) return showError('Date incomplète : écris le jour, le mois et l’année.');
    if (!from.value && !to.value) return showError('Choisis au moins une date.');
    if (from.value && to.value && from.value > to.value) return showError('La date de début est après la date de fin.');
    return setPeriod({ preset: 'custom', from: from.value, to: to.value });
  });
  root.addEventListener('click', (e) => {
    const go = e.target.closest('[data-money-go]');
    if (go) document.dispatchEvent(new CustomEvent('vp:go', { detail: go.dataset.moneyGo === 'costs' ? { tab: 'listings', status: 'online', manage: true } : { tab: 'sales' } }));
  });
  for (const type of ['focusin', 'pointerover']) root.addEventListener(type, (e) => { const g = e.target.closest('[data-money-month]'); if (g) tip(active = g.dataset.moneyMonth); });
  root.addEventListener('keydown', (e) => {
    const g = e.target.closest('[data-money-month]');
    if (!g || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const list = [...root.querySelectorAll('[data-money-month]')], i = list.indexOf(g);
    list[{ ArrowLeft: Math.max(0, i - 1), ArrowRight: Math.min(list.length - 1, i + 1), Home: 0, End: list.length - 1 }[e.key]].focus();
  });
  root.addEventListener('toggle', (e) => { if (e.target.id === 'money-table') tableOpen = e.target.open; }, true);
  new ResizeObserver(() => { const box = $('#money-chart'); if (box && box.clientWidth && Math.abs(box.clientWidth - width) > 1) drawChart(); }).observe(root);
  // Plusieurs clés écrites d'affilée = un seul dessin.
  let timer = 0;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !visible() || !KEYS.some((k) => changes[k])) return;
    clearTimeout(timer); timer = setTimeout(load, 80);
  });
  document.addEventListener('vp:tab', (e) => { if (e.detail.tab === 'analytics') load(); });
})();
