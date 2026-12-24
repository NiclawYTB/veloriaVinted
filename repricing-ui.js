// Onglet Prix, « Prix à revoir » : relevé local des prix et liste de travail. Aucun prix n'est modifié sur Vinted.
(() => {
  const R = self.VPRepricing, P = self.VPLib;
  const root = document.getElementById('repricing-app');
  if (!root) return;
  const LOG = 'vp_price_log', STATE = 'vp_repricing', PAGE = 12;
  const KEYS = [LOG, STATE, 'vp_cache', 'vp_seen', 'vr_history', 'vr_drafts', 'vp_purchase_costs'];
  const $ = (s) => root.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const euro = (v) => P.money(v);
  const typedPrice = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace('.', ',')); // comme on l'écrit sur Vinted
  const day = (ms) => new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  const visible = () => document.body.dataset.tab === 'pricing';

  let data = {}, view = null, note = '', settingsNote = '', drawn = '';
  let limits = { due: PAGE, blocked: PAGE, aside: PAGE };
  let draft = null, errors = {};    // règles en cours de saisie, pas encore enregistrées
  const floors = new Map();         // planchers refusés ou en cours de saisie : id → { text, error }
  let drawing = false;              // remplacer un champ actif lui fait émettre change / focusout : à ignorer
  let pressed = false, waiting = false; // pas de redessin entre l'appui et le relâchement : le clic serait perdu

  // ---------------------------------------------------------------- enregistrement : une écriture à la fois, relire avant d'écrire
  let queue = Promise.resolve();
  const later = (work) => (queue = queue.then(work).then(() => true).catch((e) => { note = 'Non enregistré : ' + ((e && e.message) || e); render(); return false; }));
  const saveState = (fn) => later(async () => chrome.storage.local.set({ [STATE]: fn((await chrome.storage.local.get(STATE))[STATE]) }));
  // Relevé des prix : à l'ouverture et à chaque lecture, quel que soit l'onglet affiché. Rejouer la même lecture n'écrit rien.
  const sync = () => later(async () => {
    const d = await chrome.storage.local.get([LOG, STATE, 'vp_cache', 'vr_drafts']);
    const rec = R.record({ log: d[LOG], state: d[STATE], cache: d.vp_cache, drafts: d.vr_drafts }), out = {};
    // Clé d'une forme illisible : jamais réécrite, render() le signale.
    if (!rec.unreadable.log && JSON.stringify(d[LOG] ?? {}) !== JSON.stringify(rec.log)) out[LOG] = rec.log;
    if (!rec.unreadable.state && JSON.stringify((d[STATE] && d[STATE].items) ?? {}) !== JSON.stringify(rec.state.items)) out[STATE] = rec.state;
    if (Object.keys(out).length) await chrome.storage.local.set(out);
  });

  async function load() {
    data = await chrome.storage.local.get(KEYS);
    view = R.overview({ cache: data.vp_cache, seen: data.vp_seen, relists: data.vr_history, drafts: data.vr_drafts, costs: data.vp_purchase_costs, log: data[LOG], state: data[STATE] });
    if (visible()) render();
  }

  // ---------------------------------------------------------------- lignes
  function chartHtml(row) {
    const c = R.chart(row.points, data.vp_cache && data.vp_cache.at);
    if (!c) return '';
    const label = 'Prix observés : ' + c.dots.map((d) => `${euro(d.price)} le ${day(d.at)}`).join(', ');
    return `<svg class="rp-chart" viewBox="0 0 ${c.width} ${c.height}" width="${c.width}" height="${c.height}" role="img" aria-label="${esc(label)}"><title>${esc(label)}</title><path d="${c.path}"/>${c.dots.map((d) => `<circle cx="${d.x}" cy="${d.y}" r="3"/>`).join('')}</svg>`;
  }
  function pastHtml(row) {
    const h = row.past;
    if (!h) return '';
    if (h.points.length < 2) return `<p class="rp-past">Depuis le ${esc(day(h.first[0]))}, aucun changement de prix observé.</p>`;
    const drops = h.drops ? `${h.drops} baisse${h.drops > 1 ? 's' : ''} observée${h.drops > 1 ? 's' : ''}` : 'Aucune baisse observée';
    const shown = h.points.slice(-4).map((p) => euro(p[1]));
    return `<div class="rp-past">${chartHtml(row)}<span>${drops} : ${h.points.length > 4 ? '… → ' : ''}${esc(shown.join(' → '))}<br>Premier prix observé : ${esc(euro(h.first[1]))} le ${esc(day(h.first[0]))}</span></div>`;
  }
  const thumb = (it) => (it.thumb ? `<img src="${esc(it.thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="rp-ph"></span>');
  const title = (it) => `<a class="rp-title" href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title || 'Annonce ' + it.id)}</a>`;
  const editUrl = (it) => { const o = data.vp_cache && data.vp_cache.origin; return (o || new URL(it.url).origin) + '/items/' + encodeURIComponent(it.id) + '/edit'; };

  function rowHtml(row) {
    const { item: it, proposal: p, id } = row, typed = floors.get(id), err = typed && typed.error;
    const price = p.price != null
      ? `<p class="rp-price"><span>${esc(euro(it.price))}</span> <span aria-hidden="true">→</span><span class="rp-sr"> prix proposé : </span> <b>${esc(euro(p.price))}</b> <small>−${String(p.percent).replace('.', ',')} %</small></p>`
      : `<p class="rp-price"><b>${esc(euro(it.price))}</b></p>`;
    const from = p.floorFrom === 'manual' ? 'le plancher que tu as fixé' : 'ton prix d’achat plus ta marge minimale';
    const notes = [];
    if (p.blocked === 'floor') notes.push(['stop', it.price < p.floor - 0.005 ? `Déjà sous ton plancher de ${euro(p.floor)} (${from}).` : `Déjà à ton plancher de ${euro(p.floor)} (${from}) : pas de baisse proposée.`]);
    if (p.blocked === 'min') notes.push(['stop', 'Veloria ne propose jamais moins de 1 €.']);
    if (p.limited) notes.push(['info', `Baisse limitée par ton plancher de ${euro(p.floor)} (${from}).`]);
    if (p.costUnknown) notes.push(['warn', p.floorFrom === 'manual' ? 'Prix d’achat inconnu : seul ton plancher est respecté.' : 'Prix d’achat inconnu : ce prix peut te faire vendre à perte. Note-le dans Annonces → Gestion, ou fixe un plancher ici.']);
    if (row.badEntry) notes.push(['warn', 'Une partie des réglages de cette annonce est illisible (gardée telle quelle) : vérifie son plancher.']);
    if (row.badLog) notes.push(['info', 'Une partie de l’historique des prix de cette annonce est illisible : gardée telle quelle, elle n’est pas comptée ici.']);
    const value = typed ? typed.text : row.entry.floor != null ? typedPrice(row.entry.floor) : '';
    return `<article class="rp-row${row.urgent && !p.blocked ? ' is-late' : ''}" data-rp-id="${esc(id)}">${thumb(it)}
      <div class="rp-main">${title(it)}${price}
        <p class="rp-reason">${esc(row.reason)}</p>${row.advice ? `<p class="rp-advice">${esc(row.advice)}</p>` : ''}
        ${notes.map(([k, t]) => `<p class="rp-note is-${k}">${k === 'warn' ? '⚠️ ' : ''}${esc(t)}</p>`).join('')}
        ${pastHtml(row)}
        <label class="rp-floor">Ne pas descendre sous (€) <input data-rp-floor="${esc(id)}" inputmode="decimal" autocomplete="off" placeholder="Facultatif" value="${esc(value)}"${err ? ` aria-invalid="true" aria-describedby="rp-floor-err-${esc(id)}"` : ''}></label>
        ${err ? `<p class="rp-err" id="rp-floor-err-${esc(id)}" role="alert">${esc(err)}</p>` : ''}</div>
      <div class="rp-acts">${it.canEdit !== false ? `<a class="btn primary" href="${esc(editUrl(it))}" target="_blank" rel="noopener">Modifier sur Vinted ↗</a>` : ''}
        ${p.price != null ? '<button type="button" class="btn" data-rp-act="copy">Copier le prix</button>' : ''}
        <button type="button" class="btn" data-rp-act="keep">Laisser ce prix</button>
        <div class="rp-later" role="group" aria-label="Revoir plus tard"><span>Plus tard</span>${[7, 14, 30].map((n) => `<button type="button" class="btn" data-rp-act="later" data-days="${n}" aria-label="Revoir dans ${n} jours" title="Revoir dans ${n} jours">${n} j</button>`).join('')}</div></div></article>`;
  }
  const asideHtml = (row) => `<article class="rp-row rp-small" data-rp-id="${esc(row.id)}">${thumb(row.item)}<div class="rp-main">${title(row.item)}
      <p class="rp-reason">${row.aside === 'keep' ? `Prix laissé à ${esc(euro(row.item.price))}. Elle reviendra si tu changes ce prix.` : `À revoir à partir du ${esc(day(row.until))} (prix : ${esc(euro(row.item.price))})`}</p></div>
      <div class="rp-acts"><button type="button" class="btn" data-rp-act="back">Remettre dans la liste</button></div></article>`;
  const list = (key, html) => view[key].slice(0, limits[key]).map(html).join('') + (view[key].length > limits[key] ? `<button type="button" class="btn rp-more" data-rp-more="${key}">Voir plus (${view[key].length - limits[key]})</button>` : '');

  // ---------------------------------------------------------------- règles
  const text = (v) => String(v).replace('.', ',');
  function settingsHtml() {
    const s = { ...view.settings, ...draft }, euros = s.unit === 'euro', f = R.FIELDS[euros ? 'euro' : 'percent'], u = euros ? '€' : '%';
    const field = (name, label, help) => `<div class="rp-field"><label for="rp-${name}">${label}</label><input id="rp-${name}" name="${name}" inputmode="decimal" autocomplete="off" value="${esc(text(s[name]))}" aria-describedby="rp-${name}-help"${errors[name] ? ' aria-invalid="true"' : ''}>
      ${errors[name] ? `<p class="rp-err" role="alert">${esc(errors[name])}</p>` : ''}<p class="rp-help" id="rp-${name}-help">${help}</p></div>`;
    const select = (name, label, help, options) => `<div class="rp-field"><label for="rp-${name}">${label}</label><select id="rp-${name}" name="${name}" aria-describedby="rp-${name}-help">${options.map(([k, l]) => `<option value="${k}"${k === s[name] ? ' selected' : ''}>${l}</option>`).join('')}</select><p class="rp-help" id="rp-${name}-help">${help}</p></div>`;
    return `<form id="rp-settings-form" class="rp-settings" novalidate>
      ${field('days', 'Revoir après (jours)', 'Nombre de jours en ligne sans vente, ou depuis ton dernier changement de prix.')}
      ${select('unit', 'Baisse exprimée en', 'Un pourcentage s’adapte au prix, un montant en euros reste fixe.', [['percent', 'Pourcentage (%)'], ['euro', 'Euros (€)']])}
      ${field(f.drop, `Baisse normale (${u})`, 'Proposée dans le cas général.')}
      ${field(f.small, `Petite baisse (${u})`, 'Proposée quand l’annonce plaît (beaucoup de favoris) mais ne part pas.')}
      ${field(f.big, `Baisse plus franche (${u})`, 'Proposée sans aucun favori et avec peu de vues.')}
      ${field('favHigh', 'Beaucoup de favoris : à partir de', 'Au-dessus, le prix est presque bon : petite baisse.')}
      ${field('viewsLow', 'Peu de vues : jusqu’à', 'En dessous et sans favori, photo et titre sont aussi à revoir.')}
      ${select('rounding', 'Arrondi', 'Termine le prix au plus proche, sans passer sous le plancher. Ignoré s’il creuse trop la baisse.', [['none', 'Sans arrondi'], ['ninety', 'En ,90 (18,90 €)'], ['ninetynine', 'En ,99 (18,99 €)'], ['euro', 'À l’euro (19 €)']])}
      ${field('margin', 'Marge minimale (€)', 'Jamais de proposition sous ton prix d’achat plus cette somme.')}
      <div class="rp-settings-acts"><button class="btn primary" type="submit">Enregistrer</button><button class="btn" type="button" data-rp-defaults>Valeurs conseillées</button><span id="rp-settings-msg" class="sales-hint" role="status">${draft ? 'Pas encore enregistré.' : esc(settingsNote)}</span></div></form>`;
  }

  function render() {
    if (!view) return;
    if (pressed) { waiting = true; return; }
    const v = view, s = v.settings, cache = data.vp_cache || {}, some = v.due.length + v.blocked.length + v.aside.length;
    const open = (id) => ($('#' + id)?.open ? ' open' : '');
    const cut = s.unit === 'euro' ? euro(s.dropEur) : text(s.dropPct) + ' %';
    const empty = !(cache.items || []).length ? 'Clique sur « Actualiser » en haut à droite pour lire tes annonces Vinted.'
      : some ? 'Rien d’autre à revoir pour l’instant.' : `Rien à revoir : aucun prix n’attend depuis ${s.days} jour${s.days > 1 ? 's' : ''}.`;
    // Règles et planchers illisibles : ni liste ni formulaire, pour ne rien proposer sous un plancher ni rien écraser.
    const broken = `<div class="sales-head"><h2>Prix à revoir</h2></div><p class="rp-status" role="status">${esc(note)}</p>
      <p class="rp-broken" role="alert"><b>Tes règles et tes planchers sont illisibles.</b> Ils sont laissés tels quels et aucun prix n’est proposé : Veloria pourrait passer sous un plancher que tu avais fixé. Pour repartir : Outils → « Restaurer une sauvegarde… ».</p>`;
    const html = v.unreadable.state ? broken : `<div class="sales-head"><h2>Prix à revoir${v.due.length ? ` <span class="rp-count">${v.due.length}</span>` : ''}</h2><span class="sales-hint">Veloria propose, tu changes le prix toi-même sur Vinted. Clique ensuite sur « Actualiser » : l’annonce sort de la liste.</span></div>
      <p id="rp-status" class="rp-status" role="status" tabindex="-1">${esc(note)}</p>
      ${v.unreadable.log ? '<p class="rp-broken" role="alert"><b>Ton historique des prix est illisible.</b> Il est laissé tel quel et aucun nouveau prix n’est noté. Les jours affichés ne tiennent pas compte de tes derniers changements de prix. Pour repartir : Outils → « Restaurer une sauvegarde… ».</p>' : ''}
      ${cache.partial ? '<p class="sales-hint">Ta dernière lecture est incomplète : la liste peut manquer des annonces.</p>' : ''}
      <div class="rp-list" id="rp-due">${v.due.length ? list('due', rowHtml) : `<p class="muted">${esc(empty)}</p>`}</div>
      ${v.undated ? `<p class="sales-hint">${v.undated} annonce${v.undated > 1 ? 's' : ''} sans date connue, laissée${v.undated > 1 ? 's' : ''} de côté : une lecture complète suffit pour commencer à compter.</p>` : ''}
      ${v.blocked.length ? `<details id="rp-blocked" class="rp-block"${open('rp-blocked')}><summary>Déjà au plancher <span class="muted">(${v.blocked.length})</span></summary><p class="sales-hint">Le prix ne peut plus baisser selon tes règles. Revois plutôt la photo, le titre, ou republie l’annonce.</p><div class="rp-list">${list('blocked', rowHtml)}</div></details>` : ''}
      ${v.aside.length ? `<details id="rp-aside" class="rp-block"${open('rp-aside')}><summary>Mises de côté <span class="muted">(${v.aside.length})</span></summary><div class="rp-list">${list('aside', asideHtml)}</div></details>` : ''}
      <details id="rp-settings" class="rp-block"${open('rp-settings')}><summary>Mes règles <span class="muted">· après ${s.days} jour${s.days > 1 ? 's' : ''}, baisse de ${esc(cut)}, marge de ${esc(euro(s.margin))}</span></summary>${settingsHtml()}</details>`;
    if (html === drawn) return;
    // Le champ actif garde le clavier et la position du curseur.
    const el = root.contains(document.activeElement) ? document.activeElement : null, row = el && el.closest('[data-rp-id]');
    const key = !el ? null : el.id ? '#' + el.id : el.dataset.rpFloor ? `[data-rp-floor="${el.dataset.rpFloor}"]` : row && el.dataset.rpAct ? `[data-rp-id="${row.dataset.rpId}"] [data-rp-act="${el.dataset.rpAct}"]${el.dataset.days ? `[data-days="${el.dataset.days}"]` : ''}` : null;
    const caret = el && el.matches('input') ? [el.selectionStart, el.selectionEnd] : null;
    drawing = true;
    root.innerHTML = drawn = html;
    drawing = false;
    if (!el) return;
    const next = (key && $(key)) || $('#rp-status'); // ligne partie : le clavier reste dans la rubrique
    next.focus({ preventScroll: true });
    if (caret && next.matches('input')) next.setSelectionRange(...caret);
  }
  // Modifications faites hors de render() (saisie) : la page ne correspond plus au dernier dessin.
  const redraw = () => { drawn = ''; render(); };

  // ---------------------------------------------------------------- événements
  root.addEventListener('pointerdown', () => { pressed = true; });
  for (const type of ['pointerup', 'pointercancel', 'dragend', 'blur']) window.addEventListener(type, () => { pressed = false; if (waiting) { waiting = false; setTimeout(redraw); } });

  const find = (id) => [...view.due, ...view.blocked, ...view.aside].find((r) => r.id === id);
  root.addEventListener('click', async (e) => {
    const more = e.target.closest('[data-rp-more]');
    if (more) { limits = { ...limits, [more.dataset.rpMore]: limits[more.dataset.rpMore] + PAGE * 2 }; render(); return; }
    if (e.target.closest('[data-rp-defaults]')) { draft = { ...R.DEFAULTS }; errors = {}; redraw(); return; }
    const b = e.target.closest('[data-rp-act]');
    if (!b) return;
    const row = find(b.closest('[data-rp-id]').dataset.rpId);
    if (!row) return;
    const act = b.dataset.rpAct, name = `« ${row.item.title || row.id} »`, price = row.item.price;
    if (act === 'copy') {
      const value = typedPrice(row.proposal.price);
      try { await navigator.clipboard.writeText(value); b.textContent = 'Copié ✓'; setTimeout(() => { if (b.isConnected) b.textContent = 'Copier le prix'; }, 1500); }
      catch (_) { note = `Copie impossible : note le prix ${value} €.`; render(); }
      return;
    }
    if (act === 'later') { const days = Number(b.dataset.days); note = `${name} : à revoir dans ${days} jours.`; await saveState((st) => R.patchItem(st, row.id, { keep: null, later: { until: Date.now() + days * R.DAY, price } })); }
    if (act === 'keep') { note = `${name} : prix laissé à ${euro(price)}. Tu la retrouves dans « Mises de côté ».`; await saveState((st) => R.patchItem(st, row.id, { keep: price, later: null })); }
    if (act === 'back') { note = `${name} : de nouveau suivie par tes règles.`; await saveState((st) => R.patchItem(st, row.id, { keep: null, later: null })); }
  });

  const readForm = () => Object.fromEntries([...$('#rp-settings-form').elements].filter((el) => el.name).map((el) => [el.name, el.value]));
  root.addEventListener('input', (e) => {
    if (e.target.dataset.rpFloor) { floors.set(e.target.dataset.rpFloor, { text: e.target.value }); return; }
    if (e.target.closest('#rp-settings-form')) { draft = { ...draft, ...readForm() }; $('#rp-settings-msg').textContent = 'Pas encore enregistré.'; }
  });
  root.addEventListener('change', (e) => { if (!drawing && e.target.name === 'unit') { errors = {}; redraw(); } });
  // Plancher enregistré en quittant le champ ou avec Entrée. Pas « change » : il ne part plus si la ligne a été redessinée pendant la saisie.
  async function saveFloor(id) {
    const typed = floors.get(id);
    if (!typed || typed.error) return;
    const raw = typed.text.trim(), value = raw ? R.money(raw) : null;
    if (raw && !(value > 0)) { floors.set(id, { ...typed, error: 'Prix illisible : écris par exemple 12, 12,50 ou 1 200.' }); redraw(); return; }
    if (!(await saveState((st) => R.patchItem(st, id, { floor: value })))) return; // refusé : la saisie reste
    if (floors.get(id) === typed) floors.delete(id); // rien de nouveau tapé entre-temps
    await load(); redraw();
  }
  root.addEventListener('focusout', (e) => { if (!drawing && e.target.dataset.rpFloor) saveFloor(e.target.dataset.rpFloor); });
  root.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.rpFloor) saveFloor(e.target.dataset.rpFloor); });
  root.addEventListener('submit', async (e) => {
    e.preventDefault();
    const typed = readForm(), r = R.parseSettings(typed, view.settings);
    errors = r.errors;
    if (Object.keys(errors).length) { draft = { ...draft, ...typed }; redraw(); $('[aria-invalid="true"]')?.focus(); return; }
    if (!(await saveState((st) => R.saveSettings(st, r.value)))) return; // refusé : la saisie reste, le message est affiché
    draft = null; settingsNote = 'Règles enregistrées.'; limits = { due: PAGE, blocked: PAGE, aside: PAGE };
    await load(); redraw();
  });
  document.addEventListener('error', (e) => { if (e.target.tagName !== 'IMG' || !root.contains(e.target)) return; const ph = document.createElement('span'); ph.className = 'rp-ph'; e.target.replaceWith(ph); }, true);

  document.addEventListener('vp:tab', (e) => { if (e.detail.tab === 'pricing') { note = settingsNote = ''; load(); } });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    if (ch.vp_cache || ch.vr_drafts) sync();
    if (visible() && KEYS.some((k) => ch[k])) load();
  });
  sync();
})();
