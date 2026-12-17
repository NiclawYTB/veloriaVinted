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

test('mois précédent gère le changement d’année',()=>assert.equal(S.shiftMonth('2027-01',-1),'2026-12'));
test('comparaison mensuelle calcule les écarts sur les données encaissées et bénéfices connus',()=>{const older={...base,id:'older',soldAt:'2026-11-15',receivedAmount:20,purchaseCost:8,platformFees:1,shippingCost:1};const c=S.monthlyComparison([base,older],'2026-12');assert.equal(c.previousMonth,'2026-11');assert.deepEqual(c.delta,{salesCount:0,revenue:5,knownProfit:1.5})});
test('historique mensuel classe les mois et identifie le meilleur bénéfice calculable',()=>{const older={...base,id:'older',soldAt:'2026-11-15',receivedAmount:20,purchaseCost:8,platformFees:1,shippingCost:1};const h=S.monthlyHistory([base,older],{},12);assert.deepEqual(h.months.map(x=>x.month),['2026-12','2026-11']);assert.equal(h.bestProfitMonth.month,'2026-12');assert.equal(h.bestRevenueMonth.month,'2026-12')});
test('historique ignore les ventes dont le bénéfice est incomplet pour le meilleur mois bénéficiaire',()=>{const unknown={...base,id:'unknown',soldAt:'2026-12-20',purchaseCost:''};const h=S.monthlyHistory([unknown],{},12);assert.equal(h.bestProfitMonth,null)});
test('historique vide sans vente retourne des meilleurs mois nuls',()=>{const h=S.monthlyHistory([],{},12);assert.deepEqual(h,{months:[],bestProfitMonth:null,bestRevenueMonth:null})});
test('objectif de bénéfice sans aucune vente complète reste indisponible',()=>{const p=S.monthlyProgress([{...base,id:'unknown',purchaseCost:''}],{profit:40},'2026-12');assert.equal(p.progress.profit,null)});
test('comparaison du bénéfice reste inconnue si des ventes ont des coûts ou frais incomplets',()=>{const unknown={...base,id:'unknown',soldAt:'2026-11-15',purchaseCost:''};const c=S.monthlyComparison([base,unknown],'2026-12');assert.equal(c.delta.knownProfit,null)});
