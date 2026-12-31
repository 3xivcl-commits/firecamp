import { lang, t } from "./i18n.ts";

// Tout s'affiche et se saisit à l'heure du lieu de l'événement, où que soit le visiteur.
const cache = new Map<string, ReturnType<typeof formats>>();
const formats = (tz: string) => ({
  local: new Intl.DateTimeFormat("sv-SE", { timeZone: tz, dateStyle: "short", timeStyle: "medium" }),
  day: new Intl.DateTimeFormat(lang, { calendar: "gregory", timeZone: tz, weekday: "long", day: "numeric", month: "long" }),
  hour: new Intl.DateTimeFormat(lang, { timeZone: tz, hour: "2-digit", minute: "2-digit" }),
});
const at = (tz: string) => cache.get(tz) ?? cache.set(tz, formats(tz)).get(tz)!;

export const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const DAY = 86_400_000;

/** Valeur pour <input type="datetime-local"> */
export const toInput = (ms: number, tz: string) => at(tz).local.format(ms).replace(" ", "T").slice(0, 16);

export function fromInput(value: string, tz: string): number {
  const asUtc = Date.parse(value + ":00Z");
  const offset = (ms: number) => Date.parse(at(tz).local.format(ms).replace(" ", "T") + "Z") - ms;
  // Second passage pour les jours de changement d'heure.
  return asUtc - offset(asUtc - offset(asUtc));
}

export const dayKey = (ms: number, tz: string) => at(tz).local.format(ms).slice(0, 10);

export function dayLabel(ms: number, tz = HERE, now = Date.now()) {
  if (dayKey(ms, tz) === dayKey(now, tz)) return t("Aujourd'hui");
  if (dayKey(ms, tz) === dayKey(now + DAY, tz)) return t("Demain");
  const s = at(tz).day.format(ms);
  return s[0].toUpperCase() + s.slice(1);
}
export const hour = (ms: number, tz = HERE) => at(tz).hour.format(ms);
export const when = (f: { starts_at: number; ends_at: number; tz: string }) =>
  t("{day}, {start} à {end}", { day: dayLabel(f.starts_at, f.tz), start: hour(f.starts_at, f.tz), end: hour(f.ends_at, f.tz) });

/** Vrai si l'horloge du lieu n'est pas celle du visiteur à ce moment-là. */
export const elsewhere = (ms: number, tz: string) => toInput(ms, tz) !== toInput(ms, HERE);

export function isWeekend(ms: number, tz: string, now = Date.now()) {
  // Le week-end en cours ou le prochain.
  const d = new Date(dayKey(now, tz) + "T12:00Z").getUTCDay();
  const sunday = now + ((7 - d) % 7) * DAY;
  return [dayKey(sunday, tz), dayKey(sunday - DAY, tz)].includes(dayKey(ms, tz));
}
