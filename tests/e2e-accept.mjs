// « Accepter » un brouillon depuis le panel : publication (POST …/completion, HAR du 18/12) puis
// suppression de l’ancienne. Vraie extension dans Chromium, faux vinted.fr (rien ne part chez Vinted).
// Usage : npm run test:e2e-accept
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const extDir = process.env.EXT_DIR ?? path.resolve(here, '..');
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'C:/Users/ptitp/Claude/Projects/vinted-outreach/node_modules/playwright-core');
const pwCache = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const chromePath = process.env.CHROME_PATH ?? (existsSync(pwCache)
  ? readdirSync(pwCache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
      .map((d) => path.join(pwCache, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p))
  : undefined);
if (!chromePath) throw new Error('Chromium introuvable : CHROME_PATH=…\\chrome.exe');
const { MODEL, PHOTOS, SESSION, pageHtml } = require('./fixture.js');

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
const ME = 4242;
// 501 ancienne en ligne → brouillon 777.  502 ancienne VENDUE → brouillon 778.
// 503 ancienne en ligne → brouillon 779 déjà publié à la main sur Vinted : ne doit PAS être proposé.
// 505 → 781 et 506 → 782 : deux brouillons de plus pour « Tout accepter ».
const st = { 501: {}, 777: { is_draft: true }, 502: { is_closed: true }, 778: { is_draft: true }, 503: {}, 779: {}, 505: {}, 781: { is_draft: true }, 506: {}, 782: { is_draft: true } };
const item = (i) => ({
  id: i, title: `Article ${i}`, url: `/items/${i}-article`, user_id: ME, can_edit: true, is_draft: false, is_closed: false, is_reserved: false,
  view_count: 1, favourite_count: 0, price: { amount: '15', currency_code: 'EUR' }, brand: 'Marque', size: 'M', status: 'Bon état',
  photos: [{ id: i, url: `https://images1.vinted.net/p${i}.jpg` }], ...st[i],
});
const log = { completions: [], deletes: [] };
let completionStatus = 200;
const userDataDir = mkdtempSync(path.join(tmpdir(), 'vp-e2e-acc-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath, headless: true,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`,
    '--host-resolver-rules=MAP www.vinted.fr ~NOTFOUND, MAP images1.vinted.net ~NOTFOUND'],
});
context.on('page', (p) => p.on('dialog', (d) => d.accept()));
try {
  await context.route('https://images1.vinted.net/**', (r) => r.fulfill({ status: 404 }));
  await context.route('https://www.vinted.fr/**', (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const p = u.pathname;
    const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/v2/users/current') return json({ user: { id: ME, login: 'nico_test' } });
    if (p === `/api/v2/wardrobe/${ME}/items`) {
      const ids = Object.keys(st).map(Number).filter((i) => st[i] !== 'gone');
      return json({ items: ids.map(item), pagination: { current_page: 1, total_pages: 1, total_entries: ids.length } });
    }
    const cm = p.match(/^\/api\/v2\/item_upload\/drafts\/(\d+)\/completion$/);
    if (cm && req.method() === 'POST') {
      log.completions.push({ id: cm[1], headers: req.headers(), body: JSON.parse(req.postData()) });
      if (completionStatus !== 200) return json({ code: 106 }, completionStatus);
      st[cm[1]] = {};
      return json({ item: { id: Number(cm[1]) }, after_upload_actions: ['show_upload_another_item_tip'], code: 0 });
    }
    const dm = p.match(/^\/api\/v2\/items\/(\d+)\/delete$/);
    if (dm && req.method() === 'POST') { log.deletes.push(dm[1]); st[dm[1]] = 'gone'; return json({ code: 0, message: 'Ok', message_code: 'ok' }); }
    if (p.startsWith('/api/')) return json({ code: 0 });
    const em = p.match(/^\/items\/(\d+)\/edit$/);
    if (em) {
      const id = Number(em[1]);
      const isDraft = !!(st[id] && st[id].is_draft);
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: pageHtml({ ...MODEL, id, isDraft }, PHOTOS, '') });
    }
    return route.fulfill({ contentType: 'text/html', body: `<html><head><meta name="csrf-token" content="csrf-meta"></head><body>Vinted</body></html>`,
      headers: { 'set-cookie': 'anon_id=anon-123; Path=/' } });
  });

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  // Un onglet créé par l'extension doit laisser à Playwright le temps de brancher le faux Vinted avant de naviguer :
  // sans ça, le test échouait au hasard.
  await sw.evaluate(() => { const update = chrome.tabs.update.bind(chrome.tabs); chrome.tabs.update = async (id, o) => { if (o && o.url) await new Promise((r) => setTimeout(r, 700)); return update(id, o); }; });
  const vt = await context.newPage();
  await vt.goto('https://www.vinted.fr/');
  const now = Date.now();
  const rec = (oldId, draftId) => ({ oldId: String(oldId), draftId: String(draftId), title: `Article ${oldId}`, at: now - 3600e3, autoDelete: false, deleted: false });
  await sw.evaluate((drafts) => chrome.storage.local.set({ vr_drafts: drafts }), [rec(501, 777), rec(502, 778), rec(503, 779), rec(505, 781), rec(506, 782)]);

  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/panel.html`);
  await panel.waitForFunction(() => !document.querySelector('#refresh').disabled && document.querySelectorAll('#pending [data-accept]').length === 4, null, { timeout: 30000 })
    .catch(async (e) => { console.log('MSG:', await panel.textContent('#msg'), 'PENDING:', await panel.textContent('#pending')); throw e; });
  check('liste « Brouillons à valider » : les 4 brouillons, avec Accepter, et « Tout accepter »', await panel.locator('[data-accept-all]').count() === 1);
  check('brouillon publié à la main : pas à « Accepter », mais doublon proposé (Supprimer l’ancienne)', await panel.locator('[data-accept="779"]').count() === 0 && await panel.locator('[data-dup-delete="503"]').count() === 1);
  const txt = await panel.textContent('#pending');
  check('on annonce ce qui arrivera à l’ancienne (supprimée / gardée car vendue)', /l’ancienne sera supprimée/.test(txt) && /ancienne vendue : elle sera gardée/.test(txt), txt.replace(/\s+/g, ' ').slice(0, 200));
  if (process.env.SHOT) await panel.locator('#pending').screenshot({ path: process.env.SHOT });
  const pagesBefore = context.pages().length;

  await panel.click('[data-accept="777"]');
  await panel.waitForFunction(() => /Publiée · ancienne supprimée/.test(document.querySelector('#pending').textContent), null, { timeout: 40000 })
    .catch(async (e) => { console.log('PENDING:', await panel.textContent('#pending'), 'MSG:', await panel.textContent('#msg')); throw e; });
  check('le brouillon est publié par POST …/drafts/777/completion', log.completions.length === 1 && log.completions[0].id === '777');
  const b = log.completions[0] && log.completions[0].body;
  check('corps de la publication : celui du HAR (draft.id, photos, session)', b && b.draft.id === 777 && b.upload_session_id === SESSION && b.draft.temp_uuid === SESSION
    && b.push_up === false && b.draft.assigned_photos.length === PHOTOS.length && b.draft.assigned_photos[0].id === PHOTOS[0].id && b.draft.title === MODEL.title);
  check('en-têtes du site sur la publication (x-csrf-token)', log.completions[0] && !!log.completions[0].headers['x-csrf-token']);
  check('l’ancienne (501) est supprimée APRÈS la publication', log.deletes.join() === '501');
  for (let i = 0; i < 30 && context.pages().length !== pagesBefore; i++) await panel.waitForTimeout(200);
  check('l’onglet de publication est refermé', context.pages().length === pagesBefore, String(context.pages().length));
  const drafts = await sw.evaluate(() => chrome.storage.local.get('vr_drafts').then((x) => x.vr_drafts));
  check('brouillon noté publié, ancienne notée supprimée', drafts[0].published === true && drafts[0].deleted === true);
  await panel.waitForFunction(() => !document.querySelector('[data-item-id="501"]') && !document.querySelector('#refresh').disabled, null, { timeout: 20000 }).catch(() => {});
  check('le panel se met à jour tout seul : l’ancienne n’apparaît plus', !(await panel.$('[data-item-id="501"]')));

  // Brouillon dont l’ancienne est vendue : publié, l’ancienne n’est jamais supprimée. Puis refus de Vinted.
  completionStatus = 403;
  await panel.click('[data-accept="778"]');
  await panel.waitForFunction(() => /⚠/.test(document.querySelector('#pending').textContent), null, { timeout: 40000 });
  check('refus de Vinted (403) : erreur affichée, rien supprimé', /403/.test(await panel.textContent('#pending')) && log.deletes.join() === '501');
  await panel.waitForFunction(() => !document.querySelector('#refusal').hidden, null, { timeout: 10000 }).catch(() => {});
  check('refus 403 : bandeau clair dans le panel (captcha, protection changée, capture HAR)', /Vinted a refusé 1 action/.test(await panel.textContent('#refusal')) && /capture HAR/.test(await panel.textContent('#refusal')));
  await panel.click('[data-refusal-ok]');
  await panel.waitForFunction(() => document.querySelector('#refusal').hidden);
  check('bandeau : « Compris » le ferme', true);
  completionStatus = 200;
  await panel.click('[data-accept="778"]');
  await panel.waitForFunction(() => /✓ Publiée/.test([...document.querySelectorAll('#pending .pend')].find((x) => /Article 778/.test(x.textContent)).textContent), null, { timeout: 40000 });
  check('ancienne vendue : brouillon publié, ancienne JAMAIS supprimée', log.completions.filter((c) => c.id === '778').length === 2 && log.deletes.join() === '501');

  // Doublon : nouvelle publiée à la main, ancienne encore en ligne → « Supprimer l'ancienne » sur clic.
  await panel.click('[data-dup-delete="503"]');
  await panel.waitForFunction(() => !document.querySelector('[data-dup-delete="503"]'), null, { timeout: 20000 });
  check('doublon : l’ancienne (503) supprimée sur clic, la ligne disparaît', log.deletes.includes('503') && !log.completions.some((c) => c.id === '779'));

  // « Tout accepter » : une confirmation, puis un brouillon à la fois ; les anciennes en ligne supprimées.
  await panel.click('[data-accept-all]');
  await panel.waitForFunction(() => /2 brouillons publiés/.test(document.querySelector('#msg').textContent), null, { timeout: 120000 })
    .catch(async (e) => { console.log('MSG:', await panel.textContent('#msg'), 'PENDING:', await panel.textContent('#pending')); throw e; });
  const order = log.completions.map((c) => c.id).filter((id) => id === '781' || id === '782');
  check('Tout accepter : 781 puis 782 publiés, un à la fois, anciennes 505 et 506 supprimées', order.join() === '781,782' && log.deletes.includes('505') && log.deletes.includes('506'));

  // « ↻ Republier » sur une carte : la fenêtre Republier pour cette annonce seule.
  await panel.click('[data-tab="listings"]');
  await panel.waitForSelector('[data-relist-one]', { timeout: 20000 });
  const one = await panel.getAttribute('[data-relist-one]', 'data-relist-one');
  await panel.click(`[data-relist-one="${one}"]`);
  await panel.waitForFunction(() => document.querySelector('#relist').open);
  check('carte : « ↻ Republier » ouvre la fenêtre pour 1 annonce', /Republier 1 annonce\b/.test(await panel.textContent('#relist-title')));
  await panel.evaluate(() => document.querySelector('#relist').close());
  check('fenêtre fermée sans lancer : rien de sélectionné, aucune file', await panel.locator('.card.picked').count() === 0 && !(await sw.evaluate(() => chrome.storage.local.get('vr_queue').then((x) => x.vr_queue && x.vr_queue.items && x.vr_queue.items.length))));
} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} vérifications OK`);
process.exit(bad ? 1 : 0);
