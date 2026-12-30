import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import type { D1Database, RateLimit } from "@cloudflare/workers-types";
import {
  CATEGORIES, LIMITS, inParis,
  type Flame, type FlameDetail, type FlameInput, type JoinRequest, type User,
} from "../../shared/model.ts";
import { checkPassword, hashPassword, hashToken, newToken } from "./auth.ts";

type App = { Bindings: { DB: D1Database; AUTH_LIMIT?: RateLimit }; Variables: { user: User | null } };
type Ctx = Context<App>;

const DAY = 86_400_000;
const SESSION = 30 * DAY;
const MAX_ACTIVE = 5;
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
          "SELECT u.id, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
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

/* ---------- Comptes ---------- */

async function openSession(c: Ctx, user: User) {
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
  return c.json(user);
}

async function credentials(c: Ctx) {
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  if (c.env.AUTH_LIMIT && !(await c.env.AUTH_LIMIT.limit({ key: ip })).success)
    fail(429, "Trop d'essais. Attends une minute.");
  const b = await body(c);
  return { name: text(b.name, "Pseudo", 20), password: typeof b.password === "string" ? b.password.slice(0, 200) : "" };
}

app.get("/me", (c) => c.json(c.get("user")));

app.post("/signup", async (c) => {
  const { name, password } = await credentials(c);
  if (!/^[\p{L}\p{N}_.-]{3,20}$/u.test(name)) fail(400, "Pseudo : 3 à 20 lettres, chiffres, points ou tirets.");
  if (password.length < 8) fail(400, "Mot de passe : au moins 8 caractères.");
  const user = { id: crypto.randomUUID(), name };
  const r = await c.env.DB.prepare("INSERT OR IGNORE INTO users VALUES (?, ?, ?, ?)")
    .bind(user.id, name, await hashPassword(password), Date.now()).run();
  if (!r.meta.changes) fail(409, "Ce pseudo est déjà pris.");
  return openSession(c, user);
});

app.post("/login", async (c) => {
  const { name, password } = await credentials(c);
  const row = await c.env.DB.prepare("SELECT id, name, password FROM users WHERE name = ?")
    .bind(name).first<User & { password: string }>();
  if (!(await checkPassword(password, row?.password)) || !row) return fail(401, "Pseudo ou mot de passe incorrect.");
  return openSession(c, { id: row.id, name: row.name });
});

app.post("/logout", async (c) => {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await hashToken(token)).run();
  deleteCookie(c, COOKIE, { path: "/" });
  return c.json(null);
});

/* ---------- Flammes ---------- */

// ?1 = utilisateur courant (ou chaîne vide)
const SELECT = `
  SELECT f.id, f.title, f.category, f.description, f.lng, f.lat, f.starts_at, f.ends_at, f.places,
    u.name AS host, f.host_id = ?1 AS is_host,
    (SELECT COUNT(*) FROM requests r WHERE r.flame_id = f.id AND r.status = 'accepted') AS taken,
    (SELECT status FROM requests r WHERE r.flame_id = f.id AND r.user_id = ?1) AS my_status,
    CASE WHEN f.host_id = ?1
      THEN (SELECT COUNT(*) FROM requests r WHERE r.flame_id = f.id AND r.status = 'pending') ELSE 0 END AS pending
  FROM flames f JOIN users u ON u.id = f.host_id`;

const clean = <T extends Flame>(f: T): T => ({ ...f, is_host: !!f.is_host });

async function flameInput(c: Ctx): Promise<FlameInput> {
  const b = await body(c);
  const { lng, lat, starts_at, ends_at, places, category } = b as Record<string, number> & { category: unknown };
  const now = Date.now();
  if (typeof category !== "string" || !Object.hasOwn(CATEGORIES, category)) fail(400, "Choisis une catégorie.");
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || !inParis(lng, lat)) fail(400, "La flamme doit être dans Paris.");
  if (!Number.isInteger(places) || places < 1 || places > LIMITS.places)
    fail(400, `Nombre de places : entre 1 et ${LIMITS.places}.`);
  if (!Number.isInteger(starts_at) || !Number.isInteger(ends_at)) fail(400, "Date invalide.");
  if (ends_at <= now) fail(400, "Cette date est déjà passée.");
  if (starts_at > now + 180 * DAY) fail(400, "Date trop lointaine : 6 mois maximum.");
  if (ends_at <= starts_at || ends_at - starts_at > LIMITS.hours * 3_600_000) fail(400, "Durée invalide.");
  return {
    title: text(b.title, "Titre", LIMITS.title, 3),
    category: category as FlameInput["category"],
    description: text(b.description, "Description", LIMITS.description, 1),
    private_info: text(b.private_info, "Infos réservées", LIMITS.privateInfo),
    lng, lat, starts_at, ends_at, places,
  };
}

app.get("/flames", async (c) => {
  const { results } = await c.env.DB.prepare(`${SELECT} WHERE f.ends_at > ?2 ORDER BY f.starts_at LIMIT 500`)
    .bind(c.get("user")?.id ?? "", Date.now()).all<Flame>();
  return c.json(results.map(clean));
});

app.get("/mine", async (c) => {
  const { results } = await c.env.DB.prepare(
    `${SELECT} WHERE f.ends_at > ?2 AND (f.host_id = ?1
       OR EXISTS (SELECT 1 FROM requests r WHERE r.flame_id = f.id AND r.user_id = ?1)) ORDER BY f.starts_at`,
  ).bind(me(c).id, Date.now()).all<Flame>();
  return c.json(results.map(clean));
});

app.get("/flames/:id", async (c) => {
  const id = c.req.param("id");
  const row = await c.env.DB.prepare(`${SELECT} WHERE f.id = ?2`).bind(c.get("user")?.id ?? "", id).first<Flame>();
  if (!row) return fail(404, "Cette flamme s'est éteinte.");
  const detail: FlameDetail = { ...clean(row), private_info: null, participants: null, requests: null };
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
  const r = await c.env.DB.prepare(
    `INSERT INTO flames SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12
     WHERE (SELECT COUNT(*) FROM flames WHERE host_id = ?2 AND ends_at > ?12) < ${MAX_ACTIVE}`,
  ).bind(id, user.id, f.title, f.category, f.description, f.private_info, f.lng, f.lat, f.starts_at, f.ends_at, f.places, now).run();
  if (!r.meta.changes) fail(409, `Tu as déjà ${MAX_ACTIVE} flammes allumées. Éteins-en une d'abord.`);
  return c.json({ id }, 201);
});

async function mustHost(c: Ctx) {
  const user = me(c);
  const f = await c.env.DB.prepare("SELECT host_id, ends_at FROM flames WHERE id = ?")
    .bind(c.req.param("id")!).first<{ host_id: string; ends_at: number }>();
  if (!f) return fail(404, "Cette flamme s'est éteinte.");
  if (f.host_id !== user.id) return fail(403, "Seul l'organisateur peut faire ça.");
  return f;
}

app.put("/flames/:id", async (c) => {
  await mustHost(c);
  const f = await flameInput(c);
  const r = await c.env.DB.prepare(
    `UPDATE flames SET title=?2, category=?3, description=?4, private_info=?5, lng=?6, lat=?7, starts_at=?8, ends_at=?9, places=?10
     WHERE id = ?1 AND (SELECT COUNT(*) FROM requests WHERE flame_id = ?1 AND status = 'accepted') <= ?10`,
  ).bind(c.req.param("id"), f.title, f.category, f.description, f.private_info, f.lng, f.lat, f.starts_at, f.ends_at, f.places).run();
  if (!r.meta.changes) fail(409, "Tu as déjà accepté plus de monde que ça.");
  return c.json({ id: c.req.param("id") });
});

app.delete("/flames/:id", async (c) => {
  await mustHost(c);
  const id = c.req.param("id");
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM requests WHERE flame_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM flames WHERE id = ?").bind(id),
  ]);
  return c.json(null);
});

/* ---------- Demandes ---------- */

app.post("/flames/:id/join", async (c) => {
  const user = me(c);
  const id = c.req.param("id");
  const message = text((await body(c)).message, "Message", LIMITS.message);
  const f = await c.env.DB.prepare(`${SELECT} WHERE f.id = ?2`).bind(user.id, id).first<Flame>();
  if (!f || f.ends_at <= Date.now()) return fail(404, "Cette flamme s'est éteinte.");
  if (f.is_host) fail(409, "C'est ta flamme !");
  if (f.my_status) fail(409, "Tu as déjà fait une demande.");
  if (f.taken >= f.places) fail(409, "C'est complet.");
  await c.env.DB.prepare("INSERT OR IGNORE INTO requests (flame_id, user_id, message, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, user.id, message, Date.now()).run();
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
  const exists = await c.env.DB.prepare("SELECT 1 FROM requests WHERE flame_id = ? AND user_id = ?").bind(id, user).first();
  if (!exists) fail(404, "Cette demande a été annulée.");
  // Vérification et écriture en une seule requête : impossible de dépasser le nombre de places.
  const r = await c.env.DB.prepare(
    `UPDATE requests SET status = ?3 WHERE flame_id = ?1 AND user_id = ?2 AND (?3 = 'refused' OR status = 'accepted'
       OR (SELECT COUNT(*) FROM requests WHERE flame_id = ?1 AND status = 'accepted') < (SELECT places FROM flames WHERE id = ?1))`,
  ).bind(id, user, status).run();
  if (!r.meta.changes) fail(409, "C'est complet. Ajoute des places pour accepter cette personne.");
  return c.json(null);
});

export default app;
