/**
 * Nombre maximum de personnes, organisateur compris, sans démarche administrative.
 *
 * Recherche faite en décembre 2026. Ces textes visent surtout l'espace public (parcs, rues) et parfois
 * seulement les manifestations : on applique leur seuil comme limite prudente, ce n'est pas un avis juridique.
 * Pour ajouter une règle, il faut une source. Sans règle connue, c'est DEFAULT_MAX qui s'applique.
 */
export type Rule = {
  max: number;
  /** false : aucun seuil chiffré n'est connu ici, "max" est la limite prudente. */
  known: boolean;
  text: string;
  source?: string;
};

/** Limite du site, même là où la loi permet plus. */
export const SITE_MAX = 100;
/** Seuil le plus courant parmi les règles trouvées (Espagne, New York, Koweït, Qatar). */
export const DEFAULT_MAX = 20;

const COUNTRIES: Record<string, Rule> = {
  FR: { max: 74, known: true, text: "En France, un déplacement sportif groupé sur la voie publique se déclare à partir de 75 piétons (50 pour des vélos).", source: "https://www.formulaires.service-public.fr/gf/cerfa_13447_03.do" },
  ES: { max: 20, known: true, text: "En Espagne, la loi sur les réunions s'applique au-delà de 20 personnes dans un lieu public.", source: "https://www.boe.es/eli/es/lo/1983/07/15/9" },
  HK: { max: 30, known: true, text: "À Hong Kong, il faut prévenir la police au-delà de 30 personnes en cortège, ou de 50 pour une réunion publique.", source: "https://www.gov.hk/en/residents/government/rights/givenotice/givenotice.htm" },
  EG: { max: 10, known: true, text: "En Égypte, les réunions publiques de plus de 10 personnes doivent être déclarées et peuvent être interdites.", source: "https://hrw.org/news/2013/11/26/egypt-deeply-restrictive-new-assembly-law" },
  KW: { max: 20, known: true, text: "Au Koweït, les réunions publiques de plus de 20 personnes sont encadrées par la loi. Les étrangers n'ont pas le droit d'y participer.", source: "https://www.rightofassembly.info/country/kuwait/" },
  QA: { max: 20, known: true, text: "Au Qatar, une réunion publique de plus de 20 personnes demande une autorisation.", source: "https://www.icnl.org/research/library/qatar_28_qatar_publicmeetings_2004/" },
  OM: { max: 8, known: true, text: "À Oman, les rassemblements publics demandent une autorisation, et des peines existent dès 9 à 10 personnes.", source: "https://rightofassembly.info/country/oman" },
  VN: { max: 5, known: true, text: "Au Vietnam, un rassemblement de plus de 5 personnes dans un lieu public demande une autorisation.", source: "https://www.fidh.org/IMG/pdf/a_history_of_violence__repression_of_the_right_to_freedom_of_assembly_in_vietnam.pdf" },
  MM: { max: 4, known: true, text: "En Birmanie, les rassemblements de 5 personnes ou plus ont été interdits après 2021. Vérifie la situation actuelle sur place.", source: "https://icnl.org/?p=20861" },
  SG: { max: SITE_MAX, known: true, text: "À Singapour, un événement public se déclare à la police au-delà de 5 000 personnes. Mais défendre une cause demande un permis, quel que soit le nombre.", source: "https://www.police.gov.sg/e-services/apply-for-police-permit-for-event" },
};

type CityRule = Rule & { at: [lng: number, lat: number]; km: number };
const CITIES: CityRule[] = [
  { at: [-73.95, 40.72], km: 25, max: 20, known: true, text: "À New York, un permis est obligatoire dans les parcs au-delà de 20 personnes.", source: "https://nyceventpermits.nyc.gov/parks/" },
  { at: [-79.38, 43.71], km: 22, max: 25, known: true, text: "À Toronto, il faut réserver au-delà de 25 personnes dans un parc.", source: "https://www.toronto.ca/services-payments/venues-facilities-bookings/booking-park-recreation-facilities/simple-permit-booking" },
  { at: [-122.44, 37.76], km: 9, max: 24, known: true, text: "À San Francisco, un permis est obligatoire dans les parcs à partir de 25 personnes.", source: "https://codelibrary.amlegal.com/codes/san_francisco/latest/sf_port/0-0-0-232" },
  { at: [-87.68, 41.84], km: 25, max: 49, known: true, text: "À Chicago, un permis est obligatoire dans les parcs à partir de 50 personnes.", source: "https://www.chicagoparkdistrict.com/picnic-festival-permits" },
  { at: [-73.65, 45.53], km: 20, max: 49, known: true, text: "À Montréal, pas de permis dans les parcs sous 50 personnes, sans alcool ni sono.", source: "https://montreal.ca/organiser-un-evenement-public-au-parc-du-mont-royal" },
  { at: [-123.12, 49.25], km: 10, max: 49, known: true, text: "À Vancouver, un permis est obligatoire dans les parcs à partir de 50 personnes.", source: "https://vancouver.ca/parks-recreation-culture/picnic-policies-and-guidelines.aspx" },
  { at: [-0.12, 51.5], km: 20, max: 20, known: true, text: "À Londres, les parcs royaux limitent les pique-niques sans accord à un nombre qui dépend du parc, 20 pour les plus stricts.", source: "https://royalparks.org.uk/commercial-licences/events/hold-informal-picnic" },
  { at: [13.4, 52.51], km: 20, max: DEFAULT_MAX, known: false, text: "À Berlin, un événement dans un espace vert demande une autorisation du district, au cas par cas et sans seuil officiel.", source: "https://www.berlin.de/ba-friedrichshain-kreuzberg/politik-und-verwaltung/aemter/strassen-und-gruenflaechenamt/dienstleistungen/artikel.1193417.php" },
  { at: [4.36, 50.85], km: 9, max: DEFAULT_MAX, known: false, text: "À Bruxelles, un événement dans un parc demande une autorisation. Nous n'avons pas trouvé de seuil officiel.", source: "https://environnement.brussels/citoyen/reglementation/obligations-et-autorisations/organiser-un-evenement-dans-un-espace-vert" },
  { at: [6.14, 46.2], km: 4, max: DEFAULT_MAX, known: false, text: "À Genève, un événement sur le domaine public demande une autorisation, 30 jours avant. Nous n'avons pas trouvé de seuil officiel.", source: "https://www.geneve.ch/demarches/manifestation" },
];

const UNKNOWN: Rule = { max: DEFAULT_MAX, known: false, text: "Nous n'avons pas de règle vérifiée pour ce pays : c'est une limite prudente." };

function km([aLng, aLat]: [number, number], [bLng, bLat]: [number, number]) {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLng - aLng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** La règle la plus stricte entre la ville et le pays. "codes" : territoire puis pays (RE puis FR). */
export function ruleFor(lng: number, lat: number, codes: string[]): Rule {
  const country = codes.map((c) => COUNTRIES[c]).find(Boolean);
  const found = [...CITIES.filter((c) => km(c.at, [lng, lat]) <= c.km), ...(country ? [country] : [])];
  if (!found.length) return UNKNOWN;
  const { max, known, text, source } = found.reduce((a, b) => (b.max < a.max ? b : a));
  return { max, known, text, source };
}
