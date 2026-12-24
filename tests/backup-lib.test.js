const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../backup-lib.js');

const stored = {
  vp_purchase_costs: { 1001: 8.5, 1002: '3,20' },
  vp_stock_records: { 1001: { sku: 'VL-1001', quantity: 2, location: 'A1' } },
  vp_stock_moves: [{ id: 'move-1', itemId: '1001', type: 'purchase', direction: 'in', quantity: 2, at: '2026-11-01T10:00:00.000Z', reason: 'Achat', quantityBefore: 0, quantityAfter: 2 }],
  vp_sales: [{ id: 'sale-1', itemId: '1001', soldAt: '2026-11-01', receivedAmount: 12, purchaseCost: 8.5, platformFees: 0, shippingCost: 0, financialStatus: 'received', saleAmount: 13, paidAt: '2026-11-02', actualFees: 0.5, paymentMethod: 'Virement', paymentReference: 'REF-001', privateNotes: 'Note privée' }],
  vp_sales_goals: { salesCount: 4, revenue: 100, profit: null },
  vp_pricing_settings: { cost: '8,5', marginPercent: '30' },
  vp_pricing_history: [{ at: '2026-12-01T10:00:00Z', itemId: '1001', title: 'Article 1', cost: 8.5, recommendedPrice: 15, minimumPrice: 9, potentialProfit: 4, marginPercent: 30, discountPercent: 0 }],
  vp_ui: { theme: 'dark', view: 'list', staleDays: 14, manage: true, dashboardWidgets: { month: false, todo: true } },
  vp_reminder_settings: { enabled: true, time: '09:30' },
  vp_listing_tags: { 1001: 'to-photo', 1002: 'priority' },
  vp_seen: { 1001: 1700000000000 },
  vp_snaps: [{ at: 1700000000000, day: 1, views: { 1001: 3 }, favourites: { 1001: 1 }, totals: { online: 1 } }],
  vp_cache: { items: [{ id: 1001, title: 'secret de la penderie' }] },
  vr_session: { token: 'ne-doit-jamais-sortir' },
};

test('aller-retour : export puis import redonne les mêmes données', () => {
  const text = B.createFullBackup(stored, { exportedAt: '2026-12-17T00:00:00Z', extensionVersion: '1.2.0' });
  const parsed = B.parseFullBackup(text);
  assert.deepEqual(parsed.data.vp_purchase_costs, { 1001: 8.5, 1002: 3.2 });
  assert.deepEqual(parsed.data.vp_stock_records, stored.vp_stock_records);
  assert.deepEqual(parsed.data.vp_stock_moves, stored.vp_stock_moves);
  assert.equal(parsed.data.vp_sales.length, 1);
  assert.equal(parsed.data.vp_sales[0].receivedAmount, 12);
  assert.equal(parsed.data.vp_sales[0].financialStatus, 'received');
  assert.equal(parsed.data.vp_sales[0].saleAmount, 13);
  assert.equal(parsed.data.vp_sales[0].paidAt, '2026-11-02');
  assert.equal(parsed.data.vp_sales[0].actualFees, 0.5);
  assert.equal(parsed.data.vp_sales[0].paymentReference, 'REF-001');
  assert.equal(parsed.data.vp_sales[0].privateNotes, 'Note privée');
  assert.deepEqual(parsed.data.vp_sales_goals, stored.vp_sales_goals);
  assert.deepEqual(parsed.data.vp_ui, stored.vp_ui);
  assert.deepEqual(parsed.data.vp_reminder_settings, stored.vp_reminder_settings);
  assert.deepEqual(parsed.data.vp_listing_tags, stored.vp_listing_tags);
  assert.equal(parsed.sections.length, 12);
  assert.equal(parsed.exportedAt, '2026-12-17T00:00:00Z');
});

test('le cache Vinted et les données de republication ne sont jamais exportés', () => {
  const text = B.createFullBackup(stored);
  assert.ok(!text.includes('vp_cache') && !text.includes('secret de la penderie'));
  assert.ok(!text.includes('vr_session') && !text.includes('ne-doit-jamais-sortir'));
});

test('une section absente de l’appareil n’est pas inventée dans la sauvegarde', () => {
  const parsed = B.parseFullBackup(B.createFullBackup({ vp_sales: stored.vp_sales }));
  assert.deepEqual(Object.keys(parsed.data), ['vp_sales']);
});

test('les ancienne sauvegardes « prix d’achat » (PR #2) sont acceptées', () => {
  const legacy = JSON.stringify({ app: 'veloria-vinted', schemaVersion: 1, exportedAt: '2026-12-01T00:00:00Z', costs: { 42: 5 } });
  const parsed = B.parseFullBackup(legacy);
  assert.deepEqual(parsed.data, { vp_purchase_costs: { 42: 5 } });
});

test('fichiers refusés : JSON cassé, autre application, version plus récente, section illisible', () => {
  assert.throws(() => B.parseFullBackup('{pas du json'), /JSON valide/);
  assert.throws(() => B.parseFullBackup(JSON.stringify({ app: 'autre', kind: 'full', schemaVersion: 1, data: {} })), /pas une sauvegarde Veloria/);
  assert.throws(() => B.parseFullBackup(JSON.stringify({ app: 'veloria-vinted', kind: 'full', schemaVersion: 2, data: {} })), /plus récente/);
  assert.throws(() => B.parseFullBackup(JSON.stringify({ app: 'veloria-vinted', kind: 'full', schemaVersion: 1, data: { vp_sales: 'oups' } })), /Ventes/);
  assert.throws(() => B.parseFullBackup(JSON.stringify({ app: 'veloria-vinted', kind: 'full', schemaVersion: 1, data: {} })), /aucune donnée/);
});

test('entrées invalides ignorées et comptées, clés dangereuses refusées', () => {
  const text = '{"app":"veloria-vinted","kind":"full","schemaVersion":1,"data":{"vp_purchase_costs":{"1":"-3","2":"4","__proto__":"1","a b":"2"},' +
    '"vp_sales":[{"id":"ok","soldAt":"2026-01-01","receivedAmount":1},{"id":"bad","soldAt":"2026-02-30","receivedAmount":1}],"vp_ui":{"theme":"rose","view":"grid"}}}';
  const parsed = B.parseFullBackup(text);
  assert.deepEqual(parsed.data.vp_purchase_costs, { 2: 4 });
  assert.equal(Object.getPrototypeOf(parsed.data.vp_purchase_costs), Object.prototype);
  assert.equal(parsed.sections.find((s) => s.key === 'vp_purchase_costs').skipped, 3);
  // Une vente illisible n'est pas ignorée : elle revient telle quelle, et l'aperçu le dit.
  assert.deepEqual(parsed.data.vp_sales[1], { id: 'bad', soldAt: '2026-02-30', receivedAmount: 1 });
  assert.deepEqual([parsed.sections.find((s) => s.key === 'vp_sales').skipped, parsed.sections.find((s) => s.key === 'vp_sales').kept], [0, 1]);
  assert.deepEqual(parsed.data.vp_ui, { view: 'grid' });
});

test('clés inconnues de la sauvegarde ignorées et signalées', () => {
  const parsed = B.parseFullBackup(JSON.stringify({ app: 'veloria-vinted', kind: 'full', schemaVersion: 1, data: { vp_sales: [], vr_queue: { x: 1 } } }));
  assert.deepEqual(parsed.ignored, ['vr_queue']);
  assert.equal(parsed.data.vr_queue, undefined);
});

test('aperçu : nombre avant / après et sections identiques repérées', () => {
  const incoming = { vp_purchase_costs: { 1001: 8.5 }, vp_sales: [] };
  const rows = B.compare({ vp_purchase_costs: { 1001: 8.5 }, vp_sales: [{ id: 'x' }] }, incoming);
  assert.deepEqual(rows.map((r) => [r.key, r.currentCount, r.incomingCount, r.changed]), [
    ['vp_purchase_costs', 1, 1, false],
    ['vp_sales', 1, 0, true],
  ]);
});

test('point de restauration : garde les valeurs remplacées, null pour une section absente', () => {
  const point = B.restorePoint({ vp_sales: [{ id: 'x' }] }, ['vp_sales', 'vp_stock_records', 'vr_queue'], '2026-12-17T00:00:00Z');
  assert.deepEqual(point, { at: '2026-12-17T00:00:00Z', data: { vp_sales: [{ id: 'x' }], vp_stock_records: null } });
});

test('historique de prix limité à 50 et vues limitées à 60 jours', () => {
  const many = Array.from({ length: 80 }, (_, i) => ({ at: String(i), title: 'x', cost: 1 }));
  const snaps = Array.from({ length: 90 }, (_, i) => ({ at: i, views: {}, favourites: {}, totals: {} }));
  const parsed = B.parseFullBackup(B.createFullBackup({ vp_pricing_history: many, vp_snaps: snaps }));
  assert.equal(parsed.data.vp_pricing_history.length, 50);
  assert.equal(parsed.data.vp_snaps.length, 60);
  assert.equal(parsed.data.vp_snaps[0].at, 30);
});

test('préférences du tableau de bord sauvegardées et valeurs invalides écartées', () => {
  const parsed = B.parseFullBackup(B.createFullBackup({ vp_ui: { dashboardWidgets: { month: false, todo: true } } }));
  assert.deepEqual(parsed.data.vp_ui.dashboardWidgets, { month: false, todo: true });
  const invalid = B.parseFullBackup(JSON.stringify({ app: 'veloria-vinted', kind: 'full', schemaVersion: 1, data: { vp_ui: { dashboardWidgets: { month: 'non', unknown: true } } } }));
  assert.equal(invalid.data.vp_ui.dashboardWidgets, undefined);
});

test('réglages des rappels sauvegardés et heures invalides normalisées', () => {
  const parsed = B.parseFullBackup(B.createFullBackup({ vp_reminder_settings: { enabled: true, time: '07:45' } }));
  assert.deepEqual(parsed.data.vp_reminder_settings, { enabled: true, time: '07:45' });
  const invalid = B.parseFullBackup(JSON.stringify({
    app: 'veloria-vinted', kind: 'full', schemaVersion: 1,
    data: { vp_reminder_settings: { enabled: 'yes', time: '29:99' }, vp_sales: [] },
  }));
  assert.deepEqual(invalid.data.vp_reminder_settings, { enabled: false, time: '18:00' });
  assert.equal(invalid.sections.find((s) => s.key === 'vp_reminder_settings').skipped, 2);
});


test('sauvegarde : les étiquettes inconnues et identifiants dangereux sont écartés', () => {
  const parsed = B.parseFullBackup(JSON.stringify({
    app: 'veloria-vinted', kind: 'full', schemaVersion: 1,
    data: { vp_listing_tags: { 1001: 'to-check', 1002: 'unknown', 'id invalide': 'bundle' }, vp_sales: [] },
  }));
  assert.deepEqual(parsed.data.vp_listing_tags, { 1001: 'to-check' });
  assert.equal(parsed.sections.find((s) => s.key === 'vp_listing_tags').skipped, 2);
});

test('sauvegarde complète : fiches CRM et liens vers les ventes sont conservés',()=>{
 const crm=require('../customer-crm-lib.js');
 const customer=crm.createCustomer({displayName:'pseudo_crm',notes:'Note privée'},'buyer-1','2026-12-01T10:00:00.000Z');
 const source={...stored,vp_customer_crm:{schemaVersion:1,customers:[customer],saleLinks:{'sale-1':'buyer-1'},interactions:[{id:'interaction-1',customerId:'buyer-1',saleId:'sale-1',at:'2026-12-02T10:00:00.000Z',type:'note',note:'Suivi manuel'}]}};
 const parsed=B.parseFullBackup(B.createFullBackup(source));
 assert.equal(parsed.data.vp_customer_crm.customers[0].displayName,'pseudo_crm');
 assert.equal(parsed.data.vp_customer_crm.saleLinks['sale-1'],'buyer-1');
 assert.equal(parsed.data.vp_customer_crm.interactions[0].note,'Suivi manuel');
});
test('ancienne sauvegarde sans CRM reste valide et ne crée pas de fiche acheteur',()=>{
 const parsed=B.parseFullBackup(B.createFullBackup({vp_sales:stored.vp_sales}));
 assert.equal(parsed.data.vp_customer_crm,undefined);
});

// ---------------------------------------------------------------- entrées illisibles
const Sales=require('../sales-lib.js');
const full=(data)=>JSON.stringify({app:'veloria-vinted',kind:'full',schemaVersion:1,data});
const section=(p,key)=>p.sections.find((s)=>s.key===key);
const badSale={id:'b',title:'Versée trop tôt',soldAt:'2026-12-10',paidAt:'2026-12-01',receivedAmount:50,inconnu:{a:[1]}};
const noId={soldAt:'2026-12-10',receivedAmount:7};

test('ventes illisibles : aller-retour à l’identique, comptées, puis gardées par la première écriture',()=>{
 const stock={vp_sales:[stored.vp_sales[0],badSale,noId]};
 const p=B.parseFullBackup(B.createFullBackup(stock));
 assert.deepEqual(p.data.vp_sales.slice(1),[badSale,noId]);
 assert.deepEqual([section(p,'vp_sales').count,section(p,'vp_sales').kept,section(p,'vp_sales').skipped],[3,2,0]);
 assert.deepEqual(B.parseFullBackup(B.createFullBackup(p.data)).data.vp_sales,p.data.vp_sales);
 assert.deepEqual(Sales.withUnreadable(Sales.normalizeCollection(p.data.vp_sales),p.data.vp_sales).slice(1),[badSale,noId]);
 assert.deepEqual(B.exportNotes(stock).kept.map((n)=>[n.label,n.kept]),[['Ventes enregistrées',2]]);
 assert.deepEqual(B.exportNotes({vp_sales:[stored.vp_sales[0]]}),{kept:[],lost:[]});
});

test('fichier importé : entrée illisible trop grosse, trop profonde ou à clé dangereuse refusée et comptée',()=>{
 const deep=(n)=>'{"a":'.repeat(n)+'1'+'}'.repeat(n);
 const rows=['{"id":"p","soldAt":"x","__proto__":{"pollue":1}}','{"id":"c","soldAt":"x","n":{"constructor":1}}','{"id":"q","soldAt":"x","n":[{"prototype":1}]}',
  '{"id":"d","soldAt":"x","n":'+deep(20)+'}','{"id":"t","title":'+'['.repeat(100000)+']'.repeat(100000)+'}','{"id":"g","soldAt":"x","n":"'+'a'.repeat(300000)+'"}','{"id":"ok","soldAt":"x","n":'+deep(5)+'}','null','"texte"'];
 const p=B.parseFullBackup('{"app":"veloria-vinted","kind":"full","schemaVersion":1,"data":{"vp_sales":['+rows.join(',')+']}}');
 assert.deepEqual(p.data.vp_sales.map((s)=>s.id),['ok']);
 assert.deepEqual([section(p,'vp_sales').kept,section(p,'vp_sales').skipped],[1,8]);
 assert.equal({}.pollue,undefined);
 const many=B.parseFullBackup(full({vp_sales:Array.from({length:1200},(_,i)=>({id:'x'+i}))}));
 assert.deepEqual([section(many,'vp_sales').kept,section(many,'vp_sales').skipped],[1000,200]);
 for(const v of [undefined,()=>1,NaN,10n])assert.equal(B.safeRaw({v}),false);
});

test('clé entière illisible : jamais exportée vide sans le dire',()=>{
 const text=B.createFullBackup({vp_sales:'v2',vp_offers:'v2',vp_seen:{}});
 assert.deepEqual(Object.keys(B.parseFullBackup(text).data),['vp_seen']); // le reste du fichier reste importable
 assert.deepEqual(B.exportNotes({vp_sales:'v2',vp_offers:'v2',vp_seen:{}}).lost.map((n)=>[n.label,n.invalid]),[['Ventes enregistrées',true],['Journal des offres',true]]);
});
