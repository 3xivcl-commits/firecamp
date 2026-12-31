import { fromServer, lang, t } from "./i18n.ts";

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T = null>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, data?: unknown): Promise<T> {
  const r = await fetch("/api" + path, {
    method,
    headers: { "x-lang": lang, ...((method === "POST" || method === "PUT") && { "content-type": "application/json" }) },
    body: method === "POST" || method === "PUT" ? JSON.stringify(data ?? {}) : undefined,
  }).catch(() => { throw new ApiError(t("Pas de connexion. Vérifie ton réseau."), 0); });
  const json = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(json?.error ? fromServer(json.error, t("Quelque chose n'a pas marché. Réessaie.")) : t("Le serveur ne répond pas."), r.status);
  return json as T;
}
