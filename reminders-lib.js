// Rappels quotidiens : normalisation et calcul de la prochaine heure locale.
(function (root) {
  const DEFAULT_TIME = '18:00';
  const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  function normalizeSettings(value) {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return { enabled: source.enabled === true, time: typeof source.time === 'string' && TIME_RE.test(source.time) ? source.time : DEFAULT_TIME };
  }
  function nextAt(now, time) {
    const normalized = normalizeSettings({ enabled: true, time });
    const [hours, minutes] = normalized.time.split(':').map(Number);
    const date = new Date(Number.isFinite(now) ? now : Date.now());
    date.setHours(hours, minutes, 0, 0);
    if (date.getTime() <= now) date.setDate(date.getDate() + 1);
    return date.getTime();
  }
  const api = { DEFAULT_TIME, normalizeSettings, nextAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VPReminders = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
