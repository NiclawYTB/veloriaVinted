// Vinted Relist — fonctions pures (aucun accès réseau ni DOM), testées sous Node : npm test
// Formats relevés dans le HAR du 2026-10-18 et la page « Modifier l'annonce » enregistrée :
//  - /items/{id}/edit contient, dans son flux Next.js (self.__next_f, format React Flight),
//    "uploadSessionId", "CSRF_TOKEN", "itemEditModel" (catégorie, marque, couleurs, colis,
//    itemAttributes…) puis "photos".
//  - Un texte de 1024 octets ou plus y est sorti dans une ligne `<id>:T<octets hexa>,<texte>`
//    et remplacé par "$<id>" (vu sur la vraie page) ; un objet peut l'être dans une ligne JSON.
//  - Le brouillon part en POST /api/v2/item_upload/drafts au format de buildDraft().

(function (root) {
  // =================================================== flux Next.js / React Flight
  // Recolle le flux à partir du texte des <script> en ligne de la page.
  function flightFromScripts(texts) {
    const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
    let out = '';
    for (const t of texts) {
      if (!t || t.indexOf('__next_f') === -1) continue;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(t))) { try { out += JSON.parse(m[1]); } catch (_) {} }
    }
    return out;
  }

  // Valeur JSON qui suit le premier "key": trouvé à partir de `from`.
  function jsonAfter(text, key, from) {
    const k = '"' + key + '":';
    const i = text.indexOf(k, from || 0);
    if (i === -1) return null;
    return jsonAt(text, i + k.length);
  }

  // Valeur JSON qui commence exactement à la position p.
  function jsonAt(text, p) {
    if (text[p] !== '{' && text[p] !== '[') {
      const m = /^("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(p, p + 4096));
      return m ? { value: JSON.parse(m[1]), end: p + m[1].length } : null;
    }
    let depth = 0, inStr = false;
    for (let j = p; j < text.length; j++) {
      const c = text[j];
      if (inStr) { if (c === '\\') j++; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '{' || c === '[') depth++;
      else if ((c === '}' || c === ']') && --depth === 0) {
        try { return { value: JSON.parse(text.slice(p, j + 1)), end: j + 1 }; } catch (_) { return null; }
      }
    }
    return null;
  }

  // Avance de n octets UTF-8 dans la chaîne à partir de start ; renvoie l'index atteint.
  function advanceBytes(s, start, n) {
    let bytes = 0, i = start;
    while (bytes < n && i < s.length) {
      const cp = s.codePointAt(i);
      bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      i += cp > 0xffff ? 2 : 1;
    }
    return i;
  }

  // Découpe le flux en lignes `<id>:<données>`. Les lignes à longueur préfixée
  // (`T<hexa>,` = texte) ne finissent pas par un saut de ligne : la suivante suit directement.
  function parseRows(flight) {
    const rows = new Map();
    const n = flight.length;
    let p = 0;
    while (p < n) {
      if (flight[p] === '\n') { p++; continue; }
      let q = p;
      while (q < n && q - p < 12 && /[0-9a-f]/.test(flight[q])) q++;
      if (q === p || flight[q] !== ':') {
        const nl = flight.indexOf('\n', p);
        if (nl === -1) break;
        p = nl + 1;
        continue;
      }
      const id = flight.slice(p, q);
      const r = q + 1;
      const lm = /^[TAOoUSsLlGgMmVB]([0-9a-f]+),/.exec(flight.slice(r, r + 24));
      if (lm) {
        const start = r + lm[0].length;
        const end = advanceBytes(flight, start, parseInt(lm[1], 16));
        if (flight[r] === 'T') rows.set(id, { text: flight.slice(start, end) });
        p = end;
        continue;
      }
      const nl = flight.indexOf('\n', r);
      const stop = nl === -1 ? n : nl;
      rows.set(id, { raw: flight.slice(r, stop) });
      p = stop + 1;
    }
    return rows;
  }

  function rowValue(row) {
    if (!row) return { found: false };
    if (row.text !== undefined) return { found: true, value: row.text };
    if (/^[{["\-0-9tfn]/.test(row.raw)) {
      try { return { found: true, value: JSON.parse(row.raw) }; } catch (_) {}
    }
    return { found: false };
  }

  // Conventions React : "$undefined" = absent, "$$x" = la chaîne "$x", "$<hexa>" = référence
  // à une autre ligne. Une référence introuvable devient null et son chemin est noté.
  function decode(v, ctx, path, depth) {
    if (typeof v === 'string') {
      if (v === '$undefined') return null;
      if (v.startsWith('$$')) return v.slice(1);
      const m = /^\$([0-9a-f]+)$/.exec(v);
      if (!m) return v;
      if (!ctx.rows) ctx.rows = parseRows(ctx.flight);
      const r = rowValue(ctx.rows.get(m[1]));
      if (r.found && depth < 8) return decode(r.value, ctx, path, depth + 1);
      ctx.unresolved.push(path);
      return null;
    }
    if (Array.isArray(v)) return v.map((x, i) => decode(x, ctx, `${path}[${i}]`, depth));
    if (v && typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v)) o[k] = decode(v[k], ctx, path ? `${path}.${k}` : k, depth);
      return o;
    }
    return v;
  }

  // Simple nettoyage sans flux (pour les tests et les valeurs déjà résolues).
  function clean(v) {
    return decode(v, { flight: '', rows: new Map(), unresolved: [] }, '', 0);
  }

  // { model, photos, uploadSessionId, csrfToken, unresolved }, ou null si la page n'a pas d'article.
  function readEditPage(flight) {
    if (!flight) return null;
    const m = jsonAfter(flight, 'itemEditModel');
    if (!m || !m.value || typeof m.value !== 'object' || Array.isArray(m.value)) return null;
    const ctx = { flight, rows: null, unresolved: [] };
    const model = decode(m.value, ctx, '', 0);
    const ph = jsonAfter(flight, 'photos', m.end); // la liste suit itemEditModel et parcelModel
    const photos = ph && Array.isArray(ph.value)
      ? decode(ph.value, ctx, 'photos', 0).filter((p) => p && p.id && typeof p.url === 'string')
      : [];
    const sess = jsonAfter(flight, 'uploadSessionId');
    const csrf = jsonAfter(flight, 'CSRF_TOKEN');
    return {
      model,
      photos,
      uploadSessionId: sess && typeof sess.value === 'string' ? sess.value : null,
      csrfToken: csrf && typeof csrf.value === 'string' ? csrf.value : null,
      unresolved: ctx.unresolved,
    };
  }

  // Modifications demandées pour le nouveau brouillon (suggestions de l'IA acceptées) : titre, description, prix.
  // Tout le reste vient de l'annonce. Une valeur invalide est ignorée, jamais tronquée.
  function cleanEdits(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const e = {};
    const t = typeof raw.title === 'string' ? raw.title.replace(/\s+/g, ' ').trim() : '';
    if (t && t.length <= 100) e.title = t;
    const d = typeof raw.description === 'string' ? raw.description.replace(/\r\n?/g, '\n').trim() : '';
    if (d && d.length <= 2000) e.description = d;
    const p = Number(raw.price);
    if (raw.price != null && Number.isFinite(p) && p >= 1 && p <= 100000) e.price = Math.round(p * 100) / 100;
    return Object.keys(e).length ? e : null;
  }
  function applyEdits(model, raw) {
    const e = cleanEdits(raw);
    return e ? { ...model, ...e } : model;
  }

  // ======================================================================= brouillon
  const nz = (v) => (v === undefined ? null : v);

  // Corps de POST /api/v2/item_upload/drafts, clés dans l'ordre du site.
  function buildDraft(model, photoIds, sessionId) {
    const brand = model.brand || null;
    return {
      draft: {
        id: null,
        currency: model.currency || 'EUR',
        temp_uuid: sessionId,
        title: model.title || '',
        description: model.description || '',
        brand_id: nz(model.brandId != null ? model.brandId : brand && brand.id),
        brand: (brand && brand.title) || null,
        catalog_id: nz(model.catalogId),
        isbn: nz(model.isbn),
        is_unisex: !!model.isUnisex,
        ai_photo: !!model.isAiPhoto,
        price: nz(model.price),
        package_size_id: nz(model.packageSizeId),
        shipment_prices: {
          domestic: nz(model.domesticShipmentPrice),
          international: nz(model.internationalShipmentPrice),
        },
        color_ids: Array.isArray(model.colorIds) ? model.colorIds : [],
        assigned_photos: photoIds.map((id) => ({
          id, orientation: 0, ai_detected: false, digital_source_type: [], c2pa_read_error: 'other',
        })),
        measurement_length: nz(model.measurementLength),
        measurement_width: nz(model.measurementWidth),
        item_attributes: (model.itemAttributes || []).map((a) => ({ code: a.code, ids: a.ids || [] })),
        manufacturer: nz(model.manufacturer),
        manufacturer_labelling: nz(model.manufacturerLabel),
      },
      parcel: null,
      upload_session_id: sessionId,
    };
  }

  // Corps de POST /api/v2/item_upload/drafts/{id}/completion (publication d'un brouillon), clés dans
  // l'ordre du site, d'après le HAR du 18/12 : le brouillon tel qu'il est sur sa page « Modifier ».
  function buildCompletion(model, photos, sessionId, draftId) {
    const brand = model.brand || null;
    return {
      draft: {
        id: Number(draftId),
        currency: model.currency || 'EUR',
        temp_uuid: sessionId,
        title: model.title || '',
        description: model.description || '',
        brand_id: nz(model.brandId != null ? model.brandId : brand && brand.id),
        brand: (brand && brand.title) || null,
        catalog_id: nz(model.catalogId),
        isbn: nz(model.isbn),
        imei: nz(model.imei),
        price: nz(model.price),
        package_size_id: nz(model.packageSizeId),
        shipment_prices: { domestic: nz(model.domesticShipmentPrice) },
        color_ids: Array.isArray(model.colorIds) ? model.colorIds : [],
        assigned_photos: photos.map((p) => ({ id: p.id, orientation: Number(p.orientation) || 0 })),
        measurement_length: nz(model.measurementLength),
        measurement_width: nz(model.measurementWidth),
        item_attributes: (model.itemAttributes || []).map((a) => ({ code: a.code, ids: a.ids || [] })),
        manufacturer: nz(model.manufacturer),
        manufacturer_labelling: nz(model.manufacturerLabel),
      },
      push_up: false,
      parcel: null,
      upload_session_id: sessionId,
    };
  }

  // Grande taille (full_size_url captée sur la penderie) si on l'a, sinon la f800 de la page.
  function pickPhotoUrl(photo, fullSize) {
    return (fullSize && fullSize[photo.id]) || photo.url;
  }

  // ======================================================================= requêtes
  // Refus ou limite de Vinted : on s'arrête, on met tout en pause et on prévient.
  function isFatalStatus(status) {
    return status === 401 || status === 403 || status === 429;
  }

  // Seules une coupure réseau (0) ou une erreur serveur (5xx) méritent un nouvel essai.
  function isTransientStatus(status) {
    return status === 0 || status >= 500;
  }

  // fn(essai) → { ok, status?, value?, error? }. Réessaie uniquement les échecs passagers.
  async function retry(fn, { tries = 3, wait = (ms) => new Promise((r) => setTimeout(r, ms)), delays = [1500, 4000] } = {}) {
    let last = { ok: false, status: 0 };
    for (let i = 0; i < tries; i++) {
      try { last = await fn(i); } catch (e) { last = { ok: false, status: 0, error: String((e && e.message) || e) }; }
      if (last.ok) return last;
      if (isFatalStatus(last.status)) return { ...last, fatal: true };
      if (!isTransientStatus(last.status)) return last;
      if (i < tries - 1) await wait(delays[Math.min(i, delays.length - 1)]);
    }
    return last;
  }

  // En-têtes des appels /api/v2. Le CSRF écrit dans la page est celui qu'envoie le site
  // (vérifié sur le HAR) ; x-anon-id = cookie anon_id. Les en-têtes captés servent de secours.
  function apiHeaders(captured, pageCsrf, anonCookie) {
    const h = { Accept: 'application/json, text/plain, */*' };
    const csrf = pageCsrf || (captured && captured['x-csrf-token']);
    const anon = anonCookie || (captured && captured['x-anon-id']);
    if (csrf) h['x-csrf-token'] = csrf;
    if (anon) h['x-anon-id'] = anon;
    if (captured && captured.locale) h.locale = captured.locale;
    return h;
  }

  // ======================================================================= garde-fous
  const dayKey = (ms) => { const d = new Date(ms); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

  // Nombre de republications faites aujourd'hui (heure locale).
  function countToday(history, now) {
    const k = dayKey(now);
    return history.filter((h) => h && h.at && dayKey(Date.parse(h.at)) === k).length;
  }

  // Republications du jour et dernière republication de cette annonce.
  function guardInfo(history, id, now) {
    const prev = history.filter((h) => h.id === id).sort((a, b) => (b.at || '').localeCompare(a.at || ''))[0] || null;
    return { todayCount: countToday(history, now), prev, daysSincePrev: prev ? (now - Date.parse(prev.at)) / 864e5 : null };
  }

  // ======================================================================= réglages / calendrier
  const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
  const pad = (n) => String(n).padStart(2, '0');
  function normTime(v, d) {
    const m = HHMM.exec(String(v == null ? '' : v).trim());
    return m ? `${pad(Number(m[1]))}:${m[2]}` : d;
  }

  // Réglages du formulaire, bornés : au moins 1 min entre deux republications, 50 par jour au plus.
  function normalizeSettings(raw) {
    const r = raw || {};
    const num = (v, d) => { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? d : n; };
    const minDelayMin = Math.min(240, Math.max(1, Math.round(num(r.minDelayMin, 3))));
    const maxDelayMin = Math.min(240, Math.max(minDelayMin, Math.round(num(r.maxDelayMin, 7))));
    return {
      minDelayMin,
      maxDelayMin,
      dailyCap: Math.min(50, Math.max(1, Math.round(num(r.dailyCap, 8)))),
      windowOn: !!r.windowOn,
      windowStart: normTime(r.windowStart, '09:00'),
      windowEnd: normTime(r.windowEnd, '22:00'),
      shuffle: r.shuffle === undefined ? true : !!r.shuffle,
      pauseAfterEach: !!r.pauseAfterEach,
      autoDelete: !!r.autoDelete,
    };
  }

  // Anciennes annonces à supprimer d'elles-mêmes : l'utilisateur l'a demandé pour ce lot (autoDelete),
  // la nouvelle annonce est VUE en ligne (published === true, jamais sur un doute), rien n'a déjà été tenté.
  // publishedOf(draftId) → true (en ligne), false (encore brouillon), null (inconnu).
  function autoDeleteCandidates(drafts, publishedOf, now, keepDays) {
    const limit = now - keepDays * 864e5;
    return (Array.isArray(drafts) ? drafts : []).filter((d) => d && d.autoDelete && !d.deleted && !d.dismissed && !d.deleteError
      && d.at > limit && publishedOf(String(d.draftId)) === true);
  }

  const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

  // L'heure locale de `ms` est-elle dans la plage [début, fin) ? Gère les plages de nuit.
  function withinWindow(ms, start, end) {
    const d = new Date(ms);
    const m = d.getHours() * 60 + d.getMinutes();
    const s = toMin(start), e = toMin(end);
    if (s === e) return true;
    return s < e ? m >= s && m < e : m >= s || m < e;
  }

  // Prochaine ouverture de la plage à partir de `ms`.
  function nextWindowOpen(ms, start) {
    const [h, m] = start.split(':').map(Number);
    const d = new Date(ms);
    d.setHours(h, m, 0, 0);
    if (d.getTime() < ms) d.setDate(d.getDate() + 1);
    return d.getTime();
  }

  // Heure de la prochaine republication : délai aléatoire, repoussé à l'ouverture de la plage.
  function nextRunAt(now, s, rand) {
    let t = now + Math.round((s.minDelayMin + rand() * (s.maxDelayMin - s.minDelayMin)) * 60000);
    if (s.windowOn && !withinWindow(t, s.windowStart, s.windowEnd)) {
      t = nextWindowOpen(t, s.windowStart) + Math.floor(rand() * 5) * 60000;
    }
    return t;
  }

  // Tout de suite, sauf hors plage horaire.
  function startAt(now, s, rand) {
    if (s.windowOn && !withinWindow(now, s.windowStart, s.windowEnd)) {
      return nextWindowOpen(now, s.windowStart) + Math.floor(rand() * 5) * 60000;
    }
    return now;
  }

  // Nouveau lot ou reprise après une pause : jamais avant le délai réglé depuis la
  // dernière republication (sinon une pause/reprise ferait sauter le délai anti-blocage).
  function resumeAt(now, lastAt, s, rand) {
    const earliest = lastAt ? lastAt + Math.round((s.minDelayMin + rand() * (s.maxDelayMin - s.minDelayMin)) * 60000) : now;
    return startAt(Math.max(now, earliest), s, rand);
  }

  // ======================================================================= file d'attente
  // État complet d'un lot de republications (stocké par le service worker).
  function createQueue({ runId, items, settings, mode, tabId, now, rand }) {
    const list = items.map((it) => ({ ...it, status: 'pending', draftId: null, error: null, startedAt: null, finishedAt: null }));
    if (settings.shuffle) {
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    }
    return { runId, createdAt: now, state: 'running', mode, tabId, workerTabId: null, settings, items: list, current: null, nextAt: now, pauseReason: null };
  }

  function nextPending(queue) {
    return queue.items.find((it) => it.status === 'pending') || null;
  }

  function startItem(queue, itemId, tabId, now) {
    return {
      ...queue,
      items: queue.items.map((it) => (it.id === itemId ? { ...it, status: 'running', startedAt: now, error: null } : it)),
      current: { itemId, tabId, startedAt: now, reloaded: false, draftSentAt: null },
      nextAt: null,
    };
  }

  const paused = (q, reason) => ({ queue: { ...q, state: 'paused', pauseReason: reason, nextAt: null }, action: 'pause' });

  // Résultat d'une annonce → { queue, action: 'next'|'pause'|'finish'|'stopped'|'ignore', nextAt? }
  function applyResult(queue, result, { now, todayCount, rand }) {
    if (!queue.current || queue.current.itemId !== result.itemId) return { queue, action: 'ignore' };
    const status = result.ok ? 'done' : result.uncertain ? 'uncertain' : 'error';
    let title = '';
    const items = queue.items.map((it) => {
      if (it.id !== result.itemId) return it;
      title = it.title || it.id;
      return {
        ...it, status, finishedAt: now,
        draftId: result.draftId != null ? String(result.draftId) : it.draftId,
        error: result.ok ? null : result.error || 'erreur inconnue',
        photos: result.photos != null ? result.photos : it.photos,
        carried: result.carried || it.carried,
      };
    });
    const consecutiveErrors = result.ok ? 0 : (queue.consecutiveErrors || 0) + 1;
    const q = { ...queue, items, current: null, consecutiveErrors };
    if (q.state === 'stopped') return { queue: q, action: 'stopped' };
    if (result.fatal) return paused(q, `${result.error || 'Vinted a refusé la requête'} Tout est en pause.`);
    if (result.uncertain) {
      return paused(q, `Résultat incertain pour « ${title} » : un brouillon a peut-être été créé. Vérifie tes brouillons avant de reprendre.`);
    }
    if (!nextPending(q)) return { queue: { ...q, state: 'done', nextAt: null, pauseReason: null }, action: 'finish' };
    if (q.state === 'paused') return { queue: q, action: 'pause' };
    if (result.ok && q.settings.pauseAfterEach) {
      return paused(q, `Brouillon créé pour « ${title} ». Vérifie-le, puis reprends le lot pour passer au suivant.`);
    }
    if (consecutiveErrors >= 2) {
      return paused(q, `${consecutiveErrors} échecs de suite (dernier : ${result.error || 'erreur inconnue'}). Tout est en pause : vérifie avant de reprendre.`);
    }
    if (todayCount >= q.settings.dailyCap) {
      return paused(q, `Limite du jour atteinte (${todayCount}/${q.settings.dailyCap}). Reprends demain ou augmente la limite.`);
    }
    const nextAt = nextRunAt(now, q.settings, rand);
    return { queue: { ...q, nextAt }, action: 'next', nextAt };
  }

  // Refus 403 de Vinted (publication, suppression, brouillon, lecture). Le site passe maintenant par
  // core.vinted.fr avec un en-tête de sécurité que l'extension n'envoie pas (et ne fabrique pas) :
  // si les refus se répètent alors que le site marche, c'est sans doute ça. On n'insiste jamais.
  const REFUSED_403 = 'Vinted a refusé (403). Ouvre vinted.fr : s’il y a un captcha, résous-le et attends avant de réessayer. Si ça se répète alors que le site marche normalement, Vinted a sans doute changé sa protection : fais-le à la main sur Vinted et envoie une nouvelle capture HAR pour mettre l’extension à jour.';

  // Journal des refus (vr_refusals) : 20 au plus, 7 jours au plus.
  function noteRefusal(list, entry, now) {
    const keep = (Array.isArray(list) ? list : []).filter((r) => r && r.at > now - 7 * 864e5);
    keep.push({ at: now, what: String((entry && entry.what) || 'Requête').slice(0, 60), status: Number(entry && entry.status) || 403 });
    return keep.slice(-20);
  }
  // Bandeau du panel : refus des dernières 24 h non encore lus (après « Compris »).
  function refusalSummary(list, seenAt, now) {
    const recent = (Array.isArray(list) ? list : []).filter((r) => r && r.at > now - 864e5 && r.at > (Number(seenAt) || 0));
    if (!recent.length) return null;
    return { count: recent.length, since: Math.min(...recent.map((r) => r.at)), what: [...new Set(recent.map((r) => r.what))].slice(0, 4) };
  }

  // Couverture « studio » par IA (Replicate, avec TA clé, à ta demande) : seule la photo de couverture
  // est refaite, les vraies photos restent derrière. Décors repris de Photo Studio AI
  // (NiclawYTB/photo-studio-ai, lib/promptOptions.js). Consignes écrites selon les conseils FLUX Kontext
  // (replicate.com/black-forest-labs/flux-kontext-pro) : une instruction directe (« Change… while keeping… »),
  // l'objet nommé précisément (le titre de l'annonce), et la liste explicite de ce qui ne doit pas bouger.
  const STUDIO_MODELS = { standard: 'black-forest-labs/flux-kontext-pro', max: 'black-forest-labs/flux-kontext-max' };
  const STUDIO_MODEL = STUDIO_MODELS.standard;
  const STUDIO_UPSCALE = 'recraft-ai/recraft-crisp-upscale'; // « Netteté + » : agrandit et rend net le résultat
  const SAME_VIEW = 'Keep the item in the exact same position, angle, framing and proportions as in the source photo; maintain the original composition.';
  const STUDIO_BACKGROUNDS = [
    { id: 'blanc', group: 'Fond', label: 'Fond blanc studio', scene: 'a seamless pure white studio backdrop (#FFFFFF), with a soft natural contact shadow under the item', support: SAME_VIEW },
    { id: 'gris', group: 'Fond', label: 'Fond gris clair', scene: 'a seamless light grey studio backdrop with a subtle vertical gradient and a soft natural shadow', support: SAME_VIEW },
    { id: 'bois', group: 'Fond', label: 'Table en bois clair', scene: 'a light natural oak table top against a soft off-white wall, with a gentle natural shadow', support: SAME_VIEW },
    { id: 'noir', group: 'Objet', label: 'Fond noir premium', scene: 'a deep matte-black seamless studio backdrop, perfectly even, with a subtle soft reflection under the item for a premium look', support: SAME_VIEW },
    { id: 'bureau', group: 'Objet', label: 'Sur un bureau', scene: 'a tidy modern desk with a few minimal, tasteful decorative objects softly blurred in the background; warm, cosy lifestyle ambiance',
      support: 'Place the item upright and stable on the desk surface, shown from a flattering eye-level three-quarter angle (NOT a flat top-down view), with a subtle soft reflection or shadow below it.' },
    { id: 'vegetal', group: 'Objet', label: 'Devant des plantes', scene: 'a dense wall of green foliage (ferns, monstera leaves) softly out of focus with creamy bokeh',
      support: 'Place the item on a small smooth pedestal in front of the foliage, upright and stable, shown from an eye-level three-quarter angle, with a subtle soft reflection just below it.' },
    { id: 'tapis', group: 'À plat', label: 'À plat sur tapis crème', worn: true, scene: 'a soft cream-coloured woven rug seen from directly above',
      support: 'Present the item laid flat, neatly smoothed and symmetrical, photographed straight from directly above (top-down flat lay), filling most of the frame with a little even margin.' },
    { id: 'cintre', group: 'Suspendu', label: 'Sur cintre, mur blanc', worn: true, scene: 'a plain warm-white wall, the item hanging on a simple light wooden hanger',
      support: 'Present the item hanging naturally on the wooden hanger, straight and centred, photographed from the front at eye level, with natural folds and a soft shadow on the wall.' },
    { id: 'mannequin_invisible', group: 'Mannequin', label: 'Mannequin invisible', worn: true, scene: 'a clean seamless pure white studio background',
      support: 'Present the garment WORN on an invisible (ghost) mannequin: filled out in a natural 3D body shape, standing upright and vertical, photographed straight from the front at eye level. NOT laid flat, NOT a top-down view, no visible mannequin, person or support.' },
    { id: 'mannequin_buste', group: 'Mannequin', label: 'Buste de couture', worn: true, scene: 'a clean seamless light studio background',
      support: 'Present the garment WORN on a neutral matte light-grey dressmaker bust mannequin, standing upright, photographed straight from the front at eye level. NOT laid flat, NOT a top-down view.' },
    { id: 'mannequin_complet', group: 'Mannequin', label: 'Mannequin complet', worn: true, scene: 'a clean seamless light studio background',
      support: 'Present the garment WORN on a full neutral matte mannequin without a face, standing upright, photographed straight from the front, whole mannequin in frame. NOT laid flat, NOT a top-down view.' },
  ];
  // Type d'objet deviné au titre, pour protéger ce qui compte (écran et ports d'une console, semelle d'une basket…).
  const KIND_RULES = [
    ['electronique', /(?<![\p{L}\d])(console|playstation|ps[1-5]|psp|ps vita|xbox|nintendo|switch|wii|game ?boy|gameboy|3?ds|sega|manette|joy-?con|iphone|smartphone|samsung galaxy|pixel|tablette|ipad|kindle|casque|airpods|écouteurs|ecouteurs|enceinte|macbook|pc portable|ordinateur|clavier|souris|montre connectée|apple watch|appareil photo|canon|nikon|sony alpha|gopro|drone|jeu vidéo|jeu video|jeux vidéo|cartouche|lego)(?![\p{L}\d])/iu],
    ['chaussures', /(?<![\p{L}\d])(baskets?|sneakers?|chaussures?|bottes?|bottines?|boots|escarpins?|sandales?|mocassins?|derbies|jordan|air max|air force|dunk|yeezy|new balance|converse|vans|tongs)(?![\p{L}\d])/iu],
  ];
  const studioKind = (title) => (KIND_RULES.find(([, re]) => re.test(String(title || ''))) || ['vetement'])[0];
  const KIND_RULE_TEXT = {
    vetement: 'CRITICAL — the garment must stay 100% identical to the source photo: exact same shape, size and proportions, exact same colours and shades, fabric, knit and texture, prints and patterns, every logo, label, tag and piece of text (same letters, same position), buttons, zips, seams and stitching, and any wear, pilling, marks or defects.',
    chaussures: 'CRITICAL — the shoes must stay 100% identical to the source photo: exact same model, shape and proportions, exact same colours, materials (leather, suede, mesh, rubber), laces, sole and its pattern, stitching, every logo, label and piece of text, and any creases, scuffs, dirt or wear.',
    electronique: 'CRITICAL — the product must stay 100% identical to the source photo: exact same model, shape and proportions, colours, materials and finish, every button, port, slot and connector, screen content, logos, labels, stickers and printed text (same letters, same position), and any scratches, scuffs, dents or wear. If it is boxed or a game, keep the box art and every printed text exactly as is.',
  };
  const studioBackground = (id) => STUDIO_BACKGROUNDS.find((b) => b.id === id) || STUDIO_BACKGROUNDS[0];
  // Titre de l'annonce → nom de l'objet pour l'IA (pas de guillemets, pas de retours à la ligne, court).
  const studioSubject = (title) => String(title || '').replace(/["“”«»\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  // Ce que l'aperçu dit à l'utilisateur sur le type détecté et le décor réellement utilisé.
  function studioNote(bgId, title) {
    const kind = studioKind(title);
    const asked = studioBackground(bgId);
    const label = { electronique: '🎮 Objet / électronique détecté', chaussures: '👟 Chaussures détectées', vetement: '👕 Vêtement détecté' }[kind];
    return kind === 'electronique' && asked.worn ? `${label} : fond blanc à la place de « ${asked.label} ».` : `${label}.`;
  }
  function studioPrompt(bgId, opts = {}) {
    const kind = studioKind(opts.title);
    // Un mannequin, un cintre ou un tapis n'a pas de sens pour un objet : fond blanc à la place.
    const bg = kind === 'electronique' && studioBackground(bgId).worn ? STUDIO_BACKGROUNDS[0] : studioBackground(bgId);
    const name = studioSubject(opts.title);
    const item = name ? `the item (a "${name}")` : 'the item';
    const extra = String(opts.extra || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
    return [
      `Change the background and presentation of this product photo to ${bg.scene}, while keeping ${item} exactly the same.`,
      KIND_RULE_TEXT[kind] + ' Do NOT recolour, restyle, redesign, add, remove or "improve" any part of it.'
        + (bg.worn ? ' Only its presentation may change, as described below; its design stays exactly the same.' : ''),
      bg.support,
      'Lighting: soft, even, diffused professional studio light from the front and above, true-to-life colours with neutral white balance, no colour cast, no harsh glare.',
      'Image quality: tack-sharp focus across the whole item, crisp fine details — ' + (kind === 'electronique' ? 'edges, buttons, ports and printed text' : kind === 'chaussures' ? 'materials, stitching, laces and sole' : 'fabric weave, knit, stitching and edges') + ' clearly visible — high resolution, natural photographic texture. No blur, no motion blur, no soft focus, no depth-of-field blur on the item, no over-smoothing, no plastic or CGI look, no noise.',
      'Clean the scene only: remove dust, lint, hair and stray threads from the background and surface.',
      'Do not add any text, watermark, logo, frame, border, hands, people, props or extra objects.',
      extra ? `Additional request from the seller (only if it does not change the item itself): ${extra}` : '',
    ].filter(Boolean).join(' ');
  }
  // Compteur des générations du mois (ce que tu paies chez Replicate) : remis à zéro chaque mois.
  function studioUsage(usage, kind, now) {
    const d = new Date(now);
    const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const u = usage && usage.month === month ? { ...usage } : { month, standard: 0, max: 0, sharpen: 0 };
    if (kind) u[kind] = (Number(u[kind]) || 0) + 1;
    return u;
  }
  function studioUsageText(usage, now) {
    const u = studioUsage(usage, null, now);
    const covers = u.standard + u.max;
    if (!covers && !u.sharpen) return 'Aucune génération ce mois-ci.';
    const parts = [`${covers} couverture${covers > 1 ? 's' : ''} générée${covers > 1 ? 's' : ''} ce mois-ci`];
    if (u.max) parts.push(`dont ${u.max} en qualité Max`);
    if (u.sharpen) parts.push(`${u.sharpen} Netteté +`);
    return parts.join(', ') + '.';
  }

  // Message clair pour une réponse de l'API Replicate (https://replicate.com/docs/reference/http).
  function replicateError(status, json) {
    const detail = json && (json.detail || json.error || json.title);
    if (status === 401 || status === 403) return 'Clé Replicate refusée : vérifie-la sur replicate.com/account/api-tokens.';
    if (status === 402) return 'Crédit Replicate épuisé : ajoute du crédit sur replicate.com/account/billing.';
    if (status === 429) return 'Replicate demande de ralentir (429) : réessaie dans une minute.';
    if (status === 422) return `Photo refusée par le modèle${detail ? ' (' + String(detail).slice(0, 120) + ')' : ''}.`;
    return `Replicate : échec${status ? ' HTTP ' + status : ' réseau'}${detail ? ' (' + String(detail).slice(0, 120) + ')' : ''}.`;
  }

  const api = {
    STUDIO_MODEL, STUDIO_MODELS, STUDIO_UPSCALE, STUDIO_BACKGROUNDS, studioPrompt, studioSubject, studioKind, studioNote, studioUsage, studioUsageText, replicateError,
    REFUSED_403, noteRefusal, refusalSummary,
    flightFromScripts, jsonAfter, parseRows, clean, readEditPage, buildDraft, buildCompletion, pickPhotoUrl,
    isFatalStatus, isTransientStatus, retry, apiHeaders, countToday, guardInfo,
    normalizeSettings, autoDeleteCandidates, cleanEdits, applyEdits, withinWindow, nextRunAt, startAt, resumeAt, createQueue, nextPending, startItem, applyResult,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VRLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
