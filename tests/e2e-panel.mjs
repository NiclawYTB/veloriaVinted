// Test de bout en bout du panel « Mes annonces » : la vraie extension dans Chromium, sur un faux
// vinted.fr (le DNS des vrais sites est bloqué : rien ne part chez Vinted). Environ 20 s.
// Usage : npm run test:e2e-panel   (mêmes variables que tests/e2e.mjs)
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
  // Lectures précédentes simulées : annonces 1 à 4 vues il y a 30 jours, photo des vues d'avant-hier.
  const DAY = 864e5, T = Date.now();
  await sw.evaluate(({ T, DAY }) => chrome.storage.local.set({
    vp_seen: { 1001: T - 30 * DAY, 1002: T - 30 * DAY, 1003: T - 30 * DAY, 1004: T - 30 * DAY },
    vp_snaps: [
      { at: T - 9 * DAY, day: 1, views: { 1001: 0, 1002: 1 }, favourites: { 1001: 0, 1002: 1 }, totals: { online: 24, value: 500, views: 280, favourites: 26 } },
      { at: T - 2 * DAY, day: 2, views: { 1001: 0, 1002: 2 }, favourites: { 1001: 0, 1002: 2 }, totals: { online: 24, value: 500, views: 300, favourites: 30 } },
    ],
    vp_purchase_costs: { 1001: 8.5 },
    vp_stock_records: { 1001: { sku: 'VL-1001', quantity: 1, location: 'A1' } },
    vp_sales: [{ id: 'sale-1', itemId: '1001', sku: 'VL-1001', title: 'Article 1', soldAt: '2026-11-01', receivedAmount: 12, purchaseCost: 8.5, platformFees: 0, shippingCost: 0 }],
  }), { T, DAY });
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

  // ---- Onglets et tableau de bord (Accueil)
  check('onglet Accueil affiché à l’ouverture', await panel.evaluate(() => document.body.dataset.tab === 'home') && await panel.locator('#dash').isVisible() && !(await panel.locator('#grid').isVisible()));
  await panel.waitForSelector('#dash .dash-todo');
  const todoText = await panel.textContent('#dash .dash-todo');
  check('À faire : endormies, brouillons et réservées comptés', /3\s*annonces endormies/.test(todoText) && /1\s*brouillon à publier/.test(todoText) && /1\s*annonce réservée/.test(todoText), todoText);
  check('À faire : annonces sans prix d’achat', /\d+\s*annonces en ligne sans prix d’achat/.test(todoText));
  check('Accueil : chiffres du mois', /Ce mois-ci/.test(await panel.textContent('#dash')) && /Encaissé/.test(await panel.textContent('#dash'))); // résultat net : seulement en micro-entreprise (vérifié plus bas)
  await panel.locator('.dash-customize summary').click();
  await panel.locator('[data-dashboard-widget="month"]').uncheck();
  await panel.waitForFunction(() => !document.querySelector('#dash .dash-month'));
  const dashPrefs = await sw.evaluate(() => chrome.storage.local.get('vp_ui').then((x) => x.vp_ui.dashboardWidgets));
  check('personnalisation : bloc Ce mois-ci masqué et préférence mémorisée', dashPrefs && dashPrefs.month === false);
  check('personnalisation : le volet reste ouvert après un choix', await panel.locator('[data-dashboard-widget="month"]').isVisible());
  await panel.locator('[data-dashboard-widget="month"]').check();
  await panel.waitForSelector('#dash .dash-month');
  // Lignes « À faire » et tuiles : masquées sans rien effacer.
  const hide = async (key) => { await panel.locator(`[data-home-key="${key}"]`).uncheck(); await panel.waitForFunction(async (k) => ((await chrome.storage.local.get('vp_home')).vp_home || []).includes(k), key); };
  await hide('todo:stale'); await hide('tile:value'); await hide('month:revenue');
  await panel.waitForFunction(() => !document.querySelector('[data-todo="stale"]') && document.querySelector('[data-tile="value"]').hidden);
  check('personnalisation : ligne « À faire » et chiffres masqués, le reste intact', !(await panel.locator('[data-tile="value"]').isVisible()) && await panel.locator('[data-tile="online"]').isVisible() && await panel.locator('[data-todo="drafts"]').isVisible() && !/Encaissé/.test(await panel.textContent('#dash .dash-month')));
  await panel.waitForTimeout(400);
  if (process.env.SHOT_DIR) await panel.screenshot({ path: path.join(process.env.SHOT_DIR, 'accueil.png') });
  await panel.reload(); await panel.waitForSelector('[data-tile="stock"]', { state: 'attached' }); await panel.waitForSelector('#dash .dash-todo');
  check('personnalisation : choix gardés après réouverture, même quand les tuiles sont redessinées', !(await panel.locator('[data-tile="value"]').isVisible()) && await panel.locator('[data-todo="stale"]').count() === 0);
  await panel.locator('.dash-customize summary').click();
  for (const box of await panel.locator('[data-home-key^="todo:"]').evaluateAll((l) => l.filter((x) => x.checked).map((x) => x.dataset.homeKey))) await hide(box);
  await panel.waitForFunction(() => /lignes masquées ont quelque chose/.test(document.querySelector('.dash-todo').textContent));
  check('personnalisation : tout masqué, l’Accueil n’annonce pas « tout est à jour »', !/tout est à jour/.test(await panel.textContent('.dash-todo')));
  await panel.locator('[data-dashboard-reset]').click();
  await panel.waitForFunction(async () => !(await chrome.storage.local.get('vp_home')).vp_home && document.querySelector('[data-todo="stale"]') && !document.querySelector('[data-tile="value"]').hidden);
  await panel.waitForFunction(async () => !(await chrome.storage.local.get('vp_ui')).vp_ui.dashboardWidgets);
  check('personnalisation : réinitialisation des blocs', await sw.evaluate(() => chrome.storage.local.get('vp_ui').then((x) => !x.vp_ui.dashboardWidgets)));
  // « Mon activité » : par défaut l'essentiel Vinted seulement ; les modules s'activent par une case.
  const proTabs = ['operations', 'customers', 'expenses', 'procurement'];
  const hiddenNow = () => panel.evaluate((tabs) => tabs.filter((t) => document.querySelector(`.tabs [data-tab="${t}"]`).offsetParent === null), proTabs);
  check('Mon activité : sans activité déclarée, onglets avancés et résultat net masqués', (await hiddenNow()).length === 4 && !/Résultat net/.test(await panel.textContent('#dash')) && !/Noter une dépense/.test(await panel.textContent('#dash')), String(await hiddenNow()));
  for (const key of ['pro', 'procurement', 'customers', 'operations']) {
    await panel.locator(`[data-module="${key}"]`).check();
    await panel.waitForFunction((k) => document.querySelector(`[data-module="${k}"]`)?.checked, key);
  }
  await panel.waitForFunction(() => document.querySelector('.tabs [data-tab="expenses"]').offsetParent !== null && /Résultat net/.test(document.querySelector('#dash').textContent));
  check('Mon activité : cases cochées → onglets et résultat net affichés, choix enregistré', (await hiddenNow()).length === 0 && await sw.evaluate(() => chrome.storage.local.get('vp_modules').then((x) => x.vp_modules.pro && x.vp_modules.procurement && x.vp_modules.customers && x.vp_modules.operations)));
  await sw.evaluate(async () => {
    const data = await chrome.storage.local.get(['vp_cache', 'vp_seen']);
    const cache = data.vp_cache;
    const entries = cache.items.slice(0, 4);
    entries.forEach((entry, index) => { entry.brand = 'Marque test'; entry.status = 'online'; entry.views = (index + 1) * 30; });
    const seen = { ...(data.vp_seen || {}) };
    entries.forEach((entry) => { seen[String(entry.id)] = Date.now() - 30 * 864e5; });
    await chrome.storage.local.set({ vp_cache: cache, vp_seen: seen });
  });
  await panel.click('[data-tab="analytics"]');
  await panel.waitForSelector('#analytics-app .analytics-kpis');
  check('indice de visibilité : référence par marque et annonces évaluées', /Indice de visibilité/.test(await panel.textContent('#analytics-app')) && /évaluée\(s\)/.test(await panel.textContent('#analytics-app')));
  check('onglet Analyse : classements et alertes', /Classement des annonces/.test(await panel.textContent('#analytics-app')) && /Signaux à examiner/.test(await panel.textContent('#analytics-app')));
  check('analyse : évolution issue des snapshots réels', await panel.locator('.analytics-period-note').count() === 1 && /Vues gagnées/.test(await panel.textContent('#analytics-app')));
  await panel.selectOption('[data-category-id="1001"]', 'Jeux vidéo');
  await panel.waitForFunction(async () => (await chrome.storage.local.get('vp_listing_categories')).vp_listing_categories?.['1001'] === 'Jeux vidéo');
  check('catégorie privée conservée localement', await sw.evaluate(() => chrome.storage.local.get('vp_listing_categories').then((x) => x.vp_listing_categories['1001'])) === 'Jeux vidéo');
  await panel.selectOption('#analytics-category', 'Jeux vidéo');
  await panel.waitForFunction(() => document.querySelectorAll('[data-category-id]').length === 1);
  check('filtre de catégorie privée', await panel.locator('[data-category-id="1001"]').count() === 1);
  await panel.click('[data-tab="operations"]');
  const opsOk = await panel.waitForSelector('#operations-app .ops-summary', { timeout: 5000 }).then(() => true, () => false);
  const opsTxt = await panel.textContent('#operations-app');
  check('onglet Opérations : la file s’affiche avec les annonces endormies', opsOk && /Opérations à traiter/.test(opsTxt) && /en stock depuis longtemps/.test(opsTxt), opsTxt.slice(0, 120));
  await panel.click('[data-tab="home"]');
  check('Accueil : courbes historiques vues et favoris', await panel.locator('.dash-history-series svg[aria-label^="Vues"]').count() === 1 && await panel.locator('.dash-history-series svg[aria-label^="Favoris"]').count() === 1);
  check('Accueil : progression depuis le premier relevé', /\+80 depuis le \d{2}\/\d{2}/.test(await panel.textContent('#dash')) && /\+10 depuis le \d{2}\/\d{2}/.test(await panel.textContent('#dash')));
  await panel.click('[data-todo="stale"]');
  check('clic sur « endormies » : onglet Annonces filtré', await panel.evaluate(() => document.body.dataset.tab === 'listings') && await panel.locator('.card').count() === 3 && /\bon\b/.test(await panel.getAttribute('[data-status="stale"]', 'class')));
  await panel.click('[data-status="all"]');

  await panel.fill('#q', 'noel');
  await panel.waitForFunction(() => document.querySelectorAll('.card').length < 27); // la grille se redessine à la pause de la saisie
  check('recherche sans accent', await panel.locator('.card').count() === 1 && /Pull Noël/.test(await panel.locator('.card .title').first().textContent()));
  await panel.fill('#q', '');
  await panel.waitForFunction((n) => document.querySelectorAll('.card').length === n, N);
  await panel.click('[data-status="draft"]');
  check('filtre Brouillons', await panel.locator('.card').count() === 1);
  await panel.click('[data-status="all"]');
  await panel.selectOption('#sort', 'price-desc');
  check('tri par prix', (await panel.locator('.card .price').first().textContent()) === '37,00 €');
  check('lien Modifier vers la page Vinted', (await panel.locator('.card a', { hasText: 'Modifier' }).first().getAttribute('href')).startsWith('https://www.vinted.fr/items/'));
  check('pas de Modifier sur une vendue', await panel.locator('.card', { has: panel.locator('.badge.sold') }).locator('a', { hasText: 'Modifier' }).count() === 0);

  // ---- v0.9 : endormies, vues gagnées, design, gestion, lot depuis le panel
  await panel.selectOption('#sort', 'vinted');
  const staleChip = await panel.textContent('[data-status="stale"]');
  check('3 annonces endormies (30 j, 2 favoris ou moins)', /· 3$/.test(staleChip.trim()), staleChip);
  await panel.click('[data-status="stale"]');
  check('filtre Endormies', await panel.locator('.card').count() === 3 && await panel.locator('.card .badge.zz').count() === 3);
  await panel.click('[data-status="all"]');
  const g1 = await panel.locator('.card[data-item-id="1001"] .eng').textContent();
  check('vues gagnées depuis avant-hier sur la carte', /👁 1 \+1/.test(g1), g1);
  const tile = await panel.locator('.stat', { hasText: 'Vues (en ligne)' }).textContent();
  check('vues gagnées au total + mini-courbe', /\+60/.test(tile) && await panel.locator('.stat svg.spark').count() === 1, tile);
  await panel.click('#brands summary');
  check('tableau des marques', /Marque/.test(await panel.textContent('#brands-body')) && /24/.test(await panel.textContent('#brands-body')));
  check('champs de gestion cachés par défaut', !(await panel.locator('.inventory-cost-input').first().isVisible()));
  await panel.click('#manage');
  check('mode Gestion : prix d’achat et stock visibles', await panel.locator('.inventory-cost-input').first().isVisible() && await panel.locator('.stock-fields').first().isVisible());
  await panel.waitForFunction(() => document.querySelector('#stock-movements')?.classList.contains('is-manage'));
  check('journal des mouvements visible en mode Gestion', await panel.locator('#stock-movements').isVisible());

  // ---- Estimation (mode Gestion) : calcul local, lien de comparaison Vinted ouvert seulement par l'utilisateur
  const est = panel.locator('.card[data-item-id="1001"] .estimate');
  check('estimation : bouton « Estimer » visible en mode Gestion', await est.locator('[data-estimate]').isVisible());
  const hitsBeforeEstimate = hits.length;
  await est.locator('[data-estimate]').click();
  await est.locator('.estimate-link').waitFor();
  check('estimation : résultat ou raison affiché, avec un lien de recherche Vinted', /comparables|Estimation/.test(await est.textContent()) && /^https:\/\/www\.vinted\.fr\/catalog\?search_text=/.test(await est.locator('.estimate-link').getAttribute('href')), await est.textContent());
  check('estimation : aucune requête vers Vinted', hits.length === hitsBeforeEstimate);  check('migration prudente : quantité existante conservée sans historique inventé', await panel.locator('#stock-moves-history').textContent().then((t) => /Aucun mouvement/.test(t)) && await panel.locator('#stock-moves-balance').textContent() === '1');
  await panel.click('#stock-moves-add');
  await panel.selectOption('#stock-moves-form [name="itemId"]', '1001');
  await panel.selectOption('#stock-moves-form [name="type"]', 'purchase');
  await panel.fill('#stock-moves-form [name="quantity"]', '2');
  await panel.fill('#stock-moves-form [name="reason"]', 'Test entrée');
  await panel.click('#stock-moves-form button[type="submit"]');
  check('mouvement manuel : entrée ajoutée et solde actualisé', /Achat \/ entrée/.test(await panel.textContent('#stock-moves-history')) && await panel.locator('#stock-moves-balance').textContent() === '3');


  // ---- Liste de contrôle de préparation (mode Gestion)
  const cl = panel.locator('.card[data-item-id="1001"] .checklist');
  check('liste de contrôle : 5/9 sur l’annonce 1001 (1 photo, coût et emplacement notés)', /5\/9/.test(await cl.locator('summary').textContent()), await cl.locator('summary').textContent());
  check('liste de contrôle : absente des annonces vendues', await panel.locator('.card[data-item-id="1006"] .checklist').count() === 0);
  check('liste de contrôle : tuile « Fiches à compléter »', /Fiches à compléter/.test(await panel.textContent('#stats')));
  await cl.locator('summary').click();
  await cl.locator('[data-check-key="defects"]').check();
  await panel.waitForFunction(() => /6\/9/.test(document.querySelector('.card[data-item-id="1001"] .checklist summary').textContent));
  const storedCl = await sw.evaluate(() => chrome.storage.local.get('vp_checklist').then((x) => x.vp_checklist));
  check('liste de contrôle : point coché enregistré et compteur mis à jour', storedCl && storedCl['1001'] && storedCl['1001'].defects === true);
  check('liste de contrôle : points automatiques non modifiables', await cl.locator('li input[disabled]').count() === 6);
  await panel.click('#manage');
  check('liste de contrôle : cachée hors mode Gestion', !(await cl.isVisible()));
  check('estimation : cachée hors mode Gestion', !(await est.isVisible()));

  // ---- Étiquettes privées : locales, filtrables et persistantes
  await panel.click('#manage');
  await panel.locator('.card[data-item-id="1001"] [data-private-tag]').selectOption('to-photo');
  await panel.waitForFunction(() => document.querySelector('.card[data-item-id="1001"] [data-private-tag]')?.value === 'to-photo');
  const savedTags = await sw.evaluate(() => chrome.storage.local.get('vp_listing_tags').then((x) => x.vp_listing_tags));
  check('étiquette privée enregistrée localement', savedTags && savedTags['1001'] === 'to-photo');
  await panel.reload();
  await panel.waitForSelector('.card[data-item-id="1001"]', { state: 'attached' });
  await panel.click('[data-tab="listings"]');
  check('étiquette conservée après réouverture du panel', await panel.locator('.card[data-item-id="1001"] [data-private-tag]').inputValue() === 'to-photo');
  await panel.selectOption('#tag-filter', 'to-photo');
  check('filtre par étiquette privée', await panel.locator('.card').count() === 1 && await panel.locator('.card').first().getAttribute('data-item-id') === '1001');
  await panel.selectOption('#tag-filter', 'all');
  await panel.click('#manage');

  await panel.click('#sales-toggle');
  await panel.waitForSelector('#sales-app:not([hidden])');
  check('vue Ventes : historique local chargé', await panel.locator('#sales-list .sale-row').count() === 1 && /12,00/.test(await panel.textContent('#sales-list')));
  check('vue Ventes : bénéfice calculé avec coût et frais connus', /3,50/.test(await panel.textContent('#sales-list')));
  await panel.fill('#sale-search', 'Article 1');
  check('vue Ventes : recherche dans l’historique', await panel.locator('#sales-list .sale-row').count() === 1);
  await panel.fill('#sale-search', 'introuvable');
  await panel.waitForFunction(() => document.querySelector('#sales-list .sale-empty')); // la recherche attend la pause de saisie
  check('vue Ventes : recherche sans résultat gérée', /Aucune vente/.test(await panel.textContent('#sales-list')));
  await panel.locator('#sale-form [name="title"]').fill('Console test');
  const soldAt = new Date().toISOString().slice(0, 10);
  const listedAt = new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10);
  await panel.locator('#sale-form [name="soldAt"]').fill(soldAt);
  await panel.locator('#sale-form [name="listedAt"]').fill(listedAt);
  await panel.locator('#sale-form [name="category"]').fill('Jeux vidéo');
  await panel.locator('#sale-form [name="receivedAmount"]').fill('20');
  await panel.locator('#sale-form [name="purchaseCost"]').fill('10');
  await panel.locator('#sale-form [name="platformFees"]').fill('0');
  await panel.locator('#sale-form [name="shippingCost"]').fill('0');
  await panel.locator('#sale-form button[type="submit"]').click();
  check('analyse du délai : durée de 10 jours affichée', /10 j/.test(await panel.textContent('#sales-time-analysis')));
  check('analyse du délai : statistiques par catégorie', /Jeux vidéo/.test(await panel.textContent('#sales-time-analysis')));
  await panel.locator('#goal-month').fill(soldAt.slice(0, 7));
  await panel.locator('[name="salesCount"]').fill('1');
  await panel.locator('[name="revenue"]').fill('20');
  await panel.locator('[name="profit"]').fill('10');
  await panel.locator('#goals-form button[type="submit"]').click();
  check('objectifs mensuels : objectifs sauvegardés et progression à 100 %', (await panel.textContent('#goal-progress')).match(/100\.0 %/g)?.length === 3);
  await panel.locator('[name="salesCount"]').fill('2');
  await panel.locator('#goals-form button[type="submit"]').click();
  check('objectifs mensuels : progression recalculée après modification', /50\.0 %/.test(await panel.textContent('#goal-progress')));
  check('objectifs mensuels : comparaison au mois précédent et historique', /Comparaison avec le mois précédent/.test(await panel.textContent('#goal-history')) && await panel.locator('#goal-history .goal-history-row').count() >= 1);
  const [salesDl] = await Promise.all([panel.waitForEvent('download'), panel.click('#sales-export-csv')]);
  const salesCsv = await (await import('node:fs/promises')).readFile(await salesDl.path(), 'utf8');
  check('ventes : export CSV des ventes affichées', /Bénéfice \(€\)/.test(salesCsv) && /Console test/.test(salesCsv));
  await panel.click('[data-tab="home"]');
  await panel.click('#sales-toggle');
  check('objectifs mensuels : valeurs conservées après fermeture et réouverture', await panel.locator('[name="salesCount"]').inputValue() === '2' && /50\.0 %/.test(await panel.textContent('#goal-progress')));

  // ---- Registre des dépenses (sous la vue Ventes)
  await panel.click('[data-tab="expenses"]');
  check('dépenses : registre affiché dans l’onglet Dépenses', await panel.locator('#expenses-app').isVisible() && /Aucune dépense/.test(await panel.textContent('#expense-list')));
  const addExpense = async (category, amount, label) => {
    await panel.locator('#expense-form [name="date"]').fill(soldAt);
    await panel.selectOption('#expense-form [name="category"]', category);
    await panel.locator('#expense-form [name="amount"]').fill(amount);
    await panel.locator('#expense-form [name="label"]').fill(label);
    await panel.locator('#expense-form button[type="submit"]').click();
    await panel.waitForFunction((l) => document.querySelector('#expense-list').textContent.includes(l), label);
  };
  await addExpense('packaging', '4,50', 'Enveloppes bulles');
  await addExpense('stock', '7', 'Lot brocante');
  const expSummary = await panel.textContent('#expense-summary');
  check('dépenses : total, fonctionnement et achats de stock séparés', /11,50/.test(expSummary) && /4,50/.test(expSummary) && /7,00/.test(expSummary), expSummary);
  check('dépenses : résultat net = bénéfice des ventes − fonctionnement (10 − 4,50)', /5,50/.test(expSummary), expSummary);
  await panel.selectOption('#expense-category', 'stock');
  check('dépenses : filtre par catégorie', await panel.locator('#expense-list .sale-row').count() === 1 && /Lot brocante/.test(await panel.textContent('#expense-list')));
  await panel.selectOption('#expense-category', '');
  const [expDl] = await Promise.all([panel.waitForEvent('download'), panel.click('#export-expenses-csv')]);
  check('dépenses : export CSV', /Enveloppes bulles/.test(await (await import('node:fs/promises')).readFile(await expDl.path(), 'utf8')));
  const storedExp = await sw.evaluate(() => chrome.storage.local.get('vp_expenses').then((x) => x.vp_expenses));
  check('dépenses : enregistrées localement', Array.isArray(storedExp) && storedExp.length === 2);
  await panel.click('#sales-toggle');
  check('dépenses : masquées en dehors de l’onglet Dépenses', !(await panel.locator('#expenses-app').isVisible()));
  await panel.click('[data-tab="home"]');
  await panel.waitForFunction(() => /5,50/.test(document.querySelector('#dash .dash-month').textContent));
  const monthText = await panel.textContent('#dash .dash-month');
  check('Accueil : vente du mois, encaissé et résultat net après dépenses (10 − 4,50)', /20,00/.test(monthText) && /5,50/.test(monthText) && /Ventes/.test(monthText), monthText);
  check('Accueil : barres d’objectifs du mois', await panel.locator('#dash .dash-goal').count() === 3);
  await panel.click('#dash [data-go*="expenses"]');
  check('Accueil : « + Noter une dépense » ouvre l’onglet Dépenses', await panel.locator('#expense-form').isVisible());

  // ---- Approvisionnement : fournisseurs, lots, attribution du bénéfice et sauvegarde
  const procurementDate = new Date().toISOString().slice(0, 10);
  await sw.evaluate(async (date) => {
    const stored = await chrome.storage.local.get('vp_sales');
    const sales = Array.isArray(stored.vp_sales) ? stored.vp_sales : [];
    sales.push({ id: 'procurement-profit-test', itemId: '1002', title: 'Article source test', soldAt: date, financialStatus: 'received', receivedAmount: 50, actualFees: 5, purchaseCost: 20 });
    await chrome.storage.local.set({ vp_sales: sales });
  }, procurementDate);
  const costsBeforeProcurement = await sw.evaluate(() => chrome.storage.local.get('vp_purchase_costs').then((x) => JSON.stringify(x.vp_purchase_costs || {})));
  await panel.click('[data-tab="procurement"]');
  check('approvisionnement : nouvel onglet et espace dédiés', await panel.locator('#procurement-app').isVisible());
  await panel.locator('#procurement-supplier-form [name="name"]').fill('Brocante test');
  await panel.locator('#procurement-supplier-form [name="contact"]').fill('Contact test');
  await panel.locator('#procurement-supplier-form [name="notes"]').fill('Fournisseur local');
  await panel.locator('#procurement-supplier-form button[type="submit"]').click();
  await panel.waitForFunction(() => /Brocante test/.test(document.querySelector('#procurement-app').textContent));
  await panel.locator('#procurement-lot-form [name="date"]').fill(procurementDate);
  await panel.locator('#procurement-lot-form [name="totalCost"]').fill('40,50');
  await panel.locator('#procurement-lot-form [name="itemIds"]').selectOption(['1002']);
  await panel.locator('#procurement-lot-form button[type="submit"]').click();
  await panel.waitForFunction(() => /40,50/.test(document.querySelector('#procurement-app').textContent));
  check('approvisionnement : lot créé et articles liés automatiquement', await sw.evaluate(() => chrome.storage.local.get('vp_procurement').then(x => x.vp_procurement.lots.length === 1 && x.vp_procurement.links['1002'].supplierId === x.vp_procurement.suppliers[0].id && x.vp_procurement.links['1002'].lotId === x.vp_procurement.lots[0].id)));
  check('approvisionnement : bénéfice réel et ROI calculés depuis les ventes', /25,00/.test(await panel.textContent('#procurement-app')) && /61,73/.test(await panel.textContent('#procurement-app')));
  check('approvisionnement : coûts d’achat existants non modifiés', await sw.evaluate(() => chrome.storage.local.get('vp_purchase_costs').then((x) => JSON.stringify(x.vp_purchase_costs || {}))) === costsBeforeProcurement);
  const [procurementDl] = await Promise.all([panel.waitForEvent('download'), panel.click('#procurement-export')]);
  const procurementCsv = await (await import('node:fs/promises')).readFile(await procurementDl.path(), 'utf8');
  check('approvisionnement : export CSV des fournisseurs et lots', /Brocante test/.test(procurementCsv) && /40,50/.test(procurementCsv));

  await panel.click('[data-tab="pricing"]');
  check('onglet Prix : assistant ouvert directement', await panel.locator('#pricing-item').isVisible());
  await panel.selectOption('#pricing-item', '1001');
  check('assistant de prix : coût d’achat et SKU repris du stock', await panel.inputValue('#pricing-cost') === '8,5' && /VL-1001/.test(await panel.textContent('#pricing-sku')));
  check('assistant de prix : prix affiché repris de l’annonce', await panel.inputValue('#pricing-asking') === '11');
  check('assistant de prix : prix minimum et conseillé calculés', await panel.locator('#pricing-results .pricing-metrics').count() === 1 && /Prix affiché conseillé/.test(await panel.textContent('#pricing-results')));
  check('assistant de prix : comparaison avec une vente réellement enregistrée', /12,00/.test(await panel.textContent('#pricing-results')) && /vente/.test(await panel.textContent('#pricing-suggestions')));
  await sw.evaluate(async () => {
    const stored = await chrome.storage.local.get(['vp_cache', 'vp_purchase_costs', 'vp_stock_records', 'vp_sales']);
    const cache = stored.vp_cache;
    const item = cache.items.find((entry) => String(entry.id) === '1001');
    item.price = 13;
    await chrome.storage.local.set({
      vp_cache: cache,
      vp_purchase_costs: { ...stored.vp_purchase_costs, 1001: 9 },
      vp_stock_records: { ...stored.vp_stock_records, 1001: { ...stored.vp_stock_records[1001], sku: 'VL-1001-UPDATED' } },
      vp_sales: [...stored.vp_sales, { id: 'sale-2', itemId: '1001', sku: 'VL-1001-UPDATED', title: 'Article 1', soldAt: '2026-12-01', receivedAmount: 14, purchaseCost: 9, platformFees: 0, shippingCost: 0 }],
    });
  });
  await panel.click('#pricing-reload-items');
  check('actualiser les articles rafraîchit les champs de l’article sélectionné', await panel.inputValue('#pricing-cost') === '9' && await panel.inputValue('#pricing-asking') === '13' && /VL-1001-UPDATED/.test(await panel.textContent('#pricing-sku')));
  check('actualiser les articles rafraîchit les comparaisons de ventes', /14,00/.test(await panel.textContent('#pricing-results')) && /13,00/.test(await panel.textContent('#pricing-results')));
  check('prix plancher et prix affiché minimum sont distingués', /Plancher de vente après réduction/.test(await panel.textContent('#pricing-results')) && /Prix affiché minimum/.test(await panel.textContent('#pricing-results')));
  await panel.fill('#pricing-offer', '10');
  check('assistant de prix : simulation de négociation affichée', /Offre reçue/.test(await panel.textContent('#pricing-negotiation')));
  await panel.click('#pricing-save');
  check('assistant de prix : estimation conservée dans l’historique', /Article 1/.test(await panel.textContent('#pricing-history')));

  // ---- CRM acheteurs : association manuelle, journal privé et export
  await panel.click('[data-tab="customers"]');
  await panel.locator('#crm-customer-form [name="displayName"]').fill('acheteur_demo');
  await panel.locator('#crm-customer-form [name="notes"]').fill('Préférence : remise en main propre');
  await panel.locator('#crm-customer-form button[type="submit"]').click();
  await panel.waitForFunction(() => /acheteur_demo/.test(document.querySelector('#customer-crm-app').textContent));
  await panel.locator('#crm-associate-form [name="saleId"]').selectOption('sale-1');
  await panel.locator('#crm-associate-form [name="customerId"]').selectOption({ label: 'acheteur_demo' });
  await panel.locator('#crm-associate-form button[type="submit"]').click();
  await panel.locator('#crm-associate-form [name="saleId"]').selectOption('sale-2');
  await panel.locator('#crm-associate-form [name="customerId"]').selectOption({ label: 'acheteur_demo' });
  await panel.locator('#crm-associate-form button[type="submit"]').click();
  await panel.waitForFunction(() => document.querySelector('#customer-crm-app .crm-table tbody').textContent.includes('Récurrent'));
  check('CRM : deux ventes existantes associées au même acheteur', /2 vente\(s\)/.test(await panel.textContent('#customer-crm-app')) && /Récurrent/.test(await panel.textContent('#customer-crm-app')));
  await panel.locator('#crm-interaction-form [name="type"]').selectOption('follow_up');
  await panel.locator('#crm-interaction-form [name="saleId"]').selectOption('sale-1');
  await panel.locator('#crm-interaction-form [name="note"]').fill('Remerciement enregistré manuellement');
  await panel.locator('#crm-interaction-form button[type="submit"]').click();
  await panel.waitForFunction(() => /Remerciement enregistré manuellement/.test(document.querySelector('#customer-crm-app').textContent));
  check('CRM : note privée liée à une transaction dans le journal', /Suivi/.test(await panel.textContent('#customer-crm-app')) && /sale-1/.test(await panel.textContent('#customer-crm-app')));
  const [crmDl] = await Promise.all([panel.waitForEvent('download'), panel.click('#crm-export')]);
  const crmCsv = readFileSync(await crmDl.path(), 'utf8');
  check('CRM : export CSV des acheteurs, ventes et interactions', /acheteur_demo/.test(crmCsv) && /sale-1/.test(crmCsv) && /Remerciement enregistré manuellement/.test(crmCsv));

  await panel.click('[data-tab="listings"]');
  await panel.click('#tools-menu summary');
  check('menu Outils : exports et sauvegarde', await panel.locator('#export-csv').isVisible() && await panel.locator('#import-backup').isVisible());
  check('réglage du rappel visible et désactivé par défaut', await panel.locator('#daily-reminder').isVisible() && !(await panel.isChecked('#daily-reminder')) && await panel.isDisabled('#reminder-time'));
  await panel.check('#daily-reminder');
  await panel.fill('#reminder-time', '09:30');
  await panel.locator('#reminder-time').dispatchEvent('change');
  await panel.waitForTimeout(100);
  const reminderSettings = await sw.evaluate(() => chrome.storage.local.get('vp_reminder_settings').then((x) => x.vp_reminder_settings));
  const reminderAlarm = await sw.evaluate(() => chrome.alarms.get('vr-daily-reminder'));
  check('rappel : activation, heure et alarme enregistrées', reminderSettings && reminderSettings.enabled && reminderSettings.time === '09:30' && !!reminderAlarm);
  await panel.uncheck('#daily-reminder');
  await panel.waitForTimeout(100);
  check('rappel : désactivation', !(await sw.evaluate(() => chrome.alarms.get('vr-daily-reminder'))));
  check('menu Outils : sauvegarde complète', await panel.locator('#export-full-backup').isVisible() && await panel.locator('#import-full-backup').isVisible() && !(await panel.locator('#undo-import').isVisible()));
  await panel.click('#q');
  check('le menu se ferme au clic ailleurs', !(await panel.locator('#export-csv').isVisible()));

  // ---- Sauvegarde complète : export, restauration avec aperçu, annulation
  await panel.click('#tools-menu summary');
  const [backupDl] = await Promise.all([panel.waitForEvent('download'), panel.click('#export-full-backup')]);
  const backupText = await (await import('node:fs/promises')).readFile(await backupDl.path(), 'utf8');
  const backupJson = JSON.parse(backupText);
  check('sauvegarde complète : ventes, stock et coûts présents, sans le cache Vinted', backupJson.kind === 'full' && backupJson.data.vp_sales.length >= 2 && backupJson.data.vp_customer_crm.customers.length === 1 && backupJson.data.vp_customer_crm.saleLinks['sale-1'] && backupJson.data.vp_customer_crm.interactions.length === 1 && backupJson.data.vp_stock_records['1001'] && backupJson.data.vp_purchase_costs['1001'] === 9 && backupJson.data.vp_procurement.suppliers.length === 1 && backupJson.data.vp_procurement.lots.length === 1 && !('vp_cache' in backupJson.data) && backupJson.data.vp_listing_categories['1001'] === 'Jeux vidéo' && !/vr_/.test(backupText));
  await sw.evaluate(() => chrome.storage.local.set({ vp_sales: [], vp_purchase_costs: {}, vp_procurement: { schemaVersion: 1, suppliers: [], lots: [], links: {} }, vp_customer_crm: { schemaVersion: 1, customers: [], saleLinks: {}, interactions: [] } }));
  await panel.reload(); await panel.waitForSelector('.card', { state: 'attached' }); await panel.click('[data-tab="listings"]');
  await panel.setInputFiles('#full-backup-file', { name: 'sauvegarde.json', mimeType: 'application/json', buffer: Buffer.from(backupText) });
  await panel.waitForSelector('#backup-dialog[open]');
  check('restauration : aperçu avant écriture', /Ventes enregistrées : 0 → \d/.test(await panel.textContent('#backup-preview')) && (await sw.evaluate(() => chrome.storage.local.get('vp_sales').then((x) => x.vp_sales.length))) === 0);
  await Promise.all([panel.waitForEvent('load'), panel.click('#backup-confirm')]);
  await panel.waitForSelector('.card', { state: 'attached' }); await panel.click('[data-tab="listings"]');
  const restored = await sw.evaluate(() => chrome.storage.local.get(['vp_sales', 'vp_purchase_costs', 'vp_customer_crm', 'vp_procurement', 'vp_restore_point']));
  check('restauration : données remises et point de restauration créé', restored.vp_sales.length >= 2 && restored.vp_purchase_costs['1001'] === 9 && restored.vp_procurement.suppliers.length === 1 && restored.vp_procurement.lots.length === 1 && restored.vp_customer_crm.customers.length === 1 && restored.vp_customer_crm.saleLinks['sale-1'] && restored.vp_customer_crm.interactions.length === 1 && restored.vp_restore_point && restored.vp_restore_point.data.vp_sales.length === 0);
  await panel.click('#tools-menu summary');
  check('« Annuler le dernier import » proposé après un import', await panel.locator('#undo-import').isVisible());
  panel.once('dialog', (d) => d.accept());
  await Promise.all([panel.waitForEvent('load'), panel.click('#undo-import')]);
  await panel.waitForSelector('.card', { state: 'attached' }); await panel.click('[data-tab="listings"]');
  const undone = await sw.evaluate(() => chrome.storage.local.get(['vp_sales', 'vp_customer_crm', 'vp_restore_point']));
  check('annulation : retour à l’état d’avant l’import', undone.vp_sales.length === 0 && undone.vp_customer_crm.customers.length === 0 && !undone.vp_restore_point);
  await sw.evaluate((data) => chrome.storage.local.set(data), { vp_sales: restored.vp_sales, vp_purchase_costs: restored.vp_purchase_costs, vp_customer_crm: restored.vp_customer_crm });
  await panel.reload(); await panel.waitForSelector('.card', { state: 'attached' }); await panel.click('[data-tab="customers"]');
  await panel.locator('[data-open-customer]').click();
  panel.once('dialog', d => d.accept());
  await panel.click('#crm-delete-customer');
  await panel.waitForFunction(() => !/acheteur_demo/.test(document.querySelector('#customer-crm-app').textContent));
  const afterCrmDelete = await sw.evaluate(() => chrome.storage.local.get(['vp_sales', 'vp_customer_crm']));
  check('CRM : suppression de la fiche détache les liens sans supprimer les ventes', afterCrmDelete.vp_customer_crm.customers.length === 0 && Object.keys(afterCrmDelete.vp_customer_crm.saleLinks).length === 0 && afterCrmDelete.vp_sales.some(s => s.id === 'sale-1'));
  await panel.click('[data-tab="listings"]');
  await panel.click('#theme');
  check('mode sombre', await panel.evaluate(() => document.body.classList.contains('dark')));
  await panel.reload(); await panel.waitForSelector('.card', { state: 'attached' }); await panel.click('[data-tab="listings"]');
  check('mode sombre mémorisé', await panel.evaluate(() => document.body.classList.contains('dark')));
  // ---- Rapprochement financier : attente puis versement réellement reçu
  await panel.click('[data-tab="sales"]');
  await panel.waitForSelector('#sale-form');
  await panel.locator('#sale-form [name="title"]').fill('Vente à rapprocher');
  const financialDate = new Date().toISOString().slice(0, 10);
  await panel.locator('#sale-form [name="soldAt"]').fill(financialDate);
  await panel.locator('#sale-form [name="saleAmount"]').fill('20');
  await panel.selectOption('#sale-form [name="financialStatus"]', 'pending');
  await panel.locator('#sale-form button[type="submit"]').click();
  await panel.waitForFunction(() => /Vente à rapprocher/.test(document.querySelector('#sales-list').textContent));
  check('versements : vente en attente sans montant reçu inventé', /Paiement en attente/.test(await panel.textContent('#sales-list')));
  const paymentRow = panel.locator('.sale-row[data-sale-id]').first();
  await paymentRow.locator('.payment-edit summary').click();
  await paymentRow.locator('[data-financial-field="financialStatus"]').selectOption('received');
  await paymentRow.locator('[data-financial-field="receivedAmount"]').fill('18');
  await paymentRow.locator('[data-financial-field="paidAt"]').fill(financialDate);
  await paymentRow.locator('[data-financial-field="actualFees"]').fill('2');
  await paymentRow.locator('[data-financial-field="paymentReference"]').fill('TEST-REF');
  await paymentRow.locator('[data-financial-field="privateNotes"]').fill('Contrôle e2e');
  await paymentRow.locator('[data-financial-save]').click();
  await panel.waitForFunction(() => /Versement reçu/.test(document.querySelector('#sales-list').textContent));
  const storedFinancial = await sw.evaluate(() => chrome.storage.local.get('vp_sales').then((x) => x.vp_sales.find((s) => s.title === 'Vente à rapprocher')));
  check('versements : réception, frais et référence enregistrés', /18,00/.test(await panel.textContent('#sales-list')) && storedFinancial && storedFinancial.paymentReference === 'TEST-REF' && storedFinancial.privateNotes === 'Contrôle e2e');
  check('versements : écart entre 20 € attendus et 18 € reçus détecté', /écart\(s\)/.test(await panel.textContent('#payment-reconciliation')));
  // ---- Après-vente : remboursement effectué sur le versement reçu
  const lifeRow = panel.locator('.sale-row[data-sale-id]').filter({ hasText: 'Vente à rapprocher' });
  await lifeRow.locator('.sale-lifecycle summary').click();
  await lifeRow.locator('.sale-lifecycle-form [name="status"]').selectOption('remboursement_effectue');
  await lifeRow.locator('.sale-lifecycle-form [name="refundedAmount"]').fill('18');
  const lifeDialogs = [];
  const onLifeDialog = (d) => { lifeDialogs.push(d.message()); d.accept(); };
  panel.on('dialog', onLifeDialog);
  await lifeRow.locator('.sale-lifecycle-form button[type="submit"]').click();
  for (let i = 0; i < 50; i++) { const r = await sw.evaluate(() => chrome.storage.local.get('vp_sales').then((x) => x.vp_sales.find((s) => s.title === 'Vente à rapprocher')?.lifecycle?.refundedAmount)); if (r === 18) break; await panel.waitForTimeout(100); }
  panel.off('dialog', onLifeDialog);
  const refundedSale = await sw.evaluate(() => chrome.storage.local.get('vp_sales').then((x) => x.vp_sales.find((s) => s.title === 'Vente à rapprocher')));
  check('après-vente : remboursement enregistré sur le versement reçu, historique conservé', refundedSale.financialStatus === 'received' && refundedSale.lifecycle.status === 'remboursement_effectue' && refundedSale.lifecycle.history.length >= 2, lifeDialogs.join(' | '));
  // ---- Filtres des ventes : catégorie, après-vente, export identique à la liste, rien de perdu après une écriture
  const visibleSales = () => panel.locator('#sales-list .sale-row:visible').count();
  await panel.waitForTimeout(300); // laisse finir le redessin qui suit le remboursement
  const allSales = await visibleSales();
  await panel.locator('.sale-row[data-sale-id]').filter({ hasText: 'Vente à rapprocher' }).locator('.payment-edit summary').click();
  await panel.locator('.sale-row[data-sale-id]').filter({ hasText: 'Vente à rapprocher' }).locator('[data-financial-field="category"]').fill('Rétro');
  await panel.locator('.sale-row[data-sale-id]').filter({ hasText: 'Vente à rapprocher' }).locator('[data-financial-save]').click();
  await panel.waitForFunction(() => [...document.querySelectorAll('#sale-category-filter option')].some((o) => /Rétro \(1\)/.test(o.textContent)));
  await panel.selectOption('#sale-category-filter', { label: 'Rétro (1)' });
  check('filtres ventes : catégorie corrigée sur une vente puis filtrée', await visibleSales() === 1 && new RegExp('1 vente\\(s\\) affichée\\(s\\) sur ' + allSales).test(await panel.textContent('#sale-filter-state')), await panel.textContent('#sale-filter-state'));
  await panel.click('[data-clear-filters]');
  check('filtres ventes : « Effacer les filtres » remet tout', await visibleSales() === allSales && !(await panel.locator('#sale-filter-state').isVisible()));
  await panel.selectOption('#sale-lifecycle-filter', 'remboursement_effectue');
  const filteredCount = await visibleSales();
  const [filteredDl] = await Promise.all([panel.waitForEvent('download'), panel.click('#sales-export-csv')]);
  const filteredCsv = readFileSync(await filteredDl.path(), 'utf8');
  check('filtres ventes : le CSV suit le filtre après-vente', filteredCount === 1 && /Vente à rapprocher/.test(filteredCsv) && !/Console test/.test(filteredCsv));
  await panel.locator('#sale-form [name="title"]').fill('Saisie en cours');
  await sw.evaluate(async () => { const { vp_sales } = await chrome.storage.local.get('vp_sales'); await chrome.storage.local.set({ vp_sales: vp_sales.map((s) => (s.id === 'sale-1' ? { ...s, notes: 'écriture d’un autre bloc' } : s)) }); });
  await panel.waitForTimeout(300);
  check('filtres ventes : filtre et saisie gardés après une écriture', await panel.inputValue('#sale-lifecycle-filter') === 'remboursement_effectue' && await visibleSales() === filteredCount && await panel.inputValue('#sale-form [name="title"]') === 'Saisie en cours');
  // Panel resté ouvert toute la nuit : la date proposée doit être celle du jour, pas celle de l'ouverture.
  await panel.evaluate(() => { const real = Date; window.__date = real; window.Date = class extends real { constructor(...a) { super(...(a.length ? a : [real.now() + 3 * 864e5])); } }; });
  await sw.evaluate(async () => { const { vp_sales } = await chrome.storage.local.get('vp_sales'); await chrome.storage.local.set({ vp_sales: [...vp_sales, { id: 'illisible', title: 'Vente abîmée', soldAt: '2026-99-99' }] }); });
  await panel.waitForTimeout(300);
  const dates = await panel.evaluate(() => { const d = new window.__date(Date.now() + 3 * 864e5); window.Date = window.__date; return [document.querySelector('#sale-form').elements.soldAt.value, d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')]; });
  check('ventes : la date proposée suit le jour, la saisie reste', dates[0] === dates[1] && await panel.inputValue('#sale-form [name="title"]') === 'Saisie en cours', dates.join(' / '));
  await panel.click('[data-tab="home"]'); await panel.click('[data-tab="sales"]'); await panel.waitForTimeout(400);
  check('ventes : une vente illisible n’est pas effacée en ouvrant l’onglet', await sw.evaluate(() => chrome.storage.local.get('vp_sales').then((x) => x.vp_sales.some((s) => s.id === 'illisible'))));
  await sw.evaluate(async () => { const { vp_sales } = await chrome.storage.local.get('vp_sales'); await chrome.storage.local.set({ vp_sales: vp_sales.filter((s) => s.id !== 'illisible') }); });
  await panel.waitForTimeout(300);
  await panel.selectOption('#sale-lifecycle-filter', 'remboursement_effectue');
  await panel.screenshot({ path: process.env.SHOT_SALES || path.join(tmpdir(), 'vp-filtres-ventes.png'), fullPage: true });
  await panel.locator('#sale-form [name="title"]').fill('');
  await panel.click('[data-clear-filters]');
  // ---- Vente en lot : répartition, total de contrôle, versement global
  const bundleSales = () => sw.evaluate(() => chrome.storage.local.get('vp_sales').then((x) => x.vp_sales.filter((s) => s.bundle)));
  const bundleCents = (list, key) => list.reduce((a, s) => a + Math.round(s[key] * 100), 0);
  // Les blocs au-dessus finissent de se dessiner : le premier clic peut tomber à côté.
  for (let i = 0; i < 3 && !(await panel.evaluate(() => document.querySelector('.bundle-box').open)); i++) { await panel.click('.bundle-box > summary'); await panel.waitForTimeout(200); }
  await panel.selectOption('#bundle-pick', '1002');
  await panel.selectOption('#bundle-pick', '1003');
  check('lot : annonces ajoutées avec leur prix, retirées du choix', await panel.locator('.bundle-item').count() === 2 && await panel.locator('[data-bundle-row="0"] [data-bundle-field="listedPrice"]').inputValue() === '12' && await panel.locator('#bundle-pick option[value="1002"]').count() === 0);
  await panel.click('#bundle-manual');
  await panel.locator('[data-bundle-row="2"] [data-bundle-field="title"]').fill('Écharpe <b>x</b>');
  await panel.fill('#bundle-form [name="saleAmount"]', '20');
  check('lot : prix manquant signalé en répartition proportionnelle', /prix supérieur à 0/.test(await panel.textContent('#bundle-preview')));
  await panel.selectOption('#bundle-form [name="method"]', 'equal');
  check('lot : aperçu en parts égales, total de contrôle exact, texte échappé', /6,67/.test(await panel.textContent('#bundle-preview tbody')) && /20,00/.test(await panel.textContent('#bundle-preview tfoot')) && await panel.locator('#bundle-preview b').count() === 0);
  await panel.selectOption('#bundle-form [name="financialStatus"]', 'pending');
  await sw.evaluate(() => chrome.storage.local.get('vp_sales').then((x) => chrome.storage.local.set({ vp_sales: x.vp_sales.map((s) => ({ ...s, notes: (s.notes || '') + '.' })) })));
  await panel.waitForTimeout(300);
  check('lot : saisie gardée quand la liste des ventes se redessine', await panel.locator('.bundle-item').count() === 3 && await panel.inputValue('#bundle-form [name="saleAmount"]') === '20' && await panel.locator('.bundle-box').getAttribute('open') !== null);
  await panel.mouse.move(0, 0);
  if (process.env.SHOT_DIR) await panel.locator('#sale-bundle').screenshot({ path: path.join(process.env.SHOT_DIR, 'lot-sombre.png') });
  const bundleDialogs = [];
  const onBundleDialog = (d) => { bundleDialogs.push(d.message()); d.accept(); };
  panel.on('dialog', onBundleDialog);
  await panel.click('#bundle-form button[type="submit"]');
  await panel.waitForSelector('[data-bundle-settle]');
  panel.off('dialog', onBundleDialog);
  const bundled = await bundleSales();
  check('lot : 3 ventes liées, somme égale à la transaction, rien d’encaissé', bundled.length === 3 && new Set(bundled.map((s) => s.bundle.id)).size === 1 && bundleCents(bundled, 'saleAmount') === 2000 && bundled.every((s) => s.receivedAmount === null), JSON.stringify(bundled.map((s) => s.saleAmount)));
  check('lot : article déjà vendu signalé avant enregistrement', bundleDialogs.length === 1 && /Déjà vendu/.test(bundleDialogs[0]), bundleDialogs.join(' | '));
  check('lot : étiquette sur les ventes et formulaire vidé', await panel.locator('#sales-list .sale-bundle-tag').count() === 3 && await panel.locator('.bundle-item').count() === 0);
  await panel.fill('[data-bundle-settle] [name="receivedAmount"]', '19,99');
  await panel.click('[data-bundle-settle] button[type="submit"]');
  await panel.waitForSelector('[data-bundle-settle]', { state: 'detached' });
  const settled = await bundleSales();
  check('lot : versement global réparti au centime près', bundleCents(settled, 'receivedAmount') === 1999 && settled.every((s) => s.financialStatus === 'received' && s.paidAt), JSON.stringify(settled.map((s) => s.receivedAmount)));
  // ---- Préparation des expéditions : le lot forme un seul colis
  const parcel = panel.locator('.ship-parcel');
  const shipState = () => bundleSales().then((l) => l.map((s) => s.shipping));
  const untilShip = async (test) => { for (let i = 0; i < 50; i++) { if ((await shipState()).every(test)) return true; await panel.waitForTimeout(100); } return false; };
  check('envoi : rien n’est suivi sans demande', await parcel.count() === 0);
  await panel.selectOption('#ship-pick', settled[0].bundle.id);
  await parcel.waitFor();
  check('envoi : un lot = un seul colis, texte échappé', await parcel.count() === 1 && /3 articles/.test(await parcel.textContent()) && await parcel.locator('.ship-title b b').count() === 0);
  await parcel.locator('[data-ship-field="packed"]').check();
  check('envoi : case enregistrée pour tout le lot', await untilShip((s) => s?.packed));
  await parcel.locator('[data-ship-field="tracking"]').fill('SUIVI-TEST');
  await parcel.locator('[data-ship-field="tracking"]').blur();
  check('envoi : numéro de suivi enregistré, case gardée', await untilShip((s) => s?.tracking === 'SUIVI-TEST' && s.packed));
  await parcel.locator('[data-ship-field="deadline"]').fill('2020-01-01');
  await panel.waitForFunction(() => /date limite/.test(document.querySelector('#ship-message').textContent));
  check('envoi : date limite avant la vente refusée avec un message', (await shipState()).every((s) => s.deadline === null));
  await parcel.locator('[data-ship-field="deadline"]').fill(settled[0].soldAt);
  check('envoi : date limite enregistrée et signalée', await untilShip((s) => s?.deadline === settled[0].soldAt) && await panel.locator('.ship-badge').count() === 1);
  await panel.mouse.move(0, 0);
  if (process.env.SHOT_DIR) await panel.locator('#sale-shipping').screenshot({ path: path.join(process.env.SHOT_DIR, 'envoi-sombre.png') });
  await panel.click('[data-tab="home"]');
  await panel.waitForSelector('[data-todo="toShip"]');
  check('envoi : rappel dans « À faire », qui ouvre les ventes', /1\s*colis à expédier/.test(await panel.textContent('[data-todo="toShip"]')));
  await panel.click('[data-todo="toShip"]');
  await parcel.waitFor();
  await panel.click('[data-ship-act="sent"]');
  check('envoi : colis déposé, retiré de la liste', await untilShip((s) => !!s?.shippedAt) && await parcel.count() === 0 && /SUIVI-TEST/.test(await panel.textContent('.ship-done')));
  await panel.click('[data-tab="listings"]');
  await panel.screenshot({ path: path.join(extDir, 'docs', '5-panel-sombre.png') });
  await panel.click('#theme');

  // ---- Échange avec une IA : export avec consignes, import de la réponse, suggestion sur la carte
  await panel.click('#tools-menu > summary');
  await panel.click('#ai-export');
  check('IA : fenêtre d’export avec les étapes', await panel.locator('#ai-export-dialog').isVisible() && /annonce\(s\) dans le fichier/.test(await panel.textContent('#ai-export-info')));
  const [aiDl] = await Promise.all([panel.waitForEvent('download'), panel.click('#ai-download')]);
  const aiText = readFileSync(await aiDl.path(), 'utf8');
  check('IA : fichier .md avec consignes et toutes les annonces en JSON', /^veloria-annonces-ia-\d{4}-\d{2}-\d{2}\.md$/.test(aiDl.suggestedFilename()) && aiText.startsWith(`# Mes annonces Vinted — ${N} articles`) && aiText.includes('"id": "1001"') && aiText.includes('"prix_achat"'), aiText.slice(0, 120) + ' … ' + aiText.slice(aiText.indexOf('"id": "1001"') - 5, aiText.indexOf('"id": "1001"') + 400));
  await panel.locator('#ai-export-dialog button[value="cancel"]').click();
  await panel.click('#tools-menu > summary');
  await panel.click('#ai-import');
  await panel.fill('#ai-reply', 'Bilan : tes prix sont bas.\n```json\n{"version":1,"articles":[{"id":"1001","titre":"Article 1 en très bon état, taille M","prix":15,"conseil":"Peu de favoris : titre plus précis."},{"id":"424242","titre":"inconnu"}]}\n```');
  await panel.click('#ai-import-go');
  await panel.waitForFunction(() => /importée/.test(document.querySelector('#ai-import-result').textContent));
  check('IA : réponse importée, identifiant inconnu ignoré', /1 suggestion\(s\) importée\(s\), 1 ignorée/.test(await panel.textContent('#ai-import-result')), await panel.textContent('#ai-import-result'));
  await panel.locator('#ai-import-dialog button[value="cancel"]').click();
  const aiBox = panel.locator('.card[data-item-id="1001"] .ai-sugg');
  await aiBox.waitFor();
  await aiBox.locator('summary').click();
  check('IA : suggestion sur la carte (conseil, titre, prix actuel → proposé)', /Peu de favoris/.test(await aiBox.textContent()) && /Article 1 en très bon état, taille M/.test(await aiBox.textContent()) && /€ → 15,00\s€/.test(await aiBox.textContent()), await aiBox.textContent());

  await panel.click('#select');  check('sélection : seules les annonces en ligne ont une case', await panel.locator('[data-pick]').count() === N - 3);
  await panel.locator('.card[data-item-id="1010"] [data-pick]').check();
  await panel.click('#sel-stale');
  check('« + Endormies » ajoute les 3 endormies', (await panel.textContent('#selcount')).startsWith('4 annonces'));
  await panel.click('#sel-go');
  await panel.waitForSelector('#relist[open]'); // ouverture asynchrone (lecture des réglages)
  check('fenêtre de lot avec la liste', await panel.locator('#relist').isVisible() && await panel.locator('#relist-list li').count() === 4);
  await panel.screenshot({ path: path.join(extDir, 'docs', '6-panel-lot.png') });
  check('fenêtre de lot : option « suggestions de l’IA » proposée et cochée (1 annonce)', await panel.locator('#relist-ai-row').isVisible() && await panel.locator('#relist-form [name="applyAi"]').isChecked() && /\(1 annonce\)/.test(await panel.textContent('#relist-ai-label')));
  check('fenêtre de lot : « supprimer l’ancienne dès que la nouvelle est en ligne » cochée par défaut', await panel.locator('#relist-form [name="autoDelete"]').isChecked());
  await panel.click('#relist-go');
  await panel.waitForSelector('#queue:not([hidden])', { timeout: 10000 });
  const q = await sw.evaluate(() => chrome.storage.local.get('vr_queue').then((x) => x.vr_queue));
  check('lot créé : onglet de travail, site vinted.fr, 4 annonces', q && q.mode === 'worker' && q.origin === 'https://www.vinted.fr' && q.items.length === 4, q && q.mode);
  check('lot créé avec la suppression automatique demandée', q && q.settings && q.settings.autoDelete === true);
  check('lot créé : suggestion de l’IA transmise pour l’annonce 1001 seulement', q.items.find((i) => i.id === '1001')?.edits?.title === 'Article 1 en très bon état, taille M' && q.items.find((i) => i.id === '1001')?.edits?.price === 15 && q.items.filter((i) => i.edits).length === 1, JSON.stringify(q.items.map((i) => [i.id, i.edits])));
  check('bandeau du lot dans le panel', /0\/4/.test(await panel.textContent('#queue')));
  await panel.click('#queue [data-q="stop"]');
  await panel.waitForFunction(() => !/En cours|En pause/.test(document.querySelector('#queue').textContent) || document.querySelector('#queue').hidden, null, { timeout: 10000 });
  const q2 = await sw.evaluate(() => chrome.storage.local.get('vr_queue').then((x) => x.vr_queue));
  check('« Arrêter » arrête le lot', q2 && q2.state === 'stopped');
  check('sélection vidée après le lancement', !(await panel.locator('#selbar').isVisible()), await panel.evaluate(() => [document.querySelector('#selbar').hidden, getComputedStyle(document.querySelector('#selbar')).display, document.body.className].join(' ')));

  // Rouvrir : affichage immédiat depuis la dernière lecture, sans nouvelle requête.
  const before = hits.length;
  await panel.reload();
  await panel.waitForSelector('.card', { state: 'attached' }); await panel.click('[data-tab="listings"]');
  check('réouverture : affichage depuis le cache, aucune requête', hits.length === before && await panel.locator('.card').count() === N);

  // Refus de Vinted : message clair, la liste reste.
  mode = 'limit';
  await panel.click('#refresh');
  await panel.waitForFunction(() => !document.querySelector('#refresh').disabled && !document.querySelector('#msg').hidden && /429/.test(document.querySelector('#msg').textContent), null, { timeout: 20000 });
  check('429 : arrêt net avec message', /Trop de requêtes/.test(await panel.textContent('#msg')));
  check('429 : une seule requête de penderie, aucun nouvel essai', hits.filter((h) => h.path.startsWith('/api/v2/wardrobe')).length === 3);
  check('429 : les annonces restent affichées', await panel.locator('.card').count() === N);
  await panel.click('[data-tab="home"]');
  await panel.mouse.move(5, 700); await panel.waitForTimeout(400); // fin des transitions d’onglet
  await panel.screenshot({ path: path.join(extDir, 'docs', '4-panel.png') });
  await panel.click('[data-tab="listings"]');
  await panel.mouse.move(5,700); await panel.waitForTimeout(400);
  await panel.screenshot({ path: path.join(extDir, 'docs', '7-panel-annonces.png') });

  // ---- Rapport mensuel : lien depuis l'Accueil, page locale, export CSV, aucune requête
  await panel.click('[data-tab="home"]');
  const reportHref = await panel.locator('[data-report-link]').getAttribute('href');
  check('rapport : lien « Rapport du mois » dans l’Accueil', /^report\.html\?month=\d{4}-\d{2}$/.test(reportHref || ''), reportHref);
  const hitsBeforeReport = hits.length;
  const report = await context.newPage();
  report.on('pageerror', (er) => console.log('PAGEERR rapport', er.message));
  await report.goto(`chrome-extension://${extId}/report.html?month=2026-12`);
  await report.waitForSelector('#report-body h1');
  const reportText = await report.textContent('#report-body');
  check('rapport : titre, ventes et dépenses du mois affichés', /Rapport de décembre 2026/.test(reportText) && /Ventes/.test(reportText) && /Dépenses/.test(reportText) && /Détail des ventes/.test(reportText), reportText.slice(0, 160));
  const [dl] = await Promise.all([report.waitForEvent('download'), report.click('#report-csv')]);
  const csvText = readFileSync(await dl.path(), 'utf8');
  check('rapport : export CSV du mois', dl.suggestedFilename() === 'rapport-2026-12.csv' && csvText.includes('Rapport décembre 2026') && csvText.includes('Résultat net'));
  await report.screenshot({ path: path.join(extDir, 'docs', '9-rapport.png'), fullPage: true });
  await report.close();
  check('rapport : aucune requête vers Vinted', hits.length === hitsBeforeReport);} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} vérifications OK`);
process.exit(bad ? 1 : 0);
