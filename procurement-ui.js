// Interface d'approvisionnement. Données privées conservées uniquement dans chrome.storage.local.
(() => {
  const P = self.VPProcurement, KEY = 'vp_procurement';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const eur = v => Number(v || 0).toLocaleString('fr-FR',{style:'currency',currency:'EUR'});
  let data = P.normalizeData(null), sales = [], items = [], costs = {}, stock = {};
  let lastSupplier = ''; // présélectionné dans « Enregistrer un lot » (sinon le formulaire était bloqué sans message)
  async function load() {
    const s = await chrome.storage.local.get([KEY,'vp_sales','vp_cache','vp_purchase_costs','vp_stock_records']);
    data = P.normalizeData(s[KEY]); sales = Array.isArray(s.vp_sales) ? s.vp_sales : [];
    items = s.vp_cache && Array.isArray(s.vp_cache.items) ? s.vp_cache.items : [];
    costs = s.vp_purchase_costs || {}; stock = s.vp_stock_records || {};
    render();
  }
  const itemMap = () => {
    const map = new Map(items.map(x => [String(x.id),x]));
    Object.keys(stock).forEach(id => { if (!map.has(id)) map.set(id,{id,title:'Article du stock'}); });
    return [...map.values()];
  };
  function render() {
    const root = $('#procurement-app'); if (!root) return;
    const stats = P.summarize(data,sales,self.VPSales,costs);
    const spent = stats.reduce((n,x)=>n+x.spent,0), profit = stats.reduce((n,x)=>n+x.profit,0);
    const linked = Object.keys(data.links).length;
    root.innerHTML = `
      <header class="procurement-header"><div><p class="eyebrow">PILOTAGE DES ACHATS</p><h2>Approvisionnement</h2><p class="muted">Tes fournisseurs, tes lots et la rentabilité réelle des articles sourcés.</p></div><button id="procurement-export" class="btn" type="button">Exporter CSV</button></header>
      <section class="procurement-metrics">
        <article class="procurement-metric"><span>Fournisseurs</span><strong>${data.suppliers.length}</strong></article>
        <article class="procurement-metric"><span>Achats enregistrés</span><strong>${eur(spent)}</strong></article>
        <article class="procurement-metric"><span>Bénéfice attribué</span><strong>${eur(profit)}</strong></article>
        <article class="procurement-metric"><span>Articles rattachés</span><strong>${linked}</strong></article>
      </section>
      <div class="procurement-grid">
        <section class="procurement-card"><div class="procurement-card-head"><div><h3>Fournisseurs</h3><p class="muted">Tes sources d’achat, avec leurs coordonnées et notes privées.</p></div></div>
          <form id="procurement-supplier-form" class="procurement-form">
            <label>Nom du fournisseur<input name="name" maxlength="120" required placeholder="Ex. Brocante du centre"></label>
            <label>Contact<input name="contact" maxlength="180" placeholder="Nom du contact"></label>
            <label>Email<input name="email" type="email" maxlength="180" placeholder="contact@exemple.fr"></label>
            <label>Téléphone<input name="phone" maxlength="80" placeholder="06…"></label>
            <label class="wide">Notes privées<textarea name="notes" maxlength="2000" rows="2" placeholder="Qualité des lots, conditions, habitudes…"></textarea></label>
            <button class="btn primary" type="submit">Ajouter le fournisseur</button>
          </form>
          <div class="procurement-list">${stats.length ? stats.map(x=>`<article class="procurement-supplier"><div class="procurement-supplier-main"><strong>${esc(x.supplier.name)}</strong><span class="muted">${esc(x.supplier.contact || x.supplier.email || x.supplier.phone || 'Aucune coordonnée')}</span><small>${x.lotCount} lot(s) · ${x.itemCount} article(s) · ${eur(x.spent)} dépensés</small>${x.supplier.notes ? `<p>${esc(x.supplier.notes)}</p>` : ''}</div><div class="procurement-result"><strong>${eur(x.profit)}</strong><span class="muted">bénéfice connu</span><b>${x.roiPercent == null ? 'ROI —' : 'ROI ' + x.roiPercent.toLocaleString('fr-FR') + ' %'}</b></div><button class="btn subtle" type="button" data-remove-supplier="${esc(x.supplier.id)}" title="Supprimer le fournisseur">Supprimer</button></article>`).join('') : '<p class="empty">Aucun fournisseur. Ajoute ta première source d’achat.</p>'}</div>
        </section>
        <section class="procurement-card"><h3>Enregistrer un lot</h3><p class="muted">Un achat groupé, associé à un fournisseur et aux articles concernés. Le prix d’achat par article reste dans le stock existant.</p>
          <form id="procurement-lot-form" class="procurement-form">
            <label>Fournisseur<select name="supplierId" required>${supplierOptions(data.suppliers.some((x) => x.id === lastSupplier) ? lastSupplier : data.suppliers.length === 1 ? data.suppliers[0].id : '')}</select></label>
            <label>Date d’achat<input name="date" type="date" required value="${new Date().toISOString().slice(0,10)}"></label>
            <label>Montant total du lot (€)<input name="totalCost" inputmode="decimal" required placeholder="Ex. 85,00"></label>
            <label>Articles du lot<select name="itemIds" multiple required size="5">${itemOptions()}</select><small class="muted">Maintiens Ctrl / Cmd pour sélectionner plusieurs articles.</small></label>
            <label class="wide">Notes du lot<textarea name="notes" maxlength="1000" rows="2" placeholder="Composition, lieu, conditions…"></textarea></label>
            <button class="btn primary" type="submit" ${data.suppliers.length ? '' : 'disabled'}>Enregistrer le lot</button>
          </form>
          <div class="procurement-lots"><h3>Historique des lots</h3>${data.lots.length ? [...data.lots].sort((a,b)=>b.date.localeCompare(a.date)).map(l=>{const s=data.suppliers.find(x=>x.id===l.supplierId);return `<article class="procurement-lot"><div><strong>${esc(s?s.name:'Fournisseur')}</strong><small>${esc(l.date)} · ${l.itemIds.length} article(s)</small>${l.notes ? `<p>${esc(l.notes)}</p>` : ''}</div><b>${eur(l.totalCost)}</b></article>`}).join('') : '<p class="empty">Aucun lot enregistré.</p>'}</div>
        </section>
      </div>
      <section class="procurement-card procurement-associations"><div class="procurement-card-head"><div><h3>Sources des articles</h3><p class="muted">Associe le stock existant à un fournisseur sans ressaisir son coût d’achat.</p></div></div>
        <div class="procurement-table-wrap"><table class="procurement-table"><thead><tr><th>Article / SKU</th><th>Prix d’achat existant</th><th>Fournisseur</th><th>Lot</th><th></th></tr></thead><tbody>${itemMap().length ? itemMap().map(item=>{const id=String(item.id),record=stock[id]||{},link=data.links[id]||{},lotOptions=data.lots.filter(l=>l.supplierId===link.supplierId).map(l=>`<option value="${esc(l.id)}" ${link.lotId===l.id?'selected':''}>${esc(l.date)} · ${eur(l.totalCost)}</option>`).join('');return `<tr data-procurement-item="${esc(id)}"><td><strong>${esc(item.title||'Article')}</strong><small>${esc(record.sku||'VL-'+id)}</small></td><td>${Object.prototype.hasOwnProperty.call(costs,id)?eur(costs[id]):'Non renseigné'}</td><td><select data-link-supplier><option value="">Non attribué</option>${supplierOptions(link.supplierId)}</select></td><td><select data-link-lot><option value="">Sans lot</option>${lotOptions}</select></td><td><button class="btn subtle" type="button" data-save-link>Enregistrer</button></td></tr>`}).join('') : '<tr><td colspan="5" class="muted">Aucun article en cache ou en stock. Actualise les annonces ou crée une fiche stock.</td></tr>'}</tbody></table></div>
      </section>`;
    $('#procurement-export')?.addEventListener('click', exportCsv);
    $('#procurement-supplier-form')?.addEventListener('submit', addSupplier);
    $('#procurement-lot-form')?.addEventListener('submit', addLot);
    root.querySelectorAll('[data-save-link]').forEach(b=>b.addEventListener('click',saveLink));
    root.querySelectorAll('[data-remove-supplier]').forEach(b=>b.addEventListener('click',removeSupplier));
    root.querySelectorAll('[data-link-supplier]').forEach(s=>s.addEventListener('change',e=>{const row=e.target.closest('tr');const lot=row.querySelector('[data-link-lot]');lot.innerHTML='<option value="">Sans lot</option>'+data.lots.filter(l=>l.supplierId===e.target.value).map(l=>'<option value="'+esc(l.id)+'">'+esc(l.date)+' · '+eur(l.totalCost)+'</option>').join('');}));
  }
  function supplierOptions(selected='') { return '<option value="">Choisir…</option>'+data.suppliers.map(s=>'<option value="'+esc(s.id)+'" '+(s.id===selected?'selected':'')+'>'+esc(s.name)+'</option>').join(''); }
  function itemOptions() { return itemMap().map(x=>'<option value="'+esc(x.id)+'">'+esc((stock[String(x.id)]||{}).sku||'VL-'+x.id)+' · '+esc(x.title||'Article')+'</option>').join(''); }
  async function persist() { await chrome.storage.local.set({[KEY]:P.normalizeData(data)}); data=P.normalizeData(data); render(); }
  async function addSupplier(e) { e.preventDefault();const f=e.currentTarget,d=Object.fromEntries(new FormData(f).entries());try{const sup=P.createSupplier(d,crypto.randomUUID());data.suppliers.push(sup);lastSupplier=sup.id;await persist();}catch(err){show(err.message,true);} }
  async function addLot(e) { e.preventDefault();const f=e.currentTarget,d=Object.fromEntries(new FormData(f).entries());d.itemIds=[...f.elements.itemIds.selectedOptions].map(x=>x.value);try{const lot=P.createLot(d,crypto.randomUUID());if(data.lots.some(x=>x.id===lot.id))throw Error('Identifiant de lot déjà utilisé.');for(const itemId of lot.itemIds){const existing=data.links[itemId];if(existing&&(existing.supplierId!==lot.supplierId||existing.lotId)){throw Error('Un article est déjà rattaché à une autre source ou à un autre lot. Modifie son attribution dans « Sources des articles » avant de continuer.');}}data.lots.push(lot);for(const itemId of lot.itemIds)data.links[itemId]={supplierId:lot.supplierId,lotId:lot.id};await persist();}catch(err){show(err.message,true);} }
  async function saveLink(e) { const row=e.currentTarget.closest('tr'),itemId=row.dataset.procurementItem,supplierId=row.querySelector('[data-link-supplier]').value,lotId=row.querySelector('[data-link-lot]').value;try{if(!supplierId){delete data.links[itemId];await persist();return;}data=P.assignItem(data,itemId,supplierId,lotId||null);await persist();show('Source d’approvisionnement enregistrée.');}catch(err){show(err.message,true);} }
  async function removeSupplier(e) { const id=e.currentTarget.dataset.removeSupplier;if(Object.values(data.links).some(x=>x.supplierId===id)){show('Réattribue ou détache les articles avant de supprimer ce fournisseur.',true);return;}if(data.lots.some(x=>x.supplierId===id)){show('Supprime ou archive les lots associés avant de supprimer ce fournisseur.',true);return;}if(!confirm('Supprimer ce fournisseur ?'))return;data.suppliers=data.suppliers.filter(x=>x.id!==id);await persist(); }
  function show(message,error=false){const n=$('#msg');if(n){n.hidden=false;n.className=error?'msg':'msg info';n.textContent=message;}}
  async function exportCsv(){const s=await chrome.storage.local.get('vp_sales');const csv=P.toCsv(data,s.vp_sales||[],self.VPSales,costs);const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='veloria-approvisionnement-'+new Date().toISOString().slice(0,10)+'.csv';a.click();URL.revokeObjectURL(url);}
  document.addEventListener('vp:tab',e=>{if(e.detail?.tab==='procurement')load();});
  chrome.storage.onChanged.addListener((changes, area)=>{if(area==='local'&&['vp_procurement','vp_sales','vp_cache','vp_purchase_costs','vp_stock_records'].some(key=>changes[key]))load();});
  load();
})();
