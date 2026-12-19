// Onglets du panel : une rubrique visible à la fois. Chargé en dernier.
// Événements : « vp:tab » (rubrique affichée) pour les modules, « vp:go » (aller quelque part) depuis l'Accueil.
(() => {
  const TABS = ['home', 'listings', 'analytics', 'operations', 'sales', 'customers', 'expenses', 'procurement', 'pricing'];
  let current = null;

  function setTab(tab) {
    if (!TABS.includes(tab)) tab = 'home';
    if (tab === current) return;
    current = tab;
    document.body.dataset.tab = tab;
    document.querySelectorAll('.tabs [data-tab]').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll('.pane[data-pane]').forEach((p) => p.classList.toggle('on', p.dataset.pane === tab));
    if (tab === 'pricing') { const d = document.getElementById('pricing-assistant'); if (d) d.open = true; }
    document.dispatchEvent(new CustomEvent('vp:tab', { detail: { tab } }));
    window.scrollTo({ top: 0 });
  }

  document.querySelector('.tabs')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (b) setTab(b.dataset.tab);
  });

  // Flèches gauche / droite pour passer d'un onglet à l'autre au clavier.
  document.querySelector('.tabs')?.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = TABS.indexOf(current);
    const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
    setTab(next);
    document.querySelector('.tabs [data-tab="' + next + '"]')?.focus();
  });

  document.addEventListener('vp:go', (e) => {
    const go = e.detail || {};
    setTab(go.tab);
    if (go.status != null || go.manage != null) document.dispatchEvent(new CustomEvent('vp:filter', { detail: { status: go.status, manage: go.manage } }));
  });

  setTab('home');
})();
