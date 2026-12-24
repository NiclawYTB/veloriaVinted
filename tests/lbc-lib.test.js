const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../lbc-lib.js');
const B = require('../backup-lib.js');
const D = require('../dashboard-lib.js');
const it = (id, o = {}) => ({ id: String(id), title: 'Article ' + id, brand: 'Marque', price: 20, status: 'online', thumb: 'https://images1.vinted.net/t.jpg', fullSize: {}, ...o });
const ad = (id, o = {}) => ({ [id]: { title: 'Article ' + id, price: 25, vintedPrice: 20, status: 'online', at: 1, updatedAt: 1, ...o } });
const one = (o) => L.overview(o)[0];

test('prix Leboncoin : marge et arrondi toujours vers le haut, prix inconnu laissé inconnu', () => {
  assert.equal(L.price(20, {}), 20);
  assert.equal(L.price(19.5, {}), 20);
  assert.equal(L.price(20, { markup: 10 }), 22);
  assert.equal(L.price(21, { markup: 10, rounding: 'five' }), 25);
  assert.equal(L.price(25, { rounding: 'five' }), 25);
  assert.equal(L.price(19.99, { rounding: 'none', markup: -10 }), 17.99);
  assert.equal(L.price(null, { markup: 10 }), null);
  assert.equal(L.money('12,50'), 12.5);
  assert.equal(L.money(''), null);
  assert.equal(L.money('abc'), null);
});

test('réglages : valeurs hors limites ramenées, inconnues remplacées', () => {
  assert.deepEqual(L.normalizeSettings({ markup: 999, rounding: 'x', photos: 0, hashtags: 'oui' }), { markup: 200, rounding: 'euro', photos: 1, hashtags: true, footer: '' });
  assert.deepEqual(L.normalizeSettings({ markup: '', photos: '' }), L.DEFAULTS);
});

test('description : hashtags retirés sans toucher aux numéros ni au C#, texte de fin ajouté', () => {
  assert.equal(L.describe('Jeu #1 en C#, propre #retro #jeux_vidéo\n\n\n\nEnvoi rapide', {}), 'Jeu #1 en C#, propre\n\nEnvoi rapide');
  assert.equal(L.describe('Pull #laine', { hashtags: false, footer: 'Main propre.' }), 'Pull #laine\n\nMain propre.');
  assert.equal(L.describe('', { footer: 'Main propre.' }), 'Main propre.');
});

test('kit : photos de l’annonce dans l’ordre, grande taille si connue, hôtes étrangers refusés, plafond', () => {
  const page = { description: 'Texte', photos: [{ id: 1, url: 'https://images1.vinted.net/a.webp' }, { id: 2, url: 'https://images1.vinted.net/b.webp' }, { id: 3, url: 'https://pirate.example/c.jpg' }] };
  const kit = L.buildKit(it(5, { fullSize: { 2: 'https://images1.vinted.net/B-full.jpg' } }), page, { markup: 10 });
  assert.deepEqual(kit.photos, ['https://images1.vinted.net/a.webp', 'https://images1.vinted.net/B-full.jpg']);
  assert.equal(kit.price, 22);
  assert.equal(L.buildKit(it(5), page, { photos: 1 }).photos.length, 1);
  assert.deepEqual(L.buildKit(it(5), null, {}).photos, ['https://images1.vinted.net/t.jpg']);
  assert.equal(L.cleanKit({ itemId: 'x', title: 'a' }), null);
  assert.equal(L.cleanKit({ itemId: '1', title: ' ' }), null);
});

test('à relire : mention de Vinted, champs vides', () => {
  assert.deepEqual(L.warnings({ title: 'a', description: 'b', price: 1, photos: ['u'] }), []);
  assert.equal(L.warnings({ title: 'a', description: 'Aussi sur VINTED', price: null, photos: [] }).length, 3);
});

test('lien : seulement une annonce leboncoin.fr, sans paramètres', () => {
  assert.equal(L.cleanUrl('www.leboncoin.fr/ad/consoles/2912345678?utm=x#a'), 'https://www.leboncoin.fr/ad/consoles/2912345678');
  assert.equal(L.cleanUrl(''), '');
  for (const bad of ['https://leboncoin.fr.pirate.com/ad/x/2912345678', 'javascript:alert(1)', 'https://www.leboncoin.fr/', 'n’importe quoi']) assert.equal(L.cleanUrl(bad), null, bad);
});

test('double vente : vendue sur Vinted ou sur Leboncoin, encore en ligne de l’autre côté', () => {
  assert.equal(one({ ads: ad(1), items: [it(1, { status: 'sold' })] }).action, 'double');
  assert.equal(one({ ads: ad(1, { status: 'sold' }), items: [it(1)] }).action, 'vinted');
  assert.equal(one({ ads: ad(1, { status: 'sold' }), items: [it(1, { status: 'sold' })] }).action, null);
  assert.equal(one({ ads: ad(1), items: [it(1, { status: 'reserved' })] }).action, 'reserved');
  assert.equal(one({ ads: ad(1), items: [it(1)] }).action, null);
  assert.equal(one({ ads: ad(1), items: [it(1, { price: 15 })] }).action, 'price');
  assert.equal(L.summary(L.overview({ ads: { ...ad(1), ...ad(2, { status: 'sold' }) }, items: [it(1, { status: 'sold' }), it(2)] })).urgent, 2);
});

test('absence : signalée seulement après une lecture Vinted complète', () => {
  assert.equal(one({ ads: ad(1), items: [it(2)] }).action, 'missing');
  assert.equal(one({ ads: ad(1), items: [it(2)], partial: true }).action, null);
  assert.equal(one({ ads: ad(1), items: [] }).action, null);
});

test('republication Vinted : l’annonce suivie passe au nouveau numéro, même après plusieurs fois', () => {
  const drafts = [{ oldId: '1', draftId: '2' }, { oldId: '2', draftId: '3' }];
  assert.equal(one({ ads: ad(1), items: [it(2), it(3)], drafts }).item.id, '3');
  // Annonces 1 et 2 supprimées après deux republications : pas de fausse alerte « introuvable ».
  assert.equal(one({ ads: ad(1), items: [it(3), it(9)], drafts }).item.id, '3');
  // Une boucle dans l'historique ne bloque rien.
  assert.equal(L.currentItem('1', new Map([['1', it(1)], ['2', it(2)]]), [{ oldId: '1', draftId: '2' }, { oldId: '2', draftId: '1' }]).id, '2');
  // Tant que la nouvelle est un brouillon, l’ancienne reste la référence.
  assert.equal(one({ ads: ad(1), items: [it(1), it(2, { status: 'draft' })], drafts }).item.id, '1');
});

test('l’ancienne annonce se vend alors que la nouvelle est en ligne : double vente signalée', () => {
  const drafts = [{ oldId: '1', draftId: '2' }];
  assert.equal(one({ ads: ad(1), items: [it(1, { status: 'sold' }), it(2)], drafts }).action, 'double');
  assert.equal(one({ ads: ad(1), items: [it(1, { status: 'reserved' }), it(2)], drafts }).action, 'reserved');
  assert.equal(one({ ads: ad(1, { status: 'sold' }), items: [it(1, { status: 'sold' }), it(2)], drafts }).action, 'vinted');
  // Deux brouillons issus de la même annonce, le dernier jeté.
  assert.equal(one({ ads: ad(1), items: [it(2)], drafts: [...drafts, { oldId: '1', draftId: '9' }] }).item.id, '2');
});

test('suivi déplacé sous le nouveau numéro, seulement quand c’est sûr', () => {
  const drafts = [{ oldId: '1', draftId: '2' }];
  const moved = L.migrate({ ads: ad(1), items: [it(2)], drafts });
  assert.deepEqual([Object.keys(moved), moved[2].itemId, moved[2].price], [['2'], '2', 25]);
  assert.equal(L.migrate({ ads: ad(1), items: [it(1), it(2)], drafts }), null);
  assert.equal(L.migrate({ ads: ad(1), items: [it(2)], drafts, partial: true }), null);
  assert.equal(L.migrate({ ads: ad(1), items: [it(2, { status: 'draft' })], drafts }), null);
  assert.equal(L.migrate({ ads: ad(1), items: [it(3)], drafts }), null);
});

test('migration : une fiche en ligne n’est pas perdue au profit d’une préparation', () => {
  const moved = L.migrate({ ads: { ...ad(1), ...ad(2, { status: 'prepared', updatedAt: 9 }) }, items: [it(2)], drafts: [{ oldId: '1', draftId: '2' }] });
  assert.deepEqual([Object.keys(moved), moved[2].status], [['2'], 'online']);
});

test('prix tapés à la française et hashtags collés', () => {
  assert.deepEqual(['45 €', '1.200', '1 200,50', '12.5', '25.50', '1.200,50 €', '25€50', '25 50', '25€5', '-3', '1,2,3'].map(L.money), [45, 1200, 1200.5, 12.5, 25.5, 1200.5, 25.5, null, null, null, null]);
  assert.equal(L.describe('Manette #ps4#manette#sony', {}), 'Manette');
});

test('suivi : modification, oubli et entrées illisibles', () => {
  let ads = L.patchAd({}, '7', { title: 'T', price: 10, status: 'prepared' }, 100);
  ads = L.patchAd(ads, '7', { status: 'online' }, 200);
  assert.deepEqual([ads[7].at, ads[7].updatedAt, ads[7].price], [200, 200, 10]);
  assert.equal(L.patchAd(ads, '7', { price: 12 }, 300)[7].at, 200);
  assert.deepEqual(L.removeAd(ads, '7'), {});
  assert.equal(L.cleanAds({ 1: { status: 'pirate' }, abc: { status: 'online' }, 2: { status: 'online', url: 'javascript:1' } }).skipped, 2);
});

test('à déposer : seulement les annonces en ligne pas encore suivies, endormies d’abord', () => {
  const items = [it(1), it(2, { price: 50 }), it(3, { price: 5 }), it(4, { status: 'draft' })];
  const rows = L.overview({ ads: ad(1), items });
  assert.deepEqual(L.candidates({ rows, items, staleIds: ['3'] }).map((x) => x.id), ['3', '2']);
  assert.deepEqual(L.candidates({ rows, items, q: 'article 2' }).map((x) => x.id), ['2']);
});

test('sauvegarde complète et Accueil : suivi Leboncoin inclus', () => {
  const p = B.parseFullBackup(B.createFullBackup({ lbc_ads: ad(1), lbc_settings: { markup: 10 } }));
  assert.equal(p.data.lbc_ads[1].status, 'online');
  assert.equal(p.data.lbc_settings.markup, 10);
  assert.equal(D.todo({ crossSold: 1 }).find((r) => r.key === 'crossSold').go.tab, 'lbc');
});

test('page de dépôt : aucune requête réseau, aucun clic ni envoi à ta place', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lbc-deposit.js'), 'utf8');
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|\.submit\s*\(|requestSubmit|\.click\s*\(/.test(src));
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
  assert.ok(!m.host_permissions.some((h) => /leboncoin/.test(h)));
  assert.deepEqual(m.content_scripts.filter((c) => c.js.includes('lbc-deposit.js')).map((c) => c.matches), [['https://www.leboncoin.fr/deposer-une-annonce*']]);
});
