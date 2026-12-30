import { iso1A2Code } from "@rapideditor/country-coder";
import tzLookup from "tz-lookup";
import { ruleFor } from "../../shared/laws.ts";
import type { Place } from "../../shared/model.ts";

// L'index des frontières se construit au premier appel : on le fait au démarrage, pas pendant une requête.
iso1A2Code([0, 0]);

/** Pays, fuseau et règle d'un point ; null en pleine mer. */
export function placeAt(lng: unknown, lat: unknown): Place | null {
  if (typeof lng !== "number" || typeof lat !== "number" || !(Math.abs(lng) <= 180) || !(Math.abs(lat) <= 85)) return null;
  const territory = iso1A2Code([lng, lat], { level: "territory" });
  if (!territory) return null;
  const country = iso1A2Code([lng, lat], { level: "country" }) ?? territory;
  return { country: territory, tz: tzLookup(lat, lng), rule: ruleFor(lng, lat, [territory, country]) };
}
