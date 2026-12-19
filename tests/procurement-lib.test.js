const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../procurement-lib.js');
const S = require('../sales-lib.js');
const supplier = P.createSupplier({name:'Brocante',notes:'Bon état'},'supplier-1','2026-12-01T10:00:00.000Z');
const lot = P.createLot({supplierId:'supplier-1',date:'2026-12-02',totalCost:'40,50',itemIds:['1001','1002']},'lot-1','2026-12-02T10:00:00.000Z');
test('normalise fournisseurs, lots et associations sans perdre les champs valides',()=>{
 const d=P.normalizeData({suppliers:[supplier],lots:[lot],links:{1001:{supplierId:'supplier-1',lotId:'lot-1'}}});
 assert.equal(d.suppliers[0].name,'Brocante');assert.equal(d.lots[0].totalCost,40.5);assert.equal(d.links['1002'].lotId,'lot-1');
});
test('refuse un lot sans article et un rattachement à un autre fournisseur',()=>{
 assert.throws(()=>P.createLot({supplierId:'supplier-1',date:'2026-12-02',totalCost:5,itemIds:[]},'lot-2'));
 assert.throws(()=>P.assignItem({suppliers:[supplier],lots:[lot]},'1001','absent'));
});
test('attribue les bénéfices des ventes réelles au fournisseur lié à l’article',()=>{
 const d=P.normalizeData({suppliers:[supplier],lots:[lot],links:{1001:{supplierId:'supplier-1',lotId:'lot-1'}}});
 const sales=[{id:'s1',itemId:'1001',title:'Console',soldAt:'2026-12-10',financialStatus:'received',receivedAmount:70,actualFees:5,purchaseCost:20}];
 const stats=P.summarize(d,sales,S)[0];
 assert.equal(stats.spent,40.5);assert.equal(stats.profit,45);assert.equal(stats.roiPercent,111.11);
});
test('CSV échappe les formules et conserve les montants en colonnes numériques',()=>{
 const csv=P.toCsv({suppliers:[{...supplier,name:'=HYPERLINK("x")'}],lots:[lot]},[],S);
 assert.match(csv,/^\uFEFF/);assert.match(csv,/'=HYPERLINK/);
});

test('réutilise le coût d’achat existant quand la vente historique ne le contient pas',()=>{
 const d=P.normalizeData({suppliers:[supplier],lots:[lot],links:{1001:{supplierId:'supplier-1',lotId:'lot-1'}}});
 const sales=[{id:'s2',itemId:'1001',title:'Console',soldAt:'2026-12-10',financialStatus:'received',receivedAmount:70,actualFees:5}];
 const stats=P.summarize(d,sales,S,{'1001':20})[0];
 assert.equal(stats.profit,45);assert.equal(stats.roiPercent,111.11);
});
test('ne calcule pas un ROI global si une vente attribuée reste incomplète',()=>{
 const d=P.normalizeData({suppliers:[supplier],lots:[lot],links:{1001:{supplierId:'supplier-1',lotId:'lot-1'}}});
 const sales=[
  {id:'s3',itemId:'1001',title:'Console',soldAt:'2026-12-10',financialStatus:'received',receivedAmount:70,actualFees:5,purchaseCost:20},
  {id:'s4',itemId:'1001',title:'Console',soldAt:'2026-12-11',financialStatus:'received',receivedAmount:30,purchaseCost:10}
 ];
 const stats=P.summarize(d,sales,S)[0];
 assert.equal(stats.profit,45);assert.equal(stats.incompleteSales,1);assert.equal(stats.roiPercent,null);
});
