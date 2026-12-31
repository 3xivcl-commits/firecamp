/// <reference types="vite/client" />
import type { ComponentChildren } from "preact";

/** Les textes sont écrits en français dans le code ; langs/xx.json donne leur traduction, texte par texte. */
export const LANGS: Record<string, string> = {
  fr: "Français", en: "English", es: "Español", pt: "Português", de: "Deutsch", it: "Italiano", nl: "Nederlands", pl: "Polski",
  ro: "Română", cs: "Čeština", sv: "Svenska", el: "Ελληνικά", tr: "Türkçe", ru: "Русский", uk: "Українська", ar: "العربية",
  hi: "हिन्दी", zh: "简体中文", ja: "日本語", ko: "한국어", vi: "Tiếng Việt", id: "Bahasa Indonesia",
};
const files = import.meta.glob<Record<string, string>>("./langs/*.json", { import: "default" });

/** Phrases composées par le serveur, qui les envoie en français. */
export const NEWS = [
  "{name} veut rejoindre « {title} ».", "C'est bon, tu participes à « {title} » !", "Ta demande pour « {title} » n'a pas été retenue.",
  "« {title} » est annulé.", "« {title} » : l'horaire ou le lieu a changé.",
];
export const ERRORS = [
  "Nombre de places ici : entre 1 et {n}, sans toi.", "Tu as déjà {n} flammes allumées. Éteins-en une d'abord.",
  "Ville déjà ajoutée, ou limite de {n} villes atteinte.",
];

export let lang = "fr";
let dict: Record<string, string> = {};

const pick = () => {
  let saved: string | null = null;
  try { saved = localStorage.getItem("lang"); } catch { /* navigation privée */ }
  return [saved, ...navigator.languages].map((l) => l?.split("-")[0] ?? "").find((l) => l in LANGS) ?? "en";
};

/** À attendre avant le premier affichage. */
export async function startLang() {
  const want = pick();
  if (want !== "fr") try { dict = await files[`./langs/${want}.json`](); lang = want; } catch (e) { console.error(e); }
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.title = t("Firecamp, les petits événements près de chez toi");
  // Le service worker n'a pas accès à la page : on lui laisse de quoi traduire les notifications.
  const words = { fallback: t("Il y a du nouveau."), news: NEWS.map((k) => [pattern(k), t(k)]) };
  globalThis.caches?.open("langue").then((c) => c.put("/langue", new Response(JSON.stringify(words)))).catch(() => {});
}

export function changeLang(to: string) {
  try { localStorage.setItem("lang", to); } catch { /* navigation privée */ }
  location.reload();
}

const fill = (s: string, v: Record<string, unknown> = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));
export const t = (key: string, v?: Record<string, unknown>) => fill(dict[key] ?? key, v);

/** Comme t, avec des éléments (gras, bouton) à la place des {mots}. */
export const tx = (key: string, v: Record<string, ComponentChildren>): ComponentChildren =>
  (dict[key] ?? key).split(/(\{\w+\})/).map((p) => (p.startsWith("{") ? v[p.slice(1, -1)] : p));

const pattern = (key: string) => `^${key.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{(\w+)\}/g, "(?<$1>.*)")}$`;

/** Traduit un texte venu du serveur ; "unknown" remplace ceux qu'on ne connaît pas. */
export function fromServer(text: string, unknown = text) {
  if (lang === "fr" || dict[text]) return t(text);
  for (const key of [...NEWS, ...ERRORS]) {
    const m = text.match(new RegExp(pattern(key), "s"));
    if (m) return t(key, m.groups);
  }
  return unknown;
}
