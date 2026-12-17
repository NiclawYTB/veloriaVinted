// core/brands — marques courantes sur Vinted France (variantes d'écriture) et modèles connus.
// Sert à comprendre un texte tapé (« levis 501 », « tnf nuptse », « nike air jordan 1 mid ») et à nettoyer
// la marque donnée par l'IA (« NIKE », « Sans marque »). Fonctions pures, testables hors appli.
// Mots-clés : toks, scan, scanModels, canon, same, famOf, isNoBrand.
(function (root) {
  // Une ligne : « Nom affiché|variante|variante>Famille », plusieurs par ligne séparées par « ; ».
  // « ^variante » : retenue seulement écrite avec une majuscule (mots courants : « Pieces », « Champion »…).
  // @rubrique : catégorie des marques qui suivent.
  const RAW = `
@mode
Nike|nikes|nike sportswear|nke|nikke|nicke; Jordan|air jordan|nike air jordan|jordans|nike jordan>Nike; Adidas|addidas|adiddas|adida|adidas originals|adidas original; Yeezy|adidas yeezy>Adidas; Y-3|y3>Adidas
Puma; Reebok; New Balance|newbalance|new balence|new ballance; Asics|asic; Converse|converses; Vans|vans off the wall; Fila; Kappa; Le Coq Sportif|coq sportif
Lacoste|lacost|lacoste live; Ralph Lauren|polo ralph lauren|polo ralph|ralph|ralf lauren|ralph loren|polo by ralph lauren|rl; Lauren Ralph Lauren|lauren by ralph lauren>Ralph Lauren
Tommy Hilfiger|tommy|hilfiger|tommy hilfigher|tommy hilfiguer; Tommy Jeans>Tommy Hilfiger; Calvin Klein|ck|calvin|calvin klein jeans|calvin klein underwear
Hugo Boss|boss|^hugo|boss orange|boss black|hugo by hugo boss; Levi's|levis|levi|levi strauss|levis strauss; Lee; Lee Cooper; Wrangler; Diesel; G-Star Raw|g star|gstar|g-star|g star raw
Pepe Jeans|pepe jean; Replay; Jack & Jones|jack and jones|jack jones|jackandjones; Only; Only & Sons|only and sons|only sons>Only; Vero Moda|veromoda; Vila; ^Pieces; Object; Selected|selected homme|selected femme
Name It|nameit; Noisy May; JDY; Zara|zara woman|zara man|zara kids|zara basic|trf|zarra; H&M|hm|h et m|h&m divided|divided; & Other Stories|other stories|and other stories>H&M; COS>H&M; Arket>H&M; Weekday>H&M; Monki>H&M
Mango|mng|mango man; Bershka; Pull&Bear|pull and bear|pullandbear|pull bear; Stradivarius|stradi; Massimo Dutti|massimo duti; Oysho; Uniqlo; Primark; Shein|shein curve; Kiabi
Celio; Jules; Brice; Promod; Camaïeu|camaieu; Etam; Pimkie; Jennyfer; Naf Naf|nafnaf; Morgan|morgan de toi; Cache Cache|cache-cache; Bréal|breal; Bonobo|bonobo jeans; Kaporal
Le Temps des Cerises|temps des cerises|ltdc; Teddy Smith|teddysmith; Japan Rags; Esprit|edc by esprit; s.Oliver|s oliver|soliver; Tom Tailor; Benetton|united colors of benetton; Desigual
Sézane|sezane; Rouje; Maje; Sandro|sandro paris; Claudie Pierlot|claudie; The Kooples|kooples; Zadig & Voltaire|zadig et voltaire|zadig voltaire|zadig|z&v; Ba&sh|bash|ba and sh
American Vintage|americanvintage; Comptoir des Cotonniers; Des Petits Hauts; Gérard Darel|gerard darel; Vanessa Bruno|vanessa bruno athe; A.P.C.|apc|a p c; Ami Paris|ami de coeur|ami alexandre mattiussi|^ami
Maison Kitsuné|maison kitsune|kitsune; Isabel Marant|isabel marant etoile|marant; Jacquemus; Kenzo; Sessùn|sessun; Petit Bateau; Saint James; Armor Lux|armorlux; Aigle; Columbia
The North Face|north face|northface|tnf|the northface; Patagonia; Quiksilver|quicksilver; Billabong; Roxy; Rip Curl|ripcurl; O'Neill|oneill|o neill; Napapijri; Timberland|timberlands|timberland pro
Carhartt|carhartt wip|carhart|carrhart|carhartt work in progress; Dickies; Stüssy|stussy; Supreme; Palace; Off-White|off white|offwhite; Stone Island|stoneisland; C.P. Company|cp company|c p company|cpcompany
Moncler; Canada Goose|canadagoose; Barbour; Burberry|burberrys|burberry london; Hollister|hollister co; Abercrombie & Fitch|abercrombie|abercrombie and fitch|a&f|abercrombie fitch|abercrombie kids
Gap|gap kids|baby gap; Superdry|super dry; Guess|guess jeans; ^Champion; Ellesse; Sergio Tacchini|tacchini; Umbro; Under Armour|underarmour|under armor; Arc'teryx|arcteryx|arc teryx; Helly Hansen
Fjällräven|fjallraven|fjall raven; Eastpak|eastpack; Herschel; Kipling; Longchamp|longchamps; Michael Kors|mk|michael kors collection|kors; Coach; Kate Spade; Furla; Lancel; Le Tanneur
Lollipops; Les Petites Bombes; Pinko; Liu Jo|liujo; Marc Jacobs|marc by marc jacobs; Tory Burch; Polène|polene|polene paris; Jérôme Dreyfuss|jerome dreyfuss; Mulberry; Goyard
Fred Perry; Ben Sherman; ^Element; DC Shoes|dc; Volcom; Obey; Thrasher; Santa Cruz; Trapstar; Corteiz|crtz; Represent; Fear of God|fog; ^Essentials|fear of god essentials>Fear of God; Sixth June|6th june
New Era|newera; Von Dutch; Ed Hardy; Karl Kani; Nautica; Gant; Façonnable|faconnable; Eden Park; Serge Blanco; Ruckfield; Hackett; Scotch & Soda|scotch and soda|scotch soda; Springfield; Devred; Izac
La Halle; Gémo|gemo; Bonprix; Orsay; Mim; Tally Weijl|tally weil; Subdued; Brandy Melville|brandy; Urban Outfitters|urban outfitter; Topshop; ASOS|asos design; Boohoo
PrettyLittleThing|pretty little thing|plt; Missguided; Nasty Gal; Forever 21|forever21; New Look|newlook; River Island; NA-KD|nakd; Reserved; Sinsay; Cropp; Lefties; C&A|c et a|c and a
Tissaia; In Extenso; ^Tex; Caroll; Jacqueline Riu; Cop Copine; Grain de Malice; Armand Thiery|armand thierry; Damart; Blancheporte; 3 Suisses|3suisses; La Redoute Collections>La Redoute
Moschino|love moschino; Liu Jo; Twinset; Patrizia Pepe; ^Pablo|pablo gerard darel>Gérard Darel; Sud Express; Berenice|bérénice; IRO|iro paris; Eleven Paris; Kooples Sport>The Kooples
Dr. Martens|dr martens|doc martens|docs martens|doc marten|dr marten|drmartens|docmartens|martens|doc martin|dr martin|docs; Birkenstock|birkenstocks|birki; Clarks|clark; UGG|uggs|ugg australia
Geox; Kickers; Minelli; San Marina; André|andre; Eram; Bocage; Mephisto; Paraboot; Veja; Superga; Palladium; Caterpillar|cat footwear; Crocs|croc; Havaianas; Hoka|hoka one one
On Running|on-running|^on; Mizuno; Saucony; Brooks; Merrell; Skechers|sketchers; Steve Madden; Buffalo|buffalo london; Jonak; Repetto; Bensimon; K-Swiss|kswiss|k swiss; Diadora; Karhu; Autry
Golden Goose|ggdb|golden goose deluxe brand; Common Projects; Christian Louboutin|louboutin|louboutins; Jimmy Choo; Sergio Rossi; Bata; Tamaris; Rieker; Pataugas; Hunter; Sorel; Emu|emu australia
Moon Boot|moonboot|moon boots; Salomon; Lowa; Meindl; Kalenji>Decathlon; Quechua>Decathlon; Domyos>Decathlon; Btwin|b twin|btwin>Decathlon; Tribord>Decathlon; Kipsta>Decathlon; Artengo>Decathlon
Wedze>Decathlon; Forclaz>Decathlon; Solognac>Decathlon; Inesis>Decathlon; Kiprun>Decathlon; Nabaiji>Decathlon; Olaian>Decathlon; Decathlon; Babolat; Wilson; Head; Rossignol; Spalding; Joma; Hummel; Castore
Everlast; Venum; Gola; Le Slip Français|le slip francais; Faguo; Hopaal; Vicomte A|vicomte arthur
Lululemon|lulu lemon; Pyrenex; K-Way|kway|k way; Schott|schott nyc; Alpha Industries; Jott|just over the top; Boden|mini boden; Mini Rodini; Bobo Choses; Lancaster|lancaster paris; Samsonite; Rimowa; JanSport|jansport|jan sport; Sac du Marin
@luxe
Louis Vuitton|lv|vuitton|louis vuiton|louisvuitton|louis vitton; Gucci; Chanel; Dior|christian dior|dior homme; Hermès|hermes; Prada; Miu Miu|miumiu; Balenciaga
Yves Saint Laurent|ysl|saint laurent|saint laurent paris|yves st laurent; Céline|celine; Chloé|chloe; See by Chloé|see by chloe>Chloé; Fendi; Givenchy; Versace|versace jeans|versace jeans couture|versus versace
Dolce & Gabbana|dolce gabbana|dolce and gabbana|d&g|dg; Valentino|valentino garavani|red valentino; Bottega Veneta|bottega; Loewe; Alexander McQueen|mcqueen|alexander mc queen; Lanvin; Balmain
Bvlgari|bulgari; Cartier; Tiffany & Co|tiffany|tiffany and co; Van Cleef & Arpels|van cleef|vca; Chopard; Messika; Dinh Van|dinhvan; Rolex; Omega; TAG Heuer|tag heuer|tagheuer; Tissot; Longines
Hamilton; Seiko; Casio; Citizen; Swatch; Festina; ^Lip; Fossil; Daniel Wellington|dw; Ice-Watch|ice watch|icewatch; Pandora; Swarovski; Thomas Sabo; Agatha|agatha paris; Histoire d'Or|histoire dor
Marc Orian; Ray-Ban|rayban|ray ban; Oakley; Persol; Armani|giorgio armani|emporio armani|armani jeans|armani collezioni; EA7|ea7 emporio armani>Armani; Armani Exchange|ax armani exchange>Armani
Max Mara|maxmara|weekend max mara; Marni; Acne Studios|acne; Ganni; Zimmermann; Self-Portrait|self portrait; Rabanne|paco rabanne; Jean Paul Gaultier|gaultier|jean-paul gaultier|jpg
Mugler|thierry mugler; Vivienne Westwood|westwood; Comme des Garçons|comme des garcons|cdg|play comme des garcons; Maison Margiela|margiela|martin margiela|mm6; Rick Owens; Yohji Yamamoto
@beauté
Sephora; L'Oréal|loreal|l oreal|loreal paris; Maybelline; Lancôme|lancome; Guerlain; Clarins; Clinique; Estée Lauder|estee lauder; Nuxe; Caudalie; La Roche-Posay|la roche posay; Avène|avene; Bioderma
Garnier; Nivea; The Ordinary; Fenty Beauty|fenty; Urban Decay; Too Faced; Huda Beauty; Benefit; MAC Cosmetics|mac cosmetics; NYX; Kiko|kiko milano; Rituals; L'Occitane|loccitane|l occitane; Yves Rocher
Kérastase|kerastase; Olaplex; Charlotte Tilbury; Rare Beauty; Diptyque; Jo Malone; Le Labo; Byredo; Creed; Tom Ford; Viktor & Rolf|viktor and rolf|viktor rolf; Nina Ricci; Cacharel; Lolita Lempicka
Azzaro; Montblanc|mont blanc; Carolina Herrera; Narciso Rodriguez; Dyson; GHD; Babyliss; Remington; Braun; Philips; Rowenta
@électronique
Apple; Samsung; Sony; Nintendo; Microsoft; Huawei; Xiaomi; Oppo; OnePlus|one plus; Google; Honor; Motorola; Nokia; Wiko; Realme; JBL; Bose; Beats|beats by dre|beats by dr dre; Marshall
Sennheiser; Jabra; Skullcandy; Bang & Olufsen|b&o|bang olufsen|bang and olufsen; Sonos; Ultimate Ears|^ue; Harman Kardon|harman; Logitech|logitec|logi; Razer; Corsair; SteelSeries|steel series
HyperX|hyper x; Asus; Acer; Lenovo; ^HP|hewlett packard; Dell; MSI; Canon; Nikon; Fujifilm|fuji; Olympus; Panasonic|lumix; GoPro|go pro; DJI; Polaroid; Kodak; Garmin; Fitbit; Amazon
Moulinex; SEB; Tefal; Nespresso; Dolce Gusto|nescafe dolce gusto; Krups; De'Longhi|delonghi|de longhi; KitchenAid|kitchen aid; Thermomix|vorwerk; Magimix; Kenwood; Smeg; Bosch; Ninja; iRobot|irobot
TP-Link|tplink|tp link; Netgear; Parrot; Bandai
Western Digital|wd|w d|westerndigital|western digitals; Seagate|seagte|seagat; Toshiba; LaCie|la cie; SanDisk|san disk|sandisc; Crucial; Kingston; Transcend; Verbatim; Intenso; Maxtor; Synology; QNAP
@maison
IKEA; Maisons du Monde|maison du monde|mdm; Le Creuset; Staub; Pyrex; Villeroy & Boch|villeroy et boch|villeroy boch|villeroy; Habitat; La Redoute|la redoute interieurs|am pm|ampm; Alinéa|alinea
Kartell; Vitra; Hay; Muuto; Fermob; Lampe Berger|maison berger; Yankee Candle|yankee; Durance; Mathilde M; Gien; Baccarat; Lalique; Christofle; Bodum; Emile Henry; Cristel; Duralex; Tupperware
Zara Home>Zara; H&M Home|hm home>H&M; Le Parfait; Sophie la Girafe>Vulli; Vulli
Bloomingville; House Doctor; Tolix; Arcopal; Sarreguemines; Longwy; Daum
@jouets
Lego|legos; Playmobil|playmo; Mattel; Barbie>Mattel; Hot Wheels|hotwheels>Mattel; Fisher-Price|fisher price>Mattel; Polly Pocket>Mattel; Monster High>Mattel; VTech|v tech; Chicco; Hasbro; Nerf>Hasbro
Pokémon|pokemon; Funko|funko pop; Schleich; Djeco; Janod; Smoby; Little Tikes; Moulin Roty; Ravensburger; Clementoni; Melissa & Doug|melissa and doug; Sylvanian Families|sylvanian; LOL Surprise|lol surprise
Corolle; Hape; Kapla; Bruder; Majorette; Siku; Yu-Gi-Oh!|yugioh|yu gi oh; Disney; Tamagotchi
Jellycat; Vilac; Petit Collage; Lilliputiens; Maileg; Bonton; Liewood; Konges Sløjd|konges slojd; Done by Deer; Cam Cam Copenhagen|cam cam; Louise Misha
@enfant
Okaïdi|okaidi; Obaïbi|obaibi; Vertbaudet|vert baudet; Cyrillus; Jacadi; Catimini; Absorba; Sergent Major; Tape à l'œil|tape a loeil|tao|tape a l oeil; Du Pareil au Même|dpam|du pareil au meme
Bout'Chou|boutchou|bout chou; Grain de Blé|grain de ble; Orchestra|orchestra premaman; Bonpoint; Tartine et Chocolat; IKKS|ikks junior|ikks women|i k k s; Carter's|carters; Mayoral; Boboli
Bugaboo; Cybex; Babyzen; Maxi-Cosi|maxi cosi|maxicosi; Bébé Confort|bebe confort; ^Joie; Stokke; BabyBjörn|babybjorn|baby bjorn; Ergobaby|ergo baby; Red Castle; Béaba|beaba; Tommee Tippee; Avent|philips avent
Doomoo; Kinderkraft; Graco; Britax|britax romer
`;

  // Modèles : « Marque: Modèle|variante=type; … ». « # » : suivi d'un numéro (Air Max 90, Speedy 30, Pegasus 40) ;
  // « * » : reconnu même sans la marque (iPhone, Stan Smith, Le Pliage). type : pour comprendre « iphone 12 » sans le mot « téléphone ».
  const RAWM = `
Nike: Air Max#*|airmax#=baskets; TN*|tn requin|air max tn|air max plus|airmax plus|nike tn=baskets; Air Force 1*|af1|air force one|airforce 1|air force|airforce=baskets; Dunk*=baskets; Blazer=baskets; Cortez*=baskets
Nike: Vapormax*|air vapormax=baskets; Air Huarache*|huarache=baskets; Air Presto*|presto=baskets; Shox=baskets; P-6000|p6000=baskets; Pegasus#|air zoom pegasus#=baskets; Vomero#=baskets; Air Rift=baskets; Killshot=baskets; Tech Fleece*|techfleece=survêtement; Air Zoom#=baskets; Mercurial*=crampons
Adidas: Stan Smith*|stansmith=baskets; Superstar=baskets; Gazelle=baskets; Samba=baskets; Campus#=baskets; Forum#=baskets; Spezial|handball spezial=baskets; Ultraboost#*|ultra boost#=baskets; NMD*=baskets; Ozweego*=baskets
Adidas: Continental 80|continental=baskets; SL 72|sl72=baskets; Firebird=veste; Adilette*=claquettes; Predator=crampons; Copa=crampons; Response=baskets; Superstar=baskets
Yeezy: Boost#|yeezy boost#=baskets; Slide=claquettes; Foam Runner|foam rnnr=sandales
Converse: Chuck Taylor*|chuck taylor all star|all star|allstar|all stars|chuck 70|chuck=baskets; Run Star Hike*|run star=baskets; One Star=baskets
Vans: Old Skool*|oldskool=baskets; Sk8-Hi*|sk8 hi|sk8hi|sk8=baskets; Authentic=baskets; Era=baskets; Slip-On|slip on=baskets; Knu Skool*=baskets
Puma: Suede=baskets; Speedcat*=baskets; Palermo=baskets; RS-X|rsx|rs x=baskets; Cali=baskets; Mayze=baskets
Asics: Gel-Lyte#|gel lyte#|gellyte#=baskets; Gel-Kayano#*|gel kayano#|kayano#=baskets; Gel-Nimbus#|gel nimbus#|nimbus#=baskets; Gel-1130|gel 1130=baskets; Japan S=baskets; Gel-NYC|gel nyc=baskets
Salomon: XT-6|xt6|xt 6=baskets; Speedcross#=baskets; ACS Pro|acs=baskets
Dr. Martens: Jadon=bottes; Sinclair=bottes; Adrian=chaussures
Timberland: 6 Inch|6 inch|6inch|6 pouces|premium 6 inch=bottes
UGG: Tasman=chaussons; Tazz=chaussons; Classic Short|classic short=bottes; Classic Mini|classic mini=bottes; Ultra Mini|classic ultra mini=bottes; Classic Tall=bottes
Birkenstock: Arizona=sandales; Boston=sabots; Gizeh=sandales; Madrid=sandales; Milano=sandales
Levi's: Ribcage=jean; Trucker=veste; Wedgie=jean
The North Face: Nuptse#*|nuptse 1996=doudoune; Himalayan=doudoune; McMurdo|mc murdo=parka; Denali=polaire
Canada Goose: Expedition=parka; Chilliwack=veste; Wyndham=parka; Langford=parka
Longchamp: Le Pliage*|pliage=sac; Roseau=sac
Louis Vuitton: Neverfull*=sac; Speedy#*=sac; Alma=sac; Keepall#*=sac; Pochette Métis*|pochette metis=sac; Multi Pochette*|multi pochette accessoires=sac; Noé|noe=sac; Néonoé*|neonoe=sac; Onthego*=sac; Petite Malle=sac; Favorite=sac; Félicie|felicie=pochette; Zippy=portefeuille; Palm Springs=sac à dos; Boulogne=sac
Chanel: Timeless|2.55|2 55=sac; Boy=sac; Coco Mademoiselle*=parfum; N°5|n5|no 5|numero 5=parfum; Chance=parfum; Bleu de Chanel*=parfum
Dior: Saddle=sac; Book Tote=sac; Lady Dior*=sac; Sauvage=parfum; J'adore|jadore=parfum; Miss Dior*=parfum; B23=baskets; B22=baskets
Gucci: Marmont|gg marmont=sac; Dionysus=sac; Jackie=sac; Ophidia=sac; Ace=baskets; Horsebit=mocassins; Soho=sac
Hermès: Birkin#*=sac; Kelly#=sac; Evelyne=sac; Picotin=sac; Garden Party=sac; Constance=sac; Clic H|clic clac=bracelet; Oran=sandales; Chypre=sandales; Twilly=foulard
Prada: Re-Edition|re edition=sac; Galleria=sac; Cleo=sac
Yves Saint Laurent: Loulou=sac; Lou=sac; Kate=sac; Niki=sac; Sac de Jour=sac; Libre=parfum; Black Opium*|opium=parfum
Michael Kors: Jet Set|jetset=sac
Polène: Numéro Un|numero un|numero 1=sac; Numéro Neuf|numero neuf|numero 9=sac; Numéro Dix|numero dix|numero 10=sac; Cyme=sac; Béri|beri=sac; Umi=sac
Kipling: Seoul=sac à dos; Art=sac; Defea=sac
Fjällräven: Kånken*|kanken=sac à dos
Eastpak: Padded Pak'r|padded pakr|padded=sac à dos
Herschel: Little America=sac à dos
Ray-Ban: Wayfarer*=lunettes; Aviator|aviateur=lunettes; Clubmaster*=lunettes; Erika=lunettes; Round=lunettes
Apple: iPhone#*|iphones#=téléphone; iPad#*=tablette; AirPods#*|airpod#|air pods#|air pod#=écouteurs; MacBook#*|mac book#=ordinateur; iMac#*=ordinateur; Mac Mini*=ordinateur; Watch#|apple watch#=montre; iWatch#*=montre; iPod#*=lecteur
Western Digital: Elements=disque dur; My Passport|mypassport=disque dur; My Book|mybook=disque dur; WD Red|red plus|red pro=disque dur; WD Blue=disque dur; WD Black|sn850x|sn770=disque dur
Seagate: Expansion=disque dur; One Touch=disque dur; Backup Plus=disque dur; IronWolf|iron wolf=disque dur; BarraCuda|barracuda=disque dur; Exos=disque dur
Toshiba: Canvio=disque dur
LaCie: Rugged=disque dur
Samsung: T7|t7 shield=disque dur; 870 Evo|860 evo|980 pro|990 pro|970 evo=disque dur
Samsung: Galaxy Tab#*=tablette; Galaxy Buds#*=écouteurs; Galaxy Watch#*=montre; Galaxy Z Flip#*|z flip#=téléphone; Galaxy Z Fold#*|z fold#=téléphone; Galaxy#*=téléphone
Google: Pixel#=téléphone
Xiaomi: Redmi#*|redmi note#=téléphone; Poco#=téléphone; Mi Band#=montre
Huawei: Mate#=téléphone; P Smart=téléphone
Sony: PlayStation#*|play station#=console; PS5*=console; PS4*=console; PS3*=console; PS2*=console; PS Vita*|psvita=console; PSP*=console; WH-1000XM#*|wh1000xm#|wh 1000xm#=casque; Xperia#*=téléphone
Nintendo: Switch#*|switch oled|switch lite=console; 3DS*|new 3ds=console; 2DS*=console; DS Lite*|ds lite=console; DSi*=console; Wii U*|wiiu=console; Wii*=console; Game Boy#*|gameboy#|game boy advance|gba|game boy color=console; GameCube*|game cube=console; N64*|nintendo 64=console; Super Nintendo*|snes=console; NES=console; DS=console
Microsoft: Xbox#*|xbox series x|xbox series s|xbox one|xbox 360=console; Surface#=ordinateur
JBL: Flip#=enceinte; Charge#=enceinte; Go#=enceinte; Clip#=enceinte; Xtreme#=enceinte; Boombox#=enceinte; PartyBox#|party box#=enceinte; Pulse#=enceinte; Tune#=écouteurs; Live#=écouteurs
Bose: QuietComfort#*|qc#|quiet comfort#=casque; SoundLink#*|sound link#=enceinte
Marshall: Emberton#=enceinte; Stanmore#=enceinte; Acton#=enceinte; Kilburn#=enceinte; Woburn#=enceinte; Major#=casque; Minor#=écouteurs
Beats: Studio#=casque; Solo#=casque; Powerbeats#=écouteurs; Studio Buds=écouteurs; Fit Pro=écouteurs
Dyson: Airwrap*=coiffeur; Supersonic*=sèche-cheveux; Corrale*=lisseur
Lego: Technic=jouet; Star Wars=jouet; Friends=jouet; City=jouet; Ninjago*=jouet; Creator=jouet; Duplo*=jouet; Harry Potter=jouet; Marvel=jouet; Icons=jouet; Ideas=jouet
Fujifilm: Instax#*|instax mini#=appareil photo
Canon: EOS#=appareil photo
GoPro: Hero#=caméra
Garmin: Forerunner#*=montre; Fenix#=montre; Venu#=montre; Vivoactive#=montre
Amazon: Kindle#*|kindle paperwhite=liseuse; Echo Dot*=enceinte
Babyzen: Yoyo#|yoyo2|yoyo+=poussette
Bugaboo: Cameleon#=poussette; Fox#=poussette; Bee#=poussette; Donkey#=poussette; Butterfly=poussette; Dragonfly=poussette
Cybex: Priam=poussette; Mios=poussette; Balios=poussette; Eezy S|eezy=poussette
Stokke: Tripp Trapp*=chaise haute; Xplory*=poussette
Thermomix: TM6*=robot; TM5*=robot; TM31=robot
Moulinex: Cookeo*=robot; Companion=robot
Nespresso: Vertuo*=machine à café; Pixie=machine à café; Citiz=machine à café; Inissia=machine à café; Essenza=machine à café
KitchenAid: Artisan=robot
Casio: G-Shock*|gshock|g shock=montre; Vintage=montre
Rolex: Submariner*=montre; Datejust*=montre; Daytona*=montre; GMT-Master|gmt master=montre; Oyster Perpetual=montre
Swatch: MoonSwatch*|moon swatch=montre
Omega: Speedmaster*=montre; Seamaster*=montre
Carhartt: Detroit=veste; Michigan=veste; Single Knee=pantalon; Double Knee=pantalon
Lacoste: L.12.12|l1212|l 12 12=polo
Arc'teryx: Beta#=veste; Alpha#=veste; Atom#=veste
Patagonia: Retro-X|retro x=polaire; Better Sweater=polaire; Synchilla=polaire
Barbour: Beaufort=veste; Bedale=veste; International=veste
Burberry: Kensington=trench; Chelsea=trench
On Running: Cloud#|cloudmonster|cloudnova|cloud 5=baskets
Funko: Pop=figurine
`;

  const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/å/g, 'a');
  // Texte → mots normalisés : sans accents ni apostrophes (« levi's » → « levis »), « & » gardé comme mot,
  // nombres à virgule gardés entiers (« 42,5 » → « 42.5 », « 1,5 To »).
  const toks = (s) => fold(s).replace(/½/g, '.5').replace(/(\d)[.,](\d)/g, '$1\u0001$2').replace(/['’`´]/g, '').replace(/&/g, ' & ')
    .replace(/[^a-z0-9+&\u0001]+/g, ' ').replace(/\u0001/g, '.').trim().split(' ').filter(Boolean);
  const compact = (a) => a.filter((t) => t !== '&').join('');

  const BRANDS = [], byName = new Map(), first = new Map(), comp = new Map();
  let cat = '';
  for (const line of RAW.split('\n')) {
    const l = line.trim();
    if (!l) continue;
    if (l[0] === '@') { cat = l.slice(1); continue; }
    for (let e of l.split(';')) {
      e = e.trim().replace(/\?$/, '');
      if (!e) continue;
      const [names, fam] = e.split('>');
      const al = names.split('|').map((x) => x.trim()).filter(Boolean);
      const strictName = al[0][0] === '^';
      const name = al[0].replace(/^\^/, '');
      if (byName.has(fold(name))) continue;
      const b = { name, fam: (fam || '').trim() || name, cat, aliases: [] };
      BRANDS.push(b);
      byName.set(fold(name), b);
      for (const a0 of [(strictName ? '^' : '') + name, ...al.slice(1)]) {
        const strict = a0[0] === '^';
        const t = toks(a0.replace(/^\^/, ''));
        if (!t.length) continue;
        const a = { t, strict, b };
        b.aliases.push(a);
        if (!first.has(t[0])) first.set(t[0], []);
        first.get(t[0]).push(a);
        const c = compact(t);
        // forme collée (« thenorthface », « drmartens ») : seulement pour les noms assez longs
        if (c.length >= 5 && !strict && !comp.has(c)) comp.set(c, a);
      }
    }
  }
  for (const l of first.values()) l.sort((x, y) => y.t.length - x.t.length);

  const MODELS = [], mFirst = new Map(), mComp = new Map();
  for (const line of RAWM.split('\n')) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const brand = line.slice(0, i).trim();
    for (const e of line.slice(i + 1).split(';')) {
      const [left, type] = e.split('=');
      if (!left || !left.trim()) continue;
      const al = left.split('|').map((x) => x.trim()).filter(Boolean);
      const flags = (/[#*]+$/.exec(al[0]) || [''])[0];
      const name = al[0].replace(/[#*]+$/, '');
      const m = { name, brand, type: (type || '').trim(), num: flags.includes('#'), alone: flags.includes('*'), aliases: [] };
      MODELS.push(m);
      for (const a0 of [name, ...al.slice(1)]) {
        const t = toks(a0.replace(/[#*]+$/, ''));
        if (!t.length) continue;
        const a = { t, m };
        m.aliases.push(a);
        if (!mFirst.has(t[0])) mFirst.set(t[0], []);
        mFirst.get(t[0]).push(a);
        const c = compact(t);
        if (c.length >= 5 && t.length > 1 && !mComp.has(c)) mComp.set(c, a);
      }
    }
  }
  for (const l of mFirst.values()) l.sort((x, y) => y.t.length - x.t.length);

  // Mot écrit avec une majuscule (pas seulement parce qu'il ouvre le texte) : « Pieces », « Champion ».
  const capital = (T, k) => {
    const w = T[k].w.replace(/^[^\p{L}\p{N}]+/u, '');
    return /^\p{Lu}/u.test(w) && (T[k].wi > 0 || (w.length > 1 && w === w.toUpperCase()));
  };
  const seqAt = (T, i, t) => t.every((x, k) => T[i + k] && T[i + k].t === x);

  // T : [{t, wi, w}] (mots normalisés, indice et texte du mot d'origine). → [{b, i, j}] (j exclu), sans chevauchement.
  // isType(k) : le mot k est un type d'article ; une marque « ^ » écrite en minuscules est acceptée juste à côté
  // (« sweat champion », « pull pieces »), jamais après un nombre ou « pour » (« 2 pièces », « pour pièces »).
  function scan(T, isType) {
    const near = (i, j) => !!isType && (isType(i - 1) || isType(j)) && !(T[i - 1] && /^(\d+|pour|de|en|du|des|deux|trois|quatre|a)$/.test(T[i - 1].t))
      && !(T[j] && /^(detachees?|detaches?|de|rechange|occasion)$/.test(T[j].t));
    const out = [];
    for (let i = 0; i < T.length;) {
      let best = null;
      for (const a of first.get(T[i].t) || []) {
        if (!seqAt(T, i, a.t)) continue;
        if (a.strict && !capital(T, i) && !near(i, i + a.t.length)) continue;
        best = { b: a.b, i, j: i + a.t.length };
        break;
      }
      // forme collée ou coupée : « north face » / « northface », « dr martens » / « drmartens »
      for (let n = 4; n >= 1 && (!best || best.j - i < n); n--) {
        if (i + n > T.length) continue;
        const c = compact(T.slice(i, i + n).map((x) => x.t));
        const a = comp.get(c);
        if (a && (n > 1 || c.length >= 5)) { best = { b: a.b, i, j: i + n }; break; }
      }
      if (best) { out.push(best); i = best.j; } else i++;
    }
    return out;
  }

  // Modèles connus : ceux des marques trouvées (et de leur famille), plus ceux reconnaissables seuls.
  function scanModels(T, brands, skip) {
    const names = new Set((brands || []).flatMap((n) => { const b = byName.get(fold(n)); return b ? [b.name, b.fam] : [n]; }));
    const fams = new Set([...names].map((n) => (byName.get(fold(n)) || { fam: n }).fam));
    const ok = (m) => m.alone || names.has(m.brand) || fams.has((byName.get(fold(m.brand)) || { fam: m.brand }).fam);
    const out = [];
    for (let i = 0; i < T.length;) {
      if (skip && skip(i)) { i++; continue; }
      let best = null;
      for (const a of mFirst.get(T[i].t) || []) {
        if (!ok(a.m) || !seqAt(T, i, a.t)) continue;
        let free = true;
        for (let k = i; k < i + a.t.length; k++) if (skip && skip(k)) free = false;
        if (!free) continue;
        best = { m: a.m, i, j: i + a.t.length };
        break;
      }
      if (!best) {
        for (let n = 3; n >= 1; n--) {
          if (i + n > T.length) continue;
          const a = mComp.get(compact(T.slice(i, i + n).map((x) => x.t)));
          if (a && ok(a.m)) { best = { m: a.m, i, j: i + n }; break; }
        }
      }
      if (best) { out.push(best); i = best.j; } else i++;
    }
    return out;
  }

  // Faute de frappe sur un nom de marque (« balanciaga », « birkenstok », « louis vitton ») : forme collée à 1 lettre près
  // (2 à partir de 8 lettres), même 1re lettre ; deux marques aussi proches → aucune (pas de devinette).
  function dist(a, b, max) {
    const m = a.length, n = b.length;
    if (Math.abs(m - n) > max) return max + 1;
    let p2 = null, p = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const c = [i];
      let lo = i;
      for (let j = 1; j <= n; j++) {
        let v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (p2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
        c.push(v); lo = Math.min(lo, v);
      }
      if (lo > max) return max + 1;
      p2 = p; p = c;
    }
    return p[n];
  }
  function near(c) {
    c = String(c || '');
    if (c.length < 5 || comp.has(c)) return comp.has(c) ? comp.get(c).b : null;
    const max = c.length >= 8 ? 2 : 1;
    let best = null, bd = max + 1, tie = false;
    for (const [k, a] of comp) {
      if (k[0] !== c[0] || k.length < 5) continue;
      const d = dist(k, c, max);
      if (d < bd) { bd = d; best = a.b; tie = false; } else if (d === bd && best && a.b !== best && a.b.fam !== best.fam) tie = true;
    }
    return best && !tie ? best : null;
  }
  // Mot qui commence un nom de modèle connu (« speedy », « nuptse ») : jamais pris pour une marque mal écrite.
  const modelWord = (t) => mFirst.has(t);

  const NOBRAND = /^(sans marque|aucune marque|pas de marque|no brand|nobrand|unbranded|generique|generic|marque inconnue|inconnue?|non renseignee?|non visible|illisible|autre|autres|other|fait main|handmade|vintage|n a|na|none|aucun|aucune)$/;
  const isNoBrand = (s) => NOBRAND.test(toks(s).join(' '));

  // Nom de marque (IA, champ Vinted, texte) → nom affiché du dictionnaire (« NIKE » → « Nike », « levis » → « Levi's »), sinon ''.
  function canon(s) {
    const t = toks(s);
    if (!t.length) return '';
    const T = t.map((x) => ({ t: x, wi: 0, w: x }));
    const f = scan(T);
    // le nom entier, ou presque (« Zara Basic », « Nike Sportswear ») : une seule marque, qui couvre au moins la moitié des mots
    if (f.length === 1 && (f[0].j - f[0].i) * 2 >= t.length && f[0].i === 0) return f[0].b.name;
    const c = compact(t);
    const a = comp.get(c);
    return a ? a.b.name : '';
  }
  const get = (s) => byName.get(fold(canon(s) || s)) || null;
  const famOf = (s) => { const b = get(s); return b ? b.fam : ''; };
  // Même marque ou même famille (Nike et Jordan, Ralph Lauren et Polo Ralph Lauren, H&M et COS).
  function same(a, b) {
    const x = get(a), y = get(b);
    if (x && y) return x === y || x.fam === y.fam;
    const cx = compact(toks(a)), cy = compact(toks(b));
    return !!cx && !!cy && (cx === cy || (Math.min(cx.length, cy.length) >= 3 && (cx.includes(cy) || cy.includes(cx))));
  }
  // Marque citée dans un titre d'annonce (directement ou par un modèle reconnaissable seul : « iPhone » → Apple).
  function detect(text) {
    const T = toks(text).map((t, i) => ({ t, wi: i, w: t }));
    const f = scan(T);
    if (f.length) return f[0].b.name;
    const m = scanModels(T, []);
    return m.length ? m[0].m.brand : '';
  }

  const api = { fold, toks, scan, scanModels, canon, same, famOf, isNoBrand, detect, get, near, modelWord, BRANDS, MODELS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else (root.VH = root.VH || {}).brands = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
