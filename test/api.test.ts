import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import { placeAt } from "../src/worker/place.ts";
import app from "../src/worker/index.ts";

let proxy: Awaited<ReturnType<typeof getPlatformProxy<any>>>;
let env: any;

beforeAll(async () => {
  proxy = await getPlatformProxy<any>({ persist: false, remoteBindings: false });
  env = { DB: proxy.env.DB };
  const sql = readdirSync("migrations").sort().map((f) => readFileSync(`migrations/${f}`, "utf8")).join("\n").replace(/--.*$/gm, "");
  for (const s of sql.split(";")) if (s.trim()) await env.DB.prepare(s).run();
});
afterAll(() => proxy?.dispose());

function client() {
  let cookie = "";
  return async (method: string, path: string, data?: unknown) => {
    const r = await app.request("/api" + path, {
      method,
      headers: { cookie, ...(data !== undefined && { "content-type": "application/json" }) },
      body: data === undefined ? undefined : JSON.stringify(data),
    }, env);
    const set = r.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: r.status, data: (await r.json()) as any };
  };
}
let n = 0;
async function person() {
  const call = client();
  const { status, data } = await call("POST", "/signup", { name: `user_${++n}`, password: "motdepasse" });
  expect(status).toBe(200);
  await env.DB.prepare("UPDATE users SET created_at = 0 WHERE id = ?").bind(data.id).run(); // compte ancien
  return { call, id: data.id as string, name: data.name as string, code: data.code as string };
}
const flame = (over = {}) => ({
  title: "Course aux Buttes", category: "sport", description: "8 km", private_info: "code 1234",
  lng: 2.3828, lat: 48.88, starts_at: Date.now() + 3_600_000, ends_at: Date.now() + 7_200_000, places: 1, ...over,
});

/** Créneaux de 2 h qui ne se chevauchent pas. */
const slot = (i: number, over = {}) => flame({ starts_at: Date.now() + (1 + 3 * i) * 3_600_000, ends_at: Date.now() + (3 + 3 * i) * 3_600_000, ...over });

test("pays, fuseau et limite selon le lieu", () => {
  const at = (lng: number, lat: number) => { const p = placeAt(lng, lat); return p && [p.country, p.tz, p.rule.max, p.rule.known]; };
  expect(at(2.3522, 48.8566)).toEqual(["FR", "Europe/Paris", 74, true]);
  expect(at(-73.968, 40.782)).toEqual(["US", "America/New_York", 20, true]);
  expect(at(-104.99, 39.74)).toEqual(["US", "America/Denver", 20, false]); // Denver : pas de règle connue
  expect(at(-73.57, 45.5)).toEqual(["CA", "America/Toronto", 49, true]);
  expect(at(114.17, 22.3)).toEqual(["HK", "Asia/Hong_Kong", 30, true]);
  expect(at(55.45, -20.88)).toEqual(["RE", "Indian/Reunion", 74, true]); // La Réunion suit la règle française
  expect(at(-40, 30)).toBe(null); // Atlantique
  for (const bad of [[NaN, 1], ["2", 48], [200, 0]]) expect(placeAt(bad[0], bad[1])).toBe(null);
});

test("limite de personnes appliquée à la création", async () => {
  const { call } = await person();
  const nyc = { lng: -73.968, lat: 40.782 };
  expect((await call("POST", "/flames", flame({ ...nyc, places: 20 }))).status).toBe(400);
  const { status, data } = await call("POST", "/flames", flame({ ...nyc, places: 19 }));
  expect(status).toBe(201);
  expect((await call("GET", `/flames/${data.id}`)).data).toMatchObject({ country: "US", tz: "America/New_York" });
  expect((await call("PUT", `/flames/${data.id}`, flame({ places: 73 }))).status).toBe(200); // déplacée à Paris
  expect((await call("GET", `/flames/${data.id}`)).data.tz).toBe("Europe/Paris");
  expect((await call("POST", "/flames", flame({ places: 74 }))).status).toBe(400);
});

test("flammes de la zone visible, y compris à travers le Pacifique", async () => {
  const { call } = await person();
  const { id } = (await call("POST", "/flames", flame({ lng: 178.44, lat: -18.14 }))).data; // Fidji
  const has = async (q: string) => (await call("GET", `/flames${q}`)).data.some((f: any) => f.id === id);
  expect(await has("")).toBe(true);
  expect(await has("?w=170&s=-30&e=-170&n=0")).toBe(true);
  expect(await has("?w=-10&s=-30&e=10&n=60")).toBe(false);
});

test("mes villes", async () => {
  const [a, b] = [await person(), await person()];
  const lyon = { name: "Lyon", country: "FR", lng: 4.847, lat: 45.749 };
  expect((await client()("POST", "/cities", lyon)).status).toBe(401);
  expect((await a.call("POST", "/cities", lyon)).status).toBe(201);
  expect((await a.call("POST", "/cities", lyon)).status).toBe(409);
  expect((await a.call("POST", "/cities", { ...lyon, lng: "x" })).status).toBe(400);
  expect((await a.call("GET", "/cities")).data).toEqual([lyon]);
  expect((await b.call("GET", "/cities")).data).toEqual([]);
  await a.call("POST", "/cities/remove", lyon);
  expect((await a.call("GET", "/cities")).data).toEqual([]);
});

test("comptes : pseudo unique, connexion, déconnexion", async () => {
  const a = await person();
  const c = client();
  expect((await c("POST", "/signup", { name: a.name.toUpperCase(), password: "motdepasse" })).status).toBe(409);
  expect((await c("POST", "/login", { name: a.name, password: "mauvais-mdp" })).status).toBe(401);
  expect((await c("POST", "/login", { name: "inconnu", password: "motdepasse" })).status).toBe(401);
  expect((await c("POST", "/login", { name: a.name, password: "motdepasse" })).data.id).toBe(a.id);
  expect((await c("GET", "/me")).data.name).toBe(a.name);
  await c("POST", "/logout", {});
  expect((await c("GET", "/me")).data).toBe(null);
});

test("création : connexion et champs vérifiés", async () => {
  expect((await client()("POST", "/flames", flame())).status).toBe(401);
  const { call } = await person();
  for (const bad of [
    { lng: -40, lat: 30 }, { places: 0 }, { places: 1.5 }, { places: "3" }, { title: " " }, { description: "" },
    { category: "toString" }, { starts_at: 1, ends_at: 2 }, { ends_at: Date.now() + 100_000_000 },
  ]) expect((await call("POST", "/flames", flame(bad))).status, JSON.stringify(bad)).toBe(400);
  for (let i = 0; i < 3; i++) expect((await call("POST", "/flames", slot(i))).status).toBe(201);
  expect((await call("POST", "/flames", slot(3))).data.error).toMatch("déjà 3 flammes");
});

test("rejoindre : demande, infos réservées, places limitées", async () => {
  const [host, a, b] = [await person(), await person(), await person()];
  const { id } = (await host.call("POST", "/flames", flame())).data;
  const url = `/flames/${id}`;

  expect((await host.call("POST", `${url}/join`, {})).status).toBe(409);
  expect((await a.call("POST", `${url}/join`, { message: "Salut" })).status).toBe(201);
  expect((await a.call("POST", `${url}/join`, {})).status).toBe(409);
  expect((await b.call("POST", `${url}/join`, {})).status).toBe(201);

  const before = (await a.call("GET", url)).data;
  expect(before).toMatchObject({ my_status: "pending", private_info: null, requests: null, pending: 0 });
  const list = (await client()("GET", "/flames")).data;
  expect(JSON.stringify(list)).not.toContain("code 1234");

  // personne d'autre que l'organisateur ne peut répondre
  expect((await a.call("PUT", `${url}/requests/${a.id}`, { status: "accepted" })).status).toBe(403);
  expect((await a.call("DELETE", url)).status).toBe(403);
  expect((await host.call("GET", url)).data).toMatchObject({ pending: 2, requests: [{ message: "Salut" }, {}] });

  // une seule place, deux acceptations simultanées
  const both = await Promise.all([a, b].map((p) => host.call("PUT", `${url}/requests/${p.id}`, { status: "accepted" })));
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  const [won, lost] = both[0].status === 200 ? [a, b] : [b, a];
  const inside = (await won.call("GET", url)).data;
  expect(inside).toMatchObject({ private_info: "code 1234", participants: [won.name], requests: null });

  // après un refus, pas de nouvelle demande
  await host.call("PUT", `${url}/requests/${lost.id}`, { status: "refused" });
  await lost.call("DELETE", `${url}/join`);
  expect((await lost.call("POST", `${url}/join`, {})).status).toBe(409);

  // annuler libère la place
  await won.call("DELETE", `${url}/join`);
  expect((await host.call("GET", url)).data.taken).toBe(0);
  expect((await won.call("GET", url)).data.private_info).toBe(null);
});

test("modifier et éteindre", async () => {
  const [host, a, b] = [await person(), await person(), await person()];
  const { id } = (await host.call("POST", "/flames", flame({ places: 2 }))).data;
  for (const p of [a, b]) {
    await p.call("POST", `/flames/${id}/join`, {});
    await host.call("PUT", `/flames/${id}/requests/${p.id}`, { status: "accepted" });
  }
  expect((await host.call("PUT", `/flames/${id}`, flame({ places: 1 }))).status).toBe(409);
  expect((await a.call("PUT", `/flames/${id}`, flame({ places: 9 }))).status).toBe(403);
  expect((await host.call("PUT", `/flames/${id}`, flame({ places: 3, title: "Nouveau titre" }))).status).toBe(200);
  expect((await a.call("GET", "/mine")).data[0].title).toBe("Nouveau titre");
  expect((await host.call("DELETE", `/flames/${id}`)).status).toBe(200);
  expect((await a.call("GET", `/flames/${id}`)).status).toBe(404);
  expect((await a.call("GET", "/mine")).data).toEqual([]);
});

test("refuse les envois qui ne sont pas du JSON", async () => {
  const r = await app.request("/api/logout", { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" }, env);
  expect(r.status).toBe(415);
});

test("mot de passe oublié : code à usage unique", async () => {
  const a = await person();
  const c = client();
  const go = (over = {}) => c("POST", "/recover", { name: a.name, code: a.code, password: "nouveau-mdp", ...over });
  expect((await go({ code: "AAAAA-AAAAA-AAAAA-AAAAA" })).status).toBe(401);
  expect((await go({ password: "court" })).status).toBe(400);
  const ok = await go({ code: a.code.toLowerCase().replaceAll("-", " ") });
  expect(ok.status).toBe(200);
  expect(ok.data.code).not.toBe(a.code);
  expect((await go()).status).toBe(401); // déjà utilisé
  expect((await a.call("GET", "/me")).data).toBe(null); // anciennes sessions fermées
  expect((await c("POST", "/login", { name: a.name, password: "motdepasse" })).status).toBe(401);
  expect((await c("POST", "/login", { name: a.name, password: "nouveau-mdp" })).status).toBe(200);
});

test("bloquer cache dans les deux sens et efface les demandes", async () => {
  const [host, a] = [await person(), await person()];
  const { id } = (await host.call("POST", "/flames", flame())).data;
  await a.call("POST", `/flames/${id}/join`, {});
  await host.call("POST", "/blocks", { name: a.name });
  expect((await host.call("GET", "/blocks")).data).toEqual([a.name]);
  expect((await host.call("GET", `/flames/${id}`)).data.requests).toEqual([]);
  expect((await a.call("GET", `/flames/${id}`)).status).toBe(404);
  expect((await a.call("POST", `/flames/${id}/join`, {})).status).toBe(404);
  const theirs = (await a.call("POST", "/flames", flame())).data.id;
  expect((await host.call("GET", "/flames")).data.some((f: any) => f.id === theirs)).toBe(false);
  await host.call("DELETE", `/blocks/${a.name}`);
  expect((await a.call("GET", `/flames/${id}`)).status).toBe(200);
});

test("signalements : masquage à 3, puis modération", async () => {
  const [host, a, b, d, mod] = [await person(), await person(), await person(), await person(), await person()];
  const { id } = (await host.call("POST", "/flames", flame())).data;
  const report = (p: typeof a) => p.call("POST", "/reports", { flame_id: id, reason: "Arnaque" });
  expect((await report(host)).status).toBe(400);
  expect((await report(a)).status).toBe(201);
  expect((await report(a)).status).toBe(409);
  await report(b);
  expect((await d.call("GET", `/flames/${id}`)).status).toBe(200);
  await report(d);
  expect((await d.call("GET", `/flames/${id}`)).status).toBe(404);
  expect((await host.call("GET", `/flames/${id}`)).status).toBe(200);

  expect((await a.call("GET", "/admin/reports")).status).toBe(403);
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").bind(mod.id).run();
  const list = (await mod.call("GET", "/admin/reports")).data;
  expect(list).toHaveLength(3);
  expect((await a.call("POST", `/admin/reports/${list[0].id}`, { action: "ban" })).status).toBe(403);
  await mod.call("POST", `/admin/reports/${list[0].id}`, { action: "ignore" });
  expect((await mod.call("GET", "/admin/reports")).data).toEqual([]);
  expect((await d.call("GET", `/flames/${id}`)).status).toBe(200);

  await a.call("POST", "/reports", { name: host.name, reason: "Insultes" });
  const [r] = (await mod.call("GET", "/admin/reports")).data;
  await mod.call("POST", `/admin/reports/${r.id}`, { action: "ban" });
  expect((await d.call("GET", `/flames/${id}`)).status).toBe(404);
  expect((await host.call("GET", "/me")).data).toBe(null);
  expect((await host.call("POST", "/login", { name: host.name, password: "motdepasse" })).status).toBe(403);
});

test("notifications : liste et envoi signé", async () => {
  const [host, a] = [await person(), await person()];
  const { id } = (await host.call("POST", "/flames", flame())).data;
  for (const endpoint of ["https://evil.example/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x"])
    expect((await host.call("POST", "/push", { endpoint })).status).toBe(400);
  const endpoint = "https://fcm.googleapis.com/fcm/send/abc";
  expect((await host.call("POST", "/push", { endpoint })).status).toBe(200);
  const key = (await host.call("GET", "/push/key")).data;

  const sent = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 410 }));
  await a.call("POST", `/flames/${id}/join`, {});
  expect(sent).toHaveBeenCalledTimes(1);
  const [url, init] = sent.mock.calls[0] as [string, any];
  sent.mockRestore();
  expect(url).toBe(endpoint);
  const [, jwt, k] = init.headers.Authorization.match(/^vapid t=(.+), k=(.+)$/);
  expect(k).toBe(key);
  const [h, p, s] = jwt.split(".");
  const pub = await crypto.subtle.importKey("raw", Buffer.from(key, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, Buffer.from(s, "base64url"), Buffer.from(`${h}.${p}`))).toBe(true);
  expect(JSON.parse(Buffer.from(p, "base64url").toString()).aud).toBe("https://fcm.googleapis.com");
  expect(await env.DB.prepare("SELECT 1 FROM push_subs WHERE endpoint = ?").bind(endpoint).first()).toBe(null); // 410 : oublié

  expect((await host.call("GET", "/notifications")).data).toMatchObject([{ kind: "request", flame_id: id, seen: false }]);
  await host.call("POST", "/notifications/seen", {});
  expect((await host.call("GET", "/notifications")).data[0].seen).toBe(true);
  await host.call("PUT", `/flames/${id}/requests/${a.id}`, { status: "accepted" });
  await host.call("PUT", `/flames/${id}`, flame({ places: 2, lat: 48.881 }));
  await host.call("DELETE", `/flames/${id}`);
  const texts = (await a.call("GET", "/notifications")).data.map((x: any) => x.text).join("|");
  for (const w of ["tu participes", "a changé", "annulé"]) expect(texts).toContain(w);
});

test("anti-inondation : nouveau compte, horaires, nombre par jour", async () => {
  const a = await person();
  await env.DB.prepare("UPDATE users SET created_at = ? WHERE id = ?").bind(Date.now(), a.id).run();
  const first = (await a.call("POST", "/flames", slot(0))).data.id;
  expect((await a.call("POST", "/flames", slot(1))).data.error).toMatch("nouveau compte");
  await env.DB.prepare("UPDATE users SET created_at = 0 WHERE id = ?").bind(a.id).run();
  expect((await a.call("POST", "/flames", slot(0, { lng: 4.85, lat: 45.75 }))).data.error).toMatch("à cette heure-là");
  const second = (await a.call("POST", "/flames", slot(1))).data.id;
  expect((await a.call("PUT", `/flames/${second}`, slot(0))).status).toBe(409);
  expect((await a.call("PUT", `/flames/${second}`, slot(1, { title: "Autre titre" }))).status).toBe(200);
  // Éteindre et rallumer en boucle : 5 créations par jour, pas plus.
  for (const id of [first, second]) await a.call("DELETE", `/flames/${id}`);
  for (let i = 0; i < 3; i++) await a.call("DELETE", `/flames/${(await a.call("POST", "/flames", slot(0))).data.id}`);
  expect((await a.call("POST", "/flames", slot(0))).status).toBe(429);
  await env.DB.prepare("UPDATE traces SET at = at - 86400001").run();
  expect((await a.call("POST", "/flames", slot(0))).status).toBe(201);
});

test("anti-inondation : envois simultanés et réseau", async () => {
  const a = await person();
  const many = await Promise.all([0, 1, 2, 3, 4].map((i) => a.call("POST", "/flames", slot(i))));
  expect(many.filter((r) => r.status === 201).length).toBe(3);
  const signup = (ip: string, name: string) => app.request("/api/signup", { method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": ip }, body: JSON.stringify({ name, password: "motdepasse" }) }, env);
  // Même bloc IPv6 : même réseau.
  for (let i = 0; i < 20; i++) expect((await signup(`2001:db8:1:2::${i + 1}`, `robot_${i}`)).status).toBe(200);
  expect((await signup("2001:db8:1:2:3:4:5:6", "robot_x")).status).toBe(429);
  expect((await signup("2001:db8:1:3::1", "robot_y")).status).toBe(200);
  expect(JSON.stringify((await env.DB.prepare("SELECT * FROM traces").all()).results)).not.toContain("2001:db8");
});

test("traduction : gardée, refaite si le texte change, sans danger si le service tombe", async () => {
  const [a, b] = [await person(), await person()];
  let calls = 0, source = "fr";
  const run = async (_: string, o: any) => { calls++; const x = JSON.parse(o.messages[1].content); const l = o.messages[0].content.match(/both into (\w+)/)[1];
    return { choices: [{ message: { content: "```json\n" + JSON.stringify({ source, title: `${l} ${x.title}`, description: `${l} ${x.description}` }) + "\n```" } }] }; };
  const as = (lang: string, method: string, path: string) => app.request("/api" + path, { method, headers: { "x-lang": lang, "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined }, env);
  env.AI = { run };
  const { id } = (await a.call("POST", "/flames", slot(0))).data;
  await vi.waitFor(async () => expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM translations WHERE flame_id = ?").bind(id).first()).n).toBe(1));
  const get = async (lang: string) => (await as(lang, "GET", `/flames/${id}`)).json() as any;
  expect((await get("de")).translation).toMatchObject({ lang: "en", title: "English Course aux Buttes" }); // en attendant l'allemand
  expect((await get("fr")).translation).toBe(null);
  expect(((await (await as("de", "POST", `/flames/${id}/translate`)).json()) as any).translation.description).toBe("German 8 km");
  await as("de", "POST", `/flames/${id}/translate`);
  expect(calls).toBe(2); // une seule fois par langue
  expect((await get("de")).translated).toBe("German Course aux Buttes");
  expect((await a.call("GET", `/flames/${id}`)).data.translation).toBe(null); // l'organisateur voit son texte
  expect((await get("de")).private_info).toBe(null);
  await a.call("PUT", `/flames/${id}`, slot(0, { title: "Nouveau titre" }));
  await vi.waitFor(async () => expect((await get("de")).translated).toBe("English Nouveau titre"));
  env.AI = { run: async () => { throw new Error("quota"); } };
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await (await as("es", "POST", `/flames/${id}/translate`)).json()).toMatchObject({ failed: true });
  expect((await b.call("GET", `/flames/${id}`)).data.title).toBe("Nouveau titre");
  vi.restoreAllMocks(); delete env.AI;
});
