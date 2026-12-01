/**
 * Feste Kategorien in Standard-Reihenfolge (grober Laufweg im Supermarkt).
 * Die Reihenfolge pro Filiale kommt in Meilenstein 5.
 */
export const CATEGORIES = [
  { id: "obst-gemuese", name: "Obst & Gemüse" },
  { id: "brot", name: "Brot & Backwaren" },
  { id: "kuehlregal", name: "Kühlregal" },
  { id: "kaese", name: "Käse" },
  { id: "fleisch-fisch", name: "Fleisch, Wurst & Fisch" },
  { id: "tiefkuehl", name: "Tiefkühl" },
  { id: "nudeln-reis", name: "Nudeln, Reis & Getreide" },
  { id: "konserven", name: "Konserven & Fertiges" },
  { id: "backen", name: "Backen" },
  { id: "gewuerze", name: "Gewürze, Öle & Saucen" },
  { id: "fruehstueck", name: "Frühstück & Aufstriche" },
  { id: "snacks", name: "Snacks & Süßes" },
  { id: "getraenke", name: "Getränke" },
  { id: "drogerie", name: "Drogerie & Haushalt" },
  { id: "sonstiges", name: "Sonstiges" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];
export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as [CategoryId, ...CategoryId[]];
export const DEFAULT_CATEGORY: CategoryId = "sonstiges";

const ORDER = new Map<string, number>(CATEGORIES.map((c, i) => [c.id, i]));
export function categoryOrder(id: string): number {
  return ORDER.get(id) ?? CATEGORIES.length;
}
export function categoryName(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.name ?? "Sonstiges";
}

/*
 * Wörterbuch. Schreibweise: Einträge durch Komma getrennt, Synonyme mit "|",
 * Plural mit "/": "Banane/n" = Banane, Bananen; "Apfel/Äpfel" = voller Plural.
 * Der erste Begriff ist der Anzeigename.
 */
const DICTIONARY: Record<Exclude<CategoryId, "sonstiges">, string> = {
  "obst-gemuese": `Apfel/Äpfel, Banane/n, Birne/n, Orange/n|Apfelsine/n, Mandarine/n|Clementine/n, Zitrone/n,
    Limette/n, Grapefruit/s, Kiwi/s, Mango/s, Ananas, Avocado/s, Weintraube/n|Traube/n, Erdbeere/n,
    Himbeere/n, Heidelbeere/n|Blaubeere/n, Johannisbeere/n, Brombeere/n, Kirsche/n, Pflaume/n|Zwetschge/n,
    Pfirsich/e, Nektarine/n, Aprikose/n, Melone/n, Wassermelone/n, Granatapfel/Granatäpfel, Feige/n,
    Rhabarber, Kartoffel/n, Süßkartoffel/n, Zwiebel/n, rote Zwiebel/n, Frühlingszwiebel/n|Lauchzwiebel/n,
    Schalotte/n, Knoblauch|Knoblauchzehe/n|Knoblauchknolle/n, Ingwer, Karotte/n|Möhre/n|Mohrrübe/n, Tomate/n, Cocktailtomate/n|Cherrytomate/n|Kirschtomate/n,
    Gurke/n|Salatgurke/n, Paprika/s|Paprikaschote/n, Zucchini/s, Aubergine/n, Brokkoli|Broccoli, Blumenkohl,
    Rosenkohl, Weißkohl, Rotkohl, Spitzkohl, Wirsing, Grünkohl, Kohlrabi/s, Lauch|Porree, Sellerie|Knollensellerie,
    Staudensellerie|Stangensellerie, Fenchel, Spargel, Spinat|Blattspinat, Mangold, Salat|Kopfsalat, Eisbergsalat,
    Feldsalat, Rucola, Romanasalat|Römersalat, Chicorée, Radieschen, Rettich, Rote Bete|Rote Beete,
    Pastinake/n, Kürbis/se|Hokkaido, Mais|Maiskolben, Champignon/s, Pilz/e, Kräuterseitling/e, Chili/s|Chilischote/n|Peperoni,
    Petersilie, Schnittlauch, Basilikum, Koriander, Dill, Minze, Thymian, Rosmarin, Kresse, Bohnenkraut, Salbei, Suppengrün, Erbsenschoten,
    Zuckerschote/n, grüne Bohne/n|Buschbohne/n|Prinzessbohne/n|Brechbohne/n, Sprossen, Ingwerwurzel`,
  brot: `Brot/e, Vollkornbrot, Toast|Toastbrot, Brötchen|Semmel/n, Baguette/s, Ciabatta, Croissant/s,
    Laugenbrezel/n|Brezel/n|Breze/n, Fladenbrot, Knäckebrot, Zwieback, Tortilla/s|Wrap/s, Burgerbrötchen|Burger Buns,
    Hotdog-Brötchen, Kuchen, Muffin/s, Pita|Pitabrot, Naan|Naanbrot, Pumpernickel, Aufbackbrötchen`,
  kuehlregal: `Milch|Vollmilch|Frischmilch|H-Milch, Hafermilch|Haferdrink, Sojamilch|Sojadrink, Mandelmilch,
    Butter, Butterschmalz, Margarine, Sahne|Schlagsahne, Saure Sahne|Schmand, Crème fraîche|Creme fraiche, Joghurt/s,
    Naturjoghurt, Griechischer Joghurt, Quark|Magerquark, Skyr, Hüttenkäse, Frischkäse, Mascarpone, Ricotta,
    Buttermilch, Kefir, Pudding, Ei/Eier, Hefe|Frischhefe, Blätterteig|Blätterteigscheibe/n|Blätterteigrolle/n, Pizzateig, Quicheteig|Mürbeteig,
    Tofu, Räuchertofu, Hummus, Pesto, Gnocchi, frische Nudeln|Tortellini|Ravioli frisch, Eiweiß|Eigelb, Schlagcreme, Kochsahne|Cremefine,
    Sprühsahne, Milchreis, Schokopudding, Maultaschen, Spätzle`,
  kaese: `Käse, Gouda, Emmentaler, Bergkäse, Butterkäse, Edamer, Cheddar, Parmesan|Grana Padano,
    Mozzarella|Büffelmozzarella, Burrata, Feta|Schafskäse, Hirtenkäse, Halloumi|Grillkäse, Camembert, Brie, Gorgonzola,
    Ziegenkäse, Reibekäse|geriebener Käse|Pizzakäse, Scheibenkäse, Raclettekäse, Leerdammer, Tilsiter`,
  "fleisch-fisch": `Hackfleisch|Hack|Gehacktes|Rinderhack|Gemischtes Hack, Hähnchenbrust|Hühnerbrust|Hähnchenbrustfilet,
    Hähnchen|Hühnchen, Hähnchenschenkel, Putenbrust|Putenfilet, Putenschnitzel, Schnitzel, Schweinefilet,
    Schweinebraten, Kotelett/s, Nackensteak/s, Steak/s|Rindersteak/s, Rinderfilet, Rindfleisch, Gulasch,
    Rinderbraten, Lammfleisch|Lamm, Bratwurst/Bratwürste, Würstchen|Wiener|Wienerle|Frankfurter, Leberkäse,
    Speck|Bacon|Frühstücksspeck, Speckwürfel|Schinkenwürfel, Schinken|Kochschinken, Salami, Wurst,
    Aufschnitt, Mortadella, Leberwurst, Teewurst, Chorizo, Lyoner|Fleischwurst, Fleisch, Geschnetzeltes,
    Lachs|Lachsfilet, Räucherlachs, Thunfischsteak, Forelle/n, Kabeljau|Seelachs, Garnele/n|Shrimps|Krabben,
    Fisch|Fischfilet, Hering/e|Matjes, Vegane Würstchen, Veggie-Hack|Sojahack, Hähnchenkeule/n, Chicken Nuggets, Kalbsschnitzel, Chicken Wings|Hähnchenflügel, Kochschinken Scheiben`,
  tiefkuehl: `TK-Erbsen|Erbsen, Tiefkühlgemüse|TK-Gemüse, Rahmspinat, TK-Spinat, Pommes|Pommes frites,
    Kroketten, Kartoffelpuffer|Reibekuchen, Pizza|Tiefkühlpizza, Fischstäbchen, Eis|Eiscreme|Speiseeis,
    TK-Beeren|Tiefkühlbeeren, Kräuter TK|TK-Kräuter, Blätterteig TK, Wedges, Baguette TK|Ofenbaguette,
    Schlemmerfilet, Gemüsepfanne, Eiswürfel, TK-Lachs, Edamame`,
  "nudeln-reis": `Nudeln|Pasta, Spaghetti, Penne, Fusilli, Tagliatelle, Farfalle, Lasagneplatten|Lasagne,
    Rigatoni, Makkaroni, Spätzle trocken, Reis, Basmatireis|Basmati, Jasminreis, Risottoreis|Arborio,
    Vollkornreis, Milchreis trocken, Couscous, Bulgur, Quinoa, Linsen|rote Linsen, Kichererbsen trocken,
    Haferflocken, Polenta|Maisgrieß, Grieß|Hartweizengrieß, Glasnudeln, Reisnudeln, Mie-Nudeln|Mienudeln,
    Udon, Ramen, Paniermehl|Semmelbrösel, Hirse, Buchweizen, Gnocchi trocken`,
  konserven: `passierte Tomaten|Passata, gehackte Tomaten|Dosentomaten|stückige Tomaten|ganze Tomaten|geschälte Tomaten|Pizzatomaten, Tomatenmark,
    Kokosmilch, Kichererbsen, Kidneybohnen, weiße Bohnen, schwarze Bohnen, Mais Dose|Dosenmais,
    Thunfisch, Sardinen, Oliven, Kapern, Gewürzgurke/n|Essiggurke/n|Cornichons, Sauerkraut, Rotkohl Glas,
    Apfelmus, Preiselbeeren|Preiselbeerkompott, Kürbispüree, Pfirsiche Dose, Ananas Dose, Brühe|Gemüsebrühe|Hühnerbrühe|Rinderbrühe|Fond, Suppe/n,
    Fertiggericht/e, Ravioli Dose, Linsen Dose, Pilze Dose, Erbsen und Möhren, Rote Bete Glas,
    getrocknete Tomaten, Jalapeños|Jalapenos, Bambussprossen, Wasserkastanien`,
  backen: `Mehl|Weizenmehl|Dinkelmehl, Vollkornmehl, Zucker, Puderzucker, Brauner Zucker|Rohrzucker,
    Vanillezucker, Backpulver, Natron, Trockenhefe, Speisestärke|Stärke|Maisstärke, Kakao|Backkakao,
    Kuvertüre, Schokotropfen, Backschokolade, gemahlene Mandeln|Mandeln gemahlen, Haselnüsse gemahlen,
    Mandeln, Mandelblättchen|Mandelstifte, Walnüsse|Walnuss, Haselnüsse, Rosinen|Sultaninen, Gelatine, Agar-Agar, Puddingpulver, Tortenguss,
    Streusel|Zuckerstreusel, Kokosraspeln, Vanilleschote/n, Lebensmittelfarbe, Backpapier, Muffinförmchen,
    Mohn, Marzipan|Marzipanrohmasse, Honig zum Backen`,
  gewuerze: `Salz|Meersalz, Pfeffer, Paprikapulver|Paprika edelsüß, Curry|Currypulver, Kreuzkümmel|Cumin,
    Zimt|Zimtpulver|Zimtstange/n, Muskat|Muskatnuss, Nelke/n|Gewürznelke/n, Piment, Kardamom, Sternanis, Pfefferkörner, Wacholderbeere/n, Oregano, Chiliflocken|Chilipulver, Kurkuma, Lorbeerblatt/Lorbeerblätter|Lorbeer,
    Gewürze, Knoblauchpulver, Italienische Kräuter, Kräuter der Provence, Olivenöl, Rapsöl,
    Sonnenblumenöl, Öl|Speiseöl|Pflanzenöl|neutrales Öl, Sesamöl, Kokosöl, Essig, Balsamico|Balsamicoessig, Apfelessig,
    Weißweinessig, Zitronensaft|Limettensaft, Sojasauce|Sojasoße, Ketchup, Senf, Mayonnaise|Mayo, Remoulade, Grillsauce|BBQ-Sauce,
    Sriracha, Tabasco, Worcestersauce, Fischsauce, Currypaste, Tahini|Sesampaste, Sambal Oelek,
    Gemüsebrühe Pulver|Brühpulver, Bratensoße|Soßenbinder, Teriyakisauce, Hoisinsauce, Sweet Chili Sauce,
    Pinienkerne, Sesam, Senfsaat, Vanilleextrakt, Ahornsirup, Agavendicksaft`,
  fruehstueck: `Müsli, Cornflakes, Haferflocken zart, Granola|Knuspermüsli, Marmelade|Konfitüre,
    Honig, Nutella|Nussnougatcreme|Nuss-Nougat-Creme|Schokocreme, Erdnussbutter, Frischkäse Brotaufstrich, Brotaufstrich, Kaffee|Kaffeebohnen,
    Filterkaffee, Espresso, Kaffeepads, Kaffeekapseln, Tee|Schwarztee, Grüner Tee, Kräutertee,
    Früchtetee, Kakaopulver, Kaffeesahne|Kondensmilch, Milchschaumpulver, Zucker für Kaffee`,
  snacks: `Schokolade|Schoki, Chips|Kartoffelchips, Tortilla Chips|Nachos, Salzstangen, Erdnüsse,
    Nüsse|Nussmischung, Studentenfutter, Kekse|Plätzchen, Butterkekse, Gummibärchen|Fruchtgummi,
    Lakritz, Bonbons, Kaugummi, Müsliriegel, Popcorn, Cracker, Reiswaffeln, Waffeln, Pralinen,
    Schokoriegel, Trockenobst|Datteln, Eiswaffeln, Brezeln Snack|Salzbrezeln`,
  getraenke: `Wasser|Mineralwasser|Sprudel, Stilles Wasser, Saft|Orangensaft|Apfelsaft|O-Saft,
    Apfelschorle|Schorle, Cola, Limonade|Limo, Spezi, Eistee, Bier, Alkoholfreies Bier, Radler,
    Wein|Rotwein|Weißwein, Sekt|Prosecco, Sirup, Energydrink, Tonic Water, Ginger Ale, Smoothie/s,
    Kokoswasser, Malzbier, Gin, Rum, Wodka, Aperol`,
  drogerie: `Toilettenpapier|Klopapier, Küchenrolle|Küchenpapier|Haushaltsrolle, Taschentücher,
    Spülmittel, Spülmaschinentabs|Tabs, Klarspüler, Spülmaschinensalz|Regeneriersalz, Waschmittel,
    Weichspüler, Müllbeutel|Mülltüten, Gefrierbeutel, Frischhaltefolie, Alufolie, Schwamm|Schwämme|Spülschwamm,
    Allzweckreiniger|Reiniger, WC-Reiniger, Glasreiniger, Entkalker, Duschgel, Shampoo, Spülung|Haarspülung,
    Seife|Handseife, Zahnpasta|Zahncreme, Zahnbürste/n, Zahnseide, Deo|Deodorant, Rasierer|Rasierklingen,
    Rasierschaum, Handcreme|Bodylotion|Gesichtscreme, Sonnencreme, Wattepads, Wattestäbchen, Tampons, Binden,
    Windeln, Feuchttücher, Pflaster, Kerzen, Batterien, Glühbirne/n, Taschentuchbox, Abschminktücher,
    Haargel, Haarspray, Nagellackentferner, Kontaktlinsenlösung, Vitamine, Katzenfutter, Hundefutter`,
};

export interface DictionaryEntry {
  /** Anzeigename im Singular, z. B. "Zwiebel". */
  singular: string;
  /** Anzeigename im Plural, z. B. "Zwiebeln"; gleich dem Singular, wenn es keinen gibt. */
  plural: string;
  category: CategoryId;
  /** Stabiler Schlüssel für die Zuordnung "gleiches Produkt". */
  key: string;
}

function forms(token: string): { singular: string; plural: string } {
  const [singular, suffix] = token.split("/").map((s) => s.trim()) as [string, string | undefined];
  if (!suffix) return { singular, plural: singular };
  const full = /^[A-ZÄÖÜ]/.test(suffix) || suffix.includes(" ");
  return { singular, plural: full ? suffix : singular + suffix };
}

export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFC")
    .replace(/[-_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface LookupHit {
  entry: DictionaryEntry;
  /** Die konkrete Schreibweise, die getroffen wurde (z. B. "Möhre/n"). */
  variant: { singular: string; plural: string };
}

const LOOKUP = new Map<string, LookupHit>();
const SUFFIXES: { suffix: string; category: CategoryId }[] = [];

for (const [category, list] of Object.entries(DICTIONARY) as [CategoryId, string][]) {
  for (const raw of list.split(",")) {
    const variants = raw.split("|").map((v) => v.trim()).filter(Boolean);
    if (variants.length === 0) continue;
    const display = forms(variants[0]!);
    const entry: DictionaryEntry = {
      ...display,
      category,
      key: normalizeName(display.singular),
    };
    for (const v of variants) {
      const variant = forms(v);
      for (const form of [variant.singular, variant.plural]) {
        const n = normalizeName(form);
        // Erster Eintrag gewinnt (z. B. "Erbsen" bleibt Tiefkühl).
        if (!LOOKUP.has(n)) LOOKUP.set(n, { entry, variant });
        if (n.length >= 4 && !n.includes(" ")) SUFFIXES.push({ suffix: n, category });
      }
    }
  }
}
// Längste Endungen zuerst, damit "Hähnchenbrust" vor "Brust" passt.
SUFFIXES.sort((a, b) => b.suffix.length - a.suffix.length);

function stripPrefixes(n: string): string {
  return n.replace(/^(bio|frische?[rn]?|tk|veganer?|vegane[sn]?)\s+/, "");
}

/** Exakter Treffer im Wörterbuch (inkl. Plural und Synonyme), sonst null. */
export function lookupProduct(name: string): DictionaryEntry | null {
  return LOOKUP.get(normalizeName(name))?.entry ?? null;
}

/** Einheiten, bei denen Gemüse/Obst eigentlich Konserve ist ("2 Dosen Tomaten"). */
const PRESERVE_UNITS = new Set(["Dose", "Glas"]);

/**
 * Schätzt die Kategorie: exakter Treffer, dann ohne "Bio"/"TK"-Präfix,
 * dann das letzte Wort ("rote Paprika" -> Paprika), dann die Wortendung bei
 * zusammengesetzten Wörtern ("Vollkornnudeln" -> Nudeln).
 */
export function guessCategory(name: string, unit: string | null = null): CategoryId {
  const category = guessByName(name);
  if (category === "obst-gemuese" && unit && PRESERVE_UNITS.has(unit)) return "konserven";
  return category;
}

function guessByName(name: string): CategoryId {
  const full = normalizeName(name);
  const n = stripPrefixes(full);
  const exact = LOOKUP.get(full) ?? LOOKUP.get(n);
  if (exact) return exact.entry.category;
  // Einzelne Wörter von hinten nach vorn: "rote Paprika" -> Paprika,
  // "Hackfleisch halb und halb" -> Hackfleisch, "Lummer Steaks mit Tasche" -> Steaks.
  const words = n.split(" ");
  const last = words.at(-1) ?? n;
  for (const word of [...words].reverse()) {
    const hit = LOOKUP.get(word);
    if (hit) return hit.entry.category;
  }
  for (const candidate of [n.replace(/ /g, ""), last]) {
    const hit = SUFFIXES.find((s) => candidate.endsWith(s.suffix));
    if (hit) return hit.category;
  }
  return DEFAULT_CATEGORY;
}

/**
 * Schlüssel, unter dem gleiche Produkte zusammengefasst werden:
 * "Zwiebeln", "zwiebel" und "Zwiebel" ergeben denselben Schlüssel,
 * ebenso Synonyme wie "Möhren" und "Karotten".
 */
export function productKey(name: string, unit: string | null = null): string {
  const hit = LOOKUP.get(normalizeName(name));
  const key = hit ? hit.entry.key : normalizeName(name);
  // "2 Dosen Tomaten" ist ein anderes Produkt als frische Tomaten.
  return guessCategory(name, unit) !== guessByName(name) ? `${key} (konserve)` : key;
}

/**
 * Behält die Schreibweise der Person, passt nur Singular/Plural an:
 * Singular bei genau einem Stück, sonst Plural ("3 Zwiebeln", "500 g Tomaten").
 * Ohne Mengenangabe bleibt der Name, wie er getippt wurde ("Brot", "Zwiebeln").
 */
export function displayName(name: string, quantity: number | null, unit: string | null): string {
  const hit = LOOKUP.get(normalizeName(name));
  if (!hit || quantity === null) return name;
  const wanted = unit === null && quantity === 1 ? hit.variant.singular : hit.variant.plural;
  // Großschreibung der Eingabe übernehmen ("rote Zwiebeln" bleibt klein).
  return name[0] === name[0]?.toLowerCase() ? wanted[0]!.toLowerCase() + wanted.slice(1) : wanted;
}

export const DICTIONARY_SIZE = new Set([...LOOKUP.values()].map((h) => h.entry)).size;
