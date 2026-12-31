import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import type { Ai, D1Database, RateLimit } from "@cloudflare/workers-types";
import {
  CATEGORIES, LANGS, LIMITS,
  type City,  type Flame, type FlameDetail, type FlameInput, type JoinRequest, type Notice, type Report, type Translation, type User,
} from "../../shared/model.ts";
import { checkPassword, hashPassword, hashRecovery, hashToken, newRecoveryCode, newToken } from "./auth.ts";
import { placeAt } from "./place.ts";
import { translate } from "./translate.ts";
import { push, validEndpoint, vapid } from "./push.ts";

type App = { Bindings: { DB: D1Database; AUTH_LIMIT?: RateLimit; TRANSLATE_LIMIT?: RateLimit; AI?: Ai }; Variables: { user: User | null } };
type Ctx = Context<App>;

const DAY = 86_400_000;
const SESSION = 30 * DAY;
// Contre l'inondation de la carte. Les seuils par réseau sont larges : un opérateur mobile partage une adresse entre beaucoup de gens.
const MAX_ACTIVE = 3;
const PER_DAY = { flames: 5, networkFlames: 15, networkSignups: 20 };
/** Une flamme signalée par autant de personnes est masquée en attendant la modération. */
const HIDE_AFTER = 3;
const COOKIE = "firecamp";

const app = new Hono<App>().basePath("/api");

const fail = (status: 400 | 401 | 403 | 404 | 409 | 415 | 429, message: string): never => {
  throw new HTTPException(status, { message });
};

app.onError((e, c) => {
  if (e instanceof HTTPException) return c.json({ error: e.message }, e.status);
  console.error(e);
  return c.json({ error: "Le serveur a eu un problème. Réessaie dans un instant." }, 500);
});
app.notFound((c) => c.json({ error: "Introuvable." }, 404));

app.use(async (c, next) => {
  // Un autre site ne peut pas envoyer de JSON ici sans CORS : ça bloque les requêtes forgées.
  if (["POST", "PUT"].includes(c.req.method) && !c.req.header("content-type")?.startsWith("application/json"))
    fail(415, "Format non pris en charge.");
  const token = getCookie(c, COOKIE);
  c.set(
    "user",
    token
      ? await c.env.DB.prepare(
          "SELECT u.id, u.name, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.banned = 0",
        ).bind(await hashToken(token), Date.now()).first<User>()
      : null,
  );
  await next();
  c.header("Cache-Control", "no-store");
});

const me = (c: Ctx): User => c.get("user") ?? fail(401, "Connecte-toi d'abord.");

async function body(c: Ctx): Promise<Record<string, unknown>> {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : fail(400, "Requête invalide.");
}

function text(v: unknown, label: string, max: number, min = 0): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length < min) fail(400, `${label} : ${min > 1 ? `au moins ${min} caractères` : "à remplir"}.`);
  if (s.length > max) fail(400, `${label} : ${max} caractères maximum.`);
  return s;
}

/** Empreinte du réseau, sans garder l'adresse IP. En IPv6, un foyer a tout un bloc /64. */
async function network(c: Ctx) {
  const ip = c.req.header("cf-connecting-ip");
  if (!ip) return null;
  const [head, tail] = ip.split("::");
  const groups = head.split(":");
  const block = !ip.includes(":") ? ip : (tail === undefined ? groups : [...groups, "0", "0", "0", "0"]).slice(0, 4).join(":");
  await c.env.DB.prepare("INSERT OR IGNORE INTO settings VALUES ('network-salt', ?)").bind(newToken()).run();
  const salt = await c.env.DB.prepare("SELECT value FROM settings WHERE key = 'network-salt'").first<string>("value");
  return hashToken(`${salt}:${block}`);
}
const traced = async (c: Ctx, key: string) =>
  (await c.env.DB.prepare("SELECT COUNT(*) AS n FROM traces WHERE key = ? AND at > ?").bind(key, Date.now() - DAY).first<number>("n")) ?? 0;
const trace = (c: Ctx, keys: string[]) => c.env.DB.batch([
  c.env.DB.prepare("DELETE FROM traces WHERE at < ?").bind(Date.now() - DAY),
  ...keys.map((k) => c.env.DB.prepare("INSERT INTO traces VALUES (?, ?)").bind(k, Date.now())),
]);

/* ---------- Comptes ---------- */

async function openSession(c: Ctx, user: User, extra = {}) {
  const token = newToken();
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    c.env.DB.prepare("INSERT INTO sessions VALUES (?, ?, ?)").bind(await hashToken(token), user.id, now + SESSION),
  ]);
  setCookie(c, COOKIE, token, {
    httpOnly: true, sameSite: "Lax", path: "/", maxAge: SESSION / 1000,
    secure: new URL(c.req.url).protocol === "https:",
  });
  return c.json({ ...user, ...extra });
}

async function credentials(c: Ctx) {
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  if (c.env.AUTH_LIMIT && !(await c.env.AUTH_LIMIT.limit({ key: ip })).success)
    fail(429, "Trop d'essais. Attends une minute.");
  const b = await body(c);
  return { name: text(b.name, "Pseudo", 20), password: typeof b.password === "string" ? b.password.slice(0, 200) : "" };
}

app.get("/me", (c) => {
  const u = c.get("user");
  return c.json(u && { ...u, is_admin: !!u.is_admin });
});

app.post("/signup", async (c) => {
  const { name, password } = await credentials(c);
  if (!/^[\p{L}\p{N}_.-]{3,20}$/u.test(name)) fail(400, "Pseudo : 3 à 20 lettres, chiffres, points ou tirets.");
  if (password.length < 8) fail(400, "Mot de passe : au moins 8 caractères.");
  const net = await network(c);
  if (net && (await traced(c, `signup:${net}`)) >= PER_DAY.networkSignups) fail(429, "Trop de comptes créés depuis ce réseau aujourd'hui. Réessaie demain.");
  const user = { id: crypto.randomUUID(), name };
  const code = newRecoveryCode();
  const r = await c.env.DB.prepare("INSERT OR IGNORE INTO users (id, name, password, created_at, recovery) VALUES (?, ?, ?, ?, ?)")
    .bind(user.id, name, await hashPassword(password), Date.now(), await hashRecovery(code)).run();
  if (!r.meta.changes) fail(409, "Ce pseudo est déjà pris.");
  if (net) await trace(c, [`signup:${net}`]);
  return openSession(c, user, { code });
});

app.post("/login", async (c) => {
  const { name, password } = await credentials(c);
  const row = await c.env.DB.prepare("SELECT id, name, password, is_admin, banned FROM users WHERE name = ?")
    .bind(name).first<User & { password: string; banned: number }>();
  if (!(await checkPassword(password, row?.password)) || !row) return fail(401, "Pseudo ou mot de passe incorrect.");
  if (row.banned) fail(403, "Ce compte a été suspendu.");
  return openSession(c, { id: row.id, name: row.name, is_admin: !!row.is_admin });
});

/** Mot de passe oublié : le code de secours sert une seule fois et ferme toutes les sessions ouvertes. */
app.post("/recover", async (c) => {
  const { name, password } = await credentials(c);
  const old = await hashRecovery(text((await body(c)).code, "Code de secours", 60, 1));
  if (password.length < 8) fail(400, "Mot de passe : au moins 8 caractères.");
  const code = newRecoveryCode();
  const row = await c.env.DB.prepare(
    "UPDATE users SET password = ?, recovery = ? WHERE name = ? AND recovery = ? AND banned = 0 RETURNING id, name, is_admin",
  ).bind(await hashPassword(password), await hashRecovery(code), name, old).first<User>();
  if (!row) return fail(401, "Pseudo ou code de secours incorrect.");
  await c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(row.id).run();
  return openSession(c, { ...row, is_admin: !!row.is_admin }, { code });
});

app.post("/logout", async (c) => {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await hashToken(token)).run();
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json(null);
});

/* ---------- Flammes ---------- */

/** Langue du visiteur ; vient d'une liste fermée, on peut donc l'écrire dans la requête SQL. */
const langOf = (c: Ctx) => { const l = c.req.header("x-lang") ?? ""; return Object.hasOwn(LANGS, l) ? l : "en"; };

// ?1 = utilisateur courant (ou chaîne vide)
const select = (lang: string) => `
  SELECT f.id, f.title, f.category, f.description, f.lng, f.lat, f.starts_at, f.ends_at, f.places, f.country, f.tz, f.lang,
    CASE WHEN f.host_id <> ?1 AND f.lang <> '${lang}' THEN COALESCE(
      (SELECT title FROM translations t WHERE t.flame_id = f.id AND t.lang = '${lang}'),
      (SELECT title FROM translations t WHERE t.flame_id = f.id AND t.lang = 'en')) END AS translated,
    u.name AS host, f.host_id = ?1 AS is_host,
    (SELECT COUNT(*) FROM requests r WHERE r.flame_id = f.id AND r.status = 'accepted') AS taken,
    (SELECT status FROM requests r WHERE r.flame_id = f.id AND r.user_id = ?1) AS my_status,
    CASE WHEN f.host_id = ?1
      THEN (SELECT COUNT(*) FROM requests r WHERE r.flame_id = f.id AND r.status = 'pending') ELSE 0 END AS pending
  FROM flames f JOIN users u ON u.id = f.host_id`;

// Invisible si l'un des deux a bloqué l'autre, ou si trop de personnes l'ont signalée.
const VISIBLE = `(f.host_id = ?1 OR (
  NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ?1 AND b.blocked_id = f.host_id) OR (b.blocker_id = f.host_id AND b.blocked_id = ?1))
  AND (SELECT COUNT(*) FROM reports p WHERE p.flame_id = f.id AND p.handled = 0) < ${HIDE_AFTER}))`;

const clean = <T extends Flame>(f: T): T => ({ ...f, is_host: !!f.is_host });

async function flameInput(c: Ctx) {
  const b = await body(c);
  const { lng, lat, starts_at, ends_at, places, category } = b as Record<string, number> & { category: unknown };
  const now = Date.now();
  if (typeof category !== "string" || !Object.hasOwn(CATEGORIES, category)) fail(400, "Choisis une catégorie.");
  const place = placeAt(lng, lat);
  if (!place) return fail(400, "La flamme doit être sur la terre ferme.");
  // La règle compte tout le monde ; "places" ne compte pas l'organisateur.
  const most = place.rule.max - 1;
  if (!Number.isInteger(places) || places < 1 || places > most) fail(400, `Nombre de places ici : entre 1 et ${most}, sans toi.`);
  if (!Number.isInteger(starts_at) || !Number.isInteger(ends_at)) fail(400, "Date invalide.");
  if (ends_at <= now) fail(400, "Cette date est déjà passée.");
  if (starts_at > now + 180 * DAY) fail(400, "Date trop lointaine : 6 mois maximum.");
  if (ends_at <= starts_at || ends_at - starts_at > LIMITS.hours * 3_600_000) fail(400, "Durée invalide.");
  return {
    title: text(b.title, "Titre", LIMITS.title, 3),
    category: category as FlameInput["category"],
    description: text(b.description, "Description", LIMITS.description, 1),
    private_info: text(b.private_info, "Infos réservées", LIMITS.privateInfo),
    lng, lat, starts_at, ends_at, places, country: place.country, tz: place.tz,
  };
}

app.get("/flames", async (c) => {
  // Zone visible : ouest, sud, est, nord. Ouest > est quand elle traverse le Pacifique.
  const box = ["w", "s", "e", "n"].map((k) => Number(c.req.query(k) || NaN));
  const [w, s, e, n] = box.every(Number.isFinite) ? box : [-180, -90, 180, 90];
  const { results } = await c.env.DB.prepare(
    `${select(langOf(c))} WHERE f.ends_at > ?2 AND f.lat BETWEEN ?4 AND ?6
       AND (CASE WHEN ?3 <= ?5 THEN f.lng BETWEEN ?3 AND ?5 ELSE f.lng >= ?3 OR f.lng <= ?5 END)
       AND ${VISIBLE} ORDER BY f.starts_at LIMIT 500`,
  ).bind(c.get("user")?.id ?? "", Date.now(), w, s, e, n).all<Flame>();
  return c.json(results.map(clean));
});

app.get("/place", (c) => c.json(placeAt(Number(c.req.query("lng") || NaN), Number(c.req.query("lat") || NaN))));

app.get("/mine", async (c) => {
  const { results } = await c.env.DB.prepare(
    `${select(langOf(c))} WHERE f.ends_at > ?2 AND ${VISIBLE} AND (f.host_id = ?1
       OR EXISTS (SELECT 1 FROM requests r WHERE r.flame_id = f.id AND r.user_id = ?1)) ORDER BY f.starts_at`,
  ).bind(me(c).id, Date.now()).all<Flame>();
  return c.json(results.map(clean));
});

/** Traduction gardée dans cette langue, sinon en anglais. */
const stored = (c: Ctx, id: string, lang: string) =>
  c.env.DB.prepare("SELECT lang, title, description FROM translations WHERE flame_id = ?1 AND lang IN (?2, 'en') ORDER BY lang = ?2 DESC LIMIT 1")
    .bind(id, lang).first<Translation>();

async function translateFlame(c: Ctx, id: string, text: { title: string; description: string }, lang: string) {
  const t = await translate(c.env.AI, text, lang);
  if (!t) return null;
  // Si le texte a changé entre-temps, cette traduction ne vaut plus rien.
  const same = "FROM flames WHERE id = ?1 AND title = ?2 AND description = ?3";
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE flames SET lang = ?4 WHERE rowid IN (SELECT rowid ${same}) AND ?4 <> ''`).bind(id, text.title, text.description, t.source),
    ...(t.source === lang ? [] : [c.env.DB.prepare(`INSERT OR REPLACE INTO translations SELECT ?1, ?4, ?5, ?6 ${same}`)
      .bind(id, text.title, text.description, lang, t.title, t.description)]),
  ]);
  return t;
}

/** L'anglais est préparé d'avance, sans faire attendre l'organisateur. */
function prepareEnglish(c: Ctx, id: string, text: { title: string; description: string }) {
  const job = translateFlame(c, id, text, "en").catch(console.error);
  try { c.executionCtx.waitUntil(job); } catch { /* hors Workers (tests) */ }
}

/** Traduit à la première demande dans une langue ; ensuite, tout le monde reçoit la version gardée. */
app.post("/flames/:id/translate", async (c) => {
  const id = c.req.param("id"), lang = langOf(c);
  const f = await c.env.DB.prepare(`${select(lang)} WHERE f.id = ?2 AND ${VISIBLE}`).bind(c.get("user")?.id ?? "", id).first<Flame>();
  if (!f) return fail(404, "Cette flamme s'est éteinte.");
  if (f.lang === lang) return c.json({ source: lang, translation: null });
  const known = await stored(c, id, lang);
  if (known?.lang === lang) return c.json({ source: f.lang, translation: known });
  if (c.env.TRANSLATE_LIMIT && !(await c.env.TRANSLATE_LIMIT.limit({ key: c.req.header("cf-connecting-ip") ?? "local" })).success)
    fail(429, "Trop d'essais. Attends une minute.");
  const t = await translateFlame(c, id, { title: f.title, description: f.description }, lang);
  if (!t) return c.json({ source: f.lang, translation: null, failed: true });
  return c.json({ source: t.source, translation: t.source === lang ? null : { lang, title: t.title, description: t.description } });
});

app.get("/flames/:id", async (c) => {
  const id = c.req.param("id");
  const row = await c.env.DB.prepare(`${select(langOf(c))} WHERE f.id = ?2 AND ${VISIBLE}`).bind(c.get("user")?.id ?? "", id).first<Flame>();
  if (!row) return fail(404, "Cette flamme s'est éteinte.");
  const detail: FlameDetail = { ...clean(row), private_info: null, participants: null, requests: null, translation: null };
  if (row.translated) detail.translation = await stored(c, id, langOf(c));
  if (detail.is_host || detail.my_status === "accepted") {
    const [info, reqs] = await Promise.all([
      c.env.DB.prepare("SELECT private_info FROM flames WHERE id = ?").bind(id).first<string>("private_info"),
      c.env.DB.prepare(
        "SELECT r.user_id, u.name, r.message, r.status FROM requests r JOIN users u ON u.id = r.user_id WHERE r.flame_id = ? ORDER BY r.created_at",
      ).bind(id).all<JoinRequest>(),
    ]);
    detail.private_info = info;
    detail.participants = reqs.results.filter((r) => r.status === "accepted").map((r) => r.name);
    if (detail.is_host) detail.requests = reqs.results;
  }
  return c.json(detail);
});

app.post("/flames", async (c) => {
  const user = me(c);
  const f = await flameInput(c);
  const id = crypto.randomUUID();
  const now = Date.now();
  const net = await network(c);
  const [mine, near] = await Promise.all([traced(c, `flame:${user.id}`), net ? traced(c, `flame:${net}`) : 0]);
  if (mine >= PER_DAY.flames || near >= PER_DAY.networkFlames) fail(429, "Trop de flammes allumées aujourd'hui. Réessaie demain.");
  // Vérification et écriture en une seule requête : plusieurs envois simultanés ne passent pas la limite.
  const r = await c.env.DB.prepare(
    `INSERT INTO flames (id, host_id, title, category, description, private_info, lng, lat, starts_at, ends_at, places, created_at, country, tz)
     SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14
     WHERE (SELECT COUNT(*) FROM flames WHERE host_id = ?2 AND ends_at > ?12)
         < (SELECT CASE WHEN created_at > ?12 - ${DAY} THEN 1 ELSE ${MAX_ACTIVE} END FROM users WHERE id = ?2)
       AND NOT EXISTS (SELECT 1 FROM flames WHERE host_id = ?2 AND starts_at < ?10 AND ends_at > ?9)`,
  ).bind(id, user.id, f.title, f.category, f.description, f.private_info, f.lng, f.lat, f.starts_at, f.ends_at, f.places, now, f.country, f.tz).run();
  if (!r.meta.changes) {
    const born = await c.env.DB.prepare("SELECT created_at FROM users WHERE id = ?").bind(user.id).first<number>("created_at");
    if (born! > now - DAY) fail(409, "Un nouveau compte peut allumer une seule flamme à la fois pendant ses premières 24 heures.");
    if (await busy(c, user.id, f, id)) fail(409, "Tu organises déjà une flamme à cette heure-là.");
    fail(409, `Tu as déjà ${MAX_ACTIVE} flammes allumées. Éteins-en une d'abord.`);
  }
  await trace(c, [`flame:${user.id}`, ...(net ? [`flame:${net}`] : [])]);
  prepareEnglish(c, id, f);
  return c.json({ id }, 201);
});

/** On ne peut pas organiser deux flammes en même temps. */
const busy = async (c: Ctx, host: string, f: { starts_at: number; ends_at: number }, except: string) =>
  !!(await c.env.DB.prepare("SELECT 1 AS x FROM flames WHERE host_id = ? AND id <> ? AND starts_at < ? AND ends_at > ?")
    .bind(host, except, f.ends_at, f.starts_at).first());

/** Personnes acceptées ou en attente de réponse. */
async function guests(c: Ctx, id: string) {
  const { results } = await c.env.DB.prepare("SELECT user_id FROM requests WHERE flame_id = ? AND status <> 'refused'")
    .bind(id).all<{ user_id: string }>();
  return results.map((r) => r.user_id);
}

async function removeFlame(c: Ctx, id: string, title: string) {
  const to = await guests(c, id);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM requests WHERE flame_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM translations WHERE flame_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM flames WHERE id = ?").bind(id),
  ]);
  await notify(c, to, "news", id, `« ${title} » est annulé.`);
}

async function mustHost(c: Ctx) {
  const user = me(c);
  const f = await c.env.DB.prepare("SELECT host_id, title, description, lng, lat, starts_at, ends_at FROM flames WHERE id = ?")
    .bind(c.req.param("id")!).first<{ host_id: string; title: string; description: string; lng: number; lat: number; starts_at: number; ends_at: number }>();
  if (!f) return fail(404, "Cette flamme s'est éteinte.");
  if (f.host_id !== user.id) return fail(403, "Seul l'organisateur peut faire ça.");
  return f;
}

app.put("/flames/:id", async (c) => {
  const before = await mustHost(c);
  const f = await flameInput(c);
  const id = c.req.param("id");
  if (await busy(c, before.host_id, f, id)) fail(409, "Tu organises déjà une flamme à cette heure-là.");
  const r = await c.env.DB.prepare(
    `UPDATE flames SET title=?2, category=?3, description=?4, private_info=?5, lng=?6, lat=?7, starts_at=?8, ends_at=?9, places=?10, country=?11, tz=?12
     WHERE id = ?1 AND (SELECT COUNT(*) FROM requests WHERE flame_id = ?1 AND status = 'accepted') <= ?10`,
  ).bind(c.req.param("id"), f.title, f.category, f.description, f.private_info, f.lng, f.lat, f.starts_at, f.ends_at, f.places, f.country, f.tz).run();
  if (!r.meta.changes) fail(409, "Tu as déjà accepté plus de monde que ça.");
  if (before.title !== f.title || before.description !== f.description) {
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM translations WHERE flame_id = ?").bind(id),
      c.env.DB.prepare("UPDATE flames SET lang = '' WHERE id = ?").bind(id),
    ]);
    prepareEnglish(c, id, f);
  }
  if (before.starts_at !== f.starts_at || before.ends_at !== f.ends_at || before.lng !== f.lng || before.lat !== f.lat)
    await notify(c, await guests(c, c.req.param("id")), "news", c.req.param("id"), `« ${f.title} » : l'horaire ou le lieu a changé.`);
  return c.json({ id: c.req.param("id") });
});

app.delete("/flames/:id", async (c) => {
  const f = await mustHost(c);
  await removeFlame(c, c.req.param("id"), f.title);
  return c.json(null);
});

/* ---------- Demandes ---------- */

app.post("/flames/:id/join", async (c) => {
  const user = me(c);
  const id = c.req.param("id");
  const message = text((await body(c)).message, "Message", LIMITS.message);
  const f = await c.env.DB.prepare(`${select(langOf(c))} WHERE f.id = ?2 AND ${VISIBLE}`).bind(user.id, id).first<Flame>();
  if (!f || f.ends_at <= Date.now()) return fail(404, "Cette flamme s'est éteinte.");
  if (f.is_host) fail(409, "C'est ta flamme !");
  if (f.my_status) fail(409, "Tu as déjà fait une demande.");
  if (f.taken >= f.places) fail(409, "C'est complet.");
  const r = await c.env.DB.prepare("INSERT OR IGNORE INTO requests (flame_id, user_id, message, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, user.id, message, Date.now()).run();
  const host = await c.env.DB.prepare("SELECT host_id FROM flames WHERE id = ?").bind(id).first<string>("host_id");
  if (r.meta.changes && host) await notify(c, [host], "request", id, `${user.name} veut rejoindre « ${f.title} ».`);
  return c.json(null, 201);
});

// Une demande refusée reste en base : sinon on pourrait redemander en boucle.
app.delete("/flames/:id/join", async (c) => {
  await c.env.DB.prepare("DELETE FROM requests WHERE flame_id = ? AND user_id = ? AND status <> 'refused'")
    .bind(c.req.param("id"), me(c).id).run();
  return c.json(null);
});

app.put("/flames/:id/requests/:user", async (c) => {
  const f = await mustHost(c);
  if (f.ends_at <= Date.now()) fail(409, "Cette flamme s'est éteinte.");
  const { id, user } = c.req.param();
  const { status } = await body(c);
  if (status !== "accepted" && status !== "refused") fail(400, "Réponse invalide.");
  const old = await c.env.DB.prepare("SELECT status FROM requests WHERE flame_id = ? AND user_id = ?").bind(id, user).first<string>("status");
  if (!old) fail(404, "Cette demande a été annulée.");
  // Vérification et écriture en une seule requête : impossible de dépasser le nombre de places.
  const r = await c.env.DB.prepare(
    `UPDATE requests SET status = ?3 WHERE flame_id = ?1 AND user_id = ?2 AND (?3 = 'refused' OR status = 'accepted'
       OR (SELECT COUNT(*) FROM requests WHERE flame_id = ?1 AND status = 'accepted') < (SELECT places FROM flames WHERE id = ?1))`,
  ).bind(id, user, status).run();
  if (!r.meta.changes) fail(409, "C'est complet. Ajoute des places pour accepter cette personne.");
  if (old !== status)
    await notify(c, [user], "news", id, status === "accepted" ? `C'est bon, tu participes à « ${f.title} » !` : `Ta demande pour « ${f.title} » n'a pas été retenue.`);
  return c.json(null);
});

/* ---------- Mes villes ---------- */

app.get("/cities", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT name, country, lng, lat FROM user_cities WHERE user_id = ? ORDER BY created_at")
    .bind(me(c).id).all<City>();
  return c.json(results);
});

app.post("/cities", async (c) => {
  const user = me(c);
  const { name, country, lng, lat } = await body(c);
  if (typeof country !== "string" || !/^[A-Z]{2}$/.test(country) || !placeAt(lng, lat)) return fail(400, "Ville invalide.");
  const now = Date.now();
  const r = await c.env.DB.prepare(
    `INSERT INTO user_cities SELECT ?1, ?2, ?3, ?4, ?5, ?6
     WHERE (SELECT COUNT(*) FROM user_cities WHERE user_id = ?1) < ${LIMITS.cities} ON CONFLICT DO NOTHING`,
  ).bind(user.id, text(name, "Ville", 80, 1), country, lng, lat, now).run();
  if (!r.meta.changes) fail(409, `Ville déjà ajoutée, ou limite de ${LIMITS.cities} villes atteinte.`);
  return c.json(null, 201);
});

app.post("/cities/remove", async (c) => {
  const { lng, lat } = await body(c);
  await c.env.DB.prepare("DELETE FROM user_cities WHERE user_id = ? AND lng = ? AND lat = ?").bind(me(c).id, Number(lng), Number(lat)).run();
  return c.json(null);
});

/* ---------- Notifications ---------- */

async function notify(c: Ctx, to: string[], kind: Notice["kind"], flameId: string, message: string) {
  if (!to.length) return;
  const now = Date.now();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM notifications WHERE created_at < ?").bind(now - 30 * DAY),
    c.env.DB.prepare(
      `INSERT INTO notifications (id, user_id, kind, flame_id, text, created_at)
       SELECT lower(hex(randomblob(16))), value, ?2, ?3, ?4, ?5 FROM json_each(?1)`,
    ).bind(JSON.stringify(to), kind, flameId, message, now),
  ]);
  // L'envoi ne doit ni ralentir ni faire échouer l'action.
  const sending = push(c.env.DB, to, new URL(c.req.url).origin).catch((e) => console.error("push", e));
  let ctx;
  try { ctx = c.executionCtx; } catch { /* absent pendant les tests */ }
  if (ctx) ctx.waitUntil(sending); else await sending;
}

app.get("/notifications", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, kind, flame_id, text, seen, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30",
  ).bind(me(c).id).all<Notice>();
  return c.json(results.map((n) => ({ ...n, seen: !!n.seen })));
});

app.post("/notifications/seen", async (c) => {
  await c.env.DB.prepare("UPDATE notifications SET seen = 1 WHERE user_id = ? AND seen = 0").bind(me(c).id).run();
  return c.json(null);
});

app.get("/push/key", async (c) => { me(c); return c.json((await vapid(c.env.DB)).publicKey); });

app.post("/push", async (c) => {
  const user = me(c);
  const { endpoint } = await body(c);
  if (!validEndpoint(endpoint)) return fail(400, "Ce navigateur n'est pas pris en charge pour les notifications.");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO push_subs VALUES (?1, ?2) ON CONFLICT (endpoint) DO UPDATE SET user_id = ?2").bind(endpoint, user.id),
    // 10 appareils au maximum par personne
    c.env.DB.prepare("DELETE FROM push_subs WHERE user_id = ?1 AND rowid NOT IN (SELECT rowid FROM push_subs WHERE user_id = ?1 ORDER BY rowid DESC LIMIT 10)").bind(user.id),
  ]);
  return c.json(null);
});

app.post("/push/remove", async (c) => {
  const { endpoint } = await body(c);
  await c.env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?").bind(String(endpoint), me(c).id).run();
  return c.json(null);
});

/* ---------- Blocage et signalement ---------- */

async function someone(c: Ctx, name: unknown) {
  const u = await c.env.DB.prepare("SELECT id, name FROM users WHERE name = ?").bind(String(name ?? "")).first<User>();
  if (!u) return fail(404, "Cette personne n'existe pas.");
  if (u.id === me(c).id) return fail(400, "C'est toi !");
  return u;
}

app.get("/blocks", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT u.name FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY u.name")
    .bind(me(c).id).all<{ name: string }>();
  return c.json(results.map((r) => r.name));
});

app.post("/blocks", async (c) => {
  const user = me(c);
  const other = await someone(c, (await body(c)).name);
  // Silencieux : la personne bloquée n'est pas prévenue. Leurs demandes chez l'un et l'autre sont effacées.
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO blocks VALUES (?, ?)").bind(user.id, other.id),
    c.env.DB.prepare(
      `DELETE FROM requests WHERE (user_id = ?1 AND flame_id IN (SELECT id FROM flames WHERE host_id = ?2))
         OR (user_id = ?2 AND flame_id IN (SELECT id FROM flames WHERE host_id = ?1))`,
    ).bind(user.id, other.id),
  ]);
  return c.json(null);
});

app.delete("/blocks/:name", async (c) => {
  const user = me(c);
  const other = await someone(c, c.req.param("name"));
  await c.env.DB.prepare("DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?").bind(user.id, other.id).run();
  return c.json(null);
});

app.post("/reports", async (c) => {
  const user = me(c);
  const b = await body(c);
  const reason = text(b.reason, "Raison", LIMITS.reason, 3);
  let target: string, flameId = "", title = "";
  if (b.flame_id) {
    const f = await c.env.DB.prepare("SELECT id, host_id, title FROM flames WHERE id = ?")
      .bind(String(b.flame_id)).first<{ id: string; host_id: string; title: string }>();
    if (!f) return fail(404, "Cette flamme s'est éteinte.");
    if (f.host_id === user.id) fail(400, "C'est ta flamme !");
    [target, flameId, title] = [f.host_id, f.id, f.title];
  } else target = (await someone(c, b.name)).id;
  const now = Date.now();
  const r = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO reports (id, reporter_id, user_id, flame_id, flame_title, reason, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE (SELECT COUNT(*) FROM reports WHERE reporter_id = ?2 AND created_at > ?7 - ${DAY}) < 10`,
  ).bind(crypto.randomUUID(), user.id, target, flameId, title, reason, now).run();
  if (!r.meta.changes) fail(409, "Tu as déjà envoyé ce signalement, ou trop de signalements aujourd'hui.");
  return c.json(null, 201);
});

/* ---------- Modération ---------- */

const admin = (c: Ctx) => { if (!me(c).is_admin) fail(403, "Réservé à la modération."); };

app.get("/admin/reports", async (c) => {
  admin(c);
  const { results } = await c.env.DB.prepare(
    `SELECT p.id, r.name AS reporter, u.name, p.flame_id, p.flame_title, p.reason
     FROM reports p JOIN users r ON r.id = p.reporter_id JOIN users u ON u.id = p.user_id
     WHERE p.handled = 0 ORDER BY p.created_at LIMIT 100`,
  ).all<Report>();
  return c.json(results);
});

app.post("/admin/reports/:id", async (c) => {
  admin(c);
  const { action } = await body(c);
  if (action !== "ignore" && action !== "remove" && action !== "ban") return fail(400, "Action invalide.");
  const db = c.env.DB;
  const p = await db.prepare("SELECT user_id, flame_id FROM reports WHERE id = ?")
    .bind(c.req.param("id")).first<{ user_id: string; flame_id: string }>();
  if (!p) return fail(404, "Signalement introuvable.");
  if (action === "ban") {
    const target = await db.prepare("SELECT is_admin FROM users WHERE id = ?").bind(p.user_id).first<number>("is_admin");
    if (target) fail(400, "Impossible de suspendre un modérateur.");
    await db.batch([
      db.prepare("UPDATE users SET banned = 1 WHERE id = ?").bind(p.user_id),
      db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(p.user_id),
      db.prepare("DELETE FROM push_subs WHERE user_id = ?").bind(p.user_id),
      db.prepare("DELETE FROM requests WHERE user_id = ?").bind(p.user_id),
    ]);
  }
  const { results } = action === "ignore" ? { results: [] } : await db.prepare(
    action === "ban" ? "SELECT id, title FROM flames WHERE host_id = ?" : "SELECT id, title FROM flames WHERE id = ?",
  ).bind(action === "ban" ? p.user_id : p.flame_id).all<{ id: string; title: string }>();
  for (const f of results) await removeFlame(c, f.id, f.title);
  // Une décision règle tous les signalements identiques.
  await db.prepare(action === "ban" ? "UPDATE reports SET handled = 1 WHERE user_id = ?1 AND ?2 = ?2"
    : "UPDATE reports SET handled = 1 WHERE user_id = ?1 AND flame_id = ?2").bind(p.user_id, p.flame_id).run();
  return c.json(null);
});

export default app;
