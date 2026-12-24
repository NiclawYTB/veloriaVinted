const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../sourcing-lib.js');
const B = require('../backup-lib.js');
const calc = (input, goal = {}) => S.compute(input, goal);
const say = (input, goal) => S.verdict(calc(input, goal));
const m = (q, c, extra) => S.match(S.describe(q), S.describe(c), extra);
const flat = (t) => t.replace(/[\u00a0\u202f]/g, ' ');

test('montants : lus au centime, jamais arrondis en silence', () => {
  assert.deepEqual(S.parseMoney('12,50'), { value: 12.5 });
  assert.deepEqual(S.parseMoney(' 1 250,5 € '), { value: 1250.5 });
  assert.deepEqual(S.parseMoney('0'), { value: 0 });
  assert.deepEqual(S.parseMoney(''), { value: null });
  assert.deepEqual(S.parseMoney(null), { value: null });
  for (const bad of ['abc', '-3', '12,345', '1e3', '€', ',', '1000001', 'Infinity']) assert.ok(S.parseMoney(bad).error, bad);
  assert.deepEqual(S.parsePercent('33,5 %'), { value: 33.5 });
  assert.ok(S.parsePercent('10001').error && S.parsePercent('x').error);
  assert.deepEqual(S.parseQuantity(''), { value: 1 });
  assert.deepEqual(S.parseQuantity('3'), { value: 3 });
  for (const bad of ['0', '1,5', '-1', '1001', 'x']) assert.ok(S.parseQuantity(bad).error, bad);
  const f = S.readForm({ name: ' PS4 ', ask: '20', resale: 'x', quantity: '2' });
  assert.deepEqual([f.values.name, f.values.ask, f.values.resale, f.values.shipping, f.values.quantity, Object.keys(f.errors)], ['PS4', 20, null, null, 2, ['resale']]);
});

test('montants : « € » et séparateurs de milliers, jamais 25€50 lu 2550', () => {
  for (const [t, v] of [['25€50', 25.5], ['25 € 50', 25.5], ['1 200€50', 1200.5], ['25€', 25], ['25,50 €', 25.5], ['25.5', 25.5], ['1 200', 1200], ['1.200', 1200], ['1 200,50', 1200.5], ['1.200,50', 1200.5], ['1\u202f200,50\u00a0€', 1200.5], ['12 345 €', 12345], ['1200', 1200], ['0,99', 0.99]]) assert.deepEqual(S.parseMoney(t), { value: v }, t);
  for (const t of ['25 50', '25 5', '2 5', '€25', '25€5', '25€500', '25,50€50', '25.50€50', '25€50€', '1 20', '12 00', '1.20.30', '1 200.300', '1200 300', '1,200', '1,250.00', '0.500', '1.200.50', '25,', '25 euros', '2 550 0', '1  200']) assert.ok(S.parseMoney(t).error, t + ' → ' + S.parseMoney(t).value);
  assert.ok(S.parsePercent('50€').error && S.parsePercent('5 0').error && S.parsePercent('%').error);
  assert.equal(S.readForm({ ask: '25 50' }).errors.ask, S.parseMoney('25 50').error); // l'erreur arrive près du champ
});

test('bénéfice, ROI et prix maximum exacts au centime', () => {
  const r = calc({ ask: 20, resale: 50, shipping: 3.5, repair: 1.5, fees: 2, quantity: 1 }, { minProfit: 15, minRoi: 50 });
  assert.equal(r.profit, 2300); // 50 − 2 − (20 + 3,50 + 1,50)
  assert.equal(r.roi, 92);
  assert.equal(r.breakEven, 4300);
  assert.equal(r.rules.find((x) => x.key === 'profit').max, 2800);
  assert.equal(r.rules.find((x) => x.key === 'roi').max, 2700); // 48 / 1,5 = 32 de coût, moins 5 de port et remise en état
  assert.equal(r.max, 2700);
  // Pièges des nombres à virgule : 0,1 + 0,2, 1,005…
  assert.equal(calc({ ask: 0.1, shipping: 0.2, resale: 0.4 }).profit, 10);
  assert.equal(calc({ ask: 19.99, resale: 34.98, fees: 1.15 }).profit, 1384);
});

test('prix maximum arrondi vers le BAS, et vraiment maximal : un centime de plus casse l’objectif', () => {
  assert.equal(calc({ resale: 10 }, { minRoi: 50 }).max, 666); // 6,666…
  let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 3000; i++) {
    const input = { resale: rnd(30000) / 100, shipping: rnd(800) / 100, repair: rnd(500) / 100, fees: rnd(300) / 100, quantity: 1 + rnd(7) };
    const goal = { minProfit: rnd(3) ? rnd(3000) / 100 : null, minRoi: rnd(3) ? rnd(20000) / 100 : null };
    const r = calc(input, goal);
    if (r.max == null || !r.rules.length) continue;
    const ok = (askCents) => {
      const cost = BigInt(askCents + r.extra), net = BigInt(r.net), p = net - cost;
      return (goal.minProfit == null || p >= BigInt(Math.round(goal.minProfit * 100) * input.quantity)) && (goal.minRoi == null || p * 10000n >= BigInt(Math.round(goal.minRoi * 100)) * cost);
    };
    assert.ok(ok(r.max), JSON.stringify([input, goal, r.max]));
    assert.ok(!ok(r.max + 1), JSON.stringify([input, goal, r.max]));
    assert.equal(S.verdict(calc({ ...input, ask: r.max / 100 }, goal)).kind, 'good');
    assert.notEqual(S.verdict(calc({ ...input, ask: (r.max + 1) / 100 }, goal)).kind, 'good');
  }
});

test('quantité : achat, port et remise en état pour le tout ; revente, frais et bénéfice minimum par article', () => {
  const r = calc({ ask: 20, resale: 15, shipping: 4, fees: 1, quantity: 3 }, { minProfit: 5 });
  assert.equal(r.net, 4200);
  assert.equal(r.profit, 1800);
  assert.equal(r.profitEach, 600);
  assert.equal(r.max, 2300); // 42 − 4 − 3 × 5
  assert.equal(r.maxEach, 766);
  assert.match(flat(S.verdict(r).text), /23,00 € pour le tout.*5,00 € par article/);
});

test('verdicts : bon achat, négocier, laisser tomber, avec la règle qui bloque', () => {
  const g = { minProfit: 10, minRoi: 50 };
  assert.equal(say({ ask: 20, resale: 50 }, g).kind, 'good');
  const n = say({ ask: 35, resale: 50 }, g);
  assert.equal(n.kind, 'negotiate');
  assert.equal(flat(n.title), 'Négocie à 33,33 € ou moins');
  assert.match(flat(n.text), /ROI de 42,8 % au lieu de 50 %/);
  assert.doesNotMatch(n.text, /bénéfice/); // le bénéfice de 15 € suffit : seul le ROI bloque
  const both = flat(say({ ask: 45, resale: 50 }, g).text);
  assert.match(both, /bénéfice de 5,00 € au lieu de 10,00 €/); assert.match(both, /ROI de 11,1 %/);
  const loss = say({ ask: 90, resale: 50 }, g);
  assert.equal(loss.kind, 'drop');
  assert.match(flat(loss.text), /perte de 40,00 €.*plus de 50 % moins cher/);
  assert.match(say({ ask: 5, resale: 8 }, g).text, /Même gratuit/);
  assert.match(say({ ask: 5, resale: 10 }, { minProfit: 10 }).text, /gratuitement/);
  // Un ROI juste en dessous n'est jamais affiché comme atteint.
  assert.equal(calc({ ask: 66.67, resale: 100 }, { minRoi: 50 }).roi, 49.9);
  assert.equal(say({ ask: 66.67, resale: 100 }, { minRoi: 50 }).kind, 'negotiate');
});

test('aucun verdict sans prix de revente ni objectif ; prix demandé inconnu = prix maximum seulement', () => {
  const none = calc({ ask: 20, resale: null }, { minProfit: 10 });
  assert.deepEqual([none.profit, none.roi, none.max, S.verdict(none).kind], [null, null, null, 'none']);
  assert.equal(say({ ask: 20, resale: 50 }, {}).kind, 'nogoal');
  assert.equal(calc({ ask: 20, resale: 50 }, {}).max, 5000);
  assert.match(flat(say({ ask: 60, resale: 50 }, {}).text), /tu perds 10,00 €/);
  const max = calc({ ask: null, resale: 50 }, { minProfit: 10 });
  assert.equal(max.profit, null);
  assert.equal(flat(S.verdict(max).title), 'Paie 40,00 € ou moins');
  // Gratuit : pas de ROI calculable, et un article sans gain n'est pas un bon achat.
  assert.equal(calc({ ask: 0, resale: 5 }, { minRoi: 50 }).roi, null);
  assert.equal(say({ ask: 0, resale: 5 }, { minRoi: 50 }).kind, 'good');
  assert.equal(say({ ask: 0, resale: 0 }, { minRoi: 50 }).kind, 'drop');
  assert.deepEqual(calc({ ask: 1, resale: 5, shipping: 0 }).assumed, ['repair', 'fees']);
});

test('objectif : valeurs illisibles ignorées, 0 accepté', () => {
  assert.deepEqual(S.normalizeSettings({ minProfit: '10', minRoi: -5 }), { minProfit: null, minRoi: null });
  assert.deepEqual(S.normalizeSettings({ minProfit: 0, minRoi: 33.333 }), { minProfit: 0, minRoi: 33.33 });
  assert.equal(say({ ask: 5, resale: 5 }, { minProfit: 0 }).kind, 'good');
});

test('rapprochement : accents, mots vides, pluriels et écritures équivalentes', () => {
  assert.equal(m('Manette PS4', 'Manettes PlayStation 4 très bon état'), 'yes');
  assert.equal(m('zelda n64', 'Zelda Ocarina Nintendo 64'), 'yes');
  assert.equal(m('Pokémon Écarlate Switch', 'pokemon ecarlate nintendo switch comme neuf'), 'yes');
  assert.equal(m('RTX3060', 'Carte graphique MSI RTX 3060 12 Go'), 'yes');
  assert.equal(m('gameboy color', 'Game Boy Color violette'), 'yes');
  assert.equal(m('PS4', 'Console Sony PS4 Slim 500 Go avec manette'), 'yes');
  assert.equal(m('Pull Lacoste', 'Pull rouge 42', ['lacoste']), 'yes'); // marque lue à part
});

test('rapprochement : un chiffre ou une version décisive sépare les modèles', () => {
  for (const [a, b] of [['PS4', 'PS5'], ['PS4', 'Console PlayStation 5'], ['RTX 3060', 'RTX 3070'], ['RTX 3060', 'RTX 3060 Ti'], ['Manette PS4', 'Manette PS5 compatible PC'], ['Switch', 'Nintendo Switch 2'], ['Switch', 'Switch Lite'],
    ['Zelda DS', 'Zelda 3DS'], ['FIFA 21 PS4', 'FIFA 22 PS4'], ['Xbox One', 'Xbox 360'], ['Xbox Series S', 'Xbox Series X'], ['iPhone 12', 'iPhone 12 Pro'], ['PS4 500 Go', 'PS4 1 To'], ['Mario Switch', 'Mario Wii U']]) {
    assert.notEqual(m(a, b), 'yes', a + ' / ' + b); assert.notEqual(m(b, a), 'yes', b + ' / ' + a);
  }
  assert.equal(m('PS4 500 Go', 'PS4 noire 500go'), 'yes');
  assert.equal(m('Pull Nike', 'Pull Nike 38'), 'yes'); // une taille n'est pas un modèle
});

test('rapprochement : accessoire, jeu, lot et panne ne valent pas l’objet cherché', () => {
  for (const [a, b] of [['PS4', 'Manette PS4'], ['PS4', 'FIFA 21 PS4'], ['Manette PS4', 'Chargeur manette PS4'], ['RTX 3060', 'PC gamer RTX 3060'], ['Zelda Switch', 'Boîte Zelda Switch'], ['Manette PS4', 'Lot de 3 manettes PS4'], ['PS4', 'PS4 HS pour pièces'], ['Manette PS4', 'PS4 slim'], ['Mario Switch', 'Zelda Switch']]) assert.notEqual(m(a, b), 'yes', a + ' / ' + b);
  assert.equal(m('PS4 hs', 'Console PS4 en panne'), 'yes');
  assert.equal(m('', 'PS4'), 'no');
  assert.equal(m('de la 4', 'PS4'), 'no');
});

// Titres réalistes : fautes, majuscules, mots ajoutés. Un faux « oui » fausse la médiane, donc le verdict.
const SAME = [
  ['Manette PS5', 'MANETTE PS5 DUALSENSE BLANCHE'], ['Manette PS5', 'Dualsense blanche tbe'], ['manette ps4', 'Manete Playstation 4 noire'], ['Manette PS4', 'DualShock 4 V2 Sony'], ['Manette PS4', 'Manette PS4 avec câble de charge'],
  ['Manette PS4 noire', 'Manette PS4 rouge comme neuve'], ['PS4', 'PS4 Slim'], ['PS4', 'PS4 500 Go avec 2 manettes et câbles'], ['PS4', 'PS4 sans manette'], ['Console PS5', 'Console PS5 avec manette'], ['Console PS4', 'PS4 slim 500go noire 2 manettes'],
  ['Nintendo Switch', 'Console Switch grise + chargeur'], ['Zelda Switch', 'ZELDA breath of the wild Nintendo switch'], ['Zelda Switch', 'Jeu Zelda Switch avec boîte et notice'], ['Mario Kart Wii', 'Jeu Wii Mario Kart complet'],
  ['Mario Kart 8 Switch', 'mario kart 8 deluxe switch TBE'], ['Pokémon Rouge Game Boy', 'pokemon version rouge gameboy'], ['Pokémon Diamant DS', 'POKEMON DIAMAND Nintendo DS'], ['Zelda Ocarina N64', 'Zelda ocarina of time nintendo 64'],
  ['God of War PS4', 'God Of War ps4 très bon état'], ['GTA V PS4', 'Gta 5 ps4'], ['GTX 1080', 'Carte graphique MSI GTX 1080 8 Go'], ['RTX 3060', 'Asus TUF Gaming RTX 3060 12 Go'], ['RTX 3060', 'rtx3060 gigabyte eagle'],
  ['PC portable RTX 3060', 'Portable Asus TUF RTX 3060'], ['Lot 3 jeux PS4', 'Lot de 3 jeux PS4'], ['Game Boy Color', 'GAMEBOY COLOR violette'], ['Pull Lacoste', 'Pull Lacoste bleu marine'], ['iPhone 11', 'iPhone 11 64 Go noir'],
  ['PS4', 'PS4 fat 500go TRÈS bon état avec sa boîte'], ['RTX 3060', 'RTX3060 Zotac Twin Edge'], ['Manette PS4', 'Sony PS4 DualShock 4 noire'], ['Zelda Switch', 'cartouche zelda nintendo switch sous blister'],
];
const OTHER = [
  ['Manette PS5', 'Console PS5 avec manette'], ['Manette PS5', 'Console PS5 + 2 manettes'], ['Manette PS4', 'PS4 500 Go avec 2 manettes et câbles'], ['Manette PS4', 'PS4 slim 2 manettes'], ['Manette PS4', '2 manettes PS4'],
  ['Console PS4', 'Jeux PS4'], ['Console PS4', 'Jeu PS4 course'], ['Console PS4', 'Jeux PS4 en lot'], ['Console PS4', 'Jeux PS4 aventure'], ['PS4', 'PS4 jeu FIFA 21'], ['PS4', 'PS4 + 10 jeux'], ['PS4', 'Housse console PS4'],
  ['Zelda Switch', 'Nintendo Switch avec Zelda'], ['Zelda Switch', 'Console Switch OLED + Zelda'], ['Zelda Switch', 'Zelda + Mario Kart Switch'], ['Mario Kart 8 Switch', 'Nintendo Switch + Mario Kart 8'], ['Zelda Switch', 'Amiibo Zelda Switch'],
  ['Mario Kart Wii', 'Mario Party Wii'], ['Mario Kart Wii', 'Console Wii avec Mario Kart'], ['Mario Kart Wii', 'Volant Mario Kart Wii'], ['Pokémon Rouge', 'Pokémon Bleu'], ['Pokémon Rouge Game Boy', 'Pokémon Bleu Game Boy'],
  ['Pokémon Diamant DS', 'Pokémon Platine DS'], ['Zelda Ocarina N64', 'Zelda Majora N64'], ['God of War PS4', 'Shadow of War PS4'], ['GTX 1080', 'Webcam Logitech 1080p'], ['1080', 'Webcam 1080p'], ['GTX 1080', 'Moniteur Samsung 1080p'],
  ['RTX 3060', 'Portable Asus RTX 3060'], ['RTX 3060', 'Lenovo Legion RTX 3060'], ['RTX 3060', 'RTX 3060 Ryzen 5 16 Go ram'], ['RTX 3060', 'Tour gamer i5 RTX 3060'], ['RX 580', 'Ryzen 580'], ['PC RTX 3060', 'PC portable RTX 3060'],
  ['Dualsense', 'Dualshock 4'], ['Dualsense', 'Dualsense Edge'], ['PS5', 'PS5 édition digitale'], ['Game Boy Color', 'Game Boy Advance'], ['Lot 3 jeux PS4', 'Lot de 10 jeux PS4'], ['Lot 3 jeux PS4', 'Jeu PS4'], ['Jeu PS4', 'Jeu PS4 FIFA'], ['Final Fantasy VII PS4', 'Final Fantasy XV PS4'], ['Zelda Switch', 'Zelda livre collector'],
  ['Manette PS4', 'PS4 slim manette'], ['Joycon Switch', 'Nintendo Switch joycon bleu et rouge'], ['iPhone 12', 'Vitre iPhone 12'], ['Pokémon Rouge', 'Carte Pokémon rouge'], ['Pokémon Rouge', 'Pokémon Rouge Feu'], ['Pokémon Rouge', 'Pokemon rouge et bleu'],
  ['Call of Duty PS4', 'Call of Duty Black Ops 3 PS4'], ['3060', 'Portable gamer 3060'], ['RTX 3060', 'Asus ROG Strix 15 RTX 3060'], ['RTX 3060', 'RTX 3060 16 Go 512 Go'], ['Zelda Switch', 'Nintendo Switch édition Zelda'],
];
test('rapprochement : titres réalistes, bons cas gardés et faux cas écartés', () => {
  const wrong = [];
  for (const [a, b] of SAME) if (m(a, b) !== 'yes') wrong.push(`manqué : ${a} / ${b} (${m(a, b)})`);
  for (const [a, b] of OTHER) if (m(a, b) === 'yes') wrong.push(`à tort : ${a} / ${b}`);
  assert.deepEqual(wrong, []);
});
test('médiane : les jeux ne comptent plus dans « Console PS4 »', () => {
  const list = [['Console PS4', 120], ['Jeux PS4', 8], ['Jeux PS4 en lot', 25], ['Jeux PS4 aventure', 10], ['Jeu PS4 course', 9]].map(([title, price], i) => ({ id: String(i), title, price, status: 'online' }));
  const e = S.evidence('Console PS4', S.prepare([], list)).items;
  assert.deepEqual([e.count, e.median, e.near], [1, 12000, 4]);
});

const sale = (id, title, o = {}) => ({ id, title, soldAt: '2026-11-20', listedAt: '2026-11-10', saleAmount: 30, receivedAmount: 30, financialStatus: 'received', purchaseCost: 10, actualFees: 0, quantity: 1, ...o });
test('tes données : médiane des montants réels, délais et bénéfices seulement s’ils sont connus', () => {
  const sales = [
    sale('a', 'Manette PS4 noire'), sale('b', 'Manette PS4 bleue', { receivedAmount: 20, listedAt: null, purchaseCost: null }), sale('c', 'Manettes PS4', { receivedAmount: 50, quantity: 2, listedAt: '2026-11-16' }),
    sale('d', 'Manette PS5', { receivedAmount: 60 }), sale('e', 'Manette PS4 rouge', { financialStatus: 'pending', receivedAmount: null, saleAmount: 99 }),
    sale('f', 'Manette PS4', { lifecycle: { status: 'annulation' } }), sale('g', 'Manette PS4', { lifecycle: { status: 'remboursement_effectue', refundedAmount: 30 } }), { id: '', title: 'Manette PS4' }, null,
  ];
  const items = [{ id: '1', title: 'Manette PS4 blanche', price: 28, status: 'online' }, { id: '2', title: 'Manette PS4', price: 5, status: 'sold' }, { id: '3', title: 'Manette PS4', price: null, status: 'reserved' }, null];
  const e = S.evidence('manette ps4', S.prepare(sales, items));
  assert.deepEqual(e.sales.cases.map((x) => x.sale.id).sort(), ['a', 'b', 'c', 'e']);
  assert.deepEqual([e.sales.count, e.sales.median, e.sales.min, e.sales.max], [3, 2500, 2000, 3000]); // 30, 20 et 50 / 2 : la vente non versée ne compte pas
  assert.deepEqual([e.sales.daysCount, e.sales.medianDays], [3, 10]);
  assert.deepEqual([e.sales.profitCount, e.sales.medianProfit], [2, 2000]);
  assert.equal(e.sales.near, 1); // la PS5
  assert.deepEqual([e.items.cases.length, e.items.count, e.items.median], [2, 1, 2800]);
  const none = S.evidence('Dreamcast', S.prepare(sales, items));
  assert.deepEqual([none.sales.count, none.sales.median, none.items.median, none.vague], [0, null, null, true]);
  assert.equal(S.evidence('le', S.prepare(null, undefined)), null);
  assert.equal(S.evidence('ps4', S.prepare({}, 'x')).sales.count, 0);
});

test('tes données : 800 annonces et 800 ventes, recherche rapide', () => {
  const p = S.prepare(Array.from({ length: 800 }, (_, i) => sale('s' + i, 'Jeu numéro ' + i + ' PS4')), Array.from({ length: 800 }, (_, i) => ({ id: String(i), title: 'Manette PS4 modèle ' + i, price: 10, status: 'online' })));
  const t = performance.now(); S.evidence('manette ps4', p);
  assert.ok(performance.now() - t < 100);
});

test('lien : http et https seulement', () => {
  assert.equal(S.cleanLink('https://www.leboncoin.fr/ad/x/1'), 'https://www.leboncoin.fr/ad/x/1');
  assert.equal(S.cleanLink('leboncoin.fr/ad/x/1'), 'https://leboncoin.fr/ad/x/1');
  assert.equal(S.cleanLink(''), '');
  for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ftp://a.fr', 'https://', 'https://moi:mdp@a.fr', 'bonjour', 'java\nscript:alert(1)']) assert.equal(S.cleanLink(bad), null, bad);
});

const find = (id, o = {}) => ({ id, name: 'Article ' + id, ask: 20, resale: 50, shipping: null, repair: null, fees: null, quantity: 1, status: 'pending', paid: null, url: '', note: '', at: 1, updatedAt: 1, ...o });
test('trouvailles : tri par bénéfice, filtre, objectif actuel, prix réellement payé', () => {
  const state = { settings: { minProfit: 10 }, finds: [find('a'), find('b', { ask: 5 }), find('c', { resale: null }), find('d', { status: 'bought', ask: 40, paid: 12 }), find('e', { status: 'bought', paid: null })] };
  assert.deepEqual(S.rows(state).map((r) => r.find.id), ['b', 'd', 'a', 'c', 'e']);
  assert.equal(S.rows(state, { status: 'bought' })[0].result.profit, 3800); // 50 − 12 payés, pas 40 demandés
  assert.equal(S.rows(state, { status: 'bought' })[1].result.profit, null); // prix payé inconnu : reste inconnu
  assert.equal(S.rows(state).find((r) => r.find.id === 'a').verdict.kind, 'good');
  assert.equal(S.rows({ ...state, settings: { minProfit: 35 } }).find((r) => r.find.id === 'a').verdict.kind, 'negotiate');
});

test('trouvailles : ajouter, modifier, supprimer', () => {
  let st = S.addFind(undefined, find('a', { name: '  PS4  ' }));
  assert.equal(st.finds[0].name, 'PS4');
  assert.throws(() => S.addFind(st, find('b', { name: ' ' })), /nom/);
  assert.throws(() => S.patchFind(st, 'a', { status: 'bought' }, 5), /réellement payé/);
  st = S.patchFind(st, 'a', { status: 'bought', paid: 18 }, 5);
  assert.deepEqual([st.finds[0].status, st.finds[0].paid, st.finds[0].ask, st.finds[0].at, st.finds[0].updatedAt], ['bought', 18, 20, 1, 5]);
  assert.throws(() => S.patchFind(st, 'zz', { note: 'x' }, 6), /supprimée/);
  assert.equal(S.removeFind(st, 'a').finds.length, 0);
  const full = { finds: Array.from({ length: S.MAX_FINDS }, (_, i) => find('f' + i)) };
  assert.throws(() => S.addFind(full, find('new')), /pleine/);
});

test('sauvegarde : vp_sourcing compris, nettoyage strict', () => {
  const dirty = { settings: { minProfit: 10, minRoi: 'x', pirate: 1 }, autre: 1, finds: [find('a', { pirate: '<b>', url: 'javascript:alert(1)', ask: -5, shipping: '3', quantity: 1.5, note: 'n'.repeat(2000) }), find('a'), find('b', { status: 'constructor' }), find('../x'), find('c', { name: '' }), null, 'x'] };
  const c = S.clean(dirty);
  assert.equal(c.skipped, 6);
  assert.deepEqual(c.value.settings, { minProfit: 10, minRoi: null });
  assert.deepEqual(c.value.finds, [find('a', { ask: null, note: 'n'.repeat(1000) })]);
  assert.deepEqual(S.clean(c.value).value, c.value);
  assert.equal(S.clean([]).invalid, true);
  assert.equal(S.clean(undefined).invalid, false);
  const good = { settings: { minProfit: 10, minRoi: 50 }, finds: [find('a', { status: 'bought', paid: 12.5, url: 'https://a.fr/1' })] };
  const back = B.parseFullBackup(B.createFullBackup({ vp_sourcing: good }));
  assert.deepEqual(back.data.vp_sourcing, good);
  assert.throws(() => B.parseFullBackup(JSON.stringify({ app: 'veloria-vinted', kind: 'full', schemaVersion: 1, data: { vp_sourcing: [] } })), /Avant d’acheter/);
});

test('panel : bloc en haut de l’onglet Prix, scripts dans le bon ordre, aucune requête', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const html = read('panel.html'), at = (t) => { const i = html.indexOf(t); assert.ok(i > 0, t); return i; };
  assert.ok(at('data-pane="pricing"') < at('id="sourcing-app"') && at('id="sourcing-app"') < at('id="pricing-assistant"'));
  assert.ok(at('src="sales-lib.js"') < at('src="sourcing-lib.js"') && at('src="sourcing-lib.js"') < at('src="sourcing-ui.js"') && at('src="sourcing-lib.js"') < at('src="backup-lib.js"') && at('src="sourcing-ui.js"') < at('src="nav-ui.js"'));
  for (const f of ['sourcing-lib.js', 'sourcing-ui.js']) assert.ok(!/fetch\(|XMLHttpRequest|sendMessage|onclick=/.test(read(f)), f);
  const css = read('sourcing.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(css.split('{').length, css.split('}').length);
  assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(|body\.dark/i.test(css));
});
