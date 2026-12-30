import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import { getPlatformProxy } from "wrangler";
import { inParis } from "../shared/model.ts";
import app from "../src/worker/index.ts";

let proxy: Awaited<ReturnType<typeof getPlatformProxy<any>>>;
let env: any;

beforeAll(async () => {
  proxy = await getPlatformProxy<any>({ persist: false });
  env = { DB: proxy.env.DB };
  const sql = readFileSync("migrations/0001_init.sql", "utf8").replace(/--.*$/gm, "");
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
  return { call, id: data.id as string, name: data.name as string };
}
const flame = (over = {}) => ({
  title: "Course aux Buttes", category: "sport", description: "8 km", private_info: "code 1234",
  lng: 2.3828, lat: 48.88, starts_at: Date.now() + 3_600_000, ends_at: Date.now() + 7_200_000, places: 1, ...over,
});

test("contour de Paris", () => {
  expect(inParis(2.3522, 48.8566)).toBe(true);
  expect(inParis(2.25, 48.865)).toBe(true); // bois de Boulogne
  expect(inParis(2.2369, 48.8924)).toBe(false); // La Défense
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
    { lng: 2.2369, lat: 48.8924 }, { places: 0 }, { places: 1.5 }, { places: "3" }, { title: " " }, { description: "" },
    { category: "toString" }, { starts_at: 1, ends_at: 2 }, { ends_at: Date.now() + 100_000_000 },
  ]) expect((await call("POST", "/flames", flame(bad))).status, JSON.stringify(bad)).toBe(400);
  for (let i = 0; i < 5; i++) expect((await call("POST", "/flames", flame())).status).toBe(201);
  expect((await call("POST", "/flames", flame())).status).toBe(409);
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
