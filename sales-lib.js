(function(root){
const RESERVED=new Set(['__proto__','constructor','prototype']);
const FINANCIAL_STATUSES=new Set(['concluded','pending','received','refund_pending','refunded']);
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
function amount(v){if(v==null||String(v).trim()==='')return null;const n=Number(String(v).trim().replace(',','.'));if(!Number.isFinite(n)||n<0||n>1000000000)return null;return round(n)}
function validDate(v){if(typeof v!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v))return false;const d=new Date(v+'T00:00:00.000Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v}
function normalizeSale(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Vente invalide.');
 const id=String(raw.id||'').trim(),soldAt=String(raw.soldAt||'');
 if(!id||id.length>128||RESERVED.has(id))throw Error('Identifiant de vente invalide.');
 if(!validDate(soldAt))throw Error('Date de vente invalide.');
 const receivedAmount=amount(raw.receivedAmount);if(raw.receivedAmount!=null&&String(raw.receivedAmount).trim()!==''&&receivedAmount==null)throw Error('Le montant réellement versé doit être un montant positif ou nul.');
 const saleAmount=amount(raw.saleAmount);if(raw.saleAmount!=null&&String(raw.saleAmount).trim()!==''&&saleAmount==null)throw Error('Le montant de vente doit être un montant positif ou nul.');
 const financialStatus=raw.financialStatus==null||String(raw.financialStatus).trim()===''?(receivedAmount!=null?'received':'concluded'):String(raw.financialStatus);
 if(!FINANCIAL_STATUSES.has(financialStatus))throw Error('Statut financier invalide.');
 if(financialStatus==='received'&&receivedAmount==null)throw Error('Renseigne le montant réellement versé avant de confirmer la réception.');
 const actualFees=amount(raw.actualFees);if(raw.actualFees!=null&&String(raw.actualFees).trim()!==''&&actualFees==null)throw Error('Les frais réellement constatés doivent être un montant positif ou nul.');
 const paidAt=raw.paidAt==null||String(raw.paidAt).trim()===''?null:String(raw.paidAt);
 if(paidAt!=null&&(!validDate(paidAt)||paidAt<soldAt))throw Error('La date de versement doit être valide et postérieure ou égale à la date de vente.');
 const optional={};for(const k of ['listedPrice','purchaseCost','discount','platformFees','shippingCost']){const v=raw[k],n=amount(v);if(v!=null&&String(v).trim()!==''&&n==null)throw Error('Montant invalide : '+k+'.');optional[k]=n}
 const listedAt=raw.listedAt==null||String(raw.listedAt).trim()===''?null:String(raw.listedAt);
 if(listedAt!=null&&(!validDate(listedAt)||listedAt>soldAt))throw Error('La date de mise en ligne doit être valide et antérieure ou égale à la date de vente.');
 return {id,itemId:raw.itemId==null||String(raw.itemId).trim()==''?null:String(raw.itemId).trim().slice(0,128),sku:String(raw.sku||'').trim().slice(0,64),title:String(raw.title||'').trim().slice(0,240),category:String(raw.category||'').trim().slice(0,80),listedAt,soldAt,saleAmount,financialStatus,receivedAmount,actualFees,paidAt,paymentMethod:String(raw.paymentMethod||'').trim().slice(0,80),paymentReference:String(raw.paymentReference||'').trim().slice(0,160),privateNotes:String(raw.privateNotes||'').trim().slice(0,2000),...optional,notes:String(raw.notes||'').trim().slice(0,2000),createdAt:raw.createdAt||new Date().toISOString()};
}
function calculate(raw){const s=normalizeSale(raw),revenue=(s.financialStatus==='received'||s.financialStatus==='refund_pending')?s.receivedAmount:null,feesKnown=s.actualFees!=null||(s.platformFees!=null&&s.shippingCost!=null),feesTotal=s.actualFees!=null?s.actualFees:feesKnown?round(s.platformFees+s.shippingCost):null,profit=revenue!=null&&s.purchaseCost!=null&&feesKnown?round(revenue-s.purchaseCost-feesTotal):null;return {revenue,itemCost:s.purchaseCost,feesTotal,profit,marginPercent:profit!=null&&revenue>0?round(profit/revenue*100):null,roiPercent:profit!=null&&s.purchaseCost>0?round(profit/s.purchaseCost*100):null,complete:profit!=null}}
function summarize(rows){const list=(Array.isArray(rows)?rows:[]).map(s=>({sale:normalizeSale(s),calc:calculate(s)})),known=list.filter(x=>x.calc.profit!=null),received=list.filter(x=>x.calc.revenue!=null);return {salesCount:list.length,revenue:round(received.reduce((a,x)=>a+x.calc.revenue,0)),receivedCount:received.length,unknownReceiptCount:list.filter(x=>x.calc.revenue==null&&x.sale.financialStatus!=='refunded').length,knownProfit:round(known.reduce((a,x)=>a+x.calc.profit,0)),completeCount:known.length,incompleteCount:list.length-known.length}}
function median(values){if(!values.length)return null;const a=values.slice().sort((x,y)=>x-y),m=Math.floor(a.length/2);return a.length%2?a[m]:round((a[m-1]+a[m])/2)}
function analyzeTimeToSale(rows,filters={}){
 const all=(Array.isArray(rows)?rows:[]).map(normalizeSale).filter(s=>(!filters.from||s.soldAt>=filters.from)&&(!filters.to||s.soldAt<=filters.to));
 const measured=all.filter(s=>s.listedAt).map(s=>({sale:s,days:Math.round((Date.parse(s.soldAt+'T00:00:00Z')-Date.parse(s.listedAt+'T00:00:00Z'))/86400000)}));
 const values=measured.map(x=>x.days),groups=new Map();
 for(const x of measured){const name=x.sale.category||'Sans catégorie',g=groups.get(name)||[];g.push(x.days);groups.set(name,g)}
 return {measuredCount:values.length,missingDateCount:all.length-measured.length,averageDays:values.length?round(values.reduce((a,b)=>a+b,0)/values.length):null,medianDays:median(values),minDays:values.length?Math.min(...values):null,maxDays:values.length?Math.max(...values):null,byCategory:[...groups.entries()].map(([category,days])=>({category,count:days.length,averageDays:round(days.reduce((a,b)=>a+b,0)/days.length),medianDays:median(days)})).sort((a,b)=>b.count-a.count||a.category.localeCompare(b.category,'fr'))};
}
function findDuplicate(rows,candidate){const n=normalizeSale(candidate);if(!n.itemId)return null;return (rows||[]).find(raw=>{const s=normalizeSale(raw);return s.id!==n.id&&s.itemId===n.itemId&&s.soldAt===n.soldAt&&s.receivedAmount===n.receivedAmount})||null}
function normalizeCollection(value){if(!Array.isArray(value))return [];const seen=new Set(),out=[];for(const raw of value){try{const s=normalizeSale(raw);if(!seen.has(s.id)){seen.add(s.id);out.push(s)}}catch(_){}}return out}
function normalizeGoals(raw={}){if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Objectifs invalides.');const out={};for(const k of ['salesCount','revenue','profit']){const v=raw[k];if(v==null||String(v).trim()===''){out[k]=null;continue}const n=amount(v);if(n==null||n<=0||(k==='salesCount'&&!Number.isInteger(n)))throw Error('Objectif invalide : '+k+'.');out[k]=n}return out}
function monthlyProgress(rows,goals,month){
 if(typeof month!=='string'||!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('Mois invalide.');
 const targets=normalizeGoals(goals),list=(Array.isArray(rows)?rows:[]).map(normalizeSale).filter(s=>s.soldAt.slice(0,7)===month),summary=summarize(list);
 const progress={salesCount:targets.salesCount==null?null:round(summary.salesCount/targets.salesCount*100),revenue:targets.revenue==null||summary.unknownReceiptCount>0?null:round(summary.revenue/targets.revenue*100),profit:targets.profit==null||summary.completeCount===0?null:round(summary.knownProfit/targets.profit*100)};
 return {month,salesCount:summary.salesCount,revenue:summary.revenue,knownProfit:summary.knownProfit,completeProfitCount:summary.completeCount,incompleteProfitCount:summary.incompleteCount,unknownReceiptCount:summary.unknownReceiptCount,goals:targets,progress};
}

function csvCell(value,{text=false}={}){if(value==null)return '';let s=String(value);if(text&&/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
function toCSV(rows){
 const columns=[
  ['Date vente',s=>s.soldAt,true],['Article',s=>s.title,true],['Identifiant annonce',s=>s.itemId,true],['SKU',s=>s.sku,true],['Catégorie',s=>s.category,true],
  ['Statut financier',s=>s.financialStatus,true],['Montant vente (€)',s=>s.saleAmount,false],['Montant versé (€)',s=>s.financialStatus==='received'?s.receivedAmount:null,false],['Date versement',s=>s.paidAt,true],['Moyen de paiement',s=>s.paymentMethod,true],['Référence paiement',s=>s.paymentReference,true],['Frais constatés (€)',s=>s.actualFees,false],['Notes privées',s=>s.privateNotes,true],['Encaissé (€)',s=>s.financialStatus==='received'?s.receivedAmount:null,false],['Coût achat (€)',s=>s.purchaseCost,false],['Frais plateforme (€)',s=>s.platformFees,false],['Port (€)',s=>s.shippingCost,false],
  ['Total frais (€)',s=>calculate(s).feesTotal,false],['Bénéfice (€)',s=>calculate(s).profit,false],['Marge (%)',s=>calculate(s).marginPercent,false],['ROI (%)',s=>calculate(s).roiPercent,false],['Notes',s=>s.notes,true]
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
 const previousMonth=shiftMonth(month,-1),all=(Array.isArray(rows)?rows:[]).map(normalizeSale);
 const summarizeMonth=m=>summarize(all.filter(s=>s.soldAt.slice(0,7)===m));
 const current=summarizeMonth(month),previous=summarizeMonth(previousMonth);
 const profitComparable=(current.salesCount===0||current.incompleteCount===0)&&(previous.salesCount===0||previous.incompleteCount===0); const delta={salesCount:current.salesCount-previous.salesCount,revenue:current.unknownReceiptCount||previous.unknownReceiptCount?null:round(current.revenue-previous.revenue),knownProfit:profitComparable?round(current.knownProfit-previous.knownProfit):null};
 return {month,previousMonth,current,previous,delta};
}
function monthlyHistory(rows,goals={},limit=12){
 if(!Number.isSafeInteger(limit)||limit<1||limit>120)throw Error('Limite d’historique invalide.');
 const all=(Array.isArray(rows)?rows:[]).map(normalizeSale),months=[...new Set(all.map(s=>s.soldAt.slice(0,7)))].sort().reverse().slice(0,limit);
 const history=months.map(month=>monthlyProgress(all,goals,month));
 const comparable=history.filter(x=>x.completeProfitCount>0);
 const bestProfitMonth=comparable.reduce((best,item)=>!best||item.knownProfit>best.knownProfit?item:best,null);
 const bestRevenueMonth=history.reduce((best,item)=>!best||item.revenue>best.revenue?item:best,null);
 return {months:history,bestProfitMonth,bestRevenueMonth};
}

function financialSummary(rows,filters={}){const all=normalizeCollection(rows).filter(s=>(!filters.from||s.soldAt>=filters.from)&&(!filters.to||s.soldAt<=filters.to)),pending=all.filter(s=>s.financialStatus==='concluded'||s.financialStatus==='pending'),received=all.filter(s=>(s.financialStatus==='received'||s.financialStatus==='refund_pending')&&s.receivedAmount!=null),expectedRows=all.filter(s=>s.saleAmount!=null&&s.financialStatus!=='refunded'),expected=expectedRows.reduce((n,s)=>n+s.saleAmount,0),collected=received.reduce((n,s)=>n+s.receivedAmount,0);return {salesCount:all.length,pendingCount:pending.length,receivedCount:all.filter(s=>s.financialStatus==='received').length,refundPendingCount:all.filter(s=>s.financialStatus==='refund_pending').length,refundedCount:all.filter(s=>s.financialStatus==='refunded').length,expectedAmount:expectedRows.length?round(expected):null,collectedAmount:received.length?round(collected):null,discrepancies:received.filter(s=>s.saleAmount!=null&&round(s.saleAmount-s.receivedAmount)!==0).map(s=>({id:s.id,expected:s.saleAmount,received:s.receivedAmount,difference:round(s.receivedAmount-s.saleAmount)})),incompleteCount:all.filter(s=>s.saleAmount==null||((s.financialStatus==='received'||s.financialStatus==='refund_pending')&&!s.paidAt)).length};}
const api={amount,validDate,FINANCIAL_STATUSES,normalizeSale,calculate,summarize,financialSummary,analyzeTimeToSale,normalizeGoals,monthlyProgress,shiftMonth,monthlyComparison,monthlyHistory,findDuplicate,normalizeCollection,toCSV};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.VPSales=api;
})(typeof globalThis!=='undefined'?globalThis:this);
