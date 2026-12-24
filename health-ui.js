// Fenêtre « Diagnostic » (menu Outils) : état, stockage, qualité des données, rapport à copier.
// Lecture seule, sauf deux gestes demandés : ignorer un problème, et vider les couvertures studio inutiles.
(() => {
  const H = self.VPHealth, Store = self.VPHealthStore, B = self.VPBackup;
  const dlg = document.getElementById('health'), body = document.getElementById('health-body');
  if (!dlg || !body) return;
  const local = chrome.storage.local;
  const KEYS = ['vp_health', 'vp_cache', 'vp_purchase_costs', 'vp_stock_records', 'vp_listing_tags', 'vp_sales', 'vr_drafts', 'vr_history', 'vr_refusals', 'vr_queue'];
  const $ = (s) => body.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const when = (ms) => new Date(ms).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  const version = () => { try { return chrome.runtime.getManifest().version; } catch (_) { return ''; } };
  let view = null;    // dernière photo calculée : { data, analysis, storage, covers }
  let preview = null; // couvertures montrées dans l'aperçu avant de vider
  let cleanNote = '', qualityNote = '', report = '';
  let run = 0, timer = null;

  // Date de la dernière sauvegarde complète : signalée par backup-ui.js.
  document.addEventListener('vp:backup-done', () => { const now = Date.now(); Store.update((h) => ({ ...h, backupAt: now })).catch(() => {}); });

  // ---------------------------------------------------------------- lecture
  async function readStorage() {
    let keys = null, all = null;
    if (typeof local.getKeys === 'function') keys = await local.getKeys().catch(() => null);
    if (!keys) { all = await local.get(null); keys = Object.keys(all); }
    const sizes = {};
    let estimated = false;
    try {
      if (typeof local.getBytesInUse !== 'function') throw new Error('absent');
      await Promise.all(keys.map(async (k) => { sizes[k] = await local.getBytesInUse(k); }));
    } catch (_) { // repli : même calcul, fait ici
      estimated = true;
      all = all || await local.get(null);
      for (const k of keys) sizes[k] = H.byteSize(k, all[k]);
    }
    const coverKeys = keys.filter(H.isCoverKey);
    const values = coverKeys.length ? await local.get(coverKeys) : {};
    const covers = coverKeys.map((key) => ({ key, bytes: sizes[key], at: values[key] && values[key].at }));
    return { covers, storage: { ...H.storageRows(sizes, B && B.SECTIONS), estimated } };
  }

  async function snapshot() {
    const [data, st] = await Promise.all([local.get(KEYS), readStorage()]);
    const analysis = H.analyze({ cache: data.vp_cache, costs: data.vp_purchase_costs, stock: data.vp_stock_records, tags: data.vp_listing_tags, sales: data.vp_sales, drafts: data.vr_drafts, history: data.vr_history, today: today() });
    return { data, health: H.cleanHealth(data.vp_health), analysis, ...st, orphans: H.orphanCovers(st.covers, data.vr_queue, Date.now()) };
  }

  // ---------------------------------------------------------------- affichage
  const row = (label, value, note = '', cls = '') => `<div class="health-row${cls ? ' ' + cls : ''}"><dt>${label}</dt><dd>${value}${note ? `<span class="muted">${note}</span>` : ''}</dd></div>`;
  function stateHtml() {
    const now = Date.now(), r = view.analysis.reading, b = H.backupInfo(view.health.backupAt, now), ref = H.refusals(view.data.vr_refusals, now), lot = H.batch(view.data.vr_queue);
    const read = { none: 'Aucune lecture', empty: 'Complète, aucune annonce', partial: 'Incomplète', capped: 'Peut-être incomplète', complete: 'Complète' }[r.state];
    const readNote = r.state === 'none' ? 'Clique sur « Actualiser » en haut du panel.' : r.state === 'capped' ? 'Le panel s’arrête à 60 pages : les annonces suivantes ne sont pas lues.' : r.state === 'partial' ? 'La lecture s’est arrêtée en route : actualise avant de te fier aux chiffres.' : '';
    const days = b && (b.days ? 'il y a ' + plural(b.days, 'jour', 'jours') : 'il y a moins de 24 h');
    return `<h3>État</h3><dl class="health-list">
      ${row('Version', esc(version() || 'Inconnue'))}
      ${row('Navigateur', esc(H.browserName(navigator.userAgent)))}
      ${row('Dernière lecture Vinted', read + (r.at ? ' · ' + esc(when(r.at)) + ' · ' + plural(r.count, 'annonce', 'annonces') : ''), readNote, r.state === 'partial' || r.state === 'capped' ? 'is-warn' : '')}
      ${row('Dernière sauvegarde complète', b ? esc(when(b.at)) + ' · ' + days : 'Jamais vue sur cet appareil', b && b.old ? `Plus de ${H.BACKUP_DAYS} jours : pense à en refaire une, tes données ne sont que sur cet ordinateur.` : b ? '' : 'Sa date sera notée ici à chaque « Tout sauvegarder ».', b && b.old ? 'is-warn' : '')}
      ${row('Refus de Vinted (7 jours)', ref.count ? plural(ref.count, 'refus', 'refus') + ' · dernier le ' + esc(when(ref.last)) : 'Aucun', ref.count ? esc(ref.what.join(', ')) : '', ref.count ? 'is-warn' : '')}
      ${row('Lot de republication', lot ? (lot.state === 'paused' ? 'En pause' : 'En cours') + ' · ' + lot.done + '/' + plural(lot.total, 'brouillon', 'brouillons') : 'Aucun en cours')}
    </dl><button type="button" class="btn" data-health-act="backup">Tout sauvegarder maintenant</button>`;
  }

  function storageHtml() {
    const s = view.storage, max = s.rows.length ? s.rows[0].bytes : 1, n = view.orphans.length;
    const size = (list) => esc(H.formatBytes(list.reduce((sum, c) => sum + c.bytes, 0)));
    let clean;
    if (preview) {
      const list = preview.slice(0, 8).map((c) => `<li>${esc(titleOf(c.key))} <span class="muted">${c.at ? esc(when(c.at)) + ' · ' : ''}${esc(H.formatBytes(c.bytes))}</span></li>`).join('');
      clean = `<div class="health-clean"><p><b>${plural(preview.length, 'couverture studio IA sera effacée', 'couvertures studio IA seront effacées')} (${size(preview)}).</b> Aucun lot en cours n’en a besoin. Une nouvelle génération est payante : si tu veux garder l’image, annule. Rien d’autre n’est touché.</p>
        <ul>${list}${preview.length > 8 ? `<li class="muted">et ${preview.length - 8} de plus</li>` : ''}</ul>
        <div class="health-acts"><button type="button" class="btn" data-health-act="clean-cancel">Annuler</button><button type="button" class="btn danger" data-health-act="clean-go">Effacer définitivement</button></div></div>`;
    } else clean = `<div class="health-acts"><button type="button" class="btn" data-health-act="clean"${n ? '' : ' disabled'}>Vider ce qui ne sert plus…</button><span class="muted">${n ? plural(n, 'couverture studio IA inutile', 'couvertures studio IA inutiles') + ' · ' + size(view.orphans) : 'Rien à vider.'}</span></div>`;
    return `<h3>Stockage <span class="muted">${esc(H.formatBytes(s.total))}${s.estimated ? ' (estimation)' : ''}</span></h3>
      <ul class="health-sizes">${s.rows.map((x) => `<li><span>${esc(x.label)}</span><i style="--w:${Math.max(1, Math.round((x.bytes / max) * 100))}%"></i><b>${esc(H.formatBytes(x.bytes))}</b></li>`).join('')}</ul>
      ${clean}<p class="muted" role="status">${esc(cleanNote)}</p>`;
  }
  function titleOf(key) {
    const id = key.slice(10), c = view.data.vp_cache, it = c && Array.isArray(c.items) ? c.items.find((x) => x && String(x.id) === id) : null;
    return it && it.title ? it.title : 'Annonce n° ' + id;
  }

  function issueHtml(c, open) {
    const i = H.issue(c.key), more = c.count - c.examples.length;
    return `<li class="health-issue" data-health-issue="${c.key}"><b class="health-n">${c.count}</b><div><strong>${H.issueLabel(c.key, c.count)}</strong><p>${i.why}</p>
        <details${open.has(c.key) ? ' open' : ''}><summary>Voir lesquelles</summary><ul>${c.examples.map((x) => `<li>${esc(x)}</li>`).join('')}${more > 0 ? `<li class="muted">et ${more} de plus</li>` : ''}</ul></details></div>
      <div class="health-acts"><button type="button" class="btn" data-health-act="go">${i.button}</button><button type="button" class="link" data-health-act="ignore" aria-label="Ignorer ce problème : ${H.issueLabel(c.key, 2)}">Ignorer</button></div></li>`;
  }
  function qualityHtml() {
    const open = new Set([...body.querySelectorAll('[data-health-issue] details[open]')].map((d) => d.closest('[data-health-issue]').dataset.healthIssue));
    const ignored = view.health.ignored, all = view.analysis.checks;
    const shown = all.filter((c) => c.count && !ignored[c.key]), off = all.filter((c) => ignored[c.key]), waiting = all.filter((c) => c.count == null).length;
    return `<h3>Qualité des données</h3>
      ${qualityNote ? `<p class="msg" role="alert">${esc(qualityNote)}</p>` : ''}
      ${shown.length ? `<ul class="health-issues">${shown.map((c) => issueHtml(c, open)).join('')}</ul>` : `<p class="health-ok">✓ ${waiting ? 'Rien à signaler dans ce qui a pu être vérifié.' : off.some((c) => c.count) ? 'Rien à signaler, à part ce que tu ignores.' : 'Rien à signaler.'}</p>`}
      ${waiting ? `<p class="health-wait">${plural(waiting, 'contrôle attend', 'contrôles attendent')} une lecture complète de tes annonces : rien n’est conclu d’une lecture absente ou incomplète.</p>` : ''}
      ${off.length ? `<details class="health-ignored"${$('.health-ignored')?.open ? ' open' : ''}><summary>Problèmes ignorés (${off.length})</summary><ul>${off.map((c) => `<li data-health-issue="${c.key}"><span>${c.count == null ? 'Non vérifié : ' : c.count + ' '}${H.issueLabel(c.key, c.count == null ? 2 : c.count)}</span><button type="button" class="link" data-health-act="restore">Ne plus ignorer</button></li>`).join('')}</ul></details>` : ''}
      <p class="muted">Rien n’est corrigé ni supprimé tout seul.</p>`;
  }

  function reportHtml() {
    return `<h3>Rapport pour demander de l’aide</h3>
      <p class="muted">Version, tailles, nombres de problèmes et dernières erreurs. Sans titre, prix, numéro d’annonce, pseudo, lien ni note.</p>
      ${report ? `<pre id="health-report" tabindex="0" aria-label="Aperçu du rapport">${esc(report)}</pre>` : ''}
      <div class="health-acts">${report ? '<button type="button" class="btn primary" data-health-act="copy">Copier</button><button type="button" class="btn" data-health-act="download">Télécharger</button><button type="button" class="btn" data-health-act="report">Refaire</button>' : '<button type="button" class="btn primary" data-health-act="report">Voir le rapport</button>'}
      <span id="health-report-msg" class="muted" role="status"></span></div>`;
  }

  // Une partie à la fois : le rapport affiché, les volets ouverts, le défilement et le clavier restent en place.
  function draw(part, html) {
    const box = $(`[data-health-part="${part}"]`);
    if (box.drawn === html) return;
    const a = box.contains(document.activeElement) ? document.activeElement : null;
    const holder = a && a.closest('[data-health-issue]'), scroll = body.scrollTop;
    const focus = a && a.dataset.healthAct ? (holder ? `[data-health-issue="${holder.dataset.healthIssue}"] ` : '') + `[data-health-act="${a.dataset.healthAct}"]` : a && a.tagName === 'SUMMARY' && holder ? `[data-health-issue="${holder.dataset.healthIssue}"] summary` : null;
    box.innerHTML = html; box.drawn = html;
    if (a) ((focus && box.querySelector(focus)) || document.getElementById('health-close')).focus({ preventScroll: true });
    body.scrollTop = scroll;
  }
  function render() {
    draw('state', stateHtml()); draw('storage', storageHtml()); draw('quality', qualityHtml()); draw('report', reportHtml());
  }

  async function refresh() {
    const mine = ++run;
    try {
      const next = await snapshot();
      if (mine !== run || !dlg.open) return; // une lecture plus récente a pris la suite
      view = next;
      if (preview && !preview.length) preview = null;
      if (!$('[data-health-part]')) body.innerHTML = ['state', 'storage', 'quality', 'report'].map((p) => `<section data-health-part="${p}"></section>`).join('');
      render();
    } catch (e) {
      if (mine === run) body.innerHTML = `<p class="msg" role="alert">Diagnostic impossible : ${esc((e && e.message) || e)}. Recharge le panel (F5) et réessaie.</p>`;
    }
  }

  document.getElementById('health-open').addEventListener('click', () => {
    const menu = document.getElementById('tools-menu'); if (menu) menu.open = false;
    preview = null; cleanNote = qualityNote = report = '';
    body.innerHTML = '<p class="muted">Lecture…</p>';
    dlg.showModal();
    refresh();
  });
  document.getElementById('health-close').addEventListener('click', () => dlg.close());

  // ---------------------------------------------------------------- gestes
  async function clean() {
    const shown = preview.map((c) => c.key);
    preview = null;
    try {
      // Relu au moment du clic : un lot lancé entre-temps garde ses couvertures.
      const [{ covers }, q] = await Promise.all([readStorage(), local.get('vr_queue')]);
      const keys = H.removable(shown, H.orphanCovers(covers, q.vr_queue, Date.now()));
      if (keys.length) await local.remove(keys);
      cleanNote = keys.length ? plural(keys.length, 'couverture effacée.', 'couvertures effacées.') + (keys.length < shown.length ? ' Les autres servent de nouveau ou ont déjà disparu.' : '') : 'Rien n’a été effacé : ces couvertures servent de nouveau ou ont déjà disparu.';
    } catch (e) { cleanNote = 'Non effacé : ' + ((e && e.message) || e); }
    await refresh();
  }
  async function makeReport() {
    const all = await local.get(null), stored = {};
    // Tes données servent seulement à savoir quels mots masquer dans les erreurs.
    for (const k of Object.keys(all)) if (k !== 'vp_health' && !H.isCoverKey(k)) stored[k] = all[k];
    const now = Date.now();
    report = H.buildReport({ version: version(), ua: navigator.userAgent, now, health: all.vp_health, analysis: view.analysis, storage: view.storage, refused: H.refusals(all.vr_refusals, now), lot: H.batch(all.vr_queue), stored });
  }
  async function ignore(key, on) {
    qualityNote = '';
    try { await Store.update((h) => H.setIgnored(h, key, on, Date.now())); }
    catch (e) { qualityNote = 'Choix non enregistré : ' + ((e && e.message) || e); }
    await refresh();
  }
  body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-health-act]');
    if (!b || !view) return;
    const act = b.dataset.healthAct, key = b.closest('[data-health-issue]')?.dataset.healthIssue;
    if (act === 'backup') document.getElementById('export-full-backup').click();
    else if (act === 'clean') { preview = view.orphans; cleanNote = ''; render(); $('[data-health-act="clean-cancel"]')?.focus(); }
    else if (act === 'clean-cancel') { preview = null; render(); $('[data-health-act="clean"]')?.focus(); }
    else if (act === 'clean-go') { b.disabled = true; await clean(); }
    else if (act === 'ignore' || act === 'restore') await ignore(key, act === 'ignore');
    else if (act === 'go') {
      const i = H.issue(key);
      if (i.warn && !confirm(i.warn)) return;
      dlg.close();
      document.dispatchEvent(new CustomEvent('vp:go', { detail: i.go }));
    } else if (act === 'report') { await makeReport(); draw('report', reportHtml()); $('#health-report').scrollIntoView({ block: 'nearest' }); }
    else if (act === 'copy') {
      let text = 'Rapport copié.';
      try { await navigator.clipboard.writeText(report); }
      catch (_) { getSelection().selectAllChildren($('#health-report')); text = 'Copie refusée par le navigateur : le texte est sélectionné, fais Ctrl+C.'; }
      $('#health-report-msg').textContent = text;
    } else if (act === 'download') {
      const url = URL.createObjectURL(new Blob([report], { type: 'text/plain;charset=utf-8' })), a = document.createElement('a');
      a.href = url; a.download = 'veloria-diagnostic-' + today() + '.txt';
      dlg.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !dlg.open) return;
    clearTimeout(timer); timer = setTimeout(refresh, 300); // toute clé change au moins les tailles
  });
})();
