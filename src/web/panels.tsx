import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import {
  CATEGORIES, LIMITS,
  type Category, type City, type Flame, type FlameDetail, type FlameInput, type Notice, type Place, type Report, type Status, type Translation, type User,
} from "../../shared/model.ts";
import { ApiError, api } from "./api.ts";
import { enablePush, disablePush, pushState, type PushState } from "./push.ts";
import { fromServer, lang, t, tx } from "./i18n.ts";
import { countryName, fullName, loadSearch, type Hit } from "./search.ts";
import { dayLabel, elsewhere, fromInput, hour, toInput, when } from "./time.ts";

const left = (f: Flame) => (f.taken >= f.places ? t("complet") : t("places libres : {n}", { n: f.places - f.taken }));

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
      <button class={`row tint ${f.category}`} onClick={() => open(f.id)}>
        <time>{hour(f.starts_at, f.tz)}</time>
        <span><strong>{f.translated ?? f.title}</strong><small>{t(CATEGORIES[f.category])}, {note ?? left(f)}</small></span>
      </button>
    </li>
  );
}

function Days({ flames, open, note }: { flames: Flame[]; open(id: string): void; note?(f: Flame): string }) {
  const days = new Map<string, Flame[]>();
  for (const f of flames) {
    const k = dayLabel(f.starts_at, f.tz);
    days.set(k, [...(days.get(k) ?? []), f]);
  }
  return <>{[...days].map(([d, fs]) => (
    <section key={d}><h3>{d}</h3><ul>{fs.map((f) => <Row key={f.id} f={f} open={open} note={note?.(f)} />)}</ul></section>
  ))}</>;
}

export function FlameList(p: { title: string; flames: Flame[]; open(id: string): void; empty: string; children: ComponentChildren }) {
  return <><h2>{p.title}</h2>{p.children}{p.flames.length ? <Days flames={p.flames} open={p.open} /> : <p>{p.empty}</p>}</>;
}

const STATUS: Record<Status, string> = {
  pending: "demande envoyée", accepted: "tu y vas", refused: "demande refusée",
};

export function Mine(p: { user: User; mine: Flame[] | null; notices: Notice[]; open(id: string): void; logout(): void; moderate(): void }) {
  const { mine } = p;
  const hosted = mine?.filter((f) => f.is_host) ?? [];
  const joined = mine?.filter((f) => !f.is_host) ?? [];
  return (
    <>
      <h2>{t("Mes flammes")}</h2>
      {p.user.is_admin && <button class="link" onClick={p.moderate}>{t("Voir les signalements")}</button>}
      {p.notices.length > 0 && <>
        <h4>{t("Nouveautés")}</h4>
        <ul class="news">{p.notices.slice(0, 8).map((n) => (
          <li key={n.id}><button class="row" onClick={() => p.open(n.flame_id)}>
            <span>{n.seen ? fromServer(n.text) : <strong>{fromServer(n.text)}</strong>}<small>{dayLabel(n.created_at)}, {hour(n.created_at)}</small></span>
          </button></li>
        ))}</ul>
      </>}
      <PushSwitch />
      {mine && <>
        <h4>{t("J'organise")}</h4>
        {hosted.length ? <Days flames={hosted} open={p.open}
          note={(f) => f.pending ? t("demandes à traiter : {n}", { n: f.pending }) : t("places prises : {n} sur {total}", { n: f.taken, total: f.places })} />
          : <p>{t("Tu n'as pas encore posé de flamme.")}</p>}
        <h4>{t("Je participe")}</h4>
        {joined.length ? <Days flames={joined} open={p.open} note={(f) => t(STATUS[f.my_status!])} />
          : <p>{t("Choisis une flamme sur la carte et demande à la rejoindre.")}</p>}
      </>}
      <Blocked />
      <p class="account">{tx("Connecté avec le pseudo {name}.", { name: <strong>{p.user.name}</strong> })} <button class="link" onClick={p.logout}>{t("Se déconnecter")}</button></p>
    </>
  );
}

function PushSwitch() {
  const [state, setState] = useState<PushState | null>(null);
  const { busy, run, error } = useAction();
  const look = async () => setState(await pushState());
  useEffect(() => { look(); }, []);
  if (!state || state === "none") return null;
  return (
    <div class="private">
      <h3>{t("Notifications")}</h3>
      {state === "install" && <p>{t("Sur iPhone, ouvre le menu Partager puis « Sur l'écran d'accueil ». Lance Firecamp depuis cette icône pour activer les notifications.")}</p>}
      {state === "denied" && <p>{t("Elles sont bloquées pour ce site. Tu peux les autoriser dans les réglages de ton navigateur.")}</p>}
      {state === "on" && <p>{t("Activées sur cet appareil.")} <button class="link" disabled={busy} onClick={() => run(async () => { await disablePush(); await look(); })}>{t("Désactiver")}</button></p>}
      {state === "off" && <>
        <p>{t("Sois prévenu dès qu'on te répond ou qu'on veut te rejoindre.")}</p>
        <div class="actions"><button class="yes" disabled={busy} onClick={() => run(async () => { await enablePush(); await look(); })}>{t("Activer")}</button></div>
      </>}
      {error}
    </div>
  );
}

function Blocked() {
  const [names, setNames] = useState<string[]>([]);
  const { busy, run, error } = useAction();
  const load = async () => setNames(await api<string[]>("GET", "/blocks"));
  useEffect(() => { load().catch(() => {}); }, []);
  if (!names.length) return null;
  return <><h4>{t("Personnes bloquées")}</h4>{error}<ul>{names.map((n) => (
    <li key={n}>{n} <button class="link" disabled={busy} onClick={() => run(async () => { await api("DELETE", `/blocks/${encodeURIComponent(n)}`); await load(); })}>{t("Débloquer")}</button></li>
  ))}</ul></>;
}

/* ---------- Modération ---------- */

export function Moderation({ changed }: { changed(): void }) {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [sure, setSure] = useState("");
  const { busy, run, error } = useAction();
  const load = async () => setReports(await api<Report[]>("GET", "/admin/reports"));
  useEffect(() => { run(load); }, []);
  const act = (id: string, action: string) => run(async () => { await api("POST", `/admin/reports/${id}`, { action }); setSure(""); await load(); changed(); });
  return <>
    <h2>Signalements</h2>
    {error}
    {reports?.length === 0 && <p>Rien à traiter.</p>}
    <ul class="requests">{reports?.map((r) => (
      <li key={r.id}>
        <p><strong>{r.name}</strong> <small>{r.flame_id ? `pour la flamme « ${r.flame_title} »` : "en tant que personne"}, signalé par {r.reporter}</small></p>
        <p class="text">{r.reason}</p>
        {r.flame_id && <a class="link" href={`#flamme=${r.flame_id}`}>Voir la flamme</a>}
        <div class="actions">
          {sure === r.id ? <>
            <button class="danger" disabled={busy} onClick={() => act(r.id, "ban")}>Suspendre {r.name}</button>
            <button onClick={() => setSure("")}>Annuler</button>
          </> : <>
            <button disabled={busy} onClick={() => act(r.id, "ignore")}>Ignorer</button>
            {r.flame_id && <button disabled={busy} onClick={() => act(r.id, "remove")}>Éteindre</button>}
            <button disabled={busy} onClick={() => setSure(r.id)}>Suspendre</button>
          </>}
        </div>
      </li>
    ))}</ul>
  </>;
}

/** Signaler ou bloquer quelqu'un, depuis sa flamme ou sa demande. */
function Safety(p: { name: string; flameId?: string; user: User | null; login(): void; expired(e: unknown): void; toast(m: string): void; blocked(): void }) {
  const [mode, setMode] = useState<"" | "report" | "block">("");
  const { busy, run, error } = useAction(p.expired);
  const ask = (m: "report" | "block") => (p.user ? setMode(m) : p.login());
  const id = `reason-${p.name}`;
  if (mode === "report") return (
    <form onSubmit={(e) => {
      e.preventDefault();
      const reason = new FormData(e.currentTarget).get("reason");
      run(async () => { await api("POST", "/reports", { name: p.name, flame_id: p.flameId, reason }); setMode(""); p.toast(t("Merci, le signalement est envoyé.")); });
    }}>
      <Field label={p.flameId ? t("Quel est le problème avec cette flamme ?") : t("Quel est le problème avec {name} ?", { name: p.name })} id={id} hint={t("En cas de danger immédiat, appelle les secours de ton pays (112 en Europe).")}>
        <textarea id={id} name="reason" required minLength={3} maxLength={LIMITS.reason} rows={3} />
      </Field>
      {error}
      <div class="actions"><button class="danger" disabled={busy}>{t("Signaler")}</button><button type="button" onClick={() => setMode("")}>{t("Annuler")}</button></div>
    </form>
  );
  if (mode === "block") return (
    <div class="confirm">
      <p>{t("Bloquer {name} ? Vous ne verrez plus vos flammes respectives et vos demandes seront effacées. Cette personne ne sera pas prévenue.", { name: p.name })}</p>
      {error}
      <div class="actions">
        <button class="danger" disabled={busy} onClick={() => run(async () => { await api("POST", "/blocks", { name: p.name }); setMode(""); p.toast(t("{name} est bloqué.", { name: p.name })); p.blocked(); })}>{t("Bloquer")}</button>
        <button onClick={() => setMode("")}>{t("Annuler")}</button>
      </div>
    </div>
  );
  return <p class="safety"><button class="link" onClick={() => ask("report")}>{t("Signaler")}</button><button class="link" onClick={() => ask("block")}>{t("Bloquer {name}", { name: p.name })}</button></p>;
}

/* ---------- Connexion ---------- */

const AUTH = {
  signup: { title: "Créer un compte", intro: "Il faut un compte pour poser une flamme ou en rejoindre une.", button: "Créer mon compte" },
  login: { title: "Se connecter", intro: "Content de te revoir.", button: "Me connecter" },
  recover: { title: "Mot de passe oublié", intro: "Utilise le code de secours reçu à la création de ton compte.", button: "Changer mon mot de passe" },
};

export function Auth({ done }: { done(u: User, code?: string): void }) {
  const [mode, setMode] = useState<keyof typeof AUTH>("signup");
  const { busy, run, error, setError } = useAction();
  const go = (m: keyof typeof AUTH) => { setMode(m); setError(""); };
  const fresh = mode !== "login";
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(e.currentTarget));
      run(async () => { const { code, ...u } = await api<User & { code?: string }>("POST", `/${mode}`, d); done(u, code); });
    }}>
      <h2>{t(AUTH[mode].title)}</h2>
      <p>{t(AUTH[mode].intro)}</p>
      <Field label={t("Pseudo")} id="name" hint={mode === "signup" ? t("Visible par tout le monde.") : undefined}>
        <input id="name" name="name" required minLength={3} maxLength={20} autocomplete="username" autocapitalize="none" />
      </Field>
      {mode === "recover" && <Field label={t("Code de secours")} id="code">
        <input id="code" name="code" required maxLength={60} autocomplete="off" autocapitalize="characters" spellcheck={false} />
      </Field>}
      <Field label={mode === "recover" ? t("Nouveau mot de passe") : t("Mot de passe")} id="password" hint={fresh ? t("8 caractères minimum.") : undefined}>
        <input id="password" name="password" type="password" required minLength={fresh ? 8 : 1} maxLength={200}
          autocomplete={fresh ? "new-password" : "current-password"} />
      </Field>
      {error}
      <button class="primary" disabled={busy}>{t(AUTH[mode].button)}</button>
      {mode !== "login" && <button type="button" class="link" onClick={() => go("login")}>{t("J'ai déjà un compte")}</button>}
      {mode === "login" && <button type="button" class="link" onClick={() => go("recover")}>{t("Mot de passe oublié")}</button>}
      {mode !== "signup" && <button type="button" class="link" onClick={() => go("signup")}>{t("Je n'ai pas de compte")}</button>}
    </form>
  );
}

export function RecoveryCode({ code, next }: { code: string; next(): void }) {
  const [copied, setCopied] = useState(false);
  return <>
    <h2>{t("Garde ce code")}</h2>
    <p>{t("C'est le seul moyen de retrouver ton compte si tu oublies ton mot de passe. Il ne sera plus affiché.")}</p>
    <p class="code">{code}</p>
    <div class="actions"><button onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? t("Copié") : t("Copier le code")}</button></div>
    <button class="primary" onClick={next}>{t("Je l'ai noté")}</button>
  </>;
}

function Field(p: { label: string; id: string; hint?: string; children: ComponentChildren }) {
  return <div class="field"><label for={p.id}>{p.label}</label>{p.children}{p.hint && <small>{p.hint}</small>}</div>;
}

/* ---------- Une flamme ---------- */

type DetailProps = {
  id: string; version: unknown; user: User | null;
  login(): void; close(): void; edit(f: FlameDetail): void; gone(): void; changed(): Promise<void>;
  expired(e: unknown): void; toast(m: string): void; loaded(f: FlameDetail): void;
};

export function Detail(p: DetailProps) {
  const [f, setF] = useState<FlameDetail | null>(null);
  const [missing, setMissing] = useState("");
  const [asking, setAsking] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [original, setOriginal] = useState(false);
  const [failed, setFailed] = useState(false);
  const { busy, run, error } = useAction(p.expired);
  const url = `/flames/${p.id}`;

  useEffect(() => {
    let live = true;
    api<FlameDetail>("GET", url).then(
      (d) => { if (live) { setF(d); setMissing(""); p.loaded(d); } },
      (e) => { if (live && (e as ApiError).status !== 0) setMissing(e.message); },
    );
    return () => { live = false; };
  }, [p.version]);

  // Traduction à la volée si personne n'a encore ouvert cette flamme dans cette langue.
  const wanted = !!f && !f.is_host && f.lang !== lang && f.translation?.lang !== lang;
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    api<{ source: string; translation: Translation | null; failed?: boolean }>("POST", url + "/translate").then((r) => {
      if (!live) return;
      if (r.failed) setFailed(true);
      else setF((x) => x && { ...x, lang: r.source, translation: r.translation });
    }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [wanted, f?.title, f?.description]);

  if (missing) return <><h2>{t("Plus de feu ici")}</h2><p>{missing}</p></>;
  if (!f) return <p>{t("Chargement…")}</p>;

  const act = (method: "POST" | "PUT" | "DELETE", path: string, data?: unknown) =>
    run(async () => { await api(method, url + path, data); await p.changed(); setAsking(false); setConfirm(false); });
  const full = f.taken >= f.places;
  const over = f.ends_at <= Date.now();
  const said = f.translation && !original ? f.translation : f;
  const share = async () => {
    const link = `${location.origin}/#flamme=${f.id}`;
    try {
      if (navigator.share) await navigator.share({ title: f.title, url: link });
      else { await navigator.clipboard.writeText(link); p.toast(t("Lien copié.")); }
    } catch (e) { if ((e as Error).name !== "AbortError") p.toast(t("Impossible de copier le lien.")); }
  };

  return (
    <>
      <div class={`band tint ${f.category}`}>
      <h2>{said.title}</h2>
      <p class="when">{when(f)}{elsewhere(f.starts_at, f.tz) && <small> {t("heure sur place, {time} chez toi", { time: hour(f.starts_at) })}</small>}</p>
      <p class="by">{f.is_host ? t("{category}, proposé par toi, {country}", { category: t(CATEGORIES[f.category]), country: countryName(f.country) })
        : tx("{category}, proposé par {name}, {country}", { category: t(CATEGORIES[f.category]), name: <strong>{f.host}</strong>, country: countryName(f.country) })}</p>
      </div>
      <div class="gauge" role="img" aria-label={t("places prises : {n} sur {total}", { n: f.taken, total: f.places })}>
        <i style={{ width: `${(f.taken / f.places) * 100}%` }} />
      </div>
      <p class="count"><strong>{left(f)}</strong> <span>{t("places prises : {n} sur {total}", { n: f.taken, total: f.places })}</span></p>
      <p class="text">{said.description}</p>
      {f.translation && <p class="translated"><small>{t("Traduit automatiquement.")}</small> <button class="link" onClick={() => setOriginal(!original)}>{original ? t("Voir la traduction") : t("Voir l'original")}</button></p>}
      {!f.translation && failed && wanted && <a class="link" target="_blank" rel="noopener noreferrer"
        href={`https://translate.google.com/?sl=auto&tl=${lang === "zh" ? "zh-CN" : lang}&text=${encodeURIComponent(`${f.title}\n\n${f.description}`)}`}>{t("Traduire avec Google")}</a>}

      {f.private_info && <div class="private"><h3>{t("Réservé aux participants")}</h3><p class="text">{f.private_info}</p></div>}
      {!f.is_host && f.participants && <><h3>{t("Qui vient")}</h3><p>{f.participants.join(", ")}</p></>}

      {f.requests && (
        <section>
          <h3>{t("Demandes")}</h3>
          {f.requests.length === 0 && <p>{t("Personne pour l'instant. Partage ta flamme pour attirer du monde.")}</p>}
          <ul class="requests">
            {f.requests.map((r) => (
              <li key={r.user_id}>
                <p><strong>{r.name}</strong> <small>{{ pending: t("attend ta réponse"), accepted: t("participe"), refused: t("refusé") }[r.status]}</small></p>
                {r.message && <p class="text">{r.message}</p>}
                {!over && <div class="actions">
                  {r.status !== "accepted" && <button class="yes" disabled={busy || full} onClick={() => act("PUT", `/requests/${r.user_id}`, { status: "accepted" })}>{t("Accepter")}</button>}
                  {r.status !== "refused" && <button disabled={busy} onClick={() => act("PUT", `/requests/${r.user_id}`, { status: "refused" })}>{r.status === "accepted" ? t("Retirer") : t("Refuser")}</button>}
                </div>}
                <Safety name={r.name} user={p.user} login={p.login} expired={p.expired} toast={p.toast} blocked={p.changed} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {error}

      {over ? <p class="status">{t("Cette flamme s'est éteinte.")}</p>
        : f.is_host ? (confirm ? (
          <div class="confirm">
            <p>{t("Éteindre cette flamme ? Elle disparaît de la carte, avec toutes ses demandes.")}</p>
            <div class="actions">
              <button class="danger" disabled={busy} onClick={() => run(async () => { await api("DELETE", url); p.gone(); })}>{t("Éteindre")}</button>
              <button onClick={() => setConfirm(false)}>{t("Garder")}</button>
            </div>
          </div>
        ) : <div class="actions"><button onClick={() => p.edit(f)}>{t("Modifier")}</button><button onClick={() => setConfirm(true)}>{t("Éteindre")}</button></div>)
        : f.my_status === "refused" ? <p class="status">{t("Ta demande n'a pas été retenue cette fois.")}</p>
        : f.my_status ? <>
            <p class="status">{f.my_status === "accepted" ? t("Tu y vas !") : t("Demande envoyée. {name} doit encore l'accepter.", { name: f.host })}</p>
            <button class="link" disabled={busy} onClick={() => act("DELETE", "/join")}>{f.my_status === "accepted" ? t("Je ne peux plus venir") : t("Annuler ma demande")}</button>
          </>
        : full ? <p class="status">{t("Toutes les places sont prises.")}</p>
        : asking ? (
          <form onSubmit={(e) => { e.preventDefault(); act("POST", "/join", { message: new FormData(e.currentTarget).get("message") }); }}>
            <Field label={t("Un mot pour {name} (facultatif)", { name: f.host })} id="message">
              <textarea id="message" name="message" rows={3} maxLength={LIMITS.message} />
            </Field>
            <button class="primary" disabled={busy}>{t("Envoyer ma demande")}</button>
          </form>
        ) : <button class="primary" onClick={() => (p.user ? setAsking(true) : p.login())}>{t("Demander à rejoindre")}</button>}

      {!over && <button class="link" onClick={share}>{t("Partager cette flamme")}</button>}
      {!f.is_host && <Safety name={f.host} flameId={f.id} user={p.user} login={p.login} expired={p.expired} toast={p.toast}
        blocked={() => { p.close(); p.changed(); }} />}
    </>
  );
}

/* ---------- Création et modification ---------- */

export type Draft = { lng: number; lat: number; place: Place } & Partial<FlameDetail>;

const DURATIONS = [1, 1.5, 2, 3, 4, 6, 8, 12, 24];
const HOUR = 3_600_000;

export function FlameForm(p: { draft: Draft; cancel(): void; saved(id: string): Promise<void>; expired(e: unknown): void }) {
  const d = p.draft;
  const { busy, run, error } = useAction(p.expired);
  // Valeurs de départ figées : déplacer la flamme ne doit rien effacer.
  const [start] = useState(() => toInput(d.starts_at ?? Math.ceil((Date.now() + HOUR) / HOUR) * HOUR, d.place.tz));
  const [min] = useState(() => toInput(Date.now(), d.place.tz));
  const { rule } = d.place;
  const most = rule.max - 1;
  const duration = d.starts_at ? (d.ends_at! - d.starts_at) / HOUR : 2;

  const submit = (form: HTMLFormElement) => run(async () => {
    const v = Object.fromEntries(new FormData(form)) as Record<string, string>;
    const starts_at = fromInput(v.start, d.place.tz);
    const input: FlameInput = {
      title: v.title, category: v.category as Category, description: v.description, private_info: v.private_info,
      lng: d.lng, lat: d.lat, starts_at, ends_at: starts_at + Number(v.duration) * HOUR, places: Number(v.places),
    };
    const { id } = await api<{ id: string }>(d.id ? "PUT" : "POST", d.id ? `/flames/${d.id}` : "/flames", input);
    await p.saved(id);
  });

  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(e.currentTarget); }}>
      <h2>{d.id ? t("Modifier ta flamme") : t("Ta nouvelle flamme")}</h2>
      <p>{t("Fais glisser la flamme sur la carte pour ajuster le lieu.")}</p>
      <Field label={t("Titre")} id="title">
        <input id="title" name="title" required minLength={3} maxLength={LIMITS.title} defaultValue={d.title} placeholder={t("Footing au canal")} />
      </Field>
      <Field label={t("Catégorie")} id="category">
        <select id="category" name="category" defaultValue={d.category ?? "sport"}>
          {Object.entries(CATEGORIES).map(([k, v]) => <option value={k} selected={k === (d.category ?? "sport")}>{t(v)}</option>)}
        </select>
      </Field>
      <Field label={t("Description")} id="description">
        <textarea id="description" name="description" required rows={4} maxLength={LIMITS.description} defaultValue={d.description}
          placeholder={t("Ce qu'on fait, le niveau, ce qu'il faut apporter")} />
      </Field>
      <Field label={t("Début")} id="start" hint={t("Heure du lieu, {country}.", { country: countryName(d.place.country) })}>
        <input id="start" name="start" type="datetime-local" required min={d.id ? undefined : min} defaultValue={start} />
      </Field>
      <div class="pair">
        <Field label={t("Durée")} id="duration">
          <select id="duration" name="duration">
            {[...new Set([...DURATIONS, duration])].sort((a, b) => a - b).map((h) => (
              <option value={h} selected={h === duration}>{lang === "fr" ? `${Math.floor(h)} h${h % 1 ? ` ${(h % 1) * 60}` : ""}` : t("{h} h", { h: h.toLocaleString(lang, { maximumFractionDigits: 2 }) })}</option>
            ))}
          </select>
        </Field>
        <Field label={t("Places, sans toi")} id="places">
          <input id="places" name="places" type="number" inputMode="numeric" required min={Math.max(1, d.taken ?? 1)} max={most} defaultValue={String(d.places ?? Math.min(6, most))} />
        </Field>
      </div>
      <div class="private">
        <p><strong>{t("Maximum ici : {n}, toi compris.", { n: rule.max })}</strong> {lang === "fr" ? rule.text : rule.source ? <span lang="en" dir="ltr">{rule.en}</span> : fromServer(rule.text)}</p>
        <p><small>{t("Information indicative, relevée en décembre 2026 : vérifie toujours les règles du lieu.")} {rule.source && <a href={rule.source} target="_blank" rel="noopener">{t("Source")}</a>}</small></p>
      </div>
      <Field label={t("Infos réservées aux participants (facultatif)")} id="private_info" hint={t("Visible seulement par les personnes que tu acceptes.")}>
        <textarea id="private_info" name="private_info" rows={2} maxLength={LIMITS.privateInfo} defaultValue={d.private_info ?? ""}
          placeholder={t("Point de rendez-vous précis, lien du groupe")} />
      </Field>
      {error}
      <button class="primary" disabled={busy}>{d.id ? t("Enregistrer") : t("Allumer la flamme")}</button>
      <button type="button" class="link" onClick={p.cancel}>{t("Annuler")}</button>
    </form>
  );
}

/* ---------- Villes ---------- */

type CitiesProps = {
  user: User | null; cities: City[]; go(c: City): void; login(): void; changed(): Promise<void>;
  expired(e: unknown): void; next?(): void;
};

export function Cities(p: CitiesProps) {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState<((q: string) => Hit[]) | null>(null);
  const { busy, run, error, setError } = useAction(p.expired);
  useEffect(() => { loadSearch().then((s) => setSearch(() => s), () => setError(t("La liste des villes n'a pas pu être chargée. Réessaie."))); }, []);
  const hits = search && q.trim() ? search(q) : [];
  const mine = (c: City) => p.cities.some((x) => x.lng === c.lng && x.lat === c.lat);
  const change = (path: string, c: City) => run(async () => {
    await api("POST", path, { name: c.name, country: c.country, lng: c.lng, lat: c.lat });
    await p.changed();
  });
  return (
    <>
      <h2>{p.next ? t("Tes villes") : t("Villes")}</h2>
      <p>{p.next ? t("Ajoute les villes où tu veux sortir. Tu pourras les changer quand tu veux.") : t("Cherche une ville dans le monde entier.")}</p>
      <form onSubmit={(e) => { e.preventDefault(); if (hits[0]) p.go(hits[0]); }}>
        <Field label={t("Rechercher une ville")} id="city">
          <input id="city" type="search" value={q} onInput={(e) => setQ(e.currentTarget.value)} autocomplete="off" spellcheck={false} placeholder={t("Lyon, Londres, Valence Espagne")} />
        </Field>
      </form>
      {error}
      {q.trim() && !search && !error && <p>{t("Chargement…")}</p>}
      {q.trim() && search && !hits.length && <p class="none">{t("Aucune ville trouvée. Essaie avec moins de lettres.")}</p>}
      <ul class="cities" aria-live="polite">{hits.map((c) => (
        <li key={`${c.lng},${c.lat}`}>
          <button class="row" onClick={() => p.go(c)}><span><strong>{c.name}</strong><small>{fullName(c)}</small></span></button>
          {mine(c) ? <small>{t("Ajoutée")}</small>
            : <button class="link" disabled={busy} aria-label={t("Ajouter {name}", { name: c.name })} onClick={() => (p.user ? change("/cities", c) : p.login())}>{t("Ajouter")}</button>}
        </li>
      ))}</ul>
      {p.user && p.cities.length > 0 && <>
        <h4>{t("Mes villes")}</h4>
        <ul class="cities">{p.cities.map((c) => (
          <li key={`${c.lng},${c.lat}`}>
            <button class="row" onClick={() => p.go(c)}><span><strong>{c.name}</strong><small>{countryName(c.country)}</small></span></button>
            <button class="link" disabled={busy} aria-label={t("Retirer {name}", { name: c.name })} onClick={() => change("/cities/remove", c)}>{t("Retirer")}</button>
          </li>
        ))}</ul>
      </>}
      {!p.user && <p class="account">{t("Connecte-toi pour garder tes villes.")}</p>}
      <p class="account"><small>{t("Liste des villes :")} <a href="https://www.geonames.org" target="_blank" rel="noopener">GeoNames</a>.</small></p>
      {p.next && <button class="primary" onClick={p.next}>{p.cities.length ? t("Continuer") : t("Passer")}</button>}
    </>
  );
}
