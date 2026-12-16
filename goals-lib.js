(function(root){
const RESERVED=new Set(['__proto__','constructor','prototype']);
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
function validMonth(v){return typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v)}
function target(v,key){
 if(v==null||String(v).trim()==='')return null;
 const n=Number(String(v).trim().replace(',','.'));
 if(!Number.isFinite(n)||n<=0||n>1000000000)throw Error('Objectif invalide : '+key+'.');
 if(key==='sales'&&!Number.isInteger(n))throw Error('L’objectif de ventes doit être un nombre entier.');
 return n;
}
function normalizeGoal(raw,month){
 if(!validMonth(month)||!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Objectif mensuel invalide.');
 if(RESERVED.has(month))throw Error('Mois invalide.');
 const out={sales:target(raw.sales,'ventes'),revenue:target(raw.revenue,'chiffre d’affaires'),profit:target(raw.profit,'bénéfice')};
 if(Object.values(out).every(v=>v==null))return null;
 return out;
}
function normalizeGoals(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return {};
 const out={};
 for(const [month,value] of Object.entries(raw)){
  if(!validMonth(month)||RESERVED.has(month))continue;
  try{const goal=normalizeGoal(value,month);if(goal)out[month]=goal}catch(_){}
 }
 return out;
}
function summarizeMonth(rows,month,salesLib){
 if(!validMonth(month))throw Error('Mois invalide.');
 const S=salesLib||root.VPSales;
 if(!S)throw Error('Le module de ventes doit être chargé.');
 const list=S.normalizeCollection(rows).filter(s=>s.soldAt.slice(0,7)===month);
 let revenue=0,knownProfit=0,completeCount=0;
 for(const sale of list){const c=S.calculate(sale);revenue+=c.revenue;if(c.profit!=null){knownProfit+=c.profit;completeCount++}}
 return {month,salesCount:list.length,revenue:round(revenue),knownProfit:round(knownProfit),completeCount,incompleteCount:list.length-completeCount,profit:completeCount===list.length?round(knownProfit):null};
}
function progress(actual,targetValue){
 if(targetValue==null)return null;
 if(!Number.isFinite(actual)||targetValue<=0)return {actual:0,target:targetValue,percent:0,remaining:targetValue};
 return {actual:round(actual),target:targetValue,percent:Math.max(0,Math.min(100,Math.round(actual/targetValue*100))),remaining:round(Math.max(0,targetValue-actual))};
}
function evaluate(summary,goal){
 const g=normalizeGoal(goal||{},summary.month)||{sales:null,revenue:null,profit:null};
 return {
  sales:progress(summary.salesCount,g.sales),
  revenue:progress(summary.revenue,g.revenue),
  profit:summary.profit==null?null:progress(summary.profit,g.profit),
  profitIncomplete:summary.incompleteCount>0,
  summary
 };
}
const api={validMonth,normalizeGoal,normalizeGoals,summarizeMonth,progress,evaluate};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.VPGoals=api;
})(typeof globalThis!=='undefined'?globalThis:this);
