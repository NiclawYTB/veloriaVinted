// Test de bout en bout du Diagnostic : la vraie extension dans Chromium, sur un faux vinted.fr (DNS du vrai site bloqué).
// État, stockage, problèmes repérés, couvertures inutiles, erreurs capturées et rapport. Environ 15 s.
// Usage : npm run test:e2e-health   (mêmes variables que tests/e2e.mjs)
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
const shot = async (page, name) => { if (process.env.SHOT_DIR) { await page.mouse.move(2, 2); await page.waitForTimeout(400); await page.screenshot({ path: path.join(process.env.SHOT_DIR, name) }); } };
const ME = 4242;
const item = (id, title, price, o = {}) => ({
  id, title, url: `/items/${id}-x`, user_id: ME, can_edit: true, is_draft: false, is_closed: false, is_reserved: false, view_count: 5, favourite_count: 1,
  price: { amount: String(price), currency_code: 'EUR' }, brand: 'Marque', size: '', status: 'Très bon état', photos: [], ...o,
});
const items = [item(700501, 'Manette Zorgluflex', 21), item(700502, 'Pull Kravoline', 40), item(700503, 'Pull Kravoline', 40), item(700504, 'Jeu Brakmuche', 35), ...Array.from({ length: 20 }, (_, i) => item(700600 + i, 'Article ' + i, 10 + i))];
let mode = 'ok';
const hits = [];

const userDataDir = mkdtempSync(path.join(tmpdir(), 'vp-health-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath, headless: true, viewport: { width: 1280, height: 860 },
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--host-resolver-rules=MAP www.vinted.fr ~NOTFOUND, MAP images1.vinted.net ~NOTFOUND'],
});
try {
  await context.route('https://www.vinted.fr/**', (route) => {
    const u = new URL(route.request().url());
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.pathname.startsWith('/api/')) hits.push(u.pathname);
    if (u.pathname === '/api/v2/users/current') return json({ user: { id: ME, login: 'pseudozinc' } });
    if (u.pathname === `/api/v2/wardrobe/${ME}/items`) {
      const page = Number(u.searchParams.get('page'));
      if (mode === 'coupe' && page > 1) return json({}, 429);
      return json({ items: items.slice((page - 1) * 20, page * 20), pagination: { current_page: page, total_pages: 2, total_entries: items.length } });
    }
    return route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="csrf-token" content="c"></head><body>Vinted</body></html>' });
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  const store = (k) => sw.evaluate((key) => chrome.storage.local.get(key).then((x) => x[key]), k);
  const until = async (key, ok) => { for (let i = 0; i < 150; i++) { const v = await store(key); if (ok(v)) return v; await new Promise((r) => setTimeout(r, 200)); } throw new Error('attente dépassée : ' + key); };
  // Données de départ : un exemple de chaque problème, et trois couvertures studio (inutile, attendue, toute récente).
  await sw.evaluate(async () => {
    const DAY = 864e5, d = new Date(Date.now() + 5 * DAY).toISOString().slice(0, 10), image = 'data:image/jpeg;base64,' + 'A'.repeat(300000);
    await chrome.storage.local.set({
      vp_purchase_costs: { 700501: 30, 700990: 5, 700980: 7 }, vp_listing_tags: { 700990: 'priority' },
      vp_stock_records: { 700501: { sku: 'ZQX-77', quantity: 1, location: 'Moufflon' }, 700502: { sku: 'zqx-77', quantity: 0, location: '' } },
      vr_drafts: [{ oldId: '700980', draftId: '700504', title: 'Jeu Brakmuche', at: Date.now() - 40 * DAY, deleted: true }],
      vp_sales: [{ id: 'a', itemId: '700900', title: 'Console Plombignac', soldAt: '2026-12-01', receivedAmount: 73, purchaseCost: 20, notes: 'Rendez-vous Gertrudine' },
        { id: 'b', itemId: '700900', title: 'Console Plombignac', soldAt: '2026-12-01', receivedAmount: 73, purchaseCost: 20 }, { id: 'c', title: 'Lot Vlopp', soldAt: d }],
      vr_studio_700502: { dataUrl: image, at: Date.now() - 3 * DAY }, vr_studio_700503: { dataUrl: image, at: Date.now() - 3 * DAY }, vr_studio_700504: { dataUrl: image, at: Date.now() },
      vr_queue: { runId: 'r1', state: 'paused', pauseReason: 'Mis en pause par toi.', current: null, items: [{ id: '700503', title: 'Pull Kravoline', status: 'pending', studio: true }, { id: '700504', title: 'x', status: 'done' }] },
      vr_refusals: [{ at: Date.now() - DAY, what: 'Suppression', status: 403 }], vp_replicate_key: 'r8_QwErTyUiOp',
      vp_health: { backupAt: Date.now() - 45 * DAY, errors: 'illisible' },
    });
  });
  const vt = await context.newPage(); await vt.goto('https://www.vinted.fr/');
  const panel = await context.newPage();
  const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
  const go = async () => { await panel.waitForFunction(() => !document.querySelector('#refresh').disabled && document.querySelectorAll('.card').length >= 20, null, { timeout: 30000 }); };
  await panel.goto(`chrome-extension://${extId}/panel.html`); await go();
  const open = async () => { await panel.click('#tools-menu summary'); await panel.click('#health-open'); await panel.waitForSelector('[data-health-part="report"] button'); };
  const part = (p) => panel.locator(`[data-health-part="${p}"]`);
  const issue = (k) => part('quality').locator(`.health-issues [data-health-issue="${k}"]`);

  // ---- État
  await panel.click('#tools-menu summary'); await shot(panel, 'health-menu.png');
  check('menu Outils : « Diagnostic » visible sans défiler', await panel.locator('#health-open').evaluate((b) => b.getBoundingClientRect().bottom <= innerHeight));
  await panel.click('#tools-menu summary');
  await open();
  const state = await part('state').textContent();
  const manifest = JSON.parse(readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
  check('état : version, navigateur, lecture complète', state.includes(manifest.version) && /Chrome \d+/.test(state) && /Complète · .*24 annonces/.test(state), state.replace(/\s+/g, ' '));
  check('état : sauvegarde de 45 jours rappelée, refus et lot en pause', /il y a 45 jours/.test(state) && /Plus de 30 jours/.test(state) && /1 refus/.test(state) && /En pause · 1\/2 brouillons/.test(state));
  await shot(panel, 'health-1280.png');

  // ---- Qualité
  const counts = Object.fromEntries(await part('quality').locator('.health-issues [data-health-issue]').evaluateAll((l) => l.map((x) => [x.dataset.healthIssue, Number(x.querySelector('.health-n').textContent)])));
  check('qualité : chaque problème compté une fois, annonce republiée jamais « disparue »', JSON.stringify(counts) === JSON.stringify({ saleFuture: 1, saleDuplicate: 1, saleNoCost: 1, skuDuplicate: 1, zeroStock: 1, costOverPrice: 1, sameListing: 1, vanished: 1 }), JSON.stringify(counts));
  await issue('vanished').locator('summary').click();
  check('qualité : détail lisible', /700990.*coût, étiquette/.test(await issue('vanished').locator('details').textContent()));
  await issue('saleNoCost').locator('[data-health-act="ignore"]').click();
  await panel.waitForFunction(() => !document.querySelector('.health-issues [data-health-issue="saleNoCost"]'));
  check('ignorer : mémorisé, listé à part, le volet ouvert le reste', !!(await store('vp_health')).ignored.saleNoCost && /Problèmes ignorés \(1\)/.test(await part('quality').textContent()) && await issue('vanished').locator('details').evaluate((d) => d.open));
  await part('quality').locator('.health-ignored summary').click();
  await shot(panel, 'health-qualite.png');
  await part('quality').locator('[data-health-act="restore"]').click();
  await issue('saleNoCost').waitFor();
  check('ne plus ignorer : le problème revient', !(await store('vp_health')).ignored.saleNoCost);
  const before = JSON.stringify([await store('vp_sales'), await store('vp_purchase_costs'), await store('vp_stock_records'), await store('vp_listing_tags')]);
  await issue('costOverPrice').locator('[data-health-act="go"]').click();
  check('bouton : fenêtre fermée, annonces en ligne en mode Gestion', await panel.evaluate(() => document.body.dataset.tab === 'listings' && document.body.classList.contains('manage') && !document.querySelector('#health').open));

  // ---- Stockage
  await open();
  const sizes = await part('storage').textContent();
  const labels = await part('storage').locator('.health-sizes li span').allTextContents();
  check('stockage : familles lisibles, couvertures en tête, aucune clé technique', labels[0] === 'Couvertures studio IA en attente' && labels.includes('Prix d’achat') && !/v[pr]_/.test(sizes), labels.join(', '));
  await part('storage').locator('[data-health-act="clean"]').click();
  const plan = await part('storage').locator('.health-clean').textContent();
  check('vider : aperçu exact avant d’effacer', /1 couverture studio IA sera effacée \(293 Ko\)/.test(plan) && (await part('storage').locator('.health-clean li').count()) === 1 && !!(await store('vr_studio_700502')), plan.replace(/\s+/g, ' '));
  await part('storage').locator('.health-clean').scrollIntoViewIfNeeded(); await shot(panel, 'health-vider.png');
  await part('storage').locator('[data-health-act="clean-cancel"]').click();
  check('vider : « Annuler » n’efface rien', !!(await store('vr_studio_700502')) && await part('storage').locator('.health-clean').count() === 0);
  await part('storage').locator('[data-health-act="clean"]').click();
  await part('storage').locator('[data-health-act="clean-go"]').click();
  await panel.waitForFunction(() => /1 couverture effacée/.test(document.querySelector('[data-health-part="storage"]').textContent));
  check('vider : seule l’inutile part ; celle du lot, la récente et tes données restent', !(await store('vr_studio_700502')) && !!(await store('vr_studio_700503')) && !!(await store('vr_studio_700504')) &&
    JSON.stringify([await store('vp_sales'), await store('vp_purchase_costs'), await store('vp_stock_records'), await store('vp_listing_tags')]) === before);

  // ---- Sauvegarde
  const [dl] = await Promise.all([panel.waitForEvent('download'), part('state').locator('[data-health-act="backup"]').click()]);
  await panel.waitForFunction(() => /moins de 24 h/.test(document.querySelector('[data-health-part="state"]').textContent));
  check('sauvegarde complète : date notée, vp_health absent du fichier', Date.now() - (await store('vp_health')).backupAt < 60000 && !readFileSync(await dl.path(), 'utf8').includes('vp_health'));

  // ---- Erreurs et rapport
  check('aucune erreur dans le panel jusque-là', !errors.length && !((await store('vp_health')).errors || []).length, errors.join(' | '));
  await panel.evaluate(() => {
    setTimeout(() => { throw new TypeError('Annonce Manette Zorgluflex 700501 « Pull Kravoline » à 73 € : https://www.vinted.fr/items/700501'); }, 0);
    Promise.reject(new Error('Console Plombignac de Gertrudine, clé r8_QwErTyUiOp'));
    for (let i = 0; i < 3; i++) setTimeout(() => { throw new Error('en boucle'); }, 0);
  });
  const kept = await until('vp_health', (h) => h.errors.reduce((n, e) => n + e.count, 0) === 5);
  check('erreurs : capturées (error et promesse), répétitions regroupées', kept.errors.length === 3 && kept.errors.some((e) => e.count === 3), JSON.stringify(kept.errors.map((e) => e.message)));
  check('erreurs : déjà expurgées dans le stockage', !/700501|Kravoline|vinted\.fr|r8_|73/.test(JSON.stringify(kept.errors.map((e) => e.message))));
  await part('report').locator('[data-health-act="report"]').click();
  const text = await panel.textContent('#health-report');
  check('rapport : aperçu avant tout, utile', /DIAGNOSTIC VELORIA/.test(text) && text.includes(manifest.version) && /ventes sans coût d’achat : 1/.test(text) && /3 fois/.test(text));
  const banned = ['Zorgluflex', 'Kravoline', 'Brakmuche', 'Plombignac', 'Gertrudine', 'Vlopp', 'Moufflon', 'ZQX', 'pseudozinc', '7005', '7009', '4242', 'r8_', 'vinted.fr', 'http', '73', 'vp_', 'vr_'];
  const messages = text.split('ERREURS')[1].replace(/\d\d\/\d\d\/\d{4} \d\d:\d\d/g, '');
  check('rapport : aucune donnée personnelle', !banned.filter((b) => b !== '73').some((b) => text.toLowerCase().includes(b.toLowerCase())) && !/73/.test(messages), messages);
  await panel.bringToFront();
  await part('report').locator('[data-health-act="copy"]').click();
  await panel.waitForFunction(() => document.querySelector('#health-report-msg').textContent);
  const paste = await context.newPage(); // collé pour de vrai, dans une autre page
  await paste.setContent('<textarea></textarea>'); await paste.focus('textarea'); await paste.keyboard.press('Control+V');
  const copied = await paste.inputValue('textarea'); await paste.close(); await panel.bringToFront();
  check('rapport : copié tel qu’affiché', copied === text, await panel.textContent('#health-report-msg') + ' ' + copied.length + '/' + text.length);
  const [file] = await Promise.all([panel.waitForEvent('download'), part('report').locator('[data-health-act="download"]').click()]);
  check('rapport : téléchargé tel qu’affiché', /^veloria-diagnostic-\d{4}-\d\d-\d\d\.txt$/.test(file.suggestedFilename()) && readFileSync(await file.path(), 'utf8') === text);
  await panel.locator('#health-report').scrollIntoViewIfNeeded(); await shot(panel, 'health-rapport.png');

  // Un rafraîchissement (autre onglet) laisse le rapport, le défilement et le clavier en place.
  const scroll = await panel.evaluate(() => { document.querySelector('[data-health-act="copy"]').focus(); return document.querySelector('#health-body').scrollTop; });
  await sw.evaluate(() => chrome.storage.local.set({ vp_expenses: [{ id: 'z' }] }));
  await panel.waitForFunction(() => /Dépenses/.test(document.querySelector('.health-sizes').textContent));
  check('rafraîchissement : rapport, défilement et clavier gardés', await panel.evaluate((y) => !!document.querySelector('#health-report') && document.activeElement.dataset.healthAct === 'copy' && Math.abs(document.querySelector('#health-body').scrollTop - y) < 60, scroll));

  // ---- Lecture incomplète
  await panel.click('#health-close');
  mode = 'coupe';
  await panel.click('#refresh');
  await until('vp_cache', (c) => c.partial === true);
  await go(); await open();
  const partial = await part('quality').textContent();
  check('lecture incomplète : dite clairement, rien n’en est conclu', /Incomplète/.test(await part('state').textContent()) && /4 contrôles attendent/.test(partial) && await issue('vanished').count() === 0 && await issue('costOverPrice').count() === 0 && await issue('saleFuture').count() === 1);

  // ---- Petit écran et mode sombre
  await panel.setViewportSize({ width: 420, height: 860 });
  await panel.evaluate(() => { document.querySelector('#health-body').scrollTop = 0; });
  check('420 px : rien ne dépasse', await panel.evaluate(() => { const b = document.querySelector('#health-body'); return b.scrollWidth <= b.clientWidth && document.querySelector('#health').getBoundingClientRect().right <= innerWidth; }));
  await shot(panel, 'health-420-haut.png');
  mode = 'ok';
  await panel.click('#health-close'); await panel.click('#refresh');
  await until('vp_cache', (c) => !c.partial);
  await go(); await panel.click('#theme'); await open();
  await issue('sameListing').scrollIntoViewIfNeeded(); await shot(panel, 'health-420-sombre.png');
  await panel.setViewportSize({ width: 1280, height: 860 });
  await panel.evaluate(() => { document.querySelector('#health-body').scrollTop = 0; }); await shot(panel, 'health-1280-sombre.png');

  // ---- Vente que l'onglet Ventes ne sait pas lire : prévenir avant d'y aller
  await panel.keyboard.press('Escape');
  check('Échap ferme la fenêtre', !(await panel.evaluate(() => document.querySelector('#health').open)));
  await panel.click('[data-tab="home"]');
  await sw.evaluate(async () => { const { vp_sales } = await chrome.storage.local.get('vp_sales'); await chrome.storage.local.set({ vp_sales: [...vp_sales, { id: 'd', title: 'Versée trop tôt', soldAt: '2026-12-10', paidAt: '2026-12-05', receivedAmount: 9 }] }); });
  await open();
  let asked = '';
  panel.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
  await issue('saleUnreadable').locator('[data-health-act="go"]').click();
  check('versement avant la vente : signalé, et prévenu que l’onglet Ventes la retirerait', /retire de sa liste/.test(asked) && (await store('vp_sales')).some((s) => s.id === 'd') && await panel.evaluate(() => document.querySelector('#health').open));
  check('aucune requête ajoutée : seulement la lecture habituelle du panel', hits.every((h) => h === '/api/v2/users/current' || h === `/api/v2/wardrobe/${ME}/items`));
} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} vérifications OK`);
process.exit(ok === results.length ? 0 : 1);
