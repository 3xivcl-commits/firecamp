const hex = (b: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(b as ArrayBuffer)].map((x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));

// 100 000 est le maximum accepté par Cloudflare Workers.
const ITERATIONS = 100_000;

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256),
  );
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${hex(salt)}:${hex(await derive(password, salt))}`;
}

/** Fait le même travail quand le compte n'existe pas, pour ne pas révéler quels pseudos sont pris. */
export async function checkPassword(password: string, stored: string | undefined) {
  const [salt, expected] = (stored ?? "").split(":");
  const got = await derive(password, unhex(salt || "00".repeat(16)));
  const want = unhex(expected ?? "");
  if (want.length !== got.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

export const newToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const hashToken = async (t: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)));

/** 20 caractères sans 0/O ni 1/I/L : 97 bits, un simple hachage suffit donc pour le stocker. */
export function newRecoveryCode() {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const out: string[] = [];
  while (out.length < 20) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && out.length < 20) out.push(abc[b % 31]);
  return out.join("").replace(/.{5}(?=.)/g, "$&-");
}
export const hashRecovery = (code: string) => hashToken(code.toUpperCase().replace(/[^A-Z0-9]/g, ""));
