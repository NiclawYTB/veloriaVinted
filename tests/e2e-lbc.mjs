// Test de bout en bout du module Leboncoin : panel → préparation → volet sur une fausse page de dépôt → suivi.
// Faux vinted.fr et faux leboncoin.fr (DNS des vrais sites bloqué). Environ 15 s.
// Usage : npm run test:e2e-lbc   (mêmes variables que tests/e2e.mjs)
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
const { MODEL, PHOTOS, pageHtml } = require('./fixture.js');

const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
const shot = async (page, name, opt = {}) => { if (process.env.SHOT_DIR) { await page.waitForTimeout(400); await page.screenshot({ path: path.join(process.env.SHOT_DIR, name), ...opt }); } };
const ME = 4242;
const items = [501, 502, 503].map((id, i) => ({
  id, title: ['Manette DualShock 4', 'Pull laine mérinos', 'Jeu Zelda Switch'][i], url: `/items/${id}-x`, user_id: ME, can_edit: true,
  is_draft: false, is_closed: false, is_reserved: false, view_count: 5, favourite_count: 1, price: { amount: String([21, 40, 35][i]), currency_code: 'EUR' },
  brand: 'Marque', size: '', status: 'Très bon état', photos: [{ id: 1, url: 'https://images1.vinted.net/p.jpg', thumbnails: [{ type: 'thumb310x430', url: 'https://images1.vinted.net/t.jpg' }] }],
}));
const DEPOT = `<!doctype html><html><body><h1>Déposer une annonce</h1><form id="f">
  <label>Titre <input id="t" maxlength="60"></label><label>Prix <input id="p" type="number"></label><label>Description <textarea id="d"></textarea></label>
  <input id="ph" type="file" accept="image/jpeg,image/png" multiple><button>Publier</button></form>
  <script>window.sent=0;window.ev={};f.addEventListener('submit',e=>{e.preventDefault();window.sent++});
  for(const x of ['t','p','d','ph'])document.getElementById(x).addEventListener('input',()=>{ev[x]=(ev[x]||0)+1});</script></body></html>`;
const lbcHits = [];
let editMode = 'ok';

const userDataDir = mkdtempSync(path.join(tmpdir(), 'vp-lbc-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath, headless: true, viewport: { width: 1280, height: 860 },
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`,
    '--host-resolver-rules=MAP www.vinted.fr ~NOTFOUND, MAP images1.vinted.net ~NOTFOUND, MAP *.leboncoin.fr ~NOTFOUND'],
});
try {
  await context.route('https://images1.vinted.net/**', (r) => r.fulfill({ status: 404 }));
  await context.route('https://www.leboncoin.fr/**', (route) => { lbcHits.push(route.request().method() + ' ' + new URL(route.request().url()).pathname); return route.fulfill({ contentType: 'text/html', body: DEPOT }); });
  await context.route('https://www.vinted.fr/**', (route) => {
    const u = new URL(route.request().url());
    const json = (b) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) });
    if (u.pathname === '/api/v2/users/current') return json({ user: { id: ME, login: 'nico_test' } });
    if (u.pathname === `/api/v2/wardrobe/${ME}/items`) return json({ items, pagination: { current_page: 1, total_pages: 1, total_entries: 3 } });
    const m = u.pathname.match(/^\/items\/(\d+)\/edit/);
    if (m && editMode === 'refus') return route.fulfill({ status: 403, contentType: 'text/html', body: '<html><body>Bloqué</body></html>' });
    if (m) return route.fulfill({ contentType: 'text/html', body: pageHtml({ ...MODEL, id: Number(m[1]), description: 'Très bon état, testée. #ps4 #manette\nEnvoi rapide' }, PHOTOS) });
    return route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="csrf-token" content="c"></head><body>Vinted</body></html>' });
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  // Un onglet créé par l'extension doit laisser à Playwright le temps de brancher les faux sites avant de naviguer.
  // Les photos sont lues par le service worker : fausse image, aucun accès réseau.
  await sw.evaluate(() => {
    const update = chrome.tabs.update.bind(chrome.tabs), create = chrome.tabs.create.bind(chrome.tabs);
    self.navigated = [];
    chrome.tabs.update = async (id, o) => { if (o && o.url) self.navigated.push(o.url); if (o && /leboncoin/.test(o.url)) return {}; if (o && o.url) await new Promise((r) => setTimeout(r, 700)); return update(id, o); };
    self.opened = [];
    chrome.tabs.create = (o) => { self.opened.push(o); return /leboncoin/.test(o.url) ? Promise.resolve({ id: -1 }) : create(o); };
    self.fetch = async (url) => { if (!/^https:\/\/images1\.vinted\.net\//.test(url)) throw new Error('réseau interdit : ' + url);
      const c = new OffscreenCanvas(40, 30); c.getContext('2d').fillRect(0, 0, 40, 30); return new Response(await c.convertToBlob({ type: 'image/png' })); };
  });
  const store = (k) => sw.evaluate((key) => chrome.storage.local.get(key).then((x) => x[key]), k);
  const vt = await context.newPage(); await vt.goto('https://www.vinted.fr/');
  const panel = await context.newPage();
  panel.on('pageerror', (e) => check('aucune erreur dans le panel', false, e.message));
  await panel.goto(`chrome-extension://${extId}/panel.html`);
  await panel.waitForFunction(() => document.querySelectorAll('.card').length === 3 && !document.querySelector('#refresh').disabled, null, { timeout: 30000 });

  // ---- Onglet et réglages
  await panel.click('[data-site="lbc"]');
  await panel.waitForSelector('#lbc-cands [data-lbc-prep]');
  check('onglet Leboncoin : ouvert depuis l’en-tête, les 3 annonces sont proposées', await panel.evaluate(() => document.body.dataset.tab) === 'lbc' && await panel.locator('[data-lbc-prep]').count() === 3);
  await panel.locator('#lbc-settings summary').click();
  await panel.fill('#lbc-settings-form [name=markup]', '10');
  await panel.fill('#lbc-settings-form [name=footer]', 'Remise en main propre possible.');
  await panel.click('#lbc-settings-form button');
  await panel.waitForFunction(() => /enregistrés/.test(document.querySelector('#lbc-settings-msg').textContent));
  check('réglages : prix proposés recalculés', /21,00\s€ → 24,00\s€/.test(await panel.textContent('#lbc-cands')), await panel.textContent('#lbc-cands'));

  // ---- Préparation
  await panel.locator('[data-lbc-prep="501"]').click();
  await panel.waitForFunction(() => /Relis/.test(document.querySelector('#lbc-prep-status').textContent), null, { timeout: 40000 });
  const desc = await panel.inputValue('#lbc-prep [name=description]');
  check('préparation : description lue sur Vinted, sans hashtags, avec le texte de fin', desc === 'Très bon état, testée.\nEnvoi rapide\n\nRemise en main propre possible.', JSON.stringify(desc));
  check('préparation : prix et 7 photos', await panel.inputValue('#lbc-prep [name=price]') === '24' && /7 photos/.test(await panel.textContent('#lbc-prep-count')));
  check('préparation : l’onglet de lecture est refermé', !context.pages().some((p) => /\/edit/.test(p.url())));
  await shot(panel, 'lbc-preparation.png');
  await panel.fill('#lbc-prep [name=price]', 'abc'); await panel.click('#lbc-prep [name=go]');
  check('préparation : prix illisible refusé avec un message', /Prix illisible/.test(await panel.textContent('#lbc-prep-status')) && await panel.locator('#lbc-prep').isVisible());
  await panel.fill('#lbc-prep [name=price]', '25,5'); await panel.click('#lbc-prep [name=go]');
  await panel.waitForFunction(() => !document.querySelector('#lbc-prep').open);
  check('la page de dépôt officielle est ouverte', (await sw.evaluate(() => self.navigated.at(-1))) === 'https://www.leboncoin.fr/deposer-une-annonce');
  check('suivi : annonce notée « Préparée »', (await store('lbc_ads'))[501].status === 'prepared');

  // ---- Page de dépôt
  // Une autre annonce préparée entre-temps ne doit jamais prêter ses photos à celle-ci : chaque volet nomme la sienne.
  const autre = { itemId: '503', title: 'Jeu Zelda Switch', price: 39, description: 'x', photos: ['https://images1.vinted.net/AUTRE.jpg'] };
  const dep = await context.newPage(); await dep.goto('https://www.leboncoin.fr/deposer-une-annonce');
  const box = dep.locator('#veloria-lbc'), msg = () => box.locator('#msg').textContent();
  await box.locator('#photos').waitFor();
  await box.getByRole('button', { name: 'Insérer : Titre' }).click();
  check('volet : sans champ choisi, il explique quoi faire', /Clique d’abord/.test(await msg()));
  await dep.click('#t'); await box.getByRole('button', { name: 'Insérer : Titre' }).click();
  await box.getByRole('button', { name: 'Insérer : Prix (€)' }).click(); // aussitôt : rien ne doit partir dans le titre
  await dep.waitForTimeout(150);
  await box.getByRole('button', { name: 'Insérer : Prix (€)' }).click();
  await dep.waitForTimeout(150);
  check('volet : après une insertion, le champ suivant doit être choisi', await dep.inputValue('#t') === 'Manette DualShock 4' && await dep.inputValue('#p') === '' && /Clique d’abord/.test(await msg()));
  // Un champ qui ne garde que les chiffres ferait de 25,50 € un prix de 255 €.
  await dep.evaluate(() => { const i = document.createElement('input'); i.id = 'chiffres'; i.addEventListener('input', () => { i.value = i.value.replace(/\D/g, ''); }); document.body.append(i); });
  await dep.click('#chiffres'); await box.getByRole('button', { name: 'Insérer : Prix (€)' }).click(); await dep.waitForTimeout(150);
  check('volet : prix déformé par le champ, refusé', await dep.inputValue('#chiffres') === '' && /Prix refusé/.test(await msg()), await msg());
  await dep.click('#p'); await box.getByRole('button', { name: 'Insérer : Prix (€)' }).click();
  await dep.click('#d'); await box.getByRole('button', { name: 'Insérer : Description' }).click(); await dep.waitForTimeout(150);
  check('volet : titre, prix décimal et description insérés dans le champ choisi', await dep.inputValue('#t') === 'Manette DualShock 4' && await dep.inputValue('#p') === '25.5' && await dep.inputValue('#d') === desc);
  check('volet : le formulaire du site est prévenu de chaque saisie', await dep.evaluate(() => window.ev.t >= 1 && window.ev.p >= 1 && window.ev.d >= 1));
  await dep.fill('#t', ''); await dep.click('#t'); await box.getByRole('button', { name: 'Insérer : Description' }).click();
  check('volet : texte trop long pour le champ, refusé et expliqué', await dep.inputValue('#t') === '' && /Trop long/.test(await msg()));
  await dep.click('#t'); await box.getByRole('button', { name: 'Insérer : Titre' }).click();
  await dep.waitForTimeout(150);
  await sw.evaluate(async (kit) => { const { lbc_kits } = await chrome.storage.session.get('lbc_kits'); lbc_kits.kits[kit.itemId] = { kit, at: Date.now() }; await chrome.storage.session.set({ lbc_kits }); self.seen = []; const f = self.fetch; self.fetch = (u) => { self.seen.push(u); return f(u); }; }, autre);
  await box.locator('#photos').click();
  await dep.waitForFunction(() => document.querySelector('#ph').files.length === 7, null, { timeout: 15000 });
  check('volet : 7 photos JPEG données au formulaire, dans l’ordre', await dep.evaluate(() => [...document.querySelector('#ph').files].every((f, i) => f.type === 'image/jpeg' && f.size > 0 && f.name === `photo-${i + 1}.jpg`)));
  check('volet : deux annonces préparées, les photos restent à la bonne', await sw.evaluate(() => self.seen.length === 7 && !self.seen.some((u) => /AUTRE/.test(u))));
  await sw.evaluate(async () => { const { lbc_kits } = await chrome.storage.session.get('lbc_kits'); delete lbc_kits.kits[503]; await chrome.storage.session.set({ lbc_kits }); });
  await shot(dep, 'lbc-volet.png');
  check('rien n’est envoyé à ta place', await dep.evaluate(() => window.sent) === 0 && lbcHits.every((h) => h === 'GET /deposer-une-annonce'), lbcHits.join(', '));
  await box.locator('#done').click();
  await panel.waitForFunction(async () => (await chrome.storage.local.get('lbc_ads')).lbc_ads[501].status === 'online');
  await dep.reload(); await dep.waitForTimeout(400);
  check('annonce déposée : notée « En ligne », le volet ne revient plus', await dep.locator('#veloria-lbc').count() === 0);
  await dep.close();

  // ---- Suivi
  await panel.bringToFront();
  const row = panel.locator('[data-lbc-id="501"]');
  await row.locator('.s-online').waitFor();
  // Prix modifié puis clic normal (bouton enfoncé 90 ms) : la liste se redessine sans avaler le clic.
  await row.locator('[data-lbc-field=price]').fill('24'); await row.locator('[data-lbc-act="sold"]').hover(); await panel.mouse.down(); await panel.waitForTimeout(90); await panel.mouse.move(5, 5); await panel.mouse.up(); await panel.waitForTimeout(200);
  await row.locator('[data-lbc-field=price]').fill('26'); await panel.locator('#lbc-settings summary').click({ delay: 90 }); await panel.waitForTimeout(200);
  check('suivi : prix enregistré et clic gardé', (await store('lbc_ads'))[501].price === 26 && !(await panel.evaluate(() => document.querySelector('#lbc-settings').open)));
  await panel.locator('#lbc-settings summary').click();
  await row.locator('[data-lbc-field=url]').fill('https://exemple.com/123456789'); await row.locator('[data-lbc-field=url]').press('Tab');
  check('lien étranger refusé', !(await store('lbc_ads'))[501].url);
  await row.locator('[data-lbc-field=url]').fill('https://www.leboncoin.fr/ad/consoles/2912345678?x=1'); await row.locator('[data-lbc-field=url]').press('Tab');
  await row.getByRole('link', { name: 'Ouvrir ↗' }).waitFor();
  check('lien de l’annonce gardé, sans paramètres', (await store('lbc_ads'))[501].url === 'https://www.leboncoin.fr/ad/consoles/2912345678');
  await panel.click('[data-tab="listings"]');
  check('Annonces : la carte montre qu’elle est sur Leboncoin', /✓ Leboncoin/.test(await panel.textContent('[data-lbc-card="501"]')) && /→ Leboncoin/.test(await panel.textContent('[data-lbc-card="502"]')));
  await shot(panel, 'lbc-cartes.png');

  // Vendue sur Vinted : alerte dans l'Accueil et dans l'onglet.
  items[0].is_closed = true;
  await panel.click('#refresh');
  await panel.waitForFunction(async () => (await chrome.storage.local.get('vp_cache')).vp_cache.items.find((x) => x.id === '501').status === 'sold');
  await panel.click('[data-tab="home"]');
  await panel.waitForSelector('[data-todo="crossSold"]');
  check('Accueil : double vente signalée', /1\s*annonce vendue encore en ligne/.test(await panel.textContent('.dash-todo')));
  await panel.click('[data-tab="lbc"]');
  await panel.waitForSelector('.lbc-urgent');
  check('onglet : « Vendue sur Vinted : retire-la de Leboncoin »', /retire-la de Leboncoin/.test(await row.textContent()));
  await shot(panel, 'lbc-suivi.png', { fullPage: true });
  await row.locator('[data-lbc-act="removed"]').click();
  await panel.waitForFunction(() => !document.querySelector('.lbc-urgent'));
  check('retirée : l’alerte disparaît', (await store('lbc_ads'))[501].status === 'removed');

  // Vinted refuse la lecture : on peut continuer à la main. Puis vente sur Leboncoin.
  editMode = 'refus';
  await panel.locator('[data-lbc-prep="502"]').click();
  await panel.waitForFunction(() => /continuer/.test(document.querySelector('#lbc-prep-status').textContent), null, { timeout: 40000 });
  check('refus de Vinted (403) : message clair, un seul essai, la suite reste possible', await panel.locator('#lbc-prep [name=go]').isEnabled(), await panel.textContent('#lbc-prep-status'));
  await panel.click('#lbc-prep [name=go]');
  await panel.locator('[data-lbc-id="502"] [data-lbc-act="online"]').click();
  await panel.locator('[data-lbc-id="502"] [data-lbc-act="sold"]').click();
  await panel.waitForFunction(() => document.body.dataset.tab === 'sales' && /Leboncoin/.test(document.querySelector('#sale-form')?.elements.notes.value || ''));
  const sale = await panel.evaluate(() => { const e = document.querySelector('#sale-form').elements; return [e.title.value, e.itemId.value, e.saleAmount.value]; });
  check('vendue sur Leboncoin : vente préremplie, à vérifier avant d’enregistrer', sale.join('|') === 'Pull laine mérinos|502|44' && !((await store('vp_sales')) || []).length, sale.join('|'));
  await panel.click('[data-tab="lbc"]');
  await panel.waitForSelector('.lbc-urgent');
  check('onglet : « Vendue sur Leboncoin : retire-la de Vinted »', /retire-la de Vinted/.test(await panel.textContent('[data-lbc-id="502"]')));
} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} vérifications OK`);
process.exit(ok === results.length ? 0 : 1);
