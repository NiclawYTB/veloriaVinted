const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('../customer-crm-lib.js');
const S=require('../sales-lib.js');
const sales=[
 {id:'sale-1',itemId:'101',title:'Console',soldAt:'2026-10-02',financialStatus:'received',receivedAmount:50,actualFees:5,purchaseCost:20},
 {id:'sale-2',itemId:'102',title:'Manette',soldAt:'2026-10-12',financialStatus:'received',receivedAmount:30,actualFees:2,purchaseCost:10},
 {id:'sale-3',itemId:'103',title:'Jeu',soldAt:'2026-11-03',financialStatus:'pending',saleAmount:15},
 {id:'sale-cancelled',itemId:'104',title:'Vente annulée',soldAt:'2026-11-05',financialStatus:'concluded',lifecycle:{status:'annulation'}}
];
const buyer=P.createCustomer({displayName:'acheteur_test',notes:'Client régulier'},'buyer-1','2026-10-01T10:00:00.000Z');
const state=P.normalizeState({customers:[buyer],saleLinks:{'sale-1':'buyer-1','sale-2':'buyer-1'}},sales);
test('normalise les fiches et conserve les associations valides',()=>{
 assert.equal(state.customers.length,1);assert.equal(state.saleLinks['sale-1'],'buyer-1');assert.equal(state.saleLinks['sale-2'],'buyer-1');
});
test('ignore les identifiants dangereux et les associations vers une vente inconnue',()=>{
 const d=P.normalizeState({customers:[buyer],saleLinks:{'__proto__':'buyer-1','sale-404':'buyer-1','sale-1':'constructor'}},sales);
 assert.deepEqual(d.saleLinks,{});
});
test('crée et modifie une fiche sans remplacer sa date de création',()=>{
 const created=P.createCustomer({displayName:'Pseudo'},'buyer-2','2026-01-01T00:00:00.000Z');
 const changed=P.updateCustomer(created,{displayName:'Pseudo modifié',notes:'Note'},'2026-02-01T00:00:00.000Z');
 assert.equal(changed.displayName,'Pseudo modifié');assert.equal(changed.createdAt,created.createdAt);assert.equal(changed.updatedAt,'2026-02-01T00:00:00.000Z');
 assert.throws(()=>P.createCustomer({displayName:' '},'buyer-3'));assert.throws(()=>P.createCustomer({displayName:'x'.repeat(81)},'buyer-4'));
});
test('associe et détache une vente sans modifier son enregistrement',()=>{
 const original=JSON.stringify(sales),linked=P.assignSale(state,'sale-3','buyer-1',sales);
 assert.equal(linked.saleLinks['sale-3'],'buyer-1');assert.equal(JSON.stringify(sales),original);
 const detached=P.assignSale(linked,'sale-3',null,sales);assert.equal(detached.saleLinks['sale-3'],undefined);
 assert.throws(()=>P.assignSale(state,'sale-404','buyer-1',sales));
 const second=P.createCustomer({displayName:'Autre'},'buyer-2');const twoBuyers=P.normalizeState({...state,customers:[...state.customers,second]},sales);assert.throws(()=>P.assignSale(twoBuyers,'sale-1','buyer-2',sales),/déjà associée/);
});
test('calcule ventes, chiffre encaissé, récurrence et fréquence à partir des ventes existantes',()=>{
 const summary=P.summarize(state,S,sales),profile=summary.profiles[0];
 assert.equal(summary.metrics.buyers,1);assert.equal(summary.metrics.recurringBuyers,1);assert.equal(summary.metrics.sales,2);
 assert.equal(summary.metrics.revenue,80);assert.equal(profile.firstSale,'2026-10-02');assert.equal(profile.lastSale,'2026-10-12');
 assert.equal(profile.averageIntervalDays,10);assert.equal(summary.metrics.averageIntervalDays,10);
 assert.equal(profile.recurring,true);
});
test('exclut les ventes annulées des statistiques et signale les encaissements inconnus',()=>{
 let d=P.assignSale(state,'sale-3','buyer-1',sales);d=P.assignSale(d,'sale-cancelled','buyer-1',sales);const summary=P.summarize(d,S,sales),p=summary.profiles[0];
 assert.equal(p.salesCount,3);assert.equal(p.unknownRevenueCount,1);assert.equal(p.revenue,80);
 assert.equal(p.transactions.some(x=>x.sale.id==='sale-cancelled'),true);
});
test('historique récurrent mensuel : deux achats du même acheteur dans le mois',()=>{
 const extra=[...sales,{id:'sale-4',itemId:'105',title:'Accessoire',soldAt:'2026-10-22',financialStatus:'received',receivedAmount:10,actualFees:0,purchaseCost:2}];
 const d=P.assignSale(state,'sale-4','buyer-1',extra);
 assert.deepEqual(P.summarize(d,S,extra).recurringHistory,[{month:'2026-10',count:1}]);
});
test('journalise des interactions manuelles et les rattache à une vente associée',()=>{
 const d=P.addInteraction(state,{customerId:'buyer-1',saleId:'sale-1',type:'follow_up',note:'Remerciement envoyé manuellement'},sales,'interaction-1','2026-10-03T12:00:00.000Z');
 assert.equal(d.interactions[0].saleId,'sale-1');assert.throws(()=>P.addInteraction(state,{customerId:'buyer-1',saleId:'sale-3',note:'Non lié'},sales,'interaction-2'));
 assert.throws(()=>P.addInteraction(state,{customerId:'buyer-1',note:' '},sales,'interaction-3'));
});
test('supprime une fiche et ses métadonnées CRM sans toucher aux ventes',()=>{
 const withNote=P.addInteraction(state,{customerId:'buyer-1',saleId:'sale-1',note:'Historique privé'},sales,'interaction-1');
 const removed=P.removeCustomer(withNote,'buyer-1',sales);
 assert.equal(removed.customers.length,0);assert.deepEqual(removed.saleLinks,{});assert.equal(removed.interactions.length,0);assert.equal(sales.length,4);
});
test('CSV UTF-8 neutralise les formules et contient fiches, ventes et interactions',()=>{
 const dangerous=P.createCustomer({displayName:'=HYPERLINK("x")',notes:'+SUM(1,1)'},'buyer-2');
 const d=P.normalizeState({customers:[dangerous],saleLinks:{'sale-1':'buyer-2'},interactions:[{id:'i-1',customerId:'buyer-2',saleId:'sale-1',at:'2026-10-03T10:00:00.000Z',type:'note',note:'@test'}]},sales);
 const csv=P.toCsv(d,S,sales);
 assert.ok(csv.startsWith('\uFEFF'));assert.ok(csv.includes("'=HYPERLINK"));assert.ok(csv.includes("'+SUM"));assert.ok(csv.includes("'@test"));assert.ok(csv.includes('Console'));
});
test('ancienne sauvegarde sans section CRM reste normalisable',()=>{
 const legacy=P.normalizeState(undefined,sales);
 assert.deepEqual(legacy,{schemaVersion:1,customers:[],saleLinks:{},interactions:[]});
});
