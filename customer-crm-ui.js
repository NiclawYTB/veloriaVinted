(()=> {
  const P=self.VPCustomerCRM,S=self.VPSales,KEY='vp_customer_crm',SALES='vp_sales';
  const $=s=>document.querySelector(s);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=n=>n==null?'—':new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n);
  const day=v=>v?new Date(v+'T12:00:00').toLocaleDateString('fr-FR'):'—';
  const stamp=v=>v?new Date(v).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'}):'—';
  const today=()=>new Date().toISOString().slice(0,10);
  let state={schemaVersion:1,customers:[],saleLinks:{},interactions:[]},sales=[],selectedId=null,query='',filter='all';
  async function load(){
    const stored=await chrome.storage.local.get([KEY,SALES]);
    sales=S.normalizeCollection(stored[SALES]);
    state=P.normalizeState(stored[KEY],sales);
    if(selectedId&&!state.customers.some(c=>c.id===selectedId))selectedId=null;
    render();
  }
  async function persist(){
    state=P.normalizeState(state,sales);
    await chrome.storage.local.set({[KEY]:state});
    render();
  }
  function metrics(m){
    return '<div class="crm-metrics">'+
      '<div><b>'+m.buyers+'</b><span>Acheteurs identifiés</span></div>'+
      '<div><b>'+m.recurringBuyers+'</b><span>Acheteurs récurrents</span></div>'+
      '<div><b>'+m.sales+'</b><span>Transactions associées</span></div>'+
      '<div><b>'+(m.unknownRevenueCount?'≥ ':'')+money(m.revenue)+'</b><span>Encaissements connus</span></div>'+
      '<div><b>'+(m.averageIntervalDays==null?'—':Math.round(m.averageIntervalDays)+' j')+'</b><span>Intervalle moyen entre achats</span></div>'+
      '</div>';
  }
  function filteredProfiles(profiles){
    return profiles.filter(p=>{
      const match=!query||[p.customer.displayName,p.customer.notes].join(' ').toLocaleLowerCase('fr').includes(query);
      const kind=filter==='all'||(filter==='recurring'&&p.recurring)||(filter==='one-time'&&p.salesCount===1)||(filter==='none'&&p.salesCount===0);
      return match&&kind;
    });
  }
  function customerOptions(selected=''){
    return '<option value="">Choisir un acheteur…</option>'+state.customers.map(c=>'<option value="'+esc(c.id)+'"'+(c.id===selected?' selected':'')+'>'+esc(c.displayName)+'</option>').join('');
  }
  function saleOptions(selected='',customerId=null){
    const available=customerId?sales.filter(s=>state.saleLinks[String(s.id)]===customerId):sales;
    return '<option value="">Choisir une vente…</option>'+available.slice().sort((a,b)=>b.soldAt.localeCompare(a.soldAt)).map(s=>'<option value="'+esc(s.id)+'"'+(s.id===selected?' selected':'')+'>'+esc(s.title||'Article sans nom')+' · '+esc(day(s.soldAt))+' · '+esc(s.id)+'</option>').join('');
  }
  function render(){
    const root=$('#customer-crm-app');if(!root)return;
    const summary=P.summarize(state,S,sales),profiles=filteredProfiles(summary.profiles),selected=summary.profiles.find(p=>p.customer.id===selectedId)||null;
    const history=summary.recurringHistory.map(x=>'<div class="crm-history-row"><span>'+esc(x.month)+'</span><b>'+x.count+'</b></div>').join('');
    root.innerHTML=
      '<header class="crm-header"><div><p class="crm-eyebrow">RELATION CLIENT</p><h2>CRM acheteurs</h2><p class="crm-muted">Historique commercial manuel · données privées sur cet appareil</p></div><button id="crm-export" class="btn" type="button">Exporter CSV</button></header>'+
      metrics(summary.metrics)+
      '<div class="crm-toolbar"><label class="crm-search">Recherche<input id="crm-search" type="search" placeholder="Pseudonyme ou note privée" value="'+esc(query)+'"></label><label>Afficher<select id="crm-filter"><option value="all"'+(filter==='all'?' selected':'')+'>Tous les acheteurs</option><option value="recurring"'+(filter==='recurring'?' selected':'')+'>Récurrents (2+ ventes)</option><option value="one-time"'+(filter==='one-time'?' selected':'')+'>Un seul achat</option><option value="none"'+(filter==='none'?' selected':'')+'>Sans vente associée</option></select></label><span class="crm-muted">'+profiles.length+' résultat(s)</span></div>'+
      '<div class="crm-layout">'+
        '<section class="crm-panel"><div class="crm-panel-head"><h3>Acheteurs</h3><span class="crm-muted">'+summary.profiles.length+' fiche(s)</span></div>'+
          '<div class="crm-table-wrap"><table class="crm-table"><thead><tr><th>Pseudonyme</th><th>Ventes</th><th>CA encaissé</th><th>Fréquence</th><th>Dernière vente</th></tr></thead><tbody>'+
          (profiles.length?profiles.map(p=>'<tr class="'+(p.customer.id===selectedId?'is-selected':'')+'"><td><button class="crm-open" type="button" data-open-customer="'+esc(p.customer.id)+'">'+esc(p.customer.displayName)+'</button>'+(p.recurring?'<small>Récurrent</small>':'')+'</td><td>'+p.salesCount+'</td><td>'+(p.unknownRevenueCount?'≥ ':'')+money(p.revenue)+'</td><td>'+(p.averageIntervalDays==null?'—':Math.round(p.averageIntervalDays)+' j')+'</td><td>'+day(p.lastSale)+'</td></tr>').join(''):'<tr><td colspan="5" class="crm-empty">Aucun acheteur pour ces filtres.</td></tr>')+
          '</tbody></table></div>'+
          '<form id="crm-associate-form" class="crm-associate"><h3>Associer une vente</h3><label>Transaction<select name="saleId" required>'+saleOptions()+'</select></label><label>Acheteur<select name="customerId" required>'+customerOptions()+'</select></label><button class="btn primary" type="submit">Associer la vente</button></form>'+
        '</section>'+
        '<section class="crm-panel crm-editor"><div class="crm-panel-head"><h3>'+(selected?'Fiche acheteur':'Nouvel acheteur')+'</h3>'+(selected?'<span class="crm-muted">'+selected.salesCount+' vente(s)</span>':'')+'</div>'+
          '<form id="crm-customer-form"><label>Pseudonyme ou identifiant<input name="displayName" maxlength="80" required value="'+esc(selected?selected.customer.displayName:'')+'" placeholder="Ex. pseudo_vinted"></label><label>Notes privées<textarea name="notes" maxlength="2000" rows="3" placeholder="Préférences commerciales utiles, suivi…">'+esc(selected?selected.customer.notes:'')+'</textarea></label><div class="crm-actions"><button class="btn primary" type="submit">'+(selected?'Enregistrer les modifications':'Créer la fiche')+'</button>'+(selected?'<button class="btn" id="crm-delete-customer" type="button">Supprimer la fiche</button>':'')+'</div></form>'+
          (selected?
            '<div class="crm-detail"><div class="crm-detail-head"><h3>Historique des transactions</h3><span class="crm-muted">Première : '+day(selected.firstSale)+' · Dernière : '+day(selected.lastSale)+' · Intervalle moyen : '+(selected.averageIntervalDays==null?'—':Math.round(selected.averageIntervalDays)+' j')+'</span></div>'+
            (selected.transactions.length?'<div class="crm-transaction-list">'+selected.transactions.map(tx=>'<article class="crm-transaction"><div><strong>'+esc(tx.sale.title||'Article sans nom')+'</strong><small>'+esc(day(tx.sale.soldAt))+' · '+esc(tx.sale.id)+(S.isCancelled(tx.sale)?' · Annulée':'')+'</small></div><b>'+(tx.revenue==null?'Non encaissé':money(tx.revenue))+'</b><button type="button" class="btn subtle" data-unlink-sale="'+esc(tx.sale.id)+'">Détacher</button></article>').join('')+'</div>':'<p class="crm-empty">Aucune transaction associée.</p>')+
            '<div class="crm-detail-head"><h3>Interactions privées</h3><span class="crm-muted">'+selected.interactions.length+' entrée(s)</span></div>'+
            '<form id="crm-interaction-form" class="crm-interaction-form"><label>Type<select name="type"><option value="note">Note</option><option value="follow_up">Suivi</option><option value="after_sale">Après-vente</option><option value="thanks">Remerciement</option></select></label><label>Transaction liée (facultatif)<select name="saleId">'+saleOptions('',selected.customer.id)+'</select></label><label>Date<input name="date" type="date" value="'+today()+'" required></label><label class="crm-wide">Note privée<textarea name="note" rows="3" maxlength="2000" required placeholder="Compte rendu de l’échange ou note commerciale…"></textarea></label><button class="btn primary" type="submit">Ajouter au journal</button></form>'+
            (selected.interactions.length?'<div class="crm-interactions">'+selected.interactions.map(x=>'<article><div><b>'+esc({note:'Note',follow_up:'Suivi',after_sale:'Après-vente',thanks:'Remerciement'}[x.type]||'Note')+'</b><time>'+stamp(x.at)+'</time></div><p>'+esc(x.note)+'</p>'+(x.saleId?'<small>Transaction : '+esc(x.saleId)+'</small>':'')+'</article>').join('')+'</div>':'<p class="crm-empty">Aucune interaction enregistrée.</p>')
            +'</div>'
          :'<p class="crm-empty">Sélectionne un acheteur pour consulter son historique, ou crée une fiche.</p>')+
        '</section>'+
      '</div>'+
      '<section class="crm-panel crm-recurring"><div class="crm-panel-head"><h3>Évolution des acheteurs récurrents</h3><span class="crm-muted">Acheteurs ayant réalisé au moins 2 ventes dans le même mois</span></div>'+
      (history?'<div class="crm-history">'+history+'</div>':'<p class="crm-empty">Les données apparaîtront lorsque des ventes seront associées.</p>')+'</section>'+
      '<p id="crm-message" class="crm-message" role="status" aria-live="polite"></p>';
    $('#crm-search').addEventListener('input',e=>{query=e.target.value.toLocaleLowerCase('fr').trim();const pos=e.target.selectionStart;render();const input=$('#crm-search');input.focus();input.setSelectionRange(pos,pos);});
    $('#crm-filter').addEventListener('change',e=>{filter=e.target.value;render();});
    root.querySelectorAll('[data-open-customer]').forEach(b=>b.addEventListener('click',()=>{selectedId=b.dataset.openCustomer;render();}));
    $('#crm-customer-form').addEventListener('submit',saveCustomer);
    $('#crm-associate-form').addEventListener('submit',associateSale);
    $('#crm-export').addEventListener('click',exportCsv);
    $('#crm-delete-customer')?.addEventListener('click',deleteCustomer);
    $('#crm-interaction-form')?.addEventListener('submit',saveInteraction);
    root.querySelectorAll('[data-unlink-sale]').forEach(b=>b.addEventListener('click',()=>unlinkSale(b.dataset.unlinkSale)));
  }
  async function saveCustomer(e){
    e.preventDefault();const raw=Object.fromEntries(new FormData(e.currentTarget).entries());
    try{
      if(selectedId){state.customers=state.customers.map(c=>c.id===selectedId?P.updateCustomer(c,raw):c);}
      else{const id=crypto.randomUUID();state.customers.push(P.createCustomer(raw,id));selectedId=id;}
      await persist();
    }catch(err){message(err.message,true);}
  }
  async function associateSale(e){
    e.preventDefault();const raw=Object.fromEntries(new FormData(e.currentTarget).entries());
    try{state=P.assignSale(state,raw.saleId,raw.customerId,sales);selectedId=raw.customerId;await persist();message('Transaction associée à la fiche acheteur.');}
    catch(err){message(err.message,true);}
  }
  async function saveInteraction(e){
    e.preventDefault();const raw=Object.fromEntries(new FormData(e.currentTarget).entries()),date=raw.date;
    try{state=P.addInteraction(state,{customerId:selectedId,saleId:raw.saleId,type:raw.type,note:raw.note},sales,crypto.randomUUID(),date+'T12:00:00.000Z');await persist();message('Interaction ajoutée au journal privé.');}
    catch(err){message(err.message,true);}
  }
  async function deleteCustomer(){
    if(!selectedId||!confirm('Supprimer cette fiche acheteur et ses notes CRM ? Les ventes resteront dans l’historique, sans acheteur associé.'))return;
    try{state=P.removeCustomer(state,selectedId,sales);selectedId=null;await persist();message('Fiche supprimée. Les ventes historiques sont conservées.');}
    catch(err){message(err.message,true);}
  }
  async function unlinkSale(saleId){
    try{state=P.assignSale(state,saleId,null,sales);await persist();message('Transaction détachée de cet acheteur.');}
    catch(err){message(err.message,true);}
  }
  function message(value,error=false){const el=$('#crm-message');if(el){el.textContent=value;el.className=error?'crm-message is-error':'crm-message';}}
  function exportCsv(){
    const csv=P.toCsv(state,S,sales),blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='veloria-crm-acheteurs-'+today()+'.csv';a.hidden=true;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
  }
  document.addEventListener('vp:tab',e=>{if(e.detail?.tab==='customers')load();});
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&['vp_customer_crm','vp_sales'].some(key=>changes[key]))load();});
  load();
})();
