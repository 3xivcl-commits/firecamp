import { expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
// @ts-expect-error script sans types
import { textes } from "../scripts/textes.mjs";
import { LANGS } from "../shared/model.ts";
import { ERRORS, NEWS } from "../src/web/i18n.ts";

const all: string[] = textes();
const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();

test("chaque langue du menu traduit tous les textes", () => {
  const files = readdirSync("src/web/langs").map((f) => f.slice(0, -5));
  expect([...files, "fr"].sort()).toEqual(Object.keys(LANGS).sort());
  for (const l of files) {
    const d = JSON.parse(readFileSync(`src/web/langs/${l}.json`, "utf8"));
    expect(Object.keys(d).sort(), l).toEqual([...all].sort());
    for (const k of all) { expect(d[k].trim(), `${l} : ${k}`).not.toBe(""); expect(slots(d[k]), `${l} : ${k}`).toBe(slots(k)); }
  }
});

test("les phrases composées par le serveur sont reconnues", () => {
  const code = readFileSync("src/worker/index.ts", "utf8").replace(/\$\{[^}]+\}/g, "{}");
  for (const k of [...NEWS, ...ERRORS]) expect(code, k).toContain(k.replace(/\{\w+\}/g, "{}"));
});
