import type { City } from "../../shared/model.ts";
import { lang } from "./i18n.ts";

export type Row = [name: string, country: string, people: number, lng: number, lat: number, state: string, others: string];
export type Hit = City & { state: string };

const names = new Map<string, Intl.DisplayNames>();
export const countryName = (code: string, l = lang) => {
  if (!names.has(l)) names.set(l, new Intl.DisplayNames(l, { type: "region" }));
  try { return names.get(l)!.of(code) ?? code; } catch { return code; }
};
export const fullName = (c: { country: string; state?: string }) => (c.state ? `${c.state}, ` : "") + countryName(c.country);

export const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[œ]/g, "oe").replace(/[ø]/g, "o").replace(/ł/g, "l").replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\bst\b/g, "saint").replace(/\bste\b/g, "sainte");

/** Nombre de fautes (oubli, ajout, remplacement, inversion) entre "a" et le début de "b" ; abandonne au-delà de max. */
export function typos(a: string, b: string, max: number): number {
  let before: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    [before, prev] = [prev, row];
  }
  return Math.min(...prev);
}

export function createSearch(rows: Row[]) {
  const index = rows.map((r) => ({ r, names: [...new Set([r[0], ...r[6].split("|")].map(normalize).filter(Boolean))] }));
  const byCountry = new Map<string, string>();
  for (const code of new Set(rows.map((r) => r[1]))) for (const l of ["fr", "en", lang]) byCountry.set(normalize(countryName(code, l)), code);
  for (const [k, v] of [["usa", "US"], ["etats unis", "US"], ["uk", "GB"], ["angleterre", "GB"]]) byCountry.set(k, v);
  const hit = ([name, country, , lng, lat, state]: Row): Hit => ({ name, country, lng, lat, state });

  /** « valence espagne », « portland or » : la fin peut préciser le pays ou l'État américain. */
  function split(q: string): { q: string; country?: string; state?: string }[] {
    const words = q.split(" "), out: { q: string; country?: string; state?: string }[] = [{ q }];
    for (let i = 1; i < words.length; i++) {
      const [head, tail] = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      for (const [name, code] of byCountry) if (name === tail || (tail.length >= 3 && name.startsWith(tail))) out.push({ q: head, country: code });
      if (/^[a-z]{2}$/.test(tail)) out.push({ q: head, state: tail.toUpperCase() });
    }
    return out;
  }

  return function search(text: string, limit = 8): Hit[] {
    const q = normalize(text);
    if (!q) return [];
    const best = new Map<Row, number>();
    const keep = (r: Row, score: number) => {
      const total = score + 12 * Math.log10(r[2]); // à ressemblance égale, la plus grande ville d'abord
      if (total > (best.get(r) ?? 0)) best.set(r, total);
    };
    const parts = split(q);
    for (const p of parts) for (const { r, names } of index) {
      if ((p.country && r[1] !== p.country) || (p.state && r[5] !== p.state)) continue;
      const bonus = p.country || p.state ? 30 : 0;
      for (const n of names) {
        if (n === p.q) keep(r, 96 + bonus);
        else if (n.startsWith(p.q)) keep(r, 72 + bonus);
        else if (p.q.length > 2 && n.includes(" " + p.q)) keep(r, 50 + bonus);
      }
    }
    // Fautes de frappe : seulement si rien ne correspond vraiment bien.
    if (best.size < 3) for (const p of parts) {
      const max = p.q.length >= 7 ? 2 : p.q.length >= 4 ? 1 : 0;
      if (max) for (const { r, names } of index) {
        if ((p.country && r[1] !== p.country) || (p.state && r[5] !== p.state)) continue;
        for (const n of names) {
          if (Math.abs(n.length - p.q.length) > max && n.length < p.q.length) continue;
          const d = typos(p.q, n.slice(0, p.q.length + max), max);
          if (d <= max) keep(r, 45 - 14 * d + (n.length <= p.q.length + max ? 12 : 0) + (p.country ? 30 : 0));
        }
      }
    }
    return [...best].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([r]) => hit(r));
  };
}

let loading: Promise<ReturnType<typeof createSearch>> | undefined;
/** La liste (1 Mo) n'est chargée que quand on ouvre la recherche. */
export function loadSearch() {
  loading ??= fetch("/cities.json").then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then(createSearch);
  loading.catch(() => { loading = undefined; });
  return loading;
}
