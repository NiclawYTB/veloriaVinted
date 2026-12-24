// « Avant d'acheter » (en haut de l'onglet Prix) : verdict immédiat, cas ressemblants, « Mes trouvailles ».
// Le formulaire est créé une seule fois : un rafraîchissement ne touche que les résultats et la liste, jamais la saisie.
(() => {
  const S = self.VPSourcing;
  const root = document.getElementById('sourcing-app');
  if (!root || !S) return;
  const KEY = 'vp_sourcing', KEYS = [KEY, 'vp_sales', 'vp_cache'], PAGE = 20, CASES = 5;
  const $ = (s, r = root) => r.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const euro = (c) => esc(S.euro(c));
  const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;
  const asText = (euros) => (euros == null ? '' : Number.isInteger(euros) ? String(euros) : euros.toFixed(2).replace('.', ','));
  const day = (v) => (v ? new Date(v).toLocaleDateString('fr-FR') : '');
  const visible = () => document.body.dataset.tab === 'pricing';
  let state = S.clean(undefined).value, prepared = S.prepare([], []), partial = false, noSales = true, noItems = true;
  let editing = null, dirty = false, paying = null, saving = false;
  let status = 'all', sort = 'profit', limit = PAGE, listHtml = '', evidenceTimer = 0, goalTimer = 0;

  const field = (name, label, { hint = '', attrs = 'inputmode="decimal"', cls = '' } = {}) => `<div class="src-field ${cls}" data-src-field="${name}"><label for="src-${name}">${label}</label>
    <input id="src-${name}" name="${name}" autocomplete="off" ${attrs} aria-describedby="src-${name}-err">${hint ? `<small class="src-hint">${hint}</small>` : ''}<small class="src-err" id="src-${name}-err" role="alert" hidden></small></div>`;
  root.innerHTML = `<div class="sales-head"><h2 id="sourcing-title">Avant d’acheter</h2><span class="sales-hint">Estimation d’après ce que tu saisis. Tout reste sur cet appareil.</span></div>
    <form id="src-form" class="src-form" novalidate autocomplete="off">
      <p id="src-editing" class="src-editing" hidden></p>
      <div class="src-grid">
        ${field('name', 'Article', { attrs: 'type="text" maxlength="200" placeholder="Ex. Manette PS4"', cls: 'src-wide' })}
        ${field('ask', 'Prix demandé (€)<span data-src-lot="tout"></span>')}
        ${field('resale', 'Prix de revente visé (€)<span data-src-lot="article"></span>')}
        ${field('shipping', 'Port à ta charge (€)<span data-src-lot="tout"></span>')}
        ${field('repair', 'Remise en état, nettoyage (€)<span data-src-lot="tout"></span>')}
        ${field('fees', 'Frais à la revente (€)<span data-src-lot="article"></span>', { hint: 'Emballage, etc.' })}
        ${field('quantity', 'Quantité', { attrs: 'inputmode="numeric" value="1"' })}
      </div>
      <fieldset class="src-goal"><legend>Mon objectif <span class="muted">· gardé en mémoire, un seul des deux suffit</span></legend>
        ${field('minProfit', 'Bénéfice minimum (€)<span data-src-lot="article"></span>')}
        ${field('minRoi', 'ROI minimum (% du coût)', { hint: 'Coût = achat + port + remise en état' })}
      </fieldset>
      <div id="src-verdict" class="src-verdict" role="status"></div>
      <div id="src-numbers"></div>
      <section class="src-evidence" aria-labelledby="src-evidence-title"><h3 id="src-evidence-title">Ce que disent tes données</h3><div id="src-evidence"></div></section>
      <fieldset class="src-keep"><legend id="src-keep-title">Garder dans « Mes trouvailles »</legend>
        <div class="src-field"><label for="src-status">Statut</label><select id="src-status" name="status">${Object.entries(S.STATUSES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
        ${field('paid', 'Prix réellement payé (€)<span data-src-lot="tout"></span>')}
        ${field('url', 'Lien (facultatif)', { attrs: 'type="text" inputmode="url" maxlength="2000" placeholder="https://…"' })}
        <div class="src-field src-wide"><label for="src-note">Note (facultatif)</label><textarea id="src-note" name="note" rows="2" maxlength="1000"></textarea></div>
        <div class="src-actions"><button id="src-save" class="btn primary" type="submit">Enregistrer la trouvaille</button><button id="src-reset" class="btn" type="button">Vider le formulaire</button><span id="src-msg" class="sales-hint" role="status"></span></div>
      </fieldset>
    </form>
    <section class="src-finds" aria-labelledby="src-finds-title"><div class="src-finds-head"><h3 id="src-finds-title">Mes trouvailles</h3>
      <select id="src-filter" aria-label="Filtrer les trouvailles par statut"></select>
      <select id="src-sort" aria-label="Trier les trouvailles"><option value="profit">Bénéfice estimé</option><option value="date">Plus récentes</option></select></div>
      <p id="src-list-msg" class="src-err" role="alert" hidden></p><div id="src-list"></div></section>`;
  const form = $('#src-form'), el = form.elements;

  // Rien n'est redessiné entre l'appui et le relâchement : l'élément pressé disparaîtrait et le clic serait perdu.
  let pressing = false;
  const waiting = new Set();
  const redraw = (fn) => { if (pressing) waiting.add(fn); else fn(); };
  root.addEventListener('pointerdown', () => { pressing = true; });
  const release = () => { if (pressing) setTimeout(() => { pressing = false; const todo = [...waiting]; waiting.clear(); for (const fn of todo) fn(); }, 0); };
  for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, release);
  // Une liste déroulante ouverte ne renvoie pas toujours de relâchement. Pas les autres champs : quitter l'objectif émet « change » pendant l'appui.
  root.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT') release(); });

  // ---------------------------------------------------------------- écritures, une à la fois
  let queue = Promise.resolve();
  const save = (fn) => {
    const job = queue.then(async () => {
      const next = fn((await chrome.storage.local.get(KEY))[KEY]);
      await chrome.storage.local.set({ [KEY]: next });
      state = next;
    });
    queue = job.catch(() => {});
    return job;
  };
  const reason = (e) => 'Non enregistré : ' + ((e && e.message) || e);
  const listError = (text) => { const p = $('#src-list-msg'); p.textContent = text; p.hidden = !text; };
  const patch = async (id, p) => {
    try {
      await save((s) => S.patchFind(s, id, p, Date.now()));
      listError('');
      // La même trouvaille est ouverte dans le formulaire : il suit, sinon l'enregistrer remettrait l'ancien statut.
      if (editing === id) { el.status.value = p.status; if (p.paid != null) el.paid.value = asText(p.paid); renderResult(); }
      return true;
    }
    catch (e) { listError(reason(e)); listHtml = ''; renderList(); return false; }
  };

  // ---------------------------------------------------------------- lecture du formulaire
  function setError(name, text) {
    const box = $(`#src-${name}-err`), input = el[name];
    if (box.textContent !== (text || '')) box.textContent = text || '';
    box.hidden = !text;
    if (text) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  }
  function read() {
    const { values, errors } = S.readForm({ name: el.name.value, ask: el.ask.value, resale: el.resale.value, shipping: el.shipping.value, repair: el.repair.value, fees: el.fees.value, quantity: el.quantity.value });
    const goal = {}, goalErrors = {}, bought = el.status.value === 'bought';
    for (const [key, parse] of [['minProfit', S.parseMoney], ['minRoi', S.parsePercent]]) { const r = parse(el[key].value); goal[key] = r.error ? null : r.value; if (r.error) goalErrors[key] = r.error; }
    const paid = bought ? S.parseMoney(el.paid.value) : { value: null };
    if (paid.error) errors.paid = paid.error;
    return { values, errors, goal, goalErrors, bought, paid: paid.error ? null : paid.value };
  }

  // ---------------------------------------------------------------- résultat immédiat (à chaque lettre : rien de lourd ici)
  const ASSUMED = { shipping: 'port', repair: 'remise en état', fees: 'frais de revente' };
  function renderResult() {
    const f = read();
    for (const k of ['ask', 'resale', 'shipping', 'repair', 'fees', 'quantity', 'paid']) setError(k, f.errors[k]);
    for (const k of ['minProfit', 'minRoi']) setError(k, f.goalErrors[k]);
    if (f.values.name) setError('name', '');
    $('[data-src-field="paid"]').hidden = !f.bought;
    const many = f.values.quantity > 1;
    root.querySelectorAll('[data-src-lot]').forEach((s) => { s.textContent = many ? (s.dataset.srcLot === 'tout' ? ' · pour le tout' : ' · par article') : ''; });
    const broken = Object.keys({ ...f.errors, ...f.goalErrors }).length > 0;
    const r = S.compute({ ...f.values, ask: f.bought ? f.paid : f.values.ask }, f.goal);
    const v = broken ? { kind: 'none', title: 'Pas encore de verdict', text: 'Corrige d’abord le champ signalé en rouge.' } : S.verdict(r);
    const html = `<b>${esc(v.title)}</b><span>${esc(v.text)}</span>`, box = $('#src-verdict');
    if (box.dataset.kind !== v.kind || box.dataset.html !== html) { box.dataset.kind = v.kind; box.dataset.html = html; box.innerHTML = html; }
    const known = !broken && r.resale != null;
    const each = (c) => (many && c != null ? `<small>soit ${euro(c)} par article</small>` : '');
    const maxText = !known ? 'Inconnu' : r.max == null ? 'Aucun' : euro(r.max);
    const maxHint = !known ? '' : !r.rules.length ? '<small>pour ne pas perdre d’argent</small>' : r.max == null ? '<small>même gratuit, l’objectif n’est pas tenu</small>' : `<small>limité par : ${esc(S.strictest(r))}</small>`;
    const tone = known && r.profit != null && r.profit !== 0 ? (r.profit > 0 ? ' up' : ' down') : '';
    const missing = known ? r.assumed.map((k) => ASSUMED[k]) : [];
    $('#src-numbers').innerHTML = `<div class="src-tiles">
        <div class="sales-stat"><b class="${tone.trim()}" data-src-out="profit">${known ? euro(r.profit) : 'Inconnu'}</b><span>Bénéfice estimé</span>${known ? each(r.profitEach) : ''}</div>
        <div class="sales-stat"><b class="${tone.trim()}" data-src-out="roi">${esc(known ? S.percent(r.roi) : 'Inconnu')}</b><span>ROI estimé</span>${known && r.cost === 0 ? '<small>rien à avancer</small>' : ''}</div>
        <div class="sales-stat"><b data-src-out="max">${maxText}</b><span>Prix d’achat maximum${many ? ' pour le tout' : ''}</span>${known && many && r.max != null ? each(r.maxEach) : ''}${maxHint}</div></div>
      ${known ? `<p class="sales-hint">${r.profit == null ? 'Prix demandé inconnu : bénéfice et ROI non calculés.' : `${euro(r.net)} à la revente${many ? ` (${r.quantity} articles)` : ''}, frais déduits, moins ${euro(r.cost)} de coût (achat, port, remise en état).`}${missing.length ? ` Non renseigné, compté 0 € : ${missing.join(', ')}.` : ''}</p>` : ''}`;
    return f;
  }

  // ---------------------------------------------------------------- ventes et annonces ressemblantes
  function caseRow(e) {
    if (e.item) {
      const it = e.item, title = esc(it.title);
      return `<li><span class="src-case">${/^https:\/\//.test(it.url || '') ? `<a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${title}</a>` : title}</span><b>${euro(e.amount)}</b><small>${it.status === 'reserved' ? 'Réservée' : 'En ligne'}</small></li>`;
    }
    const s = e.sale, bits = [day(s.soldAt)];
    if (s.quantity > 1) bits.push(`${s.quantity} vendus, prix par article`);
    bits.push(e.days == null ? 'délai inconnu' : e.days === 0 ? 'vendu le jour même' : `vendu en ${e.days} j`);
    bits.push(e.profit == null ? 'bénéfice inconnu' : 'bénéfice ' + S.euro(e.profit));
    if (e.amount == null) bits.push(e.agreed == null ? 'versement non noté' : `vendu ${S.euro(e.agreed)}, versement non noté : pas compté`);
    return `<li><span class="src-case">${esc(s.title || 'Vente sans nom')}</span><b>${euro(e.amount)}</b><small>${esc(bits.join(' · '))}</small></li>`;
  }
  function caseBlock(title, g, { empty, unit, median, extra = '', caution }) {
    const more = g.cases.length - CASES;
    return `<div class="src-cases"><h4>${title}</h4>
      ${g.count ? `<p class="src-based"><b>Médiane ${euro(g.median)}</b> <span>basé sur ${unit(g.count)}${g.count > 1 ? `, de ${euro(g.min)} à ${euro(g.max)}` : ''}</span></p>` : `<p class="muted">${empty}</p>`}
      ${extra}${g.count && g.count < 3 ? `<p class="sales-hint">${caution}</p>` : ''}
      ${g.count ? `<button type="button" class="btn" data-src-use="${g.median}" data-src-from="${esc(median)}">Viser ${euro(g.median)}</button>` : ''}
      ${g.cases.length ? `<ul>${g.cases.slice(0, CASES).map(caseRow).join('')}</ul>${more > 0 ? `<p class="sales-hint">et ${plural(more, 'autre cas', 'autres cas')}, comptés aussi quand le montant est connu.</p>` : ''}` : ''}
      ${g.near ? `<p class="sales-hint">${plural(g.near, 'cas écarté', 'cas écartés')} : autre modèle, autre type d’objet, lot, panne ou doute.</p>` : ''}</div>`;
  }
  function renderEvidence() {
    clearTimeout(evidenceTimer);
    const name = el.name.value.trim(), out = $('#src-evidence'), e = name ? S.evidence(name, prepared) : null;
    if (!e) { out.innerHTML = `<p class="muted">${name ? 'Nom trop vague : ajoute la marque, le modèle ou la console.' : 'Tape le nom de l’article pour retrouver tes ventes et tes annonces ressemblantes.'}</p>`; return; }
    const s = e.sales, facts = [];
    if (s.daysCount) facts.push(`délai de vente médian : ${String(s.medianDays).replace('.', ',')} j (${plural(s.daysCount, 'vente')})`);
    if (s.profitCount) facts.push(`bénéfice médian : ${S.euro(s.medianProfit)} (${plural(s.profitCount, 'vente')})`);
    out.innerHTML = `${e.vague ? '<p class="sales-hint">Nom court : ajoute le modèle ou la console pour des cas plus proches.</p>' : ''}<div class="src-compare">
      ${caseBlock('Tes ventes passées', s, { unit: (n) => plural(n, 'vente'), median: 'médiane de tes ventes', caution: 'Très peu de cas : à prendre avec prudence.',
        empty: noSales ? 'Basé sur 0 vente : tu n’as encore noté aucune vente.' : 'Basé sur 0 vente : aucune vente ressemblante au montant connu.', extra: facts.length ? `<p class="sales-hint">${esc(facts.join(' · '))}</p>` : '' })}
      ${caseBlock('Tes annonces actuelles', e.items, { unit: (n) => plural(n, 'annonce'), median: 'médiane de tes annonces', caution: 'Très peu de cas : à prendre avec prudence.',
        empty: noItems ? 'Basé sur 0 annonce : aucune annonce lue pour l’instant.' : 'Basé sur 0 annonce : aucune annonce ressemblante.', extra: e.items.count ? `<p class="sales-hint">Prix demandés, pas des ventes.${partial ? ' Lecture incomplète de ton compte.' : ''}</p>` : '' })}</div>`;
  }

  // ---------------------------------------------------------------- liste
  function badge({ find, result, verdict }) {
    if (find.status !== 'bought' || ['none', 'nogoal'].includes(verdict.kind)) return [verdict.kind, verdict.kind === 'none' ? 'Revente à préciser' : verdict.kind === 'nogoal' ? 'Objectif à fixer' : verdict.title];
    return result.profit == null ? ['none', 'Prix payé inconnu'] : result.rules.every((r) => r.ok) ? ['good', 'Objectif tenu'] : ['drop', 'Sous ton objectif'];
  }
  function findRow(row) {
    const { find: f, result: r } = row, [kind, label] = badge(row), pay = paying && paying.id === f.id;
    const lot = f.quantity > 1 ? ` · ${f.quantity} articles` : '';
    const facts = [f.status === 'bought' ? `Payé ${S.euro(S.cents(f.paid))}` + (f.ask != null && f.ask !== f.paid ? ` (demandé ${S.euro(S.cents(f.ask))})` : '') : `Demandé ${S.euro(S.cents(f.ask))}`,
      (f.resale == null ? 'revente visée inconnue' : `revente visée ${S.euro(S.cents(f.resale))}${f.quantity > 1 ? ' par article' : ''}`) + lot, r.resale == null ? '' : r.max == null ? 'aucun prix d’achat ne tient l’objectif' : `maximum ${S.euro(r.max)}`].filter(Boolean);
    return `<article class="src-row" data-src-id="${esc(f.id)}" data-kind="${kind}">
      <div class="src-main"><div class="src-name">${f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${esc(f.name)} ↗</a>` : esc(f.name)}<span class="src-badge">${esc(label)}</span></div>
        <p>${esc(facts.join(' · '))}</p>${f.note ? `<p class="src-note">${esc(f.note)}</p>` : ''}<small class="muted">${f.at ? 'Notée le ' + esc(day(f.at)) : 'Date inconnue'}</small></div>
      <div class="src-gain"><b class="${r.profit > 0 ? 'up' : r.profit < 0 ? 'down' : ''}">${euro(r.profit)}</b><small>bénéfice estimé</small><small>ROI ${esc(S.percent(r.roi))}</small></div>
      <div class="src-row-acts"><select data-src-act="status" aria-label="Statut de ${esc(f.name)}">${Object.entries(S.STATUSES).map(([k, l]) => `<option value="${k}"${k === (pay ? 'bought' : f.status) ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <button type="button" class="btn" data-src-act="edit">Modifier</button><button type="button" class="btn" data-src-act="remove">Supprimer</button></div>
      ${pay ? `<form class="src-pay" novalidate><label>Prix réellement payé (€)${f.quantity > 1 ? ' pour le tout' : ''} <input data-src-act="paid" inputmode="decimal" autocomplete="off" aria-describedby="src-pay-err"></label><button class="btn primary" type="submit">Confirmer l’achat</button><button type="button" class="btn" data-src-act="unpay">Annuler</button><small id="src-pay-err" class="src-err" role="alert">${esc(paying.error)}</small></form>` : ''}</article>`;
  }
  function renderList() {
    if (paying && !state.finds.some((f) => f.id === paying.id)) paying = null;
    const count = (k) => (k === 'all' ? state.finds.length : state.finds.filter((f) => f.status === k).length);
    const options = [['all', 'Toutes'], ...Object.entries(S.STATUSES)].map(([k, l]) => `<option value="${k}">${l} (${count(k)})</option>`).join('');
    const filterBox = $('#src-filter');
    if (filterBox.dataset.html !== options) { filterBox.dataset.html = options; filterBox.innerHTML = options; filterBox.value = status; }
    const rows = S.rows(state, { status, sort });
    const html = rows.length ? rows.slice(0, limit).map(findRow).join('') + (rows.length > limit ? `<button type="button" class="btn" data-src-act="more">Voir plus (${rows.length - limit})</button>` : '')
      : `<p class="muted">${state.finds.length ? 'Rien dans ce filtre.' : 'Aucune trouvaille. Remplis le calculateur puis « Enregistrer la trouvaille ».'}</p>`;
    if (html === listHtml) return;
    listHtml = html;
    const box = $('#src-list'), active = box.contains(document.activeElement) ? document.activeElement : null, holder = active && active.closest('[data-src-id]');
    const back = holder && active.dataset.srcAct ? `[data-src-id="${holder.dataset.srcId}"] [data-src-act="${active.dataset.srcAct}"]` : null, caret = active && active.dataset.srcAct === 'paid' ? active.selectionStart : null;
    box.innerHTML = html;
    const input = $('[data-src-act="paid"]', box);
    if (input) input.value = paying.value; // montant en cours de saisie, gardé
    const next = back && $(back, box);
    if (next) { next.focus({ preventScroll: true }); if (caret != null) next.setSelectionRange(caret, caret); }
  }

  // ---------------------------------------------------------------- formulaire : remplir, vider, enregistrer
  const message = (text, error = false) => { const m = $('#src-msg'); m.textContent = text; m.classList.toggle('src-err', error); };
  function fill(find) {
    editing = find ? find.id : null;
    for (const k of ['name', 'url', 'note']) el[k].value = find ? find[k] : '';
    for (const k of ['ask', 'resale', 'shipping', 'repair', 'fees', 'paid']) el[k].value = find ? asText(find[k]) : '';
    el.quantity.value = find ? find.quantity : 1;
    el.status.value = find ? find.status : 'pending';
    for (const k of ['name', 'url']) setError(k, '');
    $('#src-editing').hidden = !find;
    $('#src-editing').textContent = find ? `Tu modifies « ${find.name} ».` : '';
    $('#src-keep-title').textContent = find ? 'Modifier la trouvaille' : 'Garder dans « Mes trouvailles »';
    $('#src-save').textContent = find ? 'Enregistrer les modifications' : 'Enregistrer la trouvaille';
    $('#src-reset').textContent = find ? 'Annuler la modification' : 'Vider le formulaire';
    dirty = false;
    renderResult(); renderEvidence();
  }
  const mayReplace = () => !dirty || confirm('Remplacer ce que tu es en train de saisir ?');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return;
    const f = renderResult(), url = S.cleanLink(el.url.value), errors = { ...f.errors };
    if (!f.values.name) errors.name = 'Donne un nom à l’article.';
    if (url == null) errors.url = 'Lien refusé : il doit commencer par http:// ou https://.';
    if (f.bought && f.paid == null && !errors.paid) errors.paid = 'Indique le prix réellement payé.';
    for (const k of ['name', 'url', 'paid']) setError(k, errors[k]);
    const first = ['name', 'ask', 'resale', 'shipping', 'repair', 'fees', 'quantity', 'paid', 'url'].find((k) => errors[k]);
    if (first) { message('Corrige le champ signalé.', true); el[first].focus(); return; }
    const data = { ...f.values, url, note: el.note.value, status: el.status.value }, now = Date.now(), id = editing;
    if (f.bought) data.paid = f.paid;
    saving = true;
    try {
      await save((s) => (id ? S.patchFind(s, id, data, now) : S.addFind(s, { paid: null, ...data, id: crypto.randomUUID(), at: now, updatedAt: now })));
      fill(null);
      message(id ? 'Modifications enregistrées.' : 'Trouvaille enregistrée.');
      renderList();
    } catch (err) {
      message(reason(err), true);
      if (id && !state.finds.some((x) => x.id === id)) { editing = null; $('#src-editing').hidden = true; $('#src-save').textContent = 'Enregistrer comme nouvelle trouvaille'; }
    } finally { saving = false; }
  });
  $('#src-reset').addEventListener('click', () => { if (editing ? dirty && !confirm('Abandonner tes modifications ?') : dirty && !confirm('Vider le formulaire ?')) return; fill(null); message(''); });

  async function saveGoal() {
    clearTimeout(goalTimer); goalTimer = 0;
    const f = read();
    if (Object.keys(f.goalErrors).length) return;
    const goal = S.normalizeSettings(f.goal);
    if (JSON.stringify(goal) === JSON.stringify(state.settings)) return;
    try { await save((s) => ({ ...S.clean(s).value, settings: goal })); redraw(renderList); } catch (e) { message(reason(e), true); }
  }
  form.addEventListener('input', (e) => {
    const name = e.target.name;
    if (name === 'minProfit' || name === 'minRoi') { clearTimeout(goalTimer); goalTimer = setTimeout(saveGoal, 500); } else dirty = true;
    if (name === 'status' && el.status.value === 'bought' && !el.paid.value.trim()) el.paid.value = el.ask.value;
    if (name === 'name') { clearTimeout(evidenceTimer); evidenceTimer = setTimeout(() => redraw(renderEvidence), 200); }
    if (name === 'url') setError('url', '');
    message('');
    if (!['url', 'note'].includes(name)) renderResult();
  });
  form.addEventListener('change', (e) => { if (e.target.name === 'minProfit' || e.target.name === 'minRoi') saveGoal(); });
  $('#src-evidence').addEventListener('click', (e) => {
    const b = e.target.closest('[data-src-use]');
    if (!b) return;
    el.resale.value = asText(Number(b.dataset.srcUse) / 100);
    dirty = true;
    renderResult();
    message(`Prix de revente visé : ${b.dataset.srcFrom}.`);
    el.resale.focus();
  });

  // ---------------------------------------------------------------- actions de la liste
  $('#src-filter').addEventListener('change', (e) => { status = e.target.value; limit = PAGE; renderList(); });
  $('#src-sort').addEventListener('change', (e) => { sort = e.target.value; limit = PAGE; renderList(); });
  const list = $('#src-list'), idOf = (t) => t.closest('[data-src-id]').dataset.srcId;
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-src-act]');
    if (!b) return;
    const act = b.dataset.srcAct;
    if (act === 'more') { limit += PAGE * 2; renderList(); return; }
    const id = idOf(b), find = state.finds.find((f) => f.id === id);
    if (act === 'unpay') { paying = null; listHtml = ''; renderList(); $(`[data-src-id="${id}"] [data-src-act="status"]`)?.focus(); return; }
    if (!find) return;
    if (act === 'edit') { if (!mayReplace()) return; fill(find); message(''); root.scrollIntoView({ block: 'start' }); el.name.focus({ preventScroll: true }); return; }
    if (act === 'remove' && confirm(`Supprimer « ${find.name} » de tes trouvailles ?`)) {
      try { await save((s) => S.removeFind(s, id)); listError(''); if (editing === id) fill(null); renderList(); } catch (err) { listError(reason(err)); }
    }
  });
  list.addEventListener('change', (e) => {
    if (e.target.dataset.srcAct !== 'status') return;
    const id = idOf(e.target), find = state.finds.find((f) => f.id === id), value = e.target.value;
    if (!find) return;
    if (value === 'bought') { // le prix payé est demandé, jamais deviné : le prix demandé est seulement proposé
      paying = { id, value: asText(find.paid ?? find.ask), error: '' };
      listHtml = ''; renderList();
      const input = $('[data-src-act="paid"]', list); input.focus(); input.select();
      return;
    }
    if (paying && paying.id === id) paying = null;
    patch(id, { status: value }).then((ok) => { if (ok) { listHtml = ''; renderList(); } });
  });
  list.addEventListener('input', (e) => { if (e.target.dataset.srcAct === 'paid') { paying.value = e.target.value; paying.error = ''; $('#src-pay-err').textContent = ''; } });
  list.addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = idOf(e.target), r = S.parseMoney(paying.value);
    paying.error = r.error || (r.value == null ? 'Indique le prix réellement payé.' : '');
    if (paying.error) { $('#src-pay-err').textContent = paying.error; $('[data-src-act="paid"]', list).focus(); return; }
    if (await patch(id, { status: 'bought', paid: r.value })) { paying = null; renderList(); }
  });

  // ---------------------------------------------------------------- chargement
  async function load(keys = KEYS) {
    const d = await chrome.storage.local.get(KEYS);
    if (keys.includes(KEY)) {
      state = S.clean(d[KEY]).value;
      // L'objectif enregistré ne remplace pas celui que l'on est en train de taper.
      for (const k of ['minProfit', 'minRoi']) if (!goalTimer && document.activeElement !== el[k] && !el[k].hasAttribute('aria-invalid')) el[k].value = asText(state.settings[k]);
      redraw(renderList);
    }
    if (keys.includes('vp_sales') || keys.includes('vp_cache')) {
      const c = d.vp_cache || {}, items = Array.isArray(c.items) ? c.items : [];
      prepared = S.prepare(d.vp_sales, items); partial = !!c.partial; noItems = !items.length; noSales = !prepared.sales.length;
      redraw(renderEvidence);
    }
    renderResult();
  }
  document.addEventListener('vp:tab', (e) => { if (e.detail.tab === 'pricing') load(); });
  chrome.storage.onChanged.addListener((ch, area) => { const keys = KEYS.filter((k) => ch[k]); if (area === 'local' && visible() && keys.length) load(keys); });
  renderResult(); renderEvidence(); renderList();
})();
