import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { createSearch } from "../src/web/search.ts";

const search = createSearch(JSON.parse(readFileSync("public/cities.json", "utf8")));
const top = (q: string) => { const h = search(q)[0]; return h && `${h.name} ${h.country}`; };

test("recherche de villes", () => {
  const wrong: string[] = [];
  for (const [q, want] of [
    ["par", "Paris FR"], ["PARIS", "Paris FR"], ["new yo", "New York US"], ["londres", "Londres GB"], ["london", "Londres GB"],
    ["München", "Munich DE"], ["東京", "Tokyo JP"], ["москва", "Moscou RU"], ["marseile", "Marseille FR"], ["bordeau", "Bordeaux FR"],
    ["tolouse", "Toulouse FR"], ["barcelnoe", "Barcelone ES"], ["st etienne", "Saint-Étienne FR"], ["valence espagne", "Valence ES"],
    ["valence france", "Valence FR"], ["portland me", "Portland US"], ["aix en provence", "Aix-en-Provence FR"], ["quebec", "Québec CA"],
  ]) if (top(q) !== want) wrong.push(`${q}: ${search(q).slice(0, 3).map((h) => h.name + " " + h.country)}`);
  expect(wrong).toEqual([]);
  expect(search("portland me")[0].state).toBe("ME");
  expect(search("  ")).toEqual([]);
  expect(search("zzzzqqqx")).toEqual([]);
  const t = performance.now();
  search("tolouse");
  expect(performance.now() - t).toBeLessThan(500);
});
