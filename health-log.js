// Diagnostic : capture des erreurs du panel, chargée avant les autres modules pour voir aussi leurs erreurs de démarrage.
// Rien ne sort du navigateur : 20 erreurs au plus, expurgées par VPHealth, dans vp_health.
(() => {
  const H = self.VPHealth, KEY = 'vp_health', MAX_WRITES = 60;
  let writes = 0;
  // Un enregistrement à la fois : relire avant d'écrire (health-ui.js passe par ici aussi).
  let queue = Promise.resolve();
  const update = (fn) => {
    const run = queue.then(async () => {
      const cur = H.cleanHealth((await chrome.storage.local.get(KEY))[KEY]);
      await chrome.storage.local.set({ [KEY]: fn(cur) });
    });
    queue = run.catch(() => {}); // un échec ne bloque pas les suivants
    return run;
  };
  self.VPHealthStore = { KEY, update };

  function note(error, where) {
    if (writes >= MAX_WRITES) return; // une erreur en boucle ne remplit pas le disque
    writes++;
    try {
      let version = '';
      try { version = chrome.runtime.getManifest().version; } catch (_) { /* extension rechargée */ }
      const entry = H.describeError(error, where, Date.now(), version);
      if (entry) update((h) => ({ ...h, errors: H.addError(h.errors, entry) })).catch(() => {}); // jamais d'erreur dans la capture d'erreurs
    } catch (_) { /* idem */ }
  }
  self.addEventListener('error', (e) => {
    if (!e.message || /^ResizeObserver loop/.test(e.message)) return; // sans conséquence, très fréquent
    note(e.error || e.message, { file: e.filename, line: e.lineno });
  });
  self.addEventListener('unhandledrejection', (e) => note(e.reason, null));
})();
