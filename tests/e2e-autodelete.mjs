// Suppression automatique de l’ancienne annonce depuis le panel : vraie extension dans Chromium,
// faux vinted.fr (DNS des vrais sites bloqué : rien ne part chez Vinted). Environ 15 s.
// Usage : npm run test:e2e-autodelete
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

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
const ME = 4242;
// 1 : ancienne en ligne, 2 : sa nouvelle version, publiée → 1 doit être supprimée.
// 3 : ancienne, 4 : nouvelle encore brouillon → rien.  5 : ancienne VENDUE, 6 : nouvelle en ligne → rien.
// 7 : ancienne, 8 : nouvelle en ligne, mais lot lancé SANS l’option → rien.
const st = { 1: {}, 2: {}, 3: {}, 4: { is_draft: true }, 5: { is_closed: true }, 6: {}, 7: {}, 8: {} };
const item = (i) => ({
  id: i, title: `Article ${i}`, url: `/items/${i}-article`, user_id: ME, can_edit: true, is_draft: false, is_closed: false, is_reserved: false,
  view_count: 1, favourite_count: 0, price: { amount: '10', currency_code: 'EUR' }, brand: 'Marque', size: 'M', status: 'Bon état',
  photos: [{ id: i, url: `https://images1.vinted.net/p${i}.jpg` }], ...st[i],
});
const hits = [];
let deleteStatus = 200;
const userDataDir = mkdtempSync(path.join(tmpdir(), 'vp-e2e-del-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath, headless: true,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`,
    '--host-resolver-rules=MAP www.vinted.fr ~NOTFOUND, MAP images1.vinted.net ~NOTFOUND'],
});
try {
  await context.route('https://images1.vinted.net/**', (r) => r.fulfill({ status: 404 }));
  await context.route('https://www.vinted.fr/**', (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const json = (b, s = 200) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.pathname.startsWith('/api/')) hits.push({ method: req.method(), path: u.pathname + u.search, headers: req.headers() });
    if (u.pathname === '/api/v2/users/current') return json({ user: { id: ME, login: 'nico_test' } });
    if (u.pathname === `/api/v2/wardrobe/${ME}/items`) {
      const ids = Object.keys(st).map(Number).filter((i) => st[i] !== 'gone');
      return json({ items: ids.map(item), pagination: { current_page: 1, total_pages: 1, total_entries: ids.length } });
    }
    const del = u.pathname.match(/^\/api\/v2\/items\/(\d+)\/delete$/);
    if (del && req.method() === 'POST') {
      if (deleteStatus === 200) st[del[1]] = 'gone';
      return json(deleteStatus === 200 ? { code: 0 } : { code: 106 }, deleteStatus);
    }
    return route.fulfill({ contentType: 'text/html', body: `<html><head><meta name="csrf-token" content="csrf-meta"></head><body>Vinted</body></html>`,
      headers: { 'set-cookie': 'anon_id=anon-123; Path=/' } });
  });

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  const vt = await context.newPage();
  await vt.goto('https://www.vinted.fr/');
  const now = Date.now();
  const rec = (oldId, draftId, autoDelete, o = {}) => ({ oldId: String(oldId), draftId: String(draftId), title: `Article ${oldId}`, at: now - 3600e3, autoDelete, deleted: false, ...o });
  await sw.evaluate((drafts) => chrome.storage.local.set({ vr_drafts: drafts }), [rec(1, 2, true), rec(3, 4, true), rec(5, 6, true), rec(7, 8, false)]);

  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/panel.html`);
  const settled = () => panel.waitForFunction(() => !document.querySelector('#refresh').disabled && /supprimée|pas été supprimée/.test(document.querySelector('#msg').textContent), null, { timeout: 30000 });
  await settled().catch(async (e) => { console.log('MSG:', await panel.textContent('#msg'), JSON.stringify(hits.map((h) => h.method + ' ' + h.path))); throw e; });

  const dels = hits.filter((h) => h.method === 'POST');
  check('une seule suppression : l’ancienne dont la nouvelle est en ligne', dels.length === 1 && dels[0].path === '/api/v2/items/1/delete', dels.map((h) => h.path).join(', '));
  check('suppression avec les en-têtes du site (x-csrf-token, x-anon-id)', dels[0] && dels[0].headers['x-csrf-token'] === 'csrf-meta' && dels[0].headers['x-anon-id'] === 'anon-123');
  const drafts = await sw.evaluate(() => chrome.storage.local.get('vr_drafts').then((x) => x.vr_drafts));
  check('l’annonce est notée supprimée, les autres non', drafts.map((d) => !!d.deleted).join() === 'true,false,false,false', JSON.stringify(drafts.map((d) => d.deleted)));
  check('message clair dans le panel', /1 ancienne annonce supprimée/.test(await panel.textContent('#msg')), await panel.textContent('#msg'));
  check('l’ancienne disparaît du panel', !(await panel.$('[data-item-id="1"]')) && !!(await panel.$('[data-item-id="2"]')));

  // Deuxième actualisation : rien à refaire.
  await panel.click('#refresh');
  await panel.waitForFunction(() => !document.querySelector('#refresh').disabled, null, { timeout: 30000 });
  check('pas de nouvelle suppression à l’actualisation suivante', hits.filter((h) => h.method === 'POST').length === 1);

  // Le brouillon 4 est publié, mais Vinted refuse la suppression : noté, message, jamais retenté.
  st[4] = {}; deleteStatus = 403;
  await panel.click('#refresh');
  await settled();
  check('refus de Vinted : message pour supprimer à la main', /n’a pas été supprimée.*403/.test(await panel.textContent('#msg')), await panel.textContent('#msg'));
  await panel.click('#refresh');
  await panel.waitForFunction(() => !document.querySelector('#refresh').disabled, null, { timeout: 30000 });
  check('refus : jamais retenté', hits.filter((h) => h.method === 'POST').length === 2);
} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} vérifications OK`);
process.exit(bad ? 1 : 0);
