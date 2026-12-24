// Sauvegarde complète : export, import avec aperçu, et annulation du dernier import.
// Tout reste local : le fichier est téléchargé ou lu sur cet appareil, rien n'est envoyé.
(() => {
  const B = self.VPBackup;
  const RESTORE_KEY = 'vp_restore_point';
  const $ = (id) => document.getElementById(id);
  let pending = null; // sauvegarde lue, en attente de confirmation

  function say(text, error = false) {
    const node = $('msg');
    if (!node) return;
    node.hidden = false;
    node.className = error ? 'msg' : 'msg info';
    node.textContent = text;
  }

  function download(content, filename) {
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const version = () => { try { return chrome.runtime.getManifest().version; } catch (_) { return ''; } };
  const closeMenu = () => { const menu = $('tools-menu'); if (menu) menu.open = false; };

  async function refreshUndo() {
    const stored = await chrome.storage.local.get(RESTORE_KEY);
    const point = stored[RESTORE_KEY];
    const button = $('undo-import');
    if (!button) return;
    button.hidden = !point;
    if (point && point.at) button.title = 'Remet les données telles qu’elles étaient avant l’import du ' + new Date(point.at).toLocaleString('fr-FR');
  }

  $('export-full-backup')?.addEventListener('click', async () => {
    closeMenu();
    const stored = await chrome.storage.local.get(B.KEYS);
    const date = new Date().toISOString().slice(0, 10);
    download(B.createFullBackup(stored, { extensionVersion: version() }), 'veloria-sauvegarde-complete-' + date + '.json');
    document.dispatchEvent(new CustomEvent('vp:backup-done')); // date notée par health-ui.js
    const notes = B.exportNotes(stored);
    say('Sauvegarde complète téléchargée : prix d’achat, stock, ventes, objectifs, assistant de prix et préférences. Elle ne contient ni tes annonces ni tes identifiants Vinted.' +
      (notes.kept.length ? ' Entrées illisibles gardées telles quelles : ' + notes.kept.map((n) => n.label + ' (' + n.kept + ')').join(', ') + '.' : '') +
      (notes.lost.length ? ' Attention, pas dans le fichier car vides, illisibles ou en double : ' + notes.lost.map((n) => n.label + (n.invalid ? ' (en entier)' : ' (' + n.skipped + ')')).join(', ') + '.' : ''), notes.lost.length > 0);
  });

  $('import-full-backup')?.addEventListener('click', () => { closeMenu(); $('full-backup-file')?.click(); });

  $('full-backup-file')?.addEventListener('change', async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return say('Fichier trop volumineux : limite de 10 Mo.', true);
    try {
      const parsed = B.parseFullBackup(await file.text());
      const current = await chrome.storage.local.get(B.KEYS);
      pending = parsed;
      showPreview(parsed, B.compare(current, parsed.data));
    } catch (error) {
      say(error.message || 'Impossible de lire cette sauvegarde.', true);
    }
  });

  function showPreview(parsed, rows) {
    const list = $('backup-preview');
    list.replaceChildren();
    for (const row of rows) {
      const li = document.createElement('li');
      const { skipped = 0, kept = 0 } = parsed.sections.find((s) => s.key === row.key) || {};
      li.textContent = row.label + ' : ' + row.currentCount + ' → ' + row.incomingCount +
        (row.changed ? '' : ' (identique)') + (kept ? ' · dont ' + kept + (kept > 1 ? ' illisibles, gardées telles quelles' : ' illisible, gardée telle quelle') : '') + (skipped ? ' · ' + skipped + ' entrée(s) invalide(s) ignorée(s)' : '');
      if (row.changed) li.className = 'changed';
      list.append(li);
    }
    const date = parsed.exportedAt ? new Date(parsed.exportedAt) : null;
    $('backup-date').textContent = date && !Number.isNaN(date.getTime()) ? 'Sauvegarde du ' + date.toLocaleString('fr-FR') + '.' : 'Date de la sauvegarde inconnue.';
    $('backup-dialog').returnValue = ''; // Échap après un import précédent ne doit pas réimporter
    $('backup-dialog').showModal();
  }

  $('backup-dialog')?.addEventListener('close', async () => {
    const dialog = $('backup-dialog');
    const data = pending && pending.data;
    pending = null;
    if (dialog.returnValue !== 'import' || !data) return;
    const keys = Object.keys(data);
    const current = await chrome.storage.local.get(keys);
    // Point de restauration écrit AVANT de remplacer quoi que ce soit.
    await chrome.storage.local.set({ [RESTORE_KEY]: B.restorePoint(current, keys) });
    await chrome.storage.local.set(data);
    say('Import terminé. Le panel se recharge…');
    setTimeout(() => location.reload(), 600);
  });

  $('undo-import')?.addEventListener('click', async () => {
    closeMenu();
    const stored = await chrome.storage.local.get(RESTORE_KEY);
    const point = stored[RESTORE_KEY];
    if (!point || !point.data) return refreshUndo();
    if (!confirm('Annuler le dernier import et remettre les données telles qu’elles étaient avant ?')) return;
    const toSet = {}; const toRemove = [];
    for (const [key, value] of Object.entries(point.data)) {
      if (!B.KEYS.includes(key)) continue;
      if (value === null) toRemove.push(key); else toSet[key] = value;
    }
    if (toRemove.length) await chrome.storage.local.remove(toRemove);
    if (Object.keys(toSet).length) await chrome.storage.local.set(toSet);
    await chrome.storage.local.remove(RESTORE_KEY);
    say('Dernier import annulé. Le panel se recharge…');
    setTimeout(() => location.reload(), 600);
  });

  refreshUndo();
})();
