// Onglets du panel : une rubrique visible à la fois. Chargé en dernier.
// Événements : « vp:tab » (rubrique affichée) pour les modules, « vp:go » (aller quelque part) depuis l'Accueil.
(() => {
  const TABS = ['home', 'listings', 'analytics', 'operations', 'lbc', 'replies', 'sales', 'customers', 'expenses', 'procurement', 'pricing'];
  let current = null;
  let hidden = new Set(); // onglets des modules non activés dans « Mon activité » (Accueil)
  const D = self.VPDashboard;
  const shown = () => TABS.filter((t) => !hidden.has(t));

  function setTab(tab) {
    if (!TABS.includes(tab) || hidden.has(tab)) tab = 'home';
    if (tab === current) return;
    current = tab;
    document.body.dataset.tab = tab;
    document.querySelectorAll('.tabs [data-tab]').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      // Barre plus large que l'écran : l'onglet choisi (en-tête, Accueil, clavier) reste visible.
      if (on) { const bar = b.parentElement, left = b.offsetLeft - bar.offsetLeft; if (left < bar.scrollLeft || left + b.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = left - (bar.clientWidth - b.offsetWidth) / 2; }
    });
    document.querySelectorAll('.sites [data-site]').forEach((b) => b.classList.toggle('on', (b.dataset.site === 'lbc') === (tab === 'lbc')));
    document.querySelectorAll('.pane[data-pane]').forEach((p) => p.classList.toggle('on', p.dataset.pane === tab));
    if (tab === 'pricing') { const d = document.getElementById('pricing-assistant'); if (d) d.open = true; }
    document.dispatchEvent(new CustomEvent('vp:tab', { detail: { tab } }));
    window.scrollTo({ top: 0 });
  }

  document.querySelector('.tabs')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b) setTab(b.dataset.tab);
  });

  // « Vinted / Leboncoin » dans l'en-tête : raccourcis vers l'Accueil et l'onglet Leboncoin.
  document.querySelector('.sites')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-site]');
    if (b && !b.classList.contains('on')) setTab(b.dataset.site === 'lbc' ? 'lbc' : 'home');
  });

  // Flèches gauche / droite pour passer d'un onglet à l'autre au clavier.
  document.querySelector('.tabs')?.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const list = shown();
    const i = list.indexOf(current);
    const next = list[(i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length];
    setTab(next);
    document.querySelector('.tabs [data-tab="' + next + '"]')?.focus();
  });

  document.addEventListener('vp:go', (e) => {
    const go = e.detail || {};
    setTab(go.tab);
    if (go.status != null || go.manage != null) document.dispatchEvent(new CustomEvent('vp:filter', { detail: { status: go.status, manage: go.manage } }));
    // Bloc précis dans l'onglet : placé sous l'en-tête et la barre d'onglets, qui restent collés en haut.
    const target = go.anchor && document.getElementById(go.anchor);
    if (target) requestAnimationFrame(() => {
      const bars = [...document.querySelectorAll('.top, .tabs')].filter((x) => getComputedStyle(x).position === 'sticky').reduce((n, x) => n + x.offsetHeight, 0);
      window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - bars - 12 });
    });
  });

  async function applyModules() {
    if (!D || !D.modules) return;
    const d = await chrome.storage.local.get(D.MODULE_KEYS);
    hidden = new Set(D.hiddenTabs(D.modules(d.vp_modules, d)));
    document.querySelectorAll('.tabs [data-tab]').forEach((b) => { b.hidden = hidden.has(b.dataset.tab); });
    if (hidden.has(current)) setTab('home');
  }
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.vp_modules) applyModules(); });

  setTab('home');
  applyModules();
})();
