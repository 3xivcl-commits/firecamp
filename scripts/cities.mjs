// Fabrique public/cities.json : villes de plus de 5 000 habitants, de la plus grande à la plus petite.
// Usage : node scripts/cities.mjs ne_10m_populated_places.geojson
// Sources : GeoNames (CC BY 4.0) via all-the-cities, noms traduits par Natural Earth (domaine public).
import { readFileSync, writeFileSync } from "node:fs";
import cities from "all-the-cities";

const LANGS = ["EN", "ES", "DE", "IT", "PT", "NL", "PL", "TR", "AR", "RU", "ZH", "JA"];
const names = new Map();
for (const { properties: p } of JSON.parse(readFileSync(process.argv[2])).features)
  if (p.GEONAMESID > 0) names.set(p.GEONAMESID, p);

const rows = cities
  .filter((c) => c.population >= 5000 && !["PPLX", "PPLH", "PPLQ", "PPLW"].includes(c.featureCode))
  .sort((a, b) => b.population - a.population)
  .map((c) => {
    const p = names.get(c.cityId);
    const name = p?.NAME_FR || c.name;
    const others = p ? [...new Set([c.name, ...LANGS.map((l) => p[`NAME_${l}`])])].filter((n) => n && n !== name) : [];
    const [lng, lat] = c.loc.coordinates;
    // nom, pays, habitants, lng, lat, État américain, autres noms
    return [name, c.country, c.population, +lng.toFixed(3), +lat.toFixed(3), c.country === "US" ? c.adminCode : "", others.join("|")];
  });
writeFileSync("public/cities.json", JSON.stringify(rows));
console.log(rows.length, "villes");
