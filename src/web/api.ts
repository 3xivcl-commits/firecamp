export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T = null>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, data?: unknown): Promise<T> {
  const r = await fetch("/api" + path, {
    method,
    headers: method === "POST" || method === "PUT" ? { "content-type": "application/json" } : undefined,
    body: method === "POST" || method === "PUT" ? JSON.stringify(data ?? {}) : undefined,
  }).catch(() => { throw new ApiError("Pas de connexion. Vérifie ton réseau.", 0); });
  const json = await r.json().catch(() => null);
  if (!r.ok) throw new ApiError(json?.error ?? "Le serveur ne répond pas.", r.status);
  return json as T;
}
