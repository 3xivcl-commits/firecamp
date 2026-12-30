import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { CATEGORIES, inParis, type Category, type Flame, type FlameDetail, type Notice, type User } from "../../shared/model.ts";
import { ApiError, api } from "./api.ts";
import { createMap, type ParisMap } from "./map.ts";
import { Auth, Detail, FlameForm, FlameList, Mine, Moderation, RecoveryCode, type Draft } from "./panels.tsx";
import { disablePush, startWorker } from "./push.ts";
import { DAY, dayKey, isWeekend } from "./time.ts";

type View =
  | { at: "map" | "list" | "mine" | "placing" | "moderation" }
  | { at: "code"; code: string; then: View }
  | { at: "auth"; then: View }
  | { at: "flame"; id: string }
  | { at: "form"; draft: Draft };

const DATES = { all: "Toutes les dates", today: "Aujourd'hui", tomorrow: "Demain", weekend: "Ce week-end" };
type DateFilter = keyof typeof DATES;

const fromHash = (): View => {
  const id = location.hash.match(/^#flamme=([\w-]+)$/)?.[1];
  return id ? { at: "flame", id } : { at: "map" };
};

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [flames, setFlames] = useState<Flame[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const [view, setView] = useState<View>(fromHash);
  const [category, setCategory] = useState<Category | "all">("all");
  const [date, setDate] = useState<DateFilter>("all");
  const [toast, setToast] = useState("");
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<ParisMap | undefined>(undefined);
  const handlers = useRef({ flame(_: string) {}, point(_: number, __: number) {} });

  const refresh = useCallback(async () => {
    try {
      setFlames(await api<Flame[]>("GET", "/flames"));
      setOffline(false);
    } catch { setOffline(true); }
    setLoaded(true);
  }, []);

  useEffect(() => {
    api<User | null>("GET", "/me").then(setUser, () => {});
    startWorker();
    const goto = (e: MessageEvent) => { if (typeof e.data === "string") { location.hash = e.data.split("#")[1] ?? ""; refresh(); } };
    navigator.serviceWorker?.addEventListener("message", goto);
    refresh();
    const tick = () => { if (!document.hidden) refresh(); };
    const t = setInterval(tick, 15_000);
    document.addEventListener("visibilitychange", tick);
    const hash = () => { if (location.hash) setView(fromHash()); };
    addEventListener("hashchange", hash);
    return () => { clearInterval(t); navigator.serviceWorker?.removeEventListener("message", goto); document.removeEventListener("visibilitychange", tick); removeEventListener("hashchange", hash); };
  }, []);

  // Mêmes moments que la carte : au chargement, toutes les 15 s et après chaque action.
  useEffect(() => {
    if (!user) return setNotices([]);
    let live = true;
    api<Notice[]>("GET", "/notifications").then((n) => { if (live) setNotices(n); }, () => {});
    return () => { live = false; };
  }, [user?.id, flames]);
  // Marquées comme lues en quittant « Mes flammes », pour les voir en gras pendant qu'on y est.
  useEffect(() => {
    if (view.at !== "mine") return;
    return () => { api("POST", "/notifications/seen").then(() => setNotices((ns) => ns.map((n) => ({ ...n, seen: true }))), () => {}); };
  }, [view.at]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const place = (lng: number, lat: number) => {
    if (view.at !== "placing") return;
    if (!inParis(lng, lat)) return setToast("La flamme doit être dans Paris.");
    setView({ at: "form", draft: { lng, lat } });
    map.current?.focus(lng, lat);
  };
  handlers.current = {
    flame: (id) => { if (view.at !== "placing" && view.at !== "form" && view.at !== "code") setView({ at: "flame", id }); },
    point: place,
  };
  useEffect(() => {
    try {
      map.current = createMap(mapEl.current!, {
        flame: (id) => handlers.current.flame(id),
        point: (lng, lat) => handlers.current.point(lng, lat),
      });
    } catch (e) {
      console.error(e);
      setToast("Ton navigateur n'arrive pas à afficher la carte. La liste reste disponible.");
    }
    return () => map.current?.remove();
  }, []);

  const now = Date.now();
  const shown = flames.filter((f) =>
    f.ends_at > now && (category === "all" || f.category === category) &&
    (date === "all" || (date === "today" && dayKey(f.starts_at) === dayKey(now)) ||
      (date === "tomorrow" && dayKey(f.starts_at) === dayKey(now + DAY)) ||
      (date === "weekend" && isWeekend(f.starts_at, now))));
  const selected = view.at === "flame" ? view.id : null;
  const editing = view.at === "form" ? view.draft.id : undefined;
  // La flamme ouverte reste visible même si un filtre l'exclut ; celle qu'on déplace est remplacée par le brouillon.
  const onMap = flames.filter((f) => f.id !== editing && (shown.includes(f) || f.id === selected));
  useEffect(() => map.current?.render(onMap, selected), [flames, category, date, selected, editing]);

  useEffect(() => {
    history.replaceState(null, "", selected ? `#flamme=${selected}` : location.pathname);
  }, [selected]);
  const target = flames.find((f) => f.id === selected);
  useEffect(() => { if (target) map.current?.focus(target.lng, target.lat); }, [target?.id]);

  const draft = view.at === "form" ? view.draft : null;
  useEffect(() => {
    map.current?.draft(draft, (lng, lat) => {
      if (inParis(lng, lat)) setView((v) => (v.at === "form" ? { at: "form", draft: { ...v.draft, lng, lat } } : v));
      else {
        setToast("La flamme doit être dans Paris.");
        setView((v) => (v.at === "form" ? { at: "form", draft: { ...v.draft } } : v)); // la remet à sa place
      }
    });
  }, [draft]);

  const close = () => setView({ at: "map" });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && view.at !== "form" && view.at !== "code") close(); };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [view.at]);

  const needUser = (then: View) => setView(user ? then : { at: "auth", then });
  const expired = (e: unknown) => {
    if (e instanceof ApiError && e.status === 401) { setUser(null); setView((v) => ({ at: "auth", then: v })); }
  };
  const logout = async () => {
    try { await disablePush(); await api("POST", "/logout"); } catch (e) { return setToast((e as Error).message); }
    setUser(null); close(); refresh();
  };
  // Demandes à traiter, plus les nouvelles non lues (les demandes y sont déjà comptées).
  const pending = flames.reduce((n, f) => n + f.pending, 0) + notices.filter((n) => !n.seen && n.kind === "news").length;
  const open = (id: string) => setView({ at: "flame", id });
  const panel = view.at !== "map" && view.at !== "placing";

  return (
    <>
      {/* MapLibre gère lui-même les classes de .map : les nôtres vont sur le parent. */}
      <div class={(view.at === "placing" ? "placing" : "") + (panel ? " with-panel" : "")}><div ref={mapEl} class="map" /></div>

      <header>
        <button class="brand" onClick={close}><img src="/favicon.svg" alt="" />Firecamp</button>
        <nav>
          <button aria-pressed={view.at === "list"} onClick={() => setView({ at: "list" })}>Liste</button>
          {user ? (
            <button aria-pressed={view.at === "mine"} onClick={() => setView({ at: "mine" })}>
              Mes flammes{pending > 0 && <b class="badge" aria-label={`${pending} nouveautés`}>{pending}</b>}
            </button>
          ) : (
            <button aria-pressed={view.at === "auth"} onClick={() => setView({ at: "auth", then: { at: "map" } })}>Connexion</button>
          )}
        </nav>
      </header>

      <div class={"filters" + (panel && view.at !== "list" ? " covered" : "")}>
        <select id="f-date" aria-label="Date" value={date} onChange={(e) => setDate(e.currentTarget.value as DateFilter)}>
          {Object.entries(DATES).map(([k, v]) => <option value={k}>{v}</option>)}
        </select>
        <select id="f-cat" aria-label="Catégorie" value={category} onChange={(e) => setCategory(e.currentTarget.value as Category | "all")}>
          <option value="all">Toutes les envies</option>
          {Object.entries(CATEGORIES).map(([k, v]) => <option value={k}>{v}</option>)}
        </select>
      </div>

      {view.at === "placing" ? (
        <div class="hint" role="status">
          Touche la carte à l'endroit du rendez-vous
          <button onClick={close}>Annuler</button>
        </div>
      ) : !panel && (
        <div class="bottom">
          {loaded && !offline && shown.length === 0 && (
            <p class="empty">{flames.length ? "Aucune flamme avec ces filtres." : "Aucune flamme pour l'instant. Allume la première !"}</p>
          )}
          <button class="primary light" onClick={() => needUser({ at: "placing" })}>Poser une flamme</button>
        </div>
      )}

      {panel && (
        <aside aria-label="Détails">
          {view.at !== "code" && <button class="close" onClick={close} aria-label="Fermer">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" /></svg>
          </button>}
          {view.at === "list" && <FlameList title="Les flammes de Paris" flames={shown} open={open}
            empty={flames.length ? "Aucune flamme avec ces filtres." : "Aucune flamme pour l'instant. Allume la première !"} />}
          {view.at === "mine" && user && <Mine user={user} flames={flames} notices={notices} open={open} logout={logout}
            moderate={() => setView({ at: "moderation" })} />}
          {view.at === "moderation" && user?.is_admin && <Moderation changed={refresh} />}
          {view.at === "code" && <RecoveryCode code={view.code} next={() => setView(view.then)} />}
          {view.at === "auth" && <Auth done={(u, code) => { setUser(u); setView(code ? { at: "code", code, then: view.then } : view.then); refresh(); }} />}
          {view.at === "flame" && (
            <Detail key={view.id + (user?.id ?? "")} id={view.id} version={flames} user={user}
              login={() => setView({ at: "auth", then: view })}
              close={close}
              edit={(f: FlameDetail) => { setView({ at: "form", draft: f }); }}
              gone={() => { close(); refresh(); setToast("Flamme éteinte."); }}
              changed={refresh} expired={expired} toast={setToast} />
          )}
          {view.at === "form" && (
            <FlameForm draft={view.draft} expired={expired} cancel={() => (editing ? open(editing) : close())}
              saved={async (id) => { await refresh(); open(id); setToast(editing ? "Modifications enregistrées." : "Ta flamme est allumée !"); }} />
          )}
        </aside>
      )}

      <div class="toasts" role="status">
        {offline && <p>Connexion perdue. Nouvelle tentative en cours…</p>}
        {toast && <p>{toast}</p>}
      </div>
    </>
  );
}
