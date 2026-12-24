// Test de bout en bout de « Prix à revoir » : relevé des prix, liste, réglages, sortie automatique, Accueil, sauvegarde.
// Faux vinted.fr (DNS des vrais sites bloqué). Environ 15 s.
// Usage : npm run test:e2e-repricing   (mêmes variables que tests/e2e.mjs)
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const extDir = process.env.EXT_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? 'C:/Users/ptitp/Claude/Projects/vinted-outreach/node_modules/playwright-core');
const pwCache = path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
const chromePath = process.env.CHROME_PATH ?? (existsSync(pwCache)
  ? readdirSync(pwCache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
      .map((d) => path.join(pwCache, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p))
  : undefined);
if (!chromePath) throw new Error('Chromium introuvable : CHROME_PATH=…\\chrome.exe');

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? ' — ' + String(detail).slice(0, 300) : ''}`); };
const shot = async (page, name, opt = {}) => { if (process.env.SHOT_DIR) { await page.mouse.move(2, 2); await page.waitForTimeout(400); await page.screenshot({ path: path.join(process.env.SHOT_DIR, name), ...opt }); } };
const ME = 4242, DAY = 864e5, ago = (n) => Date.now() - n * DAY;
const listing = (id, title, price, favourites, views) => ({
  id, title, url: `/items/${id}-x`, user_id: ME, can_edit: true, is_draft: false, is_closed: false, is_reserved: false,
  view_count: views, favourite_count: favourites, price: { amount: String(price), currency_code: 'EUR' }, brand: 'Marque', size: '', status: 'Très bon état',
  photos: [{ id: 1, url: 'https://images1.vinted.net/p.jpg', thumbnails: [{ type: 'thumb310x430', url: 'https://images1.vinted.net/t.jpg' }] }],
});
let items = [
  listing(501, 'Manette DualShock 4 noire, testée et nettoyée, avec câble', 21, 1, 80), // 34 j, historique de baisses, coût connu
  listing(502, 'Carte graphique GTX 1060 6 Go <b>MSI</b>', 80, 8, 240),                  // 50 j, beaucoup de favoris, coût inconnu
  listing(503, 'Jeu Zelda Switch', 35, 0, 6),                                            // 25 j, personne ne l'a vue
  listing(504, 'Lot de câbles HDMI', 12, 0, 40),                                          // 40 j, déjà au plancher
  listing(505, 'Console PS2 Slim', 45, 2, 60),                                            // 5 j : trop tôt
];
const seen = { 501: ago(34.2), 502: ago(50.2), 503: ago(25.2), 504: ago(40.2), 505: ago(5.2) };
const log501 = [[ago(33), 28], [ago(30), 25], [ago(28), 21]];
const vintedWrites = [];

const userDataDir = mkdtempSync(path.join(tmpdir(), 'vp-prix-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath, headless: true, viewport: { width: 1280, height: 860 }, colorScheme: 'light', acceptDownloads: true,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`,
    '--host-resolver-rules=MAP www.vinted.fr ~NOTFOUND, MAP images1.vinted.net ~NOTFOUND'],
});
try {
  await context.route('https://images1.vinted.net/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="310" height="430"><rect width="310" height="430" fill="#7a8b99"/></svg>' }));
  await context.route('https://www.vinted.fr/**', (route) => {
    const u = new URL(route.request().url()), json = (b) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) });
    if (route.request().method() !== 'GET') vintedWrites.push(route.request().method() + ' ' + u.pathname);
    if (u.pathname === '/api/v2/users/current') return json({ user: { id: ME, login: 'nico_test' } });
    if (u.pathname === `/api/v2/wardrobe/${ME}/items`) return json({ items, pagination: { current_page: 1, total_pages: 1, total_entries: items.length } });
    return route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="csrf-token" content="c"></head><body>Vinted</body></html>' });
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  const store = (k) => sw.evaluate((key) => chrome.storage.local.get(key).then((x) => x[key]), k);
  const put = (o) => sw.evaluate((x) => chrome.storage.local.set(x), o);
  await put({ vp_seen: seen, vp_price_log: { 501: log501 }, vp_purchase_costs: { 501: 8, 503: 10, 504: 10, 505: 20 } });

  const vt = await context.newPage(); await vt.goto('https://www.vinted.fr/');
  const panel = await context.newPage();
  panel.on('pageerror', (e) => check('aucune erreur dans le panel', false, e.message));
  await panel.goto(`chrome-extension://${extId}/panel.html`);
  const refreshed = () => panel.waitForFunction((n) => document.querySelectorAll('.card').length === n && !document.querySelector('#refresh').disabled, items.length, { timeout: 30000 });
  const refresh = async () => { await panel.click('#refresh'); await panel.waitForFunction(() => document.querySelector('#refresh').disabled).catch(() => {}); await refreshed(); };
  await refreshed();

  // ---- Relevé et Accueil
  await panel.waitForFunction(async () => Object.keys((await chrome.storage.local.get('vp_price_log')).vp_price_log || {}).length === 5);
  const first = await store('vp_price_log');
  check('relevé : premier prix observé de chaque annonce, sans ouvrir l’onglet Prix ; 501 inchangée', first[502].length === 1 && first[502][0][1] === 80 && first[501].length === 3);
  await panel.waitForSelector('[data-todo="repricing"]');
  check('Accueil : 3 annonces dont le prix est à revoir', /3\s*annonces dont le prix est à revoir/.test(await panel.textContent('[data-todo="repricing"]')), await panel.textContent('.dash-todo'));
  await panel.click('[data-todo="repricing"]');
  await panel.waitForTimeout(400);
  check('Accueil : « prix à revoir » amène à la liste, pas en haut de la page', await panel.evaluate(() => { const r = document.querySelector('#repricing-app').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight / 2; }));
  await panel.waitForSelector('#rp-due [data-rp-id]');
  check('la ligne de l’Accueil ouvre l’onglet Prix, au-dessus de l’assistant', await panel.evaluate(() => document.body.dataset.tab === 'pricing' && !!(document.querySelector('#repricing-app').compareDocumentPosition(document.querySelector('#pricing-assistant')) & Node.DOCUMENT_POSITION_FOLLOWING)));

  // ---- Liste
  const ids = () => panel.locator('#rp-due [data-rp-id]').evaluateAll((l) => l.map((x) => x.dataset.rpId).join());
  const row = (id) => panel.locator(`[data-rp-id="${id}"]`);
  check('liste triée : la plus en retard d’abord, la récente et celle au plancher absentes', await ids() === '502,501,503', await ids());
  const t501 = await row(501).textContent(), t502 = await row(502).textContent(), t503 = await row(503).textContent();
  check('501 : prix proposé, raison depuis le dernier changement, 2 baisses et tracé', /21,00\s€.*18,90\s€/s.test(t501) && /28 jours depuis le dernier changement de prix, 1 favori, 80 vues/.test(t501) && /2 baisses observées/.test(t501) && /Premier prix observé : 28,00\s€/.test(t501) && await row(501).locator('.rp-chart path').count() === 1, t501);
  check('502 : beaucoup de favoris = petite baisse, coût inconnu signalé, titre échappé', /76,00\s€/.test(t502) && /Prix d’achat inconnu/.test(t502) && t502.includes('<b>MSI</b>') && await row(502).locator('.rp-chart').count() === 0, t502);
  check('503 : personne ne l’a vue = baisse plus franche, photo et titre à revoir', /29,75\s€/.test(t503) && /photo de couverture et le titre/.test(t503) && /Au moins 25 jours en ligne, 0 favori, 6 vues/.test(t503), t503);
  check('lien « Modifier sur Vinted » : page Modifier de l’annonce', await row(501).getByRole('link', { name: 'Modifier sur Vinted' }).getAttribute('href') === 'https://www.vinted.fr/items/501/edit');
  await row(501).getByRole('button', { name: 'Copier le prix' }).click();
  await row(501).getByText('Copié ✓').waitFor();
  await panel.click('#pricing-offer'); await panel.keyboard.press('ControlOrMeta+V');
  check('« Copier le prix » : prix au format français', await panel.inputValue('#pricing-offer') === '18,90', await panel.inputValue('#pricing-offer'));
  await panel.fill('#pricing-offer', '');
  await panel.click('#rp-blocked summary');
  check('504 : au plancher, à part et sans prix proposé', /Déjà à ton plancher de 12,00\s€/.test(await row(504).textContent()) && await row(504).locator('[data-rp-act="copy"]').count() === 0);
  await shot(panel, 'prix-1280.png', { fullPage: true });

  // ---- Plancher saisi
  const floor = (id) => panel.locator(`[data-rp-floor="${id}"]`);
  await floor(502).fill('abc'); await floor(502).press('Tab');
  check('plancher illisible : message près du champ, saisie gardée', /Prix illisible/.test(await row(502).locator('.rp-err').textContent()) && await floor(502).inputValue() === 'abc');
  if (process.env.SHOT_DIR) await row(502).screenshot({ path: path.join(process.env.SHOT_DIR, 'prix-erreur.png') });
  await floor(502).fill('25 50'); await floor(502).press('Tab');
  await panel.waitForFunction(() => document.querySelector('[data-rp-floor="502"]').value === '25 50' && document.querySelector('[data-rp-id="502"] .rp-err'), null, { timeout: 3000 }).catch(() => {});
  check('plancher « 25 50 » : refusé près du champ, pas lu 2550', await row(502).locator('.rp-err').count() === 1 && !((await store('vp_repricing')) || { items: {} }).items[502], JSON.stringify(await store('vp_repricing')));
  await floor(502).fill('78,5'); await floor(502).press('Tab');
  await panel.waitForFunction(() => /78,50/.test(document.querySelector('[data-rp-id="502"] .rp-price').textContent));
  check('plancher saisi : la proposition s’arrête à 78,50 €', /limitée par ton plancher/.test(await row(502).textContent()) && (await store('vp_repricing')).items[502].floor === 78.5);
  await floor(503).fill('33');
  await put({ vp_purchase_costs: { 501: 9, 503: 10, 504: 10, 505: 20 } }); await panel.waitForTimeout(400);
  check('rafraîchissement pendant la saisie : rien n’est effacé, le curseur reste', await floor(503).inputValue() === '33' && await panel.evaluate(() => document.activeElement.dataset.rpFloor) === '503' && !(await store('vp_repricing')).items[503]);
  // Le champ s'enregistre quand on le quitte : le bouton cliqué juste après doit répondre du premier coup.
  await row(503).getByRole('button', { name: 'Revoir dans 14 jours' }).click({ delay: 250 });
  await panel.waitForFunction(async () => ((await chrome.storage.local.get('vp_repricing')).vp_repricing.items[503] || {}).later);
  const e503 = (await store('vp_repricing')).items[503];
  check('« Plus tard » juste après une saisie : les deux sont enregistrés', e503.floor === 33 && Math.round((e503.later.until - Date.now()) / DAY) === 14, JSON.stringify(e503));
  await panel.waitForFunction(() => !document.querySelector('#rp-due [data-rp-id="503"]'));

  // ---- Laisser ce prix, puis remettre
  await row(502).getByRole('button', { name: 'Laisser ce prix' }).click();
  await panel.waitForFunction(() => document.querySelector('#rp-aside summary')?.textContent.includes('(2)'));
  check('« Laisser ce prix » : sortie de la liste, confirmation affichée', await ids() === '501' && /prix laissé à 80,00/.test(await panel.textContent('#rp-status')));
  await panel.click('#rp-aside summary');
  await shot(panel, 'prix-cote.png', { fullPage: true });
  await panel.locator('#rp-aside [data-rp-id="502"]').getByRole('button', { name: 'Remettre dans la liste' }).click();
  await panel.waitForSelector('#rp-due [data-rp-id="502"]');
  check('« Remettre dans la liste » : elle revient, avec son plancher', await floor(502).inputValue() === '78,50');

  // ---- Règles
  await panel.click('#rp-settings summary');
  await panel.fill('#rp-days', '2,5'); await panel.click('#rp-settings-form [type=submit]');
  check('règle refusée : message sous le champ, le reste intact', /entier entre 1 et 365/.test(await panel.locator('.rp-field:has(#rp-days) .rp-err').textContent()) && (await store('vp_repricing')).settings.days === 21 && await panel.evaluate(() => document.activeElement.id) === 'rp-days');
  await panel.fill('#rp-days', '3'); await panel.selectOption('#rp-unit', 'euro');
  await panel.waitForSelector('#rp-dropEur');
  await panel.fill('#rp-dropEur', '3'); await panel.selectOption('#rp-rounding', 'ninety');
  await put({ vp_purchase_costs: { 501: 8, 503: 10, 504: 10, 505: 20 } }); await panel.waitForTimeout(400);
  check('règles en cours de saisie gardées pendant un rafraîchissement', await panel.inputValue('#rp-days') === '3' && await panel.inputValue('#rp-dropEur') === '3' && /Pas encore enregistré/.test(await panel.textContent('#rp-settings-msg')));
  await shot(panel, 'prix-regles.png', { fullPage: true });
  await panel.click('#rp-settings-form [type=submit]');
  await panel.waitForSelector('#rp-due [data-rp-id="505"]');
  check('règles enregistrées : 505 entre dans la liste, 3 € de moins en ,90', /45,00\s€.*41,90\s€/s.test(await row(505).textContent()) && /17,90\s€/.test(await row(501).textContent()) && /Règles enregistrées/.test(await panel.textContent('#rp-settings-msg')), await row(505).textContent());

  // ---- Mode sombre et petit écran
  await panel.click('#theme'); await shot(panel, 'prix-sombre.png', { fullPage: true });
  await panel.setViewportSize({ width: 420, height: 860 });
  await panel.evaluate(() => scrollTo(0, 0)); await shot(panel, 'prix-420-haut.png');
  check('petit écran : rien ne déborde', await panel.evaluate(() => { const r = document.querySelector('#repricing-app'); return r.scrollWidth <= r.clientWidth && [...r.querySelectorAll('.rp-row, .rp-row *, .rp-settings, .rp-field')].every((e) => e.getBoundingClientRect().right <= innerWidth); }));
  await shot(panel, 'prix-420-sombre.png', { fullPage: true });
  await panel.click('#theme'); await shot(panel, 'prix-420.png', { fullPage: true });
  await panel.setViewportSize({ width: 1280, height: 860 });

  // ---- Prix baissé sur Vinted : l'annonce sort toute seule
  items[0].price.amount = '18.90';
  await refresh();
  await panel.waitForFunction(() => !document.querySelector('#rp-due [data-rp-id="501"]'));
  const p501 = (await store('vp_price_log'))[501];
  check('prix baissé à la lecture suivante : noté, l’annonce sort de la liste', p501.length === 4 && p501[3][1] === 18.9);

  // ---- Republication : l'historique et le plancher suivent le nouveau numéro
  await put({ vr_drafts: [{ oldId: '502', draftId: '602', title: 'x', at: Date.now(), dismissed: true }] });
  items = items.map((x) => (x.id === 502 ? { ...x, id: 602, url: '/items/602-x', price: { ...x.price, amount: '78' } } : x));
  await refresh();
  await panel.waitForFunction(async () => ((await chrome.storage.local.get('vp_price_log')).vp_price_log[602] || []).length === 2);
  const after = await store('vp_price_log'), st = await store('vp_repricing');
  check('republication : historique et plancher passés sous le nouveau numéro', !after[502] && after[602].map((p) => p[1]).join() === '80,78' && st.items[602].floor === 78.5 && !st.items[502], JSON.stringify([after[602], st.items]));

  // ---- Accueil : ligne masquable ; sauvegarde
  await panel.click('[data-tab="home"]');
  await panel.waitForFunction(() => /1\s*annonce dont le prix est à revoir/.test(document.querySelector('[data-todo="repricing"]')?.textContent || ''));
  await panel.locator('.dash-customize summary').click();
  await panel.locator('[data-home-key="todo:repricing"]').uncheck();
  await panel.waitForFunction(() => !document.querySelector('[data-todo="repricing"]'));
  check('Accueil : compte à jour, ligne masquable', true);
  await panel.click('#tools-menu summary');
  const [dl] = await Promise.all([panel.waitForEvent('download'), panel.click('#export-full-backup')]);
  const saved = JSON.parse(readFileSync(await dl.path(), 'utf8')).data;
  check('sauvegarde complète : règles et historique inclus', saved.vp_repricing.settings.days === 3 && saved.vp_price_log[501].length === 4);

  // ---- 800 annonces
  items = Array.from({ length: 800 }, (_, i) => listing(10000 + i, 'Article ' + i, 10 + (i % 60), i % 7, i % 50));
  const now = Date.now();
  await put({ vp_seen: Object.fromEntries(items.map((x) => [x.id, now - 40 * DAY])), vp_cache: { uid: ME, login: 'nico_test', origin: 'https://www.vinted.fr', at: now, items: items.map((x) => ({ id: String(x.id), title: x.title, price: Number(x.price.amount), status: 'online', views: x.view_count, favourites: x.favourite_count, thumb: null, url: 'https://www.vinted.fr/items/' + x.id, canEdit: true })) } });
  await panel.click('[data-tab="pricing"]');
  await panel.waitForFunction(() => document.querySelector('.rp-count')?.textContent === '800');
  check('800 annonces : 12 lignes dessinées, le reste sur demande', await panel.locator('#rp-due [data-rp-id]').count() === 12 && /Voir plus \(788\)/.test(await panel.textContent('[data-rp-more="due"]')));
  const ms = await panel.evaluate(async () => { const el = document.querySelector('[data-rp-floor]'), t = performance.now(); el.focus(); for (const c of '12345') { el.value += c; el.dispatchEvent(new Event('input', { bubbles: true })); } await new Promise(requestAnimationFrame); return performance.now() - t; });
  check('800 annonces : la saisie reste fluide', ms < 300, Math.round(ms) + ' ms');

  // ---- Données illisibles : l'ouverture du panel et une lecture ne les remplacent pas
  items = [listing(501, 'Manette DualShock 4', 21, 1, 80), listing(502, 'Carte graphique', 80, 1, 90)];
  const reopen = async (o) => { await put({ vp_seen: { 501: ago(40), 502: ago(40) }, ...o }); await panel.reload(); await panel.waitForSelector('.card', { state: 'attached' }); await refresh(); await panel.click('[data-tab="pricing"]'); await panel.waitForFunction(() => document.querySelector('#repricing-app').textContent.length > 20); await panel.waitForTimeout(300); };
  const good = { settings: { days: 21 }, items: {} };
  await reopen({ vp_price_log: ['v2', { 501: 21 }], vp_repricing: good });
  check('historique illisible : laissé tel quel, signalé dans le bloc, liste toujours là', JSON.stringify(await store('vp_price_log')) === '["v2",{"501":21}]' && /historique des prix est illisible/.test(await panel.textContent('#repricing-app')) && await ids() === '502,501', JSON.stringify(await store('vp_price_log')));
  if (process.env.SHOT_DIR) await panel.locator('#repricing-app').screenshot({ path: path.join(process.env.SHOT_DIR, 'prix-illisible-historique.png') });
  await reopen({ vp_price_log: { 501: 'v2' }, vp_repricing: { settings: { days: 21 }, items: { 502: { floor2: 70 } } } });
  const mixed = await store('vp_price_log'), kept = await store('vp_repricing');
  check('entrée isolée illisible : gardée et signalée, l’autre annonce est relevée', mixed[501] === 'v2' && mixed[502][0][1] === 80 && kept.items[502].floor2 === 70 && /historique des prix de cette annonce est illisible/.test(await row(501).textContent()) && /réglages de cette annonce est illisible/.test(await row(502).textContent()), JSON.stringify([mixed, kept]));
  if (process.env.SHOT_DIR) await panel.locator('#repricing-app').screenshot({ path: path.join(process.env.SHOT_DIR, 'prix-illisible-entree.png') });
  await reopen({ vp_price_log: {}, vp_repricing: 'v2' });
  check('réglages illisibles : laissés tels quels, aucun prix proposé, signalé', await store('vp_repricing') === 'v2' && await panel.locator('#repricing-app [data-rp-id], #rp-settings-form').count() === 0 && /planchers sont illisibles/.test(await panel.textContent('#repricing-app')));
  if (process.env.SHOT_DIR) await panel.locator('#repricing-app').screenshot({ path: path.join(process.env.SHOT_DIR, 'prix-illisible-reglages.png') });
  check('rien n’a été écrit sur Vinted', vintedWrites.length === 0, vintedWrites.join(', '));
} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} vérifications OK`);
process.exit(ok === results.length ? 0 : 1);
