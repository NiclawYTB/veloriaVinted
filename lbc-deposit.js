// Page « Déposer une annonce » de leboncoin.fr : un petit volet avec les textes et photos préparés dans Veloria.
// Il ne lance AUCUNE requête vers Leboncoin, ne clique sur aucun bouton du site et ne valide rien :
// chaque champ est rempli sur ton clic, et c'est toi qui déposes l'annonce.
(() => {
  if (window.top !== window) return;
  const send = (msg) => chrome.runtime.sendMessage(msg).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
  const TEXT_TYPES = new Set(['text', 'search', 'number', 'tel', '']);
  const isField = (el) => !!el && !el.disabled && !el.readOnly && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && TEXT_TYPES.has((el.getAttribute('type') || '').toLowerCase())));
  let last = null; // dernier champ du site où tu as cliqué

  document.addEventListener('focusin', (e) => { if (isField(e.target)) last = e.target; }, true);

  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const number = (v) => { const t = String(v).replace(/[^\d,.]/g, '').replace(',', '.'); return t ? Number(t) : NaN; };
  let sure = null; // champ déjà rempli : un second clic confirme le remplacement

  async function insert(value, isPrice) {
    const el = last && last.isConnected && shown(last) ? last : null; // une étape précédente peut rester cachée dans la page
    if (!el) { last = null; return 'Clique d’abord dans le champ du formulaire, puis sur Insérer.'; }
    const before = el.value;
    if (before.trim() && before !== value && !(sure && sure.el === el && sure.value === value)) {
      sure = { el, value };
      return `Ce champ contient déjà « ${before.trim().slice(0, 40)} ». Reclique sur Insérer pour le remplacer.`;
    }
    sure = null;
    const max = el.maxLength;
    if (max > 0 && value.length > max) return `Trop long : ce champ accepte ${max} caractères, ton texte en fait ${value.length}. Raccourcis-le puis colle-le.`;
    const text = el.type === 'number' ? value.replace(',', '.') : value;
    const write = (v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    el.focus();
    last = null; // le champ suivant doit être choisi, même si on clique très vite : jamais deux textes dans le même
    const again = (text2) => { if (!last) last = el; return text2; };
    write(text);
    await new Promise((r) => setTimeout(r, 60)); // le site peut reformater juste après
    // Un champ qui retire la virgule transformerait 25,50 € en 2550 € : dans ce cas, on ne laisse rien.
    if (isPrice && number(el.value) !== number(value)) { write(before); return again(`Prix refusé par ce champ : tape ${value} € toi-même.`); }
    if (!isPrice && el.value !== text) return again('Le champ a changé le texte : vérifie, ou utilise Copier.');
    return null;
  }

  const toFile = async (dataUrl, name) => {
    const [head, b64] = dataUrl.split(',');
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const type = (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
    return new File([bytes], name, { type });
  };
  // L'input est souvent caché exprès ; son bloc, lui, doit être affiché. Un champ à plusieurs photos passe d'abord.
  const photoInput = () => [...document.querySelectorAll('input[type="file"]')]
    .filter((i) => !i.disabled && (!i.accept || /image|\.jpe?g/i.test(i.accept)) && i.parentElement && shown(i.parentElement))
    .sort((a, b) => b.multiple - a.multiple)[0];

  function build(kit) {
    const host = document.createElement('div');
    host.id = 'veloria-lbc';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      :host{all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483000;font:14px/1.4 system-ui,sans-serif;color:#17252a}
      .box{width:320px;max-height:80vh;overflow:auto;background:#fff;border:1px solid #cfd8dc;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.22);padding:12px;box-sizing:border-box}
      .head{display:flex;gap:8px;align-items:center;justify-content:space-between} b{font-size:15px}
      p{margin:6px 0;color:#546e7a;font-size:12px} .row{border-top:1px solid #eceff1;padding:8px 0}
      .val{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-line;margin:2px 0 6px;overflow-wrap:anywhere}
      .lbl{font-size:12px;color:#546e7a} .btns{display:flex;gap:6px}
      button{font:inherit;font-size:13px;min-height:32px;padding:0 10px;border:1px solid #b0bec5;border-radius:8px;background:#fff;color:inherit;cursor:pointer}
      button:hover{background:#f1f5f6} button:focus-visible{outline:2px solid #007782;outline-offset:1px} button:disabled{opacity:.6;cursor:wait}
      .main{background:#007782;border-color:#007782;color:#fff;flex:1} .main:hover{background:#00616b}
      #msg{min-height:18px;color:#8a4b00} #msg.ok{color:#1b6e3c} .min .body{display:none}
    </style><section class="box" aria-label="Annonce préparée dans Veloria">
      <div class="head"><b>Annonce préparée</b><button id="min" aria-expanded="true">Réduire</button></div>
      <div class="body"><p>Clique dans un champ du formulaire, puis sur « Insérer ». Rien n’est envoyé sans toi.</p>
      <div id="rows"></div>
      <div class="row"><div class="lbl" id="photo-label"></div><div class="btns"><button class="main" id="photos">Ajouter les photos</button></div></div>
      <p id="msg" role="status"></p>
      <div class="btns"><button class="main" id="done">J’ai déposé l’annonce</button><button id="close">Fermer</button></div></div></section>`;
    const $ = (s) => root.querySelector(s);
    const say = (text, ok = false) => { $('#msg').textContent = text || ''; $('#msg').className = ok ? 'ok' : ''; };
    const price = kit.price == null ? '' : String(kit.price).replace('.', ',');
    for (const [label, value] of [['Titre', kit.title], ['Prix (€)', price], ['Description', kit.description]]) {
      if (!value) continue;
      const row = document.createElement('div'); row.className = 'row';
      const l = document.createElement('div'); l.className = 'lbl'; l.textContent = label;
      const v = document.createElement('div'); v.className = 'val'; v.textContent = value;
      const btns = document.createElement('div'); btns.className = 'btns';
      const ins = document.createElement('button'); ins.className = 'main'; ins.textContent = 'Insérer'; ins.setAttribute('aria-label', 'Insérer : ' + label);
      const copy = document.createElement('button'); copy.textContent = 'Copier'; copy.setAttribute('aria-label', 'Copier : ' + label);
      ins.onclick = async () => { const err = await insert(value, label.startsWith('Prix')); say(err || label + ' : inséré.', !err); };
      copy.onclick = () => navigator.clipboard.writeText(value).then(() => say(label + ' : copié.', true), () => say('Copie refusée par le navigateur.'));
      btns.append(ins, copy); row.append(l, v, btns); $('#rows').append(row);
    }
    // Un clic dans le volet ne retire pas le curseur du champ du site.
    root.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    const n = kit.photos.length;
    $('#photo-label').textContent = `${n} photo${n > 1 ? 's' : ''}`;
    $('#photos').hidden = !n;
    $('#photos').onclick = async (e) => {
      const btn = e.currentTarget;
      if (!photoInput()) { say('Pas de champ photo ici : va jusqu’à l’étape Photos, puis reclique.'); return; }
      btn.disabled = true;
      try {
        const files = []; let failed = 0;
        for (let i = 0; i < n; i++) {
          say(`Photo ${i + 1}/${n}…`, true);
          const r = await send({ type: 'lbcPhoto', itemId: kit.itemId, index: i });
          if (r && r.ok) files.push(await toFile(r.dataUrl, `photo-${i + 1}.jpg`)); else failed++;
        }
        const input = photoInput(); // l'étape a pu changer pendant le chargement
        if (!files.length || !input) { say(files.length ? 'Le champ photo a disparu : reviens à l’étape Photos.' : 'Photos illisibles : ajoute-les à la main.'); return; }
        const dt = new DataTransfer();
        for (const f of input.multiple ? files : files.slice(0, 1)) dt.items.add(f);
        input.files = dt.files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        say(`${dt.files.length} photo${dt.files.length > 1 ? 's' : ''} donnée${dt.files.length > 1 ? 's' : ''} au formulaire : vérifie l’ordre.${failed ? ` ${failed} illisible(s).` : ''}${dt.files.length < files.length ? ` Ce champ n’en prend qu’une : il en reste ${files.length - dt.files.length} à ajouter à la main.` : ''}`, !failed && dt.files.length === files.length);
      } finally { btn.disabled = false; }
    };
    $('#min').onclick = (e) => { const box = $('.box'), min = box.classList.toggle('min'); e.currentTarget.textContent = min ? 'Ouvrir' : 'Réduire'; e.currentTarget.setAttribute('aria-expanded', String(!min)); };
    $('#close').onclick = async () => { await send({ type: 'lbcClear', itemId: kit.itemId }); host.remove(); };
    $('#done').onclick = async () => {
      const r = await send({ type: 'lbcDeposited', itemId: kit.itemId });
      if (!r || !r.ok) { say((r && r.error) || 'Non enregistré : marque-la « En ligne » dans Veloria.'); return; }
      $('.body').textContent = 'Notée « En ligne » dans Veloria. Colle son lien dans l’onglet Leboncoin quand tu l’as.';
      $('.head b').textContent = 'C’est noté ✓';
      setTimeout(() => host.remove(), 6000);
    };
    document.documentElement.append(host);
  }

  send({ type: 'lbcKit' }).then((r) => { if (r && r.kit) build(r.kit); });
})();
