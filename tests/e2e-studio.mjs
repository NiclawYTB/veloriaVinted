// Test de bout en bout de la couverture studio IA : panel → Republier → aperçu avant/après → lot lancé.
// Replicate est SIMULÉ (aucun appel réel, aucune dépense) ; le DNS des vrais sites est bloqué.
// Usage : npm run test:e2e-studio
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
const item = (i) => ({
  id: i, title: `Article ${i}`, url: `/items/${i}-article`, user_id: ME, can_edit: true, is_draft: false, is_closed: false, is_reserved: false,
  view_count: 1, favourite_count: 0, price: { amount: '15', currency_code: 'EUR' }, brand: 'Marque', size: 'M', status: 'Bon état',
  photos: [{ id: i, url: `https://images1.vinted.net/p${i}.jpg`, full_size_url: `https://images1.vinted.net/f${i}.jpg` }],
});
// Petit JPEG valide (1×1) pour la photo d'origine et le résultat « studio ».
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
const log = { predictions: [], polls: 0, auth: [] };
let replicateStatus = 201;
const userDataDir = mkdtempSync(path.join(tmpdir(), 'vp-e2e-studio-'));
const context = await chromium.launchPersistentContext(userDataDir, {
  executablePath: chromePath, headless: true,
  args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`,
    '--host-resolver-rules=MAP www.vinted.fr ~NOTFOUND, MAP images1.vinted.net ~NOTFOUND, MAP api.replicate.com ~NOTFOUND, MAP replicate.delivery ~NOTFOUND'],
});
context.on('page', (p) => p.on('dialog', (d) => d.accept()));
try {
  await context.route('https://images1.vinted.net/**', (r) => r.fulfill({ contentType: 'image/jpeg', body: JPG }));
  await context.route('https://replicate.delivery/**', (r) => r.fulfill({ contentType: 'image/jpeg', body: JPG }));
  await context.route('https://api.replicate.com/**', (route) => {
    const req = route.request();
    log.auth.push(req.headers().authorization);
    if (req.method() === 'POST') {
      log.predictions.push({ url: req.url(), body: JSON.parse(req.postData()) });
      if (replicateStatus !== 201) return route.fulfill({ status: replicateStatus, contentType: 'application/json', body: JSON.stringify({ detail: 'Insufficient credit' }) });
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: 'p1', status: 'starting', urls: { get: 'https://api.replicate.com/v1/predictions/p1' } }) });
    }
    log.polls++;
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ id: 'p1', status: 'succeeded', output: 'https://replicate.delivery/xezq/out.jpg' }) });
  });
  await context.route('https://www.vinted.fr/**', (route) => {
    const p = new URL(route.request().url()).pathname;
    const json = (b) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/api/v2/users/current') return json({ user: { id: ME, login: 'nico_test' } });
    if (p === `/api/v2/wardrobe/${ME}/items`) return json({ items: [601, 602].map(item), pagination: { current_page: 1, total_pages: 1, total_entries: 2 } });
    if (p.startsWith('/api/')) return json({ code: 0 });
    return route.fulfill({ contentType: 'text/html', body: '<html><head><meta name="csrf-token" content="c"></head><body>Vinted</body></html>' });
  });

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker');
  const extId = new URL(sw.url()).host;
  const vt = await context.newPage();
  await vt.goto('https://www.vinted.fr/');
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/panel.html`);
  await panel.click('[data-tab="listings"]');
  await panel.waitForSelector('[data-relist-one="601"]', { timeout: 30000 });

  // Sans clé : message clair, rien n'est envoyé.
  await panel.click('[data-relist-one="601"]');
  await panel.waitForFunction(() => document.querySelector('#relist').open);
  await panel.check('#relist-form [name="studio"]');
  check('case « Couverture studio IA » : options affichées (fond, clé)', await panel.isVisible('#studio-opts'));
  await panel.click('#relist-go');
  await panel.waitForFunction(() => !document.querySelector('#relist-err').hidden);
  check('sans clé Replicate : message clair, rien envoyé', /clé Replicate/.test(await panel.textContent('#relist-err')) && log.predictions.length === 0);

  // Crédit épuisé : arrêt net, message clair, on peut lancer sans couverture IA.
  replicateStatus = 402;
  await panel.fill('#relist-form [name="replicateKey"]', 'r8_test_key');
  await panel.selectOption('#relist-form [name="studioBg"]', 'bois');
  await panel.click('#relist-go');
  await panel.waitForFunction(() => document.querySelector('#studio').open && !document.querySelector('#studio-go').disabled, null, { timeout: 30000 });
  check('crédit Replicate épuisé : message clair, rien gardé', /Crédit Replicate épuisé/.test(await panel.textContent('#studio-list')) && /sans couverture/.test(await panel.textContent('#studio-go')));
  check('clé enregistrée sur ce PC, envoyée à Replicate seulement', await sw.evaluate(() => chrome.storage.local.get('vp_replicate_key').then((x) => x.vp_replicate_key)) === 'r8_test_key' && log.auth.every((a) => a === 'Bearer r8_test_key'));
  await panel.click('#studio-cancel');
  check('Annuler : aucun lot lancé', !(await sw.evaluate(() => chrome.storage.local.get('vr_queue').then((x) => x.vr_queue && x.vr_queue.items && x.vr_queue.items.length))));

  // Génération réussie : aperçu avant/après, « Garder », lot lancé avec la couverture.
  replicateStatus = 201;
  const n0 = log.predictions.length;
  await panel.selectOption('#relist-form [name="studioBg"]', 'mannequin_invisible');
  await panel.selectOption('#relist-form [name="studioQuality"]', 'max');
  await panel.check('#relist-form [name="studioSharpen"]');
  await panel.fill('#relist-form [name="studioExtra"]', 'lumière plus chaude');
  await panel.click('#relist-go');
  await panel.waitForFunction(() => document.querySelector('#studio').open && !document.querySelector('#studio-go').disabled, null, { timeout: 30000 });
  const [pred, up] = log.predictions.slice(n0);
  check('requête Replicate : Kontext Max, photo d’origine, PNG, consigne qui garde l’article, mannequin, titre et consigne perso',
    /models\/black-forest-labs\/flux-kontext-max\/predictions$/.test(pred.url) && /^data:image\//.test(pred.body.input.input_image) && pred.body.input.output_format === 'png'
      && /100% identical/.test(pred.body.input.prompt) && /ghost\) mannequin/.test(pred.body.input.prompt) && /\(a "Article 601"\)/.test(pred.body.input.prompt) && /lumière plus chaude/.test(pred.body.input.prompt));
  check('Netteté + : le résultat passe par recraft-crisp-upscale', up && /models\/recraft-ai\/recraft-crisp-upscale\/predictions$/.test(up.url) && /^data:image\//.test(up.body.input.image));
  check('aperçu : avant et après affichés, « Garder » coché', await panel.locator('#studio-list .after img').count() === 1 && await panel.locator('[data-keep="601"]:checked').count() === 1 && /1 couverture IA/.test(await panel.textContent('#studio-go')));
  check('résultat gardé sur ce PC jusqu’au brouillon, en JPEG, marqué net', await sw.evaluate(() => chrome.storage.local.get('vr_studio_601').then((x) => /^data:image\/jpeg/.test(x.vr_studio_601 && x.vr_studio_601.dataUrl) && x.vr_studio_601.sharpened === true)));
  // Refaire : nouvelle génération pour cette annonce, l'image est remplacée, « Garder » reste coché.
  const nRedo = log.predictions.length;
  check('aperçu : type d’objet détecté affiché', /👕 Vêtement détecté/.test(await panel.textContent('[data-studio-id="601"] .studio-state')));
  check('boutons Refaire et Télécharger affichés', await panel.isVisible('[data-redo="601"]') && /^data:image\/jpeg/.test(await panel.getAttribute('[data-dl="601"]', 'href')));
  await panel.click('[data-redo="601"]');
  await panel.waitForFunction(() => !document.querySelector('#studio-go').disabled, null, { timeout: 30000 });
  check('Refaire : une nouvelle génération (+ Netteté +), toujours gardée', log.predictions.length === nRedo + 2 && await panel.locator('[data-keep="601"]:checked').count() === 1);
  const usage = await sw.evaluate(() => chrome.storage.local.get('vr_studio_usage').then((x) => x.vr_studio_usage));
  check('compteur du mois : 2 en Max, 2 Netteté + (les échecs ne comptent pas)', usage && usage.max === 2 && usage.sharpen === 2 && !usage.standard);
  await panel.click('#studio-go');
  await panel.waitForFunction(() => !document.querySelector('#studio').open && !document.querySelector('#relist').open, null, { timeout: 10000 });
  const prefs = await sw.evaluate(() => chrome.storage.local.get('vp_studio_prefs').then((x) => x.vp_studio_prefs));
  check('réglages studio retenus pour la prochaine fois', prefs && prefs.background === 'mannequin_invisible' && prefs.quality === 'max' && prefs.sharpen === true && prefs.extra === 'lumière plus chaude');
  const q = await sw.evaluate(() => chrome.storage.local.get('vr_queue').then((x) => x.vr_queue));
  check('lot lancé : l’annonce part avec sa couverture studio', q && q.items.length === 1 && q.items[0].id === '601' && q.items[0].studio === true);
  await sw.evaluate(() => chrome.storage.local.get('vr_queue').then(() => chrome.runtime.sendMessage({ type: 'control', action: 'stop' }).catch(() => {})));
  // « ✨ Studio » sur une carte : aperçu avec les derniers réglages, téléchargeable, rien de gardé ni republié.
  await sw.evaluate(() => chrome.storage.local.set({ vr_studio_602: { dataUrl: 'data:image/jpeg;base64,AAAA', at: 1 } }));
  const nSolo = log.predictions.length;
  await panel.click('[data-studio-one="602"]');
  await panel.waitForFunction(() => document.querySelector('#studio').open && !document.querySelector('#studio-go').disabled, null, { timeout: 30000 });
  const soloPred = log.predictions[nSolo];
  check('✨ Studio (carte) : derniers réglages (Max, mannequin), bouton Terminé, pas de case Garder',
    soloPred && /flux-kontext-max/.test(soloPred.url) && /ghost\) mannequin/.test(soloPred.body.input.prompt) && /Terminé/.test(await panel.textContent('#studio-go')) && !(await panel.isVisible('[data-keep="602"]')) && await panel.isVisible('[data-dl="602"]'));
  await panel.click('#studio-go');
  const kept602 = await sw.evaluate(() => chrome.storage.local.get('vr_studio_602').then((x) => x.vr_studio_602 && x.vr_studio_602.dataUrl));
  check('✨ Studio (carte) : ne remplace pas une couverture en attente', kept602 === 'data:image/jpeg;base64,AAAA' && !(await panel.evaluate(() => document.querySelector('#studio').open)));
} finally {
  await context.close();
  rmSync(userDataDir, { recursive: true, force: true });
}
const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} vérifications OK`);
process.exit(bad ? 1 : 0);
