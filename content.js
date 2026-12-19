// Vinted Relist — content script (monde ISOLATED)
// Ce que tu vois et ce qui se passe dans la page :
//  - page article / page Modifier : bouton « ↻ Republier » (une annonce, dans cet onglet) ;
//  - ton profil : bouton en bas à droite → sélection de plusieurs annonces → formulaire
//    (délais, limite par jour, plage horaire, ordre) → lot confié au service worker ;
//  - page « Modifier » qui a reçu une tâche du service worker : lecture de l'annonce,
//    photos retraitées et envoyées une par une, création du brouillon ;
//  - suivi du lot, puis suppression des anciennes annonces une fois les nouvelles publiées.
// Requêtes et formats : voir lib.js (HAR du 2026-10-18 + code de Vinted).

(() => {
  const VR = globalThis.VRLib;
  const QUEUE_KEY = 'vr_queue';
  const HISTORY_KEY = 'vr_history';
  const DRAFTS_KEY = 'vr_drafts';
  const SETTINGS_KEY = 'vr_settings';
  const MAX_SIDE = 1600;
  const MAX_PHOTOS = 20;
  const MAX_SELECTION = 50;
  const SINGLE_DAILY_WARN = 8;      // republication simple : confirmation au-delà
  const RECENT_DAYS = 14;           // republier la même annonce avant ça : avertissement
  const DRAFT_KEEP_DAYS = 7;        // anciennes à supprimer : rappel pendant 7 jours
  const ATTR_LABELS = { condition: 'état', size: 'taille', video_game_platform: 'plateforme' };

  const rand = (a, b) => a + Math.random() * (b - a);
  const randInt = (n) => Math.floor(Math.random() * n);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
  const hhmm = (ms) => new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  function fmtWait(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    if (s >= 3600) return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
    return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
  }
  function readCookie(name) {
    const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
    return m ? decodeURIComponent(m[1]) : null;
  }
  const sw = (msg) => chrome.runtime.sendMessage(msg).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
  const store = async (k, d) => { try { return (await chrome.storage.local.get(k))[k] ?? d; } catch (_) { return d; } };

  // ----------------------------------------------- pont avec l'intercepteur (monde MAIN)
  const capturedHeaders = {};
  const itemCache = new Map();
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin || !e.data || e.data.source !== '__VR__') return;
    const d = e.data;
    if (d.type === 'headers') Object.assign(capturedHeaders, d.headers || {});
    else if (d.type === 'item') itemCache.set(d.id, d.item);
    else if (d.type === 'flush') {
      Object.assign(capturedHeaders, d.headers || {});
      Object.entries(d.items || {}).forEach(([id, it]) => itemCache.set(id, it));
    }
  });
  const requestFlush = () => window.postMessage({ source: '__VR_REQ__' }, location.origin);
  requestFlush();

  // ------------------------------------------------------------- flux de la page
  // Lu dans les <script> de la page, sinon par le service worker dans le monde MAIN.
  // Un modèle qui n'est pas celui de l'URL (navigation interne) compte comme absent.
  async function readPage(id) {
    const match = (p) => (p && p.model && String(p.model.id) === String(id) ? p : null);
    const dom = match(VR.readEditPage(VR.flightFromScripts([...document.scripts].map((s) => s.textContent))));
    if (dom) return { page: dom, hasNext: true };
    const r = await sw({ type: 'readFlight' });
    return { page: r && r.ok ? match(VR.readEditPage(r.text || '')) : null, hasNext: !!(r && r.hasNext) };
  }

  let csrfCache = null;
  async function pageCsrf() {
    if (csrfCache) return csrfCache;
    const pick = (f) => { const v = f && VR.jsonAfter(f, 'CSRF_TOKEN'); return v && typeof v.value === 'string' ? v.value : null; };
    csrfCache = pick(VR.flightFromScripts([...document.scripts].map((s) => s.textContent)));
    if (!csrfCache) { const r = await sw({ type: 'readFlight' }); csrfCache = pick(r && r.text); }
    return csrfCache;
  }
  const navStatus = () => { const n = performance.getEntriesByType('navigation')[0]; return (n && n.responseStatus) || 0; };

  // ------------------------------------------------------------------ styles
  function injectStyle() {
    if (document.getElementById('vr-style')) return;
    const s = document.createElement('style');
    s.id = 'vr-style';
    s.textContent = `
      .vr-fab{position:fixed;right:20px;bottom:24px;z-index:2147483646;padding:12px 18px;border:0;border-radius:999px;background:#09b1ba;color:#fff;font:600 14px/1 system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.2);cursor:pointer}
      .vr-fab:disabled{opacity:.6;cursor:default}
      .vr-panel{position:fixed;right:16px;width:340px;z-index:2147483646;background:#fff;color:#222;border:1px solid #ddd;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.16);font:13px/1.45 system-ui,sans-serif;padding:12px 14px;max-height:78vh;overflow:auto;text-align:left}
      .vr-panel.vr-top{top:90px}.vr-panel.vr-bottom{bottom:84px}
      .vr-head{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px}
      .vr-head strong{font-size:14px}
      .vr-x{border:0;background:none;font-size:18px;cursor:pointer;color:#666;line-height:1;padding:0 2px}
      .vr-status{color:#077a80;min-height:18px}.vr-status.vr-err{color:#c0262d}
      .vr-bar{height:6px;background:#e6f6f7;border-radius:3px;margin:8px 0;overflow:hidden}
      .vr-bar>div{height:100%;width:0;background:#09b1ba;transition:width .25s}
      .vr-actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
      .vr-btn{border:1px solid #09b1ba;background:#fff;color:#077a80;border-radius:8px;padding:6px 10px;font:600 12px/1.2 system-ui,sans-serif;cursor:pointer}
      .vr-btn.vr-primary{background:#09b1ba;color:#fff}.vr-btn.vr-danger{border-color:#c0262d;color:#c0262d}
      .vr-btn:disabled{opacity:.45;cursor:not-allowed}
      .vr-link{color:#077a80;text-decoration:underline;cursor:pointer;background:none;border:0;padding:0;font:inherit}
      .vr-link:disabled{color:#999;text-decoration:none;cursor:not-allowed}
      .vr-list{list-style:none;margin:8px 0 0;padding:0}
      .vr-list li{display:flex;gap:8px;align-items:center;padding:6px 0;border-top:1px solid #f0f0f0}
      .vr-list img{width:34px;height:46px;object-fit:cover;border-radius:4px;flex:none;background:#eee}
      .vr-li-main{flex:1;min-width:0}.vr-li-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .vr-li-sub{color:#777;font-size:12px}.vr-li-sub .vr-link{font-size:12px;margin-right:8px}
      .vr-ico{width:18px;text-align:center;flex:none;font-weight:700}
      .vr-ok{color:#13804a}.vr-ko{color:#c0262d}.vr-warn{color:#b45309}
      .vr-pill{position:fixed;left:20px;bottom:24px;z-index:2147483646;background:#fff;border:1px solid #09b1ba;color:#077a80;border-radius:999px;padding:9px 14px;font:600 13px/1 system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.15);cursor:pointer}
      .vr-card-rel{position:relative}
      .vr-check{position:absolute;top:8px;left:8px;z-index:20;width:28px;height:28px;border-radius:50%;background:rgba(255,255,255,.95);border:2px solid #09b1ba;display:flex;align-items:center;justify-content:center;color:transparent;font:700 16px/1 system-ui;box-shadow:0 2px 6px rgba(0,0,0,.25);pointer-events:none}
      .vr-selected .vr-check{background:#09b1ba;color:#fff}
      .vr-selected{outline:3px solid #09b1ba;outline-offset:3px;border-radius:6px}
      .vr-tag{position:absolute;top:8px;left:8px;z-index:20;background:rgba(0,0,0,.7);color:#fff;border-radius:6px;padding:3px 7px;font:600 11px/1.3 system-ui;pointer-events:none}
      .vr-dim{opacity:.55}
      [data-vr-card]{cursor:pointer}
      .vr-selbar{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483646;background:#1f2a2b;color:#fff;border-radius:14px;padding:10px 12px;display:flex;gap:8px;align-items:center;font:600 13px/1 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3);white-space:nowrap}
      .vr-selbar .vr-btn{border-color:#fff;background:transparent;color:#fff}
      .vr-selbar .vr-btn.vr-primary{background:#09b1ba;border-color:#09b1ba}
      .vr-backdrop{position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center}
      .vr-modal{background:#fff;color:#222;width:500px;max-width:94vw;max-height:88vh;overflow:auto;border-radius:14px;padding:18px 20px;font:13px/1.45 system-ui,sans-serif;box-shadow:0 12px 40px rgba(0,0,0,.3);text-align:left}
      .vr-modal h2{font:700 17px/1.3 system-ui,sans-serif;margin:0 0 4px}
      .vr-modal input{accent-color:#09b1ba}
      .vr-modal .vr-list{max-height:190px;overflow:auto}
      .vr-field{margin:14px 0}.vr-field>label,.vr-field .vr-lab{font-weight:600;display:block;margin-bottom:5px}
      .vr-field input[type=number],.vr-field input[type=time]{padding:5px 6px;border:1px solid #ccc;border-radius:6px;font:13px system-ui;color:#222;background:#fff}
      .vr-field input[type=number]{width:64px}
      .vr-inline{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
      .vr-hint{color:#777;font-size:12px;margin-top:3px}
      .vr-radio{display:flex;gap:8px;align-items:flex-start;margin:6px 0}.vr-radio.vr-off{color:#999}
      .vr-error{color:#c0262d;margin-top:8px;min-height:16px}
    `;
    document.head.appendChild(s);
  }
  injectStyle();

  // --------------------------------------------------------------- composants
  function fab(label, onClick) {
    let b = document.getElementById('vr-fab');
    if (!b) {
      b = document.createElement('button');
      b.id = 'vr-fab';
      b.type = 'button';
      b.className = 'vr-fab';
      document.body.appendChild(b);
    }
    b.textContent = label;
    b.onclick = () => onClick(b);
    return b;
  }
  const removeEl = (id) => { const el = document.getElementById(id); if (el) el.remove(); };

  // Panneau générique : #vr-page (en haut, lié à la page) ou #vr-side (en bas, suivi du lot).
  function panel(id, where) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.className = `vr-panel ${where === 'bottom' ? 'vr-bottom' : 'vr-top'}`;
      document.body.appendChild(el);
    }
    el.innerHTML = `
      <div class="vr-head"><strong data-vr="title">Vinted Relist</strong>
        <span><button data-vr="min" type="button" class="vr-x" title="Réduire" hidden>–</button>
        <button data-vr="close" type="button" class="vr-x" title="Fermer">×</button></span></div>
      <div data-vr="status" class="vr-status"></div>
      <div data-vr="bar" class="vr-bar" hidden><div></div></div>
      <div data-vr="body"></div>
      <div data-vr="actions" class="vr-actions"></div>`;
    const q = (k) => el.querySelector(`[data-vr="${k}"]`);
    q('close').onclick = () => { if (!busy || id !== 'vr-page') el.remove(); };
    return {
      el, q,
      title(t) { q('title').textContent = t; },
      status(t, err) { q('status').textContent = t; q('status').classList.toggle('vr-err', !!err); },
      progress(n, total) { q('bar').hidden = false; q('bar').firstElementChild.style.width = `${Math.round((100 * n) / Math.max(1, total))}%`; },
      body(html) { q('body').innerHTML = html; },
      button(label, onClick, cls) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `vr-btn ${cls || ''}`;
        b.textContent = label;
        b.onclick = () => onClick(b);
        q('actions').appendChild(b);
        return b;
      },
    };
  }

  // ---------------------------------------------------------------- routeur
  let currentUrl = null;
  let busy = false;        // une annonce est en cours de traitement dans cet onglet
  let isJobTab = false;
  function route() {
    if (busy) { currentUrl = location.href; return; } // on ne touche à rien pendant le travail
    const changed = location.href !== currentUrl;
    if (changed) { currentUrl = location.href; resetPageUi(); }
    const p = location.pathname;
    let m;
    if ((m = p.match(/^\/items\/(\d+)\/edit/))) { if (changed) initEditPage(m[1]); }
    else if ((m = p.match(/^\/items\/(\d+)/))) { if (changed) initListingPage(m[1]); }
    else {
      if (changed) sw({ type: 'pageSeen' });
      if ((m = p.match(/^\/member\/(\d+)/))) profileTick(m[1], changed);
    }
    sideTick();
  }
  function resetPageUi() {
    removeEl('vr-fab');
    removeEl('vr-page');
    exitSelection();
    closeModal();
    profile.pid = null;
  }

  // ========================================================== PAGE ARTICLE
  function currentUserId() {
    const a = document.querySelector('header a[href*="/member/"]') || document.querySelector('nav a[href*="/member/"]');
    const m = a && (a.getAttribute('href') || '').match(/\/member\/(\d+)/);
    return m ? m[1] : null;
  }

  async function initListingPage(id) {
    const url = location.href;
    // Page « Modifier » demandée mais Vinted a ouvert l'annonce : elle n'est plus modifiable.
    const r = await sw({ type: 'getJob', itemId: id });
    if (r && r.job) {
      const error = 'Vinted a ouvert l’annonce au lieu de sa page Modifier : elle n’est peut-être plus modifiable (vendue, réservée, supprimée).';
      await sw({ type: 'jobDone', runId: r.job.runId, itemId: id, ok: false, error });
      const ui = panel('vr-page');
      ui.status(error, true);
      return;
    }
    sw({ type: 'pageSeen' });
    const entry = (await activeDrafts()).find((d) => d.draftId === id);
    if (entry) showPublishedPanel(entry);

    const ownRe = /modifier l.annonce|indiquer comme vendu|marquer comme r[ée]serv/i;
    const textOwn = () =>
      !!document.querySelector(`a[href*="/items/${id}/edit"]`) ||
      [...document.querySelectorAll('button, a')].some((el) => ownRe.test(el.textContent));
    let me = null, sellerId = null, editable = false, notEditable = false;
    for (let i = 0; i < 16; i++) {
      if (!me) me = currentUserId();
      const c = itemCache.get(id);
      if (c) { sellerId = c.user_id || (c.user && c.user.id) || sellerId; editable = c.can_edit === true; notEditable = c.can_edit === false; }
      if (editable || notEditable || (me && sellerId)) break;
      if (textOwn() && i >= 3) break;
      requestFlush();
      await sleep(500);
    }
    if (url !== location.href) return;
    // Bouton seulement avec une preuve que l'annonce est à toi.
    let own;
    if (editable) own = true;
    else if (notEditable) own = false;
    else if (me && sellerId) own = String(sellerId) === String(me);
    else own = textOwn();
    if (!own) return;
    fab('↻ Republier', (btn) => startSingle(id, btn));
  }

  // Une annonce, dans cet onglet : garde-fous puis tâche confiée au service worker.
  async function startSingle(id, btn) {
    btn.disabled = true;
    try {
      const g = VR.guardInfo(await store(HISTORY_KEY, []), id, Date.now());
      if (g.todayCount >= SINGLE_DAILY_WARN &&
          !confirm(`Déjà ${g.todayCount} republications aujourd'hui. Vinted repère les republications massives. Continuer ?`)) return;
      if (g.prev && g.prev.uncertain) {
        if (!confirm('La dernière republication de cette annonce a été interrompue pendant la création du brouillon : un brouillon a peut-être été créé. Vérifie tes brouillons. Republier quand même ?')) return;
      } else if (g.prev && g.daysSincePrev < RECENT_DAYS &&
          !confirm(`Cette annonce a déjà été republiée il y a ${Math.round(g.daysSincePrev)} j. Republier à nouveau ?`)) return;
      requestFlush();
      await sleep(150);
      const cached = itemCache.get(id);
      const item = cached ? payload(cached) : { id, title: '' };
      btn.textContent = 'Ouverture…';
      const autoDelete = VR.normalizeSettings(await store(SETTINGS_KEY, {})).autoDelete; // même choix que pour les lots
      const r = await sw({ type: 'startQueue', items: [item], mode: 'tab', settings: { autoDelete } });
      if (!r || !r.ok) alert(`Vinted Relist : ${(r && r.error) || 'impossible de démarrer.'}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '↻ Republier';
    }
  }

  // ======================================================= PAGE MODIFIER
  async function initEditPage(id) {
    const pj = await sw({ type: 'getPublishJob', draftId: id });
    if (pj && pj.job) { runPublish(pj.job, id); return; }
    const r = await sw({ type: 'getJob', itemId: id });
    if (r && r.job) { runJob(r.job, id); return; }
    sw({ type: 'pageSeen' });
    const { page } = await readPage(id);
    if (!location.pathname.startsWith(`/items/${id}/edit`)) return;
    const isDraft = page ? !!page.model.isDraft : null; // null : données absentes (navigation interne)
    const mine = (await store(DRAFTS_KEY, [])).find((d) => d.draftId === id && !d.dismissed);
    if (mine && isDraft === true) { showDraftCreatedPanel(mine); return; } // seulement sur preuve : jamais pour une annonce en ligne
    // Sans données lisibles, la tâche rechargera la page ; un brouillon sera refusé à ce moment-là.
    if (isDraft !== true) fab('↻ Republier', (btn) => startSingle(id, btn));
  }

  class Abort extends Error {}

  // Le travail d'une annonce : lecture, photos une par une, brouillon. Tout est rapporté
  // au service worker, qui décide de la suite (annonce suivante, pause, fin).
  async function runJob(job, id) {
    busy = true;
    isJobTab = true;
    removeEl('vr-side');
    removeEl('vr-pill');
    const ui = panel('vr-page');
    ui.title(job.mode === 'worker' ? `Republication ${job.index}/${job.total}` : 'Republication');
    let draftSent = false;
    const report = (res) => sw({ type: 'jobDone', runId: job.runId, itemId: id, ...res });
    const step = async (text, extra) => {
      ui.status(text);
      const r = await sw({ type: 'jobProgress', runId: job.runId, itemId: id, text, ...(extra || {}) });
      if (!r || !r.alive) throw new Abort('Arrêt demandé.');
    };
    const fail = async (error, flags) => {
      ui.status(`Erreur : ${error}`, true);
      ui.body(flags && flags.uncertain
        ? 'Un brouillon a peut-être été créé : vérifie tes brouillons avant de recommencer.'
        : 'Aucun brouillon n’a été créé pour cette annonce.');
      await report({ ok: false, error, ...(flags || {}) });
    };
    try {
      // 1. La page elle-même : bloquée, introuvable… ?
      const st = navStatus();
      if (st && st !== 200) {
        return await fail(pageStatusMessage(st), { fatal: VR.isFatalStatus(st) || st >= 500 });
      }
      await step('Lecture de l’annonce…');
      const { page, hasNext } = await readPage(id);
      if (!page) {
        if (hasNext && !job.reloaded) {
          // Arrivée par navigation interne : un rechargement apporte les données.
          await step('Rechargement de la page…', { reloaded: true });
          location.reload();
          return;
        }
        return await fail(hasNext
          ? 'données de la page « Modifier » introuvables (format changé ?).'
          : 'page inattendue (pas l’application Vinted) : blocage possible.', { fatal: true });
      }
      const { model } = page;
      if (model.isDraft) return await fail('c’est un brouillon : rien à republier.');
      const bad = page.unresolved.filter((p) => /^(title|description|itemAttributes|catalogId|price)/.test(p));
      if (bad.length) return await fail(`champ illisible dans la page (${bad.join(', ')}).`);
      if (!page.uploadSessionId) return await fail('identifiant de session d’envoi introuvable sur la page.', { fatal: true });
      if (!page.photos.length) return await fail('aucune photo trouvée dans l’annonce.');

      // 2. Photos : la principale reste en tête, le reste est mélangé.
      // Couverture studio IA acceptée dans le panel : en tête, les vraies photos derrière (toutes gardées).
      const studioKey = 'vr_studio_' + job.itemId;
      const studio = job.studio ? (await chrome.storage.local.get(studioKey))[studioKey] : null;
      const studioUrl = studio && typeof studio.dataUrl === 'string' && studio.dataUrl.startsWith('data:image/') ? studio.dataUrl : null;
      const photos = page.photos.slice(0, MAX_PHOTOS - (studioUrl ? 1 : 0));
      const rest = photos.slice(1);
      for (let i = rest.length - 1; i > 0; i--) { const j = randInt(i + 1); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      const ordered = [photos[0], ...rest];
      const csrf = page.csrfToken || (await pageCsrf());
      const headers = () => VR.apiHeaders(capturedHeaders, csrf, readCookie('anon_id'));
      const photoIds = [];
      if (studioUrl) {
        await step('Couverture studio IA : envoi…');
        const sblob = await (await fetch(studioUrl)).blob();
        const up = await VR.retry(() => uploadPhoto(sblob, 0, page.uploadSessionId, headers()));
        if (!up.ok) return await fail(httpMessage('Couverture studio', up), { fatal: !!up.fatal });
        photoIds.push(up.value);
      }
      for (let i = 0; i < ordered.length; i++) {
        const n = `Photo ${i + 1}/${ordered.length}`;
        await step(`${n} : téléchargement…`);
        const img = await VR.retry(async () => {
          const r = await sw({ type: 'fetchImage', url: VR.pickPhotoUrl(ordered[i], job.fullSize) });
          return r && r.ok ? { ok: true, value: r.dataUrl } : { ok: false, status: (r && r.status) || 0, error: r && r.error };
        });
        if (!img.ok) return await fail(httpMessage(`${n} (téléchargement)`, img), { fatal: !!img.fatal });
        const blob = await processPhoto(img.value);
        await step(`${n} : envoi…`);
        const up = await VR.retry(() => uploadPhoto(blob, photoIds.length, page.uploadSessionId, headers()));
        if (!up.ok) return await fail(httpMessage(n, up), { fatal: !!up.fatal });
        photoIds.push(up.value);
        ui.progress(i + 1, ordered.length + 1);
      }

      // 3. Brouillon : un seul essai (réessayer pourrait en créer deux).
      await step('Création du brouillon…', { draftSent: true });
      draftSent = true;
      let d;
      try {
        d = await send('/api/v2/item_upload/drafts', headers(), VR.buildDraft(VR.applyEdits(model, job.edits), photoIds, page.uploadSessionId));
      } catch (e) {
        return await fail('coupure pendant la création du brouillon.', { uncertain: true });
      }
      if (!d.ok) {
        if (VR.isTransientStatus(d.status)) return await fail(httpMessage('Brouillon', d), { uncertain: true });
        // Refus net après l'envoi des photos : sûrement le même pour les suivantes → pause.
        return await fail(httpMessage('Brouillon', d), { fatal: true });
      }
      const draftId = d.json && d.json.draft && d.json.draft.id;
      if (!draftId) return await fail('réponse de Vinted sans identifiant de brouillon.', { uncertain: true });

      ui.progress(1, 1);
      ui.status(`Brouillon créé ✓ (${plural(photoIds.length, 'photo')}).`);
      if (studioUrl) chrome.storage.local.remove(studioKey); // utilisée : on ne la garde pas
      const r = await report({ ok: true, draftId, photos: photoIds.length, carried: carriedSummary(model), title: model.title });
      if (r && r.openDraft) {
        busy = false;
        location.assign(`${location.origin}/items/${draftId}/edit`);
      } else {
        ui.body('Cet onglet de travail continue tout seul : laisse-le ouvert. Le suivi est sur ton profil.');
      }
    } catch (e) {
      if (e instanceof Abort) {
        ui.status('Arrêté à ta demande.', true);
        await report({ ok: false, error: 'Arrêté à ta demande.' });
      } else {
        console.error('[Vinted Relist]', e);
        await fail(e.message || String(e), draftSent ? { uncertain: true } : undefined);
      }
    } finally {
      busy = false;
      if (job.mode !== 'worker') isJobTab = false; // seul l'onglet de travail d'un lot reste muet
    }
  }

  // « Accepter » depuis le panel : publie le brouillon tel qu'il est sur sa page (POST …/completion,
  // relevé dans le HAR du 18/12), puis supprime l'ancienne si demandé et seulement si Vinted a confirmé
  // la publication. Un seul essai chacun : jamais de double publication.
  async function runPublish(job, id) {
    busy = true;
    isJobTab = true;
    removeEl('vr-side');
    removeEl('vr-pill');
    const ui = panel('vr-page');
    ui.title('Publication du brouillon');
    const done = (res) => sw({ type: 'publishDone', draftId: id, ...res });
    try {
      const st = navStatus();
      if (st && st !== 200) return await done({ ok: false, error: pageStatusMessage(st) });
      ui.status('Lecture du brouillon…');
      const { page } = await readPage(id);
      if (!page) return await done({ ok: false, error: 'données du brouillon introuvables sur sa page (format changé ?).' });
      const csrf = page.csrfToken || (await pageCsrf());
      const headers = () => VR.apiHeaders(capturedHeaders, csrf, readCookie('anon_id'));
      if (!headers()['x-csrf-token']) return await done({ ok: false, error: 'jeton de sécurité introuvable sur la page.' });
      let published = false;
      if (page.model.isDraft === false) {
        published = true; // déjà publié (par toi sur Vinted, ou essai précédent) : rien à renvoyer
      } else {
        const bad = page.unresolved.filter((p) => /^(title|description|itemAttributes|catalogId|price)/.test(p));
        if (bad.length) return await done({ ok: false, error: `champ illisible dans le brouillon (${bad.join(', ')}).` });
        if (!page.uploadSessionId) return await done({ ok: false, error: 'identifiant de session introuvable sur la page.' });
        if (!page.photos.length) return await done({ ok: false, error: 'le brouillon n’a aucune photo.' });
        ui.status('Publication…');
        let d;
        try {
          d = await send(`/api/v2/item_upload/drafts/${id}/completion`, headers(), VR.buildCompletion(page.model, page.photos, page.uploadSessionId, id));
        } catch (e) {
          return await done({ ok: false, error: 'coupure pendant la publication : vérifie sur Vinted si elle est en ligne.' });
        }
        if (!d.ok) return await done({ ok: false, error: httpMessage('Publication', d) });
        const j = d.json || {};
        if (j.errors || (j.code !== undefined && j.code !== 0) || !j.item || String(j.item.id) !== String(id)) {
          return await done({ ok: false, error: `Vinted n’a pas confirmé la publication${d.error ? ` (${d.error})` : ''}.` });
        }
        published = true;
      }
      ui.status('Nouvelle annonce en ligne ✓');
      if (!job.deleteOld || !job.oldId) return await done({ ok: true });
      await sleep(2000 + Math.random() * 2000);
      ui.status('Nouvelle annonce en ligne ✓ · suppression de l’ancienne…');
      let r;
      try { r = await send(`/api/v2/items/${job.oldId}/delete`, headers()); } catch (e) { r = { ok: false, status: 0, error: e.message }; }
      if (r.ok && !r.redirected && r.json && !r.json.errors && (r.json.code === undefined || r.json.code === 0)) return await done({ ok: published, deleted: true });
      return await done({ ok: published, deleteError: r.ok ? 'réponse inattendue, suppression non confirmée' : httpMessage('Suppression', r) });
    } catch (e) {
      console.error('[Vinted Relist]', e);
      return await done({ ok: false, error: e.message || String(e) });
    } finally {
      busy = false;
    }
  }

  function pageStatusMessage(st) {
    if (st === 401) return 'session Vinted expirée (401) : reconnecte-toi.';
    if (st === 403) { sw({ type: 'noteRefusal', what: 'Page Vinted', status: 403 }); return 'Vinted bloque la page (403, protection ou captcha). Arrêt, ne force pas : ouvre vinted.fr, résous un éventuel captcha et réessaie plus tard.'; }
    if (st === 429) return 'Vinted demande de ralentir (429). Arrêt.';
    if (st === 404 || st === 410) return `annonce introuvable (${st}) : vendue ou supprimée ?`;
    return `la page a répondu ${st}.`;
  }

  function carriedSummary(m) {
    const parts = [];
    if (m.catalogId) parts.push('catégorie');
    if (m.brand && m.brand.title) parts.push(`marque ${m.brand.title}`);
    (m.itemAttributes || []).forEach((a) => { if (a.ids && a.ids.length) parts.push(ATTR_LABELS[a.code] || a.code); });
    if (m.colorIds && m.colorIds.length) parts.push(m.colorIds.length > 1 ? `${m.colorIds.length} couleurs` : 'couleur');
    if (m.packageSizeId) parts.push('colis');
    if (m.isbn) parts.push('ISBN');
    return parts;
  }

  // ------------------------------------------------- brouillon créé / annonce publiée
  function draftSummaryHtml(e) {
    const delta = e.delta
      ? `<div style="margin:6px 0;padding:6px 8px;background:#eef9fa;border-radius:6px">Depuis la dernière republication (${e.delta.days} j) :
           <b>${e.delta.views >= 0 ? '+' : ''}${e.delta.views}</b> vues, <b>${e.delta.favourites >= 0 ? '+' : ''}${e.delta.favourites}</b> favoris</div>`
      : '';
    return `<div style="margin-bottom:6px">« ${esc(e.title)} »</div>
      <div style="margin-bottom:6px">Repris : <b>${plural(e.photos || 0, 'photo')}</b>${e.carried && e.carried.length ? ', ' + e.carried.map(esc).join(', ') : ''}.</div>
      ${delta}`;
  }

  function showDraftCreatedPanel(e) {
    const ui = panel('vr-page');
    ui.status('Brouillon prêt : vérifie-le puis publie-le.');
    ui.body(`${draftSummaryHtml(e)}
      <div style="color:#555">Publie-le avec le bouton en bas du formulaire. Ensuite seulement, supprime l’ancienne annonce
      (depuis la nouvelle annonce ou ton profil).</div>`);
    ui.button('Ancienne annonce ↗', () => window.open(`/items/${e.oldId}`, '_blank', 'noopener'));
  }

  // Page de la nouvelle annonce. « En ligne » seulement sur preuve (is_draft:false capté) ;
  // sinon on reste prudent et la suppression redemande confirmation.
  async function showPublishedPanel(e) {
    for (let i = 0; i < 6 && draftPublished(e.draftId) === null; i++) { requestFlush(); await sleep(500); }
    const pub = draftPublished(e.draftId);
    const ui = panel('vr-page');
    ui.status(pub === true ? 'Nouvelle annonce en ligne ✓' : pub === false ? 'Ce brouillon n’est pas encore publié.' : 'Vérifie que la nouvelle annonce est bien en ligne.');
    ui.body(draftSummaryHtml(e));
    let autoDone = false;
    if (pub === true && e.autoDelete && !e.deleted && !e.deleteError && navStatus() === 200) {
      ui.status('Nouvelle annonce en ligne ✓ · suppression de l’ancienne…');
      autoDone = await deleteOld(e, null, true);
      ui.status(autoDone ? 'Nouvelle annonce en ligne ✓ · ancienne annonce supprimée ✓' : 'Nouvelle annonce en ligne ✓ · l’ancienne n’a pas pu être supprimée : vérifie-la et supprime-la à la main.', !autoDone);
    }
    if (!autoDone && pub !== false && navStatus() === 200) {
      ui.button('Supprimer l’ancienne', async (b) => {
        if (await deleteOld(e, b)) { ui.status('Ancienne annonce supprimée ✓'); b.remove(); }
      }, 'vr-danger');
    }
    ui.button('Ancienne annonce ↗', () => window.open(`/items/${e.oldId}`, '_blank', 'noopener'));
    ui.button('Ne plus rappeler', async () => { await sw({ type: 'dismissDraft', draftId: e.draftId }); ui.el.remove(); });
  }

  // published : true (vue en ligne), false (encore brouillon), null (inconnu).
  function draftPublished(draftId) {
    const it = itemCache.get(String(draftId));
    if (!it) return null;
    return it.is_draft === false ? true : it.is_draft === true ? false : null;
  }

  // POST /api/v2/items/{id}/delete (relevé dans le code de Vinted : deleteItem).
  const deleting = new Set(); // suppressions en cours : jamais deux fois la même
  // auto : suppression demandée au lancement du lot (« dès que la nouvelle est en ligne »). Sans question,
  // mais seulement si la nouvelle est VUE en ligne ; un refus ou un doute n'est jamais retenté.
  async function deleteOld(e, btn, auto = false) {
    if (deleting.has(e.oldId)) return false;
    deleting.add(e.oldId);
    try { return await deleteOldOnce(e, btn, auto); } finally { deleting.delete(e.oldId); sideTick(); }
  }

  async function deleteOldOnce(e, btn, auto) {
    const published = draftPublished(e.draftId);
    if (published === false) { if (!auto) alert('Publie d’abord le brouillon : l’ancienne annonce reste en ligne en attendant.'); return false; }
    if (auto) { if (published !== true) return false; }
    else {
      const question = published
        ? `Supprimer DÉFINITIVEMENT l’ancienne annonce « ${e.title} » ? La nouvelle est en ligne.`
        : `Vinted Relist ne voit pas encore la nouvelle annonce en ligne.\nSupprimer quand même DÉFINITIVEMENT l’ancienne annonce « ${e.title} » ?`;
      if (!confirm(question)) return false;
    }
    const fail = async (message) => {
      if (auto) await sw({ type: 'markDeleteFailed', oldId: e.oldId, error: message });
      else alert(`Vinted Relist : ${message}`);
      if (btn) btn.disabled = false;
      return false;
    };
    const headers = VR.apiHeaders(capturedHeaders, await pageCsrf(), readCookie('anon_id'));
    if (!headers['x-csrf-token']) return fail('jeton de sécurité introuvable sur cette page. Recharge-la puis réessaie.');
    if (btn) btn.disabled = true;
    let r;
    try {
      r = await send(`/api/v2/items/${e.oldId}/delete`, headers);
    } catch (err) {
      r = { ok: false, status: 0, error: err.message };
    }
    if (r.ok && !r.redirected && r.json && !r.json.errors && (r.json.code === undefined || r.json.code === 0)) {
      await sw({ type: 'markDeleted', oldId: e.oldId });
      return true;
    }
    return fail(r.ok
      ? 'réponse inattendue, la suppression n’est pas confirmée. Vérifie l’ancienne annonce.'
      : `${httpMessage('Suppression', r)} Ouvre l’ancienne annonce pour la supprimer à la main.`);
  }

  // Sur ton profil : supprime, une à la fois, les anciennes annonces dont la nouvelle est vue en ligne
  // (lots lancés avec « Supprimer l’ancienne dès que la nouvelle est en ligne »). Premier échec : arrêt net.
  let sweeping = false;
  async function autoSweep() {
    if (sweeping || isJobTab || busy || !(/^\/member\/\d+/.test(location.pathname) && profile.own)) return;
    const list = VR.autoDeleteCandidates(sideState.allDrafts, draftPublished, Date.now(), DRAFT_KEEP_DAYS);
    if (!list.length) return;
    sweeping = true;
    try {
      for (let i = 0; i < list.length; i++) {
        if (i) await sleep(4000 + Math.random() * 6000);
        if (draftPublished(list[i].draftId) !== true) continue;
        const old = itemCache.get(String(list[i].oldId));
        if (old && (old.is_closed || old.is_reserved)) continue; // jamais une vendue ou réservée
        if (!(await deleteOld(list[i], null, true))) break;
      }
    } finally { sweeping = false; }
  }

  async function activeDrafts() {
    const limit = Date.now() - DRAFT_KEEP_DAYS * 864e5;
    return (await store(DRAFTS_KEY, [])).filter((d) => !d.deleted && !d.dismissed && d.at > limit);
  }

  // ==================================================== PROFIL : SÉLECTION
  const profile = { pid: null, own: false, selecting: false, selected: new Map(), lastFlush: 0 };

  function isOwnProfile(pid) {
    for (const it of itemCache.values()) if (it && String(it.user_id) === pid && it.can_edit) return true;
    return false;
  }

  function profileTick(pid, changed) {
    if (changed || profile.pid !== pid) { profile.pid = pid; profile.own = false; profile.selecting = false; profile.selected.clear(); }
    if (!profile.own) {
      if (Date.now() - profile.lastFlush > 1500) { profile.lastFlush = Date.now(); requestFlush(); }
      profile.own = isOwnProfile(pid);
      if (!profile.own) return;
    }
    if (profile.selecting) { decorateCards(); updateSelBar(); return; }
    if (sideState.queueActive) { removeEl('vr-fab'); return; }
    fab('↻ Republier', () => enterSelection());
  }

  function ineligible(it) {
    if (!it.can_edit) return 'Non modifiable';
    if (it.is_draft) return 'Brouillon';
    if (it.is_closed) return 'Vendu';
    if (it.is_reserved) return 'Réservé';
    if (it.is_processing) return 'En traitement';
    return null;
  }

  // Carte = plus grand bloc autour du lien qui ne contient qu'une seule annonce. On s'arrête
  // aussi sur <main>, ou dès que le parent est bien plus large que la carte (grille d'une
  // seule annonce : sinon toute la page deviendrait « la carte »).
  function cardFor(a, id) {
    let el = a;
    for (let depth = 0; depth < 12 && el.parentElement && el.parentElement !== document.body; depth++) {
      const p = el.parentElement;
      if (p.matches('main, [role="main"]')) break;
      if (el.querySelector('img') && p.getBoundingClientRect().width > el.getBoundingClientRect().width * 1.6) break;
      const ids = new Set([...p.querySelectorAll('a[href*="/items/"]')]
        .map((x) => ((x.getAttribute('href') || '').match(/\/items\/(\d+)/) || [])[1]).filter(Boolean));
      if (ids.size > 1 || (ids.size === 1 && !ids.has(id))) break;
      el = p;
    }
    return el;
  }

  function decorateCards() {
    const seen = new Set();
    for (const a of document.querySelectorAll('a[href*="/items/"]')) {
      const id = ((a.getAttribute('href') || '').match(/\/items\/(\d+)/) || [])[1];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const it = itemCache.get(id);
      if (!it || String(it.user_id) !== profile.pid) continue;
      const done = a.closest('[data-vr-card]');
      if (done && done.dataset.vrCard === id) { done.classList.toggle('vr-selected', profile.selected.has(id)); continue; }
      const card = cardFor(a, id);
      if (card.dataset.vrCard !== id) {
        card.dataset.vrCard = id;
        if (getComputedStyle(card).position === 'static') card.classList.add('vr-card-rel');
        const why = ineligible(it);
        if (why) {
          card.classList.add('vr-dim');
          card.insertAdjacentHTML('beforeend', `<span class="vr-tag" data-vr-deco>${esc(why)}</span>`);
        } else {
          card.insertAdjacentHTML('beforeend', '<span class="vr-check" data-vr-deco>✓</span>');
        }
      }
      card.classList.toggle('vr-selected', profile.selected.has(id));
    }
  }

  function undecorate() {
    document.querySelectorAll('[data-vr-card]').forEach((c) => {
      c.classList.remove('vr-selected', 'vr-dim', 'vr-card-rel');
      delete c.dataset.vrCard;
      c.querySelectorAll('[data-vr-deco]').forEach((d) => d.remove());
    });
  }

  function enterSelection() {
    profile.selecting = true;
    profile.selected.clear();
    removeEl('vr-fab');
    requestFlush();
    decorateCards();
    updateSelBar();
  }

  function exitSelection() {
    profile.selecting = false;
    profile.selected.clear();
    undecorate();
    removeEl('vr-selbar');
  }

  function toggleCard(id) {
    const it = itemCache.get(id);
    if (!it || ineligible(it)) return;
    if (profile.selected.has(id)) profile.selected.delete(id);
    else if (profile.selected.size < MAX_SELECTION) profile.selected.set(id, payload(it));
    else { alert(`Vinted Relist : ${MAX_SELECTION} annonces au plus par lot.`); return; }
    decorateCards();
    updateSelBar();
  }

  // En mode sélection, un clic sur une carte la coche au lieu d'ouvrir l'annonce.
  document.addEventListener('click', (e) => {
    if (!profile.selecting || !e.target || !e.target.closest) return;
    if (e.target.closest('.vr-selbar, .vr-backdrop, .vr-panel, .vr-pill')) return;
    const card = e.target.closest('[data-vr-card]');
    if (!card) return;
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    toggleCard(card.dataset.vrCard);
  }, true);

  function updateSelBar() {
    let bar = document.getElementById('vr-selbar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'vr-selbar';
      bar.className = 'vr-selbar';
      bar.innerHTML = `<span data-vr="count"></span>
        <button type="button" class="vr-btn" data-vr="all">Tout sélectionner</button>
        <button type="button" class="vr-btn" data-vr="cancel">Annuler</button>
        <button type="button" class="vr-btn vr-primary" data-vr="go">Continuer →</button>`;
      document.body.appendChild(bar);
      bar.querySelector('[data-vr="cancel"]').onclick = () => { exitSelection(); };
      bar.querySelector('[data-vr="all"]').onclick = () => {
        document.querySelectorAll('[data-vr-card]').forEach((c) => {
          const it = itemCache.get(c.dataset.vrCard);
          if (it && !ineligible(it) && profile.selected.size < MAX_SELECTION) profile.selected.set(c.dataset.vrCard, payload(it));
        });
        decorateCards();
        updateSelBar();
      };
      bar.querySelector('[data-vr="go"]').onclick = () => openForm();
    }
    const n = profile.selected.size;
    bar.querySelector('[data-vr="count"]').textContent = n ? `${plural(n, 'annonce')} sélectionnée${n > 1 ? 's' : ''}` : 'Touche les annonces à republier';
    bar.querySelector('[data-vr="go"]').disabled = !n;
  }

  function payload(it) {
    const photos = it.photos || [];
    const p0 = photos[0] || {};
    const thumb = ((p0.thumbnails || []).find((t) => t.type === 'thumb150x210') || {}).url || p0.url || null;
    const fullSize = {};
    photos.forEach((p) => { if (p && p.id && p.full_size_url) fullSize[p.id] = p.full_size_url; });
    const amount = it.price && typeof it.price === 'object' ? Number(it.price.amount) : Number(it.price);
    return {
      id: String(it.id), title: it.title || '', thumb, fullSize,
      price: Number.isFinite(amount) ? `${amount.toFixed(2).replace('.', ',')} €` : null,
      stats: { views: it.view_count ?? 0, favourites: it.favourite_count ?? 0 },
    };
  }

  // ==================================================== PROFIL : FORMULAIRE
  function closeModal() { removeEl('vr-modal'); }

  async function openForm() {
    const items = [...profile.selected.values()];
    if (!items.length) return;
    const settings = VR.normalizeSettings(await store(SETTINGS_KEY, {}));
    const history = await store(HISTORY_KEY, []);
    const now = Date.now();
    const today = VR.countToday(history, now);
    const rows = items.map((it) => {
      const g = VR.guardInfo(history, it.id, now);
      const warn = g.prev && g.daysSincePrev < RECENT_DAYS ? `<span class="vr-warn">⚠ republiée il y a ${Math.round(g.daysSincePrev)} j</span>` : '';
      return `<li>${it.thumb ? `<img src="${esc(it.thumb)}" alt="">` : '<img alt="">'}
        <div class="vr-li-main"><div class="vr-li-title">${esc(it.title)}</div>
        <div class="vr-li-sub">${esc(it.price || '')} ${warn}</div></div></li>`;
    }).join('');

    const back = document.createElement('div');
    back.id = 'vr-modal';
    back.className = 'vr-backdrop';
    back.innerHTML = `
      <div class="vr-modal" role="dialog" aria-modal="true" aria-label="Republier des annonces">
        <h2>Republier ${plural(items.length, 'annonce')}</h2>
        <div class="vr-hint">Chaque annonce devient un brouillon complet (photos retraitées, catégorie, marque, taille, état…),
          l’une après l’autre dans un onglet en arrière-plan. C’est toi qui publies.</div>
        <ul class="vr-list">${rows}</ul>
        <div class="vr-field"><span class="vr-lab">Délai entre deux republications</span>
          <div class="vr-inline">de <input type="number" name="minDelayMin" min="1" max="240" value="${settings.minDelayMin}">
          à <input type="number" name="maxDelayMin" min="1" max="240" value="${settings.maxDelayMin}"> minutes</div>
          <div class="vr-hint">Intervalle variable entre deux opérations, avec un minimum d’une minute.</div></div>
        <div class="vr-field"><span class="vr-lab">Limite par jour</span>
          <div class="vr-inline"><input type="number" name="dailyCap" min="1" max="50" value="${settings.dailyCap}">
          <span class="vr-hint">déjà ${today} aujourd’hui</span></div></div>
        <div class="vr-field"><label style="font-weight:600"><input type="checkbox" name="windowOn" ${settings.windowOn ? 'checked' : ''}> Seulement pendant une plage horaire</label>
          <div class="vr-inline">de <input type="time" name="windowStart" value="${settings.windowStart}">
          à <input type="time" name="windowEnd" value="${settings.windowEnd}"></div></div>
        <div class="vr-field"><label style="font-weight:600"><input type="checkbox" name="shuffle" ${settings.shuffle ? 'checked' : ''}> Ordre aléatoire</label></div>
        <div class="vr-field"><label style="font-weight:600"><input type="checkbox" name="pauseAfterEach" ${settings.pauseAfterEach ? 'checked' : ''}> Me demander de vérifier chaque brouillon avant le suivant</label>
          <div class="vr-hint">Après chaque brouillon créé, le lot se met en pause. Tu vérifies le résultat puis tu cliques sur Reprendre.</div></div>
        <div class="vr-field"><label style="font-weight:600"><input type="checkbox" name="autoDelete" ${settings.autoDelete ? 'checked' : ''}> Supprimer l’ancienne annonce dès que la nouvelle est en ligne</label>
          <div class="vr-hint">Seulement quand l’extension voit la nouvelle publiée (sur ton profil ou dans le panel). Jamais une annonce vendue ou réservée.</div></div>
        <div class="vr-field"><span class="vr-lab">Mode</span>
          <div class="vr-radio"><input type="radio" name="mode" checked> <div><b>Brouillons</b> : tu vérifies et tu publies toi-même (recommandé)</div></div>
          <div class="vr-radio vr-off"><input type="radio" name="mode" disabled> <div><b>Publication automatique</b> : indisponible pour l’instant.
            Il faut d’abord relever la publication d’un brouillon dans une capture HAR (aucune requête Vinted n’est inventée).</div></div></div>
        <div class="vr-hint" data-vr="estimate"></div>
        <div class="vr-error" data-vr="error"></div>
        <div class="vr-actions" style="justify-content:flex-end">
          <button type="button" class="vr-btn" data-vr="cancel">Annuler</button>
          <button type="button" class="vr-btn vr-primary" data-vr="go">Lancer la republication</button></div>
      </div>`;
    document.body.appendChild(back);
    const $ = (sel) => back.querySelector(sel);
    const read = () => VR.normalizeSettings({
      minDelayMin: $('[name=minDelayMin]').value, maxDelayMin: $('[name=maxDelayMin]').value, dailyCap: $('[name=dailyCap]').value,
      windowOn: $('[name=windowOn]').checked, windowStart: $('[name=windowStart]').value, windowEnd: $('[name=windowEnd]').value,
      shuffle: $('[name=shuffle]').checked, pauseAfterEach: $('[name=pauseAfterEach]').checked, autoDelete: $('[name=autoDelete]').checked,
    });
    const estimate = () => {
      const s = read();
      const n = items.length;
      const lo = (n - 1) * s.minDelayMin + n, hi = (n - 1) * s.maxDelayMin + 2 * n;
      const left = Math.max(0, s.dailyCap - today);
      const parts = [`Durée estimée : ${n > 1 ? `${lo} à ${hi} min` : 'environ 1 à 2 min'}.`];
      const start = VR.startAt(Date.now(), s, () => 0);
      if (start > Date.now() + 60000) parts.push(`Démarrage à ${hhmm(start)} (plage horaire).`);
      if (left === 0) parts.push('<span class="vr-warn">La limite du jour est déjà atteinte : le lot attendra que tu le reprennes.</span>');
      else if (n > left) parts.push(`<span class="vr-warn">Seules ${left} seront faites aujourd’hui, puis le lot se mettra en pause.</span>`);
      $('[data-vr=estimate]').innerHTML = parts.join(' ');
    };
    back.addEventListener('input', estimate);
    estimate();
    $('[data-vr=cancel]').onclick = closeModal;
    back.addEventListener('click', (e) => { if (e.target === back) closeModal(); });
    $('[data-vr=go]').onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      const s = read();
      await chrome.storage.local.set({ [SETTINGS_KEY]: s });
      const r = await sw({ type: 'startQueue', items, settings: s, mode: 'worker' });
      if (!r || !r.ok) {
        $('[data-vr=error]').textContent = (r && r.error) || 'Impossible de démarrer.';
        btn.disabled = false;
        return;
      }
      closeModal();
      exitSelection();
      sideState.collapsed = false;
      sideTick(true);
    };
  }

  // ==================================================== SUIVI DU LOT (#vr-side)
  const sideState = { queue: null, drafts: [], allDrafts: [], collapsed: false, queueActive: false, renderedKey: '' };
  async function loadSide() {
    sideState.queue = await store(QUEUE_KEY, null);
    sideState.allDrafts = await store(DRAFTS_KEY, []);
    sideState.drafts = await activeDrafts();
    sideState.queueActive = !!(sideState.queue && (sideState.queue.state === 'running' || sideState.queue.state === 'paused'));
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !(QUEUE_KEY in changes || DRAFTS_KEY in changes)) return;
    loadSide().then(() => sideTick());
  });
  loadSide().then(() => sideTick(true));

  const STATUS = {
    pending: ['⏳', '', 'en attente'],
    running: ['⟳', 'vr-ok', 'en cours'],
    done: ['✓', 'vr-ok', 'brouillon créé'],
    error: ['✗', 'vr-ko', 'erreur'],
    uncertain: ['?', 'vr-warn', 'résultat incertain'],
    skipped: ['–', '', 'non traitée'],
  };

  // Rendu du suivi : panneau sur ton profil, pastille ailleurs. Appelé chaque seconde (compte à rebours).
  function sideTick(force) {
    if (isJobTab || busy) return;
    autoSweep();
    const q = sideState.queue;
    const onProfile = /^\/member\/\d+/.test(location.pathname) && profile.own;
    const pending = sideState.drafts.filter((d) => !q || !q.items.some((i) => i.id === d.oldId && i.status === 'done'));
    const showQueue = q && q.mode === 'worker';
    if (!showQueue && !(onProfile && pending.length)) { removeEl('vr-side'); removeEl('vr-pill'); return; }
    if (sideState.collapsed || (!onProfile && !document.getElementById('vr-side'))) {
      removeEl('vr-side');
      let pill = document.getElementById('vr-pill');
      if (!pill) {
        pill = document.createElement('button');
        pill.id = 'vr-pill';
        pill.type = 'button';
        pill.className = 'vr-pill';
        pill.onclick = () => { sideState.collapsed = false; removeEl('vr-pill'); renderSide(true); };
        document.body.appendChild(pill);
      }
      pill.textContent = showQueue ? pillText(q) : `🗑 ${plural(pending.length, 'ancienne annonce')} à supprimer`;
      return;
    }
    removeEl('vr-pill');
    renderSide(force);
  }

  function pillText(q) {
    const done = q.items.filter((i) => !['pending', 'running'].includes(i.status)).length;
    if (q.state === 'paused') return `↻ Republication en pause (${done}/${q.items.length})`;
    if (q.state === 'running') return q.current ? `↻ Republication ${done + 1}/${q.items.length}…` : `↻ ${done}/${q.items.length} · suivante dans ${fmtWait(q.nextAt - Date.now())}`;
    return `↻ Republication terminée (${q.items.filter((i) => i.status === 'done').length} brouillons)`;
  }

  // Le panneau n'est reconstruit que si l'état change ; l'avancement d'une photo et le compte
  // à rebours sont mis à jour sur place (sinon un clic sur « Pause » pourrait se perdre).
  function renderSide(force) {
    const q = sideState.queue && sideState.queue.mode === 'worker' ? sideState.queue : null;
    const stable = q && { ...q, items: q.items.map(({ progress, ...i }) => i) };
    const key = JSON.stringify([stable, sideState.allDrafts, itemCache.size, [...deleting]]);
    const el = document.getElementById('vr-side');
    if (el && !force && key === sideState.renderedKey) { updateLive(q); return; }
    sideState.renderedKey = key;
    const ui = panel('vr-side', 'bottom');
    ui.q('min').hidden = false;
    ui.q('min').onclick = () => { sideState.collapsed = true; sideTick(true); };
    ui.q('close').onclick = async () => {
      if (q && (q.state === 'done' || q.state === 'stopped') && !q.current) await sw({ type: 'control', action: 'clear' });
      else { sideState.collapsed = true; sideTick(true); }
    };
    if (q) renderQueue(ui, q);
    else renderDrafts(ui, sideState.drafts);
  }

  function liveStatus(q) {
    if (!q || q.state !== 'running') return null;
    if (q.current) {
      const cur = q.items.find((i) => i.id === q.current.itemId) || {};
      return `En cours : ${cur.progress || 'ouverture de l’annonce…'}`;
    }
    return q.nextAt ? `Prochaine dans ${fmtWait(q.nextAt - Date.now())} (vers ${hhmm(q.nextAt)}).` : null;
  }

  function updateLive(q) {
    const s = document.querySelector('#vr-side [data-vr="status"]');
    const t = liveStatus(q);
    if (s && t && s.textContent !== t) s.textContent = t;
    if (q && q.current) {
      const cur = q.items.find((i) => i.id === q.current.itemId);
      const sub = document.querySelector(`#vr-side [data-vr-row="${q.current.itemId}"] .vr-li-sub`);
      if (cur && sub && cur.progress && sub.textContent !== cur.progress) sub.textContent = cur.progress;
    }
  }

  function renderQueue(ui, q) {
    const total = q.items.length;
    const finished = q.items.filter((i) => !['pending', 'running'].includes(i.status)).length;
    const ok = q.items.filter((i) => i.status === 'done').length;
    ui.title({ running: `Republication · ${finished}/${total}`, paused: 'Republication en pause', done: 'Republication terminée', stopped: 'Republication arrêtée' }[q.state] || 'Republication');
    if (q.state === 'paused') ui.status(q.pauseReason || 'En pause.', true);
    else if (q.state === 'running') ui.status(liveStatus(q) || 'Préparation…');
    else if (q.state === 'done') ui.status(`${plural(ok, 'brouillon')} créé${ok > 1 ? 's' : ''}. Publie-les (Brouillons de ton profil), puis supprime les anciennes.`);
    else ui.status(q.current ? 'Arrêt en cours : l’annonce en cours se termine…' : 'Arrêtée.');
    ui.progress(finished, total);
    ui.body(`<ul class="vr-list">${q.items.map((it) => itemRow(it)).join('')}</ul>`);
    wireRows(ui.el);
    if (q.state === 'running') {
      ui.button('Pause', () => sw({ type: 'control', action: 'pause' }));
      ui.button('Arrêter', () => { if (confirm('Arrêter le lot ? Les annonces déjà traitées gardent leur brouillon.')) sw({ type: 'control', action: 'stop' }); }, 'vr-danger');
    } else if (q.state === 'paused') {
      ui.button('Reprendre', () => sw({ type: 'control', action: 'resume' }), 'vr-primary');
      ui.button('Arrêter', () => { if (confirm('Arrêter le lot ?')) sw({ type: 'control', action: 'stop' }); }, 'vr-danger');
    } else if (!q.current) {
      ui.button('Fermer', () => sw({ type: 'control', action: 'clear' }));
    }
  }

  function renderDrafts(ui, drafts) {
    ui.title('Anciennes annonces à supprimer');
    ui.status('Une fois la nouvelle annonce publiée, supprime l’ancienne pour éviter les doublons.');
    ui.body(`<ul class="vr-list">${drafts.map((d) => itemRow({ id: d.oldId, title: d.title, status: 'done', draftId: d.draftId, hide: true })).join('')}</ul>`);
    wireRows(ui.el);
  }

  const draftRecord = (draftId) => sideState.allDrafts.find((d) => d.draftId === String(draftId)) || null;

  function itemRow(it) {
    const [ico, cls, label] = STATUS[it.status] || ['', '', it.status];
    let sub = esc(it.status === 'running' ? it.progress || label : it.status === 'error' || it.status === 'uncertain' ? it.error || label : label);
    if (it.status === 'done' && it.draftId) {
      const rec = draftRecord(it.draftId);
      const pub = draftPublished(it.draftId);
      sub = `<button type="button" class="vr-link" data-vr-open="${esc(it.draftId)}">${pub ? 'Voir la nouvelle' : 'Ouvrir le brouillon'}</button>`;
      if (rec && rec.deleted) sub += '<span class="vr-ok">ancienne supprimée</span>';
      else if (rec && !rec.dismissed) {
        if (rec.deleteError) sub += `<span class="vr-warn" title="${esc(rec.deleteError)}">suppression auto non faite</span>`;
        const off = pub === false ? 'disabled title="Publie d’abord le brouillon"' : deleting.has(rec.oldId) ? 'disabled' : '';
        sub += `<button type="button" class="vr-link" data-vr-del="${esc(it.draftId)}" ${off}>Supprimer l’ancienne</button>`;
        if (it.hide) sub += `<button type="button" class="vr-link" data-vr-hide="${esc(it.draftId)}">Masquer</button>`;
      }
    }
    return `<li data-vr-row="${esc(it.id)}"><span class="vr-ico ${cls}">${ico}</span><div class="vr-li-main">
      <div class="vr-li-title">${esc(it.title || it.id)}</div><div class="vr-li-sub">${sub}</div></div></li>`;
  }

  function wireRows(root) {
    root.querySelectorAll('[data-vr-open]').forEach((b) => {
      b.onclick = () => window.open(`/items/${b.dataset.vrOpen}${draftPublished(b.dataset.vrOpen) ? '' : '/edit'}`, '_blank', 'noopener');
    });
    root.querySelectorAll('[data-vr-del]').forEach((b) => {
      b.onclick = async () => {
        const rec = draftRecord(b.dataset.vrDel);
        if (rec && !rec.deleted) await deleteOld(rec, b); // le panneau se redessine à la mise à jour
      };
    });
    root.querySelectorAll('[data-vr-hide]').forEach((b) => {
      b.onclick = () => sw({ type: 'dismissDraft', draftId: b.dataset.vrHide });
    });
  }

  // ------------------------------------------------------- requêtes Vinted
  // POST /api/v2/photos (multipart, mêmes champs que le formulaire de Vinted).
  async function uploadPhoto(blob, i, session, headers) {
    const fd = new FormData();
    fd.append('photo[type]', 'item');
    fd.append('photo[file]', blob, `photo_${i + 1}.jpg`);
    fd.append('photo[temp_uuid]', session);
    const r = await fetch('/api/v2/photos', { method: 'POST', headers, body: fd, credentials: 'include' });
    const json = await r.json().catch(() => null);
    if (!r.ok || !json || !json.id) return { ok: false, status: r.ok ? 200 : r.status, error: errorDetail(json) };
    return { ok: true, value: json.id };
  }

  async function send(url, headers, body) {
    const opts = { method: 'POST', headers: { ...headers }, credentials: 'include' };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const r = await fetch(url, opts);
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) {}
    return { ok: r.ok, status: r.status, redirected: r.redirected, json, error: errorDetail(json) };
  }

  function errorDetail(json) {
    if (!json) return null;
    if (Array.isArray(json.errors) && json.errors.length) {
      return json.errors.map((e) => (e && (e.value || e.message || e.field)) || '').filter(Boolean).join(' ; ').slice(0, 160) || json.message || null;
    }
    return json.message || (json.code ? `code ${json.code}` : null);
  }

  function httpMessage(what, r) {
    const s = r.status;
    if (s === 401) return `${what} : session Vinted expirée (401). Reconnecte-toi.`;
    if (s === 403) { sw({ type: 'noteRefusal', what: String(what).replace(/ \(.*$/, ''), status: 403 }); return `${what} : ${VR.REFUSED_403}`; }
    if (s === 429) return `${what} : Vinted demande de ralentir (429). Arrêt, réessaie dans un moment.`;
    return `${what} : échec (${s ? 'HTTP ' + s : 'réseau'}${r.error ? ', ' + r.error : ''}).`;
  }

  // ------------------------------------------------- retraitement photo
  async function processPhoto(dataUrl) {
    const img = await loadImage(dataUrl);
    let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
    const cropPct = rand(0.05, 0.08);
    const dx = Math.round(sw * cropPct), dy = Math.round(sh * cropPct);
    switch (randInt(4)) {
      case 0: sx = dx; sw -= dx; break;
      case 1: sw -= dx; break;
      case 2: sy = dy; sh -= dy; break;
      default: sh -= dy;
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
    const w = Math.round(sw * scale), h = Math.round(sh * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');

    // rotation 0,4–1° + léger sur-cadrage pour ne pas révéler les coins
    const angle = rand(-1, 1) * Math.PI / 180;
    const over = 1.05;
    ctx.fillStyle = '#f3f3f3';
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    ctx.rotate(angle);
    ctx.drawImage(img, sx, sy, sw, sh, -w / 2 * over, -h / 2 * over, w * over, h * over);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // luminosité, contraste, température de couleur
    const brightness = rand(-8, 8), contrast = rand(0.97, 1.03), warm = rand(-6, 6);
    const im = ctx.getImageData(0, 0, w, h), d = im.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = clamp((d[i] - 128) * contrast + 128 + brightness + warm);
      d[i + 1] = clamp((d[i + 1] - 128) * contrast + 128 + brightness);
      d[i + 2] = clamp((d[i + 2] - 128) * contrast + 128 + brightness - warm);
    }
    ctx.putImageData(im, 0, 0);
    const quality = rand(0.85, 0.93);
    return new Promise((res, rej) =>
      canvas.toBlob((b) => (b ? res(b) : rej(new Error('conversion JPEG impossible'))), 'image/jpeg', quality));
  }

  function loadImage(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image illisible')); i.src = src; });
  }

  route();
  setInterval(route, 1000);
})();
