// Onglet Messages : modèles de réponses à copier, aide à la négociation, journal des offres.
// Rien n'est envoyé ni relancé : le texte part dans le presse-papiers, l'utilisateur le colle lui-même.
// Le squelette n'est dessiné qu'une fois : un rafraîchissement ne touche jamais aux champs en cours de saisie.
(() => {
  const R = self.VPReplies, L = self.VPLbc;
  const root = document.getElementById('replies-app');
  if (!root) return;
  const STATE = 'vp_replies', OFFERS = 'vp_offers', KEYS = [STATE, OFFERS, 'vp_cache', 'vp_purchase_costs', 'lbc_ads', 'vr_drafts'], PAGE = 25;
  const $ = (s, r = root) => r.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const visible = () => document.body.dataset.tab === 'replies';
  const fr = (n) => (n == null ? '' : R.euro(n).replace(' €', ''));
  const signed = (n) => (n < 0 ? '−' + R.euro(-n) : R.euro(n));
  const pct = (n) => String(Math.round(Math.abs(n) * 10) / 10).replace('.', ',') + ' %';
  const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const day = (iso) => iso.split('-').reverse().join('/');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const options = (list, value) => list.map(([k, l]) => `<option value="${k}"${k === value ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const SITUATIONS = R.SITUATIONS.map((s) => [s.key, s.label]), SITUATION = new Map(SITUATIONS);
  const ITEM_STATUS = { online: 'en ligne', reserved: 'réservée', sold: 'vendue', hidden: 'masquée' };

  let data = {}, items = [], byId = new Map(), tpls = [], offers = [];
  let linked = null, platform = 'vinted', limit = PAGE, allItems = false, copied = null, blocked = null, settingsDirty = false;
  const touched = new Set(); // champs changés à la main : prix, contre, delai, article
  const settings = () => R.normalizeSettings(data[STATE] && data[STATE].settings);
  const resolve = (id) => { const it = L.currentItem(id, byId, data.vr_drafts); return it ? String(it.id) : String(id); };

  // ---------------------------------------------------------------- squelette
  const field = (key, label, attrs = '', hint = '') => `<div class="rp-field" data-rp-field="${key}"><label for="rp-${key}">${label}</label><input id="rp-${key}" autocomplete="off" aria-describedby="rp-${key}-err" ${attrs}>${hint}<p id="rp-${key}-err" class="rp-err" hidden></p></div>`;
  root.innerHTML = `<div class="sales-head"><h2>Messages</h2><span class="sales-hint">Tu copies, tu colles, tu envoies toi-même. Veloria n’envoie rien et ne lit pas ta messagerie.</span><button type="button" class="btn" id="rp-go-journal">Journal des offres ↓</button></div>
    <p id="rp-note" class="msg" role="alert" hidden></p>
    <div class="rp-cols">
      <aside class="rp-side" aria-label="Ta conversation">
        <section class="rp-card"><h3>Ta conversation</h3>
          <fieldset class="rp-sites"><legend>Le message est pour</legend>
            <label><input type="radio" name="rp-platform" value="vinted" checked> Vinted</label><label><input type="radio" name="rp-platform" value="lbc"> Leboncoin</label></fieldset>
          <div id="rp-pick" class="rp-field"><label for="rp-search">Choisir une annonce</label><input id="rp-search" type="search" autocomplete="off" placeholder="Titre ou marque"><div id="rp-results" aria-live="polite"></div></div>
          <div id="rp-linked" class="rp-linked" hidden></div>
          <div class="rp-fields">
            ${field('article', 'Article', 'maxlength="200" placeholder="Ex. Manette PS4"')}
            ${field('prix', 'Ton prix (€)', 'inputmode="decimal" placeholder="Ex. 40"', '<p id="rp-prix-hint" class="rp-hint" hidden></p>')}
            ${field('offre', 'Offre reçue (€)', 'inputmode="decimal" placeholder="Ex. 25"')}
            ${field('contre', 'Contre-offre (€)', 'inputmode="decimal" placeholder="À toi de voir"')}
            ${field('prenom', 'Prénom', 'maxlength="40" placeholder="Facultatif"')}
            ${field('delai', 'Délai d’envoi', 'maxlength="60" placeholder="Ex. sous 2 jours"')}
          </div>
          <div class="rp-row"><button type="button" class="btn" id="rp-clear">Vider</button></div>
        </section>
        <section class="rp-card"><h3>Aide à la négociation</h3><div id="rp-nego"></div>
          <details id="rp-settings"><summary>Mes règles</summary><form id="rp-settings-form" class="rp-fields">
            <div class="rp-field rp-wide"><label for="rp-step">Ma contre-offre fait</label><select id="rp-step" name="step">${options(Object.entries(R.STEPS).map(([k, v]) => [k, v[0]]))}</select></div>
            <div class="rp-field"><label for="rp-max">Remise maximale (%)</label><input id="rp-max" name="maxDiscount" type="number" min="0" max="90" step="any" required></div>
            <div class="rp-field"><label for="rp-margin">Marge minimale (€)</label><input id="rp-margin" name="minMargin" type="number" min="0" max="10000" step="any" required></div>
            <div class="rp-field rp-wide"><label for="rp-delay">Délai d’envoi habituel</label><input id="rp-delay" name="delay" maxlength="60" placeholder="Ex. sous 2 jours"><p class="rp-hint">Il remplit {delai}. Écris-le comme après « j’envoie le colis ».</p></div>
            <div class="rp-row rp-wide"><button class="btn primary" type="submit">Enregistrer</button><span id="rp-settings-msg" class="sales-hint" role="status"></span></div></form></details>
        </section>
      </aside>
      <section class="rp-main" aria-label="Modèles de messages">
        <div class="rp-bar"><h3>Modèles</h3><button type="button" class="btn" id="rp-new">+ Nouveau modèle</button></div>
        <div class="rp-bar rp-filters">
          <input id="rp-q" type="search" placeholder="Chercher un modèle" aria-label="Chercher un modèle">
          <select id="rp-situation" aria-label="Filtrer par situation"><option value="">Toutes les situations</option>${options(SITUATIONS)}</select>
          <button type="button" class="btn toggle" id="rp-fav" aria-pressed="false">★ Favoris</button>
        </div>
        <p id="rp-count" class="sales-hint" role="status"></p>
        <div id="rp-list" class="rp-list"></div>
      </section>
    </div>
    <section class="rp-journal" id="rp-journal" tabindex="-1" aria-label="Journal des offres">
      <div class="rp-bar"><h3>Journal des offres</h3><div class="rp-row"><button type="button" class="btn" id="rp-export">Exporter (CSV)</button><button type="button" class="btn primary" id="rp-add">+ Noter une offre</button></div></div>
      <div id="rp-stats"></div>
      <div class="rp-bar rp-filters">
        <input id="rp-oq" type="search" placeholder="Article, pseudo, note" aria-label="Chercher dans le journal">
        <select id="rp-ostatus" aria-label="Filtrer par statut"><option value="">Tous les statuts</option>${options(Object.entries(R.STATUSES))}</select>
        <select id="rp-oplatform" aria-label="Filtrer par site"><option value="">Les deux sites</option>${options([['vinted', 'Vinted'], ['lbc', 'Leboncoin']])}</select>
      </div>
      <p id="rp-journal-msg" class="sales-hint" role="status"></p>
      <div id="rp-offers"></div>
    </section>
    <dialog id="rp-editor" class="rp-dlg" aria-labelledby="rp-editor-title"><form method="dialog" novalidate>
      <h2 id="rp-editor-title"></h2>
      <div class="rp-field" data-f="label"><label for="rp-e-label">Nom du modèle</label><input id="rp-e-label" name="label" maxlength="80"><p class="rp-err" hidden></p></div>
      <div class="rp-fields"><div class="rp-field"><label for="rp-e-situation">Situation</label><select id="rp-e-situation" name="situation">${options(SITUATIONS)}</select></div>
        <div class="rp-field"><label for="rp-e-platform">Site</label><select id="rp-e-platform" name="platform">${options(Object.entries(R.PLATFORMS))}</select></div></div>
      <div class="rp-field" data-f="text"><label for="rp-e-text">Message</label><textarea id="rp-e-text" name="text" rows="6" maxlength="${R.LIMITS.text}"></textarea><p class="rp-err" hidden></p></div>
      <div class="rp-vars" role="group" aria-label="Ajouter une variable">${R.VARIABLES.map((v) => `<button type="button" class="btn" data-rp-var="${v.key}" title="${esc(v.label)}">{${v.key}}</button>`).join('')}</div>
      <p id="rp-editor-err" class="rp-err" role="alert" hidden></p>
      <div class="dlg-acts"><button type="button" class="btn" id="rp-e-reset">Remettre le texte d’origine</button><button type="button" class="btn" data-rp-close>Annuler</button><button type="submit" class="btn primary">Enregistrer</button></div></form></dialog>
    <dialog id="rp-offer" class="rp-dlg" aria-labelledby="rp-offer-title"><form method="dialog" novalidate>
      <h2 id="rp-offer-title"></h2>
      <div class="rp-field" data-f="title"><label for="rp-o-title">Article</label><input id="rp-o-title" name="title" maxlength="200" list="rp-o-items" autocomplete="off"><datalist id="rp-o-items"></datalist><p id="rp-o-link" class="rp-hint"></p><p class="rp-err" hidden></p></div>
      <div class="rp-fields">
        <div class="rp-field" data-f="amount"><label for="rp-o-amount">Offre reçue (€)</label><input id="rp-o-amount" name="amount" inputmode="decimal" autocomplete="off"><p class="rp-err" hidden></p></div>
        <div class="rp-field" data-f="price"><label for="rp-o-price">Prix affiché (€)</label><input id="rp-o-price" name="price" inputmode="decimal" autocomplete="off" placeholder="Facultatif"><p class="rp-err" hidden></p></div>
        <div class="rp-field" data-f="counter"><label for="rp-o-counter">Contre-offre (€)</label><input id="rp-o-counter" name="counter" inputmode="decimal" autocomplete="off" placeholder="Facultatif"><p class="rp-err" hidden></p></div>
        <div class="rp-field" data-f="status"><label for="rp-o-status">Statut</label><select id="rp-o-status" name="status">${options(Object.entries(R.STATUSES))}</select><p class="rp-err" hidden></p></div>
        <div class="rp-field" data-f="agreed" id="rp-o-agreed-row"><label for="rp-o-agreed">Prix conclu (€)</label><input id="rp-o-agreed" name="agreed" inputmode="decimal" autocomplete="off"><p class="rp-err" hidden></p></div>
        <div class="rp-field" data-f="date"><label for="rp-o-date">Date</label><input id="rp-o-date" name="date" type="date"><p class="rp-err" hidden></p></div>
        <div class="rp-field"><label for="rp-o-platform">Site</label><select id="rp-o-platform" name="platform">${options([['vinted', 'Vinted'], ['lbc', 'Leboncoin']])}</select></div>
        <div class="rp-field" data-f="pseudo"><label for="rp-o-pseudo">Pseudo</label><input id="rp-o-pseudo" name="pseudo" maxlength="40" autocomplete="off" placeholder="Facultatif"><p class="rp-err" hidden></p></div>
      </div>
      <div class="rp-field" data-f="note"><label for="rp-o-note">Note</label><input id="rp-o-note" name="note" maxlength="300" autocomplete="off" placeholder="Facultatif"><p class="rp-err" hidden></p></div>
      <p class="rp-hint">Un pseudo suffit. N’écris ni nom complet, ni adresse, ni téléphone.</p>
      <p id="rp-offer-err" class="rp-err" role="alert" hidden></p>
      <div class="dlg-acts"><button type="button" class="btn" data-rp-close>Annuler</button><button type="submit" class="btn primary">Enregistrer</button></div></form></dialog>
    <dialog id="rp-manual" class="rp-dlg" aria-labelledby="rp-manual-title"><form method="dialog"><h2 id="rp-manual-title">Copie à la main</h2>
      <p>Ton navigateur a refusé la copie. Le texte est sélectionné : appuie sur Ctrl + C.</p><textarea id="rp-manual-text" rows="6" readonly aria-label="Message à copier"></textarea>
      <div class="dlg-acts"><button class="btn primary">Fermer</button></div></form></dialog>`;

  const input = (k) => $('#rp-' + k);
  const editor = $('#rp-editor'), offerDlg = $('#rp-offer');

  // ---------------------------------------------------------------- lecture et écriture
  function say(text) { const n = $('#rp-note'); n.textContent = text; n.hidden = !text; }
  // Un enregistrement à la fois : relire avant d'écrire. Renvoie false si rien n'a été enregistré.
  let queue = Promise.resolve();
  const save = (key, fn) => {
    const run = queue.then(async () => { const old = (await chrome.storage.local.get(key))[key]; await chrome.storage.local.set({ [key]: fn(old) }); say(''); return true; })
      .catch((e) => { say('Non enregistré : ' + ((e && e.message) || e)); return false; });
    queue = run;
    return run;
  };

  async function load() {
    data = await chrome.storage.local.get(KEYS);
    items = data.vp_cache && Array.isArray(data.vp_cache.items) ? data.vp_cache.items : [];
    byId = new Map(items.map((it) => [String(it.id), it]));
    tpls = R.templates(data[STATE]);
    offers = R.cleanOffers(data[OFFERS]).value;
    if (!visible()) return;
    if (linked) linked = byId.get(resolve(linked.id)) || linked; // republiée ou prix changé
    renderSettings(); syncContext(); renderTemplates(); renderJournal();
  }

  // Ne redessine que ce qui a changé, et rend le focus au même bouton.
  function setHtml(el, html) {
    if (el.rpHtml === html) return;
    const a = el.contains(document.activeElement) ? document.activeElement : null, row = a && a.closest('[data-rp-id]');
    const back = a && a.dataset.rpAct ? (row ? `[data-rp-id="${row.dataset.rpId}"] ` : '') + `[data-rp-act="${a.dataset.rpAct}"]` : null;
    el.rpHtml = html; el.innerHTML = html;
    if (back) $(back, el)?.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- conversation
  const fields = () => Object.fromEntries(R.VARIABLES.map((v) => [v.key, input(v.key).value]));
  function costOfLinked() {
    const costs = data.vp_purchase_costs;
    return linked && costs && typeof costs === 'object' ? R.costOf(costs[linked.id]) : null;
  }
  function lbcPrice(it) {
    const ad = Object.values(L.cleanAds(data.lbc_ads).value).find((a) => a.price != null && a.status !== 'removed' && resolve(a.itemId) === String(it.id));
    return ad ? ad.price : null;
  }
  const negotiation = () => R.negotiate({ price: input('prix').value, offer: input('offre').value, cost: costOfLinked(), settings: settings() });

  // Remplit les champs que tu n'as pas changés toi-même.
  function syncContext() {
    const set = (k, v) => { if (!touched.has(k) && document.activeElement !== input(k) && input(k).value !== v) input(k).value = v; };
    let hint = '';
    if (linked) {
      const onLbc = platform === 'lbc' ? lbcPrice(linked) : null;
      set('article', String(linked.title || ''));
      set('prix', fr(R.money(onLbc ?? linked.price)));
      if (platform === 'lbc' && onLbc == null && !touched.has('prix') && linked.price != null) hint = 'C’est ton prix Vinted : vérifie celui de Leboncoin.';
    }
    $('#rp-prix-hint').textContent = hint; $('#rp-prix-hint').hidden = !hint;
    set('delai', settings().delay);
    $('#rp-pick').hidden = !!linked;
    const box = $('#rp-linked');
    box.hidden = !linked;
    if (linked) setHtml(box, `${linked.thumb ? `<img src="${esc(linked.thumb)}" alt="" referrerpolicy="no-referrer">` : '<span class="rp-ph"></span>'}<div><b>${esc(linked.title)}</b><span class="rp-hint">${esc(linked.price == null ? 'Prix inconnu' : R.euro(linked.price))} sur Vinted · ${ITEM_STATUS[linked.status] || 'statut inconnu'}</span></div><button type="button" class="btn" data-rp-act="unlink">Changer</button>`);
    refreshContext();
  }
  // À chaque lettre : montants, proposition et aperçus. Aucun champ n'est redessiné.
  function refreshContext() {
    const n = negotiation(), contre = input('contre');
    if (!touched.has('contre')) contre.value = fr(n.counter);
    renderNego(n);
    const { invalid } = R.contextValues(fields());
    for (const v of R.VARIABLES) {
      const bad = invalid.includes(v.key), need = blocked && blocked.missing.includes(v.key) && !input(v.key).value.trim();
      fieldError(input(v.key).closest('.rp-field'), bad ? 'Montant illisible : écris par exemple 25 ou 25,50.' : need ? 'À remplir pour ce message.' : '');
    }
    refreshPreviews();
  }
  function fieldError(box, text) {
    const p = $('.rp-err', box), el = $('input, select, textarea', box);
    p.textContent = text; p.hidden = !text;
    if (text) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
  }

  const RULE = { discount: 'ramenée à ta remise maximale', cost: 'remontée à ton coût + ta marge minimale' };
  function renderNego(n) {
    const s = settings(), contre = R.money(input('contre').value), cost = n.cost, out = [];
    if (n.status === 'unknown') { setHtml($('#rp-nego'), '<p class="sales-hint">Indique ton prix et l’offre reçue : tu verras l’écart, ton bénéfice estimé et une contre-offre possible.</p>'); return; }
    const gain = (p) => (p < 0 ? `perte de ${R.euro(-p)}` : R.euro(p));
    out.push(`<dl class="rp-dl"><div><dt>Écart avec ton prix</dt><dd>${n.gap > 0 ? `−${pct(n.gap)} (${signed(-n.gapAmount)})` : n.gap < 0 ? `+${pct(n.gap)}` : 'Aucun'}</dd></div>
      <div><dt>Bénéfice estimé à ${R.euro(n.offer)}</dt><dd class="${n.profit < 0 ? 'is-bad' : ''}">${n.profit == null ? 'Inconnu' : gain(n.profit)}</dd></div>
      ${contre != null && cost != null ? `<div><dt>Bénéfice estimé à ${R.euro(contre)}</dt><dd class="${contre < cost ? 'is-bad' : ''}">${gain(R.profitAt(contre, cost))}</dd></div>` : ''}</dl>`);
    out.push(`<p class="rp-hint">${cost == null ? `Prix d’achat ${linked ? 'non renseigné pour cette annonce' : 'inconnu, aucune annonce choisie'} : la marge minimale n’est pas vérifiée.` : `Calculé avec ton prix d’achat de ${R.euro(cost)}, sans tes autres frais.`}</p>`);
    const text = {
      full: 'L’offre est à ton prix ou au-dessus.',
      inside: `L’offre respecte déjà tes règles : tu peux l’accepter${n.counter != null ? ` ou proposer <b>${R.euro(n.counter)}</b>` : ''}.`,
      hold: 'Tes règles ne laissent pas de place pour une contre-offre : tu peux garder ton prix.',
      'below-cost': `Ton prix affiché est déjà sous ton coût + ${R.euro(s.minMargin)} de marge : aucune contre-offre proposée.`,
      counter: `Contre-offre possible : <b>${R.euro(n.counter ?? 0)}</b>${n.limitedBy && !(s.step === 'max' && n.limitedBy === 'discount') ? `, ${RULE[n.limitedBy]}` : ''}.`,
    }[n.status];
    out.push(`<p class="rp-advice">${text}</p>`);
    for (const w of touched.has('contre') ? R.counterWarnings({ price: n.price, offer: n.offer, counter: contre, cost, settings: s }) : []) out.push(`<p class="rp-warn">${esc(w)}</p>`);
    out.push(`<p class="rp-hint">Mes règles : ${R.STEPS[s.step][0].toLowerCase()}, ${pct(s.maxDiscount)} de remise au plus, ${R.euro(s.minMargin)} de marge au moins. C’est une proposition, tu décides.</p>`);
    out.push(`<div class="rp-row">${touched.has('contre') && n.counter != null && contre !== n.counter ? '<button type="button" class="btn" data-rp-act="suggest">Reprendre la proposition</button>' : ''}<button type="button" class="btn" data-rp-act="log">Noter cette offre</button></div>`);
    setHtml($('#rp-nego'), out.join(''));
  }

  function renderResults() {
    const q = input('search').value.trim(), { list, total } = R.searchItems(items, q);
    $('#rp-results').innerHTML = !q ? '' : !items.length ? '<p class="rp-hint">Aucune annonce lue pour l’instant : clique sur « Actualiser », ou remplis les champs à la main.</p>'
      : !list.length ? '<p class="rp-hint">Aucune annonce ne correspond. Tu peux remplir les champs à la main.</p>'
        : `<ul class="rp-results">${list.map((it) => `<li><button type="button" data-rp-pick="${esc(it.id)}">${it.thumb ? `<img src="${esc(it.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="rp-ph"></span>'}<span><b>${esc(it.title)}</b><span class="rp-hint">${esc(it.price == null ? 'Prix inconnu' : R.euro(it.price))}${it.status !== 'online' ? ' · ' + (ITEM_STATUS[it.status] || '') : ''}</span></span></button></li>`).join('')}</ul>${total > list.length ? `<p class="rp-hint">${total - list.length} de plus : précise ta recherche.</p>` : ''}`;
  }
  function clearContext() {
    touched.clear(); blocked = null; linked = null;
    for (const v of R.VARIABLES) input(v.key).value = '';
    input('search').value = ''; renderResults(); syncContext();
  }

  // ---------------------------------------------------------------- modèles
  const previewHtml = (tpl, values) => R.fill(tpl.text, values).parts.map((p) => (p.type === 'text' || p.type === 'value' ? esc(p.text) : `<mark>${esc(p.text)}</mark>`)).join('');
  const names = (keys) => keys.map((k) => R.VARIABLES.find((v) => v.key === k).label.toLowerCase()).join(', ');
  function tplMessage(tpl, values) {
    const f = R.fill(tpl.text, values);
    if (f.unknown.length) return `Variable inconnue dans ce modèle : ${f.unknown.join(' ')}. Corrige-le avec « Modifier ».`;
    return f.missing.length ? (blocked && blocked.id === tpl.id ? 'Pas copié. ' : '') + `À compléter : ${names(f.missing)}.` : '';
  }
  function renderTemplates() {
    const filter = { q: input('q').value, situation: input('situation').value, platform, favourites: $('#rp-fav').classList.contains('on') };
    const list = R.filterTemplates(tpls, filter), { values } = R.contextValues(fields());
    const removed = R.clean(data[STATE]).value.removed || [];
    $('#rp-count').textContent = `${plural(list.length, 'modèle', 'modèles')} pour ${R.PLATFORMS[platform]}`;
    setHtml($('#rp-list'), (list.length ? list.map((x) => { const m = tplMessage(x, values); return `<article class="rp-tpl" data-rp-id="${x.id}">
      <header><div><span class="rp-hint">${esc(SITUATION.get(x.situation))}${x.platform === 'all' ? '' : ' · ' + R.PLATFORMS[x.platform]}${x.builtin ? (x.edited ? ' · modifié' : '') : ' · perso'}</span><h4>${esc(x.label)}</h4></div>
        <button type="button" class="rp-star" data-rp-act="fav" aria-pressed="${x.favourite}" aria-label="Favori : ${esc(x.label)}" title="Favori">${x.favourite ? '★' : '☆'}</button></header>
      <p class="rp-text">${previewHtml(x, values)}</p><p class="rp-tpl-msg" role="status">${esc(m)}</p>
      <div class="rp-row"><button type="button" class="btn rp-copy${copied === x.id ? ' is-done' : ''}" data-rp-act="copy">${copied === x.id ? 'Copié ✓' : 'Copier'}</button><button type="button" class="rp-link" data-rp-act="edit">Modifier</button><button type="button" class="rp-link" data-rp-act="dup">Dupliquer</button><button type="button" class="rp-link" data-rp-act="del">Supprimer</button></div></article>`; }).join('')
      : `<p class="sales-hint">${filter.favourites ? 'Aucun favori ici : clique sur ☆ dans un modèle.' : 'Aucun modèle ne correspond.'}</p>`)
      + (removed.length ? `<p class="rp-removed"><button type="button" class="rp-link" data-rp-act="restore">Remettre ${plural(removed.length, 'modèle supprimé', 'modèles supprimés')}</button></p>` : ''));
  }
  // Aperçus seulement : les boutons et le focus restent en place.
  function refreshPreviews() {
    const { values } = R.contextValues(fields());
    for (const el of root.querySelectorAll('.rp-tpl')) {
      const tpl = tpls.find((x) => x.id === el.dataset.rpId);
      if (!tpl) continue;
      setHtml($('.rp-text', el), previewHtml(tpl, values));
      const m = tplMessage(tpl, values), p = $('.rp-tpl-msg', el);
      if (p.textContent !== m) p.textContent = m;
      el.classList.toggle('is-blocked', !!(m && blocked && blocked.id === tpl.id));
    }
    $('#rp-list').rpHtml = null; // le contenu a bougé : le prochain rendu complet doit repartir de zéro
  }

  async function writeClipboard(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) { /* refusé : ancienne méthode */ }
    const back = document.activeElement, area = document.createElement('textarea');
    area.value = text; area.setAttribute('aria-hidden', 'true'); area.className = 'rp-offscreen';
    document.body.appendChild(area); area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    area.remove();
    if (back && back.focus) back.focus({ preventScroll: true });
    return ok;
  }
  let copyTimer = 0;
  async function copy(id) {
    const tpl = tpls.find((x) => x.id === id), { values } = R.contextValues(fields()), f = R.fill(tpl.text, values);
    if (!f.ok) {
      blocked = { id, missing: f.missing }; copied = null;
      refreshContext();
      if (f.missing.length) { const el = input(f.missing[0]); el.focus(); el.select(); }
      return;
    }
    blocked = null; refreshContext();
    if (!(await writeClipboard(f.text))) { $('#rp-manual-text').value = f.text; $('#rp-manual').showModal(); $('#rp-manual-text').select(); return; }
    copied = id;
    const mark = () => root.querySelectorAll('.rp-copy').forEach((b) => { const on = b.closest('[data-rp-id]').dataset.rpId === copied; b.textContent = on ? 'Copié ✓' : 'Copier'; b.classList.toggle('is-done', on); });
    mark();
    clearTimeout(copyTimer); copyTimer = setTimeout(() => { copied = null; mark(); }, 2500);
  }

  // ---------------------------------------------------------------- fenêtres
  function openDialog(dlg) { dlg.rpDirty = false; showErrors(dlg, {}); $('.rp-err[role="alert"]', dlg).hidden = true; dlg.showModal(); }
  function showErrors(dlg, errors) {
    for (const box of dlg.querySelectorAll('[data-f]')) fieldError(box, errors[box.dataset.f] || '');
    $('[aria-invalid]', dlg)?.focus();
  }
  function fail(dlg) { const p = $('.rp-err[role="alert"]', dlg); p.textContent = $('#rp-note').textContent || 'Non enregistré.'; p.hidden = false; }
  const leave = (dlg) => !dlg.rpDirty || confirm('Fermer sans enregistrer ce que tu as écrit ?');
  for (const dlg of [editor, offerDlg]) {
    dlg.addEventListener('input', (e) => { dlg.rpDirty = true; const box = e.target.closest('[data-f]'); if (box) fieldError(box, ''); }); // l'erreur part dès qu'on corrige
    dlg.addEventListener('cancel', (e) => { if (e.target === dlg && !leave(dlg)) e.preventDefault(); });
    $('[data-rp-close]', dlg).onclick = () => { if (leave(dlg)) dlg.close(); };
  }

  let editing = null;
  function openEditor(tpl, id = null) {
    editing = id;
    const f = $('form', editor).elements;
    $('#rp-editor-title').textContent = id ? 'Modifier le modèle' : 'Nouveau modèle';
    f.label.value = tpl.label; f.text.value = tpl.text; f.situation.value = tpl.situation; f.platform.value = tpl.platform;
    $('#rp-e-reset').hidden = !(id && tpl.edited);
    openDialog(editor);
    f[tpl.label && id ? 'text' : 'label'].focus();
  }
  $('form', editor).addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target.elements, raw = { label: f.label.value, text: f.text.value, situation: f.situation.value, platform: f.platform.value }, errors = R.templateErrors(raw);
    showErrors(editor, errors);
    if (Object.keys(errors).length) return;
    const id = editing, newId = 'c-' + uid();
    if (await save(STATE, (s) => R.saveTemplate(s, id, raw, newId))) editor.close(); else fail(editor);
  });
  $('#rp-e-reset').onclick = async () => {
    if (!confirm('Remettre le texte d’origine ? Tes changements sur ce modèle seront perdus.')) return;
    const id = editing;
    if (await save(STATE, (s) => R.resetTemplate(s, id))) editor.close(); else fail(editor);
  };
  $('.rp-vars', editor).addEventListener('click', (e) => {
    const b = e.target.closest('[data-rp-var]');
    if (!b) return;
    const a = $('#rp-e-text');
    a.focus(); a.setRangeText('{' + b.dataset.rpVar + '}', a.selectionStart, a.selectionEnd, 'end');
    editor.rpDirty = true;
  });

  let offerEdit = null, offerItem = null;
  const offerForm = $('form', offerDlg).elements;
  function offerLink() {
    $('#rp-o-link').textContent = offerItem ? 'Liée à ton annonce Vinted.' : 'Non liée à une annonce : choisis un titre proposé pour la lier.';
    $('#rp-o-agreed-row').hidden = offerForm.status.value !== 'accepted';
  }
  function openOffer(o, old = null) {
    offerEdit = old; offerItem = o.itemId || null;
    $('#rp-offer-title').textContent = old ? 'Modifier l’offre' : 'Noter une offre';
    for (const k of ['title', 'date', 'platform', 'status', 'pseudo', 'note']) offerForm[k].value = o[k] || '';
    for (const k of ['amount', 'price', 'counter', 'agreed']) offerForm[k].value = fr(o[k] ?? null);
    offerForm.date.max = today();
    $('#rp-o-items').innerHTML = '';
    offerLink(); openDialog(offerDlg);
    offerForm[o.title ? (o.amount == null ? 'amount' : 'status') : 'title'].focus();
  }
  const blankOffer = () => ({ title: '', date: today(), platform, status: 'received' });
  offerForm.title.addEventListener('input', () => {
    const v = offerForm.title.value.trim(), { list } = R.searchItems(items, v);
    $('#rp-o-items').innerHTML = list.map((it) => `<option value="${esc(it.title)}">${esc(it.price == null ? '' : R.euro(it.price))}</option>`).join('');
    // Lien seulement si le titre est exactement celui d'une seule annonce.
    const same = v ? items.filter((it) => it.status !== 'draft' && String(it.title).trim() === v) : [];
    offerItem = same.length === 1 ? String(same[0].id) : null;
    if (offerItem && !offerForm.price.value) offerForm.price.value = fr(R.money((offerForm.platform.value === 'lbc' ? lbcPrice(same[0]) : null) ?? (offerForm.platform.value === 'lbc' ? null : same[0].price)));
    offerLink();
  });
  offerForm.status.addEventListener('change', () => {
    offerLink();
    const f = offerForm;
    if (f.status.value === 'accepted' && !f.agreed.value && !f.counter.value.trim()) f.agreed.value = f.amount.value;
  });
  $('form', offerDlg).addEventListener('submit', async (e) => {
    e.preventDefault();
    const raw = Object.fromEntries(['title', 'amount', 'price', 'counter', 'agreed', 'date', 'platform', 'status', 'pseudo', 'note'].map((k) => [k, offerForm[k].value]));
    const { errors, value } = R.readOffer({ ...raw, itemId: offerItem }, today());
    showErrors(offerDlg, errors);
    if (!value) return;
    const base = offerEdit ? { id: offerEdit.id, at: offerEdit.at } : { id: 'o-' + uid(), at: Date.now() };
    if (await save(OFFERS, (list) => R.putOffer(list, { ...base, ...value }))) { $('#rp-journal-msg').textContent = 'Offre enregistrée.'; offerDlg.close(); } else fail(offerDlg);
  });

  // ---------------------------------------------------------------- journal
  const shownOffers = () => R.filterOffers(offers, { q: input('oq').value, status: input('ostatus').value, platform: input('oplatform').value });
  const average = (v, n) => (v == null ? 'Inconnue' : (v < 0 ? '+' : '−') + pct(v)) + ` <small>(${plural(n, 'cas', 'cas')})</small>`;
  function renderJournal() {
    const s = R.offerStats(offers, resolve), list = shownOffers();
    setHtml($('#rp-stats'), !s.count ? '' : `<div class="sales-summary"><div class="sales-stat"><b>${s.count}</b><span>Offres notées</span></div><div class="sales-stat"><b>${s.accepted}</b><span>Acceptées</span></div>
      <div class="sales-stat"><b>${average(s.asked, s.askedCount)}</b><span>Remise moyenne demandée</span></div><div class="sales-stat"><b>${average(s.agreed, s.agreedCount)}</b><span>Remise moyenne acceptée</span></div></div>
      <p class="rp-hint">Moyennes calculées sur tout ton journal, seulement avec les offres dont le prix affiché est noté.${s.askedCount && s.askedCount < 5 ? ' Moins de 5 cas : à prendre avec prudence.' : ''}</p>
      <div class="rp-table"><table><thead><tr><th scope="col">Article</th><th scope="col">Offres</th><th scope="col">Meilleure offre</th><th scope="col">Remise demandée</th><th scope="col">Remise acceptée</th></tr></thead><tbody>
      ${(allItems ? s.items : s.items.slice(0, 5)).map((g) => `<tr><th scope="row">${esc(g.title)}</th><td>${g.count}</td><td>${R.euro(g.best)}</td><td>${average(g.asked, g.askedCount)}</td><td>${g.accepted ? average(g.agreed, g.agreedCount) : '—'}</td></tr>`).join('')}</tbody></table></div>
      ${s.items.length > 5 ? `<button type="button" class="rp-link" data-rp-act="items">${allItems ? 'Voir moins' : `Voir les ${s.items.length} articles`}</button>` : ''}`);
    setHtml($('#rp-offers'), list.length ? list.slice(0, limit).map((o) => { const d = R.discount(o.price, o.amount); return `<article class="rp-offer" data-rp-id="${esc(o.id)}">
      <div class="rp-offer-main"><b>${esc(o.title)}</b><span class="rp-hint">${day(o.date)} · ${R.PLATFORMS[o.platform]}${o.pseudo ? ' · ' + esc(o.pseudo) : ''}</span>${o.note ? `<span class="rp-hint">${esc(o.note)}</span>` : ''}</div>
      <div class="rp-offer-sum"><b>${R.euro(o.amount)}</b><span class="rp-hint">${o.price == null ? 'Prix affiché inconnu' : `sur ${R.euro(o.price)} (${d < 0 ? '+' : '−'}${pct(d)})`}</span>${o.counter != null ? `<span class="rp-hint">Contre-offre : ${R.euro(o.counter)}</span>` : ''}${o.status === 'accepted' ? `<span class="rp-hint">${o.agreed == null ? 'Prix conclu inconnu' : 'Conclu à ' + R.euro(o.agreed)}</span>` : ''}</div>
      <div class="rp-row"><select data-rp-act="status" aria-label="Statut de l’offre : ${esc(o.title)}">${options(Object.entries(R.STATUSES), o.status)}</select><button type="button" class="rp-link" data-rp-act="offer-edit">Modifier</button><button type="button" class="rp-link" data-rp-act="offer-del">Supprimer</button></div></article>`; }).join('')
      + (list.length > limit ? `<button type="button" class="btn" data-rp-act="more">Voir plus (${list.length - limit})</button>` : '')
      : `<p class="sales-hint">${offers.length ? 'Aucune offre ne correspond à ces filtres.' : 'Aucune offre notée. Ajoute la première quand un acheteur te propose un prix.'}</p>`);
  }
  function exportCsv() {
    const list = shownOffers();
    if (!list.length) { $('#rp-journal-msg').textContent = 'Aucune offre à exporter avec ces filtres.'; return; }
    const url = URL.createObjectURL(new Blob([R.toCsv(list)], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
    a.href = url; a.download = 'veloria-offres-' + today() + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $('#rp-journal-msg').textContent = `${plural(list.length, 'offre exportée', 'offres exportées')}.`;
  }

  function renderSettings() {
    if (settingsDirty) return;
    const f = $('#rp-settings-form').elements, s = settings();
    f.step.value = s.step; f.maxDiscount.value = s.maxDiscount; f.minMargin.value = s.minMargin; f.delay.value = s.delay;
  }

  // ---------------------------------------------------------------- événements
  root.addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-rp-pick]');
    if (pick) {
      linked = byId.get(pick.dataset.rpPick) || null; blocked = null;
      touched.delete('article'); touched.delete('prix');
      input('search').value = ''; renderResults(); syncContext(); input('offre').focus();
      return;
    }
    const b = e.target.closest('button[data-rp-act]');
    if (!b) return;
    const id = b.closest('[data-rp-id]')?.dataset.rpId, act = b.dataset.rpAct, tpl = tpls.find((x) => x.id === id), offer = offers.find((x) => x.id === id);
    if (act === 'unlink') { clearContext(); input('search').focus(); }
    else if (act === 'suggest') { touched.delete('contre'); refreshContext(); }
    else if (act === 'log') {
      const v = fields();
      openOffer({ ...blankOffer(), itemId: linked ? String(linked.id) : null, title: linked ? linked.title : v.article.trim(), price: R.money(v.prix), amount: R.money(v.offre), counter: touched.has('contre') ? R.money(v.contre) : null });
    } else if (act === 'restore') await save(STATE, R.restoreRemoved);
    else if (act === 'items') { allItems = !allItems; renderJournal(); }
    else if (act === 'more') { limit += PAGE * 2; renderJournal(); }
    else if (tpl && act === 'copy') await copy(id);
    else if (tpl && act === 'fav') await save(STATE, (s) => R.toggleFavourite(s, id));
    else if (tpl && act === 'edit') openEditor(tpl, id);
    else if (tpl && act === 'dup') openEditor({ ...tpl, label: ('Copie de ' + tpl.label).slice(0, R.LIMITS.label) });
    else if (tpl && act === 'del') { if (confirm(tpl.builtin ? `Supprimer « ${tpl.label} » ? Tu pourras le remettre en bas de la liste.` : `Supprimer « ${tpl.label} » ? Ce modèle est à toi : il sera perdu.`)) await save(STATE, (s) => R.removeTemplate(s, id)); }
    else if (offer && act === 'offer-edit') openOffer(offer, offer);
    else if (offer && act === 'offer-del') { if (confirm('Supprimer cette offre du journal ?')) await save(OFFERS, (l) => R.removeOffer(l, id)); }
  });
  root.addEventListener('change', async (e) => {
    const el = e.target;
    if (el.name === 'rp-platform') { platform = el.value; blocked = null; syncContext(); renderTemplates(); }
    else if (el.id === 'rp-situation') renderTemplates();
    else if (el.id === 'rp-ostatus' || el.id === 'rp-oplatform') { limit = PAGE; renderJournal(); }
    else if (el.dataset.rpAct === 'status') {
      const id = el.closest('[data-rp-id]').dataset.rpId, status = el.value;
      if (await save(OFFERS, (l) => R.setStatus(l, id, status))) {
        const o = R.cleanOffers((await chrome.storage.local.get(OFFERS))[OFFERS]).value.find((x) => x.id === id);
        $('#rp-journal-msg').textContent = o && o.status === 'accepted' && o.agreed != null ? `Prix conclu noté à ${R.euro(o.agreed)}. Si c’est un autre montant, clique sur « Modifier ».` : 'Statut enregistré.';
      } else { $('#rp-offers').rpHtml = null; renderJournal(); }
    }
  });
  let timer = 0;
  const later = (fn) => { clearTimeout(timer); timer = setTimeout(fn, 150); };
  root.addEventListener('input', (e) => {
    const box = e.target.closest('[data-rp-field]');
    if (box) { touched.add(box.dataset.rpField); if (box.dataset.rpField === 'prix') $('#rp-prix-hint').hidden = true; refreshContext(); }
    else if (e.target.id === 'rp-search') later(renderResults);
    else if (e.target.id === 'rp-q') later(renderTemplates);
    else if (e.target.id === 'rp-oq') later(() => { limit = PAGE; renderJournal(); });
    else if (e.target.closest('#rp-settings-form')) { settingsDirty = true; $('#rp-settings-msg').textContent = ''; }
  });
  $('#rp-settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target.elements, next = { step: f.step.value, maxDiscount: f.maxDiscount.value, minMargin: f.minMargin.value, delay: f.delay.value };
    settingsDirty = false;
    if (await save(STATE, (s) => R.saveSettings(s, next))) $('#rp-settings-msg').textContent = 'Règles enregistrées.'; else settingsDirty = true;
  });
  $('#rp-fav').onclick = (e) => { const on = e.currentTarget.classList.toggle('on'); e.currentTarget.setAttribute('aria-pressed', String(on)); renderTemplates(); };
  $('#rp-clear').onclick = clearContext;
  $('#rp-new').onclick = () => openEditor({ label: '', text: '', situation: input('situation').value || 'other', platform: 'all' });
  $('#rp-go-journal').onclick = () => { $('#rp-journal').scrollIntoView(); $('#rp-journal').focus({ preventScroll: true }); };
  $('#rp-add').onclick = () => openOffer(blankOffer());
  $('#rp-export').onclick = exportCsv;
  root.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') { const ph = document.createElement('span'); ph.className = 'rp-ph'; e.target.replaceWith(ph); } }, true);

  document.addEventListener('vp:tab', (e) => { if (e.detail.tab === 'replies') load(); });
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && visible() && KEYS.some((k) => ch[k])) load(); });
})();
