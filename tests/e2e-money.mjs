// Test de bout en bout du bloc « Argent » (onglet Analyse) et de la plateforme des ventes (onglet Ventes).
// Vraie extension dans Chromium, faux vinted.fr (DNS bloqué), données inventées. Environ 15 s.
// Usage : npm run test:e2e-money   (mêmes variables que tests/e2e.mjs ; SHOT_DIR pour les captures)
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
  ? readdirSync(pwCache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse().map((d) => path.join(pwCache, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p))
  : undefined);
if (!chromePath) throw new Error('Chromium introuvable : CHROME_PATH=…\\chrome.exe');

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? ' — ' + detail : ''}`); };
const ME = 4242;
const item = (id, title, price, o = {}) => ({ id, title, url: `/items/${id}-x`, user_id: ME, can_edit: true, is_draft: false, is_closed: false, is_reserved: false, view_count: 5, favourite_count: 1, price: { amount: String(price), currency_code: 'EUR' }, brand: 'Marque', size: '', status: 'Bon état', photos: [], ...o });
// 601 a été republiée en 701 : les deux sont en ligne, c'est le même objet.
const items = [item(601, 'Carte graphique RX 580', 90), item(701, 'Carte graphique RX 580', 90), item(602, 'Game Boy Color', 60, { is_reserved: true }), item(603, 'Jeu Zelda <b>GBA</b>', 35, { is_draft: true }), item(604, 'Manette GameCube', 25)];
const pad = (n) => String(n).padStart(2, '0');
const day = (monthsAgo, d) => { const x = new Date(); x.setDate(1); x.setMonth(x.getMonth() - monthsAgo); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(d)}`; };
const sale = (id, o) => ({ id, title: 'Vente ' + id, soldAt: day(0, 1), paidAt: day(0, 1), receivedAmount: 20, purchaseCost: 8, actualFees: 2, createdAt: day(0, 1) + 'T10:00:00.000Z', ...o });
const sales = [
  ...[1, 2, 3, 4, 5].map((i) => sale('v' + i, { platform: 'vinted', soldAt: day(i - 1, 1), paidAt: day(i - 1, 1), listedAt: day(i, 1) })),
  ...[1, 2, 3, 4].map((i) => sale('l' + i, { platform: 'leboncoin', soldAt: day(i, 1), paidAt: day(i, 2), receivedAmount: 45, purchaseCost: 15 })),
  sale('vieux1', { notes: 'Vendu sur Leboncoin', receivedAmount: 45, purchaseCost: 15 }), sale('vieux2', {}), sale('vieux3', { purchaseCost: null }),
];
const expenses = [{ id: 'e1', date: day(0, 1), amount: 12.5, category: 'packaging', label: 'Enveloppes' }, { id: 'e2', date: day(1, 1), amount: 60, category: 'stock', label: 'Lot de consoles' }];

const userDataDir = mkdtempSync(path.join(tmpdir(), 'vp-money-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath, headless: true, viewport: { width: 1280, height: 860 },
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--host-resolver-rules=MAP www.vinted.fr ~NOTFOUND, MAP images1.vinted.net ~NOTFOUND, MAP *.leboncoin.fr ~NOTFOUND'],
});
const hits = [];
try {
  await context.route('https://www.vinted.fr/**', (route) => {
    const u = new URL(route.request().url()), json = (b) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) });
    if (u.pathname.startsWith('/api/')) hits.push(u.pathname);
    if (u.pathname === '/api/v2/users/current') return json({ user: { id: ME, login: 'nico_test' } });
    if (u.pathname === `/api/v2/wardrobe/${ME}/items`) return json({ items, pagination: { current_page: 1, total_pages: 1, total_entries: items.length } });
    return route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="csrf-token" content="c"></head><body>Vinted</body></html>' });
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  await sw.evaluate((d) => chrome.storage.local.set(d), {
    vp_sales: sales, vp_expenses: expenses, vp_purchase_costs: { 601: 40, 701: 40, 602: 20, 603: 5 }, vp_stock_records: { 602: { sku: 'GBC', quantity: 2, location: '' } },
    vr_drafts: [{ oldId: '601', draftId: '701', title: 'Carte graphique RX 580', at: Date.now() - 20 * 864e5 }], vp_seen: { 601: Date.now() - 40 * 864e5, 701: Date.now() - 20 * 864e5 },
  });
  const store = (k) => sw.evaluate((key) => chrome.storage.local.get(key).then((x) => x[key]), k);
  const vt = await context.newPage(); await vt.goto('https://www.vinted.fr/');
  const panel = await context.newPage();
  const errors = []; panel.on('pageerror', (e) => errors.push(e.message));
  await panel.goto(`chrome-extension://${new URL(sw.url()).host}/panel.html`);
  await panel.waitForFunction((n) => document.querySelectorAll('.card').length === n && !document.querySelector('#refresh').disabled, items.length, { timeout: 30000 });
  const text = async (s) => (await panel.textContent(s)).replace(/[\s\u00a0\u202f]+/g, ' ');
  const shot = async (name, sel) => { if (!process.env.SHOT_DIR) return; await panel.mouse.move(0, 0); await panel.waitForTimeout(400); await (sel ? panel.locator(sel) : panel).screenshot({ path: path.join(process.env.SHOT_DIR, name), ...(sel ? {} : { fullPage: true }) }); };
  const noOverflow = () => panel.evaluate(() => { const r = document.querySelector('.pane.on'); return [...r.querySelectorAll('#money-app *, #sale-platforms *, .sales-filters *')].filter((el) => !el.closest('.money-chart, .money-table-wrap, option, datalist') && el.getClientRects().length && el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map((el) => el.outerHTML.slice(0, 90)); });

  // ---- Bloc Argent
  await panel.click('[data-tab="analytics"]');
  await panel.waitForSelector('#money-chart svg');
  check('Argent : placé avant l’analyse des annonces, qui reste là', await panel.evaluate(() => !!(document.querySelector('#money-app').compareDocumentPosition(document.querySelector('#analytics-app')) & 4) && /Performance des annonces/.test(document.querySelector('#analytics-app').textContent)));
  check('plateformes : 4 ventes d’un côté, aucun gagnant annoncé', /Pas encore de comparaison fiable.*Vinted : 5, Leboncoin : 4/.test(await text('#money-verdict')), await text('#money-verdict'));
  check('plateformes : chiffres avec leur nombre de cas', /Encaissé ?100,00 € sur 5 ventes.*Bénéfice moyen ?10,00 € sur 5 ventes.*Marge ?50 % sur 5 ventes.*jours sur 5 ventes/.test(await text('[data-money-platform="vinted"]')), await text('[data-money-platform="vinted"]'));
  check('plateformes : ventes sans plateforme montrées à part, partiel expliqué', /Bénéfice moyen ?19,00 € sur 2 des 3 ventes ?Partiel 1 vente sans coût.*Délai de vente médian ?Inconnu ?3 ventes sans date/.test(await text('[data-money-platform="sans"]')), await text('[data-money-platform="sans"]'));
  check('argent bloqué : objet republié compté une fois, quantité 2, coût inconnu signalé', /85,00 € ?4 articles · 5 unités ?Partiel 1 coût inconnu/.test(await text('[data-money-tile="all"]')) && /1 annonce republiée est comptée une seule fois/.test(await text('[data-money-block="blocked"]')), await text('[data-money-block="blocked"]'));
  check('argent bloqué : part endormie', /40,00 €/.test(await text('[data-money-tile="stale"]')), await text('[data-money-tile="stale"]'));
  const flow = await text('[data-money-block="movements"]');
  check('mouvements : encaissé, dépenses, solde, et « pas ton bénéfice »', /365,00 €/.test(flow) && /72,50 €/.test(flow) && /292,50 €/.test(flow) && /dont 60,00 € d’achats/.test(flow) && /n’est pas ton bénéfice/.test(flow), flow);
  check('évolution : 12 mois, tableau identique', await panel.locator('[data-money-month]').count() === 12 && await panel.locator('#money-table tbody tr').count() === 12);
  await panel.locator('[data-money-month]').last().focus();
  await panel.keyboard.press('ArrowLeft');
  const focused = await panel.evaluate(() => [document.activeElement.getAttribute('aria-label'), document.querySelector('#money-tip').textContent, document.querySelectorAll('#money-chart [tabindex="0"]').length]);
  check('évolution : lisible au clavier, un seul arrêt de Tab', /encaissé .* sorti 60,00/.test(focused[0]) && focused[0] === focused[1] && focused[2] === 1, focused.join(' / '));
  await panel.click('#money-table summary');
  await shot('argent-1280.png', '#money-app');

  // ---- Période : dates fausses expliquées, saisie jamais effacée, réglage gardé
  await panel.selectOption('#money-preset', 'custom');
  await panel.fill('#money-to', day(0, 3)); await panel.fill('#money-from', day(0, 20)); await panel.locator('#money-from').blur();
  check('dates à l’envers : message près des champs, rien d’enregistré de faux', /après la date de fin/.test(await text('#money-error')) && (await store('vp_money')).from !== day(0, 20));
  await sw.evaluate(async () => { const { vp_sales } = await chrome.storage.local.get('vp_sales'); await chrome.storage.local.set({ vp_sales: vp_sales.map((s) => ({ ...s, privateNotes: 'x' })) }); });
  await panel.waitForTimeout(400);
  check('un rafraîchissement garde les dates tapées et le tableau ouvert', await panel.inputValue('#money-from') === day(0, 20) && await panel.inputValue('#money-to') === day(0, 3) && await panel.evaluate(() => document.querySelector('#money-table').open));
  await panel.fill('#money-from', day(1, 1)); await panel.fill('#money-to', day(1, 28)); await panel.locator('#money-to').blur();
  await panel.waitForFunction(async (d) => (await chrome.storage.local.get('vp_money')).vp_money?.from === d, day(1, 1));
  check('dates libres : le bloc suit', !(await panel.locator('#money-error').isVisible()) && /60,00 €/.test(await text('[data-money-tile="expenses"]')));
  await panel.selectOption('#money-preset', 'month');
  await panel.waitForFunction(async () => (await chrome.storage.local.get('vp_money')).vp_money.preset === 'month');
  check('ce mois : 6 mois de barres pour comparer', await panel.locator('[data-money-month]').count() === 6);
  await panel.reload(); await panel.waitForSelector('.card', { state: 'attached' }); await panel.click('[data-tab="analytics"]'); await panel.waitForSelector('#money-chart svg');
  check('période gardée après réouverture', await panel.inputValue('#money-preset') === 'month');
  await panel.selectOption('#money-preset', '12m');

  // ---- Ventes : proposition groupée
  await panel.click('[data-tab="sales"]');
  await panel.waitForSelector('[data-platform-yes="vinted"]');
  check('ventes : anciennes ventes non précisées, rien de deviné', (await store('vp_sales')).filter((s) => !s.platform).length === 3 && /Ces 2 ventes sans plateforme viennent de Vinted \?/.test(await text('#sale-platforms')) && /Cette vente sans plateforme vient de Leboncoin \?/.test(await text('#sale-platforms')), await text('#sale-platforms'));
  await shot('ventes-proposition.png', '#sale-platforms');
  await panel.fill('#sale-form [name="title"]', 'Saisie en cours'); await panel.selectOption('#sale-form [name="platform"]', 'autre');
  await panel.click('[data-platform-yes="leboncoin"]');
  await panel.waitForSelector('#sale-platform-undo');
  check('proposition : seule la vente « Vendu sur Leboncoin » est classée', (await store('vp_sales')).filter((s) => s.platform === 'leboncoin').length === 5 && (await store('vp_sales')).filter((s) => !s.platform).length === 2);
  check('proposition : saisie en cours gardée, plateforme comprise', await panel.inputValue('#sale-form [name="title"]') === 'Saisie en cours' && await panel.inputValue('#sale-form [name="platform"]') === 'autre');
  await panel.click('[data-platform-yes="vinted"]');
  await panel.waitForFunction(() => /2 ventes notées Vinted/.test(document.querySelector('#sale-platforms').textContent));
  await panel.click('#sale-platform-undo');
  await panel.waitForFunction(() => /Annulé : 2/.test(document.querySelector('#sale-platforms').textContent));
  check('proposition : annulation remet « Non précisée »', (await store('vp_sales')).filter((s) => !s.platform).length === 2);

  // ---- Filtre, export, saisie et modification
  await panel.selectOption('#sale-platform-filter', 'leboncoin');
  const shown = () => panel.locator('#sales-list .sale-row').count();
  const [dl] = await Promise.all([panel.waitForEvent('download'), panel.click('#sales-export-csv')]);
  const csv = readFileSync(await dl.path(), 'utf8').trim().split('\r\n');
  check('filtre plateforme : liste et CSV identiques, colonne en dernier', await shown() === 5 && csv.length === 6 && /;"Plateforme"$/.test(csv[0]) && csv.slice(1).every((l) => /;"Leboncoin"$/.test(l)));
  const first = panel.locator('#sales-list .sale-row').first(), firstId = await first.getAttribute('data-sale-id');
  await first.locator('.payment-edit summary').click();
  await first.locator('[data-financial-field="platform"]').selectOption('autre');
  await first.locator('[data-financial-save]').click();
  await panel.waitForFunction(async (id) => (await chrome.storage.local.get('vp_sales')).vp_sales.find((s) => s.id === id).platform === 'autre', firstId);
  await panel.waitForTimeout(200);
  check('modification : plateforme changée, filtre gardé, la vente sort de la liste', await panel.inputValue('#sale-platform-filter') === 'leboncoin' && await shown() === 4);
  await panel.fill('#sale-form [name="title"]', 'Console vendue'); await panel.fill('#sale-form [name="receivedAmount"]', '30'); await panel.selectOption('#sale-form [name="platform"]', 'vinted');
  await panel.click('#sale-form button[type="submit"]');
  await panel.waitForFunction(async () => (await chrome.storage.local.get('vp_sales')).vp_sales.some((s) => s.title === 'Console vendue'));
  check('formulaire : plateforme enregistrée', (await store('vp_sales')).find((s) => s.title === 'Console vendue').platform === 'vinted');

  // ---- Vente en lot
  for (let i = 0; i < 3 && !(await panel.evaluate(() => document.querySelector('.bundle-box').open)); i++) { await panel.click('.bundle-box > summary'); await panel.waitForTimeout(200); }
  for (const i of [0, 1]) { await panel.click('#bundle-manual'); await panel.fill(`[data-bundle-row="${i}"] [data-bundle-field="title"]`, 'Lot ' + i); }
  await panel.selectOption('#bundle-form [name="method"]', 'equal'); await panel.selectOption('#bundle-form [name="platform"]', 'leboncoin'); await panel.fill('#bundle-form [name="saleAmount"]', '30');
  await panel.click('#bundle-form button[type="submit"]');
  await panel.waitForFunction(async () => (await chrome.storage.local.get('vp_sales')).vp_sales.filter((s) => s.bundle).length === 2);
  check('vente en lot : plateforme sur chaque article', (await store('vp_sales')).filter((s) => s.bundle).every((s) => s.platform === 'leboncoin'));

  // ---- Depuis l'onglet Leboncoin
  await sw.evaluate(() => chrome.storage.local.set({ lbc_ads: { 604: { title: 'Manette GameCube', price: 28, vintedPrice: 25, status: 'online', at: 1, updatedAt: 1 } } }));
  await panel.click('[data-tab="lbc"]');
  await panel.click('[data-lbc-id="604"] [data-lbc-act="sold"]');
  await panel.waitForFunction(() => document.body.dataset.tab === 'sales' && document.querySelector('#sale-form')?.elements.title.value === 'Manette GameCube');
  check('« Vendue ici » (Leboncoin) : plateforme choisie, rien enregistré sans toi', await panel.inputValue('#sale-form [name="platform"]') === 'leboncoin' && !(await store('vp_sales')).some((s) => s.title === 'Manette GameCube'));
  await shot('ventes-1280.png');

  // ---- Assez de ventes des deux côtés, petite largeur, mode sombre
  await sw.evaluate(async (more) => { const { vp_sales } = await chrome.storage.local.get('vp_sales'); await chrome.storage.local.set({ vp_sales: [...more, ...vp_sales] }); }, [sale('l9', { platform: 'leboncoin', receivedAmount: 45, purchaseCost: 15 })]);
  await panel.setViewportSize({ width: 420, height: 860 });
  check('ventes à 420 px : rien ne dépasse', (await noOverflow()).length === 0, (await noOverflow()).join(' | '));
  await panel.click('[data-tab="analytics"]'); await panel.waitForSelector('#money-chart svg');
  await panel.waitForFunction(() => /Leboncoin rapporte plus par vente/.test(document.querySelector('#money-verdict')?.textContent || ''), null, { timeout: 5000 }).catch(() => {});
  check('gagnant annoncé à 5 ventes connues de chaque côté', /Leboncoin rapporte plus par vente : 28,00 €/.test(await text('#money-verdict')), await text('#money-verdict'));
  check('argent bloqué : vendue sur Leboncoin, elle ne compte plus', /1 article déjà noté vendu/.test(await text('[data-money-block="blocked"]')), await text('[data-money-block="blocked"]'));
  check('Argent à 420 px : rien ne dépasse', (await noOverflow()).length === 0, (await noOverflow()).join(' | '));
  check('barres à 420 px : aucun mois coupé', await panel.evaluate(() => { const svg = document.querySelector('#money-chart svg'), w = svg.getBoundingClientRect(); return [...svg.querySelectorAll('text')].every((t) => { const r = t.getBoundingClientRect(); return r.right <= w.right + 0.5 && r.left >= w.left - 0.5; }); }));
  await shot('argent-420.png', '#money-app');
  await panel.click('#theme');
  await shot('argent-420-sombre.png', '#money-app');
  await panel.setViewportSize({ width: 1280, height: 860 }); await panel.waitForTimeout(200);
  check('la courbe suit la largeur', await panel.evaluate(() => { const b = document.querySelector('#money-chart'); return Math.abs(b.querySelector('svg').clientWidth - b.clientWidth) <= 1; }));
  await shot('argent-1280-sombre.png', '#money-app');

  // ---- Données vides ou illisibles
  await sw.evaluate(() => chrome.storage.local.remove(['vp_expenses', 'vp_purchase_costs', 'vr_drafts']).then(() => chrome.storage.local.set({ vp_sales: 'illisible', vp_money: { preset: 'zzz' } })));
  await panel.waitForFunction(() => /Aucune vente notée/.test(document.querySelector('[data-money-block="platforms"]').textContent));
  check('données absentes ou illisibles : « Inconnu » et explications, pas de panne', /Inconnu/.test(await text('[data-money-tile="all"]')) && /Aucun mouvement noté/.test(await text('[data-money-block="evolution"]')) && /Partiel/.test(await text('[data-money-tile="expenses"]')));
  check('aucune requête en plus vers Vinted', hits.every((h) => /users\/current|wardrobe/.test(h)));
  check('aucune erreur dans le panel', errors.length === 0, errors.join(' | '));
} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} vérifications OK`);
process.exit(ok === results.length ? 0 : 1);
