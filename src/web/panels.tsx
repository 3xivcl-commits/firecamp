import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import {
  CATEGORIES, LIMITS,
  type Category, type Flame, type FlameDetail, type FlameInput, type Status, type User,
} from "../../shared/model.ts";
import { ApiError, api } from "./api.ts";
import { dayLabel, fromInput, hour, toInput, when } from "./time.ts";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const left = (f: Flame) =>
  f.taken >= f.places ? "Complet" : plural(f.places - f.taken, "place libre", "places libres");

/** Lance une action en bloquant les doubles clics et en gardant le message d'erreur. */
function useAction(expired?: (e: unknown) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try { await fn(); } catch (e) { setError((e as Error).message); expired?.(e); }
    setBusy(false);
  };
  return { busy, run, setError, error: error && <p class="error" role="alert">{error}</p> };
}

/* ---------- Listes ---------- */

function Row({ f, open, note }: { f: Flame; open(id: string): void; note?: string }) {
  return (
    <li>
      <button class="row" onClick={() => open(f.id)}>
        <time>{hour(f.starts_at)}</time>
        <span><strong>{f.title}</strong><small>{CATEGORIES[f.category]}, {note ?? left(f).toLowerCase()}</small></span>
      </button>
    </li>
  );
}

function Days({ flames, open, note }: { flames: Flame[]; open(id: string): void; note?(f: Flame): string }) {
  const days = new Map<string, Flame[]>();
  for (const f of flames) {
    const k = dayLabel(f.starts_at);
    days.set(k, [...(days.get(k) ?? []), f]);
  }
  return <>{[...days].map(([d, fs]) => (
    <section key={d}><h3>{d}</h3><ul>{fs.map((f) => <Row key={f.id} f={f} open={open} note={note?.(f)} />)}</ul></section>
  ))}</>;
}

export function FlameList(p: { title: string; flames: Flame[]; open(id: string): void; empty: string }) {
  return <><h2>{p.title}</h2>{p.flames.length ? <Days flames={p.flames} open={p.open} /> : <p>{p.empty}</p>}</>;
}

const STATUS: Record<Status, string> = {
  pending: "demande envoyée", accepted: "tu y vas", refused: "demande refusée",
};

export function Mine(p: { user: User; flames: Flame[]; open(id: string): void; logout(): void }) {
  // Rechargé à chaque rafraîchissement : la carte est plafonnée à 500 flammes, pas cette liste.
  const [mine, setMine] = useState<Flame[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<Flame[]>("GET", "/mine").then((m) => { setMine(m); setError(""); }, (e) => setError(e.message)); }, [p.flames]);
  const hosted = mine?.filter((f) => f.is_host) ?? [];
  const joined = mine?.filter((f) => !f.is_host) ?? [];
  return (
    <>
      <h2>Mes flammes</h2>
      {error && <p class="error" role="alert">{error}</p>}
      {mine && <>
        <h4>J'organise</h4>
        {hosted.length ? <Days flames={hosted} open={p.open}
          note={(f) => f.pending ? plural(f.pending, "demande à traiter", "demandes à traiter") : `${f.taken} sur ${f.places} places prises`} />
          : <p>Tu n'as pas encore posé de flamme.</p>}
        <h4>Je participe</h4>
        {joined.length ? <Days flames={joined} open={p.open} note={(f) => STATUS[f.my_status!]} />
          : <p>Choisis une flamme sur la carte et demande à la rejoindre.</p>}
      </>}
      <p class="account">Connecté avec le pseudo <strong>{p.user.name}</strong>. <button class="link" onClick={p.logout}>Se déconnecter</button></p>
    </>
  );
}

/* ---------- Connexion ---------- */

export function Auth({ done }: { done(u: User): void }) {
  const [signup, setSignup] = useState(true);
  const { busy, run, error, setError } = useAction();
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.currentTarget));
      run(async () => done(await api<User>("POST", signup ? "/signup" : "/login", d)));
    }}>
      <h2>{signup ? "Créer un compte" : "Se connecter"}</h2>
      <p>Il faut un compte pour poser une flamme ou en rejoindre une.</p>
      <Field label="Pseudo" id="name" hint={signup ? "Visible par tout le monde." : undefined}>
        <input id="name" name="name" required minLength={3} maxLength={20} autocomplete="username" autocapitalize="none" />
      </Field>
      <Field label="Mot de passe" id="password" hint={signup ? "8 caractères minimum. Note-le bien : on ne peut pas encore le réinitialiser." : undefined}>
        <input id="password" name="password" type="password" required minLength={signup ? 8 : 1} maxLength={200}
          autocomplete={signup ? "new-password" : "current-password"} />
      </Field>
      {error}
      <button class="primary" disabled={busy}>{signup ? "Créer mon compte" : "Me connecter"}</button>
      <button type="button" class="link" onClick={() => { setSignup(!signup); setError(""); }}>
        {signup ? "J'ai déjà un compte" : "Je n'ai pas de compte"}
      </button>
    </form>
  );
}

function Field(p: { label: string; id: string; hint?: string; children: ComponentChildren }) {
  return <div class="field"><label for={p.id}>{p.label}</label>{p.children}{p.hint && <small>{p.hint}</small>}</div>;
}

/* ---------- Une flamme ---------- */

type DetailProps = {
  id: string; version: unknown; user: User | null;
  login(): void; edit(f: FlameDetail): void; gone(): void; changed(): Promise<void>;
  expired(e: unknown): void; toast(m: string): void;
};

export function Detail(p: DetailProps) {
  const [f, setF] = useState<FlameDetail | null>(null);
  const [missing, setMissing] = useState("");
  const [asking, setAsking] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const { busy, run, error } = useAction(p.expired);
  const url = `/flames/${p.id}`;

  useEffect(() => {
    let live = true;
    api<FlameDetail>("GET", url).then(
      (d) => { if (live) { setF(d); setMissing(""); } },
      (e) => { if (live && (e as ApiError).status !== 0) setMissing(e.message); },
    );
    return () => { live = false; };
  }, [p.version]);

  if (missing) return <><h2>Plus de feu ici</h2><p>{missing}</p></>;
  if (!f) return <p>Chargement…</p>;

  const act = (method: "POST" | "PUT" | "DELETE", path: string, data?: unknown) =>
    run(async () => { await api(method, url + path, data); await p.changed(); setAsking(false); setConfirm(false); });
  const full = f.taken >= f.places;
  const over = f.ends_at <= Date.now();
  const share = async () => {
    const link = `${location.origin}/#flamme=${f.id}`;
    try {
      if (navigator.share) await navigator.share({ title: f.title, url: link });
      else { await navigator.clipboard.writeText(link); p.toast("Lien copié."); }
    } catch (e) { if ((e as Error).name !== "AbortError") p.toast("Impossible de copier le lien."); }
  };

  return (
    <>
      <h2>{f.title}</h2>
      <p class="when">{when(f)}</p>
      <p class="by">{CATEGORIES[f.category]}, proposé par {f.is_host ? "toi" : <strong>{f.host}</strong>}</p>
      <div class="gauge" role="img" aria-label={`${f.taken} sur ${f.places} places prises`}>
        <i style={{ width: `${(f.taken / f.places) * 100}%` }} />
      </div>
      <p class="count"><strong>{left(f)}</strong> <span>Places prises : {f.taken} sur {f.places}</span></p>
      <p class="text">{f.description}</p>

      {f.private_info && <div class="private"><h3>Réservé aux participants</h3><p class="text">{f.private_info}</p></div>}
      {!f.is_host && f.participants && <><h3>Qui vient</h3><p>{f.participants.join(", ")}</p></>}

      {f.requests && (
        <section>
          <h3>Demandes</h3>
          {f.requests.length === 0 && <p>Personne pour l'instant. Partage ta flamme pour attirer du monde.</p>}
          <ul class="requests">
            {f.requests.map((r) => (
              <li key={r.user_id}>
                <p><strong>{r.name}</strong> <small>{{ pending: "attend ta réponse", accepted: "participe", refused: "refusé" }[r.status]}</small></p>
                {r.message && <p class="text">{r.message}</p>}
                {!over && <div class="actions">
                  {r.status !== "accepted" && <button class="yes" disabled={busy || full} onClick={() => act("PUT", `/requests/${r.user_id}`, { status: "accepted" })}>Accepter</button>}
                  {r.status !== "refused" && <button disabled={busy} onClick={() => act("PUT", `/requests/${r.user_id}`, { status: "refused" })}>{r.status === "accepted" ? "Retirer" : "Refuser"}</button>}
                </div>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {error}

      {over ? <p class="status">Cette flamme s'est éteinte.</p>
        : f.is_host ? (confirm ? (
          <div class="confirm">
            <p>Éteindre cette flamme ? Elle disparaît de la carte, avec toutes ses demandes.</p>
            <div class="actions">
              <button class="danger" disabled={busy} onClick={() => run(async () => { await api("DELETE", url); p.gone(); })}>Éteindre</button>
              <button onClick={() => setConfirm(false)}>Garder</button>
            </div>
          </div>
        ) : <div class="actions"><button onClick={() => p.edit(f)}>Modifier</button><button onClick={() => setConfirm(true)}>Éteindre</button></div>)
        : f.my_status === "refused" ? <p class="status">Ta demande n'a pas été retenue cette fois.</p>
        : f.my_status ? <>
            <p class="status">{f.my_status === "accepted" ? "Tu y vas !" : `Demande envoyée. ${f.host} doit encore l'accepter.`}</p>
            <button class="link" disabled={busy} onClick={() => act("DELETE", "/join")}>{f.my_status === "accepted" ? "Je ne peux plus venir" : "Annuler ma demande"}</button>
          </>
        : full ? <p class="status">Toutes les places sont prises.</p>
        : asking ? (
          <form onSubmit={(e) => { e.preventDefault(); act("POST", "/join", { message: new FormData(e.currentTarget).get("message") }); }}>
            <Field label={`Un mot pour ${f.host} (facultatif)`} id="message">
              <textarea id="message" name="message" rows={3} maxLength={LIMITS.message} />
            </Field>
            <button class="primary" disabled={busy}>Envoyer ma demande</button>
          </form>
        ) : <button class="primary" onClick={() => (p.user ? setAsking(true) : p.login())}>Demander à rejoindre</button>}

      {!over && <button class="link" onClick={share}>Partager cette flamme</button>}
    </>
  );
}

/* ---------- Création et modification ---------- */

export type Draft = { lng: number; lat: number } & Partial<FlameDetail>;

const DURATIONS = [1, 1.5, 2, 3, 4, 6, 8, 12, 24];
const HOUR = 3_600_000;

export function FlameForm(p: { draft: Draft; cancel(): void; saved(id: string): Promise<void>; expired(e: unknown): void }) {
  const d = p.draft;
  const { busy, run, error } = useAction(p.expired);
  // Valeurs de départ figées : déplacer la flamme ne doit rien effacer.
  const [start] = useState(() => toInput(d.starts_at ?? Math.ceil((Date.now() + HOUR) / HOUR) * HOUR));
  const [min] = useState(() => toInput(Date.now()));
  const duration = d.starts_at ? (d.ends_at! - d.starts_at) / HOUR : 2;

  const submit = (form: HTMLFormElement) => run(async () => {
    const v = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const starts_at = fromInput(v.start);
    const input: FlameInput = {
      title: v.title, category: v.category as Category, description: v.description, private_info: v.private_info,
      lng: d.lng, lat: d.lat, starts_at, ends_at: starts_at + Number(v.duration) * HOUR, places: Number(v.places),
    };
    const { id } = await api<{ id: string }>(d.id ? "PUT" : "POST", d.id ? `/flames/${d.id}` : "/flames", input);
    await p.saved(id);
  });

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(e.currentTarget); }}>
      <h2>{d.id ? "Modifier ta flamme" : "Ta nouvelle flamme"}</h2>
      <p>Fais glisser la flamme sur la carte pour ajuster le lieu.</p>
      <Field label="Titre" id="title">
        <input id="title" name="title" required minLength={3} maxLength={LIMITS.title} defaultValue={d.title} placeholder="Footing au canal" />
      </Field>
      <Field label="Catégorie" id="category">
        <select id="category" name="category" defaultValue={d.category ?? "sport"}>
          {Object.entries(CATEGORIES).map(([k, v]) => <option value={k} selected={k === (d.category ?? "sport")}>{v}</option>)}
        </select>
      </Field>
      <Field label="Description" id="description">
        <textarea id="description" name="description" required rows={4} maxLength={LIMITS.description} defaultValue={d.description}
          placeholder="Ce qu'on fait, le niveau, ce qu'il faut apporter" />
      </Field>
      <Field label="Début" id="start" hint="Heure de Paris.">
        <input id="start" name="start" type="datetime-local" required min={d.id ? undefined : min} defaultValue={start} />
      </Field>
      <div class="pair">
        <Field label="Durée" id="duration">
          <select id="duration" name="duration">
            {[...new Set([...DURATIONS, duration])].sort((a, b) => a - b).map((h) => (
              <option value={h} selected={h === duration}>{Math.floor(h)} h{h % 1 ? ` ${Math.round((h % 1) * 60)}` : ""}</option>
            ))}
          </select>
        </Field>
        <Field label="Places, sans toi" id="places">
          <input id="places" name="places" type="number" inputMode="numeric" required min={Math.max(1, d.taken ?? 1)} max={LIMITS.places} defaultValue={String(d.places ?? 6)} />
        </Field>
      </div>
      <Field label="Infos réservées aux participants (facultatif)" id="private_info" hint="Visible seulement par les personnes que tu acceptes.">
        <textarea id="private_info" name="private_info" rows={2} maxLength={LIMITS.privateInfo} defaultValue={d.private_info ?? ""}
          placeholder="Point de rendez-vous précis, lien du groupe" />
      </Field>
      {error}
      <button class="primary" disabled={busy}>{d.id ? "Enregistrer" : "Allumer la flamme"}</button>
      <button type="button" class="link" onClick={p.cancel}>Annuler</button>
    </form>
  );
}
