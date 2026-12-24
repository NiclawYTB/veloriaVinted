(function(root){
const RESERVED=new Set(['__proto__','constructor','prototype']);
const FINANCIAL_STATUSES=new Set(['concluded','pending','received']);
// Vente en lot (sales-bundle-lib.js) : simple lien entre les articles d'une même transaction ; null pour une vente seule ou un lien illisible.
const BUNDLE_METHODS=['equal','proportional'];
function normalizeBundle(raw){if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;const id=String(raw.id||'').trim(),size=Number(raw.size);return id&&id.length<=128&&BUNDLE_METHODS.includes(raw.method)&&Number.isSafeInteger(size)&&size>=2&&size<=1000?{id,method:raw.method,size}:null}
// Suivi d'envoi saisi à la main (shipping-lib.js) ; null = vente non suivie. Une date illisible ou antérieure à la vente est ignorée.
function normalizeShipping(raw,soldAt){if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;const date=v=>validDate(v)&&v>=soldAt?v:null;return {packed:raw.packed===true,labelled:raw.labelled===true,deadline:date(raw.deadline),shippedAt:date(raw.shippedAt),tracking:String(raw.tracking??'').trim().slice(0,80)}}
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
// Site de la vente. Vide = « Non précisée » (anciennes ventes) : jamais deviné, seulement proposé (platformProposals).
const PLATFORMS={vinted:'Vinted',leboncoin:'Leboncoin',autre:'Autre'},NO_PLATFORM='sans',NO_PLATFORM_LABEL='Non précisée';
function normalizePlatform(value){const v=String(value??'').trim().toLowerCase();return Object.prototype.hasOwnProperty.call(PLATFORMS,v)?v:''}
function platformLabel(value){return PLATFORMS[normalizePlatform(value)]||NO_PLATFORM_LABEL}
function amount(v){if(v==null||String(v).trim()==='')return null;const n=Number(String(v).trim().replace(',','.'));if(!Number.isFinite(n)||n<0||n>1000000000)return null;return round(n)}
function validDate(v){if(typeof v!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v))return false;const d=new Date(v+'T00:00:00.000Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v}
function normalizeSale(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Vente invalide.');
 const id=String(raw.id||'').trim(),soldAt=String(raw.soldAt||'');
 if(!id||id.length>128||RESERVED.has(id))throw Error('Identifiant de vente invalide.');
 if(!validDate(soldAt))throw Error('Date de vente invalide.');
 const receivedAmount=amount(raw.receivedAmount);if(raw.receivedAmount!=null&&String(raw.receivedAmount).trim()!==''&&receivedAmount==null)throw Error('Le montant réellement versé doit être un montant positif ou nul.');
 const saleAmount=amount(raw.saleAmount);if(raw.saleAmount!=null&&String(raw.saleAmount).trim()!==''&&saleAmount==null)throw Error('Le montant de vente doit être un montant positif ou nul.');
 const fsRaw=raw.financialStatus==null||String(raw.financialStatus).trim()===''?(receivedAmount!=null?'received':'concluded'):String(raw.financialStatus),financialStatus=fsRaw==='refund_pending'||fsRaw==='refunded'?'received':fsRaw;
 if(!FINANCIAL_STATUSES.has(financialStatus))throw Error('Statut financier invalide.');
 if(financialStatus==='received'&&receivedAmount==null)throw Error('Renseigne le montant réellement versé avant de confirmer la réception.');
 const actualFees=amount(raw.actualFees);if(raw.actualFees!=null&&String(raw.actualFees).trim()!==''&&actualFees==null)throw Error('Les frais réellement constatés doivent être un montant positif ou nul.');
 const paidAt=raw.paidAt==null||String(raw.paidAt).trim()===''?null:String(raw.paidAt);
 if(paidAt!=null&&(!validDate(paidAt)||paidAt<soldAt))throw Error('La date de versement doit être valide et postérieure ou égale à la date de vente.');
 const optional={};for(const k of ['listedPrice','purchaseCost','discount','platformFees','shippingCost']){const v=raw[k],n=amount(v);if(v!=null&&String(v).trim()!==''&&n==null)throw Error('Montant invalide : '+k+'.');optional[k]=n}
 const listedAt=raw.listedAt==null||String(raw.listedAt).trim()===''?null:String(raw.listedAt);
 if(listedAt!=null&&(!validDate(listedAt)||listedAt>soldAt))throw Error('La date de mise en ligne doit être valide et antérieure ou égale à la date de vente.');
 const quantity=raw.quantity==null||String(raw.quantity).trim()===''?1:Number(raw.quantity);
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000)throw Error('Quantité vendue invalide.');
 const lifecycle=normalizeLifecycle(raw.lifecycle,{receivedAmount,createdAt:raw.createdAt});
 return {id,itemId:raw.itemId==null||String(raw.itemId).trim()==''?null:String(raw.itemId).trim().slice(0,128),sku:String(raw.sku||'').trim().slice(0,64),title:String(raw.title||'').trim().slice(0,240),category:String(raw.category||'').trim().slice(0,80),platform:normalizePlatform(raw.platform),listedAt,soldAt,quantity,saleAmount,financialStatus,receivedAmount,actualFees,paidAt,paymentMethod:String(raw.paymentMethod||'').trim().slice(0,80),paymentReference:String(raw.paymentReference||'').trim().slice(0,160),privateNotes:String(raw.privateNotes||'').trim().slice(0,2000),...optional,notes:String(raw.notes||'').trim().slice(0,2000),lifecycle,bundle:normalizeBundle(raw.bundle),shipping:normalizeShipping(raw.shipping,soldAt),createdAt:raw.createdAt||new Date().toISOString()};
}
// Deux axes indépendants, sans chevauchement :
// - versement (financialStatus) : vente conclue → paiement en attente → versement reçu ;
// - après-vente (lifecycle) : annulation, retour, remboursement, remise en stock, clôture.
// Les remboursements n'existent que dans le suivi après-vente et ne portent que sur un versement reçu.
const SALE_STATUSES=['conclue','annulation','retour_demande','retour_recu','remboursement_en_attente','remboursement_effectue','dossier_cloture'];
const LIFECYCLE_LABELS={conclue:'Aucun retour',annulation:'Annulation',retour_demande:'Retour demandé',retour_recu:'Retour reçu',remboursement_en_attente:'Remboursement en attente',remboursement_effectue:'Remboursement effectué',dossier_cloture:'Dossier clôturé'};
const RETURN_STATES=['non_concerne','demande','en_transit','recu','inspecte','non_recuperable','recuperable'];
function normalizeLifecycle(raw,sale={}){const x=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{},status=SALE_STATUSES.includes(x.status)?x.status:'conclue',refundedAmount=amount(x.refundedAmount??0);if(refundedAmount==null||refundedAmount>Number(sale.receivedAmount??0))throw Error('Le remboursement ne peut pas dépasser le montant encaissé.');const returnState=RETURN_STATES.includes(x.returnState)?x.returnState:'non_concerne',reason=String(x.reason||'').slice(0,500),privateNotes=String(x.privateNotes||'').slice(0,4000),history=Array.isArray(x.history)?x.history.slice(-200):[];if(!history.length)history.push({status,at:String(x.updatedAt||sale.createdAt||new Date().toISOString()),reason,refundedAmount,returnState});const r=x.restock||{};return {status,updatedAt:String(x.updatedAt||history[history.length-1].at).slice(0,40),reason,refundedAmount,returnState,privateNotes,history:history.filter(e=>e&&typeof e.at==='string').map(e=>({status:SALE_STATUSES.includes(e.status)?e.status:'conclue',at:e.at.slice(0,40),reason:String(e.reason||'').slice(0,500),refundedAmount:amount(e.refundedAmount)??0,returnState:RETURN_STATES.includes(e.returnState)?e.returnState:'non_concerne'})),restock:{confirmedAt:typeof r.confirmedAt==='string'?r.confirmedAt:null,quantity:Number.isSafeInteger(r.quantity)?r.quantity:0,itemId:r.itemId==null?null:String(r.itemId),applied:r.applied===true}}}
function updateLifecycle(raw,changes,at=new Date().toISOString()){const s=normalizeSale(raw),o=s.lifecycle,status=changes.status==null?o.status:String(changes.status);if(!SALE_STATUSES.includes(status))throw Error('Statut de vente invalide.');if(o.status==='dossier_cloture'&&status!==o.status)throw Error('Un dossier clôturé ne peut plus être modifié.');const refundedAmount=changes.refundedAmount==null?o.refundedAmount:amount(changes.refundedAmount);if(refundedAmount>0&&s.financialStatus!=='received')throw Error('Un remboursement ne porte que sur un versement reçu : confirme d’abord le versement.');if(refundedAmount==null||refundedAmount>(s.receivedAmount??0))throw Error('Le remboursement ne peut pas dépasser le montant encaissé.');if(refundedAmount<o.refundedAmount)throw Error('Le montant remboursé ne peut pas diminuer.');if(refundedAmount>o.refundedAmount&&status!=='remboursement_effectue'&&status!=='dossier_cloture')throw Error('Passe le statut à « remboursement effectué » pour comptabiliser un remboursement réel.');const returnState=changes.returnState==null?o.returnState:String(changes.returnState);if(!RETURN_STATES.includes(returnState))throw Error('État du retour invalide.');const reason=String(changes.reason==null?o.reason:changes.reason).slice(0,500),privateNotes=String(changes.privateNotes==null?o.privateNotes:changes.privateNotes).slice(0,4000);if(status===o.status&&refundedAmount===o.refundedAmount&&returnState===o.returnState&&reason===o.reason&&privateNotes===o.privateNotes)throw Error('Aucun changement à enregistrer.');const event={status,at:String(at),reason,refundedAmount,returnState};return normalizeSale({...s,lifecycle:{...o,status,updatedAt:event.at,reason,refundedAmount,returnState,privateNotes,history:[...o.history,event]}})}
// Clôturer le dossier d'une vente annulée ne la fait pas recompter.
function isCancelled(raw){const l=normalizeSale(raw).lifecycle;if(l.status!=='dossier_cloture')return l.status==='annulation';const before=l.history.filter(h=>h&&h.status&&h.status!=='dossier_cloture').pop();return before?.status==='annulation'}
// Montant réellement gardé : versement reçu moins remboursements effectués ; inconnu tant que rien n'est reçu.
function effectiveRevenue(raw){const s=normalizeSale(raw);return s.financialStatus==='received'&&s.receivedAmount!=null?round(Math.max(0,s.receivedAmount-s.lifecycle.refundedAmount)):null}function confirmRestock(raw,records,quantity,at=new Date().toISOString()){const s=normalizeSale(raw),l=s.lifecycle;if(l.status!=='retour_recu'&&l.status!=='dossier_cloture')throw Error('Confirme d’abord la réception du retour.');if(!['recu','inspecte','recuperable'].includes(l.returnState))throw Error('Confirme explicitement que le retour a bien été reçu.');if(l.returnState==='non_recuperable')throw Error('Article non récupérable.');if(l.restock.applied)throw Error('Ce retour a déjà été remis en stock.');if(!s.itemId)throw Error('Identifiant article manquant.');const q=Number(quantity);if(!Number.isSafeInteger(q)||q<1||q>s.quantity)throw Error('Quantité récupérable invalide.');const stock=records&&typeof records==='object'?records:{},old=stock[s.itemId]||{},n=Number(old.quantity||0);if(!Number.isSafeInteger(n)||n<0||n+q>1000000)throw Error('Quantité de stock invalide.');const updatedStock={...stock,[s.itemId]:{...old,sku:old.sku||s.sku||'VL-'+s.itemId,quantity:n+q}},restock={confirmedAt:at,quantity:q,itemId:s.itemId,applied:true};return {sale:normalizeSale({...s,lifecycle:{...l,restock}}),stock:updatedStock}}
// Un article remis en stock n'est plus un coût de cette vente : il sera compté à la revente.
function soldCost(s){const r=s.lifecycle.restock;if(s.purchaseCost==null||!r?.applied)return s.purchaseCost;const back=Math.min(Number(r.quantity)||0,s.quantity);return round(s.purchaseCost*(s.quantity-back)/s.quantity)}
function calculate(raw){const s=normalizeSale(raw),cost=soldCost(s),revenue=effectiveRevenue(s),feesKnown=s.actualFees!=null||(s.platformFees!=null&&s.shippingCost!=null),feesTotal=s.actualFees!=null?s.actualFees:feesKnown?round(s.platformFees+s.shippingCost):null,profit=revenue!=null&&s.purchaseCost!=null&&feesKnown?round(revenue-cost-feesTotal):null;return {revenue,itemCost:cost,feesTotal,profit,marginPercent:profit!=null&&revenue>0?round(profit/revenue*100):null,roiPercent:profit!=null&&cost>0?round(profit/cost*100):null,complete:profit!=null}}
function summarize(rows){const list=readable(rows).filter(s=>!isCancelled(s)).map(s=>({sale:s,calc:calculate(s)})),known=list.filter(x=>x.calc.profit!=null),received=list.filter(x=>x.calc.revenue!=null);return {salesCount:list.length,revenue:round(received.reduce((a,x)=>a+x.calc.revenue,0)),receivedCount:received.length,unknownReceiptCount:list.length-received.length,knownProfit:round(known.reduce((a,x)=>a+x.calc.profit,0)),completeCount:known.length,incompleteCount:list.length-known.length}}
function median(values){if(!values.length)return null;const a=values.slice().sort((x,y)=>x-y),m=Math.floor(a.length/2);return a.length%2?a[m]:round((a[m-1]+a[m])/2)}
function analyzeTimeToSale(rows,filters={}){
 const all=readable(rows).filter(s=>!isCancelled(s)&&(!filters.from||s.soldAt>=filters.from)&&(!filters.to||s.soldAt<=filters.to));
 const measured=all.filter(s=>s.listedAt).map(s=>({sale:s,days:Math.round((Date.parse(s.soldAt+'T00:00:00Z')-Date.parse(s.listedAt+'T00:00:00Z'))/86400000)}));
 const values=measured.map(x=>x.days),groups=new Map();
 for(const x of measured){const name=x.sale.category||'Sans catégorie',g=groups.get(name)||[];g.push(x.days);groups.set(name,g)}
 return {measuredCount:values.length,missingDateCount:all.length-measured.length,averageDays:values.length?round(values.reduce((a,b)=>a+b,0)/values.length):null,medianDays:median(values),minDays:values.length?Math.min(...values):null,maxDays:values.length?Math.max(...values):null,byCategory:[...groups.entries()].map(([category,days])=>({category,count:days.length,averageDays:round(days.reduce((a,b)=>a+b,0)/days.length),medianDays:median(days)})).sort((a,b)=>b.count-a.count||a.category.localeCompare(b.category,'fr'))};
}
function findDuplicate(rows,candidate){const n=normalizeSale(candidate);if(!n.itemId)return null;return (rows||[]).find(raw=>{const s=normalizeSale(raw);return s.id!==n.id&&s.itemId===n.itemId&&s.soldAt===n.soldAt&&s.receivedAmount===n.receivedAmount})||null}
// Pour les calculs : une vente illisible est ignorée, elle n'arrête pas l'Accueil ni le rapport.
function readable(rows){return (Array.isArray(rows)?rows:[]).flatMap(raw=>{try{return [normalizeSale(raw)]}catch(_){return []}})}
function normalizeCollection(value){if(!Array.isArray(value))return [];const seen=new Set(),out=[];for(const raw of value){try{const s=normalizeSale(raw);if(!seen.has(s.id)){seen.add(s.id);out.push(s)}}catch(_){}}return out}
// Une vente illisible (date impossible, versement avant la vente…) n'est pas affichée, mais jamais effacée : toute écriture la reprend.
function withUnreadable(sales,stored){
 const lost=(Array.isArray(stored)?stored:[]).filter(raw=>{if(raw==null||typeof raw!=='object')return false;try{normalizeSale(raw);return false}catch(_){return true}});
 return lost.length?[...sales,...lost]:sales;
}
function normalizeGoals(raw={}){if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Objectifs invalides.');const out={};for(const k of ['salesCount','revenue','profit']){const v=raw[k];if(v==null||String(v).trim()===''){out[k]=null;continue}const n=amount(v);if(n==null||n<=0||(k==='salesCount'&&!Number.isInteger(n)))throw Error('Objectif invalide : '+k+'.');out[k]=n}return out}
function monthlyProgress(rows,goals,month){
 if(typeof month!=='string'||!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('Mois invalide.');
 const targets=normalizeGoals(goals),list=readable(rows).filter(s=>s.soldAt.slice(0,7)===month),summary=summarize(list);
 const progress={salesCount:targets.salesCount==null?null:round(summary.salesCount/targets.salesCount*100),revenue:targets.revenue==null||summary.unknownReceiptCount>0?null:round(summary.revenue/targets.revenue*100),profit:targets.profit==null||summary.completeCount===0?null:round(summary.knownProfit/targets.profit*100)};
 return {month,salesCount:summary.salesCount,revenue:summary.revenue,knownProfit:summary.knownProfit,completeProfitCount:summary.completeCount,incompleteProfitCount:summary.incompleteCount,unknownReceiptCount:summary.unknownReceiptCount,goals:targets,progress};
}

// Catégories saisies à la main : « Jeux vidéo » et « jeux video » forment un seul choix. La clé NO_CATEGORY regroupe les ventes sans catégorie.
const NO_CATEGORY='sans';
function categoryKey(value){const v=String(value??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');return v?'c:'+v:NO_CATEGORY}
function saleCategories(rows){
 const groups=new Map();
 for(const s of Array.isArray(rows)?rows:[]){const key=categoryKey(s.category),g=groups.get(key)||{key,label:key===NO_CATEGORY?'Sans catégorie':String(s.category).trim(),count:0};g.count++;groups.set(key,g)}
 return [...groups.values()].sort((a,b)=>(a.key===NO_CATEGORY)-(b.key===NO_CATEGORY)||a.label.localeCompare(b.label,'fr'));
}
// Choix du filtre : tous les sites, puis « Non précisée », avec le nombre de ventes de chacun.
function salePlatforms(rows){
 const count=new Map();for(const s of Array.isArray(rows)?rows:[]){const k=normalizePlatform(s.platform)||NO_PLATFORM;count.set(k,(count.get(k)||0)+1)}
 return [...Object.entries(PLATFORMS),[NO_PLATFORM,NO_PLATFORM_LABEL]].map(([key,label])=>({key,label,count:count.get(key)||0}));
}
// Ventes sans site, à classer sur confirmation. Une note « Vendu sur Leboncoin » (posée par l'onglet Leboncoin) les range à part.
function platformProposals(rows){
 const out={vinted:[],leboncoin:[]};
 for(const s of Array.isArray(rows)?rows:[])if(!normalizePlatform(s.platform))out[/vendue? sur leboncoin/i.test((s.notes||'')+'\n'+(s.privateNotes||''))?'leboncoin':'vinted'].push(s.id);
 return out;
}
// Ne change que les ventes demandées dont le site est encore `from` : une vente corrigée entre-temps est laissée telle quelle.
function setPlatform(rows,ids,to,from=''){
 const wanted=new Set(ids),target=normalizePlatform(to),changed=[];
 const next=normalizeCollection(rows).map(s=>{if(!wanted.has(s.id)||s.platform!==normalizePlatform(from)||s.platform===target)return s;changed.push(s.id);return {...s,platform:target}});
 return {rows:next,changed};
}
// Filtres de l'historique : la liste, le rapprochement et l'export CSV passent tous par ici. Une vente encaissée est datée de son versement.
function filterSales(rows,{q='',status='',lifecycle='',category='',platform='',from='',to=''}={}){
 const text=String(q).trim().toLocaleLowerCase('fr');
 return (Array.isArray(rows)?rows:[]).filter(s=>{
  const date=s.financialStatus==='received'?(s.paidAt||s.soldAt):s.soldAt;
  return (!text||[s.title,s.itemId,s.sku,s.category,s.notes,s.privateNotes,s.paymentReference].join(' ').toLocaleLowerCase('fr').includes(text))
   &&(!status||s.financialStatus===status)&&(!lifecycle||s.lifecycle?.status===lifecycle)&&(!category||categoryKey(s.category)===category)&&(!platform||(normalizePlatform(s.platform)||NO_PLATFORM)===platform)
   &&(!from||date>=from)&&(!to||date<=to);
 });
}
function csvCell(value,{text=false}={}){if(value==null)return '';let s=String(value);if(text&&/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
function toCSV(rows){
 const columns=[
  ['Date vente',s=>s.soldAt,true],['Article',s=>s.title,true],['Identifiant annonce',s=>s.itemId,true],['SKU',s=>s.sku,true],['Catégorie',s=>s.category,true],
  ['Statut financier',s=>s.financialStatus,true],['Montant vente (€)',s=>s.saleAmount,false],['Montant versé (€)',s=>s.financialStatus==='received'?s.receivedAmount:null,false],['Date versement',s=>s.paidAt,true],['Moyen de paiement',s=>s.paymentMethod,true],['Référence paiement',s=>s.paymentReference,true],['Frais constatés (€)',s=>s.actualFees,false],['Notes privées',s=>s.privateNotes,true],['Encaissé (€)',s=>s.financialStatus==='received'?s.receivedAmount:null,false],['Coût achat (€)',s=>s.purchaseCost,false],['Frais plateforme (€)',s=>s.platformFees,false],['Port (€)',s=>s.shippingCost,false],
  ['Total frais (€)',s=>calculate(s).feesTotal,false],['Bénéfice (€)',s=>calculate(s).profit,false],['Marge (%)',s=>calculate(s).marginPercent,false],['ROI (%)',s=>calculate(s).roiPercent,false],['Notes',s=>s.notes,true],['Lot',s=>s.bundle?.id,true],
  ['Plateforme',s=>PLATFORMS[s.platform]||'',true]
 ];
 const lines=[columns.map(([label])=>csvCell(label,{text:true})).join(';')];
 for(const raw of Array.isArray(rows)?rows:[]){const s=normalizeSale(raw);lines.push(columns.map(([,read,text])=>csvCell(read(s),{text})).join(';'))}
 return lines.join('\r\n');
}

function shiftMonth(month,offset){
 if(typeof month!=='string'||!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month)||!Number.isInteger(offset))throw Error('Mois invalide.');
 const [year,number]=month.split('-').map(Number),d=new Date(Date.UTC(year,number-1+offset,1));
 return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0');
}
function monthlyComparison(rows,month){
 const previousMonth=shiftMonth(month,-1),all=readable(rows);
 const summarizeMonth=m=>summarize(all.filter(s=>s.soldAt.slice(0,7)===m));
 const current=summarizeMonth(month),previous=summarizeMonth(previousMonth);
 const profitComparable=(current.salesCount===0||current.incompleteCount===0)&&(previous.salesCount===0||previous.incompleteCount===0); const delta={salesCount:current.salesCount-previous.salesCount,revenue:current.unknownReceiptCount||previous.unknownReceiptCount?null:round(current.revenue-previous.revenue),knownProfit:profitComparable?round(current.knownProfit-previous.knownProfit):null};
 return {month,previousMonth,current,previous,delta};
}
function monthlyHistory(rows,goals={},limit=12){
 if(!Number.isSafeInteger(limit)||limit<1||limit>120)throw Error('Limite d’historique invalide.');
 const all=readable(rows),months=[...new Set(all.map(s=>s.soldAt.slice(0,7)))].sort().reverse().slice(0,limit);
 const history=months.map(month=>monthlyProgress(all,goals,month));
 const comparable=history.filter(x=>x.completeProfitCount>0);
 const bestProfitMonth=comparable.reduce((best,item)=>!best||item.knownProfit>best.knownProfit?item:best,null);
 const bestRevenueMonth=history.reduce((best,item)=>!best||item.revenue>best.revenue?item:best,null);
 return {months:history,bestProfitMonth,bestRevenueMonth};
}

function financialSummary(rows,filters={}){const all=normalizeCollection(rows).filter(s=>!isCancelled(s)&&(!filters.from||s.soldAt>=filters.from)&&(!filters.to||s.soldAt<=filters.to)),pending=all.filter(s=>s.financialStatus==='concluded'||s.financialStatus==='pending'),received=all.filter(s=>s.financialStatus==='received'&&s.receivedAmount!=null),expectedRows=all.filter(s=>s.saleAmount!=null),expected=expectedRows.reduce((n,s)=>n+s.saleAmount,0),collected=received.reduce((n,s)=>n+effectiveRevenue(s),0);return {salesCount:all.length,pendingCount:pending.length,receivedCount:received.length,refundPendingCount:all.filter(s=>s.lifecycle.status==='remboursement_en_attente').length,refundedCount:all.filter(s=>s.lifecycle.refundedAmount>0).length,refundedAmount:round(all.reduce((n,s)=>n+s.lifecycle.refundedAmount,0)),expectedAmount:expectedRows.length?round(expected):null,collectedAmount:received.length?round(collected):null,discrepancies:received.filter(s=>s.saleAmount!=null&&round(s.saleAmount-s.receivedAmount)!==0).map(s=>({id:s.id,expected:s.saleAmount,received:s.receivedAmount,difference:round(s.receivedAmount-s.saleAmount)})),incompleteCount:all.filter(s=>s.saleAmount==null||(s.financialStatus==='received'&&!s.paidAt)).length};}
const api={PLATFORMS,NO_PLATFORM,NO_PLATFORM_LABEL,normalizePlatform,platformLabel,salePlatforms,platformProposals,setPlatform,BUNDLE_METHODS,amount,validDate,FINANCIAL_STATUSES,normalizeSale,normalizeLifecycle,updateLifecycle,confirmRestock,isCancelled,effectiveRevenue,SALE_STATUSES,LIFECYCLE_LABELS,RETURN_STATES,NO_CATEGORY,categoryKey,saleCategories,filterSales,withUnreadable,calculate,summarize,financialSummary,analyzeTimeToSale,normalizeGoals,monthlyProgress,shiftMonth,monthlyComparison,monthlyHistory,findDuplicate,normalizeCollection,toCSV};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.VPSales=api;
})(typeof globalThis!=='undefined'?globalThis:this);
