import type { D1Database } from "@cloudflare/workers-types";

// Web Push sans contenu : le message ne fait que réveiller le navigateur, qui vient lire
// /api/notifications avec sa session. Rien de personnel ne passe par Google, Apple ou Mozilla.

const b64 = (b: ArrayBuffer | Uint8Array | string) =>
  btoa(typeof b === "string" ? b : String.fromCharCode(...new Uint8Array(b as ArrayBuffer)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

type Keys = { publicKey: string; jwk: JsonWebKey };
const ALGO = { name: "ECDSA", namedCurve: "P-256" };

/** Clés du serveur, créées au premier besoin. En changer couperait tous les abonnements. */
export async function vapid(db: D1Database): Promise<Keys> {
  const read = () => db.prepare("SELECT value FROM settings WHERE key = 'vapid'").first<string>("value");
  const saved = await read();
  if (saved) return JSON.parse(saved);
  const pair = (await crypto.subtle.generateKey(ALGO, true, ["sign", "verify"])) as CryptoKeyPair;
  const keys = {
    publicKey: b64((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer),
    jwk: await crypto.subtle.exportKey("jwk", pair.privateKey),
  };
  await db.prepare("INSERT OR IGNORE INTO settings VALUES ('vapid', ?)").bind(JSON.stringify(keys)).run();
  return JSON.parse((await read())!); // une autre requête a pu passer avant
}

/** Le serveur appelle cette adresse : on n'accepte que les vrais services de notification. */
export function validEndpoint(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 1000 || !URL.canParse(url)) return false;
  const { protocol, hostname, port, username } = new URL(url);
  return protocol === "https:" && !port && !username && (hostname === "fcm.googleapis.com" ||
    [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"].some((h) => hostname.endsWith(h)));
}

export async function push(db: D1Database, userIds: string[], site: string) {
  const { results } = await db.prepare(
    "SELECT endpoint FROM push_subs WHERE user_id IN (SELECT value FROM json_each(?))",
  ).bind(JSON.stringify(userIds)).all<{ endpoint: string }>();
  if (!results.length) return;
  const { publicKey, jwk } = await vapid(db);
  const key = await crypto.subtle.importKey("jwk", jwk, ALGO, false, ["sign"]);
  await Promise.allSettled(results.map(async ({ endpoint }) => {
    const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: site };
    const unsigned = `${b64('{"typ":"JWT","alg":"ES256"}')}.${b64(JSON.stringify(claims))}`;
    const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
    const r = await fetch(endpoint, {
      method: "POST",
      headers: { TTL: "86400", Urgency: "high", Authorization: `vapid t=${unsigned}.${b64(sig)}, k=${publicKey}` },
    });
    // Abonnement supprimé par l'utilisateur ou expiré.
    if (r.status === 404 || r.status === 410) await db.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(endpoint).run();
    else if (!r.ok) console.error("push", new URL(endpoint).hostname, r.status);
  }));
}
