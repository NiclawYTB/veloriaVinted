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
test('synthèse distingue recettes et bénéfices connus',()=>assert.deepEqual(S.summarize([base,{...base,id:'s2',itemId:null,purchaseCost:''}]),{salesCount:2,revenue:50,receivedCount:2,unknownReceiptCount:0,knownProfit:11.5,completeCount:1,incompleteCount:1}));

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
test('export CSV : champs textuels échappés et protégés contre les formules',()=>{const csv=S.toCSV([{...base,title:'=HYPERLINK("https://example.com")',notes:'ligne; suivante'}]);assert.ok(csv.includes('"\'=HYPERLINK(""https://example.com"")"'));assert.match(csv,/"ligne; suivante"/)});
test('export CSV : les données financières inconnues restent vides',()=>{const csv=S.toCSV([{...base,purchaseCost:'',platformFees:''}]);const cells=csv.split('\r\n')[1].split(';');assert.equal(cells[13],'"25"');assert.equal(cells[14],'');assert.equal(cells[15],'');assert.equal(cells[16],'"2"');assert.ok(cells.slice(17,21).every(x=>x===''));assert.equal(cells[21],'""')});
test('export CSV : liste vide conserve uniquement les en-têtes',()=>assert.equal(S.toCSV([]).split('\r\n').length,1));
test('mois précédent gère le changement d’année',()=>assert.equal(S.shiftMonth('2027-01',-1),'2026-12'));
test('comparaison mensuelle calcule les écarts sur les données encaissées et bénéfices connus',()=>{const older={...base,id:'older',soldAt:'2026-11-15',receivedAmount:20,purchaseCost:8,platformFees:1,shippingCost:1};const c=S.monthlyComparison([base,older],'2026-12');assert.equal(c.previousMonth,'2026-11');assert.deepEqual(c.delta,{salesCount:0,revenue:5,knownProfit:1.5})});
test('historique mensuel classe les mois et identifie le meilleur bénéfice calculable',()=>{const older={...base,id:'older',soldAt:'2026-11-15',receivedAmount:20,purchaseCost:8,platformFees:1,shippingCost:1};const h=S.monthlyHistory([base,older],{},12);assert.deepEqual(h.months.map(x=>x.month),['2026-12','2026-11']);assert.equal(h.bestProfitMonth.month,'2026-12');assert.equal(h.bestRevenueMonth.month,'2026-12')});
test('historique ignore les ventes dont le bénéfice est incomplet pour le meilleur mois bénéficiaire',()=>{const unknown={...base,id:'unknown',soldAt:'2026-12-20',purchaseCost:''};const h=S.monthlyHistory([unknown],{},12);assert.equal(h.bestProfitMonth,null)});
test('historique vide sans vente retourne des meilleurs mois nuls',()=>{const h=S.monthlyHistory([],{},12);assert.deepEqual(h,{months:[],bestProfitMonth:null,bestRevenueMonth:null})});
test('objectif de bénéfice sans aucune vente complète reste indisponible',()=>{const p=S.monthlyProgress([{...base,id:'unknown',purchaseCost:''}],{profit:40},'2026-12');assert.equal(p.progress.profit,null)});
test('comparaison du bénéfice reste inconnue si des ventes ont des coûts ou frais incomplets',()=>{const unknown={...base,id:'unknown',soldAt:'2026-11-15',purchaseCost:''};const c=S.monthlyComparison([base,unknown],'2026-12');assert.equal(c.delta.knownProfit,null)});


const financialBase={id:'fin-1',itemId:'fin-item',soldAt:'2026-12-10',saleAmount:30,financialStatus:'pending',purchaseCost:10,platformFees:1,shippingCost:1};
test('migration des anciennes ventes : un ancien montant encaissé devient un versement reçu',()=>{const s=S.normalizeSale({...base});assert.equal(s.financialStatus,'received');assert.equal(s.receivedAmount,25);assert.equal(s.saleAmount,null)});
test('nouvelle vente : montant de vente séparé et encaissement inconnu',()=>{const s=S.normalizeSale(financialBase);assert.equal(s.financialStatus,'pending');assert.equal(s.saleAmount,30);assert.equal(s.receivedAmount,null);assert.equal(S.calculate(s).revenue,null)});
test('statuts financiers autorisés et statut reçu exige un montant',()=>{for(const status of S.FINANCIAL_STATUSES)assert.equal(S.normalizeSale({...financialBase,financialStatus:status,receivedAmount:status==='received'?29:null}).financialStatus,status);assert.throws(()=>S.normalizeSale({...financialBase,financialStatus:'received'}),/montant réellement versé/);assert.throws(()=>S.normalizeSale({...financialBase,financialStatus:'unknown'}),/Statut financier/)});
test('frais réellement constatés prioritaires sur les frais estimés',()=>{const s=S.normalizeSale({...financialBase,financialStatus:'received',receivedAmount:29,actualFees:2.5,paidAt:'2026-12-12'});assert.equal(S.calculate(s).revenue,29);assert.equal(S.calculate(s).feesTotal,2.5);assert.equal(S.calculate(s).profit,16.5)});
test('date de versement invalide ou antérieure à la vente refusée',()=>{assert.throws(()=>S.normalizeSale({...financialBase,paidAt:'2026-02-30'}));assert.throws(()=>S.normalizeSale({...financialBase,paidAt:'2026-12-09'}))});
test('remboursement en attente (après-vente) : l’argent reçu reste compté jusqu’au remboursement effectif',()=>{const received=S.normalizeSale({...financialBase,financialStatus:'received',receivedAmount:30});const pending=S.updateLifecycle(received,{status:'remboursement_en_attente'});assert.equal(S.calculate(pending).revenue,30);assert.equal(S.calculate(pending).profit,18);const refunded=S.updateLifecycle(pending,{status:'remboursement_effectue',refundedAmount:30});assert.equal(S.calculate(refunded).revenue,0);assert.equal(S.calculate(refunded).profit,-12)});
test('rapprochement : montants encaissés, attentes, remboursements et écarts séparés',()=>{const received={...financialBase,id:'r',financialStatus:'received',receivedAmount:28,actualFees:2,paidAt:'2026-12-11'};const refund=S.updateLifecycle({...financialBase,id:'refund',financialStatus:'received',receivedAmount:30,paidAt:'2026-12-11'},{status:'remboursement_effectue',refundedAmount:30});const summary=S.financialSummary([financialBase,received,refund]);assert.equal(summary.pendingCount,1);assert.equal(summary.receivedCount,2);assert.equal(summary.refundedCount,1);assert.equal(summary.refundedAmount,30);assert.equal(summary.collectedAmount,28);assert.deepEqual(summary.discrepancies,[{id:'r',expected:30,received:28,difference:-2}]);assert.equal(summary.expectedAmount,90)});
test('ancien statut de versement « remboursée » ramené à « reçu » : le remboursement passe par l’après-vente',()=>{assert.equal(S.normalizeSale({...financialBase,financialStatus:'refunded',receivedAmount:30}).financialStatus,'received')});
test('un remboursement exige un versement reçu',()=>{assert.throws(()=>S.updateLifecycle({...financialBase,financialStatus:'pending'},{status:'remboursement_effectue',refundedAmount:5}),/versement reçu/)});
test('progression du CA inconnue tant qu’un versement est en attente',()=>{const p=S.monthlyProgress([financialBase],{revenue:50},'2026-12');assert.equal(p.progress.revenue,null)});
test('export CSV : statuts et versements distincts',()=>{const csv=S.toCSV([financialBase]);assert.match(csv,/Statut financier/);assert.match(csv,/pending/);assert.match(csv,/Montant versé/)});

test('comparaison mensuelle : chiffre d’affaires inconnu si un versement reste en attente',()=>{const p=S.monthlyComparison([financialBase], '2026-12');assert.equal(p.delta.revenue,null)});
test('statut financier vide : déduit du montant versé (ancien formulaire et saisie rapide)',()=>{assert.equal(S.normalizeSale({...base,financialStatus:''}).financialStatus,'received');assert.equal(S.calculate({...base,financialStatus:''}).revenue,25);assert.equal(S.normalizeSale({...base,receivedAmount:'',financialStatus:''}).financialStatus,'concluded')});

const filterRows=S.normalizeCollection([
 {id:'f1',title:'Zelda',category:'Jeux vidéo',soldAt:'2026-12-01',receivedAmount:20,paidAt:'2026-12-05'},
 {id:'f2',title:'Mario',category:'jeux  VIDEO',soldAt:'2026-12-02',receivedAmount:30,lifecycle:{status:'annulation'}},
 {id:'f3',title:'Pull',category:'Vêtements',soldAt:'2026-12-03',financialStatus:'pending'},
 {id:'f4',title:'Divers',soldAt:'2026-12-04',receivedAmount:5}]);
const filterIds=f=>S.filterSales(filterRows,f).map(s=>s.id);
test('catégories des ventes : casse, accents et espaces regroupés, « Sans catégorie » en dernier',()=>assert.deepEqual(S.saleCategories(filterRows).map(c=>[c.label,c.count]),[['Jeux vidéo',2],['Vêtements',1],['Sans catégorie',1]]));
test('filtre des ventes par catégorie, y compris sans catégorie',()=>{assert.deepEqual(filterIds({category:S.categoryKey('JEUX VIDÉO')}),['f1','f2']);assert.deepEqual(filterIds({category:S.NO_CATEGORY}),['f4']);assert.deepEqual(filterIds({}),['f1','f2','f3','f4']);assert.notEqual(S.categoryKey('sans'),S.NO_CATEGORY)});
test('filtres des ventes cumulés : après-vente, versement, texte et dates',()=>{assert.deepEqual(filterIds({lifecycle:'annulation'}),['f2']);assert.deepEqual(filterIds({status:'pending'}),['f3']);assert.deepEqual(filterIds({category:S.categoryKey('jeux vidéo'),lifecycle:'conclue'}),['f1']);assert.deepEqual(filterIds({q:' vêtements '}),['f3']);assert.deepEqual(filterIds({from:'2026-12-05'}),['f1'])});

test('une vente illisible n’est pas effacée par une écriture',()=>{
 const bad={id:'x1',title:'À réparer',soldAt:'2026-99-01'},raw=[{id:'ok',title:'A',soldAt:'2026-12-01'},bad,null];
 const list=S.normalizeCollection(raw);assert.equal(list.length,1);
 assert.deepEqual(S.withUnreadable(list,raw).at(-1),bad);assert.equal(S.withUnreadable(list,raw).length,2);
 assert.equal(S.withUnreadable(list,undefined),list);
});
test('une vente illisible ne casse ni l’Accueil ni le rapport du mois',()=>{
 const D=require('../dashboard-lib.js'),R=require('../report-lib.js');
 const rows=[{id:'ok',title:'A',soldAt:'2026-12-01',receivedAmount:20,purchaseCost:5,platformFees:0,shippingCost:0},{id:'x',title:'B',soldAt:'2026-12-10',paidAt:'2026-12-01',receivedAmount:9}];
 assert.equal(S.summarize(rows).salesCount,1);assert.equal(S.monthlyHistory(rows,{},12).months.length,1);S.monthlyComparison(rows,'2026-12');S.analyzeTimeToSale(rows,{});
 assert.equal(D.monthSummary({sales:rows,month:'2026-12'}).salesCount,1);assert.ok(R.monthlyReport({month:'2026-12',sales:rows,expenses:[],goals:{},items:[]}));
});

test('vente annulée puis clôturée : ne recompte pas',()=>{
 let s=S.normalizeSale({id:'c',title:'A',soldAt:'2026-12-01',receivedAmount:50});s=S.updateLifecycle(s,{status:'annulation'});assert.ok(S.isCancelled(s));
 s=S.updateLifecycle(s,{status:'dossier_cloture'});assert.ok(S.isCancelled(s));assert.equal(S.summarize([s]).salesCount,0);
 assert.equal(S.isCancelled(S.updateLifecycle(S.normalizeSale({id:'d',title:'B',soldAt:'2026-12-01'}),{status:'dossier_cloture'})),false);
});
test('retour remis en stock : le prix d’achat n’est compté qu’à la revente',()=>{
 const base={title:'A',itemId:'1',soldAt:'2026-12-01',receivedAmount:50,purchaseCost:20,platformFees:2,shippingCost:0};
 const back=S.normalizeSale({...base,id:'r',lifecycle:{status:'dossier_cloture',refundedAmount:50,returnState:'recu',restock:{applied:true,quantity:1}}});
 assert.equal(S.calculate(back).profit,-2);assert.equal(S.summarize([back,{...base,id:'s'}]).knownProfit,26);
});
