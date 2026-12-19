(function(root){
  const RESERVED=new Set(['__proto__','constructor','prototype']);
  const ID_RE=/^[A-Za-z0-9_-]{1,128}$/;
  const TYPES=new Set(['note','follow_up','after_sale','thanks']);
  const round=n=>Math.round((n+Number.EPSILON)*100)/100;
  const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
  const validId=v=>typeof v==='string'&&ID_RE.test(v)&&!RESERVED.has(v);
  const validDate=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
  const text=(v,max)=>String(v==null?'':v).trim().slice(0,max);
  function normalizeCustomer(raw){
    if(!plain(raw))return null;
    const id=text(raw.id,128),name=text(raw.displayName,80);
    if(!validId(id)||!name)return null;
    const createdAt=validDate(raw.createdAt)?raw.createdAt:new Date(0).toISOString();
    const updatedAt=validDate(raw.updatedAt)?raw.updatedAt:createdAt;
    return {id,displayName:name,notes:text(raw.notes,2000),createdAt,updatedAt};
  }
  function createCustomer(raw,id,at=new Date().toISOString()){
    const sourceName=String(raw&&raw.displayName||'').trim();
    if(sourceName.length>80)throw Error('Le pseudonyme est trop long.');
    const name=text(sourceName,80);
    if(!name)throw Error('Renseigne un pseudonyme ou identifiant acheteur.');
    if(name.length>80)throw Error('Le pseudonyme est trop long.');
    const customer=normalizeCustomer({id,displayName:name,notes:raw.notes,createdAt:at,updatedAt:at});
    if(!customer)throw Error('Fiche acheteur invalide.');
    return customer;
  }
  function updateCustomer(raw,changes,at=new Date().toISOString()){
    const current=normalizeCustomer(raw);
    if(!current)throw Error('Fiche acheteur introuvable.');
    return createCustomer({displayName:changes.displayName==null?current.displayName:changes.displayName,notes:changes.notes==null?current.notes:changes.notes},current.id, current.createdAt) && {
      ...createCustomer({displayName:changes.displayName==null?current.displayName:changes.displayName,notes:changes.notes==null?current.notes:changes.notes},current.id,current.createdAt),
      updatedAt:at
    };
  }
  function normalizeInteraction(raw,customerIds,saleIds){
    if(!plain(raw))return null;
    const id=text(raw.id,128),customerId=text(raw.customerId,128),saleId=raw.saleId==null||raw.saleId===''?null:text(raw.saleId,128);
    if(!validId(id)||!customerIds.has(customerId)||(saleId&&saleIds&&!saleIds.has(saleId)))return null;
    const at=validDate(raw.at)?raw.at:null,type=TYPES.has(raw.type)?raw.type:'note',note=text(raw.note,2000);
    if(!at||!note)return null;
    return {id,customerId,saleId,at,type,note};
  }
  function normalizeState(raw,sales=null){
    const source=plain(raw)?raw:{},saleIds=Array.isArray(sales)?new Set(sales.filter(plain).map(s=>String(s.id||''))):null;
    const seen=new Set(),customers=[];
    for(const entry of Array.isArray(source.customers)?source.customers.slice(0,10000):[]){
      const c=normalizeCustomer(entry);
      if(c&&!seen.has(c.id)){seen.add(c.id);customers.push(c);}
    }
    const customerIds=new Set(customers.map(c=>c.id)),saleLinks={};
    if(plain(source.saleLinks))for(const [saleId,customerId] of Object.entries(source.saleLinks)){
      if(validId(saleId)&&(!saleIds||saleIds.has(saleId))&&customerIds.has(customerId))saleLinks[saleId]=customerId;
    }
    const interactionIds=new Set(),interactions=[];
    for(const entry of Array.isArray(source.interactions)?source.interactions.slice(-50000):[]){
      const item=normalizeInteraction(entry,customerIds,saleIds);
      if(item&&!interactionIds.has(item.id)){interactionIds.add(item.id);interactions.push(item);}
    }
    return {schemaVersion:1,customers,saleLinks,interactions};
  }
  function assignSale(state,saleId,customerId,sales){
    const d=normalizeState(state,sales),id=text(saleId,128);
    if(!validId(id)||!(sales||[]).some(s=>String(s.id)===id))throw Error('Vente introuvable.');
    if(customerId==null||customerId===''){delete d.saleLinks[id];return d;}
    const buyer=text(customerId,128);
    if(!d.customers.some(c=>c.id===buyer))throw Error('Acheteur introuvable.');
    if(d.saleLinks[id]&&d.saleLinks[id]!==buyer)throw Error('Cette vente est déjà associée à un autre acheteur. Détache-la d’abord depuis sa fiche.');
    d.saleLinks[id]=buyer;return d;
  }
  function addInteraction(state,raw,sales,id,at=new Date().toISOString()){
    const d=normalizeState(state,sales),customerId=text(raw&&raw.customerId,128),saleId=raw&&raw.saleId?text(raw.saleId,128):null;
    if(!d.customers.some(c=>c.id===customerId))throw Error('Acheteur introuvable.');
    if(saleId&&d.saleLinks[saleId]!==customerId)throw Error('Associe d’abord cette vente à cet acheteur.');
    const note=text(raw&&raw.note,2000);
    if(!note)throw Error('Ajoute une note à cette interaction.');
    const type=TYPES.has(raw.type)?raw.type:'note';
    const item={id,customerId,saleId,at,type,note};
    if(!normalizeInteraction(item,new Set(d.customers.map(c=>c.id)),new Set((sales||[]).map(s=>String(s.id)))))throw Error('Interaction invalide.');
    d.interactions.push(item);return d;
  }
  function removeCustomer(state,customerId,sales){
    const d=normalizeState(state,sales),id=text(customerId,128);
    if(!d.customers.some(c=>c.id===id))throw Error('Acheteur introuvable.');
    d.customers=d.customers.filter(c=>c.id!==id);
    for(const [saleId,buyerId] of Object.entries(d.saleLinks))if(buyerId===id)delete d.saleLinks[saleId];
    d.interactions=d.interactions.filter(x=>x.customerId!==id);
    return d;
  }
  function summarize(state,salesApi,sales){
    const d=normalizeState(state,sales),list=(Array.isArray(sales)?sales:[]).filter(plain),byId=new Map(list.map(s=>[String(s.id),s]));
    const profiles=d.customers.map(customer=>{
      const transactions=Object.entries(d.saleLinks).filter(([,buyer])=>buyer===customer.id).map(([saleId])=>byId.get(saleId)).filter(Boolean)
        .map(s=>({sale:s,active:!salesApi.isCancelled(s),revenue:salesApi.effectiveRevenue(s)}))
        .sort((a,b)=>String(b.sale.soldAt).localeCompare(String(a.sale.soldAt)));
      const active=transactions.filter(x=>x.active),dates=active.map(x=>x.sale.soldAt).sort();
      const revenueRows=active.filter(x=>x.revenue!=null),unknownRevenueCount=active.length-revenueRows.length;
      const revenue=round(revenueRows.reduce((n,x)=>n+x.revenue,0));
      const gaps=[];
      for(let i=1;i<dates.length;i++)gaps.push(Math.round((Date.parse(dates[i]+'T00:00:00Z')-Date.parse(dates[i-1]+'T00:00:00Z'))/86400000));
      return {customer,salesCount:active.length,transactionCount:transactions.length,firstSale:dates[0]||null,lastSale:dates[dates.length-1]||null,revenue,unknownRevenueCount,averageIntervalDays:gaps.length?round(gaps.reduce((a,b)=>a+b,0)/gaps.length):null,recurring:active.length>=2,transactions,interactions:d.interactions.filter(x=>x.customerId===customer.id).sort((a,b)=>b.at.localeCompare(a.at))};
    });
    const activeProfiles=profiles.filter(p=>p.salesCount>0),allTransactions=profiles.flatMap(p=>p.transactions.filter(x=>x.active));
    const knownRevenue=round(activeProfiles.reduce((n,p)=>n+p.revenue,0));
    const gaps=profiles.flatMap(p=>p.transactions.filter(x=>x.active).map(x=>x.sale.soldAt).sort().reduce((acc,date,i,arr)=>{if(i)acc.push(Math.round((Date.parse(date+'T00:00:00Z')-Date.parse(arr[i-1]+'T00:00:00Z'))/86400000));return acc;},[]));
    const monthly={};
    for(const p of profiles)for(const tx of p.transactions)if(tx.active){const month=String(tx.sale.soldAt||'').slice(0,7);if(!/^\d{4}-\d{2}$/.test(month))continue; // vente sans date : hors historique mensuel
if(!monthly[month])monthly[month]=new Map();monthly[month].set(p.customer.id,(monthly[month].get(p.customer.id)||0)+1);}
    const recurringHistory=Object.keys(monthly).sort().map(month=>({month,count:[...monthly[month].values()].filter(n=>n>=2).length}));
    return {profiles:profiles.sort((a,b)=>b.salesCount-a.salesCount||b.revenue-a.revenue||a.customer.displayName.localeCompare(b.customer.displayName,'fr')),metrics:{buyers:activeProfiles.length,recurringBuyers:activeProfiles.filter(p=>p.recurring).length,sales:allTransactions.length,revenue:knownRevenue,unknownRevenueCount:activeProfiles.reduce((n,p)=>n+p.unknownRevenueCount,0),averageIntervalDays:gaps.length?round(gaps.reduce((a,b)=>a+b,0)/gaps.length):null},recurringHistory,unassignedSales:list.filter(s=>!d.saleLinks[String(s.id)])};
  }
  function csvCell(value,isText=true){
    if(value==null)return '';
    let s=String(value);
    if(isText&&/^[=+\-@\t\r]/.test(s))s="'"+s;
    return '"'+s.replace(/"/g,'""')+'"';
  }
  function toCsv(state,salesApi,sales){
    const d=normalizeState(state,sales),summary=summarize(d,salesApi,sales),rows=[['Type','Acheteur','ID vente','Date','Article','Montant encaissé EUR','Nombre de ventes','Première vente','Dernière vente','Note privée']];
    for(const p of summary.profiles){
      rows.push(['Acheteur',p.customer.displayName,'','','','',p.salesCount,p.firstSale,p.lastSale,p.customer.notes]);
      for(const tx of p.transactions)rows.push(['Vente',p.customer.displayName,tx.sale.id,tx.sale.soldAt,tx.sale.title,tx.revenue==null?'':tx.revenue.toFixed(2).replace('.',','),'','','','']);
      for(const interaction of p.interactions)rows.push(['Interaction',p.customer.displayName,interaction.saleId||'',interaction.at,interaction.type,'','','','',interaction.note]);
    }
    return '\uFEFF'+rows.map(row=>row.map((v,i)=>csvCell(v,i===1||i===2||i===3||i===4||i===9)).join(';')).join('\r\n');
  }
  const api={normalizeCustomer,createCustomer,updateCustomer,normalizeState,assignSale,addInteraction,removeCustomer,summarize,toCsv,TYPES};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.VPCustomerCRM=api;
})(typeof globalThis!=='undefined'?globalThis:this);
