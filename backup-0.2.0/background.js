// Vinted Relist — service worker
// Rôle : télécharger les photos (images*.vinted.net, cross-origin, impossible
// depuis le content script en MV3) et ouvrir l'onglet de publication.

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'fetchImage') {
    (async () => {
      try {
        const r = await fetch(msg.url);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const blob = await r.blob();
        sendResponse({ ok: true, dataUrl: await blobToDataUrl(blob) });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
    })();
    return true; // réponse asynchrone
  }

  if (msg.type === 'openSellPage') {
    const origin =
      sender.tab && sender.tab.url ? new URL(sender.tab.url).origin : 'https://www.vinted.fr';
    chrome.tabs.create({ url: origin + '/items/new' }).then(() => sendResponse({ ok: true }));
    return true;
  }
});

// Conversion blob -> data URL sans FileReader (par blocs pour éviter le
// dépassement de pile de String.fromCharCode sur les grosses images).
async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(bin)}`;
}
