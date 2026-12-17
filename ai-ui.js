// Échange avec une IA : export des annonces (Outils), import de sa réponse, suggestion affichée sur chaque carte.
// L'extension n'envoie rien : l'utilisateur transmet le fichier et colle la réponse lui-même.
(() => {
  const A = self.VPAi;
  const KEY = 'vp_ai_suggestions';
  const $ = (s, r = document) => r.querySelector(s);
  const money = (n) => (Number.isFinite(n) ? n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }) : '—');
  let suggestions = {};
  let items = new Map();

  async function exportText() {
    const d = await chrome.storage.local.get(['vp_cache', 'vp_purchase_costs', 'vp_stock_records', 'vp_listing_tags', 'vp_listing_categories']);
    const list = self.VPPanel ? self.VPPanel.enriched() : (d.vp_cache && d.vp_cache.items) || [];
    return A.buildExport({ items: list, costs: d.vp_purchase_costs || {}, stock: d.vp_stock_records || {}, tags: d.vp_listing_tags || {},
      categories: d.vp_listing_categories || {}, includeCosts: $('#ai-costs').checked });
  }

  $('#ai-export')?.addEventListener('click', async () => {
    $('#tools-menu')?.removeAttribute('open');
    const r = await exportText();
    $('#ai-export-info').textContent = r.count ? r.count + ' annonce(s) dans le fichier, d’après la dernière lecture du panel.' : 'Aucune annonce : clique d’abord sur « Actualiser ».';
    $('#ai-export-dialog').showModal();
  });
  $('#ai-download')?.addEventListener('click', async () => {
    const r = await exportText();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([r.text], { type: 'text/markdown;charset=utf-8' }));
    a.download = 'veloria-annonces-ia-' + r.date + '.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    $('#ai-export-info').textContent = 'Fichier téléchargé : envoie-le à Claude ou ChatGPT.';
  });
  $('#ai-copy')?.addEventListener('click', async () => {
    const r = await exportText();
    try { await navigator.clipboard.writeText(r.text); $('#ai-export-info').textContent = 'Copié : colle-le dans Claude ou ChatGPT.'; }
    catch (_) { $('#ai-export-info').textContent = 'Copie impossible ici : utilise « Télécharger le fichier ».'; }
  });

  $('#ai-import')?.addEventListener('click', () => {
    $('#tools-menu')?.removeAttribute('open');
    $('#ai-import-result').textContent = '';
    $('#ai-import-dialog').showModal();
    $('#ai-reply').focus();
  });
  $('#ai-import-go')?.addEventListener('click', async () => {
    const d = await chrome.storage.local.get(['vp_cache', KEY]);
    const ids = d.vp_cache && Array.isArray(d.vp_cache.items) ? d.vp_cache.items.map((it) => String(it.id)) : [];
    const r = A.parseSuggestions($('#ai-reply').value, ids);
    const out = $('#ai-import-result');
    if (r.error) { out.textContent = r.error; out.classList.add('err'); return; }
    out.classList.remove('err');
    await chrome.storage.local.set({ [KEY]: { ...(d[KEY] || {}), ...r.suggestions } });
    out.textContent = '✓ ' + r.count + ' suggestion(s) importée(s)' + (r.skipped ? ', ' + r.skipped + ' ignorée(s)' : '') + '. Elles s’affichent sur les cartes (💡).';
    $('#ai-reply').value = '';
  });

  function row(label, value, copy) {
    const div = document.createElement('div');
    div.className = 'ai-row';
    const b = document.createElement('b');
    b.textContent = label;
    const v = document.createElement('span');
    v.textContent = value;
    div.append(b, v);
    if (copy) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'link ai-copy';
      btn.dataset.aiCopy = copy;
      btn.textContent = 'Copier';
      div.append(btn);
    }
    return div;
  }

  function decorateCard(card) {
    const id = String(card.dataset.itemId || '');
    const s = suggestions[id];
    const old = $('.ai-sugg', card);
    if (!s) { old?.remove(); return; }
    if (old && old.dataset.at === s.at) return;
    const body = $('.body', card);
    const acts = body && $('.acts', body);
    if (!acts) return;
    const box = document.createElement('details');
    box.className = 'ai-sugg';
    box.dataset.at = s.at;
    box.dataset.aiId = id;
    if (old) { box.open = old.open; old.remove(); }
    const sum = document.createElement('summary');
    sum.textContent = '💡 Suggestion IA';
    box.append(sum);
    const it = items.get(id);
    if (s.conseil) { const p = document.createElement('p'); p.className = 'ai-advice'; p.textContent = s.conseil; box.append(p); }
    if (s.titre) box.append(row('Titre', s.titre, 'titre'));
    if (s.prix != null) box.append(row('Prix', (it && Number.isFinite(it.price) ? money(it.price) + ' → ' : '') + money(s.prix), 'prix'));
    if (s.description) { const r = row('Description', s.description, 'description'); r.classList.add('ai-desc'); box.append(r); }
    const foot = document.createElement('p');
    foot.className = 'ai-foot';
    foot.textContent = 'Republie l’annonce pour mettre ces changements dans le nouveau brouillon. ';
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'link';
    del.dataset.aiDismiss = id;
    del.textContent = 'Ignorer';
    foot.append(del);
    box.append(foot);
    body.insertBefore(box, acts);
  }

  const decorate = () => document.querySelectorAll('#grid .card[data-item-id]').forEach(decorateCard);

  $('#grid')?.addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-ai-copy]');
    const dismiss = e.target.closest('[data-ai-dismiss]');
    if (!copy && !dismiss) return;
    e.preventDefault();
    const id = (copy || dismiss).closest('.ai-sugg').dataset.aiId;
    if (dismiss) {
      const next = { ...suggestions };
      delete next[id];
      await chrome.storage.local.set({ [KEY]: next });
      return;
    }
    const v = suggestions[id] && suggestions[id][copy.dataset.aiCopy];
    try { await navigator.clipboard.writeText(String(v ?? '').replace('.', copy.dataset.aiCopy === 'prix' ? ',' : '.')); copy.textContent = 'Copié ✓'; }
    catch (_) { copy.textContent = 'Copie impossible'; }
    setTimeout(() => { copy.textContent = 'Copier'; }, 1500);
  });

  async function load() {
    const d = await chrome.storage.local.get([KEY, 'vp_cache']);
    suggestions = A.clean(d[KEY]).value;
    items = new Map((d.vp_cache && Array.isArray(d.vp_cache.items) ? d.vp_cache.items : []).map((it) => [String(it.id), it]));
    document.querySelectorAll('#grid .ai-sugg').forEach((n) => { if (!suggestions[n.dataset.aiId]) n.remove(); });
    decorate();
  }
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch[KEY] || ch.vp_cache)) load(); });
  const observer = new MutationObserver(decorate);
  const start = () => { const g = $('#grid'); if (g) observer.observe(g, { childList: true, subtree: true }); load(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();