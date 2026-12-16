(()=> {
const G=self.VPGoals,S=self.VPSales,KEY='vp_monthly_goals',SALES='vp_sales';
const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n);
const currentMonth=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')};
let month=currentMonth(),goals={},sales=[];
async function load(){const d=await chrome.storage.local.get([KEY,SALES]);goals=G.normalizeGoals(d[KEY]);sales=S.normalizeCollection(d[SALES]);render()}
function progressCard(title,p,format){
 if(!p)return '<article class="goal-card"><h3>'+title+'</h3><p class="goal-muted">Aucun objectif défini.</p></article>';
 return '<article class="goal-card"><div class="goal-card-head"><h3>'+title+'</h3><b>'+format(p.actual)+' / '+format(p.target)+'</b></div><progress max="100" value="'+p.percent+'" aria-label="Progression '+esc(title)+'"></progress><div class="goal-meta"><span>'+p.percent+' % atteint</span><span>'+(p.remaining>0?'Reste '+format(p.remaining):'Objectif atteint')+'</span></div></article>';
}
function render(){
 const root=$('#goals-app');if(!root)return;
 const saved=goals[month]||{sales:null,revenue:null,profit:null},summary=G.summarizeMonth(sales,month,S),result=G.evaluate(summary,saved);
 root.innerHTML='<div class="goals-head"><div><h2>Objectifs mensuels</h2><p class="goal-muted">Progression calculée à partir des ventes réellement enregistrées.</p></div><label class="goal-month">Mois <input id="goal-month" type="month" value="'+esc(month)+'"></label></div>'+
 '<div class="goals-summary"><div class="goal-card"><b>'+summary.salesCount+'</b><span>Ventes enregistrées</span></div><div class="goal-card"><b>'+money(summary.revenue)+'</b><span>Chiffre d’affaires encaissé</span></div><div class="goal-card"><b>'+(summary.profit==null?'Incomplet':money(summary.profit))+'</b><span>Bénéfice des ventes complètes</span></div></div>'+
 '<div class="goals-progress">'+progressCard('Nombre de ventes',result.sales,n=>String(n))+progressCard('Chiffre d’affaires encaissé',result.revenue,money)+progressCard('Bénéfice',result.profit,money)+'</div>'+
 (result.profitIncomplete?'<p class="goal-warning" role="status">Le bénéfice est incomplet : au moins une vente de ce mois n’a pas tous ses coûts et frais renseignés. La progression de l’objectif de bénéfice est suspendue pour éviter un total trompeur.</p>':'')+
 '<form id="goal-form" class="goal-form"><h3>Configurer les objectifs de '+esc(month)+'</h3><label>Nombre de ventes<input name="sales" type="number" min="1" max="1000000000" step="1" value="'+(saved.sales??'')+'" placeholder="Ex. 10"></label><label>Chiffre d’affaires (€)<input name="revenue" type="number" min="0.01" step="0.01" value="'+(saved.revenue??'')+'" placeholder="Ex. 500"></label><label>Bénéfice (€)<input name="profit" type="number" min="0.01" step="0.01" value="'+(saved.profit??'')+'" placeholder="Ex. 150"></label><div class="goal-actions"><span id="goal-message" class="goal-muted" role="status"></span><button class="btn primary" type="submit">Enregistrer les objectifs</button></div><p class="goal-muted goal-wide">Laisse un champ vide si tu ne souhaites pas suivre cet indicateur. Les données restent sur cet appareil.</p></form>';
 $('#goal-month').addEventListener('change',e=>{if(!G.validMonth(e.target.value))return;month=e.target.value;render()});
 $('#goal-form').addEventListener('submit',save);
}
async function save(e){
 e.preventDefault();const f=e.currentTarget,raw=Object.fromEntries(new FormData(f).entries());let goal;
 try{goal=G.normalizeGoal(raw,month)}catch(err){$('#goal-message').textContent=err.message;return}
 const next={...goals};if(goal)next[month]=goal;else delete next[month];
 goals=G.normalizeGoals(next);await chrome.storage.local.set({[KEY]:goals});render();
}
$('#goals-toggle')?.addEventListener('click',async()=>{
 const on=!document.body.classList.contains('goals-mode');
 document.body.classList.remove('sales-mode');$('#sales-app').hidden=true;$('#sales-toggle').classList.remove('on');$('#sales-toggle').setAttribute('aria-pressed','false');
 document.body.classList.toggle('goals-mode',on);$('#goals-app').hidden=!on;$('#goals-toggle').classList.toggle('on',on);$('#goals-toggle').setAttribute('aria-pressed',String(on));
 if(on)await load();
});
chrome.storage.onChanged.addListener((ch,area)=>{if(area!=='local'||!document.body.classList.contains('goals-mode'))return;if(ch[SALES]){sales=S.normalizeCollection(ch[SALES].newValue);render()}if(ch[KEY]){goals=G.normalizeGoals(ch[KEY].newValue);render()}});
})();
