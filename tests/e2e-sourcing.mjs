// Test de bout en bout de « Avant d'acheter » (onglet Prix) : vraie extension, faux vinted.fr, aucun accès réseau.
// Usage : npm run test:e2e-sourcing   (mêmes variables que tests/e2e.mjs)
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
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? ' — ' + detail : ''}`); };
const shot = async (page, name) => { if (process.env.SHOT_DIR) { await page.mouse.move(0, 0); await page.waitForTimeout(400); await page.screenshot({ path: path.join(process.env.SHOT_DIR, name), fullPage: true }); } };
const ME = 4242;
const titles = ['Manette PS4 blanche', 'Manette PS5 DualSense', 'Console Nintendo Switch'];
const items = Array.from({ length: 800 }, (_, i) => ({
  id: 1000 + i, title: titles[i] ?? 'Livre de poche ' + i, url: `/items/${1000 + i}-x`, user_id: ME, can_edit: true, is_draft: false, is_closed: false, is_reserved: false,
  view_count: 1, favourite_count: 0, price: { amount: String([28, 55, 180][i] ?? 5), currency_code: 'EUR' }, brand: '', size: '', status: 'Bon état', photos: [],
}));
const sale = (id, title, o = {}) => ({ id, title, soldAt: '2026-11-20', listedAt: '2026-11-10', saleAmount: 30, receivedAmount: 30, financialStatus: 'received', purchaseCost: 10, actualFees: 0, quantity: 1, ...o });
const sales = [sale('a', 'Manette PS4 noire'), sale('b', 'Manettes PlayStation 4 <img src=x onerror=window.hacked=1>', { receivedAmount: 20, listedAt: null, purchaseCost: null }), sale('c', 'Manette PS4 bleue', { receivedAmount: 24.5, listedAt: '2026-11-16' }), sale('d', 'Manette PS5', { receivedAmount: 60 })];

const userDataDir = mkdtempSync(path.join(tmpdir(), 'vp-sourcing-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath, headless: true, viewport: { width: 1280, height: 900 },
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, '--no-proxy-server', '--host-resolver-rules=MAP www.vinted.fr ~NOTFOUND, MAP images1.vinted.net ~NOTFOUND, MAP *.leboncoin.fr ~NOTFOUND'],
});
try {
  const hits = [];
  await context.route('https://www.vinted.fr/**', (route) => {
    const u = new URL(route.request().url()), json = (b) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) });
    hits.push(u.pathname);
    if (u.pathname === '/api/v2/users/current') return json({ user: { id: ME, login: 'nico_test' } });
    if (u.pathname === `/api/v2/wardrobe/${ME}/items`) { const n = Number(u.searchParams.get('page')) || 1, per = Number(u.searchParams.get('per_page')) || 20; return json({ items: items.slice((n - 1) * per, n * per), pagination: { current_page: n, total_pages: Math.ceil(items.length / per), total_entries: items.length } }); }
    return route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="csrf-token" content="c"></head><body>Vinted</body></html>' });
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  const store = (k) => sw.evaluate((key) => chrome.storage.local.get(key).then((x) => x[key]), k);
  const set = (o) => sw.evaluate((v) => chrome.storage.local.set(v), o);
  const until = async (fn, tries = 100) => { for (let i = 0; i < tries; i++) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
  await set({ vp_sales: sales });
  const vt = await context.newPage(); await vt.goto('https://www.vinted.fr/');
  const panel = await context.newPage();
  let accept = true; const dialogs = [];
  panel.on('dialog', (d) => { dialogs.push(d.message()); return accept ? d.accept() : d.dismiss(); });
  panel.on('pageerror', (e) => check('aucune erreur dans le panel', false, e.message));
  await panel.goto(`chrome-extension://${extId}/panel.html`);
  // Lecture des 800 annonces terminée (une page à la fois).
  check('lecture des 800 annonces terminée', await until(async () => ((await store('vp_cache'))?.items || []).length === 800 && await panel.locator('#refresh').isEnabled(), 900));
  const before = hits.length;

  // ---- Calcul
  await panel.click('[data-tab="pricing"]');
  const order = await panel.evaluate(() => { const p = document.querySelector('[data-pane="pricing"]'); return [p.firstElementChild.id, p.children[1].id]; });
  check('calculateur tout en haut de l’onglet Prix, avant l’assistant', order.join() === 'sourcing-app,repricing-app', order.join());
  const labels = await panel.evaluate(() => [...document.querySelectorAll('#sourcing-app input, #sourcing-app select, #sourcing-app textarea')].filter((x) => !x.labels.length && !x.getAttribute('aria-label')).map((x) => x.name || x.id));
  check('chaque champ a un libellé', labels.length === 0, labels.join());
  const text = async (s) => (await panel.textContent(s)).replace(/[\u00a0\u202f]/g, ' ');
  const kind = () => panel.getAttribute('#src-verdict', 'data-kind');
  await panel.fill('#src-minProfit', '10'); await panel.fill('#src-minRoi', '50'); await panel.fill('#src-ask', '15');
  check('sans prix de revente : aucun verdict, chiffres inconnus', await kind() === 'none' && await text('[data-src-out=profit]') === 'Inconnu' && await text('[data-src-out=max]') === 'Inconnu');
  await panel.fill('#src-resale', '25'); await panel.fill('#src-shipping', '2,5');
  check('résultat immédiat, exact au centime', await text('[data-src-out=profit]') === '7,50 €' && await text('[data-src-out=roi]') === '42,8 %' && await text('[data-src-out=max]') === '12,50 €', await text('#src-numbers'));
  check('verdict : négocier, avec les règles qui bloquent', await kind() === 'negotiate' && /Négocie à 12,50 € ou moins/.test(await text('#src-verdict')) && /bénéfice de 7,50 € au lieu de 10,00 €.*ROI de 42,8 %/.test(await text('#src-verdict')), await text('#src-verdict'));
  await panel.fill('#src-ask', '12,50'); check('au prix maximum : bon achat', await kind() === 'good', await text('#src-verdict'));
  await panel.fill('#src-ask', '12,51'); check('un centime de plus : ce n’est plus un bon achat', await kind() === 'negotiate');
  await panel.fill('#src-ask', '40'); check('trop cher : laisse tomber', await kind() === 'drop', await text('#src-verdict'));
  await panel.fill('#src-shipping', 'abc');
  check('montant illisible : erreur près du champ, pas de verdict', /illisible/.test(await text('#src-shipping-err')) && await kind() === 'none' && await panel.getAttribute('#src-shipping', 'aria-invalid') === 'true');
  await panel.fill('#src-shipping', '2,5'); await panel.fill('#src-ask', '12'); await panel.fill('#src-quantity', '3');
  check('quantité : libellés « pour le tout » et « par article », prix maximum du lot', /pour le tout/.test(await text('label[for=src-ask]')) && /par article/.test(await text('label[for=src-resale]')) && await text('[data-src-out=max]') === '42,50 €', await text('#src-numbers'));
  await panel.fill('#src-quantity', '1');
  check('objectif gardé en mémoire', await until(async () => { const s = (await store('vp_sourcing'))?.settings; return s && s.minProfit === 10 && s.minRoi === 50; }));

  // ---- Données réelles
  await panel.locator('#src-name').pressSequentially('manette ps4', { delay: 20 });
  await panel.waitForSelector('#src-evidence li');
  const ev = await text('#src-evidence');
  check('ventes ressemblantes : médiane, nombre de cas, délai et bénéfice connus', /Médiane 24,50 €\s*basé sur 3 ventes, de 20,00 € à 30,00 €/.test(ev) && /délai de vente médian : 7 j \(2 ventes\)/.test(ev) && /bénéfice médian : 17,25 € \(2 ventes\)/.test(ev), ev);
  check('la PS5 est écartée des ventes et des annonces, et c’est dit', !/PS5/.test(ev) && (ev.match(/1 cas écarté/g) || []).length === 2 && /basé sur 1 annonce/.test(ev) && /Prix demandés, pas des ventes/.test(ev), ev);
  check('texte des ventes échappé', await panel.evaluate(() => !window.hacked && !document.querySelector('#src-evidence img')));
  check('la médiane n’est jamais reprise toute seule', await panel.inputValue('#src-resale') === '25');
  await shot(panel, 'sourcing-1280.png');
  await panel.locator('[data-src-use]').first().click();
  check('bouton : médiane reprise comme prix de revente visé', await panel.inputValue('#src-resale') === '24,50' && await text('[data-src-out=max]') === '12,00 €', await text('#src-numbers'));
  const cost = await panel.evaluate(async () => { const i = document.querySelector('#src-name'), t = performance.now(); for (const c of 'abcdefghij') { i.value += c; i.dispatchEvent(new Event('input', { bubbles: true })); } return performance.now() - t; });
  check('800 annonces : dix lettres tapées sans blocage', cost < 200, cost.toFixed(0) + ' ms');
  await panel.fill('#src-name', 'Dreamcast'); await panel.waitForFunction(() => /Basé sur 0 vente/.test(document.querySelector('#src-evidence').textContent));
  check('aucun cas : dit clairement, sans bouton', await panel.locator('[data-src-use]').count() === 0);

  // ---- Trouvailles
  await panel.fill('#src-name', '');
  await panel.click('#src-save');
  check('sans nom : refus expliqué près du champ', /Donne un nom/.test(await text('#src-name-err')) && !((await store('vp_sourcing')).finds || []).length);
  await panel.fill('#src-name', 'Manette <b>PS4</b>'); await panel.fill('#src-url', 'javascript:alert(1)'); await panel.click('#src-save');
  check('lien non http refusé', /Lien refusé/.test(await text('#src-url-err')) && !(await store('vp_sourcing')).finds.length);
  await panel.fill('#src-url', 'https://www.leboncoin.fr/ad/x/123'); await panel.fill('#src-note', 'Stick à vérifier');
  await panel.dblclick('#src-save');
  await panel.waitForSelector('.src-row');
  await panel.waitForTimeout(300);
  let finds = (await store('vp_sourcing')).finds;
  check('trouvaille enregistrée une seule fois malgré un double clic, objectif gardé', finds.length === 1 && finds[0].status === 'pending' && finds[0].ask === 12 && finds[0].shipping === 2.5 && (await store('vp_sourcing')).settings.minRoi === 50, JSON.stringify(finds));
  check('formulaire vidé après enregistrement, objectif toujours là', await panel.inputValue('#src-ask') === '' && await panel.inputValue('#src-minProfit') === '10');
  check('nom échappé, lien ouvert à part', await panel.locator('.src-row b b').count() === 0 && /<b>PS4<\/b>/.test(await text('.src-name')) && await panel.getAttribute('.src-name a', 'rel') === 'noopener noreferrer');
  const id = finds[0].id, row = `[data-src-id="${id}"]`;
  const mk = (o) => ({ shipping: null, repair: null, fees: null, quantity: 1, status: 'pending', paid: null, url: '', note: '', at: 1, updatedAt: 1, ...o });
  await set({ vp_sourcing: { settings: { minProfit: 10, minRoi: 50 }, finds: [...finds, mk({ id: 'gros', name: 'RTX 3060', ask: 100, resale: 180 }), mk({ id: 'flou', name: 'Carton de jeux', ask: 10, resale: null }), mk({ id: 'perte', name: 'Écran 24 pouces', ask: 60, resale: 50, status: 'passed' })] } });
  await panel.waitForFunction(() => document.querySelectorAll('.src-row').length === 4);
  check('tri par bénéfice, inconnu à la fin', (await panel.locator('.src-row').evaluateAll((r) => r.map((x) => x.dataset.srcId))).join() === ['gros', id, 'perte', 'flou'].join());

  // Un rafraîchissement n'efface ni la saisie, ni le filtre, ni le prix payé en cours.
  await panel.fill('#src-name', 'En cours'); await panel.fill('#src-ask', '7,'); await panel.fill('#src-minRoi', 'oups');
  await panel.selectOption('#src-filter', 'pending');
  await panel.selectOption(`${row} [data-src-act=status]`, 'bought');
  check('« Acheté » : prix payé demandé, prix demandé seulement proposé', await panel.inputValue(`${row} [data-src-act=paid]`) === '12' && (await store('vp_sourcing')).finds.find((f) => f.id === id).status === 'pending');
  await panel.fill(`${row} [data-src-act=paid]`, '9,9');
  const cur = await store('vp_sourcing');
  await set({ vp_sourcing: { ...cur, finds: cur.finds.map((f) => (f.id === 'gros' ? { ...f, note: 'changée ailleurs' } : f)) }, vp_sales: [...sales, sale('e', 'Autre')] });
  await panel.waitForFunction(() => /changée ailleurs/.test(document.querySelector('#src-list').textContent));
  check('rafraîchissement : saisie, filtre et prix payé en cours gardés', await panel.inputValue('#src-name') === 'En cours' && await panel.inputValue('#src-ask') === '7,' && await panel.inputValue('#src-minRoi') === 'oups' && await panel.inputValue('#src-filter') === 'pending' && await panel.locator('.src-row').count() === 3
    && await panel.inputValue(`${row} [data-src-act=paid]`) === '9,9' && await panel.evaluate(() => document.activeElement.dataset.srcAct) === 'paid');
  await panel.fill(`${row} [data-src-act=paid]`, ''); await panel.click(`${row} .src-pay [type=submit]`);
  check('prix payé vide refusé', /Indique le prix/.test(await text('#src-pay-err')));
  await panel.fill(`${row} [data-src-act=paid]`, '9,90'); await panel.click(`${row} .src-pay [type=submit]`);
  await panel.waitForFunction((r) => !document.querySelector(r), row);
  await panel.selectOption('#src-filter', 'bought');
  finds = (await store('vp_sourcing')).finds;
  check('acheté : prix réellement payé gardé, bénéfice recalculé dessus', finds.find((f) => f.id === id).paid === 9.9 && finds.find((f) => f.id === id).ask === 12 && /Payé 9,90 € \(demandé 12,00 €\)/.test(await text(row)) && /12,10 €/.test(await text(`${row} .src-gain`)) && /Objectif tenu/.test(await text(row)), await text(row));

  await panel.fill('#src-minRoi', '200'); await panel.press('#src-minRoi', 'Tab');
  await panel.waitForFunction((r) => /Sous ton objectif/.test(document.querySelector(r).textContent), row);
  check('objectif changé : la liste est recalculée', (await store('vp_sourcing')).settings.minRoi === 200);
  await panel.fill('#src-minRoi', '50'); await panel.press('#src-minRoi', 'Tab');

  // Clic juste après la saisie de l'objectif : l'écriture arrive entre l'appui et le relâchement.
  await panel.fill('#src-name', ''); await panel.click('#src-reset');
  for (const [goal, hold] of [['11', 90], ['12', 200]]) {
    const b = panel.locator(`${row} [data-src-act=edit]`);
    await b.scrollIntoViewIfNeeded();
    await panel.locator('#src-minProfit').evaluate((x) => x.focus({ preventScroll: true }));
    await panel.keyboard.press('Control+A'); await panel.keyboard.type(goal);
    const r = await b.boundingBox();
    await panel.mouse.move(r.x + 5, r.y + 5); await panel.mouse.down(); await panel.waitForTimeout(hold); await panel.mouse.up();
    await panel.waitForTimeout(300);
    check(`objectif tapé puis « Modifier », appui de ${hold} ms : clic pas perdu, objectif enregistré, liste à jour`, await panel.locator('#src-editing').isVisible() && (await store('vp_sourcing')).settings.minProfit === Number(goal) && /maximum/.test(await text(row)));
    await panel.click('#src-reset');
  }
  await panel.fill('#src-minProfit', '10'); await panel.press('#src-minProfit', 'Tab');
  await panel.fill('#src-ask', '25 50');
  check('« 25 50 » : erreur près du champ, jamais 2 550 €', /illisible/.test(await text('#src-ask-err')) && await kind() === 'none');
  await panel.fill('#src-ask', '25€50'); await panel.fill('#src-resale', '1 200');
  check('« 25€50 » lu 25,50 € et « 1 200 » lu 1 200 €', await text('[data-src-out=profit]') === '1 174,50 €', await text('#src-numbers'));
  await panel.fill('#src-name', 'En cours');

  accept = false; dialogs.length = 0;
  await panel.click(`${row} [data-src-act=edit]`);
  check('Modifier : la saisie en cours n’est remplacée qu’après accord', dialogs.length === 1 && await panel.inputValue('#src-name') === 'En cours');
  accept = true; await panel.click(`${row} [data-src-act=edit]`);
  check('Modifier : formulaire rempli, prix payé compris', await panel.inputValue('#src-paid') === '9,90' && await panel.locator('#src-paid').isVisible() && /Tu modifies/.test(await text('#src-editing')));
  await panel.fill('#src-resale', '40'); await panel.click('#src-save');
  await panel.waitForFunction((r) => /27,60/.test(document.querySelector(r).textContent), row);
  finds = (await store('vp_sourcing')).finds;
  check('modification enregistrée sur la même trouvaille', finds.length === 4 && finds.find((f) => f.id === id).resale === 40 && finds.find((f) => f.id === id).paid === 9.9);

  // Trouvaille supprimée ailleurs pendant sa modification : message clair, saisie gardée, enregistrable à neuf.
  await panel.selectOption('#src-filter', 'all');
  await panel.click('[data-src-id=flou] [data-src-act=edit]'); await panel.fill('#src-resale', '30');
  const all = await store('vp_sourcing');
  await set({ vp_sourcing: { ...all, finds: all.finds.filter((f) => f.id !== 'flou') } });
  await panel.waitForFunction(() => document.querySelectorAll('.src-row').length === 3);
  await panel.click('#src-save');
  await panel.waitForFunction(() => /supprimée ailleurs/.test(document.querySelector('#src-msg').textContent));
  check('supprimée ailleurs pendant la modification : dit, saisie gardée', await panel.inputValue('#src-resale') === '30' && await panel.locator('#src-editing').isHidden());
  await panel.click('#src-save');
  check('elle peut être enregistrée comme nouvelle', await until(async () => (await store('vp_sourcing')).finds.length === 4));
  accept = false; await panel.click('[data-src-id=perte] [data-src-act=remove]');
  check('suppression : annulée si on refuse', (await store('vp_sourcing')).finds.length === 4);
  accept = true; await panel.click('[data-src-id=perte] [data-src-act=remove]');
  check('suppression confirmée', await until(async () => (await store('vp_sourcing')).finds.length === 3) && await panel.locator('.src-row').count() === 3);
  const backup = await panel.evaluate(async () => JSON.parse(self.VPBackup.createFullBackup(await chrome.storage.local.get(null))).data.vp_sourcing);
  check('sauvegarde complète : objectif et trouvailles compris', backup.finds.length === 3 && backup.settings.minProfit === 10);

  // ---- Apparence
  await panel.fill('#src-name', 'manette ps4'); await panel.fill('#src-ask', '18'); await panel.fill('#src-resale', '24,50'); await panel.waitForSelector('#src-evidence li');
  await panel.selectOption('[data-src-id=gros] [data-src-act=status]', 'bought');
  const wide = () => panel.evaluate(() => { const r = document.querySelector('#sourcing-app'); return [...r.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > r.getBoundingClientRect().right + 1).map((x) => x.className || x.tagName).join(); });
  await shot(panel, 'sourcing-liste-1280.png');
  await panel.evaluate(() => document.body.classList.add('dark')); await shot(panel, 'sourcing-sombre.png');
  await panel.setViewportSize({ width: 420, height: 900 }); await shot(panel, 'sourcing-sombre-420.png');
  check('420 px : rien ne dépasse', await wide() === '', await wide());
  await panel.evaluate(() => document.body.classList.remove('dark')); await shot(panel, 'sourcing-420.png');
  check('aucune requête Vinted ajoutée par le module', hits.length === before, hits.slice(before).join());
} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} vérifications OK`);
process.exit(ok === results.length ? 0 : 1);
