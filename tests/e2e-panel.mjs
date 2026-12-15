// Test de bout en bout du panel « Mes annonces » : la vraie extension dans Chromium, sur un faux
// vinted.fr (le DNS des vrais sites est bloqué : rien ne part chez Vinted). Environ 20 s.
// Usage : npm run test:e2e-panel   (mêmes variables que tests/e2e.mjs)
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, existsSync, rmSync } from 'node:fs';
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
const N = 27; // deux pages de penderie
const item = (i) => ({
  id: 1000 + i, title: i === 3 ? 'Pull Noël rouge' : `Article ${i}`, url: `/items/${1000 + i}-article`, user_id: ME, can_edit: true,
  is_draft: i === 5, is_closed: i === 6, is_reserved: i === 7, view_count: i, favourite_count: i % 4,
  price: { amount: String(10 + i), currency_code: 'EUR' }, brand: 'Marque', size: 'M', status: 'Très bon état',
  photos: [{ id: i, url: `https://images1.vinted.net/p${i}.jpg`, thumbnails: [{ type: 'thumb310x430', url: `https://images1.vinted.net/t${i}.jpg` }] }],
});
const hits = [];
let mode = 'ok';

const userDataDir = mkdtempSync(path.join(tmpdir(), 'vp-e2e-'));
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
    if (u.pathname.startsWith('/api/')) hits.push({ path: u.pathname + u.search, headers: req.headers() });
    if (u.pathname === '/api/v2/users/current') return json({ user: { id: ME, login: 'nico_test' } });
    if (u.pathname === `/api/v2/wardrobe/${ME}/items`) {
      if (mode === 'limit') return json({ code: 106 }, 429);
      const page = Number(u.searchParams.get('page'));
      const all = Array.from({ length: N }, (_, i) => item(i + 1));
      return json({ items: all.slice((page - 1) * 20, page * 20), pagination: { current_page: page, total_pages: 2, total_entries: N } });
    }
    return route.fulfill({ contentType: 'text/html', body: `<html><head><meta name="csrf-token" content="csrf-meta"></head><body>Vinted</body></html>`,
      headers: { 'set-cookie': 'anon_id=anon-123; Path=/' } });
  });

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;

  const vt = await context.newPage(); // onglet Vinted déjà ouvert (cas courant). L'onglet créé par l'extension n'est pas intercepté par Playwright.
  await vt.goto('https://www.vinted.fr/');
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/panel.html`);
  await panel.waitForFunction(() => document.querySelectorAll('.card').length > 0 && !document.querySelector('#refresh').disabled, null, { timeout: 30000 }).catch(async (e) => { console.log('MSG:', await panel.textContent('#msg'), 'HITS:', JSON.stringify(hits.map((h) => h.path)), 'PAGES:', context.pages().map((p) => p.url())); throw e; });

  const pages = context.pages().map((p) => p.url());
  check('aucun onglet en plus : l’onglet Vinted ouvert est réutilisé', pages.filter((u) => u.startsWith('https://www.vinted.fr')).length === 1, pages.join(' | '));
  check('le panel reste l’onglet visible', await panel.evaluate(() => document.visibilityState === 'visible'));
  const wardrobe = hits.filter((h) => h.path.startsWith('/api/v2/wardrobe'));
  check('seules les requêtes relevées sont faites', hits.every((h) => /^\/api\/v2\/(users\/current|wardrobe\/4242\/items\?page=\d&per_page=20&order=relevance)$/.test(h.path)), hits.map((h) => h.path).join(', '));
  check('les deux pages de la penderie sont lues', wardrobe.length === 2);
  check('en-têtes du site (x-anon-id, x-csrf-token)', wardrobe[0] && wardrobe[0].headers['x-anon-id'] === 'anon-123' && wardrobe[0].headers['x-csrf-token'] === 'csrf-meta');
  check('toutes les annonces sont affichées', await panel.locator('.card').count() === N);
  check('le compte est affiché', (await panel.textContent('#who')) === 'nico_test');
  const stat = await panel.locator('.stat b').first().textContent();
  check('compteur « En ligne » juste', stat === String(N - 3), stat);

  await panel.fill('#q', 'noel');
  check('recherche sans accent', await panel.locator('.card').count() === 1 && /Pull Noël/.test(await panel.locator('.card .title').first().textContent()));
  await panel.fill('#q', '');
  await panel.click('[data-status="draft"]');
  check('filtre Brouillons', await panel.locator('.card').count() === 1);
  await panel.click('[data-status="all"]');
  await panel.selectOption('#sort', 'price-desc');
  check('tri par prix', (await panel.locator('.card .price').first().textContent()) === '37,00 €');
  check('lien Modifier vers la page Vinted', (await panel.locator('.card a', { hasText: 'Modifier' }).first().getAttribute('href')).startsWith('https://www.vinted.fr/items/'));
  check('pas de Modifier sur une vendue', await panel.locator('.card', { has: panel.locator('.badge.sold') }).locator('a', { hasText: 'Modifier' }).count() === 0);

  // Rouvrir : affichage immédiat depuis la dernière lecture, sans nouvelle requête.
  const before = hits.length;
  await panel.reload();
  await panel.waitForSelector('.card');
  check('réouverture : affichage depuis le cache, aucune requête', hits.length === before && await panel.locator('.card').count() === N);

  // Refus de Vinted : message clair, la liste reste.
  mode = 'limit';
  await panel.click('#refresh');
  await panel.waitForFunction(() => !document.querySelector('#refresh').disabled && !document.querySelector('#msg').hidden && /429/.test(document.querySelector('#msg').textContent), null, { timeout: 20000 });
  check('429 : arrêt net avec message', /Trop de requêtes/.test(await panel.textContent('#msg')));
  check('429 : une seule requête de penderie, aucun nouvel essai', hits.filter((h) => h.path.startsWith('/api/v2/wardrobe')).length === 3);
  check('429 : les annonces restent affichées', await panel.locator('.card').count() === N);
  await panel.screenshot({ path: path.join(extDir, 'docs', '4-panel.png') });
} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} vérifications OK`);
process.exit(bad ? 1 : 0);
