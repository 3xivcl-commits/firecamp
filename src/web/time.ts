// Les événements ont lieu à Paris : tout s'affiche et se saisit à l'heure de Paris, où que soit le visiteur.
const TZ = "Europe/Paris";
const local = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, dateStyle: "short", timeStyle: "medium" });
const dayFmt = new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
const hourFmt = new Intl.DateTimeFormat("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

/** Valeur pour <input type="datetime-local"> */
export const toInput = (ms: number) => local.format(ms).replace(" ", "T").slice(0, 16);

export function fromInput(value: string): number {
  const asUtc = Date.parse(value + ":00Z");
  const offset = (ms: number) => Date.parse(local.format(ms).replace(" ", "T") + "Z") - ms;
  // Second passage pour les jours de changement d'heure.
  return asUtc - offset(asUtc - offset(asUtc));
}

export const dayKey = (ms: number) => local.format(ms).slice(0, 10);
export const DAY = 86_400_000;

export function dayLabel(ms: number, now = Date.now()) {
  if (dayKey(ms) === dayKey(now)) return "Aujourd'hui";
  if (dayKey(ms) === dayKey(now + DAY)) return "Demain";
  const s = dayFmt.format(ms);
  return s[0].toUpperCase() + s.slice(1);
}
export const hour = (ms: number) => hourFmt.format(ms);
export const when = (f: { starts_at: number; ends_at: number }) =>
  `${dayLabel(f.starts_at)}, ${hour(f.starts_at)} à ${hour(f.ends_at)}`;

export function isWeekend(ms: number, now = Date.now()) {
  // Le week-end en cours ou le prochain.
  const weekday = (t: number) => new Date(dayKey(t) + "T12:00Z").getUTCDay();
  const d = weekday(now);
  const sunday = dayKey(now + ((7 - d) % 7) * DAY);
  const saturday = dayKey(now + (((7 - d) % 7) - 1) * DAY);
  return dayKey(ms) === sunday || dayKey(ms) === saturday;
}
