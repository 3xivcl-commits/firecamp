// Liste, dans l'ordre, tous les textes français à traduire. Utilisé par test/langs.test.ts.
import { readFileSync } from "node:fs";
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

export function textes() {
  const out = new Set();
  for (const f of ["App", "panels", "i18n", "api", "time", "map", "push"].map((n) => `src/web/${n}.ts`)) {
    let s; try { s = read(f); } catch { s = read(f + "x"); }
    for (const m of s.matchAll(/\btx?\("((?:[^"\\]|\\.)+)"/g)) out.add(m[1]);
    // Tableaux de libellés, traduits au moment de l'affichage.
    for (const m of s.matchAll(/^const (?:DATES|STATUS|AUTH)\b[\s\S]*?\};$/gm)) for (const v of m[0].matchAll(/: "([^"]+)"/g)) out.add(v[1]);
    for (const m of s.matchAll(/^export const (?:NEWS|ERRORS) = \[[\s\S]*?^\];$/gm)) for (const v of m[0].matchAll(/"([^"]+)"/g)) out.add(v[1]);
  }
  for (const v of read("shared/model.ts").match(/CATEGORIES = \{[\s\S]*?\}/)[0].matchAll(/: "([^"]+)"/g)) out.add(v[1]);
  out.add(read("shared/laws.ts").match(/UNKNOWN: Rule = .*text: "([^"]+)"/)[1]);
  // Erreurs du serveur, sauf modération et requêtes que l'interface ne peut pas produire.
  for (const f of ["index", "auth", "push"]) for (const m of read(`src/worker/${f}.ts`).matchAll(/fail\(\d+, "([^"]+)"/g))
    if (!/invalide\.|Format|modérat|Signalement introuvable|Seul l'orga|catégorie|C'est toi|C'est ta flamme/.test(m[1])) out.add(m[1]);
  return [...out];
}
if (process.argv[1]?.endsWith("textes.mjs")) textes().forEach((t, i) => console.log(`${i + 1}|${t}`));
