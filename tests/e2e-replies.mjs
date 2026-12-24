// Test de bout en bout de l'onglet Messages : modèles, variables, copie, négociation, journal des offres.
// Faux vinted.fr (DNS des vrais sites bloqué). Environ 20 s. Usage : npm run test:e2e-replies (mêmes variables que tests/e2e.mjs)
import { createRequire } from 'node:module';
import { mkdtempSync, readdirSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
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
const items = [501, 502, 503, 504, 505].map((id, i) => ({
  id, title: ['Manette DualShock 4', 'Pull laine <b>mérinos</b>', 'Jeu Zelda Switch', 'PS4', 'PS4 Pro'][i], url: `/items/${id}-x`, user_id: ME, can_edit: true,
  is_draft: false, is_closed: false, is_reserved: false, view_count: 5, favourite_count: 1, price: { amount: String([40, 30, 35, 100, 180][i]), currency_code: 'EUR' },
  brand: 'Marque', size: '', status: 'Très bon état', photos: [{ id: 1, url: 'https://images1.vinted.net/p.jpg', thumbnails: [{ type: 'thumb310x430', url: 'https://images1.vinted.net/t.jpg' }] }],
}));
const requests = [];
const userDataDir = mkdtempSync(path.join(tmpdir(), 'vp-replies-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath, headless: true, viewport: { width: 1280, height: 860 }, acceptDownloads: true,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`,
    '--host-resolver-rules=MAP www.vinted.fr ~NOTFOUND, MAP images1.vinted.net ~NOTFOUND, MAP *.leboncoin.fr ~NOTFOUND'],
});
try {
  await context.route('https://images1.vinted.net/**', (r) => r.fulfill({ status: 404 }));
  await context.route('https://www.vinted.fr/**', (route) => {
    const u = new URL(route.request().url());
    requests.push(route.request().method() + ' ' + u.pathname);
    const json = (b) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) });
    if (u.pathname === '/api/v2/users/current') return json({ user: { id: ME, login: 'nico_test' } });
    if (u.pathname === `/api/v2/wardrobe/${ME}/items`) return json({ items, pagination: { current_page: 1, total_pages: 1, total_entries: 5 } });
    return route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="csrf-token" content="c"></head><body>Vinted</body></html>' });
  });
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  const store = (k) => sw.evaluate((key) => chrome.storage.local.get(key).then((x) => x[key]), k);
  const put = (o) => sw.evaluate((x) => chrome.storage.local.set(x), o);
  await put({ vp_purchase_costs: { 501: 12, 504: 60 }, lbc_ads: { 501: { title: 'Manette', price: 44, vintedPrice: 40, status: 'online', at: 1, updatedAt: 1 } } });
  const vt = await context.newPage(); await vt.goto('https://www.vinted.fr/');
  const panel = await context.newPage();
  let answer = true; const dialogs = [];
  panel.on('dialog', (d) => { dialogs.push(d.message()); return answer ? d.accept() : d.dismiss(); });
  panel.on('pageerror', (e) => check('aucune erreur dans le panel', false, e.message));
  await panel.goto(`chrome-extension://${extId}/panel.html`);
  await panel.waitForFunction(() => document.querySelectorAll('.card').length === 5 && !document.querySelector('#refresh').disabled, null, { timeout: 30000 });
  const before = requests.length;
  const shot = async (name, opt = {}) => { if (process.env.SHOT_DIR) { await panel.mouse.move(2, 2); if (opt.fullPage !== false) await panel.evaluate(() => scrollTo(0, 0)); await panel.waitForTimeout(400); await panel.screenshot({ path: path.join(process.env.SHOT_DIR, name), fullPage: true, ...opt }); } };
  const card = (id) => panel.locator(`.rpl-tpl[data-rpl-id="${id}"]`);
  const act = (id, a) => card(id).locator(`[data-rpl-act="${a}"]`).click();
  const until = (fn, arg) => panel.waitForFunction(fn, arg, { timeout: 10000 });

  // ---- Barre d'onglets et raccourci d'en-tête
  await put({ vp_modules: { pro: true, procurement: true, customers: true, operations: true } });
  await until(() => [...document.querySelectorAll('.tabs .tab')].every((b) => !b.hidden));
  const bar = () => panel.evaluate(() => { const t = document.querySelector('.tabs'), on = t.querySelector('.on').getBoundingClientRect(); return { fits: t.scrollWidth <= t.clientWidth, over: t.scrollWidth - t.clientWidth, seen: on.left >= -1 && on.right <= innerWidth + 1, page: document.documentElement.scrollWidth <= innerWidth }; });
  const wide = await bar();
  check('1280 px : les 11 onglets tiennent sans défiler', wide.fits && await panel.locator('.tabs .tab').count() === 11, JSON.stringify(wide));
  check('l’onglet Messages suit Leboncoin', await panel.evaluate(() => document.querySelector('.tabs [data-tab="lbc"]').nextElementSibling.dataset.tab) === 'replies');
  await panel.click('[data-site="lbc"]');
  const viaLbc = await panel.evaluate(() => document.body.dataset.tab);
  await panel.click('.tabs [data-tab="replies"]');
  const onSite = await panel.evaluate(() => document.querySelector('.sites .on').dataset.site);
  await panel.click('[data-site="lbc"]'); await panel.click('[data-site="vinted"]');
  check('raccourci Vinted / Leboncoin de l’en-tête intact', viaLbc === 'lbc' && onSite === 'vinted' && await panel.evaluate(() => document.body.dataset.tab) === 'home');
  await panel.click('.tabs [data-tab="lbc"]'); await panel.locator('.tabs [data-tab="lbc"]').press('ArrowRight');
  check('flèche du clavier : Leboncoin → Messages', await panel.evaluate(() => document.body.dataset.tab === 'replies' && document.activeElement.dataset.tab === 'replies'));

  // ---- Variables manquantes, choix d'une annonce, négociation
  await card('low-counter').waitFor();
  const missing = card('low-counter');
  check('aperçu : variables vides signalées', await missing.locator('mark').count() === 2 && /À compléter : offre reçue, contre-offre/.test(await missing.textContent()));
  await panel.evaluate(() => { window.written = []; const w = navigator.clipboard.writeText.bind(navigator.clipboard); navigator.clipboard.writeText = (t) => { window.written.push(t); return w(t); }; });
  await act('low-counter', 'copy');
  check('copie refusée tant qu’il manque une variable : le champ est montré', await panel.evaluate(() => window.written.length === 0 && document.activeElement.id === 'rpl-offre' && document.activeElement.getAttribute('aria-invalid') === 'true') && /Pas copié/.test(await missing.textContent()));
  await panel.fill('#rpl-search', 'manette');
  await panel.click('[data-rpl-pick="501"]');
  check('annonce choisie : article et prix remplis, curseur sur l’offre', await panel.inputValue('#rpl-article') === 'Manette DualShock 4' && await panel.inputValue('#rpl-prix') === '40' && await panel.evaluate(() => document.activeElement.id) === 'rpl-offre');
  await panel.fill('#rpl-offre', '20 €');
  const nego = () => panel.textContent('#rpl-nego');
  check('négociation : écart, bénéfice estimé et contre-offre dans tes règles', /−50 % \(−20 €\)/.test(await nego()) && /à 20 €8 €/.test((await nego()).replace(/\s*\n\s*/g, '')) && await panel.inputValue('#rpl-contre') === '32', await nego());
  await act('low-counter', 'copy');
  await until(() => document.querySelector('[data-rpl-id="low-counter"] .rpl-copy').textContent === 'Copié ✓');
  const text = 'Bonjour, merci pour votre offre. 20 €, c’est un peu bas pour moi. Je peux descendre à 32 € si ça vous va. Bonne journée !';
  await panel.evaluate(() => { const a = document.createElement('textarea'); a.id = 'paste'; document.body.append(a); a.focus(); });
  await panel.keyboard.press('Control+V');
  check('copie : « Copié ✓ » et texte exact dans le presse-papiers', await panel.inputValue('#paste') === text, await panel.inputValue('#paste'));
  await panel.evaluate(() => document.querySelector('#paste').remove());
  await panel.fill('#rpl-contre', '15');
  check('contre-offre changée à la main : gardée, et l’avertissement s’affiche', /Sous ta marge minimale/.test(await nego()) && /plus basse que l’offre/.test(await nego()));
  await put({ vp_purchase_costs: { 501: 13, 504: 60 } });
  await until(() => /13 €/.test(document.querySelector('#rpl-nego').textContent));
  check('rafraîchissement : aucune saisie effacée', await panel.inputValue('#rpl-contre') === '15' && await panel.inputValue('#rpl-offre') === '20 €');
  await panel.click('[data-rpl-act="suggest"]');
  check('« Reprendre la proposition »', await panel.inputValue('#rpl-contre') === '32');
  await panel.fill('#rpl-offre', 'vingt');
  check('montant illisible : erreur sous le champ', /Montant illisible/.test(await panel.textContent('#rpl-offre-err')) && await panel.inputValue('#rpl-contre') === '');
  await panel.fill('#rpl-offre', '20');
  await panel.check('input[name="rpl-platform"][value="lbc"]');
  check('Leboncoin : prix de l’annonce Leboncoin et modèles de ce site', await panel.inputValue('#rpl-prix') === '44' && await card('offsite-lbc').count() === 1 && await card('offsite-vinted').count() === 0);
  await panel.check('input[name="rpl-platform"][value="vinted"]');
  await panel.click('#rpl-settings summary');
  await panel.fill('#rpl-max', '10'); await panel.fill('#rpl-delay', 'sous 2 jours');
  await put({ vp_purchase_costs: { 501: 12, 504: 60 } });
  await until(() => /12 €/.test(document.querySelector('#rpl-nego').textContent));
  check('réglages en cours de saisie : gardés malgré un rafraîchissement', await panel.inputValue('#rpl-max') === '10');
  await panel.click('#rpl-settings-form button');
  await until(() => document.querySelector('#rpl-contre').value === '36' && document.querySelector('#rpl-delai').value === 'sous 2 jours');
  check('réglages : contre-offre et délai recalculés', (await store('vp_replies')).settings.maxDiscount === 10);

  // ---- Repli si le presse-papiers refuse
  await panel.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('refus')); });
  await act('sold', 'copy');
  await until(() => document.querySelector('[data-rpl-id="sold"] .rpl-copy').textContent === 'Copié ✓');
  check('presse-papiers refusé : copie par l’ancienne méthode', !(await panel.locator('#rpl-manual').isVisible()));
  await panel.evaluate(() => { document.execCommand = () => false; });
  await act('sold', 'copy');
  await panel.locator('#rpl-manual').waitFor();
  check('tout est refusé : texte sélectionné à copier à la main', await panel.evaluate(() => { const a = document.querySelector('#rpl-manual-text'); return a.selectionEnd - a.selectionStart === a.value.length && a.value.length > 20; }));
  await panel.locator('#rpl-manual button').click();

  // ---- Modèles : modifier, remettre, dupliquer, supprimer, favori, recherche
  await act('sold', 'edit');
  await panel.fill('#rpl-e-text', 'Vendu à {prixx}'); await panel.click('#rpl-editor [type=submit]');
  check('modèle : variable inconnue refusée près du champ', /\{prixx\}/.test(await panel.textContent('#rpl-editor [data-f="text"] .rpl-err')));
  answer = false; await panel.keyboard.press('Escape');
  check('fermer avec un texte non enregistré : confirmation', await panel.locator('#rpl-editor').isVisible() && /sans enregistrer/.test(dialogs.at(-1)));
  answer = true;
  await panel.fill('#rpl-e-text', 'Désolé, vendu <i>hier</i> : '); await panel.press('#rpl-e-text', 'End'); await panel.click('[data-rpl-var="article"]');
  await shot('messages-modele.png', { fullPage: false });
  await panel.click('#rpl-editor [type=submit]');
  await until(() => /hier/.test(document.querySelector('[data-rpl-id="sold"]').textContent));
  check('modèle modifié : aperçu échappé, seul le texte changé est stocké', await card('sold').locator('i').count() === 0 && JSON.stringify((await store('vp_replies')).edited) === '{"sold":{"text":"Désolé, vendu <i>hier</i> : {article}"}}', JSON.stringify((await store('vp_replies')).edited));
  await act('sold', 'edit'); await panel.click('#rpl-e-reset');
  await until(() => /déjà vendu/.test(document.querySelector('[data-rpl-id="sold"]').textContent));
  check('« Remettre le texte d’origine »', !(await store('vp_replies')).edited);
  await act('sold', 'dup'); await panel.fill('#rpl-e-label', 'Vendu, version à moi'); await panel.click('#rpl-editor [type=submit]');
  await until(() => /version à moi/.test(document.querySelector('#rpl-list').textContent));
  const mine = (await store('vp_replies')).custom[0].id;
  await act(mine, 'fav');
  await until((id) => document.querySelector('.rpl-tpl').dataset.rplId === id, mine);
  check('dupliqué, puis favori en premier, focus gardé sur l’étoile', await panel.evaluate((id) => document.activeElement.dataset.rplAct === 'fav' && document.activeElement.closest('[data-rpl-id]').dataset.rplId === id, mine));
  await panel.click('#rpl-fav');
  check('filtre favoris', await panel.locator('.rpl-tpl').count() === 1);
  await panel.click('#rpl-fav');
  await panel.fill('#rpl-q', 'propre'); await until(() => document.querySelectorAll('.rpl-tpl').length === 1);
  check('recherche de modèle', await card('handover-vinted').count() === 1); await panel.fill('#rpl-q', '');
  await card('last-firm').waitFor();
  await act('last-firm', 'del'); await until(() => !document.querySelector('[data-rpl-id="last-firm"]'));
  await panel.click('[data-rpl-act="restore"]'); await card('last-firm').waitFor();
  check('supprimé puis remis', !(await store('vp_replies')).removed);

  // ---- Journal
  await panel.click('[data-rpl-act="log"]');
  check('« Noter cette offre » : prérempli, rien n’est écrit avant de valider', await panel.inputValue('#rpl-o-title') === 'Manette DualShock 4' && await panel.inputValue('#rpl-o-amount') === '20' && !(await store('vp_offers')) && /ni nom complet, ni adresse, ni téléphone/.test(await panel.textContent('#rpl-offer')));
  await panel.fill('#rpl-o-pseudo', '06 12 34 56 78'); await panel.click('#rpl-offer [type=submit]');
  check('téléphone refusé', /Retire le téléphone/.test(await panel.textContent('#rpl-offer [data-f="pseudo"] .rpl-err')) && !(await store('vp_offers')));
  await panel.fill('#rpl-o-pseudo', 'lea_75'); await panel.fill('#rpl-o-counter', '30'); await panel.selectOption('#rpl-o-status', 'countered');
  await shot('messages-offre.png', { fullPage: false });
  await panel.click('#rpl-offer [type=submit]');
  await panel.locator('.rpl-offer').waitFor();
  await panel.locator('.rpl-offer select').selectOption('accepted');
  await until(() => /Conclu à 30 €/.test(document.querySelector('#rpl-offers').textContent));
  const saved = (await store('vp_offers'))[0];
  check('offre liée à l’annonce, acceptée au prix de la contre-offre (modifiable)', saved.itemId === '501' && saved.agreed === 30 && /Prix conclu noté à 30 €/.test(await panel.textContent('#rpl-journal-msg')));
  await panel.click('#rpl-add');
  await panel.fill('#rpl-o-title', 'Pull laine <b>mérinos</b>');
  check('titre exact d’une annonce : offre liée, prix affiché proposé', /Liée/.test(await panel.textContent('#rpl-o-link')) && await panel.inputValue('#rpl-o-price') === '30');
  await panel.fill('#rpl-o-amount', '24'); await panel.click('#rpl-offer [type=submit]');
  await until(() => document.querySelectorAll('.rpl-offer').length === 2);
  const stats = await panel.textContent('#rpl-stats');
  check('statistiques avec le nombre de cas', /−35 % \(2 cas\)/.test(stats) && /−25 % \(1 cas\)/.test(stats) && /Moins de 5 cas/.test(stats), stats.replace(/\s+/g, ' '));
  check('texte échappé dans le journal', await panel.locator('#rpl-offers b b, #rpl-stats th b').count() === 0);
  await panel.selectOption('#rpl-ostatus', 'accepted');
  const [dl] = await Promise.all([panel.waitForEvent('download'), panel.click('#rpl-export')]);
  const csv = readFileSync(await dl.path(), 'utf8');
  check('filtre et export CSV : seulement l’offre affichée', await panel.locator('.rpl-offer').count() === 1 && csv.split('\r\n').length === 2 && /"30,00";"Acceptée";"lea_75"/.test(csv), csv);
  await panel.selectOption('#rpl-ostatus', '');

  // ---- Défauts trouvés en relecture
  await panel.fill('#rpl-prix', '40'); await panel.fill('#rpl-offre', '25€50');
  check('« 25€50 » lu 25,50 €, jamais 2550', /Bénéfice estimé à 25,50 €/.test(await nego()) && /descendre à 25,50 €/.test(await card('low-firm').textContent()));
  await panel.fill('#rpl-offre', '25 50'); await act('low-firm', 'copy');
  check('« 25 50 » : erreur près du champ, rien de copié', /Montant illisible/.test(await panel.textContent('#rpl-offre-err')) && /Pas copié/.test(await card('low-firm').textContent()) && !/2550/.test(await panel.textContent('#rpl-list')));

  await panel.click('#rpl-add'); await panel.locator('#rpl-o-title').pressSequentially('PS4', { delay: 10 });
  const first = await panel.inputValue('#rpl-o-price'); await panel.locator('#rpl-o-title').pressSequentially(' Pro', { delay: 10 });
  check('journal : le prix automatique suit l’annonce (PS4 puis PS4 Pro)', first === '100' && await panel.inputValue('#rpl-o-price') === '180', first + ' → ' + await panel.inputValue('#rpl-o-price'));
  await panel.locator('#rpl-o-title').press('End'); await panel.locator('#rpl-o-title').pressSequentially(' x');
  const none = await panel.inputValue('#rpl-o-price');
  await panel.fill('#rpl-o-price', '150'); await panel.fill('#rpl-o-title', 'PS4');
  check('journal : plus d’annonce, plus de prix automatique ; un prix tapé reste', none === '' && await panel.inputValue('#rpl-o-price') === '150' && /Liée/.test(await panel.textContent('#rpl-o-link')));
  await panel.click('#rpl-offer [data-rpl-close]');

  await panel.click('#rpl-clear'); await panel.fill('#rpl-search', 'ps4'); await panel.click('[data-rpl-pick="504"]'); await panel.fill('#rpl-offre', '80');
  const withCost = await nego();
  await panel.fill('#rpl-article', 'Manette PS5');
  check('article retapé : annonce déliée et c’est dit, prix de l’ancienne retiré', /prix d’achat de 60 €/.test(withCost) && /« PS4 » déliée/.test(await panel.textContent('#rpl-dropped')) && await panel.inputValue('#rpl-prix') === '' && await panel.locator('#rpl-linked').isHidden());
  await panel.fill('#rpl-prix', '90'); await shot('messages-deliee.png', { fullPage: false });
  const unknownCost = /Inconnu/.test(await nego()) && !/60 €/.test(await nego());
  await panel.click('[data-rpl-act="log"]');
  check('article retapé : coût inconnu, et « Noter cette offre » note le nouvel article', unknownCost && await panel.inputValue('#rpl-o-title') === 'Manette PS5' && /Non liée/.test(await panel.textContent('#rpl-o-link')));
  await panel.click('#rpl-offer [data-rpl-close]');
  await panel.fill('#rpl-article', 'La PS4'); await panel.click('[data-rpl-act="relink"]');
  check('« Garder le lien » : ton texte et le coût de l’annonce', await panel.inputValue('#rpl-article') === 'La PS4' && /prix d’achat de 60 €/.test(await nego()) && await panel.locator('#rpl-dropped').isHidden());

  // Écriture pendant l'appui : sans changement, le bouton reste le même ; avec changement, le clic compte quand même.
  const press = async (sel, write) => { const b = panel.locator(sel); await b.scrollIntoViewIfNeeded(); const r = await b.boundingBox(); await b.evaluate((e) => { window.pressedButton = e; }); await panel.mouse.move(r.x + 6, r.y + 6); await panel.mouse.down(); await write(); await panel.waitForTimeout(250); const same = await panel.evaluate(() => window.pressedButton.isConnected); await panel.mouse.up(); await panel.waitForTimeout(150); return same; };
  await panel.fill('#rpl-prenom', 'Léa');
  const cache = await store('vp_cache');
  await panel.evaluate(() => { window.kept = document.querySelector('.rpl-tpl'); });
  await put({ vp_cache: { ...cache, at: cache.at + 1 } }); await panel.waitForTimeout(250);
  check('même contenu : la liste n’est pas redessinée', await panel.evaluate(() => window.kept.isConnected));
  const held = await press('[data-rpl-id="last-firm"] [data-rpl-act="edit"]', () => put({ vp_cache: { ...cache, at: cache.at + 2 } }));
  check('clic gardé si vp_cache est écrit pendant l’appui', held && await panel.locator('#rpl-editor').isVisible());
  await panel.keyboard.press('Escape');
  const state = await store('vp_replies');
  const held2 = await press('[data-rpl-id="last-firm"] [data-rpl-act="edit"]', () => put({ vp_replies: { ...state, favourites: ['thanks'] } }));
  check('clic gardé même si la liste change, puis liste mise à jour', held2 && await panel.locator('#rpl-editor').isVisible() && await panel.locator('.rpl-tpl').first().getAttribute('data-rpl-id') === 'thanks');
  await panel.keyboard.press('Escape'); await put({ vp_replies: state });

  // Entrées illisibles gardées, puis annonce 501 republiée sous le numéro 601.
  const good = await store('vp_offers'), weird = { id: 'vieux', title: 'Ancien', amount: 5, status: 'received', date: '01/12/2026' };
  await put({ vp_offers: [...good, weird] });
  await until(() => /1 entrée illisible/.test(document.querySelector('#rpl-offers').textContent));
  await panel.locator('.rpl-offer select').first().selectOption('refused');
  await until(() => document.querySelector('#rpl-journal-msg').textContent === 'Statut enregistré.');
  check('entrée illisible : signalée, et gardée telle quelle après une écriture', isDeepStrictEqual((await store('vp_offers')).at(-1), weird));
  const moved = cache.items.map((x) => (x.id === '501' ? { ...x, id: '601' } : x)), oldDrafts = await store('vr_drafts');
  const linkedIds = async () => (await store('vp_offers')).filter((o) => o.title === 'Manette DualShock 4').map((o) => o.itemId).join();
  await panel.click('.tabs [data-tab="home"]');
  await put({ vr_drafts: [{ oldId: '501', draftId: '601' }], vp_cache: { ...cache, partial: true, items: moved } }); await panel.waitForTimeout(400);
  const partial = await linkedIds();
  await put({ vp_cache: { ...cache, items: moved } }); await panel.waitForTimeout(400);
  check('annonce republiée : offre passée au nouveau numéro après une lecture complète, pas avant', partial === '501' && await linkedIds() === '601', partial + ' → ' + await linkedIds());
  await put({ vp_offers: good, vp_cache: cache, vr_drafts: oldDrafts || [] });
  await panel.click('.tabs [data-tab="replies"]');
  await panel.click('#rpl-clear'); await panel.fill('#rpl-search', 'manette'); await panel.click('[data-rpl-pick="501"]'); await panel.fill('#rpl-offre', '20');
  await until(() => document.querySelectorAll('.rpl-offer').length === 2);

  // ---- Captures, mobile et sombre
  await panel.click('#rpl-settings summary');
  await shot('messages-1280.png');
  await panel.evaluate(() => scrollTo(0, 700)); await panel.fill('#rpl-contre', '14'); await shot('messages-defile.png', { fullPage: false });
  check('la conversation reste visible en faisant défiler', await panel.evaluate(() => { const r = document.querySelector('#rpl-offre').getBoundingClientRect(); return r.top > 100 && r.bottom < innerHeight; }));
  await panel.click('[data-rpl-act="suggest"]');
  await panel.evaluate(() => document.body.classList.add('dark')); await shot('messages-sombre.png'); await panel.evaluate(() => document.body.classList.remove('dark'));
  await panel.setViewportSize({ width: 420, height: 860 });
  await panel.click('.tabs [data-tab="home"]'); await panel.click('[data-site="lbc"]');
  const lbcSeen = await bar();
  await panel.locator('.tabs [data-tab="lbc"]').press('ArrowRight');
  const small = await bar();
  check('420 px : la barre défile seule, l’onglet choisi reste visible, la page ne déborde pas', !small.fits && small.seen && small.page && lbcSeen.seen, JSON.stringify([lbcSeen, small]));
  check('420 px : aucun élément ne dépasse', await panel.evaluate(() => [...document.querySelectorAll('#replies-app *')].filter((e) => e.offsetParent && !e.closest('.rpl-table') && e.getBoundingClientRect().right > innerWidth + 1).length) === 0);
  await shot('messages-420.png');
  await panel.click('#rpl-add'); await shot('messages-offre-420.png', { fullPage: false }); await panel.click('#rpl-offer [data-rpl-close]');
  await panel.setViewportSize({ width: 1280, height: 860 });

  // ---- 800 annonces
  await sw.evaluate(async () => { const c = (await chrome.storage.local.get('vp_cache')).vp_cache; const items = Array.from({ length: 800 }, (_, i) => ({ ...c.items[0], id: String(9000 + i), title: 'Article numéro ' + i })); await chrome.storage.local.set({ vp_cache: { ...c, items: [...c.items, ...items] } }); });
  await panel.click('[data-rpl-act="unlink"]');
  // Plus longue tâche du navigateur (dessin compris) pendant la saisie, recherche puis offre.
  const slow = await panel.evaluate(async () => { let max = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) max = Math.max(max, e.duration); }).observe({ type: 'longtask' }); const type = async (sel, list) => { const q = document.querySelector(sel); for (const x of list) { q.value = x; q.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 220)); } }; await type('#rpl-search', ['a', 'ar', 'art', 'article 79']); await type('#rpl-prix', ['4', '40']); await type('#rpl-offre', ['2', '25']); return max; });
  check('800 annonces : 8 résultats au plus, aucune lettre bloquante', await panel.locator('[data-rpl-pick]').count() === 8 && slow < 150, 'plus longue tâche : ' + (slow ? Math.round(slow) + ' ms' : 'moins de 50 ms'));
  await shot('messages-recherche.png', { fullPage: false });
  check('aucune requête vers Vinted depuis l’onglet Messages', requests.length === before, requests.slice(before).join(', '));
} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
const ok = results.filter(Boolean).length;
console.log(`\n${ok}/${results.length} vérifications OK`);
process.exit(ok === results.length ? 0 : 1);
