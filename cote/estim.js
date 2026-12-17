// core/estim — estimateur « Tout Vinted » : n'importe quel article (vêtement, chaussures, sac, électronique, déco…).
// Fonctions pures, testables hors appli. Les cotes de jeux vidéo (cotes.js, lot.js) ne passent jamais par ici.
// Mots-clés : COND, condOf, typeOf, parseQuery, searchQueries, rel, estimate, fakeRisk.
(function (root) {
  const S = (root.VH && root.VH.stats) || (typeof require !== 'undefined' ? require('./stats.js') : null);
  const fold = S.fold;
  const norm = (s) => ' ' + fold(s).replace(/[^a-z0-9+]+/g, ' ').trim() + ' ';
  // Mot ou groupe de mots entier dans un texte déjà passé par norm().
  const has = (T, w) => { const x = norm(w).trim(); return !!x && T.includes(' ' + x + ' '); };
  const compact = (s) => fold(s).replace(/[^a-z0-9]+/g, '');
  const r2 = (n) => Math.round(n * 100) / 100;

  // ------------------------------------------------------------ états Vinted
  // f = valeur relative à l'état « neuf avec étiquette » pour la mode (vêtements, chaussures, sacs).
  // ft = idem pour l'électronique, les livres, la déco, les jouets : ils perdent moins de valeur une fois utilisés.
  // Ce sont des valeurs de départ : estimate() les corrige avec les prix des annonces trouvées quand il y en a assez.
  const COND = [
    { k: 'nwt', label: 'Neuf avec étiquette', rank: 5, f: 1, ft: 1, id: 6, re: /neuf avec etiquette|new with tags|avec etiquette/ },
    { k: 'nwot', label: 'Neuf sans étiquette', rank: 4, f: 0.9, ft: 0.93, id: 1, re: /neuf sans etiquette|new without tags|\bneuf\b|\bnew\b/ },
    { k: 'tbe', label: 'Très bon état', rank: 3, f: 0.78, ft: 0.85, id: 2, re: /tres bon etat|very good|\btbe\b/ },
    { k: 'be', label: 'Bon état', rank: 2, f: 0.65, ft: 0.74, id: 3, re: /bon etat|\bgood\b/ },
    { k: 'sat', label: 'Satisfaisant', rank: 1, f: 0.45, ft: 0.55, id: 4, re: /satisfaisant|satisfactory|\babime\b|\buse\b/ },
  ];
  const condOf = (s) => {
    if (s == null || s === '') return null;
    if (typeof s === 'object') return condOf(s.k || s.label);
    const byK = COND.find((c) => c.k === s);
    if (byK) return byK;
    const t = fold(s);
    return COND.find((c) => c.re.test(t)) || null;
  };
  // Annonce : texte d'état, sinon numéro d'état Vinted.
  const itemCond = (it) => condOf(it.cond) || (it.statusId != null ? COND.find((c) => c.id === Number(it.statusId)) || null : null);

  // ------------------------------------------------------------ types d'articles (synonymes pour vérifier les titres)
  const TYPES = [
    ['jean', 'jean jeans denim'],
    ['pantalon', 'pantalon pantalons chino cargo legging leggings jogging jogger trousers pants'],
    ['short', 'short shorts bermuda'],
    ['jupe', 'jupe jupes skirt'],
    ['robe', 'robe robes dress'],
    ['combinaison', 'combinaison combishort salopette jumpsuit'],
    ['t-shirt', 't shirt tshirt tee shirt tee shirts t shirts'],
    ['polo', 'polo polos'],
    ['chemise', 'chemise chemisier blouse surchemise'],
    ['top', 'top debardeur caraco body crop'],
    ['pull', 'pull pullover sweater tricot maille cardigan gilet'],
    ['sweat', 'sweat sweatshirt hoodie capuche'],
    ['veste', 'veste blouson jacket blazer perfecto teddy coupe vent'],
    ['manteau', 'manteau parka doudoune trench caban anorak puffer'],
    ['survetement', 'survetement tracksuit'],
    ['maillot', 'maillot jersey'],
    ['maillot de bain', 'maillot de bain bikini'],
    ['lingerie', 'soutien gorge culotte lingerie pyjama'],
    ['baskets', 'baskets basket sneakers sneaker running trainers tennis'],
    ['chaussures', 'chaussures chaussure escarpins mocassins derbies richelieu ballerines mules'],
    ['sandales', 'sandales sandale tongs claquettes'],
    ['bottes', 'bottes bottines boots botte'],
    ['sac', 'sac sacs sacoche pochette cabas besace tote bag banane sac a main sac a dos'],
    ['portefeuille', 'portefeuille porte monnaie porte cartes wallet'],
    ['ceinture', 'ceinture belt'],
    ['casquette', 'casquette bonnet chapeau bob cap'],
    ['echarpe', 'echarpe foulard snood'],
    ['lunettes', 'lunettes'],
    ['montre', 'montre watch'],
    ['bijou', 'bijou bijoux collier bracelet bague boucles pendentif'],
    ['parfum', 'parfum eau de toilette eau de parfum'],
    ['maquillage', 'maquillage palette rouge a levres mascara fond de teint'],
    ['telephone', 'telephone smartphone iphone portable'],
    ['ecouteurs', 'ecouteurs airpods casque audio'],
    ['enceinte', 'enceinte speaker'],
    ['tablette', 'tablette ipad'],
    ['ordinateur', 'ordinateur pc portable laptop macbook'],
    ['appareil photo', 'appareil photo camera objectif'],
    ['console', 'console'],
    ['manette', 'manette'],
    ['jeu', 'jeu jeux'],
    ['livre', 'livre livres roman manga bd tome'],
    ['jouet', 'jouet peluche figurine lego playmobil poupee'],
    ['jeu de societe', 'jeu de societe puzzle'],
    ['poussette', 'poussette siege auto'],
    ['lampe', 'lampe luminaire'],
    ['vase', 'vase'],
    ['velo', 'velo trottinette'],
  ].map(([k, w]) => {
    const words = new Set([k, ...w.split(' ')]);
    // groupes de mots connus (« sac a dos », « t shirt ») : gardés entiers
    for (const g of ['t shirt', 'tee shirt', 't shirts', 'sac a main', 'sac a dos', 'porte monnaie', 'porte cartes', 'eau de toilette', 'eau de parfum',
      'coupe vent', 'maillot de bain', 'soutien gorge', 'rouge a levres', 'fond de teint', 'appareil photo', 'siege auto', 'jeu de societe', 'tote bag'])
      if (norm(w).includes(' ' + g + ' ')) { words.add(g); g.split(' ').forEach((x) => words.delete(x)); }
    words.add(k); // le nom du groupe reste un mot du groupe (« sac », « parfum » étaient retirés avec « sac a dos », « eau de parfum »)
    words.delete('');
    return { k, words: [...words].filter((x) => x.length > 1 || x === 't') };
  });
  // « de », « a » restent dans les groupes de mots mais ne suffisent jamais seuls
  const LONE = new Set(['de', 'a', 'bag', 'cap', 'tee', 'top', 'crop', 'body', 'jeu', 'jeux', 'portable', 'casque', 'tennis', 'running']);
  function typeOf(text) {
    const T = norm(text);
    for (const t of TYPES) if (t.words.some((w) => !LONE.has(w) && has(T, w))) return t;
    for (const t of TYPES) if (t.words.some((w) => has(T, w))) return t;
    return null;
  }
  // Type donné par l'IA (« sac à main », « baskets montantes ») → groupe de synonymes ; inconnu → ses propres mots.
  function typeGroup(type) {
    if (!type) return null;
    const g = typeOf(type);
    if (g) return g;
    const w = norm(type).trim().split(' ').filter((x) => x.length > 2);
    return w.length ? { k: type, words: w } : null;
  }

  // ------------------------------------------------------------ mots qui ne décrivent pas le modèle
  const COLORS = ('noir noire noirs noires blanc blanche blancs blanches gris grise bleu bleue bleus bleues marine rouge rouges vert verte verts vertes ' +
    'jaune jaunes rose roses violet violette violets beige beiges marron camel creme ecru orange kaki bordeaux dore doree argent argente argentee ' +
    'multicolore fuchsia turquoise taupe chocolat anthracite corail').split(' ');
  const GENDER = /\b(femme|femmes|homme|hommes|enfant|enfants|fille|filles|garcon|garcons|bebe|mixte|unisexe|kids|junior|women|men)\b/g;
  const FILL = new Set(('taille pointure t size eu fr us uk neuf neuve etiquette etat tres bon bonne excellent parfait comme jamais porte portee ' +
    'occasion vintage original authentique lot avec sans pour de du des la le les un une et en sur vend vends prix offre').split(' '));
  const KID = /\b(enfant|enfants|fille|filles|garcon|garcons|bebe|kids|junior|naissance|\d{1,2} ?ans|\d{1,2} ?mois)\b/;
  const NOBRAND = /^(sans marque|no brand|unbranded|vintage|fait main|handmade|autre|autres|inconnu|inconnue|generique|non renseigne|non renseignee|marque inconnue|aucune|aucune marque|none)$/;
  // Pièce, accessoire ou objet en panne : pas l'objet lui-même (sauf si c'est ce qu'on cherche).
  const PARTX = /^ ?(?:paire de )?(lacets)\b|\b(housse|coque|etui|boite vide|pour pieces|notice seule|ne fonctionne pas|hors service|hs|boitier seul|boitier de charge seul|boitier uniquement|seulement le boitier|sans les ecouteurs|ecouteur gauche|ecouteur droit|ecouteur seul|bloque icloud|icloud bloque|compte icloud|verrouille icloud|ecran casse|ecran fissure|station de charge)\b/;
  const LOT = /\b(lot|lots|bundle|x ?[2-9]|[2-9] ?(pieces|paires|articles|pulls|robes|jeans|t shirts|vetements|polos|livres|tomes|jeux|vases)|\d+ tomes|integrale|coffret)\b|^ ?ensemble\b/;
  // Annonce sans vrai prix : échange, « ne pas acheter », recherche d'un article.
  const JUNK = /\b(a echanger|echange uniquement|echange seulement|ne pas acheter|pas a vendre|ne pas commander|annonce test)\b|^ ?(je )?(re)?cherche\b|^ ?iso\b/;
  // Copie : « réplique », « dupe »… partout ; « type », « style », « façon », « inspiré » seulement devant la marque ou le modèle.
  const COPY = /\b(replica|replique|replik|copie|contrefacon|fake|dupe|reps|imitation)\b|\b1 ?: ?1\b/;
  // « pas de fake », « aucune copie », « 100 % authentique pas une réplique » : négation, pas une copie.
  function copyIn(title) {
    const t = fold(title);
    const re = new RegExp(COPY.source, 'g');
    for (let m; (m = re.exec(t));) if (!/\b(pas|no|non|aucun|aucune|jamais|zero|0|sans|not)\s+(de |d'|une? |la |le )?$/.test(t.slice(Math.max(0, m.index - 14), m.index))) return true;
    return false;
  }
  const COPYB = /\b(type|style|facon|inspire|inspiree|inspires|inspirees|inspiration|imitation) (?:(?:une?|des|les?|la|de|du|d) )?(.*)$/;

  // ------------------------------------------------------------ comprendre un texte (tapé, recherche ou modèle donnés par l'IA)
  // Dictionnaire des marques et modèles (brands.js, chargé avant ce fichier). Sans lui : marques prises dans les annonces seulement.
  const BR = (root.VH && root.VH.brands) || (typeof require !== 'undefined' ? (() => { try { return require('./brands.js'); } catch (_) { return null; } })() : null);
  const tk = BR ? BR.toks : (s) => fold(s).replace(/(\d)[.,](\d)/g, '$1\u0001$2').replace(/['’`´]/g, '').replace(/&/g, ' & ')
    .replace(/[^a-z0-9+&\u0001]+/g, ' ').replace(/\u0001/g, '.').trim().split(' ').filter(Boolean);
  const SET = (s) => new Set(s.trim().split(/\s+/));
  const COL2 = SET(`noir noire noirs noires blanc blanche blancs blanches gris grise grises bleu bleue bleus bleues marine rouge rouges
    vert verte verts vertes jaune jaunes rose roses violet violette violets violettes beige beiges marron marrons camel creme ecru orange oranges
    kaki bordeaux dore doree dores dorees argent argente argentee argentes multicolore multicolores fuchsia turquoise taupe chocolat anthracite
    corail lilas mauve prune moutarde ocre rouille saumon menthe emeraude sable nude caramel cognac black white grey gray navy red blue green
    pink brown cream yellow purple khaki silver gold olive fluo lavande framboise cerise chataigne miel noisette ivoire champagne bronze cuivre`);
  const COLMOD = SET('clair claire clairs claires fonce foncee fonces foncees pale vif vive casse cassee chine chinee marine ciel nuit electrique canard pastel sapin bouteille poudre royal roi pomme fluo chine');
  const GEN2 = { femme: 'femme', femmes: 'femme', woman: 'femme', women: 'femme', womens: 'femme', dame: 'femme', dames: 'femme', feminin: 'femme',
    homme: 'homme', hommes: 'homme', man: 'homme', men: 'homme', mens: 'homme', masculin: 'homme',
    enfant: 'enfant', enfants: 'enfant', kids: 'enfant', kid: 'enfant', junior: 'enfant', bebe: 'enfant', bebes: 'enfant', baby: 'enfant',
    nourrisson: 'enfant', garcon: 'enfant', garcons: 'enfant', fille: 'enfant', filles: 'enfant', ado: 'enfant', ados: 'enfant',
    mixte: 'mixte', unisexe: 'mixte', unisex: 'mixte' };
  // État, mots vides, unités : jamais dans le modèle ni dans la recherche.
  const FILL2 = SET(`taille tailles pointure size neuf neuve neufs neuves new etiquette etiquettes tags tag tbe be bon bonne bons bonnes etat tres
    excellent excellente parfait parfaite comme jamais porte portee portes portees utilise utilisee utilises peu servi occasion doccasion
    authentique authentiques original originale originaux vrai vraie avec sans pour de du des la le les un une et ou en sur dans a au aux the of
    and for with by vend vends vente vendu prix offre urgent superbe magnifique joli jolie jolis jolies beau belle beaux belles qualite marque
    article articles boite boites carton facture garantie garanti complet complete complets fonctionne fonctionnel fonctionnelle marche nickel
    impeccable propre rare reconditionne reconditionnee debloque operateur operateurs environ env pouces pouce cm mm ml kg gr g w mah inch x & +
    modele lavable stock dispo disponible envoi rapide livraison`);
  // Mots d'édition : utiles à l'œil, jamais exigés dans le titre des annonces comparables (« Air Force 1 '07 », « Retro High OG »).
  const SOFT = SET('og retro premium essential essentials edition special speciale limited limitee collector custom customise customisee vintage series serie nouveau nouvelle classic classique basic basique signature');
  const STY = SET(`longue long longues longs courte court courtes courts midi maxi mini fleurie fleuri fleuries fleuris fleurs liberty rayee raye
    rayees rayes rayures mariniere carreaux carreau vichy ecossais ecossaise tartan leopard zebre python croco camouflage camo militaire imprime
    imprimee imprimes imprimees uni unie unis jacquard nordique norvegien norvegienne torsade torsadee torsades maille tricot cotele cotelee gaufre
    velours cuir simili similicuir daim suede nubuck vernis verni laine merinos cachemire mohair alpaga angora lin coton soie satin satinee viscose
    denim dentelle broderie brodee brode brodes brodees sequins paillettes strass perles franges volants volant smocke oversize oversized slim
    skinny droit droite flare evase evasee bootcut mom boyfriend baggy large ample cintree cintre ajuste ajustee cropped wide haute basse montante
    montantes basses compensee compensees talons talon plateforme plateformes epaisse chunky pointue lacets scratch velcro chelsea motard biker
    aviateur matelasse matelassee sherpa polaire impermeable doublee double zip zippe zippee boutons boutonne bretelles plissee plisse patineuse
    crayon trapeze boheme boho hippie y2k gothique punk western cowboy roule col manches bois metal verre ceramique porcelaine rotin osier bambou
    marbre laiton bluetooth wifi gaming rgb mecanique 4g 5g pois fourrure moumoute bouclette tweed lurex mesh resille transparent transparente
    soleil sport running randonnee rando ski chaud hiver ete fluide bouffante cache coeur portefeuille enveloppe fit regular dri respirant`);
  const STYP = ['col roule', 'col v', 'col rond', 'col claudine', 'col montant', 'manches longues', 'manches courtes', 'manche longue',
    'manche courte', 'sans manches', 'taille haute', 'taille basse', 'dos nu', 'pied de poule', 'a fleurs', 'a carreaux', 'a rayures', 'a pois',
    'a talons', 'a lacets', 'a capuche', 'sans fil', 'double sim', 'noise cancelling', 'reduction de bruit', 'wide leg', 'mi longue', 'mi long',
    'bout rond', 'bout pointu', 'fausse fourrure', 'simili cuir', 'cuir veritable', 'pure laine', 'coupe droite', 'coupe slim', 'taille elastique',
    'cache coeur', 'slim fit', 'regular fit', 'dri fit', '2 pieces', 'deux pieces', '1 piece', 'une piece'].map((p) => tk(p)).sort((a, b) => b.length - a.length);
  // Types absents de TYPES (comparés tels quels dans les titres).
  const EXTRA = ['valise', 'trousse', 'gants', 'chaussettes', 'collants', 'cravate', 'costume', 'tailleur', 'kimono', 'kway', 'k way', 'nuisette',
    'peignoir', 'brassiere', 'drone', 'liseuse', 'smartwatch', 'tv', 'television', 'ecran', 'moniteur', 'clavier', 'souris', 'imprimante',
    'aspirateur', 'seche cheveux', 'lisseur', 'fer a lisser', 'boucleur', 'epilateur', 'rasoir', 'robot', 'cafetiere', 'machine a cafe', 'blender',
    'mixeur', 'bouilloire', 'grille pain', 'friteuse', 'poele', 'casserole', 'cocotte', 'chaise haute', 'chaise', 'table', 'lit', 'commode',
    'armoire', 'etagere', 'miroir', 'tapis', 'coussin', 'rideau', 'rideaux', 'plaid', 'couette', 'bougie', 'cadre', 'tableau', 'affiche', 'poster',
    'mug', 'tasse', 'assiette', 'carafe', 'coffret', 'deguisement', 'cartable', 'skate', 'skateboard', 'roller', 'rollers', 'patins', 'ski', 'skis',
    'snowboard', 'raquette', 'ballon', 'crampons', 'gourde', 'tente', 'sac de couchage', 'transat', 'babyphone', 'porte bebe', 'lit parapluie',
    'matelas', 'vinyle', 'vinyles', 'dvd', 'bodies', 'grenouillere', 'gigoteuse', 'turbulette', 'ensemble', 'tenue', 'chaussons', 'carte', 'cartes', 'chaussons', 'sabots', 'parka', 'trench', 'polaire']
    .map((p) => tk(p)).sort((a, b) => b.length - a.length);
  // Mots de type (TYPES) en suites de mots normalisés, les plus longs d'abord (« sac a dos » avant « sac »).
  // (le nom du type est ajouté : « sac » et « parfum » manquent dans leurs groupes, retirés avec « sac à dos » et « eau de parfum »)
  const TYW = TYPES.flatMap((t) => [...new Set([t.k, ...t.words])].map((w) => ({ t: tk(w), k: t.k, lone: LONE.has(w) }))).filter((x) => x.t.length)
    .sort((a, b) => b.t.length - a.t.length);
  const VAR = SET('pro max mini ultra lite plus + se fe low mid high oled slim air xl neo edge');
  // mots de type d'un seul mot (pour reconnaître « sweat champion », « pull pieces »)
  const TY1 = new Set([...TYW.filter((x) => x.t.length === 1 && !x.lone).map((x) => x.t[0]), ...EXTRA.filter((x) => x.length === 1).map((x) => x[0])]);
  const vocab = (t) => COL2.has(t) || COLMOD.has(t) || STY.has(t) || FILL2.has(t) || FILL.has(t) || SOFT.has(t) || !!GEN2[t] || VAR.has(t) || TY1.has(t)
    || !!TYPO[t] || !!CAPU[t] || /\d/.test(t) || TYW.some((x) => x.t.includes(t)) || EXTRA.some((x) => x.includes(t)) || (BR && BR.modelWord && BR.modelWord(t))
    || /^(capuche|zip|zippe|pieces?|piece|detachees?|neuve?s?|homme|femme|enfant|bebe|garcon|fille|taille|lot|ensemble)$/.test(t);
  const ELEC = /telephone|tablette|ecouteurs|ordinateur|montre|console|enceinte|casque|appareil photo|camera|liseuse|robot|machine a cafe|manette|drone|tv|ecran|aspirateur|lecteur/;
  const NUM = /^\d+(\.\d+)?$/;
  const CAPU = { go: 'Go', gb: 'Go', giga: 'Go', gigas: 'Go', to: 'To', tb: 'To', mo: 'Mo', mb: 'Mo', ml: 'ml', cl: 'cl' };
  const LETTER = /^(xxxs|xxs|xs|s|m|l|xl|xxl|xxxl|[2-6]xl|tu)$/;
  // Fautes de frappe courantes sur les types (« sweet », « basquette », « doudone ») : corrigées dans l'analyse et dans la recherche.
  const TYPO = { sweet: 'sweat', sweets: 'sweat', swet: 'sweat', sweatchirt: 'sweatshirt', sweetshirt: 'sweatshirt', baskette: 'baskets', baskettes: 'baskets',
    basquette: 'baskets', basquettes: 'baskets', snickers: 'sneakers', snikers: 'sneakers', sneackers: 'sneakers', doudone: 'doudoune', doudounne: 'doudoune',
    doudoudne: 'doudoune', pantallon: 'pantalon', panatalon: 'pantalon', pentalon: 'pantalon', chemisse: 'chemise', chemis: 'chemise', teeshirt: 'tshirt',
    teeshirts: 'tshirt', tshirts: 'tshirt', tshrit: 'tshirt', hoddie: 'hoodie', hoodi: 'hoodie', hoody: 'hoodie', hoodies: 'hoodie', jogings: 'jogging',
    joging: 'jogging', survetment: 'survetement', survette: 'survetement', blousson: 'blouson', mantaux: 'manteau', manteaux: 'manteau', bottine: 'bottines',
    ecouteur: 'ecouteurs', ecouteures: 'ecouteurs', telephonne: 'telephone', portefeuile: 'portefeuille', casquete: 'casquette', echarpes: 'echarpe',
    lunette: 'lunettes', chaussure: 'chaussures', sandal: 'sandales', claquette: 'claquettes', sacoches: 'sacoche', pochettes: 'pochette' };
  // Mot connu du vocabulaire (couleur, style, type, mot vide…) : jamais pris pour une marque mal écrite.
  const strip = (w) => String(w).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}+]+$/gu, '');
  const wd = (x) => (x.fix != null ? x.fix : strip(x.w));
  const seq = (T, i, t) => t.every((x, k) => T[i + k] && !T[i + k].c && T[i + k].t === x);

  // Texte → mots classés : b marque, m modèle, cap capacité, sz taille, lot, ty type, g genre, col couleur, sty style, soft, f mot vide.
  function analyse(q, items) {
    const words = String(q || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    const T = [];
    words.forEach((w, wi) => { const t = tk(w); t.forEach((x) => T.push({ t: x, wi, w, n: t.length, c: '' })); });
    // fautes de frappe et pluriels sur les types (« vestes » → veste, « sweet » → sweat)
    for (const x of T) {
      const f = TYPO[x.t];
      if (f) { x.t = f; if (x.n === 1) x.fix = /^[A-Z]/.test(x.w) ? f[0].toUpperCase() + f.slice(1) : f; }
      else if (x.n === 1 && x.t.length > 4 && /s$/.test(x.t) && !TY1.has(x.t) && TY1.has(x.t.slice(0, -1))) { x.t = x.t.slice(0, -1); x.fix = strip(x.w).slice(0, -1); }
    }
    const R = { T, marque: '', fam: '', bcat: '', model: null, models: [], type: '', typeK: '', size: '', cap: '', genre: '', color: '', lot: false, kid: false, fuzzy: '' };
    const mark = (i, j, c) => { for (let k = i; k < j; k++) T[k].c = c; };

    // 1. marques : dictionnaire, puis marques des annonces trouvées (orthographe de Vinted)
    const found = BR ? BR.scan(T, (k) => !!T[k] && TY1.has(T[k].t)).map((x) => ({ name: x.b.name, fam: x.b.fam, cat: x.b.cat, i: x.i, j: x.j, n: 0 })) : [];
    const counts = new Map();
    for (const it of items || []) {
      const b = String(it.brand || '').trim();
      if (b && !NOBRAND.test(fold(b).trim()) && !(BR && BR.isNoBrand(b))) counts.set(b, (counts.get(b) || 0) + 1);
    }
    for (const [b, n] of counts) {
      const bt = tk(b);
      if (!bt.length || (bt.length === 1 && (bt[0].length < 3 || COL2.has(bt[0]) || STY.has(bt[0]) || FILL2.has(bt[0]) || SOFT.has(bt[0]) || TYW.some((x) => x.t.length === 1 && x.t[0] === bt[0])))) continue;
      const cb = bt.filter((x) => x !== '&').join('');
      for (let i = 0; i < T.length; i++) {
        let j = 0;
        if (bt.every((x, k) => T[i + k] && T[i + k].t === x)) j = i + bt.length;
        else for (let e = Math.min(T.length, i + 4); e > i; e--) if (T.slice(i, e).map((x) => x.t).join('') === cb && cb.length >= 3) { j = e; break; }
        if (!j) continue;
        const d = found.find((f) => f.i < j && i < f.j);
        const sameB = (x, y) => (BR ? (BR.canon(x) || compact(x)) === (BR.canon(y) || compact(y)) : compact(x) === compact(y));
        if (!d) found.push({ name: b, fam: (BR && BR.famOf(b)) || b, cat: '', i, j, n, src: 'items' });
        else if (j - i > d.j - d.i) { found.splice(found.indexOf(d), 1); found.push({ name: b, fam: (BR && BR.famOf(b)) || b, cat: '', i, j, n, src: 'items' }); }
        // même marque que le dictionnaire : on garde l'orthographe de Vinted (la plus fréquente)
        else if (d.src !== 'items' ? sameB(b, d.name) && n > d.n : compact(b).length > compact(d.name).length || (compact(b).length === compact(d.name).length && n > d.n)) { d.name = b; d.n = n; }
        break;
      }
    }
    // aucune marque : marque mal écrite (« balanciaga », « louis vitton ») sur un ou deux mots inconnus
    if (!found.length && BR && BR.near) {
      for (let k = 0; k < T.length && !found.length; k++) {
        for (const n of [2, 1]) {
          const span = T.slice(k, k + n);
          // mots entiers et consécutifs, aucun mot connu du vocabulaire
          if (span.length < n || span.some((x, e) => x.n !== 1 || x.c || x.wi !== span[0].wi + e || vocab(x.t))) continue;
          const c = span.map((x) => x.t).join('');
          if (!/^[a-z]+$/.test(c) || c.length < 5) continue;
          const b = BR.near(c);
          if (!b) continue;
          span.forEach((x, e) => { x.fix = e ? '' : b.name; });
          found.push({ name: b.name, fam: b.fam, cat: b.cat, i: k, j: k + n, n: 0, fuzzy: true });
          R.fuzzy = span.map((x) => x.w).join(' ');
          break;
        }
      }
    }
    found.sort((a, b) => (b.j - b.i) - (a.j - a.i) || b.n - a.n || a.i - b.i);
    for (const f of found) mark(f.i, f.j, 'b');
    if (found.length) { R.marque = found[0].name; R.fam = found[0].fam; R.bcat = found[0].cat || ((BR && BR.get(found[0].name)) || {}).cat || ''; }
    // « Polo Ralph Lauren » seul : c'est un polo
    const polo = found.length && T[found[0].i].t === 'polo';

    // 2. modèles connus (+ numéro, variante, code : « iPhone 12 Pro », « Air Max 90 », « Galaxy S21 Ultra »)
    if (BR) {
      for (const s of BR.scanModels(T, found.map((f) => f.name), (k) => !!T[k].c)) {
        mark(s.i, s.j, 'm');
        let num = /\d/.test(T[s.j - 1].t), k = s.j;
        const ext = [];
        while (k < T.length && !T[k].c) {
          const t = T[k].t, nx = T[k + 1] ? T[k + 1].t : '';
          if (VAR.has(t) || ((t === 'xs' || t === 'xr' || t === 'x' || t === 's') && s.m.name === 'iPhone')) { ext.push(k); k++; continue; }
          if (SOFT.has(t) || /^0\d$/.test(t)) { T[k].c = 'soft'; k++; continue; }
          if (NUM.test(t)) { if (num || !s.m.num || CAPU[nx]) break; ext.push(k); num = true; k++; continue; }
          if (/^([a-z]{1,3}\d+[a-z0-9+]*|\d+[a-z]{1,2}\+?)$/.test(t) && !/^\d+(go|gb|to|tb|mo|mb|ml|cl|g|ans?|mois|m|a)$/.test(t) && !/^[tw]\d{2}$/.test(t)) { if (num) break; ext.push(k); num = true; k++; continue; }
          break;
        }
        for (const e of ext) T[e].c = 'm';
        R.models.push({ m: s.m, i: s.i, j: s.j, ext });
      }
      R.model = R.models[0] ? R.models[0].m : null;
    }

    // 3. capacité (« 128 Go », « 1To »)
    for (let k = 0; k < T.length; k++) {
      if (T[k].c) continue;
      const a = /^(\d+(?:\.\d+)?)(go|gb|to|tb|mo|mb|ml|cl)$/.exec(T[k].t);
      if (a) { T[k].c = 'cap'; R.cap = R.cap || `${a[1].replace('.', ',')} ${CAPU[a[2]]}`; continue; }
      if (NUM.test(T[k].t) && T[k + 1] && !T[k + 1].c && CAPU[T[k + 1].t]) { mark(k, k + 2, 'cap'); R.cap = R.cap || `${T[k].t.replace('.', ',')} ${CAPU[T[k + 1].t]}`; k++; continue; }
      // dimensions et poids (« 30 cm », « 2 kg », « 5000 mAh ») : ni modèle ni taille
      if (/^\d+(\.\d+)?(cm|mm|kg|mah|w)$/.test(T[k].t)) { T[k].c = 'f'; continue; }
      if (NUM.test(T[k].t) && T[k + 1] && !T[k + 1].c && /^(cm|mm|m|kg|g|gr|mah|w|watts?|litres?|l)$/.test(T[k + 1].t)) { mark(k, k + 2, 'f'); k++; }
    }

    // 4. tailles sûres : « taille M », « T38 », « 42 EU », « W32 L34 », « 12 ans », « 3-6 mois », « 42,5 »
    const sizes = [];
    const isVal = (t) => LETTER.test(t) || NUM.test(t) || t === 'unique';
    for (let k = 0; k < T.length; k++) {
      const x = T[k], t = x.t, nx = T[k + 1];
      if (x.c) continue;
      if (/^(taille|tailles|pointure|size|t)$/.test(t) && nx && !nx.c && isVal(nx.t) && !(t === 't' && !NUM.test(nx.t))) {
        x.c = 'f'; nx.c = 'sz'; sizes.push(nx.t === 'unique' ? 'TU' : nx.t.toUpperCase()); k++; continue;
      }
      if (/^(eu|fr|us|uk|it)$/.test(t) && nx && !nx.c && NUM.test(nx.t)) { x.c = 'f'; nx.c = 'sz'; sizes.push(`${nx.t} ${t.toUpperCase()}`.replace(/ (EU|FR)$/, '')); k++; continue; }
      if (NUM.test(t) && nx && !nx.c && /^(eu|fr|us|uk)$/.test(nx.t)) { x.c = 'sz'; nx.c = 'f'; sizes.push(`${t} ${nx.t.toUpperCase()}`.replace(/ (EU|FR)$/, '')); k++; continue; }
      if (NUM.test(t) && nx && !nx.c && /^(ans?|mois)$/.test(nx.t)) {
        let i0 = k; while (i0 > 0 && !T[i0 - 1].c && NUM.test(T[i0 - 1].t)) i0--;
        mark(i0, k + 2, 'sz'); sizes.push(`${T.slice(i0, k + 1).map((y) => y.t).join('-')} ${nx.t === 'mois' ? 'mois' : 'ans'}`); R.kid = true; k++; continue;
      }
      if (/^\d{1,2}(ans?|mois|a)$/.test(t) || t === 'naissance') { x.c = 'sz'; sizes.push(t === 'naissance' ? 'naissance' : t.replace(/(\d+)(ans?|a)$/, '$1 ans').replace(/(\d+)mois$/, '$1 mois')); R.kid = true; continue; }
      if (/^t\d{1,2}$/.test(t) || /^[wl]\d{2}$/.test(t) || /^w\d{2}l\d{2}$/.test(t) || /^\d{2}x\d{2}$/.test(t)) { x.c = 'sz'; sizes.push(t.toUpperCase()); continue; }
      if (LETTER.test(t) && x.n === 1 && t !== 'tu' && !/['’`´]/.test(x.w) && !(T[k + 1] && T[k + 1].wi === x.wi)) { x.c = 'sz'; sizes.push(t.toUpperCase()); continue; }
      if (t === 'tu' && x.n === 1) { x.c = 'sz'; sizes.push('TU'); continue; }
      if (/^\d{2}\.5$/.test(t) && +t >= 16 && +t <= 50) { x.c = 'sz'; sizes.push(t.replace('.', ',')); continue; }
    }

    // 5. lot (« lot de 3 », « x2 », « 3 paires »)
    for (let k = 0; k < T.length; k++) {
      const t = T[k].t, nx = T[k + 1];
      if (T[k].c) continue;
      if (/^(lot|lots|bundle)$/.test(t) || /^x[2-9]\d?$/.test(t)) { T[k].c = 'lot'; R.lot = true; }
      else if (/^[2-9]\d?$/.test(t) && nx && /^(paires|articles|pulls|robes|jeans|vetements|exemplaires|livres|jeux|figurines)$/.test(nx.t)) { mark(k, k + 2, 'lot'); R.lot = true; k++; }
      else if (t === 'x' && nx && /^[2-9]\d?$/.test(nx.t)) { mark(k, k + 2, 'lot'); R.lot = true; k++; }
    }
    if (R.lot) for (let k = 0; k < T.length; k++) if (!T[k].c && T[k - 1] && T[k - 1].c === 'lot' && /^(de|d)$/.test(T[k].t) && T[k + 1] && NUM.test(T[k + 1].t)) { T[k].c = 'f'; T[k + 1].c = 'lot'; }

    // 6. type : le premier mot de type du texte (« veste en jean » → veste), sinon celui du modèle
    const typeAt = (k, lone) => TYW.find((y) => (lone || !y.lone) && y.t[0] !== 'de' && y.t[0] !== 'a' && seq(T, k, y.t));
    let tyHit = null;
    for (const lone of [false, true]) {
      for (let k = 0; k < T.length && !tyHit; k++) { const y = typeAt(k, lone); if (y) tyHit = { i: k, j: k + y.t.length, k: y.k }; }
      if (tyHit) break;
    }
    if (!tyHit) for (let k = 0; k < T.length && !tyHit; k++) { const e = EXTRA.find((y) => seq(T, k, y)); if (e) tyHit = { i: k, j: k + e.length, k: '' }; }
    if (tyHit) {
      mark(tyHit.i, tyHit.j, 'ty');
      R.type = wordsOf(T, (x) => x.c === 'ty').toLowerCase();
      R.typeK = tyHit.k || R.type;
      // autres mots de type : du style (« veste en jean », « sweat à capuche »)
      for (let k = 0; k < T.length; k++) { const y = typeAt(k, false); if (y) mark(k, k + y.t.length, 'sty'); }
    } else if (R.model && R.model.type) { R.type = R.model.type; R.typeK = R.model.type; }
    else if (polo) { R.type = 'polo'; R.typeK = 'polo'; }

    // 7. genre, couleur, style, mots vides
    for (const x of T) if (!x.c && GEN2[x.t]) { x.c = 'g'; R.genre = R.genre || GEN2[x.t]; }
    if (!R.genre && R.kid) R.genre = 'enfant';
    for (let k = 0; k < T.length; k++) {
      if (T[k].c || !COL2.has(T[k].t)) continue;
      const k0 = k;
      T[k].c = 'col';
      while (T[k + 1] && !T[k + 1].c && COLMOD.has(T[k + 1].t)) T[++k].c = 'col';
      if (!R.color) R.color = wordsOf(T.slice(k0, k + 1), () => true).toLowerCase();
    }
    // groupes de mots de style (« col roulé ») : gardés ensemble (p = début du groupe)
    for (let k = 0; k < T.length; k++) { const p = STYP.find((y) => seq(T, k, y)); if (p) { for (let e = k; e < k + p.length; e++) { T[e].c = 'sty'; T[e].p = k; } } }
    for (const x of T) {
      if (x.c) continue;
      if (STY.has(x.t)) x.c = 'sty';
      else if (SOFT.has(x.t) || /^0\d$/.test(x.t)) x.c = 'soft';
      // lettre seule, sauf collée à un nombre dans le même mot (« V-10 », « T-800 ») : c'est le modèle
      else if (FILL2.has(x.t) || FILL.has(x.t) || (x.t.length === 1 && !/\d/.test(x.t) && !(x.n > 1 && T.some((y) => y.wi === x.wi && /\d/.test(y.t))))) x.c = 'f';
    }

    // 8. nombres restants : pointure ou taille (16 à 50) sauf pour l'électronique, sinon numéro de modèle (« 501 », « Jordan 4 »)
    const elec = R.bcat === 'électronique' || ELEC.test(fold(R.typeK || R.type));
    for (const x of T) {
      if (x.c || !NUM.test(x.t)) continue;
      const n = parseFloat(x.t);
      if (!elec && n >= 16 && n <= 50 && (Number.isInteger(n) || /\.5$/.test(x.t))) { x.c = 'sz'; sizes.push(x.t.replace('.', ',')); }
      else x.c = 'm';
    }
    // 9. mots restants : avec une marque ou un modèle connu, ils précisent le modèle (« Jordan 1 Mid », « Kipling Seoul ») ;
    // sans marque, ils décrivent l'article (« pull norvégien »). Participes (« brodée », « satinée ») : du style.
    const named = !!R.marque || !!R.model;
    // sans marque ni type (ou livre, jeu, jouet, DVD) : 2 mots inconnus ou plus = un titre (« harry potter à l'école des sorciers »)
    const titled = !named && (!R.typeK || /^(livre|jeu|jouet|jeu de societe|dvd|vinyle|vinyles|cd|manga|bd|roman)$/.test(fold(R.typeK)))
      && T.filter((x) => !x.c).length >= 2;
    for (const x of T) {
      if (x.c) continue;
      x.c = (named || titled) && !/(ee|ees|ie|ies)$/.test(x.t) ? 'm' : 'sty';
      x.guess = true; // mot inconnu : classé par défaut
    }
    // « W32 L34 » : tour de taille et longueur ensemble
    const w = sizes.find((x) => /^W\d/.test(x)), l = sizes.find((x) => /^L\d/.test(x));
    R.size = w && l ? `${w} ${l}` : sizes[0] || '';
    return R;
  }

  // Mots d'origine (casse conservée) des mots normalisés retenus ; un mot coupé en morceaux (« T-shirt ») est rendu entier.
  function wordsOf(T, pred, title) {
    const out = [];
    let last = -1;
    T.forEach((x) => {
      if (!pred(x) || x.wi === last) return;
      const all = T.filter((y) => y.wi === x.wi);
      if (all.every((y) => pred(y))) { out.push(wd(x)); last = x.wi; } else out.push(x.t);
    });
    return out.filter(Boolean).join(' ');
  }
  const UP = /^(og|se|fe|xl|oled|gba|snes|nes|ds|x|s|xs|xr|tn|nmd|rs|gt|gtx)$/;
  // Modèle affiché : nom du dictionnaire si le texte est tout en minuscules ou en majuscules (« iphone » → « iPhone »), sinon tel que tapé.
  function modelOf(R, q) {
    const raw = String(q || '');
    const flat = raw === raw.toLowerCase() || raw === raw.toUpperCase();
    const out = [];
    let last = -1;
    R.T.forEach((x, k) => {
      if (x.c !== 'm' || x.wi <= last) return;
      const s = R.models.find((y) => y.i === k);
      if (s && flat) {
        // « switch oled » → « Switch OLED », « af1 » → « Air Force 1 »
        const nt = tk(s.m.name), nw = s.m.name.split(' ');
        const span = R.T.slice(s.i, s.j);
        if (!span.some((y) => nt.includes(y.t)) || span.length === nt.length) out.push(s.m.name);
        else for (const y of span) { const p = nt.indexOf(y.t); out.push(p >= 0 && nw.length === nt.length ? nw[p] : UP.test(y.t) ? y.t.toUpperCase() : y.t[0].toUpperCase() + y.t.slice(1)); }
        for (let e = s.i; e < s.j; e++) last = Math.max(last, R.T[e].wi);
        return;
      }
      const all = R.T.filter((y) => y.wi === x.wi);
      let w = all.every((y) => y.c === 'm') ? strip(x.w) : x.t;
      if (flat && VAR.has(fold(w))) w = UP.test(fold(w)) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase();
      out.push(w);
      last = x.wi;
    });
    return out.join(' ');
  }

  // Texte tapé (« Nike Air Max 90 blanche 42 ») → { marque, type, modele, couleur, genre, taille, capacite, style }.
  // Marque : dictionnaire (variantes : levis, tnf, doc martens…), sinon celles des annonces trouvées (champ marque de Vinted).
  function parseQuery(q, items) {
    const R = analyse(q, items);
    const o = {
      marque: R.marque, type: R.type, modele: modelOf(R, q), couleur: R.color || '',
      genre: R.genre, taille: R.size, capacite: R.cap, style: wordsOf(R.T, (x) => x.c === 'sty').toLowerCase(),
    };
    if (R.lot) o.lot = true;
    return o;
  }

  // Recherche Vinted propre : sans taille, état, mots vides ni mot répété, 6 mots au plus.
  // keepColor : garder la couleur (recherche écrite par l'IA, qui a choisi de la mettre).
  function cleanSearch(text, opt = {}) {
    const R = analyse(text, opt.items);
    const named = !!R.marque || !!R.model;
    const keep = (x) => ['b', 'm', 'cap', 'lot', 'ty', 'sty', 'g'].includes(x.c) || (opt.keepColor && x.c === 'col') || (x.c === 'soft' && !named);
    let ws = [];
    let last = -1;
    R.T.forEach((x) => {
      if (!keep(x) || x.wi === last) return;
      const all = R.T.filter((y) => y.wi === x.wi);
      const w = all.every(keep) ? wd(x) : x.t;
      last = x.wi;
      if (w && !ws.some((y) => fold(y.w) === fold(w))) ws.push({ w, c: x.c, g: GEN2[x.t] });
    });
    // trop long : on retire d'abord la couleur, le genre (sauf enfant), les mots d'édition, le style, puis le type s'il y a un modèle
    for (const c of ['col', 'g', 'soft', 'sty', 'ty']) {
      while (ws.length > 6) {
        let i = -1;
        ws.forEach((y, k) => { if (y.c === c && !(c === 'g' && y.g === 'enfant') && !(c === 'ty' && !named)) i = k; });
        if (i < 0) break;
        ws.splice(i, 1);
      }
    }
    return ws.slice(0, 6).map((y) => y.w).join(' ');
  }

  // Mots de style d'un article (champ style de l'IA, puis recherche et texte tapé) : « jacquard », « col roulé »…
  function styleWords(info) {
    const out = [];
    const add = (w) => { if (w && !out.some((y) => fold(y) === fold(w))) out.push(w); };
    for (const s of [info.style, info.recherche, info.typed]) {
      if (!s) continue;
      const T = analyse(s).T;
      for (let k = 0; k < T.length; k++) {
        if (T[k].c !== 'sty') continue;
        let e = k;
        while (T[k].p != null && T[e + 1] && T[e + 1].p === T[k].p) e++;
        add(T.slice(k, e + 1).map((y) => (y.n === 1 ? strip(y.w).toLowerCase() : y.t)).join(' '));
        k = e;
      }
    }
    return out.slice(0, 4);
  }

  // Capacité citée dans un texte (« 128Go », « 256 GB » → « 128 Go ») : pour comparer les annonces d'un téléphone ou d'une console.
  const capOf = (text) => analyse(text).cap;
  // Modèle reconnu dans le dictionnaire (« Air Max 90 », « iPhone 12 ») → { name, brand, type } ou null.
  const knownModel = (text) => { const R = analyse(text); return R.model ? { name: R.model.name, brand: R.model.brand, type: R.model.type, alone: R.model.alone } : null; };

  // Mots de style d'un article sans modèle (« jacquard », « nordique », « longue », « fleurie »…) : ce qui le distingue
  // des autres articles du même type. Sans couleur, taille, genre, ni le type lui-même.
  const DESC_SKIP = new Set([...FILL, ...COLORS, 'homme', 'hommes', 'femme', 'femmes', 'enfant', 'enfants', 'fille', 'filles', 'garcon', 'garcons',
    'mixte', 'unisexe', 'bebe', 'adulte', 'marque', 'article', 'style', 'motif', 'motifs', 'look']);
  function descWords(info) {
    const g = typeGroup(info.type);
    const tw = new Set(g ? g.words.flatMap((w) => w.split(' ')) : []);
    const M = info.marque ? norm(info.marque) : '';
    const out = [];
    for (const w of norm([info.style, info.recherche, info.typed].filter(Boolean).join(' ')).trim().split(' ')) {
      if (w.length < 3 || /\d/.test(w) || DESC_SKIP.has(w) || tw.has(w) || out.includes(w) || (M && M.includes(' ' + w + ' '))) continue;
      out.push(w);
    }
    return out.slice(0, 6);
  }

  // Requêtes Vinted à essayer, de la plus précise à la plus large, 4 au plus, sans doublon (mêmes mots dans un autre ordre = doublon).
  // Jamais un type seul (« pull ») ; sans marque ni modèle, le style est gardé (« pull jacquard nordique ») ;
  // électronique : la capacité est gardée (« iPhone 12 Pro 128 Go »), puis le modèle sans capacité.
  // Autre nom du même type, aussi tapé par les acheteurs (« sweat à capuche » / « hoodie », « baskets » / « sneakers ») :
  // une requête de plus quand il n'y a pas de modèle (le modèle suffit à trouver les annonces).
  function synOf(ty, ctx) {
    const t = fold(ty).replace(/[^a-z]+/g, ' ').trim();
    if (/^(sweat|sweatshirt|sweat shirt|sweat a capuche)$/.test(t)) return /capuche|hoodie/.test(ctx) ? 'hoodie' : '';
    return { hoodie: 'sweat capuche', baskets: 'sneakers', basket: 'sneakers', sneakers: 'baskets', sneaker: 'baskets', doudoune: 'puffer', puffer: 'doudoune',
      gilet: 'cardigan', cardigan: 'gilet', blouson: 'bomber', bomber: 'blouson' }[t] || '';
  }
  function searchQueries(info, typed) {
    info = info || {};
    const T0 = String(typed || info.typed || '').trim();
    const m = String(info.marque || '').trim(), mo = String(info.modele || '').trim(), ty = String(info.type || '').trim(), cap = String(info.capacite || '').trim();
    const kid = info.genre === 'enfant' ? 'enfant' : '';
    const lot = /\blot\b/.test(fold([info.recherche, T0].join(' '))) ? 'lot' : '';
    const km = mo ? knownModel(`${m} ${mo}`) : null;
    // modèle reconnaissable seul (iPhone, Galaxy, PlayStation) : la marque n'aide pas la recherche
    const mb = km && km.alone && BR && BR.same(km.brand, m || km.brand) && /^(Apple|Samsung|Sony|Nintendo|Microsoft|Google|Xiaomi|Amazon)$/.test(km.brand) ? '' : m;
    const sty = styleWords(info);
    const list = [];
    if (info.recherche) list.push(cleanSearch(info.recherche, { keepColor: true }));
    // marque + modèle avant le texte tapé : même requête, mais avec le vrai nom de la marque (« tnf » → « The North Face »)
    if (mo) list.push([lot, mb, mo, cap].join(' '));
    if (T0) list.push(cleanSearch(T0));
    if (mo) {
      if (cap) list.push([lot, mb, mo].join(' '));
      // modèle peu distinctif sans marque (« Bella ») : avec le type
      if (!m && !km && !/\d/.test(mo) && ty) list.push([lot, ty, mo].join(' '));
    } else if (m) {
      if (ty) list.push([lot, m, ty, sty[0] || '', kid].join(' '), [lot, m, ty, kid].join(' '));
    } else if (ty && sty.length) {
      list.push([lot, ty, ...sty.slice(0, 2), kid].join(' '));
    }
    const syn = mo ? '' : synOf(ty, fold([info.style, info.recherche, T0].join(' ')));
    // (le synonyme ne remplace pas un mot de style : « sweat capuche » → « hoodie », pas « hoodie capuche »)
    const sty2 = sty.filter((x) => !/capuche|hoodie/.test(fold(x)));
    if (syn && m) list.push([lot, m, syn, kid].join(' '));
    else if (syn && sty2.length) list.push([lot, syn, ...sty2.slice(0, 2), kid].join(' '));
    const seen = new Set(), out = [], mt = new Set(m ? tk(m) : []);
    for (const q0 of list) {
      const q = q0.replace(/\s+/g, ' ').trim();
      if (q.length < 2 || lone(q)) continue;
      // même requête à la marque près (« Apple iPhone 12 » / « iPhone 12 », « tnf » / « The North Face ») ou à l'ordre des mots près : doublon
      const T = tk(q.replace(/(\d)([a-z])/gi, '$1 $2')).map((t) => ({ gb: 'go', giga: 'go', tb: 'to' }[t] || t)).map((t, wi) => ({ t, wi, w: t }));
      const inB = new Set(BR ? BR.scan(T).flatMap((f) => T.slice(f.i, f.j).map((x) => x.wi)) : []);
      const k = [...new Set(T.filter((x) => !inB.has(x.wi) && !mt.has(x.t)).map((x) => x.t))].sort().join(' ');
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(q);
    }
    // Rien de précis (type seul) : type + matière ou couleur, faute de mieux (jamais le type tout seul).
    if (!out.length && ty && (info.matiere || info.couleur)) {
      out.push([lot, ty, info.matiere, info.couleur, kid].filter(Boolean).join(' '));
      if (syn) out.push([lot, syn, info.matiere, info.couleur, kid].filter(Boolean).join(' '));
    }
    // de la plus précise (plus de mots utiles) à la plus large ; à égalité, l'ordre ci-dessus
    const score = (q) => tk(q).filter((w) => !FILL2.has(w)).length;
    // le synonyme passe après les requêtes avec le mot tapé ou choisi par l'IA
    const isSyn = (q) => !!syn && tk(q).join(' ').includes(tk(syn).join(' ')) && !tk(T0 + ' ' + (info.recherche || '')).join(' ').includes(tk(syn).join(' '));
    return out.map((q, i) => ({ q, i, s: isSyn(q) ? 0 : score(q) })).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, 4).map((x) => x.q);
  }
  // Requête qui ne dit que le type (« pull », « pull homme noir ») : trop large pour estimer.
  function lone(q) {
    const R = analyse(q);
    return !R.T.some((x) => ['b', 'm', 'cap', 'sty', 'lot'].includes(x.c));
  }

  const brandSame = (a, b) => { const x = compact(a), y = compact(b); return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x)))); };

  // ------------------------------------------------------------ correspondance annonce ↔ article cherché
  // Marques écrites autrement sur Vinted (champ marque ou titre). Le premier nom est la forme de référence.
  // « Tommy Jeans » reste une autre marque que « Tommy Hilfiger » (prix plus bas).
  const BRAND_ALIAS = [
    ['the north face', 'north face', 'northface', 'tnf'],
    ["levi's", 'levis', 'levi strauss', 'levi s'],
    ['ralph lauren', 'polo ralph lauren', 'polo by ralph lauren', 'lauren ralph lauren', 'polo rl', 'rl'],
    ['dr martens', 'dr. martens', 'doc martens', 'docs martens', 'doc marten', 'dr marten', 'doc martins', 'dr martins'],
    ['saint laurent', 'yves saint laurent', 'ysl'],
    ['louis vuitton', 'lv'],
    ['tommy hilfiger', 'tommy'],
    ['calvin klein', 'calvin klein jeans', 'ck'],
    ['sony', 'playstation', 'sony playstation'],
    ['nike', 'jordan', 'air jordan', 'nike jordan'],
    ['carhartt', 'carhartt wip'],
    ['western digital', 'wd', 'westerndigital'],
    ['lacie', 'la cie'],
    ['sandisk', 'san disk'],
    ['h&m', 'hm', 'h et m', 'h and m'],
    ['adidas', 'adidas originals'],
    ['converse', 'converse all star'],
  ];
  const ALIAS_IX = new Map();
  BRAND_ALIAS.forEach((g) => g.forEach((a) => ALIAS_IX.set(compact(a), g)));
  const aliasesOf = (b) => ALIAS_IX.get(compact(b)) || [b];
  const brandOk = (a, b) => brandSame(a, b) || (!!ALIAS_IX.get(compact(a)) && ALIAS_IX.get(compact(a)) === ALIAS_IX.get(compact(b)));
  // Modèles qui suffisent à dire la marque quand le vendeur ne l'a pas écrite (« AirPods Pro 2 » = Apple).
  const IMPLIED = [
    [/ (iphone|ipad|airpods|macbook|imac|ipod|apple watch) /, 'apple'],
    [/ (ps ?[345]|playstation|dualsense|dualshock) /, 'sony'],
    [/ (galaxy) /, 'samsung'],
    [/ (air max|air force|af1|dunk|air jordan|jordan [1-9]|cortez|vapormax|tech fleece) /, 'nike'],
    [/ (stan smith|superstar|gazelle|samba|campus 00s|spezial|yeezy) /, 'adidas'],
    [/ (nuptse|himalayan) /, 'the north face'],
    [/ (le pliage|pliage) /, 'longchamp'],
    [/ (neverfull|speedy|keepall) /, 'louis vuitton'],
    [/ (chuck taylor|all star) /, 'converse'],
    [/ (old skool|sk8 hi) /, 'vans'],
    [/ (nintendo switch|joy con) /, 'nintendo'],
  ];
  // La marque cherchée est-elle dans le titre (T = norm(titre)) ?
  function brandIn(marque, T) {
    const C = T.replace(/ /g, '');
    for (const a of aliasesOf(marque)) {
      const n = norm(a).trim(), c = compact(a);
      if (n && (T.includes(' ' + n + ' ') || (c.length >= 4 && C.includes(c)))) return true;
    }
    const k = compact(aliasesOf(marque)[0]);
    return IMPLIED.some(([re, b]) => compact(b) === k && re.test(T));
  }

  // Écritures d'un même modèle : « AF1 » = « Air Force 1 », « PlayStation 5 » = « PS5 », « 128GB » = « 128 Go ».
  const canon = (s) => norm(s).replace(/ playstation ?(\d) /g, ' ps$1 ').replace(/ af ?1 /g, ' air force 1 ').replace(/ am ?(90|95|97|270) /g, ' air max $1 ').replace(/ (nike )?air jordan /g, ' jordan ')
    .replace(/ (\d+) ?(gb|go|giga) /g, ' $1 go ').replace(/ (\d+) ?(tb|to) /g, ' $1 to ').replace(/ ([a-z]+)(\d+) /g, ' $1 $2 ');
  const PRODUCT = / (iphone|ipad|airpods|macbook|imac|ipod) /;
  // Noms de marque qui font aussi partie du nom du modèle : gardés dans le modèle.
  const INMODEL = new Set(['jordan', 'air jordan', 'nike jordan', 'playstation', 'sony playstation']);
  const FOOT = new Set(['baskets', 'chaussures', 'bottes', 'sandales']);
  const SNEAKER = / (air max|air force|dunk|jordan|blazer|cortez|stan smith|superstar|gazelle|samba|chuck taylor|all star|old skool|sk8|nike|adidas|converse|vans|new balance|asics|puma|reebok|salomon|timberland|ugg|dr martens|1460|1461) /;
  const FLAT = new Set(['telephone', 'ecouteurs', 'enceinte', 'tablette', 'ordinateur', 'appareil photo', 'console', 'manette', 'jeu', 'livre', 'jeu de societe', 'jouet', 'lampe', 'vase', 'velo', 'poussette']);
  // Taille d'un sac : S (petit modèle, PM), M (moyen, MM), L (grand, GM), XL.
  const BAGSZ = { xs: 'XS', s: 'S', pm: 'S', petit: 'S', m: 'M', mm: 'M', moyen: 'M', l: 'L', gm: 'L', grand: 'L', xl: 'XL', 'tres grand': 'XL', xxl: 'XL' };
  function bagSizeOf(T, last) {
    let m = / (?:taille|format|size|modele) (xs|s|m|l|xl|xxl) /.exec(T) || / (petit|moyen|grand|tres grand) (?:modele|format|taille) /.exec(T) || / (pm|mm|gm) /.exec(T);
    if (!m && last) m = new RegExp(` ${last.replace(/[^a-z0-9]/g, '\\$&')} (?:original |classic )?(xs|s|m|l|xl) `).exec(T);
    return m ? BAGSZ[m[1]] : null;
  }

  // Ce qui définit le modèle cherché, calculé une fois par recherche : mots exigés, hauteur, taille de sac, famille.
  const MCACHE = new WeakMap();
  function modelInfo(info) {
    if (MCACHE.has(info)) return MCACHE.get(info);
    const g = typeGroup(info.type);
    const qtxt = norm([info.recherche, info.typed].filter(Boolean).join(' '));
    let c = info.modele ? canon(info.modele) : '';
    // « iphone 12 » tapé : le mot « iphone » est le modèle, pas seulement le type
    if (c) { const p = PRODUCT.exec(qtxt); if (p && !c.includes(' ' + p[1] + ' ')) c = ' ' + p[1] + c; }
    // la marque est vérifiée à part : on la retire du modèle (« levis 501 » → « 501 »)
    // (sauf quand le nom de marque fait partie du nom du modèle : « Air Jordan 1 »)
    if (info.marque) for (const a of [...aliasesOf(info.marque), info.marque].map((x) => norm(x).trim()).filter((x) => x && !INMODEL.has(x)).sort((a, b) => b.length - a.length)) c = c.split(' ' + a + ' ').join(' ');
    // nom de modèle pris pour la marque par le texte tapé (« air jordan 1 mid » → marque Jordan, modèle « air 1 mid ») : remis
    if (c) { const cq = canon(qtxt); for (const w of INMODEL) if (cq.includes(' ' + w + ' ') && !c.includes(' ' + w + ' ')) c = c.includes(' air ') && w === 'jordan' ? c.replace(' air ', ' jordan ') : ' ' + w + c; }
    // marque restée dans le modèle tapé (« north face nuptse ») ou déduite du modèle (« air force 1 » → Nike)
    let implied = '';
    if (!info.marque && c) {
      for (const g2 of BRAND_ALIAS) for (const a of g2) {
        const n = norm(a).trim();
        if (n.length >= 3 && c.includes(' ' + n + ' ')) { implied = implied || g2[0]; if (!INMODEL.has(n)) c = c.split(' ' + n + ' ').join(' '); }
      }
      implied = implied || (IMPLIED.find(([re]) => re.test(c)) || [])[1] || '';
    }
    // mots du type de l'article (« Detroit Jacket » → « Detroit ») : vérifiés par le type, pas exigés dans le titre
    if (g) for (const w of g.words) if (!PRODUCT.test(' ' + w + ' ') && !/^(pochette|sacoche|housse|etui)$/.test(w)) c = c.split(' ' + w + ' ').join(' ');
    // tailles (W32, L34, EU 42, « taille M », « grand modèle »), unités de capacité (le nombre suffit)
    c = c.replace(/ (w|l|eu|t) ?\d{2} /g, ' ').replace(/ (w|l|eu|t) ?\d{2} /g, ' ').replace(/ (\d+) (go|to) /g, ' $1 ')
      .replace(/ (taille|format|size) (xxs|xs|s|m|l|xl|xxl) /g, ' ').replace(/ (petit|moyen|grand|tres grand) (modele|format) /g, ' ')
      // « grand » seul en fin de modèle (le mot « modèle » retiré par l'analyse du texte) : c'est la taille du sac
      .replace(/ (petit|moyen|grand|tres grand) $/, ' ');
    const foot = g ? FOOT.has(g.k) : SNEAKER.test(c) || SNEAKER.test(qtxt);
    // pointure en fin de texte (« air force 1 low 42 »)
    const nums = c.match(/\b\d+\b/g) || [];
    const lastN = / (\d{2})(?: 5)? $/.exec(c);
    if (lastN && +lastN[1] >= 35 && +lastN[1] <= 48 && (foot || nums.length >= 2)) c = c.slice(0, lastN.index) + ' ';
    // hauteur : « Low » est la version par défaut (rarement écrite), « Mid » et « High » sont d'autres modèles
    const hm = / (low|mid|high) /.exec(c);
    const height = hm ? hm[1] : null;
    if (height === 'low') c = c.replace(/ low /g, ' ');
    c = c.replace(/\s+/g, ' ').trim();
    if (c && !S.tokens(c).length && info.marque) c = `${norm(aliasesOf(info.marque)[0]).trim()} ${c}`;
    const toks = S.tokens(c);
    const bag = !!g && g.k === 'sac';
    let bagSize = null;
    if (bag || / pliage | neverfull | speedy /.test(' ' + c + ' ')) {
      const t = fold(info.taille || '').trim();
      bagSize = BAGSZ[t] || bagSizeOf(qtxt, toks[toks.length - 1]) || null;
    }
    // livres, jouets, électronique, déco : pas de tri enfant / adulte (« Folio junior », « jouet enfant »)
    const gq = g || typeOf([info.typed, info.recherche, info.modele].filter(Boolean).join(' '));
    const M = { core: c, toks, height, foot, bag: bag || !!bagSize, bagSize, g, implied, ageless: !!gq && FLAT.has(gq.k),
      console: / (ps \d|ps\d|xbox|switch|console) /.test(' ' + c + ' ' + qtxt + ' ') || (!!g && g.k === 'console'),
      pliage: / pliage /.test(' ' + c + ' '),
      storage: / (disque|hdd|ssd|elements|my passport|mypassport|my book|expansion|canvio|rugged|one touch|t7|cle usb) /.test(' ' + c + ' ' + qtxt + ' ') || /disque/.test(fold(info.type || '')) };
    MCACHE.set(info, M);
    return M;
  }

  // Types d'articles présents dans un titre (pour repérer « Short Levi's 501 » quand on cherche un jean).
  const XTYPES = [{ k: 'dvd', words: ['dvd', 'blu ray', 'bluray'] }, { k: 'musique', words: ['cd', 'vinyle', 'vinyl'] }];
  const NOTYPE = new Set(['de', 'a', 'top', 'crop', 'body', 'portable', 'casque', 'tennis', 'running', 'audio', 'camera', 'gilet']);
  const FAMILY = [['baskets', 'chaussures', 'bottes', 'sandales'], ['pull', 'sweat'], ['veste', 'manteau'], ['t-shirt', 'top', 'maillot'], ['chemise', 'top'],
    ['jean', 'pantalon'], ['short', 'maillot de bain'], ['jeu', 'jeu de societe', 'jouet'], ['robe', 'combinaison']];
  const compat = (a, b) => a === b || FAMILY.some((f) => f.includes(a) && f.includes(b));
  function typesIn(T) {
    const words = new Set(T.trim().split(' '));
    for (const w of [...words]) if (w.length > 3 && w.endsWith('s')) words.add(w.slice(0, -1));
    const out = new Set();
    for (const t of [...TYPES, ...XTYPES]) if (t.words.some((w) => !NOTYPE.has(w) && (w.includes(' ') ? T.includes(' ' + w + ' ') : words.has(w)))) out.add(t.k);
    return out;
  }
  // Titre sans la marque, sans la matière (« veste en jean ») ni ce qui est vendu avec (« + manette »).
  function typeText(tn, info, it) {
    let t = tn;
    for (const b of [...(info.marque ? aliasesOf(info.marque) : []), it.brand || ''].map((x) => norm(x).trim()).filter((x) => x.length > 1).sort((a, b) => b.length - a.length)) t = t.split(' ' + b + ' ').join(' ');
    t = t.replace(/ en (jean|denim|cuir|laine|coton|lin|soie|daim|velours|satin|maille|tricot|polaire|nylon) /g, ' ');
    const cut = / (avec|\+|inclus|incluse|fourni|fournie|offert|offerte) /.exec(t);
    return cut ? t.slice(0, cut.index) + ' ' : t;
  }
  // Variante qui change le prix, absente de la recherche : « custom », « Off-White », « Digital Edition », « sans manches », « Néo »…
  function variantOf(tn, Q, M) {
    const t = tn.replace(/ custom (slim )?fit /g, ' ');
    const out = [];
    const v1 = / (custom|customs|customise|customisee|customisees|customises|personnalise|personnalisee|peinte? main|collector|off white|travis scott|sacai|fragment) /.exec(t);
    if (v1) out.push(v1[1]);
    if (M.console) { const v = / (digital|digitale|numerique|sans lecteur|oled) /.exec(t); if (v) out.push(v[1] === 'oled' ? 'oled' : 'digital'); }
    if (M.g && ['manteau', 'veste', 'pull', 'sweat'].includes(M.g.k)) { const v = / (sans manches) /.exec(t); if (v) out.push(v[1]); }
    if (M.g && M.g.k === 'livre') { const v = / (illustre|illustree|collector) /.exec(t); if (v) out.push(v[1]); }
    if (M.pliage) { const v = / (neo|cuir|club|energy|xtra|filet|replay) /.exec(t); if (v) out.push(v[1]); }
    // stockage et multimédia : « WD Elements Play » (lecteur multimédia), « Desktop » (disque 3,5" sur secteur), boîtier ou NAS ≠ disque portable
    if (M.storage) { const v = / (play|tv|media player|multimedia|desktop|nas|boitier|dock|station d accueil) /.exec(t.replace(/ plug (and |n |& )?play /g, ' ')); if (v) out.push(v[1]); }
    return out.find((v) => !Q.includes(' ' + v + ' ')) || null;
  }
  // Enfant / adulte d'après le titre et la taille (pointure ≤ 34, « 8 ans », « 128 cm »).
  function ageOf(it, foot) {
    const tn = norm(it.title).replace(/ (folio|pocket|bibliotheque) (junior|jeunesse|rose|verte) /g, ' '), sz = fold(it.size || '').trim();
    if (KID.test(tn) || KID.test(' ' + sz + ' ') || /\b([5-9]\d|1[0-7]\d) ?cm\b/.test(sz)) return 'kid';
    const n = /^(?:eu ?)?(\d{2})(?:[.,]5)?$/.exec(sz);
    if (foot && n) return +n[1] <= 34 ? 'kid' : 'adult';
    if (/\b(homme|hommes|femme|femmes|women|men|adulte)\b/.test(tn)) return 'adult';
    if (/^(xxs|xs|s|m|l|xl|xxl|xxxl|\d?xl|w ?\d{2}.*|(3[4-9]|4\d|5[0-6]))$/.test(sz)) return 'adult';
    return null;
  }

  // Capacités écrites dans un texte, ramenées à une unité (Go, ml) : « 128Go », « 1 To », « 100 ml » → ['128go', '1000go', '100ml'].
  const CAPRE = /(\d+(?:[.,]\d+)?) ?(go|gb|giga|gigas|to|tb|ml|cl)\b/g;
  function capsIn(text) {
    const out = [];
    for (const m of fold(text).matchAll(CAPRE)) {
      const v = parseFloat(m[1].replace(',', '.')), u = m[2];
      out.push(/^(to|tb)$/.test(u) ? v * 1000 + 'go' : u === 'cl' ? v * 10 + 'ml' : u === 'ml' ? v + 'ml' : v + 'go');
    }
    return out;
  }
  // Pertinence d'une annonce pour l'article cherché (0..1). strict = le type doit être dans le titre quand il n'y a pas de modèle.
  function rel(info, it, strict) {
    const title = String(it.title || '');
    const tn = norm(title);
    const T = norm(title + ' ' + (it.brand || ''));
    const Q = norm([info.recherche, info.marque, info.modele, info.type, info.typed].filter(Boolean).join(' '));
    const M = modelInfo(info);
    // annonce sans vrai prix (échange, « ne pas acheter », recherche)
    if (JUNK.test(tn)) return 0;
    // lot, coffret, intégrale (sauf si on cherche un lot)
    const lot = LOT.exec(tn);
    if (lot && !/ (lot|lots) /.test(Q) && !Q.includes(' ' + lot[0].trim() + ' ')) return 0;
    // copie (« réplique », « type Nike », « style Nuptse »)
    if (!COPY.test(Q) && copyIn(title)) return 0;
    const mq = info.marque || M.implied;
    if (!/ (type|style|facon|inspire\w*|imitation) /.test(Q)) {
      const names = mq ? aliasesOf(mq).map((a) => norm(a).trim()).filter(Boolean) : [];
      for (const m of tn.matchAll(/ (type|style|facon|inspire|inspiree|inspires|inspirees|inspiration|imitation) (?:(?:une?|des|les?|la|de|du|d) )?((?:\S+ ?){1,3})/g)) {
        const after = ' ' + m[2].trim() + ' ';
        if (names.some((n) => after.startsWith(' ' + n + ' ')) || (M.toks[0] && after.startsWith(' ' + M.toks[0] + ' ')) || IMPLIED.some(([re]) => re.test(after))) return 0;
      }
    }
    // marque : celle de l'annonce doit être la même ; sans marque renseignée, elle doit être dans le titre (ou dite par le modèle)
    if (info.marque) {
      if (it.brand && !brandOk(it.brand, info.marque)) return 0;
      if (!it.brand && !brandIn(info.marque, tn)) return 0;
    } else if (M.implied && it.brand && !brandOk(it.brand, M.implied)) return 0;
    // enfant ≠ adulte (prix très différents)
    if (!M.ageless) {
      const age = ageOf(it, M.foot);
      if (info.genre === 'enfant' ? age === 'adult' || (age !== 'kid' && strict) : age === 'kid') return 0;
    }
    let s = 1;
    if (M.core) {
      // même modèle : numéro, variante (Pro, Max…), pas une pièce ou un accessoire (règles de stats.js)
      // la marque est déjà vérifiée : les mots du modèle doivent être dans le titre (« Le Pliage », « Air Max 90 »)
      let tt = canon(title + ' ' + (it.brand || ''));
      // année (« Nuptse 1996 », « Air Force 1 '07 ») ≠ numéro de modèle
      tt = tt.replace(/ (19[5-9]\d|20[0-3]\d|0\d) /g, (x, y) => (M.core.includes(y) ? x : ' ')).replace(/ (19[5-9]\d|20[0-3]\d|0\d) /g, (x, y) => (M.core.includes(y) ? x : ' '));
      if (M.console) tt = tt.replace(/ (edition numerique|numerique|digitale|sans lecteur) /g, ' digital ');
      s = S.relevance(M.core, tt);
      // modèle de 3 mots ou plus (« Harry Potter école sorciers ») : 2 sur 3 au moins, pas un seul mot commun
      if (s < (M.toks.length >= 3 ? 0.67 : S.MIN_REL)) return 0;
      // hauteur : sans « Mid »/« High » dans la recherche, les versions montantes sont un autre modèle
      if (M.foot && (!M.height || M.height === 'low') && / (mid|high|montante|montantes) /.test(tn)) return 0;
      // taille de sac (Le Pliage S ≠ M ≠ L)
      // (taille non écrite dans le titre : gardé, mais compte moins que les annonces de la bonne taille)
      if (M.bagSize) { const b = bagSizeOf(tn, M.toks[M.toks.length - 1]); if (b && b !== M.bagSize) return 0; if (!b) s *= 0.6; }
    } else if (!info.marque && !info.type) {
      s = S.relevance(canon(info.typed || info.recherche || ''), canon(title));
      if (s < S.MIN_REL) return 0;
    }
    if (variantOf(tn, Q, M)) return 0;
    // capacité demandée (« 64 Go », « 100 ml ») : une autre capacité écrite dans le titre est un autre article
    const cq = capsIn(info.capacite || '');
    if (cq.length) { const ct = capsIn(title); if (ct.length && !ct.some((x) => cq.includes(x))) return 0; }
    const g = M.g;
    if (g) {
      // autre type d'article dans le titre (« Short Levi's 501 », « Pull Polo Ralph Lauren », « Manette PS5 »)
      const tt = typeText(tn, info, it), types = typesIn(tt);
      if (!types.has(g.k) && [...types].some((k) => !compat(g.k, k))) return 0;
      if (!g.words.some((w) => has(T, w))) {
        if (strict && !M.core) return 0;
        s *= M.core ? 1 : 0.6;
      }
    }
    // accessoire ou pièce pour l'article (« housse pour… », « boîte vide »), sauf si c'est ce qu'on cherche ou s'il est vendu avec
    const tp = fold(title).replace(/(avec|\+|et|inclus|fourni)\s+(son |sa |ses |le |la |les |un |une |de |d')?(housse|coque|etui|boite|notice|pochette|lacets|chargeur|cable)\w*/g, ' ');
    const pm = PARTX.exec(norm(tp)) || / (boitier)(?: \S+){0,4} (seul|uniquement) /.exec(tn);
    const part = pm && (pm[1] || pm[2]);
    if (part && !Q.includes(' ' + part + ' ')) return 0;
    return s;
  }

  // ------------------------------------------------------------ prix
  const qt = (a, q) => { const p = (a.length - 1) * q, b = Math.floor(p); return a[b + 1] !== undefined ? a[b] + (p - b) * (a[b + 1] - a[b]) : a[b]; };
  // Arrondi « prix Vinted » : 0,50 € sous 10 €, 1 € sous 100 €, 5 € au-delà.
  const roundP = (v) => (v < 10 ? Math.round(v * 2) / 2 : v < 100 ? Math.round(v) : Math.round(v / 5) * 5);
  const floorP = (v) => (v < 10 ? Math.floor(v * 2 + 1e-6) / 2 : v < 100 ? Math.floor(v + 1e-6) : Math.floor(v / 5 + 1e-6) * 5);

  // Marques très copiées : prévenir avant d'acheter (l'IA ne peut pas authentifier un article).
  const FAKE = /\b(louis vuitton|gucci|chanel|dior|hermes|prada|balenciaga|moncler|canada goose|stone island|off white|yeezy|jordan|rolex|cartier|ralph lauren|lacoste|burberry|fendi|celine|saint laurent|ysl|versace|goyard|airpods|dyson|ugg|the north face|supreme|trapstar|corteiz)\b/;
  const fakeRisk = (info) => FAKE.test(norm([info.marque, info.modele, info.recherche, info.typed].join(' ')));

  // Quantile pondéré : identique à qt() quand tous les poids valent 1. pts triés par v : [{ v, w }].
  function wq(pts, q) {
    if (pts.length === 1) return pts[0].v;
    let acc = 0;
    const r = pts.map((p) => { const x = acc + p.w / 2; acc += p.w; return x; });
    const x = r[0] + q * (r[r.length - 1] - r[0]);
    for (let i = 0; i < pts.length - 1; i++) if (x <= r[i + 1]) return pts[i].v + ((x - r[i]) / (r[i + 1] - r[i] || 1)) * (pts[i + 1].v - pts[i].v);
    return pts[pts.length - 1].v;
  }
  // Niveau de prix (log) de chaque état : médiane des annonces de cet état, tirée vers la valeur de départ F
  // quand il y a peu d'annonces (3 annonces fictives). Un meilleur état ne vaut jamais moins qu'un moins bon.
  function condLevels(list, F) {
    const by = Object.fromEntries(COND.map((c) => [c.k, []]));
    for (const i of list) by[(i.c || COND[2]).k].push(Math.log(i.price));
    let num = 0, den = 0;
    const med = {};
    for (const c of COND) { const a = by[c.k].sort((x, y) => x - y); if (a.length) { med[c.k] = qt(a, 0.5); num += a.length * (med[c.k] - Math.log(F[c.k])); den += a.length; } }
    const mu = num / den, K = 3;
    const blocks = [];
    for (const c of [...COND].sort((a, b) => a.rank - b.rank)) {
      const nk = by[c.k].length, prior = mu + Math.log(F[c.k]);
      blocks.push({ l: nk ? (nk * med[c.k] + K * prior) / (nk + K) : prior, w: nk + K, ks: [c.k] });
      while (blocks.length > 1 && blocks[blocks.length - 2].l > blocks[blocks.length - 1].l) {
        const b = blocks.pop(), a = blocks.pop();
        blocks.push({ l: (a.l * a.w + b.l * b.w) / (a.w + b.w), w: a.w + b.w, ks: [...a.ks, ...b.ks] });
      }
    }
    const out = {};
    for (const b of blocks) for (const k of b.ks) out[k] = b.l;
    return out;
  }

  // info : { marque, type, modele, genre, etat, recherche, typed, confiance } ; items : annonces Vinted (vparse.listItems).
  // opt : { exclude: id d'annonce à ignorer, ebay: annonces eBay vendues, now: date (tests),
  //         sold: annonces vues puis disparues (probablement vendues) [{ id, title, price, brand, cond, at, goneAt, user? }],
  //         calib: correction tirée des ventes de l'utilisateur { f, n } (calib.js) }.
  // Annonce : { id, title, price, brand, size, cond, statusId, fav, user, at (date de mise en ligne, si connue) }.
  // → { est, quick, patient, buyMax, n, neff, nSame, nSold, conf, confWhy, flags, byCond, favAvg, demand, comps, ebay, target, basis, wide, ids, estRaw, calib }
  const SOLD_W = 2; // une vente repérée compte comme 2 annonces en vente (prix réellement parti)
  const msOf = (t) => (Number.isFinite(t) && t > 0 ? (t < 1e12 ? t * 1000 : t) : typeof t === 'string' && t ? Date.parse(t) || NaN : NaN);
  function estimate(info, items, opt = {}) {
    const ex = String(opt.exclude ?? '\u0000');
    const all = (items || []).filter((i) => Number.isFinite(i.price) && i.price > 0 && String(i.id) !== ex);
    const seen = new Set();
    const key = (i) => (i.id != null ? 'i' + i.id : 't' + i.title + i.price);
    const uniq = all.filter((i) => { const k = key(i); if (seen.has(k)) return false; seen.add(k); return true; });
    // Ventes repérées : annonces disparues. Pas celles encore en vente (même id), ni celles remises en ligne
    // par le même vendeur sous le même titre (supprimée puis republiée : pas une vente).
    const relist = new Set(uniq.filter((i) => i.user).map((i) => i.user + '|' + norm(i.title)));
    const soldU = (opt.sold || []).filter((i) => i && Number.isFinite(i.price) && i.price > 0 && String(i.id) !== ex && !seen.has(key(i)) && !(i.user && relist.has(i.user + '|' + norm(i.title))))
      .filter((i) => { const k = key(i); if (seen.has(k)) return false; seen.add(k); return true; }).map((i) => ({ ...i, sold: true }));
    const pool = [...uniq, ...soldU];
    const score = (strict) => pool.map((i) => ({ ...i, rel: rel(info, i, strict), c: itemCond(i) })).filter((i) => i.rel >= S.MIN_REL);
    let kept = score(true), wide = false;
    if (kept.length < 5) { const k2 = score(false); if (k2.length > kept.length) { kept = k2; wide = true; } }
    // Texte tapé : les mots en plus sans chiffre (« longue fleurie ») ne sont pas un modèle, on les lâche s'il le faut.
    if (kept.length < 5 && info.typed && !info.recherche && info.modele && !/\d/.test(info.modele) && (info.marque || info.type)) {
      const info3 = { ...info, modele: '' };
      const k3 = pool.map((i) => ({ ...i, rel: rel(info3, i, true), c: itemCond(i) })).filter((i) => i.rel >= S.MIN_REL);
      if (k3.length > kept.length) { kept = k3; wide = true; }
    }
    const flags = [];
    // Article sans marque visible (pull vintage, déco…) : comparé d'abord aux annonces sans marque, pour ne pas
    // le coter au prix des grandes marques trouvées par la même recherche.
    if (!info.marque && !modelInfo(info).implied) {
      const nb = kept.filter((i) => !i.brand || NOBRAND.test(fold(i.brand).trim()));
      if (nb.length >= 8 && nb.length < kept.length) { kept = nb; flags.push('comparé aux articles sans marque'); }
    }
    // Capacité demandée (« 1 To », « 128 Go ») : si au moins 6 annonces l'écrivent dans le titre, on ne garde qu'elles
    // (une annonce sans capacité écrite peut être un 2 To, comme on le voit sur la boîte en photo).
    if (info.capacite) {
      const cq = capsIn(info.capacite);
      const wc = cq.length ? kept.filter((i) => capsIn(i.title).some((x) => cq.includes(x))) : [];
      if (wc.length >= 6 && wc.length < kept.length) { kept = wc; flags.push(`seulement les annonces qui indiquent ${info.capacite}`); }
    }
    // Article sans modèle : on garde les annonces du même style (au moins 2 mots de style, sinon 1) quand il y en a assez.
    let style = [];
    if (!info.modele || !modelInfo(info).core) {
      const D = descWords(info);
      if (D.length) {
        const hit = (i) => { const T = norm(i.title); return D.filter((w) => T.includes(' ' + w)).length; };
        const m2 = kept.filter((i) => hit(i) >= Math.min(2, D.length)), m1 = kept.filter((i) => hit(i) >= 1);
        const pick = m2.length >= 8 ? m2 : m1.length >= 6 ? m1 : null;
        if (pick && pick.length < kept.length) { kept = pick; style = D; flags.push(`même style (${D.slice(0, 3).join(', ')})`); }
        else if (!pick) flags.push(`peu d'annonces du même style (${D.slice(0, 3).join(', ')}) : comparé aux ${info.type || 'articles'} en général`);
      }
    }
    kept.sort((a, b) => b.rel - a.rel);
    const base = { est: null, n: kept.length, nSold: kept.filter((i) => i.sold).length, total: uniq.length + soldU.length, flags,
      comps: kept.filter((i) => !i.sold).slice(0, 24), soldComps: kept.filter((i) => i.sold).slice(0, 12), conf: null, confWhy: [], byCond: [], target: condOf(info.etat) };
    if (kept.length < 3) { flags.push(pool.length ? 'trop peu d\'annonces comparables' : 'aucune annonce trouvée'); return base; }

    // Famille d'article : la mode perd plus de valeur une fois portée que l'électronique, les livres ou la déco.
    const M = modelInfo(info);
    const gk = (M.g || typeOf([info.typed, info.recherche].filter(Boolean).join(' ')) || {}).k;
    const flat = FLAT.has(gk) || /electro|high tech|informatique|livre|maison|deco|jouet|jeu/.test(fold(info.categorie || ''));
    const F = Object.fromEntries(COND.map((c) => [c.k, flat ? c.ft : c.f]));
    const TBE = COND[2];
    // Prix aberrants (annonce à 1 €, à 999 €…) : écartés sur les prix ramenés à un même état.
    const z = kept.map((i) => i.price / F[(i.c || TBE).k]).sort((a, b) => a - b);
    const zm = qt(z, 0.5), z1 = qt(z, 0.25), z3 = qt(z, 0.75);
    const zlo = Math.max(z1 - 1.5 * (z3 - z1), zm * 0.3), zhi = Math.min(z3 + 1.5 * (z3 - z1), zm * 3);
    const clean = kept.filter((i) => { const v = i.price / F[(i.c || TBE).k]; return v >= zlo && v <= zhi; });
    const cleanA = clean.filter((i) => !i.sold), cleanS = clean.filter((i) => i.sold);
    if (clean.length < 3 || (cleanA.length < 3 && cleanS.length < 3)) { flags.push('prix trop dispersés'); return base; }

    // État visé : chaque annonce est ramenée à cet état avec l'écart de prix entre états appris sur les annonces
    // elles-mêmes (valeurs de départ F quand il y en a peu). Les annonces du même état comptent plus.
    const target = condOf(info.etat);
    const L = condLevels(clean, F);
    const nSame = target ? clean.filter((i) => i.c && i.c.k === target.k).length : 0;
    const wOther = nSame >= 12 ? 0.25 : nSame >= 6 ? 0.4 : 0.6;
    // Vendeur qui met en vente plusieurs fois le même article : compte pour une seule annonce.
    const byUser = {};
    for (const i of cleanA) if (i.user) byUser[i.user] = (byUser[i.user] || 0) + 1;
    const now = Number.isFinite(opt.now) ? opt.now : Date.now();
    const pts = clean.map((i) => {
      const c = i.c || TBE;
      let w = 1, v = i.price, rec = 1;
      if (target) {
        v = i.price * Math.exp(L[target.k] - L[c.k]);
        if (!(i.c && i.c.k === target.k)) w = (wOther / (1 + 0.5 * Math.max(0, Math.abs(c.rank - target.rank) - 1))) * (i.c ? 1 : 0.8);
      }
      // Correspondance partielle (taille de sac non écrite, mots du modèle manquants) : compte moins.
      w *= Math.min(1, i.rel);
      if (i.sold) {
        // Vente repérée : prix réellement parti. Une vente ancienne (plus de 45 jours) compte un peu moins.
        w *= SOLD_W;
        const g = msOf(i.goneAt);
        if (Number.isFinite(g)) { const d = (now - g) / 864e5; if (d > 45) rec = d >= 180 ? 0.5 : 1 - (0.5 * (d - 45)) / 135; }
        w *= rec;
      } else {
        if (i.user && byUser[i.user] > 1) w /= byUser[i.user];
        // Annonce ancienne encore en vente : son prix n'a pas trouvé preneur, elle compte moins.
        const a = msOf(i.at);
        if (Number.isFinite(a)) { const d = (now - a) / 864e5; if (d > 30) w *= d >= 120 ? 0.6 : 1 - (0.4 * (d - 30)) / 90; }
      }
      return { v, w, i, rec };
    }).sort((a, b) => a.v - b.v);
    const ptsA = pts.filter((p) => !p.i.sold), ptsS = pts.filter((p) => p.i.sold);
    const nSold = ptsS.length, nA = ptsA.length;
    const sw = pts.reduce((a, p) => a + p.w, 0), sw2 = pts.reduce((a, p) => a + p.w * p.w, 0);
    const neff = (sw * sw) / sw2;
    const quart = (P) => (P.length ? { q1: r2(wq(P, 0.25)), med: r2(wq(P, 0.5)), q3: r2(wq(P, 0.75)), n: P.length } : null);
    const stA = nA >= 3 ? quart(ptsA) : null, stS = nSold ? quart(ptsS) : null;
    const st = stA || stS;
    const n = pts.length;
    let basis;
    const what = nA ? `${n} annonces Vinted comparables` : `${n} ventes Vinted repérées`;
    if (!target) { basis = what; flags.push('état non précisé'); }
    else if (nSame === n) basis = `${what} dans le même état`;
    else if (!nSame) basis = `${what}, prix ramenés à l'état « ${target.label.toLowerCase()} »`;
    else basis = `${what} (${nSame} dans le même état, les autres ramenées à cet état)`;
    if (nSold && nA) basis += `, dont ${nSold} vente${nSold > 1 ? 's' : ''} repérée${nSold > 1 ? 's' : ''}`;

    // Les annonces sont des prix demandés : le prix conseillé vise entre le quart le moins cher et la médiane.
    // Ventes repérées (prix partis) : leur médiane. Dès 4 ventes, le prix conseillé s'appuie surtout dessus.
    // (prix très dispersés : le quart bas tire trop vers le bas ; on reste à 90 % de la médiane au moins)
    const aEst = stA ? Math.max((stA.q1 + stA.med) / 2, stA.med * 0.9) : null;
    // (nombre de ventes compté selon leur fraîcheur : 6 ventes de plus de 6 mois pèsent comme 3 récentes)
    const nSW = ptsS.reduce((a, p) => a + p.rec, 0);
    const ws = !stS ? 0 : !stA ? 1 : nSW >= 4 ? Math.min(0.85, nSW / (nSW + 2)) : nSW / (nSW + 6);
    // (un peu sous la médiane des ventes : certaines annonces disparues ont été retirées sans être vendues, d'autres vendues après une offre)
    const sEst = stS ? r2(wq(ptsS, 0.45)) : null;
    let est = ws ? ws * sEst + (1 - ws) * (aEst ?? sEst) : aEst;
    let quick0 = ws ? ws * stS.q1 + (1 - ws) * (stA ? stA.q1 : stS.q1) : stA.q1;
    // (ventes repérées = annonces disparues : le détail est dans basis, « dont N ventes repérées »)
    if (ws >= 0.6) flags.push(nA ? 'prix calé sur les ventes repérées' : 'prix tiré des ventes repérées seulement (aucune annonce en vente comparable)');
    // eBay vendus (prix réellement payés) : pris en compte s'il y en a au moins 5 du même article.
    let ebay = null;
    // Les ventes eBay sont surtout des articles portés : comptées seulement pour un article d'occasion (ou d'état non précisé).
    if (opt.ebay && opt.ebay.length) {
      const eb = opt.ebay.map((i) => ({ ...i, rel: rel(info, i, true) })).filter((i) => i.rel >= S.MIN_REL);
      const es = eb.length >= 3 ? S.stats(eb.map((i) => i.price)) : null;
      if (es) {
        ebay = { med: es.med, n: es.n, items: eb.slice(0, 10) };
        if (es.n >= 5 && (!target || target.rank <= 3)) {
          // moins de poids quand les ventes Vinted repérées donnent déjà le prix parti
          const we = 0.3 * (1 - ws * 0.5);
          est = est * (1 - we) + es.med * (target ? Math.exp(L[target.k] - L.tbe) : 1) * we;
          basis += ` et ${es.n} ventes eBay`;
        }
      }
    }
    // Correction d'après les ventes de l'utilisateur (calib.js) : moitié moins forte quand le prix vient des ventes repérées.
    const estRaw = r2(est);
    let calib = null;
    if (opt.calib && Number.isFinite(opt.calib.f) && opt.calib.f > 0 && opt.calib.f !== 1) {
      const f = Math.exp(Math.log(Math.min(1.3, Math.max(0.7, opt.calib.f))) * (1 - ws * 0.5));
      est *= f; quick0 *= f;
      calib = { f: r2(f), n: opt.calib.n || 0, fam: opt.calib.fam || '' };
      const pc = Math.round((f - 1) * 100);
      if (pc) flags.push(`corrigé d'après tes ${calib.n} ventes (${pc > 0 ? '+' : ''}${pc} %)`);
    }
    // Prix minimum sur Vinted : 1 €.
    est = Math.max(1, roundP(est));
    const quick = Math.max(1, Math.min(est, floorP(quick0)));
    const patient = Math.max(est, roundP(Math.min(st.med, st.q3) * (calib ? calib.f : 1)));
    // Prix d'achat maximum pour revendre avec une marge : vente rapide moins 35 % (au moins 4 €) ;
    // au-delà de 100 €, 35 € plus 25 % du reste (500 € → 135 € de marge, pas 175 €).
    const margin = quick <= 100 ? Math.max(4, quick * 0.35) : 35 + (quick - 100) * 0.25;
    const bm = quick - margin;
    const buyMax = bm >= 1 ? floorP(bm) : null;
    if (buyMax == null) flags.push('prix trop bas pour une revente rentable');

    // Demande : favoris moyens par annonce comparable (annonces en vente seulement).
    const favs = cleanA.map((i) => i.fav).filter(Number.isFinite);
    const favAvg = favs.length >= 3 ? Math.round((favs.reduce((a, b) => a + b, 0) / favs.length) * 10) / 10 : null;
    const demand = favAvg == null ? null : favAvg >= 8 ? 'forte' : favAvg >= 3 ? 'moyenne' : 'faible';

    // Confiance : marge d'erreur du prix (écart des prix et nombre d'annonces, un vendeur = une),
    // puis correspondance, état, identification.
    // sl = écart type des prix (en log) estimé sur le quart bas / quart haut ; se = erreur type du prix conseillé.
    const sl = Math.log(Math.max(st.q3, st.q1 * 1.0001) / Math.max(st.q1, 0.01)) / 1.349;
    const se = (1.25 * Math.max(sl, 0.12)) / Math.sqrt(neff);
    const confWhy = [];
    // seuils choisis sur le banc d'essai : en dessous de 0,10 l'erreur ne baisse plus, au-dessus de 0,14 elle grimpe vite ;
    // « élevée » demande aussi assez d'annonces dans l'état visé (ramener d'un état à l'autre ajoute de l'erreur).
    let lvl = se <= 0.1 && neff >= 8 && (!target || nSame >= 6) ? 3 : se <= 0.14 && neff >= 3 ? 2 : 1;
    confWhy.push(`${n} annonces retenues${nSold ? ` dont ${nSold} ventes repérées` : ''}`);
    if (sl > 0.6) confWhy.push('prix très dispersés');
    else if (sl > 0.4) confWhy.push('prix dispersés');
    if (wide) { lvl = Math.min(lvl, 2); confWhy.push('correspondance élargie'); flags.push('peu d\'annonces exactes, recherche élargie'); }
    if (!info.marque && !M.core) { lvl = Math.min(lvl, 2); confWhy.push('marque inconnue'); }
    else if (flat && !M.core && gk && !['livre', 'lampe', 'vase', 'jouet', 'jeu de societe', 'poussette', 'velo'].includes(gk)) { lvl = Math.min(lvl, 2); confWhy.push('modèle non précisé'); }
    if (info.confiance === 'faible') { lvl = 1; confWhy.push('article mal identifié sur la photo'); }
    if (target && nSame < 3) { lvl = Math.min(lvl, 2); confWhy.push('peu d\'annonces dans le même état'); }
    else if (target && nSame < 6) confWhy.push('peu d\'annonces dans le même état');
    // Que des ventes repérées, sans annonce en vente : peut-être des annonces retirées, pas vendues.
    if (!stA) { lvl = Math.min(lvl, 2); confWhy.push('seulement des ventes repérées'); }
    const maxUser = Math.max(0, ...Object.values(byUser));
    if (maxUser >= 3 && maxUser / Math.max(1, nA) >= 0.25) confWhy.push('beaucoup d\'annonces d\'un même vendeur');
    const conf = ['faible', 'faible', 'moyenne', 'élevée'][lvl];

    // Prix par état (aide à choisir l'état à annoncer) : prix demandés.
    const byCond = COND.map((c) => {
      const p = cleanA.filter((i) => i.c === c).map((i) => i.price).sort((a, b) => a - b);
      return p.length >= 2 ? { k: c.k, label: c.label, med: r2(qt(p, 0.5)), n: p.length } : null;
    }).filter(Boolean);

    if (kept.length - base.nSold >= 60) flags.push('beaucoup d\'annonces en vente : concurrence forte');
    if (fakeRisk(info)) flags.push('marque très copiée : vérifie l\'authenticité avant d\'acheter');
    return { ...base, est, quick, patient, buyMax, n, neff: r2(neff), nSame, nSold, se: r2(se), med: st.med, q1: st.q1, q3: st.q3, conf, confWhy, flags, byCond, favAvg, demand, ebay, target, basis, wide,
      ids: clean.map((i) => i.id), estRaw, calib, soldMed: stS ? stS.med : null };
  }

  // Écart prix demandé / estimation → verdict d'achat.
  function verdict(cost, e) {
    if (!e || e.est == null || !Number.isFinite(cost)) return null;
    const gain = r2(e.est - cost);
    const cls = e.buyMax != null && cost <= e.buyMax ? 'affaire' : gain > 0 ? 'ok' : 'cher';
    return { gain, gainQuick: r2(e.quick - cost), cls, label: { affaire: 'Bonne affaire', ok: 'Marge faible', cher: 'Trop cher pour revendre' }[cls] };
  }

  const api = { COND, condOf, itemCond, TYPES, typeOf, typeGroup, parseQuery, searchQueries, rel, estimate, verdict, fakeRisk, roundP, floorP, brandSame,
    analyse, cleanSearch, styleWords, capOf, knownModel };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.VH = root.VH || {}).estim = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
