// Tests des fonctions pures de lib.js (lecture de la page « Modifier », brouillon, file d'attente).
// Lancer : npm test
// Test sur une vraie page enregistrée (facultatif) :
//   VR_EDIT_HTML="C:\Users\ptitp\Downloads\Modifier l'annonce _ Vinted.html" npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const VR = require('../lib.js');
const { pageHtml, flight, flightWithRows, MODEL, PHOTOS, SESSION, LONG_DESCRIPTION } = require('./fixture.js');

const scriptsOf = (html) => [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const readHtml = (html) => VR.readEditPage(VR.flightFromScripts(scriptsOf(html)));
const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime(); // heure locale
const noWait = { wait: async () => {} };

// ------------------------------------------------------------ lecture de la page
test('flightFromScripts recolle les morceaux dans l’ordre et ignore le reste', () => {
  const f = VR.flightFromScripts(scriptsOf(pageHtml()));
  assert.ok(f.includes('"itemEditModel":'));
  assert.ok(!f.includes('window.dataLayer'));
  assert.ok(f.indexOf('"uploadData"') < f.indexOf('"itemEditModel"'));
});

test('readEditPage lit l’article, toutes ses photos, la session et le CSRF', () => {
  const page = readHtml(pageHtml());
  assert.equal(page.model.id, MODEL.id);
  assert.equal(page.model.catalogId, 3025);
  assert.equal(page.model.brandId, 272284);
  assert.deepEqual(page.model.itemAttributes, MODEL.itemAttributes);
  assert.equal(page.model.description, MODEL.description, 'guillemets, accolades, retours à la ligne intacts');
  assert.equal(page.model.sizeId, null, '"$undefined" devient null');
  assert.equal(page.model.manufacturerLabel, '$5 promo', '"$$…" est un texte, pas une référence');
  assert.equal(page.photos.length, PHOTOS.length, 'toutes les photos, pas le leurre placé avant');
  assert.deepEqual(page.photos.map((p) => p.id), PHOTOS.map((p) => p.id));
  assert.equal(page.uploadSessionId, SESSION);
  assert.equal(page.csrfToken, 'csrf-de-test');
  assert.deepEqual(page.unresolved, []);
});

test('readEditPage résout un texte long sorti en ligne T (octets, pas caractères)', () => {
  assert.ok(Buffer.byteLength(LONG_DESCRIPTION) >= 1024);
  const page = readHtml(pageHtml({ ...MODEL, description: LONG_DESCRIPTION }));
  assert.equal(page.model.description, LONG_DESCRIPTION);
  assert.equal(page.model.title, MODEL.title, 'la ligne T ne déborde pas sur la suite');
  assert.deepEqual(page.unresolved, []);
});

test('readEditPage résout un objet sorti dans une ligne JSON à part', () => {
  const f = flightWithRows();
  assert.ok(f.includes('"brand":"$7b"'), 'la marque est bien une référence dans le flux de test');
  const page = VR.readEditPage(f);
  assert.deepEqual(page.model.brand, MODEL.brand);
});

test('readEditPage signale une référence introuvable au lieu de l’envoyer', () => {
  const page = VR.readEditPage(flight({ ...MODEL, description: '$99' }));
  assert.equal(page.model.description, null);
  assert.deepEqual(page.unresolved, ['description']);
});

test('readEditPage renvoie null sans itemEditModel', () => {
  assert.equal(VR.readEditPage('0:{"autre":1}'), null);
  assert.equal(VR.readEditPage(''), null);
});

// ------------------------------------------------------------ brouillon
test('buildDraft reproduit exactement le format envoyé par le site', () => {
  const page = readHtml(pageHtml());
  const body = VR.buildDraft(page.model, [111, 222], SESSION);
  // Ordre et noms des clés relevés dans le HAR du 2026-10-18 (POST /api/v2/item_upload/drafts).
  assert.deepEqual(Object.keys(body), ['draft', 'parcel', 'upload_session_id']);
  assert.deepEqual(Object.keys(body.draft), ['id', 'currency', 'temp_uuid', 'title', 'description', 'brand_id', 'brand',
    'catalog_id', 'isbn', 'is_unisex', 'ai_photo', 'price', 'package_size_id', 'shipment_prices', 'color_ids',
    'assigned_photos', 'measurement_length', 'measurement_width', 'item_attributes', 'manufacturer', 'manufacturer_labelling']);
  const d = body.draft;
  assert.equal(d.id, null);
  assert.equal(d.temp_uuid, SESSION);
  assert.equal(body.upload_session_id, SESSION);
  assert.equal(body.parcel, null);
  assert.equal(d.title, MODEL.title);
  assert.equal(d.description, MODEL.description);
  assert.equal(d.brand_id, 272284);
  assert.equal(d.brand, 'PlayStation');
  assert.equal(d.catalog_id, 3025);
  assert.equal(d.price, 21);
  assert.equal(d.package_size_id, 8);
  assert.deepEqual(d.color_ids, [12, 1]);
  assert.deepEqual(d.shipment_prices, { domestic: null, international: null });
  assert.deepEqual(d.item_attributes, [{ code: 'video_game_platform', ids: [1280] }, { code: 'condition', ids: [2] }]);
  assert.deepEqual(d.assigned_photos, [
    { id: 111, orientation: 0, ai_detected: false, digital_source_type: [], c2pa_read_error: 'other' },
    { id: 222, orientation: 0, ai_detected: false, digital_source_type: [], c2pa_read_error: 'other' },
  ]);
});

test('buildDraft prend la marque dans brand quand brandId manque', () => {
  const d = VR.buildDraft({ brand: { id: 88, title: 'Ralph Lauren' } }, [], SESSION).draft;
  assert.equal(d.brand_id, 88);
  assert.equal(d.brand, 'Ralph Lauren');
  assert.equal(d.currency, 'EUR');
  assert.deepEqual(d.item_attributes, []);
});

test('pickPhotoUrl préfère la grande taille quand on l’a', () => {
  assert.equal(VR.pickPhotoUrl({ id: 5, url: 'f800' }, { 5: 'full' }), 'full');
  assert.equal(VR.pickPhotoUrl({ id: 6, url: 'f800' }, { 5: 'full' }), 'f800');
  assert.equal(VR.pickPhotoUrl({ id: 6, url: 'f800' }), 'f800');
});

// ------------------------------------------------------------ requêtes
test('isFatalStatus : refus et limites de Vinted (401/403/429)', () => {
  for (const s of [401, 403, 429]) assert.equal(VR.isFatalStatus(s), true);
  for (const s of [0, 400, 422, 500, 502]) assert.equal(VR.isFatalStatus(s), false);
});

test('isTransientStatus : seulement coupure réseau et erreurs serveur', () => {
  for (const s of [0, 500, 502, 503, 504]) assert.equal(VR.isTransientStatus(s), true);
  for (const s of [200, 400, 401, 403, 404, 413, 422, 429]) assert.equal(VR.isTransientStatus(s), false);
});

test('retry : réessaie les erreurs passagères puis réussit', async () => {
  let calls = 0;
  const r = await VR.retry(async () => (++calls < 3 ? { ok: false, status: 502 } : { ok: true, value: 'id' }), { tries: 3, ...noWait });
  assert.deepEqual(r, { ok: true, value: 'id' });
  assert.equal(calls, 3);
});

test('retry : abandonne après le nombre d’essais', async () => {
  let calls = 0;
  const r = await VR.retry(async () => { calls++; return { ok: false, status: 500 }; }, { tries: 3, ...noWait });
  assert.equal(r.ok, false);
  assert.equal(r.status, 500);
  assert.equal(calls, 3);
});

test('retry : un refus 401/403/429 arrête net et est marqué fatal', async () => {
  for (const status of [401, 403, 429]) {
    let calls = 0;
    const r = await VR.retry(async () => { calls++; return { ok: false, status }; }, { tries: 3, ...noWait });
    assert.equal(r.fatal, true);
    assert.equal(calls, 1);
  }
});

test('retry : un autre refus (422, 2xx inexploitable…) n’est pas renvoyé', async () => {
  for (const status of [400, 404, 422, 200]) {
    let calls = 0;
    const r = await VR.retry(async () => { calls++; return { ok: false, status }; }, { tries: 3, ...noWait });
    assert.equal(r.ok, false);
    assert.equal(r.fatal, undefined);
    assert.equal(calls, 1, `statut ${status}`);
  }
});

test('retry : une exception compte comme une coupure passagère', async () => {
  let calls = 0;
  const r = await VR.retry(async () => { if (++calls === 1) throw new Error('réseau'); return { ok: true, value: 1 }; }, { tries: 2, ...noWait });
  assert.equal(r.ok, true);
  assert.equal(calls, 2);
});

test('apiHeaders : CSRF de la page et cookie anon_id d’abord, sinon en-têtes captés', () => {
  const ACCEPT = 'application/json, text/plain, */*';
  assert.deepEqual(
    VR.apiHeaders({ 'x-csrf-token': 'capté', 'x-anon-id': 'anon-capté', locale: 'fr-FR' }, 'page', 'cookie'),
    { Accept: ACCEPT, 'x-csrf-token': 'page', 'x-anon-id': 'cookie', locale: 'fr-FR' },
  );
  assert.deepEqual(
    VR.apiHeaders({ 'x-csrf-token': 'capté', 'x-anon-id': 'anon-capté' }, null, null),
    { Accept: ACCEPT, 'x-csrf-token': 'capté', 'x-anon-id': 'anon-capté' },
  );
  assert.deepEqual(VR.apiHeaders({}, null, null), { Accept: ACCEPT });
});

// ------------------------------------------------------------ garde-fous
test('guardInfo : republications du jour (heure locale) et dernière de l’annonce', () => {
  const now = at(2026, 10, 18, 15);
  const iso = (ms) => new Date(ms).toISOString();
  const hist = [
    { id: '1', at: iso(at(2026, 10, 18, 9)) },
    { id: '2', at: iso(at(2026, 10, 18, 0, 30)) },
    { id: '1', at: iso(at(2026, 10, 10, 10)) },
    { id: '3', at: iso(at(2026, 10, 17, 23, 30)) },
  ];
  const g = VR.guardInfo(hist, '1', now);
  assert.equal(g.todayCount, 2);
  assert.equal(g.prev.at, iso(at(2026, 10, 18, 9)));
  assert.ok(Math.abs(g.daysSincePrev - 0.25) < 1e-9);
  const none = VR.guardInfo(hist, '9', now);
  assert.equal(none.prev, null);
  assert.equal(none.daysSincePrev, null);
});

// ------------------------------------------------------------ réglages et calendrier
test('normalizeSettings : valeurs par défaut et bornes anti-abus', () => {
  assert.deepEqual(VR.normalizeSettings({}), {
    minDelayMin: 3, maxDelayMin: 7, dailyCap: 8, windowOn: false, windowStart: '09:00', windowEnd: '22:00', shuffle: true, pauseAfterEach: false, autoDelete: false,
  });
  const s = VR.normalizeSettings({ minDelayMin: 0, maxDelayMin: -5, dailyCap: 999, windowOn: 1, windowStart: '25:00', windowEnd: '7:30', shuffle: false });
  assert.equal(s.minDelayMin, 1, 'jamais moins d’une minute entre deux republications');
  assert.equal(s.maxDelayMin, 1, 'le maximum ne passe pas sous le minimum');
  assert.equal(s.dailyCap, 50);
  assert.equal(s.windowOn, true);
  assert.equal(s.windowStart, '09:00', 'heure invalide remplacée');
  assert.equal(s.windowEnd, '07:30');
  assert.equal(s.shuffle, false);
  assert.equal(VR.normalizeSettings({ minDelayMin: '4', maxDelayMin: '10' }).maxDelayMin, 10);
});

test('withinWindow : plage normale et plage de nuit', () => {
  assert.equal(VR.withinWindow(at(2026, 10, 18, 10), '09:00', '22:00'), true);
  assert.equal(VR.withinWindow(at(2026, 10, 18, 22), '09:00', '22:00'), false);
  assert.equal(VR.withinWindow(at(2026, 10, 18, 8, 59), '09:00', '22:00'), false);
  assert.equal(VR.withinWindow(at(2026, 10, 18, 23), '21:00', '02:00'), true);
  assert.equal(VR.withinWindow(at(2026, 10, 18, 1), '21:00', '02:00'), true);
  assert.equal(VR.withinWindow(at(2026, 10, 18, 12), '21:00', '02:00'), false);
  assert.equal(VR.withinWindow(at(2026, 10, 18, 12), '10:00', '10:00'), true, 'début = fin : toute la journée');
});

test('nextRunAt : délai aléatoire entre min et max', () => {
  const s = VR.normalizeSettings({ minDelayMin: 3, maxDelayMin: 7 });
  const now = at(2026, 10, 18, 12);
  assert.equal(VR.nextRunAt(now, s, () => 0), now + 3 * 60000);
  assert.equal(VR.nextRunAt(now, s, () => 0.5), now + 5 * 60000);
  assert.ok(VR.nextRunAt(now, s, () => 0.999999) <= now + 7 * 60000);
});

test('nextRunAt : hors plage horaire, on attend l’ouverture suivante', () => {
  const s = VR.normalizeSettings({ minDelayMin: 3, maxDelayMin: 3, windowOn: true, windowStart: '09:00', windowEnd: '22:00' });
  assert.equal(VR.nextRunAt(at(2026, 10, 18, 21, 58), s, () => 0), at(2026, 10, 19, 9), 'après la fermeture → demain 9 h');
  assert.equal(VR.nextRunAt(at(2026, 10, 18, 6), s, () => 0), at(2026, 10, 18, 9), 'avant l’ouverture → aujourd’hui 9 h');
  assert.equal(VR.nextRunAt(at(2026, 10, 18, 12), s, () => 0), at(2026, 10, 18, 12, 3), 'dans la plage → délai normal');
});

test('startAt : démarrage immédiat, ou à l’ouverture de la plage', () => {
  const s = VR.normalizeSettings({ windowOn: true, windowStart: '09:00', windowEnd: '22:00' });
  assert.equal(VR.startAt(at(2026, 10, 18, 12), s, () => 0), at(2026, 10, 18, 12));
  assert.equal(VR.startAt(at(2026, 10, 18, 23), s, () => 0), at(2026, 10, 19, 9));
  assert.equal(VR.startAt(at(2026, 10, 18, 23), VR.normalizeSettings({}), () => 0), at(2026, 10, 18, 23));
});

// ------------------------------------------------------------ file d'attente
const ITEMS = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
const mkQueue = (over = {}) => VR.createQueue({
  runId: 'r1', items: ITEMS, settings: VR.normalizeSettings({ shuffle: false, minDelayMin: 3, maxDelayMin: 3, ...over }),
  mode: 'worker', tabId: 9, now: 1000, rand: () => 0,
});

test('createQueue : tout en attente, ordre conservé ou mélangé', () => {
  const q = mkQueue();
  assert.equal(q.state, 'running');
  assert.deepEqual(q.items.map((i) => [i.id, i.status]), [['a', 'pending'], ['b', 'pending'], ['c', 'pending']]);
  assert.equal(q.current, null);
  const shuffled = VR.createQueue({ runId: 'r', items: ITEMS, settings: VR.normalizeSettings({ shuffle: true }), mode: 'worker', tabId: 1, now: 0, rand: () => 0 });
  assert.deepEqual(shuffled.items.map((i) => i.id).sort(), ['a', 'b', 'c']);
  assert.notDeepEqual(shuffled.items.map((i) => i.id), ['a', 'b', 'c']);
});

test('startItem puis applyResult réussi : brouillon noté, suivante programmée', () => {
  let q = VR.startItem(mkQueue(), 'a', 9, 2000);
  assert.equal(q.items[0].status, 'running');
  assert.deepEqual(q.current, { itemId: 'a', tabId: 9, startedAt: 2000, reloaded: false, draftSentAt: null });
  const r = VR.applyResult(q, { itemId: 'a', ok: true, draftId: '777' }, { now: 5000, todayCount: 1, rand: () => 0 });
  q = r.queue;
  assert.equal(r.action, 'next');
  assert.equal(r.nextAt, 5000 + 3 * 60000);
  assert.equal(q.items[0].status, 'done');
  assert.equal(q.items[0].draftId, '777');
  assert.equal(q.current, null);
  assert.equal(VR.nextPending(q).id, 'b');
});

test('applyResult : validation manuelle → pause après chaque brouillon réussi', () => {
  const q = VR.startItem(mkQueue({ pauseAfterEach: true }), 'a', 9, 0);
  const r = VR.applyResult(q, { itemId: 'a', ok: true, draftId: '777' }, { now: 10, todayCount: 1, rand: () => 0 });
  assert.equal(r.action, 'pause');
  assert.equal(r.queue.state, 'paused');
  assert.equal(r.queue.items[0].status, 'done');
  assert.equal(r.queue.items[0].draftId, '777');
  assert.match(r.queue.pauseReason, /vérifie-le/i);
  assert.equal(VR.nextPending(r.queue).id, 'b');
});

test('applyResult : erreur simple → on passe à la suivante', () => {
  const q = VR.startItem(mkQueue(), 'a', 9, 0);
  const r = VR.applyResult(q, { itemId: 'a', ok: false, error: 'annonce vendue' }, { now: 10, todayCount: 0, rand: () => 0 });
  assert.equal(r.action, 'next');
  assert.equal(r.queue.items[0].status, 'error');
  assert.equal(r.queue.items[0].error, 'annonce vendue');
});

test('applyResult : refus de Vinted (fatal) → tout en pause', () => {
  const q = VR.startItem(mkQueue(), 'a', 9, 0);
  const r = VR.applyResult(q, { itemId: 'a', ok: false, fatal: true, error: '429' }, { now: 10, todayCount: 0, rand: () => 0 });
  assert.equal(r.action, 'pause');
  assert.equal(r.queue.state, 'paused');
  assert.match(r.queue.pauseReason, /429/);
});

test('applyResult : résultat incertain → pause pour vérifier avant de continuer', () => {
  const q = VR.startItem(mkQueue(), 'a', 9, 0);
  const r = VR.applyResult(q, { itemId: 'a', ok: false, uncertain: true, error: 'coupure' }, { now: 10, todayCount: 0, rand: () => 0 });
  assert.equal(r.action, 'pause');
  assert.equal(r.queue.items[0].status, 'uncertain');
  assert.match(r.queue.pauseReason, /brouillon/i);
});

test('applyResult : limite du jour atteinte → pause', () => {
  const q = VR.startItem(mkQueue({ dailyCap: 2 }), 'a', 9, 0);
  const r = VR.applyResult(q, { itemId: 'a', ok: true, draftId: '1' }, { now: 10, todayCount: 2, rand: () => 0 });
  assert.equal(r.action, 'pause');
  assert.match(r.queue.pauseReason, /limite/i);
});

test('applyResult : dernière annonce → terminé', () => {
  let q = mkQueue();
  for (const id of ['a', 'b']) q = VR.applyResult(VR.startItem(q, id, 9, 0), { itemId: id, ok: true, draftId: id + '1' }, { now: 1, todayCount: 0, rand: () => 0 }).queue;
  const r = VR.applyResult(VR.startItem(q, 'c', 9, 0), { itemId: 'c', ok: true, draftId: 'c1' }, { now: 2, todayCount: 0, rand: () => 0 });
  assert.equal(r.action, 'finish');
  assert.equal(r.queue.state, 'done');
});

test('applyResult : mis en pause pendant l’annonce → reste en pause ; arrêté → stoppé', () => {
  const paused = { ...VR.startItem(mkQueue(), 'a', 9, 0), state: 'paused', pauseReason: 'Pause demandée.' };
  assert.equal(VR.applyResult(paused, { itemId: 'a', ok: true, draftId: '1' }, { now: 1, todayCount: 0, rand: () => 0 }).action, 'pause');
  const stopped = { ...VR.startItem(mkQueue(), 'a', 9, 0), state: 'stopped' };
  const r = VR.applyResult(stopped, { itemId: 'a', ok: true, draftId: '1' }, { now: 1, todayCount: 0, rand: () => 0 });
  assert.equal(r.action, 'stopped');
  assert.equal(r.queue.items[0].status, 'done', 'le brouillon créé reste noté');
});

test('applyResult : deux échecs de suite → pause (on ne renvoie pas les photos de toutes les annonces)', () => {
  const ctx = { now: 1, todayCount: 0, rand: () => 0 };
  const r1 = VR.applyResult(VR.startItem(mkQueue(), 'a', 9, 0), { itemId: 'a', ok: false, error: 'refus 422' }, ctx);
  assert.equal(r1.action, 'next');
  assert.equal(r1.queue.consecutiveErrors, 1);
  const r2 = VR.applyResult(VR.startItem(r1.queue, 'b', 9, 0), { itemId: 'b', ok: false, error: 'refus 422' }, ctx);
  assert.equal(r2.action, 'pause');
  assert.match(r2.queue.pauseReason, /2 échecs de suite/);
  assert.match(r2.queue.pauseReason, /refus 422/);
});

test('applyResult : un succès remet le compteur d’échecs à zéro', () => {
  const ctx = { now: 1, todayCount: 0, rand: () => 0 };
  const r1 = VR.applyResult(VR.startItem(mkQueue(), 'a', 9, 0), { itemId: 'a', ok: false, error: 'x' }, ctx);
  const r2 = VR.applyResult(VR.startItem(r1.queue, 'b', 9, 0), { itemId: 'b', ok: true, draftId: '1' }, ctx);
  assert.equal(r2.queue.consecutiveErrors, 0);
  assert.equal(r2.action, 'next');
});

test('resumeAt : reprise ou nouveau lot → jamais avant le délai depuis la dernière republication', () => {
  const s = VR.normalizeSettings({ minDelayMin: 5, maxDelayMin: 5 });
  assert.equal(VR.resumeAt(at(2026, 10, 18, 12, 1), at(2026, 10, 18, 12), s, () => 0), at(2026, 10, 18, 12, 5));
  assert.equal(VR.resumeAt(at(2026, 10, 18, 12, 10), at(2026, 10, 18, 12), s, () => 0), at(2026, 10, 18, 12, 10), 'délai déjà écoulé');
  assert.equal(VR.resumeAt(at(2026, 10, 18, 12), null, s, () => 0), at(2026, 10, 18, 12), 'aucune republication avant');
  const w = VR.normalizeSettings({ minDelayMin: 5, maxDelayMin: 5, windowOn: true, windowStart: '09:00', windowEnd: '22:00' });
  assert.equal(VR.resumeAt(at(2026, 10, 18, 21, 58), at(2026, 10, 18, 21, 57), w, () => 0), at(2026, 10, 19, 9), 'et la plage horaire');
});

test('applyResult : résultat d’une autre annonce ignoré', () => {
  const q = VR.startItem(mkQueue(), 'a', 9, 0);
  const r = VR.applyResult(q, { itemId: 'b', ok: true }, { now: 1, todayCount: 0, rand: () => 0 });
  assert.equal(r.action, 'ignore');
  assert.equal(r.queue, q);
});

// ------------------------------------------------------------ vraie page
const real = process.env.VR_EDIT_HTML;
test('vraie page « Modifier » enregistrée', { skip: !real || !fs.existsSync(real) }, () => {
  const page = readHtml(fs.readFileSync(real, 'utf8'));
  assert.ok(page && page.model, 'itemEditModel trouvé');
  assert.equal(typeof page.model.id, 'number');
  assert.equal(typeof page.model.catalogId, 'number');
  assert.ok(Array.isArray(page.model.itemAttributes) && page.model.itemAttributes.length > 0);
  assert.ok(page.photos.length >= 1 && page.photos.every((p) => typeof p.id === 'number' && /^https:\/\//.test(p.url)));
  assert.match(page.uploadSessionId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(page.unresolved, []);
  const body = VR.buildDraft(page.model, page.photos.map((p) => p.id), page.uploadSessionId);
  assert.equal(body.draft.assigned_photos.length, page.photos.length);
  assert.ok(!/^\$/.test(body.draft.description));
  console.log(`  → ${page.photos.length} photos, catégorie ${page.model.catalogId}, marque ${page.model.brand && page.model.brand.title},`,
    `attributs ${page.model.itemAttributes.map((a) => a.code).join('/')}, couleurs ${JSON.stringify(page.model.colorIds)}`);
});

test('suppression automatique : seulement si demandée, nouvelle VUE en ligne, jamais retentée ni sur un doute', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  const d = (over) => ({ oldId: 'o', draftId: '9', autoDelete: true, deleted: false, at: now - 864e5, ...over });
  const online = (id) => (id === '9' ? true : id === '8' ? false : null);
  const pick = (list) => VR.autoDeleteCandidates(list, online, now, 7).map((x) => x.oldId);
  assert.deepEqual(pick([d({ oldId: 'a' })]), ['a'], 'demandée et nouvelle en ligne');
  assert.deepEqual(pick([d({ autoDelete: false })]), [], 'option non cochée');
  assert.deepEqual(pick([d({ draftId: '8' })]), [], 'encore brouillon');
  assert.deepEqual(pick([d({ draftId: '7' })]), [], 'état inconnu : rien');
  assert.deepEqual(pick([d({ deleted: true }), d({ dismissed: true }), d({ deleteError: 'refus 403' })]), [], 'déjà faite, masquée ou déjà échouée');
  assert.deepEqual(pick([d({ at: now - 8 * 864e5 })]), [], 'trop ancienne');
  assert.equal(VR.normalizeSettings({ autoDelete: 1 }).autoDelete, true);
});
test('suggestions de l’IA acceptées : titre, description et prix remplacés dans le brouillon, le reste intact', () => {
  const model = { title: 'Ancien', description: 'Ancienne', price: 21, brandId: 7, catalogId: 3, colorIds: [1] };
  const m = VR.applyEdits(model, { title: '  Pull  Zara laine ', description: 'Nouvelle\r\ndescription', price: '18.5' });
  assert.deepEqual(m, { title: 'Pull Zara laine', description: 'Nouvelle\ndescription', price: 18.5, brandId: 7, catalogId: 3, colorIds: [1] });
  const d = VR.buildDraft(m, [1], 'sess').draft;
  assert.equal(d.title, 'Pull Zara laine');
  assert.equal(d.price, 18.5);
  assert.equal(d.brand_id, 7);
  assert.equal(VR.applyEdits(model, null), model, 'sans suggestion : brouillon identique à l’annonce');
  assert.deepEqual(VR.applyEdits(model, { title: 'x'.repeat(101), price: 0, description: '   ' }), model, 'valeurs invalides ignorées, jamais tronquées');
});
test('refus 403 : journal borné et bandeau des dernières 24 h non lues', () => {
  const now = Date.now();
  let l = [];
  for (let i = 0; i < 25; i++) l = VR.noteRefusal(l, { what: 'Publication', status: 403 }, now - (25 - i) * 1000);
  assert.equal(l.length, 20);
  l = VR.noteRefusal([{ at: now - 8 * 864e5, what: 'vieux', status: 403 }], { what: 'Suppression' }, now);
  assert.deepEqual(l.map((r) => r.what), ['Suppression']);
  const s = VR.refusalSummary([{ at: now - 2 * 864e5, what: 'a' }, { at: now - 3600e3, what: 'Publication' }, { at: now - 60e3, what: 'Suppression' }], 0, now);
  assert.equal(s.count, 2);
  assert.deepEqual(s.what, ['Publication', 'Suppression']);
  assert.equal(VR.refusalSummary([{ at: now - 3600e3, what: 'x' }], now - 60e3, now), null, 'déjà lu');
  assert.match(VR.REFUSED_403, /captcha/);
});

test('couverture studio : consigne directe qui garde l’article, décor choisi, titre nommé, erreurs claires', () => {
  const p = VR.studioPrompt('bois', { title: 'Pull "Nike" gris\nM' });
  assert.match(p, /^Change the background and presentation/);
  assert.match(p, /while keeping the item \(a "Pull Nike gris M"\) exactly the same/);
  assert.match(p, /100% identical/);
  assert.match(p, /oak table/);
  assert.match(p, /same position, angle, framing/);
  assert.match(p, /tack-sharp/);
  assert.doesNotMatch(p, /Additional request/);
  const m = VR.studioPrompt('mannequin_invisible', { extra: 'lumière plus chaude' });
  assert.match(m, /invisible \(ghost\) mannequin/);
  assert.match(m, /Only its presentation may change/);
  assert.doesNotMatch(m, /same position, angle/);
  assert.match(m, /Additional request from the seller \(only if it does not change the item itself\): lumière plus chaude/);
  assert.match(VR.studioPrompt('inconnu'), /pure white studio backdrop/, 'décor inconnu : blanc');
  assert.equal(VR.STUDIO_MODELS.standard, 'black-forest-labs/flux-kontext-pro');
  assert.equal(VR.STUDIO_MODELS.max, 'black-forest-labs/flux-kontext-max');
  assert.equal(VR.STUDIO_UPSCALE, 'recraft-ai/recraft-crisp-upscale');
  assert.equal(new Set(VR.STUDIO_BACKGROUNDS.map((b) => b.id)).size, VR.STUDIO_BACKGROUNDS.length);
  assert.match(VR.replicateError(401), /Clé Replicate refusée/);
  assert.match(VR.replicateError(402), /Crédit Replicate épuisé/);
  assert.match(VR.replicateError(422, { detail: 'NSFW' }), /NSFW/);
  assert.match(VR.replicateError(0), /réseau/);
});

test('compteur studio : par mois, remis à zéro le mois suivant, texte clair', () => {
  const dec = Date.UTC(2026, 11, 19, 12), jan = Date.UTC(2027, 0, 2, 12);
  let u = VR.studioUsage(null, 'standard', dec);
  u = VR.studioUsage(u, 'max', dec);
  u = VR.studioUsage(u, 'sharpen', dec);
  assert.deepEqual(u, { month: '2026-12', standard: 1, max: 1, sharpen: 1 });
  assert.equal(VR.studioUsageText(u, dec), '2 couvertures générées ce mois-ci, dont 1 en qualité Max, 1 Netteté +.');
  assert.equal(VR.studioUsageText(u, jan), 'Aucune génération ce mois-ci.');
  assert.deepEqual(VR.studioUsage(u, 'standard', jan), { month: '2027-01', standard: 1, max: 0, sharpen: 0 });
});

test('studio : type d’objet deviné au titre, consignes adaptées, pas de mannequin pour un objet', () => {
  assert.equal(VR.studioKind('Manette PS5 DualSense'), 'electronique');
  assert.equal(VR.studioKind('Écouteurs sans fil'), 'electronique');
  assert.equal(VR.studioKind('Jeu Pokémon Switch'), 'electronique');
  assert.equal(VR.studioKind('Nike Air Max 90 T42'), 'chaussures');
  assert.equal(VR.studioKind('Vansy pull'), 'vetement', 'mot entier seulement');
  assert.equal(VR.studioKind(''), 'vetement');
  const c = VR.studioPrompt('mannequin_invisible', { title: 'Console PS4 Slim 500 Go' });
  assert.match(c, /pure white studio backdrop/, 'mannequin → fond blanc pour un objet');
  assert.doesNotMatch(c, /mannequin/);
  assert.match(c, /every button, port, slot and connector, screen content/);
  assert.match(c, /buttons, ports and printed text clearly visible/);
  const s = VR.studioPrompt('bois', { title: 'Baskets Adidas Samba' });
  assert.match(s, /sole and its pattern/);
  assert.match(VR.studioPrompt('bureau', { title: 'Manette Xbox' }), /tidy modern desk/);
  assert.match(VR.studioPrompt('noir', { title: 'Game Boy Color' }), /matte-black/);
  assert.match(VR.studioPrompt('mannequin_buste', { title: 'Pull Zara' }), /dressmaker bust/, 'vêtement : mannequin gardé');
});

test('studio : note d’aperçu (type détecté, décor remplacé)', () => {
  assert.equal(VR.studioNote('mannequin_invisible', 'Console PS4'), '🎮 Objet / électronique détecté : fond blanc à la place de « Mannequin invisible ».');
  assert.equal(VR.studioNote('blanc', 'Nike Dunk Low'), '👟 Chaussures détectées.');
  assert.equal(VR.studioNote('cintre', 'Chemise lin'), '👕 Vêtement détecté.');
});
