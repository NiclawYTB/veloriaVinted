const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../replies-lib.js');
const B = require('../backup-lib.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const offer = (id, o = {}) => ({ id, itemId: '1', title: 'Manette', price: 40, amount: 30, counter: null, agreed: null, date: '2026-12-10', platform: 'vinted', status: 'received', pseudo: '', note: '', at: 1, ...o });
const FULL = { article: 'Jeu', prix: '40', offre: '25', contre: '32,5', prenom: 'Léa', delai: 'sous 2 jours' };

test('modèles d’origine : chaque situation demandée, sur les deux sites, sans variable inconnue ni identifiant en double', () => {
  assert.equal(new Set(R.BUILTIN.map((x) => x.id)).size, R.BUILTIN.length);
  const { values } = R.contextValues(FULL);
  for (const x of R.BUILTIN) {
    assert.deepEqual(R.templateErrors(x), {}, x.id);
    const f = R.fill(x.text, values);
    assert.ok(f.ok && !/[{}]/.test(f.text), x.id);
  }
  for (const s of R.SITUATIONS.filter((x) => x.key !== 'other')) for (const platform of ['vinted', 'lbc']) {
    assert.ok(R.filterTemplates(R.templates({}), { situation: s.key, platform }).length, s.key + ' / ' + platform);
  }
});

test('montants : « 25€50 » vaut 25,50, jamais 2550 ; espaces et points seulement par milliers ; le reste refusé', () => {
  for (const [text, n] of [['25€50', 25.5], ['25.50', 25.5], ['1.25', 1.25], ['25€05', 25.05], ['25,50€', 25.5], ['25,5 €', 25.5], ['12€', 12], ['1 250', 1250], ['1\u202f250,50\u00a0€', 1250.5], ['1.250', 1250], ['1.250,50', 1250.5], ['12 345€50', 12345.5]]) assert.equal(R.money(text), n, text);
  for (const bad of ['25 50', '25€5', '25€500', '€25', '25€50€', '2€5€0', '25,50€10', '1 25', '12 50 €', '1250 000', '1 250.000', '1,250.00', '25,', '25 €50']) {
    assert.equal(R.money(bad), null, bad);
    assert.deepEqual(R.contextValues({ offre: bad }), { values: {}, invalid: ['offre'] }, bad);
    assert.ok(R.readOffer({ title: 'x', amount: bad, date: '2026-12-10', status: 'received' }, '2026-12-24').errors.amount, bad);
  }
  assert.equal(R.negotiate({ price: '40', offer: '25€50' }).offer, 25.5);
});

test('montants : virgule, euro et espaces acceptés ; zéro, négatif ou illisible refusés', () => {
  assert.equal(R.money('25'), 25);
  assert.equal(R.money(' 1 250,5 € '), 1250.5);
  assert.equal(R.money(0.1 + 0.2), 0.3);
  for (const bad of ['', '0', '0,00', '-5', 'abc', '1e3', null, undefined, NaN, Infinity, {}, [5]]) assert.equal(R.money(bad), null, String(bad));
  assert.equal(R.euro(25), '25 €');
  assert.equal(R.euro(25.5), '25,50 €');
});

test('variables : remplies, manquantes signalées une fois, accents et majuscules acceptés', () => {
  const { values, invalid } = R.contextValues(FULL);
  assert.deepEqual(invalid, []);
  assert.equal(R.fill('{article} : {offre} ou {contre}, {delai}, {Prénom}, { DÉLAI }', values).text, 'Jeu : 25 € ou 32,50 €, sous 2 jours, Léa, sous 2 jours');
  const f = R.fill('{prix} puis {prix} et {offre}', { offre: '5 €' });
  assert.deepEqual([f.ok, f.missing, f.unknown], [false, ['prix'], []]);
  assert.deepEqual(R.contextValues({ prix: 'abc', offre: '  ' }), { values: {}, invalid: ['prix'] });
  assert.equal(R.fill('{prix}', { prix: '   ' }).ok, false);
});

test('variables : accolade oubliée ou nom inconnu bloquent la copie ; une valeur n’est jamais relue', () => {
  for (const bad of ['Prix {prix', 'prix}', '{prixx}', '{}', '{{prix}}', '{constructor}']) assert.equal(R.fill(bad, { prix: '4 €' }).ok, false, bad);
  assert.equal(R.fill('Pour {article}', { article: 'Lot $& {prix}' }).text, 'Pour Lot $& {prix}');
  assert.equal(R.fill('Bonjour', {}).ok, true);
  assert.equal(R.fill(null, {}).text, '');
  assert.match(R.templateErrors({ label: 'x', text: 'à {foo}' }).text, /\{foo\}/);
  assert.deepEqual(Object.keys(R.templateErrors({ label: ' ', text: '' })), ['label', 'text']);
  assert.match(R.templateErrors({ label: 'x', text: 'a'.repeat(1001) }).text, /trop long/);
});

test('modifier, remettre le texte d’origine, supprimer et remettre un modèle', () => {
  const orig = R.BUILTIN[0];
  let s = R.saveTemplate({}, orig.id, { ...orig, text: 'Mon texte' }, null);
  assert.deepEqual(s, { edited: { [orig.id]: { text: 'Mon texte' } } }, 'seul le champ changé est stocké');
  assert.deepEqual([R.templates(s)[0].text, R.templates(s)[0].label, R.templates(s)[0].edited], ['Mon texte', orig.label, true]);
  assert.deepEqual(R.resetTemplate(s, orig.id), {});
  assert.deepEqual(R.saveTemplate(s, orig.id, orig, null), {}, 'retour au texte d’origine à la main : rien à stocker');
  s = R.toggleFavourite(s, orig.id);
  assert.equal(R.templates(s)[0].favourite, true);
  s = R.removeTemplate(s, orig.id);
  assert.equal(R.templates(s).length, R.BUILTIN.length - 1);
  assert.equal(s.favourites, undefined);
  assert.equal(R.templates(R.restoreRemoved(s))[0].text, 'Mon texte');
});

test('modèles personnels : créer, modifier, supprimer ; incomplet refusé', () => {
  let s = R.saveTemplate({}, null, { label: ' Mon  modèle ', text: 'Salut\r\nà toi', situation: 'pirate', platform: 'x' }, 'c-1');
  assert.deepEqual(s.custom, [{ id: 'c-1', label: 'Mon modèle', text: 'Salut\nà toi', situation: 'other', platform: 'all' }]);
  s = R.saveTemplate(s, 'c-1', { ...s.custom[0], text: 'Autre' }, 'c-2');
  assert.deepEqual([s.custom.length, s.custom[0].text], [1, 'Autre']);
  s = R.toggleFavourite(s, 'c-1');
  assert.deepEqual(R.removeTemplate(s, 'c-1'), {});
  assert.throws(() => R.saveTemplate(s, null, { label: 'x', text: '{foo}' }, 'c-3'));
});

test('recherche : tous les mots, sans accents, favoris d’abord, site respecté', () => {
  const all = R.templates({ favourites: ['sold'] });
  assert.equal(R.filterTemplates(all, {})[0].id, 'sold');
  assert.deepEqual(R.filterTemplates(all, { favourites: true }).map((x) => x.id), ['sold']);
  assert.ok(R.filterTemplates(all, { q: 'DELAI envoi' }).some((x) => x.id === 'shipping-delay'));
  assert.ok(R.filterTemplates(all, { platform: 'lbc' }).every((x) => x.platform !== 'vinted'));
  assert.deepEqual(R.filterTemplates(all, { q: 'zzz' }), []);
});

test('contre-offre : moitié du chemin, plafond de remise, jamais sous coût + marge', () => {
  const s = { step: 'half', maxDiscount: 50, minMargin: 5 };
  const n = (o, set = s) => R.negotiate({ settings: set, ...o });
  assert.deepEqual((({ status, gap, profit, counter, counterProfit }) => [status, gap, profit, counter, counterProfit])(n({ price: 40, offer: 15, cost: 12 })), ['counter', 62.5, 3, 28, 16]);
  assert.deepEqual((({ counter, limitedBy }) => [counter, limitedBy])(n({ price: 40, offer: 20, cost: 30 })), [35, 'cost']);
  assert.deepEqual((({ counter, limitedBy }) => [counter, limitedBy])(n({ price: 40, offer: 10 }, { ...s, maxDiscount: 10 })), [36, 'discount']);
  assert.equal(n({ price: 40, offer: 20 }, { ...s, step: 'quarter' }).counter, 35);
  assert.equal(n({ price: 40, offer: 5 }, { ...s, step: 'max' }).counter, 20);
  assert.equal(n({ price: 40, offer: 30, cost: 12 }).status, 'inside');
  assert.equal(n({ price: 40, offer: 40 }).status, 'full');
  assert.equal(n({ price: 40, offer: 20, cost: 38 }).status, 'below-cost');
  assert.equal(n({ price: 40, offer: 20 }, { ...s, maxDiscount: 0 }).status, 'hold');
  assert.equal(n({ price: 40, offer: '' }).status, 'unknown');
});

test('contre-offre : quel que soit le cas, entre l’offre et le prix, et au-dessus du plancher', () => {
  for (const step of Object.keys(R.STEPS)) for (const maxDiscount of [0, 7, 20, 90]) for (const minMargin of [0, 5]) for (const cost of [null, 0, 3.33, 18])
    for (const price of [2, 4.99, 19.9, 20, 63.5]) for (const offer of [0.5, 3, 12.35, 19]) {
      const n = R.negotiate({ price, offer, cost, settings: { step, maxDiscount, minMargin } });
      if (n.counter == null) continue;
      assert.ok(n.counter > offer && n.counter < price && n.counter >= n.floor && (cost == null || n.counter >= cost + minMargin), JSON.stringify(n));
    }
});

test('coût : inconnu reste inconnu, 0 € est un vrai coût', () => {
  assert.equal(R.negotiate({ price: 40, offer: 20 }).profit, null);
  assert.equal(R.negotiate({ price: 40, offer: 20, cost: 0 }).profit, 20);
  assert.equal(R.costOf('illisible'), null);
  assert.equal(R.costOf(-1), null);
});

test('contre-offre tapée à la main : prévenir sans bloquer', () => {
  const w = (counter) => R.counterWarnings({ price: 40, offer: 20, cost: 30, counter, settings: { minMargin: 5 } });
  assert.deepEqual(w('36'), []);
  assert.match(w('45')[0], /dépasse/);
  assert.match(w('32')[0], /marge minimale/);
  assert.equal(w('15').length, 2);
  assert.match(w('15')[1], /tu perds 15 €/);
  assert.deepEqual(w('abc'), []);
});

test('réglages : hors limites ramenés, illisibles remplacés', () => {
  assert.deepEqual(R.normalizeSettings({ step: 'constructor', maxDiscount: 999, minMargin: '2,5', delay: '  sous  3 jours ' }), { step: 'half', maxDiscount: 90, minMargin: 2.5, delay: 'sous 3 jours' });
  assert.deepEqual(R.normalizeSettings({ maxDiscount: '', minMargin: null }), R.DEFAULTS);
  assert.deepEqual(R.normalizeSettings([]), R.DEFAULTS);
});

test('annonces : recherche par mots, vendues à la fin, brouillons exclus, nombre total donné', () => {
  const items = [{ id: '1', title: 'Pull vendu', status: 'sold' }, { id: '2', title: 'Pull bleu', status: 'online', brand: 'Nike' }, { id: '3', title: 'Pull', status: 'draft' }, null];
  assert.deepEqual(R.searchItems(items, 'pull').list.map((x) => x.id), ['2', '1']);
  assert.deepEqual(R.searchItems(items, 'nike pull').list.map((x) => x.id), ['2']);
  assert.deepEqual(R.searchItems(items, ' '), { list: [], total: 0 });
  assert.deepEqual([R.searchItems(items, 'pull', 1).list.length, R.searchItems(items, 'pull', 1).total], [1, 2]);
  assert.equal(R.searchItems(undefined, 'a').total, 0);
});

test('offre : erreurs par champ, date future et coordonnées refusées', () => {
  const ok = { title: 'Manette', amount: '30', price: '40', counter: '', agreed: '', date: '2026-12-10', platform: 'lbc', status: 'received', pseudo: 'lea_75', note: '' };
  assert.deepEqual(R.readOffer(ok, '2026-12-24').errors, {});
  assert.deepEqual(Object.keys(R.readOffer({ ...ok, title: '', amount: '', price: 'x', date: '2026-12-25', pseudo: '06 12 34 56 78', note: 'écris à lea@exemple.fr', status: 'x' }, '2026-12-24').errors).sort(), ['amount', 'date', 'note', 'price', 'pseudo', 'status', 'title']);
  assert.equal(R.readOffer({ ...ok, date: '2026-02-30' }, '2026-12-24').value, null);
  assert.equal(R.readOffer({ ...ok, status: 'accepted' }, '2026-12-24').value.agreed, 30);
  assert.ok(R.readOffer({ ...ok, status: 'accepted', counter: '35' }, '2026-12-24').errors.agreed, 'offre ou contre-offre : on ne devine pas');
});

test('coordonnées : téléphones et e-mails reconnus, références et pseudos laissés', () => {
  for (const x of ['0612345678', '+33 6 12 34 56 78', 'tel0612345678', '06.12.34.56.78', 'a@b.fr']) assert.ok(R.hasContact(x), x);
  for (const x of ['lea_75', 'CUH-ZCT2E 2016', 'n° 12345678', '35 € le 10/12/2026', '']) assert.ok(!R.hasContact(x), x);
});

test('journal : statut « Acceptée » avec prix conclu, puis retour en arrière', () => {
  let l = R.putOffer([], offer('a', { counter: 35, status: 'countered' }));
  l = R.setStatus(l, 'a', 'accepted');
  assert.equal(l[0].agreed, 35);
  assert.equal(R.setStatus(l, 'a', 'refused')[0].agreed, null);
  assert.equal(R.setStatus(R.putOffer([], offer('b', { counter: 35 })), 'b', 'accepted')[0].agreed, 30);
  assert.equal(R.putOffer(l, offer('a', { amount: 12 })).length, 1);
  assert.throws(() => R.putOffer([], offer('c', { amount: 'x' })));
  assert.deepEqual(R.removeOffer(l, 'a'), []);
  assert.equal(R.setStatus(l, 'a', 'pirate')[0].status, 'accepted', 'statut inconnu ignoré');
});

test('statistiques : moyennes avec leur nombre de cas, prix inconnu non compté, article republié regroupé', () => {
  const list = [
    offer('a', { price: 40, amount: 20 }), offer('b', { price: 40, amount: 30, status: 'accepted', agreed: 30 }),
    offer('c', { itemId: '2', price: null, amount: 10, status: 'accepted', agreed: 10 }), offer('d', { itemId: null, title: 'Pull', amount: 44 }),
  ];
  const s = R.offerStats(list, (id) => (id === '1' ? '2' : id));
  assert.deepEqual([s.count, s.accepted, s.asked, s.askedCount, s.agreed, s.agreedCount], [4, 2, 21.67, 3, 25, 1]);
  assert.deepEqual(s.items.map((g) => [g.key, g.count, g.best]), [['id:2', 3, 30], ['titre:pull', 1, 44]]);
  assert.equal(s.items[1].asked, -10, 'offre au-dessus du prix : remise négative, pas cachée');
  assert.deepEqual((({ count, asked, agreed }) => [count, asked, agreed])(R.offerStats([])), [0, null, null]);
});

test('filtre et CSV : mêmes lignes, formules neutralisées, nombres français', () => {
  const list = [offer('a', { title: '=HYPERLINK("x")', pseudo: '+lea', note: '-1+1', at: 2 }), offer('b', { platform: 'lbc', status: 'refused', amount: 44, title: 'Pull "bleu"; neuf' })];
  assert.deepEqual(R.filterOffers(list, { status: 'refused', platform: 'lbc', q: 'pull' }).map((o) => o.id), ['b']);
  const csv = R.toCsv(list).split('\r\n');
  assert.equal(csv.length, 3);
  assert.ok(csv[0].startsWith('\uFEFF"Date"'));
  assert.ok(csv[1].includes(`"'=HYPERLINK(""x"")"`) && csv[1].includes(`"'+lea"`) && csv[1].includes(`"'-1+1"`) && csv[1].includes('"40,00";"30,00";"25,00"'), csv[1]);
  assert.ok(csv[2].includes('"Pull ""bleu""; neuf"') && csv[2].includes('"-10,00"'), csv[2]);
});

test('journal : une écriture ne touche qu’à l’offre visée, les entrées illisibles restent telles quelles', () => {
  const bad = [{ ...offer('b'), date: '01/12/2026', champ: 1 }, { ...offer('x y') }, 'texte', { v: 2 }], start = [offer('a', { futur: 'gardé' }), ...bad];
  for (const [name, next] of [['ajout', R.putOffer(start, offer('n'))], ['modification', R.putOffer(start, offer('a', { amount: 12 }))], ['statut', R.setStatus(start, 'a', 'refused')], ['suppression', R.removeOffer(start, 'a')]]) {
    assert.deepEqual(next.slice(-4), bad, name);
  }
  assert.deepEqual(R.putOffer(start, offer('n'))[1], start[0], 'les autres offres ne sont pas réécrites');
  assert.deepEqual(R.putOffer({ ancien: true }, offer('n')).slice(1), [{ ancien: true }], 'clé entière illisible : gardée aussi');
  assert.equal(R.unreadableOffers(start), 4);
  assert.equal(start.length, 5, 'la liste reçue n’est pas modifiée');
});

test('modèles : une écriture garde les entrées illisibles ou inconnues', () => {
  const start = { edited: { futur: { text: 'x' }, sold: 5 }, custom: [{ id: 'c-1', label: 'A', text: 'B' }, { id: '??', label: 'Perdu', text: 'Mon texte' }], removed: ['futur-2'], favourites: ['futur-3'], autre: { a: 1 }, settings: { maxDiscount: 30, neuf: true } };
  const steps = [
    (s) => R.saveTemplate(s, 'low-short', { ...R.BUILTIN[1], text: 'Court' }), (s) => R.saveTemplate(s, null, { label: 'N', text: 'N' }, 'c-2'), (s) => R.saveTemplate(s, 'c-1', { label: 'A', text: 'C' }),
    (s) => R.resetTemplate(s, 'low-short'), (s) => R.toggleFavourite(s, 'thanks'), (s) => R.removeTemplate(s, 'thanks'), (s) => R.restoreRemoved(s), (s) => R.removeTemplate(s, 'c-1'), (s) => R.saveSettings(s, { maxDiscount: 10 }),
  ];
  let s = start;
  for (const [i, step] of steps.entries()) {
    s = step(s);
    assert.deepEqual(s.edited.futur, { text: 'x' }, 'étape ' + i); assert.equal(s.edited.sold, 5);
    assert.ok(s.custom.some((x) => x.text === 'Mon texte') && s.removed.includes('futur-2') && s.favourites.includes('futur-3') && s.autre.a === 1 && s.settings.neuf, 'étape ' + i);
  }
  assert.equal(s.settings.maxDiscount, 10);
  assert.deepEqual(start.custom.length, 2, 'l’état reçu n’est pas modifié');
  assert.deepEqual(R.toggleFavourite('illisible', 'sold'), { favourites: ['sold'], unreadable: ['illisible'] });
  assert.deepEqual(R.toggleFavourite({ favourites: { a: 1 } }, 'sold'), { favourites: ['sold'], unreadable: [{ favourites: { a: 1 } }] });
});

test('annonce republiée : l’offre passe au nouveau numéro, seulement après une lecture complète', () => {
  const it = (id, status = 'online') => ({ id, title: 'x', price: 1, status }), drafts = [{ oldId: '1', draftId: '2' }, { oldId: '2', draftId: '3' }], offers = [offer('a', { futur: 1 }), 'illisible', offer('b', { itemId: '9' }), offer('c', { itemId: null })];
  const m = (o) => R.migrateOffers({ offers, drafts, ...o });
  const done = m({ items: [it('3')] });
  assert.deepEqual(done, [{ ...offers[0], itemId: '3' }, ...offers.slice(1)]);
  assert.equal(R.migrateOffers({ offers: done, drafts: [], items: [it('3')] }), null, 'lien gardé même si vr_drafts est vidé ensuite');
  assert.equal(m({ items: [it('3')], partial: true }), null, 'lecture partielle');
  assert.equal(m({ items: [it('1'), it('3')] }), null, 'l’ancienne est encore là');
  assert.equal(m({ items: [it('2', 'draft')] }), null, 'la nouvelle n’est qu’un brouillon');
  assert.equal(m({ items: [it('8')] }), null, 'la nouvelle n’est pas vue');
  assert.equal(m({ items: [] }), null);
  assert.equal(R.migrateOffers({ offers: undefined, items: [it('3')], drafts }), null);
});

test('sauvegarde complète : modèles et offres inclus, contenu douteux écarté', () => {
  const vp_replies = {
    edited: { 'low-short': { text: 'Court {contre}' }, inconnu: { text: 'x' }, sold: 'x' }, custom: [{ id: 'c-1', label: 'A', text: 'B' }, { id: '"><img>', label: 'A', text: 'B' }, { id: 'c-1', label: 'C', text: 'D' }, null],
    removed: ['sold', 'sold', 'zzz', 4], favourites: ['c-1', 'c-9'], settings: { maxDiscount: 30 }, pirate: 1,
  };
  const vp_offers = [offer('a', { note: 'appelle le 06 12 34 56 78', pseudo: 'x@y.fr', extra: 1 }), offer('a'), offer('<b>'), offer('c', { status: 'toString' }), offer('d', { date: 'hier' }), offer('e', { itemId: 'abc', platform: 'ebay' }), 5];
  const p = B.parseFullBackup(B.createFullBackup({ vp_replies, vp_offers }));
  assert.deepEqual(p.data.vp_replies, {
    edited: { 'low-short': { text: 'Court {contre}' } }, custom: [{ id: 'c-1', label: 'A', text: 'B', situation: 'other', platform: 'all' }], removed: ['sold'], favourites: ['c-1'],
    settings: { step: 'half', maxDiscount: 30, minMargin: 5, delay: '' },
  });
  assert.deepEqual(p.data.vp_offers.map((o) => [o.id, o.itemId, o.platform, o.pseudo, o.note]), [['a', '1', 'vinted', '', 'appelle le [retiré]'], ['e', null, 'vinted', '', '']]);
  assert.ok(!('extra' in p.data.vp_offers[0]));
  assert.equal(R.cleanOffers(vp_offers).skipped, 5);
  assert.equal(R.clean('x').invalid, true);
  assert.equal(R.cleanOffers({}).invalid, true);
  for (const v of [undefined, null, [], 'x', 5]) { assert.equal(R.templates(v).length, R.BUILTIN.length); assert.deepEqual(R.cleanOffers(v === null ? null : v).value, []); }
});

test('aucun envoi : ni réseau, ni message au service worker, ni script dans la page des sites', () => {
  for (const f of ['replies-lib.js', 'replies-ui.js']) assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|sendMessage|chrome\.(tabs|scripting|alarms|notifications)|onclick="/.test(read(f)), f);
  assert.ok(!/replies/.test(read('manifest.json')) && !/replies/.test(read('background.js')));
});

test('replies.css : accolades équilibrées, aucune couleur en dur', () => {
  const css = read('replies.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(css.split('{').length, css.split('}').length);
  assert.ok(!/#[0-9a-f]{3,8}\s*[;,)}]|rgba?\(|body\.dark/i.test(css));
});
