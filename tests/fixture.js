// Page « Modifier l'annonce » simulée, calquée sur la vraie page enregistrée le 2026-10-18 :
// les données sont dans le flux Next.js (React Flight), découpé en plusieurs self.__next_f.push([1,"…"]).
// Comme dans la vraie page, un texte de 1024 octets ou plus sort dans une « ligne T »
// (`<id>:T<octets en hexa>,<texte>`) et la valeur devient "$<id>".
const SESSION = '11111111-2222-4333-8444-555555555555';

const MODEL = {
  id: 10432267699,
  title: 'Manette sans fil DualShock 4 officielle pour PlayStation 4 ps4',
  description: 'Fonctionne "très" bien {testée} [ok]\nEnvoi rapide \\ Mondial relay',
  colorIds: [12, 1], sizeId: '$undefined', catalogId: 3025, packageSizeId: 8,
  brand: { id: 272284, title: 'PlayStation', isHvf: false, isLuxury: false, hasChildren: false },
  brandId: 272284, currency: 'EUR', isbn: null, bookTitle: null, author: null, price: 21,
  measurementWidth: null, measurementLength: null, measurementUnit: null, isUnisex: false, isAiPhoto: false,
  canPushUp: true, itemAlert: null,
  itemAttributes: [{ ids: [1280], code: 'video_game_platform' }, { ids: [2], code: 'condition' }],
  isPromoted: false, isDraft: false, manufacturer: null, manufacturerLabel: '$$5 promo',
  domesticShipmentPrice: null, internationalShipmentPrice: null, model: null, modelHasChildren: false,
};

const PHOTOS = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
  id: 44182401660 + n,
  url: `https://images1.vinted.net/tc/06_${n}/f800/179173026${n}.webp?s=sig${n}`,
  tempUuid: '$undefined',
  highResolution: { id: `06_${n}`, timestamp: 1791730260 + n, orientation: null },
}));

// Description de revendeur longue (> 1024 octets, accents, € et emoji sur 4 octets).
const LONG_DESCRIPTION = ('Pull vintage très bon état, laine mérinos, taille L — envoi soigné sous 48 h 📦. '
  + 'Prix ferme 40 €, lot possible. Mesures à plat : poitrine 56 cm, longueur 70 cm.\n').repeat(9) + 'Fin « ok ».';

const utf8Len = (s) => Buffer.byteLength(s, 'utf8');

// rows : lignes supplémentaires du flux, placées avant la ligne qui les référence.
function flight(model = MODEL, photos = PHOTOS, rows = '') {
  return '0:{"P":null,"b":"build-test"}\n'
    + '5:["$","div",null,{"children":"$L6"}]\n'
    + rows
    + '8:{"uploadData":{"isPreviousLister":true,"configuration":{"uploadSessionId":"' + SESSION + '","currency":"EUR"}},'
    + '"config":{"CSRF_TOKEN":"csrf-de-test"},'
    + '"photoTips":{"photos":"leurre placé avant l\'article"},'
    + '"itemEditModel":' + JSON.stringify(model) + ',"parcelModel":"$undefined","photos":' + JSON.stringify(photos) + '}\n';
}

// Comme React : texte long → ligne T, objet partagé → ligne JSON à part.
function flightWithRows(model = MODEL, photos = PHOTOS) {
  const m = { ...model };
  let rows = '';
  if (utf8Len(m.description) >= 1024) {
    rows += `7a:T${utf8Len(m.description).toString(16)},${m.description}`; // pas de \n : la ligne suivante suit directement
    m.description = '$7a';
  }
  if (m.brand && typeof m.brand === 'object') {
    rows += `7b:${JSON.stringify(m.brand)}\n`;
    m.brand = '$7b';
  }
  return flight(m, photos, rows);
}

// Coupe le flux en morceaux, y compris au milieu d'une chaîne, comme le fait Next.js.
function htmlFromFlight(f, extraBody = '') {
  const cuts = [0, 37, Math.floor(f.length / 3), Math.floor(f.length / 2), Math.floor((f.length * 3) / 4), f.length]
    .filter((c, i, a) => i === 0 || c > a[i - 1]);
  const pushes = [];
  for (let i = 0; i < cuts.length - 1; i++) pushes.push(f.slice(cuts[i], cuts[i + 1]));
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Modifier l\'annonce | Vinted</title></head><body>'
    + extraBody
    + '<div id="root"></div>'
    + '<script>window.dataLayer=[];</script>'
    + '<script>(self.__next_f=self.__next_f||[]).push([0])</script>'
    + pushes.map((p) => '<script>self.__next_f.push([1,' + JSON.stringify(p) + '])</script>').join('')
    + '</body></html>';
}

const pageHtml = (model, photos, extraBody) => htmlFromFlight(flightWithRows(model, photos), extraBody);

module.exports = { SESSION, MODEL, PHOTOS, LONG_DESCRIPTION, flight, flightWithRows, htmlFromFlight, pageHtml };
