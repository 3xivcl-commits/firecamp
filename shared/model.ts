import type { Rule } from "./laws.ts";

export const CATEGORIES = {
  sport: "Sport",
  balade: "Balade",
  manger: "Manger et boire",
  jeux: "Jeux",
  musique: "Musique",
  culture: "Culture",
  autre: "Autre",
} as const;
export type Category = keyof typeof CATEGORIES;

export const LIMITS = { title: 70, description: 1000, privateInfo: 500, message: 300, reason: 500, hours: 24, cities: 20 };

/** Langues du site. */
export const LANGS: Record<string, string> = {
  fr: "Français", en: "English", es: "Español", pt: "Português", de: "Deutsch", it: "Italiano", nl: "Nederlands", pl: "Polski",
  ro: "Română", cs: "Čeština", sv: "Svenska", el: "Ελληνικά", tr: "Türkçe", ru: "Русский", uk: "Українська", ar: "العربية",
  hi: "हिन्दी", zh: "简体中文", ja: "日本語", ko: "한국어", vi: "Tiếng Việt", id: "Bahasa Indonesia",
};

export type Status = "pending" | "accepted" | "refused";
export type User = { id: string; name: string; is_admin?: boolean };

/** "request" : quelqu'un veut venir. Les autres sont de simples nouvelles. */
export type Notice = { id: string; kind: "request" | "news"; flame_id: string; text: string; seen: boolean; created_at: number };
export type Report = { id: string; reporter: string; name: string; flame_id: string; flame_title: string; reason: string };

export type Flame = {
  id: string;
  title: string;
  category: Category;
  description: string;
  lng: number;
  lat: number;
  starts_at: number;
  ends_at: number;
  places: number;
  country: string;
  tz: string;
  /** Langue d'origine, vide tant qu'on ne la connaît pas. */
  lang: string;
  /** Titre dans la langue du visiteur (ou à défaut en anglais), si on l'a déjà traduit. */
  translated: string | null;
  host: string;
  taken: number;
  is_host: boolean;
  my_status: Status | null;
  /** Demandes en attente ; toujours 0 si on n'organise pas. */
  pending: number;
};

export type Translation = { lang: string; title: string; description: string };

export type JoinRequest = { user_id: string; name: string; message: string; status: Status };

export type FlameDetail = Flame & {
  /** null tant qu'on n'est ni organisateur ni accepté. */
  private_info: string | null;
  participants: string[] | null;
  requests: JoinRequest[] | null;
  translation: Translation | null;
};

export type FlameInput = {
  title: string;
  category: Category;
  description: string;
  private_info: string;
  lng: number;
  lat: number;
  starts_at: number;
  ends_at: number;
  places: number;
};

export type Place = { country: string; tz: string; rule: Rule };
export type City = { name: string; country: string; lng: number; lat: number };
