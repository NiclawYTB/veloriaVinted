// Bouton « Estimer » sur chaque carte en mode Gestion, sous le prix d'achat et l'écart estimé.
// Calcul local (estimate-lib.js) : aucune requête, rien n'est modifié sur Vinted.
(() => {
  const X = self.VPEstimate;
  const $ = (selector, root = document) => root.querySelector(selector);
  const results = new Map(); // id → résultat, gardé tant que le panel est ouvert
  const money = (n) => (Number.isFinite(n) ? n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }) : '—');

  async function data() {
    const d = await chrome.storage.local.get(['vp_cache', 'vp_sales']);
    return { items: d.vp_cache && Array.isArray(d.vp_cache.items) ? d.vp_cache.items : [], sales: Array.isArray(d.vp_sales) ? d.vp_sales : [] };
  }

  function render(box, r) {
    const out = $('.estimate-result', box);
    out.replaceChildren();
    if (!r) return;
    const main = document.createElement('div');
    if (r.ok) {
      main.className = 'estimate-main';
      const b = document.createElement('strong');
      b.textContent = 'Estimation : ' + money(r.est);
      const range = document.createElement('span');
      range.textContent = ' · rapide ' + money(r.quick) + ' · patient ' + money(r.patient);
      main.append(b, range);
      const line = document.createElement('div');
      line.className = 'estimate-meta';
      line.textContent = r.basis + ' · confiance ' + r.conf + (r.gap == null ? '' : ' · ton prix ' + (r.gap > 0 ? '+' : '') + money(r.gap).replace('-', '−'));
      if (r.confWhy.length) line.title = r.confWhy.join(' · ');
      out.append(main, line);
      if (r.gap != null) box.dataset.gap = r.gap > r.est * 0.15 ? 'high' : r.gap < -r.est * 0.15 ? 'low' : 'ok';
    } else {
      main.className = 'estimate-meta';
      main.textContent = r.reason;
      out.append(main);
      delete box.dataset.gap;
    }
    const link = document.createElement('a');
    link.className = 'estimate-link';
    link.href = r.searchUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Comparer sur Vinted ↗';
    out.append(link);
  }

  function decorateCard(card) {
    if ($('.estimate', card)) return;
    const id = String(card.dataset.itemId || '');
    const body = $('.body', card);
    const actions = body && $('.acts', body);
    if (!id || !actions) return;
    const box = document.createElement('div');
    box.className = 'estimate';
    box.dataset.estimateId = id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn estimate-btn';
    btn.dataset.estimate = id;
    btn.textContent = results.has(id) ? 'Réestimer' : 'Estimer';
    const out = document.createElement('div');
    out.className = 'estimate-result';
    out.setAttribute('aria-live', 'polite');
    box.append(btn, out);
    const delta = $('.inventory-delta', body);
    body.insertBefore(box, delta && delta.parentNode === body ? delta.nextSibling : actions);
    render(box, results.get(id));
  }

  const decorate = () => document.querySelectorAll('#grid .card[data-item-id]').forEach(decorateCard);

  $('#grid')?.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-estimate]');
    if (!btn) return;
    event.preventDefault();
    event.stopPropagation();
    const id = btn.dataset.estimate;
    const { items, sales } = await data();
    const item = items.find((it) => String(it.id) === id);
    if (!item) return;
    const r = X.estimateListing(item, items, sales);
    results.set(id, r);
    btn.textContent = 'Réestimer';
    render(btn.closest('.estimate'), r);
  });

  const observer = new MutationObserver(decorate);
  const start = () => { const grid = $('#grid'); if (grid) observer.observe(grid, { childList: true, subtree: true }); decorate(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();