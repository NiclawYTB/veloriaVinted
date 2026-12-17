const test=require('node:test'),assert=require('node:assert/strict'),S=require('../sales-lib.js');
const base={id:'sale-1',itemId:'123',sku:'VL-123',title:'Veste',soldAt:'2026-12-15',listedPrice:'30',receivedAmount:'25',purchaseCost:'10',discount:'5',platformFees:'1,5',shippingCost:'2'};
test('bénéfice, marge et ROI utilisent le montant encaissé',()=>assert.deepEqual(S.calculate(base),{revenue:25,itemCost:10,feesTotal:3.5,profit:11.5,marginPercent:46,roiPercent:115,complete:true}));
test('prix affiché et réduction ne remplacent pas le montant encaissé',()=>assert.equal(S.calculate(base).revenue,25));
test('frais manquants rendent bénéfice et frais inconnus',()=>{const c=S.calculate({...base,platformFees:''});assert.equal(c.feesTotal,null);assert.equal(c.profit,null)});
test('coût manquant rend le bénéfice inconnu',()=>assert.equal(S.calculate({...base,purchaseCost:''}).profit,null));
test('vente sans SKU ni identifiant est acceptée',()=>{const s=S.normalizeSale({...base,id:'s2',sku:'',itemId:null});assert.equal(s.sku,'');assert.equal(s.itemId,null)});
test('valeurs négatives et dates impossibles sont refusées',()=>{assert.throws(()=>S.normalizeSale({...base,receivedAmount:'-1'}));assert.throws(()=>S.normalizeSale({...base,soldAt:'2026-02-30'}))});
test('division par zéro ne produit pas de marge ou ROI infini',()=>{const c=S.calculate({...base,receivedAmount:0,purchaseCost:0,platformFees:0,shippingCost:0});assert.equal(c.profit,0);assert.equal(c.marginPercent,null);assert.equal(c.roiPercent,null)});
test('doublon probable détecté sans bloquer une vente distincte',()=>{assert.ok(S.findDuplicate([S.normalizeSale(base)],{...base,id:'s2'}));assert.equal(S.findDuplicate([S.normalizeSale(base)],{...base,id:'s3',receivedAmount:24}),null)});
test('persistance/restauration JSON valide et déduplique les identifiants',()=>{const restored=S.normalizeCollection(JSON.parse(JSON.stringify([base,base,{...base,id:'bad',soldAt:'bad'}])));assert.equal(restored.length,1)});
test('synthèse distingue recettes et bénéfices connus',()=>assert.deepEqual(S.summarize([base,{...base,id:'s2',itemId:null,purchaseCost:''}]),{salesCount:2,revenue:50,knownProfit:11.5,completeCount:1,incompleteCount:1}));

const timed={...base,id:'timed-1',listedAt:'2026-12-01',soldAt:'2026-12-11',category:'Jeux vidéo'};
test('durée avant vente calculée en jours calendaires',()=>assert.equal(S.analyzeTimeToSale([timed]).averageDays,10));
test('analyse du délai : moyenne, médiane et extrêmes',()=>{const a=S.analyzeTimeToSale([timed,{...timed,id:'timed-2',listedAt:'2026-12-09'}]);assert.deepEqual([a.measuredCount,a.averageDays,a.medianDays,a.minDays,a.maxDays],[2,6,6,2,10])});
test('analyse du délai : regroupement par catégorie',()=>assert.deepEqual(S.analyzeTimeToSale([timed,{...timed,id:'timed-2',category:'Vêtements'}]).byCategory.map(x=>x.category),['Jeux vidéo','Vêtements']));
test('date de mise en ligne facultative pour les anciennes ventes',()=>{assert.equal(S.normalizeSale(base).listedAt,null);assert.equal(S.analyzeTimeToSale([base]).measuredCount,0);assert.equal(S.analyzeTimeToSale([base]).missingDateCount,1)});
test('date de mise en ligne invalide ou postérieure à la vente refusée',()=>{assert.throws(()=>S.normalizeSale({...timed,listedAt:'2026-02-30'}));assert.throws(()=>S.normalizeSale({...timed,listedAt:'2026-12-12'}))});
test('filtre de période appliqué à la date de vente',()=>{assert.equal(S.analyzeTimeToSale([timed],{from:'2026-12-12'}).measuredCount,0);assert.equal(S.analyzeTimeToSale([timed],{from:'2026-12-11'}).measuredCount,1)});
test('médiane correcte avec un nombre pair de valeurs',()=>assert.equal(S.analyzeTimeToSale([timed,{...timed,id:'timed-2',listedAt:'2026-12-09'}]).medianDays,6));

const goals={salesCount:4,revenue:100,profit:40};
test('objectifs mensuels : progression calculée sur les ventes encaissées',()=>{const p=S.monthlyProgress([base],goals,'2026-12');assert.deepEqual([p.salesCount,p.revenue,p.knownProfit,p.progress.salesCount,p.progress.revenue,p.progress.profit],[1,25,11.5,25,25,28.75])});
test('objectifs mensuels : ventes hors période exclues',()=>assert.equal(S.monthlyProgress([base],goals,'2026-11').salesCount,0));
test('objectifs mensuels : bénéfice incomplet exclu mais vente comptée',()=>{const p=S.monthlyProgress([{...base,id:'unknown',purchaseCost:''}],goals,'2026-12');assert.equal(p.salesCount,1);assert.equal(p.knownProfit,0);assert.equal(p.incompleteProfitCount,1)});
test('objectifs vides désactivent la progression',()=>{const p=S.monthlyProgress([base],{},'2026-12');assert.equal(p.progress.salesCount,null);assert.equal(p.progress.revenue,null)});
test('objectifs négatifs, nuls ou ventes non entières refusés',()=>{assert.throws(()=>S.normalizeGoals({revenue:-1}));assert.throws(()=>S.normalizeGoals({profit:0}));assert.throws(()=>S.normalizeGoals({salesCount:1.5}))});
test('mois invalide refusé',()=>assert.throws(()=>S.monthlyProgress([base],goals,'2026-13')));

test('export CSV : en-têtes et montants calculés',()=>{const csv=S.toCSV([base]);assert.match(csv,/Date/);assert.match(csv,/Encaissé \(€\)/);assert.match(csv,/"25"/);assert.match(csv,/"11\.5"/)});
test('export CSV : champs textuels échappés et protégés contre les formules',()=>{const csv=S.toCSV([{...base,title:'=HYPERLINK("https://example.com")',notes:'ligne; suivante'}]);assert.match(csv,/"'=HYPERLINK\(""https://example.com"")"/);assert.match(csv,/"ligne; suivante"/)});
test('export CSV : les données financières inconnues restent vides',()=>{const csv=S.toCSV([{...base,purchaseCost:'',platformFees:''}]);const cells=csv.split('\r\n')[1].split(';');assert.equal(cells[5],'"25"');assert.equal(cells[6],'');assert.equal(cells[7],'');assert.equal(cells[8],'"2"');assert.ok(cells.slice(9,13).every(x=>x===''));assert.equal(cells[13],'\"\"')});
test('export CSV : liste vide conserve uniquement les en-têtes',()=>assert.equal(S.toCSV([]).split('\r\n').length,1));
