// Test de bout en bout : la vraie extension chargée dans le Chromium de Playwright,
// sur un faux vinted.fr (pages et API simulées). Le DNS des vrais sites est bloqué :
// aucune requête ne part chez Vinted. Durée : 4 à 5 minutes (trois vrais délais d’une minute
// entre deux republications sont attendus).
//
// Usage : npm run test:e2e
//   PLAYWRIGHT_CORE : dossier playwright-core (défaut : celui du projet vinted-outreach)
//   CHROME_PATH     : chrome.exe (défaut : Chromium de Playwright en cache)
//   EXT_DIR         : dossier de l'extension à tester (défaut : ce dépôt)
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const extDir = process.env.EXT_DIR ?? path.resolve(here, '..');
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'C:/Users/ptitp/Claude/Projects/vinted-outreach/node_modules/playwright-core');
const VR = require('../lib.js');
const { MODEL, PHOTOS, SESSION, LONG_DESCRIPTION, pageHtml, htmlFromFlight } = require('./fixture.js');

const pwCache = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const chromePath = process.env.CHROME_PATH ?? (existsSync(pwCache)
  ? readdirSync(pwCache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
      .map((d) => path.join(pwCache, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p))
  : undefined);
if (!chromePath) throw new Error('Chromium introuvable : CHROME_PATH=…\\chrome.exe');

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 30000, step = 200) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await sleep(step);
  }
  return null;
}
const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 170);

// ---------------------------------------------------------------- faux site
const ME = 4242;
const OTHER = 999;
const OLD = 555, SPA = 556, NONEXT = 558, B1 = 561, B2 = 562, B3 = 563, DRAFTED = 570, DRAFT_ID = 777;
const FULL = (p) => `https://images1.vinted.net/tc/full_${p.id}/orig.jpeg?s=x`;
// La page fait elle-même un appel /api/v2 avec ses en-têtes : l'intercepteur doit les recopier.
const SITE_CALL = `<script>fetch('/api/v2/info_banners/edit_item',{headers:{'x-csrf-token':'csrf-capte','x-anon-id':'anon-capte','locale':'fr-FR'}})</script>`;
const HEADER = `<header><a href="/member/${ME}-moi">moi</a></header>`;
const editPage = (model) => pageHtml(model, PHOTOS, HEADER + SITE_CALL);
// Appli Next chargée mais sans les données de l'annonce (arrivée par navigation interne).
const editPageNoData = () => htmlFromFlight('0:{"P":null,"b":"build-test"}\n1:["$","div",null,{}]\n', HEADER + SITE_CALL);
// Page qui n'est pas l'appli (blocage, maintenance…).
const plainPage = () => `<!DOCTYPE html><html><body>${HEADER}<h1>Un instant…</h1></body></html>`;
// Page article : appli Next avec sa config (CSRF_TOKEN), comme toutes les pages Vinted.
const listingPage = (id) => htmlFromFlight('0:{"P":null,"b":"build-test"}\n8:{"config":{"CSRF_TOKEN":"csrf-de-test"}}\n',
  `${HEADER}<h1>Annonce ${id}</h1><a href="/items/${id}/edit">Modifier l'annonce</a>`);
// Annonce d'un autre vendeur : pas de « Modifier l'annonce », pas de « Marquer comme vendu ».
const otherListing = () => htmlFromFlight('0:{"P":null}\n8:{"config":{"CSRF_TOKEN":"csrf-de-test"}}\n',
  `${HEADER}<h1>Annonce d’un autre</h1><button>Acheter</button><button>Faire une offre</button>`);
const card = (id, title) => `<div class="card"><a href="/items/${id}-x"><img alt="" width="150" height="200"></a><div>${title}</div><div>21,00 €</div><button>Booster</button></div>`;
const memberPage = () => `<!DOCTYPE html><html><body>${HEADER}<h2>85 articles</h2><div class="grid">
  ${card(B1, 'Pull mohair')}${card(B2, 'Pull Noël')}${card(B3, 'Chemise Oxford')}${card(DRAFTED, 'Manette (brouillon)')}</div>
  <script>fetch('/api/v2/wardrobe/${ME}/items?page=1&per_page=20&order=relevance',{headers:{'x-csrf-token':'csrf-capte','x-anon-id':'anon-capte'}})</script></body></html>`;
const wardrobeItem = (id, title, extra = {}) => ({
  id, title, user_id: ME, can_edit: true, is_draft: false, is_closed: false, is_reserved: false, view_count: 40, favourite_count: 3,
  price: { amount: '21.0', currency_code: 'EUR' },
  photos: PHOTOS.map((p) => ({ id: p.id, url: p.url, full_size_url: FULL(p), thumbnails: [{ type: 'thumb150x210', url: p.url }] })),
  ...extra,
});

const log = { photos: [], drafts: [], deletes: [], images: [] };
let deleteMode = 'ok'; // 'ok' | 'forbidden' (403)
let extraWardrobe = []; // annonces ajoutées à la penderie par un scénario
let photoMode = 'flaky-once'; // 'ok' | 'flaky-once' (1re requête en 502) | 'limit' (429)
const loads = {};
let photoSeq = 0;
let draftSeq = DRAFT_ID - 1;
const isDraftId = (id) => id >= DRAFT_ID && id < DRAFT_ID + 100;

const userDataDir = mkdtempSync(path.join(tmpdir(), 'vr-e2e-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath,
  headless: true,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`,
    '--host-resolver-rules=MAP www.vinted.fr ~NOTFOUND, MAP images1.vinted.net ~NOTFOUND'],
});
context.on('page', (p) => p.on('dialog', (d) => d.accept()));

// Image JPEG produite par Chromium lui-même.
const tmp = await context.newPage();
const JPEG = Buffer.from(await tmp.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 400; c.height = 300;
  const x = c.getContext('2d'); x.fillStyle = '#c33'; x.fillRect(0, 0, 400, 300); x.fillStyle = '#33c'; x.fillRect(60, 60, 120, 90);
  return c.toDataURL('image/jpeg', 0.9).split(',')[1];
}), 'base64');
await tmp.close();

await context.route('https://images1.vinted.net/**', (route) => {
  log.images.push(route.request().url());
  return route.fulfill({ contentType: 'image/jpeg', body: JPEG });
});
await context.route('https://www.vinted.fr/**', async (route) => {
  const req = route.request();
  const u = new URL(req.url());
  const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const html = (body, status = 200) => route.fulfill({ status, contentType: 'text/html; charset=utf-8', body });
  const p = u.pathname;
  if (req.resourceType() === 'document') loads[p] = (loads[p] || 0) + 1;

  if (p === '/api/v2/photos' && req.method() === 'POST') {
    const entry = { headers: req.headers(), body: req.postDataBuffer().toString('latin1'), at: Date.now() };
    log.photos.push(entry);
    if (photoMode === 'limit') return json({ code: 106, message: 'Too many requests' }, 429);
    if (photoMode === 'flaky-once' && log.photos.length === 1) return json({ code: 100 }, 502);
    entry.id = 91000 + (++photoSeq);
    return json({ id: entry.id, temp_uuid: SESSION, url: `https://images1.vinted.net/t/up/${entry.id}.webp`, code: 0 });
  }
  if (p === '/api/v2/item_upload/drafts' && req.method() === 'POST') {
    log.drafts.push({ headers: req.headers(), body: JSON.parse(req.postData()), at: Date.now() });
    return json({ draft: { id: ++draftSeq }, after_upload_actions: [], code: 0 });
  }
  if (/^\/api\/v2\/items\/\d+\/delete$/.test(p) && req.method() === 'POST') {
    log.deletes.push({ path: p, headers: req.headers() });
    if (deleteMode === 'forbidden') return json({ code: 106, message: 'Forbidden' }, 403);
    return json({ code: 0 });
  }
  if (p === `/api/v2/wardrobe/${ME}/items`) {
    return json({ items: [wardrobeItem(B1, 'Pull mohair'), wardrobeItem(B2, 'Pull Noël'), wardrobeItem(B3, 'Chemise Oxford'),
      wardrobeItem(DRAFTED, 'Manette (brouillon)', { is_draft: true }), ...extraWardrobe], code: 0 });
  }
  if (p.startsWith('/api/')) return json({ code: 0 });

  const em = p.match(/^\/items\/(\d+)\/edit$/);
  if (em) {
    const id = Number(em[1]);
    if (isDraftId(id)) return html(editPage({ ...MODEL, id, isDraft: true }));
    if (id === SPA && loads[p] === 1) return html(editPageNoData());
    if (id === NONEXT) return html(plainPage());
    return html(editPage({ ...MODEL, id, description: id === OLD ? LONG_DESCRIPTION : MODEL.description }));
  }
  const lm = p.match(/^\/items\/(\d+)/);
  if (lm && lm[1] === String(OTHER)) return html(otherListing());
  if (lm) return html(listingPage(lm[1]));
  if (p.startsWith(`/member/${ME}`)) return html(memberPage());
  return html('<!DOCTYPE html><html><body>accueil</body></html>');
});

let [sw] = context.serviceWorkers();
if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
const storage = () => sw.evaluate(() => chrome.storage.local.get(null));
const text = (p, sel) => p.locator(sel).innerText().catch(() => '');
const fabOn = (p) => waitFor(async () => ((await p.locator('#vr-fab').count()) ? p.locator('#vr-fab') : null), 15000);

const multipart = (body, name) => {
  const m = body.match(new RegExp(`name="${name.replace(/[[\]]/g, '\\$&')}"(?:; filename="([^"]*)")?\\r\\n(?:Content-Type: ([^\\r]*)\\r\\n)?\\r\\n`));
  if (!m) return null;
  const start = body.indexOf(m[0]) + m[0].length;
  return { filename: m[1] || null, type: m[2] || null, value: body.slice(start, body.indexOf('\r\n--', start)) };
};

try {
  const page = await context.newPage();

  // ================= 1. une annonce : page article → page Modifier → brouillon complet
  await page.goto(`https://www.vinted.fr/items/${OLD}-manette`);
  const btn = await fabOn(page);
  check('1. bouton « Republier » sur sa propre annonce', btn);
  await btn.click();
  const onDraft = await waitFor(async () => page.url().includes(`/items/${DRAFT_ID}/edit`), 45000);
  check('1. le brouillon s’ouvre tout seul à la fin', onDraft, page.url());
  const okPhotos = log.photos.filter((x) => x.id);
  check('1. les 7 photos sont envoyées', okPhotos.length === PHOTOS.length, `${okPhotos.length} réussies / ${log.photos.length} requêtes`);
  check('1. une erreur 502 passagère est réessayée', log.photos.length === PHOTOS.length + 1);
  const p0 = log.photos[1];
  check('1. photo : photo[type] = item', multipart(p0.body, 'photo[type]')?.value === 'item');
  check('1. photo : photo[temp_uuid] = session de la page', multipart(p0.body, 'photo[temp_uuid]')?.value === SESSION);
  const file = multipart(p0.body, 'photo[file]');
  check('1. photo : fichier JPEG retraité', file && file.type === 'image/jpeg' && /^photo_\d+\.jpg$/.test(file.filename) && file.value.startsWith('\xff\xd8'));
  check('1. photo : CSRF lu dans la page, anon et locale recopiés',
    okPhotos.every((x) => x.headers['x-csrf-token'] === 'csrf-de-test' && x.headers['x-anon-id'] === 'anon-capte' && x.headers.locale === 'fr-FR'));
  check('1. photos téléchargées : la principale en premier, toutes présentes', log.images[0] === PHOTOS[0].url && new Set(log.images).size === PHOTOS.length);
  check('1. un seul brouillon créé', log.drafts.length === 1);
  const expected = VR.buildDraft(VR.clean({ ...MODEL, id: OLD, description: LONG_DESCRIPTION }), okPhotos.map((x) => x.id), SESSION);
  check('1. brouillon identique au format du site (y compris description longue en ligne T, marque en ligne JSON)',
    JSON.stringify(log.drafts[0]?.body) === JSON.stringify(expected));
  const dp = await waitFor(async () => { const t = await text(page, '#vr-page'); return t.includes('Brouillon prêt') ? t : null; }, 15000);
  check('1. panneau du brouillon : résumé de ce qui est repris',
    dp && /7 photos/.test(dp) && /marque PlayStation/.test(dp) && /plateforme/.test(dp) && /état/.test(dp) && /2 couleurs/.test(dp) && /colis/.test(dp), oneLine(dp));
  check('1. sur le brouillon : ni « Republier » ni « Supprimer l’ancienne »',
    (await page.locator('#vr-fab').count()) === 0 && !(await text(page, '#vr-page')).includes('Supprimer'));
  let st = await storage();
  check('1. historique et brouillon notés, file libérée', st.vr_history?.length === 1 && st.vr_drafts?.length === 1 && !st.vr_queue);

  // ================= 2. nouvelle annonce publiée → supprimer l'ancienne
  await page.goto(`https://www.vinted.fr/items/${DRAFT_ID}-manette`);
  const pub = await waitFor(async () => { const t = await text(page, '#vr-page'); return t.includes('en ligne') ? t : null; }, 10000);
  check('2. publication non prouvée : panneau prudent « Vérifie que la nouvelle annonce est bien en ligne »', pub && /Vérifie que la nouvelle annonce/.test(pub), oneLine(pub));
  await page.locator('#vr-page').getByRole('button', { name: 'Supprimer l’ancienne' }).click();
  const deleted = await waitFor(async () => (await text(page, '#vr-page')).includes('supprimée'), 10000);
  check('2. POST /api/v2/items/{ancienne}/delete avec CSRF, suppression notée',
    deleted && log.deletes.length === 1 && log.deletes[0].path === `/api/v2/items/${OLD}/delete` && log.deletes[0].headers['x-csrf-token'] === 'csrf-de-test',
    `${log.deletes.length} requête(s), ${log.deletes[0]?.path}, csrf=${log.deletes[0]?.headers['x-csrf-token']}`);
  st = await storage();
  check('2. brouillon marqué « ancienne supprimée »', st.vr_drafts?.[0]?.deleted === true);

  // ================= 3. Vinted dit « ralentis » (429) : arrêt net, pas de brouillon
  photoMode = 'limit';
  let before = { photos: log.photos.length, drafts: log.drafts.length };
  await page.goto(`https://www.vinted.fr/items/${OLD}/edit`);
  const btn3 = await fabOn(page);
  check('3. bouton « Republier » aussi sur sa page Modifier', btn3);
  await btn3.click(); // confirmation « déjà republiée » acceptée automatiquement
  const err = await waitFor(async () => { const t = await text(page, '#vr-page'); return /429/.test(t) ? t : null; }, 25000);
  check('3. 429 : message clair et arrêt', err && /ralentir/.test(err), oneLine(err));
  check('3. 429 : aucune nouvelle tentative, aucun brouillon', log.photos.length === before.photos + 1 && log.drafts.length === before.drafts);
  st = await storage();
  check('3. 429 : file libérée', !st.vr_queue);

  // ================= 4. page Modifier sans données (navigation interne) → un rechargement puis brouillon
  photoMode = 'ok';
  before = { drafts: log.drafts.length };
  await page.goto(`https://www.vinted.fr/items/${SPA}-x`);
  await (await fabOn(page)).click();
  const reloaded = await waitFor(async () => log.drafts.length > before.drafts, 45000);
  check('4. données absentes : rechargement unique puis brouillon créé', reloaded && loads[`/items/${SPA}/edit`] === 2, `chargements : ${loads[`/items/${SPA}/edit`]}`);
  await waitFor(async () => /\/items\/\d+\/edit/.test(page.url()) && !page.url().includes(`/items/${SPA}/`), 15000); // le brouillon s'ouvre

  // ================= 5. page qui n'est pas l'appli (blocage) : pas de rechargement, arrêt
  before = { photos: log.photos.length, drafts: log.drafts.length };
  await page.goto(`https://www.vinted.fr/items/${NONEXT}-x`);
  await (await fabOn(page)).click();
  const blocked = await waitFor(async () => { const t = await text(page, '#vr-page'); return /inattendue/.test(t) ? t : null; }, 20000);
  check('5. page de blocage : erreur, sans rechargement ni envoi', blocked && loads[`/items/${NONEXT}/edit`] === 1 && log.photos.length === before.photos && log.drafts.length === before.drafts, oneLine(blocked));

  // ================= 6. visite manuelle d'une page Modifier : rien ne part tout seul
  before = { photos: log.photos.length };
  await page.goto(`https://www.vinted.fr/items/${B1}/edit`);
  const manualFab = await fabOn(page);
  await sleep(2500);
  check('6. visite manuelle : bouton affiché, aucune requête', manualFab && log.photos.length === before.photos);

  // ================= 7. profil : sélection de plusieurs annonces → formulaire → lot
  before = { drafts: log.drafts.length, pages: context.pages().length };
  await page.goto(`https://www.vinted.fr/member/${ME}-moi`);
  const pfab = await fabOn(page);
  check('7. bouton « Republier » en bas à droite du profil', pfab && (await pfab.innerText()).includes('Republier'));
  await pfab.click();
  const decorated = await waitFor(async () => ((await page.locator('.vr-check').count()) === 3 ? true : null), 10000);
  const tag = await text(page, '.vr-tag');
  check('7. mode sélection : 3 cases à cocher, le brouillon est exclu', decorated && /Brouillon/.test(tag), `étiquette : ${tag}`);
  for (const id of [B1, B2, B3, DRAFTED]) await page.locator(`[data-vr-card="${id}"]`).click();
  check('7. un clic coche la carte sans ouvrir l’annonce', page.url().includes(`/member/${ME}`));
  const bar = await text(page, '#vr-selbar');
  check('7. barre : 3 annonces sélectionnées (le brouillon refusé)', /3 annonces sélectionnées/.test(bar), oneLine(bar));
  await page.locator('#vr-selbar [data-vr="go"]').click();
  const modal = page.locator('.vr-modal');
  await modal.waitFor({ timeout: 5000 });
  const mtxt = await modal.innerText();
  check('7. formulaire : les 3 annonces, délais, limite, plage horaire, mode brouillon (publication auto grisée)',
    /Republier 3 annonces/.test(mtxt) && /Délai entre deux republications/.test(mtxt) && /Limite par jour/.test(mtxt) && /plage horaire/.test(mtxt)
      && /Brouillons/.test(mtxt) && (await modal.locator('input[name=mode][disabled]').count()) === 1, oneLine(mtxt));
  await modal.locator('[name=minDelayMin]').fill('1');
  await modal.locator('[name=maxDelayMin]').fill('1');
  await modal.locator('[name=shuffle]').uncheck();
  await modal.locator('[data-vr=go]').click();
  const started = await waitFor(async () => { const t = await text(page, '#vr-side'); return /Republication/.test(t) ? t : null; }, 10000);
  // 11. Couverture studio IA préparée (et gardée) dans le panel pour la 1re annonce du lot :
  // envoyée telle quelle en photo 1, puis toutes les vraies photos. (On la pose pendant l'attente du délai.)
  const STUDIO_JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
  const studioPhotos0 = log.photos.length;
  await sw.evaluate(async ({ id, dataUrl }) => {
    const q = (await chrome.storage.local.get('vr_queue')).vr_queue;
    q.items[0].studio = true;
    await chrome.storage.local.set({ vr_queue: q, ['vr_studio_' + id]: { dataUrl, at: Date.now() } });
  }, { id: String(B1), dataUrl: 'data:image/jpeg;base64,' + STUDIO_JPG.toString('base64') });
  check('7. lot lancé : panneau de suivi sur le profil', started && (await page.locator('.vr-modal').count()) === 0, oneLine(started));
  // Le lot attend le délai réglé depuis la dernière republication (la simple du scénario 4).
  const lastSingle = log.drafts[before.drafts - 1];
  const first = await waitFor(async () => (log.drafts.length >= before.drafts + 1 ? log.drafts[log.drafts.length - 1] : null), 120000);
  const gap1 = first && lastSingle ? Math.round((first.at - lastSingle.at) / 1000) : null;
  check('7. 1re annonce : brouillon créé dans un onglet de travail', first && context.pages().length === before.pages + 1);
  check('7. 1re annonce pas avant le délai depuis la dernière republication', gap1 >= 55, `écart : ${gap1} s`);
  const sBatch = log.photos.slice(studioPhotos0).filter((x) => x.id && x.at <= first.at);
  const sFile = sBatch[0] && multipart(sBatch[0].body, 'photo[file]');
  check('11. couverture studio IA : envoyée telle quelle en photo 1, puis toutes les vraies photos, dans le brouillon en tête',
    sFile && sFile.value === STUDIO_JPG.toString('latin1') && sFile.filename === 'photo_1.jpg' && sBatch.length === PHOTOS.length + 1
      && first.body.draft.assigned_photos.length === PHOTOS.length + 1 && first.body.draft.assigned_photos[0].id === sBatch[0].id, `${sBatch.length} photos`);
  check('11. couverture studio utilisée : effacée de ce PC', !(await storage())['vr_studio_' + B1]);
  st = await storage();
  check('7. réglages enregistrés et appliqués (1 min, ordre conservé)', st.vr_settings?.minDelayMin === 1 && st.vr_queue?.items.map((i) => Number(i.id)).join() === [B1, B2, B3].join());
  const countdown = await waitFor(async () => { const t = await text(page, '#vr-side'); return /Prochaine dans/.test(t) ? t : null; }, 15000);
  check('7. compte à rebours avant la suivante', countdown, oneLine(countdown));
  const second = await waitFor(async () => (log.drafts.length >= before.drafts + 2 ? log.drafts[log.drafts.length - 1] : null), 120000);
  const gap = second && first ? Math.round((second.at - first.at) / 1000) : null;
  check('7. 2e annonce après le délai réglé (~1 min)', second && gap >= 55, `écart : ${gap} s`);

  // pause / reprise : la 3e part à la reprise, sans attendre
  const pauseBtn = await waitFor(async () => {
    const b = page.locator('#vr-side').getByRole('button', { name: 'Pause' });
    return (await b.count()) && /Prochaine dans/.test(await text(page, '#vr-side')) ? b : null;
  }, 20000);
  await pauseBtn.click();
  const pausedTxt = await waitFor(async () => { const t = await text(page, '#vr-side'); return /en pause/i.test(t) ? t : null; }, 10000);
  st = await storage();
  check('7. pause : lot suspendu', pausedTxt && st.vr_queue?.state === 'paused');
  await sleep(1500);
  check('7. pause : rien ne part pendant la pause', log.drafts.length === before.drafts + 2);
  await page.locator('#vr-side').getByRole('button', { name: 'Reprendre' }).click();
  const third = await waitFor(async () => (log.drafts.length >= before.drafts + 3 ? log.drafts[log.drafts.length - 1] : null), 120000);
  const gap3 = third && second ? Math.round((third.at - second.at) / 1000) : null;
  check('7. reprise : 3e annonce traitée, sans raccourcir le délai réglé', third && gap3 >= 55, `écart : ${gap3} s`);
  const done = await waitFor(async () => { const t = await text(page, '#vr-side'); return /terminée/.test(t) ? t : null; }, 15000);
  check('7. fin : « 3 brouillons créés », liens vers chaque brouillon', done && /3 brouillons/.test(done) && (await page.locator('#vr-side [data-vr-open]').count()) === 3, oneLine(done));
  const closed = await waitFor(async () => context.pages().length === before.pages, 10000);
  check('7. onglet de travail fermé à la fin', closed, `${context.pages().length} onglets`);
  st = await storage();
  check('7. historique : 3 de plus', st.vr_history?.length === 5, `${st.vr_history?.length} entrées`);
  await page.locator('#vr-side').getByRole('button', { name: 'Fermer' }).click();
  st = await waitFor(async () => { const s = await storage(); return !s.vr_queue ? s : null; }, 5000);
  check('7. « Fermer » libère la file', st);

  // ================= 8. rappel des anciennes annonces à supprimer, avec « Masquer »
  const reminder = await waitFor(async () => { const t = await text(page, '#vr-side'); return /Anciennes annonces à supprimer/.test(t) ? t : null; }, 10000);
  const rows = await page.locator('#vr-side [data-vr-hide]').count();
  check('8. rappel sur le profil : une ligne par ancienne annonce non supprimée (4)', reminder && rows === 4, `${rows} lignes`);
  await page.locator('#vr-side [data-vr-hide]').first().click();
  const fewer = await waitFor(async () => ((await page.locator('#vr-side [data-vr-hide]').count()) === 3 ? true : null), 5000);
  check('8. « Masquer » retire la ligne', fewer);

  // ================= 9. annonce d'un autre vendeur : pas de bouton
  await page.goto(`https://www.vinted.fr/items/${OTHER}-x`);
  await sleep(9000);
  check('9. pas de bouton « Republier » sur l’annonce d’un autre vendeur', (await page.locator('#vr-fab').count()) === 0);

  // ================= 10. lot lancé avec « supprimer l’ancienne dès que la nouvelle est en ligne »
  const PUB = 880, LATER = 881, OLD_A = 601, OLD_B = 602;
  extraWardrobe = [wardrobeItem(PUB, 'Pull republié')]; // LATER absent : publication pas encore vue
  await sw.evaluate((x) => chrome.storage.local.get('vr_drafts').then((s) => chrome.storage.local.set({ vr_drafts: [...(s.vr_drafts || []),
    { oldId: x.OLD_A, draftId: x.PUB, title: 'Pull republié', at: Date.now(), deleted: false, autoDelete: true },
    { oldId: x.OLD_B, draftId: x.LATER, title: 'Pas encore publiée', at: Date.now(), deleted: false, autoDelete: true }] })),
    { PUB: String(PUB), LATER: String(LATER), OLD_A: String(OLD_A), OLD_B: String(OLD_B) });
  const del0 = log.deletes.length;
  await page.goto(`https://www.vinted.fr/member/${ME}-moi`);
  const autoA = await waitFor(async () => log.deletes.some((d) => d.path === `/api/v2/items/${OLD_A}/delete`), 20000);
  check('10. nouvelle vue en ligne sur le profil : ancienne supprimée sans clic, avec CSRF', autoA && log.deletes.slice(del0).every((d) => d.headers['x-csrf-token']));
  await sleep(12000);
  check('10. nouvelle pas encore vue en ligne : l’ancienne reste', !log.deletes.some((d) => d.path === `/api/v2/items/${OLD_B}/delete`) && log.deletes.length === del0 + 1, `${log.deletes.length - del0} suppression(s)`);
  st = await storage();
  check('10. ancienne notée supprimée', st.vr_drafts.find((d) => d.oldId === String(OLD_A))?.deleted === true);
  // Vinted refuse (403) : arrêt net, noté, jamais retenté
  deleteMode = 'forbidden';
  extraWardrobe = [wardrobeItem(PUB, 'Pull republié'), wardrobeItem(LATER, 'Pas encore publiée')];
  await page.goto(`https://www.vinted.fr/member/${ME}-moi`);
  const triedB = await waitFor(async () => log.deletes.some((d) => d.path === `/api/v2/items/${OLD_B}/delete`), 20000);
  await sleep(12000);
  await page.reload();
  await sleep(8000);
  st = await storage();
  const recB = st.vr_drafts.find((d) => d.oldId === String(OLD_B));
  check('10. refus 403 : une seule tentative, échec noté, ancienne gardée', triedB && log.deletes.filter((d) => d.path === `/api/v2/items/${OLD_B}/delete`).length === 1 && recB?.deleteError && recB?.deleted === false, oneLine(recB?.deleteError));} catch (e) {
  check('déroulé sans exception', false, e.stack);
} finally {
  await context.close();
  try { rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} vérifications OK`);
process.exit(failed.length ? 1 : 0);
