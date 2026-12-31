import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { CATEGORIES, type Category, type City, type Flame, type FlameDetail, type Notice, type Place, type User } from "../../shared/model.ts";
import { ApiError, api } from "./api.ts";
import { LANGS, changeLang, lang, t } from "./i18n.ts";
import { createMap, type Box, type WorldMap } from "./map.ts";
import { Auth, Cities, Detail, FlameForm, FlameList, Mine, Moderation, RecoveryCode, type Draft } from "./panels.tsx";
import { disablePush, startWorker } from "./push.ts";
import { DAY, dayKey, isWeekend } from "./time.ts";

type View =
  | { at: "map" | "list" | "mine" | "placing" | "moderation" }
  | { at: "cities"; then?: View }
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
  const map = useRef<WorldMap | undefined>(undefined);
  const handlers = useRef({ flame(_: string) {}, point(_: number, __: number) {}, move(_: Box) {} });
  const [cities, setCities] = useState<City[]>([]);
  const [mine, setMine] = useState<Flame[] | null>(null);
  const [opened, setOpened] = useState<FlameDetail | null>(null);
  /** Avance toutes les 15 s et après chaque action : relance ce qui ne dépend pas de la zone affichée. */
  const [tick, setTick] = useState(0);
  const asked = useRef(0);

  const loadFlames = useCallback(async (box: Box = map.current?.box() ?? null) => {
    const turn = ++asked.current;
    try {
      const got = await api<Flame[]>("GET", "/flames" + (box ? `?w=${box.w}&s=${box.s}&e=${box.e}&n=${box.n}` : ""));
      if (turn !== asked.current) return; // la carte a bougé entre-temps
      setFlames(got);
      setOffline(false);
      setLoaded(true);
    } catch { if (turn === asked.current) { setOffline(true); setLoaded(true); } }
  }, []);
  const refresh = useCallback(async () => { setTick((t) => t + 1); await loadFlames(); }, []);

  useEffect(() => {
    api<User | null>("GET", "/me").then(async (u) => {
      setUser(u);
      if (!u) return;
      const [first] = await loadCities();
      if (first && !map.current?.hadView && !location.hash) goTo(first);
    }).catch(() => {});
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
    if (!user) { setNotices([]); setMine(null); setCities([]); return; }
    let live = true;
    api<Notice[]>("GET", "/notifications").then((n) => { if (live) setNotices(n); }, () => {});
    api<Flame[]>("GET", "/mine").then((m) => { if (live) setMine(m); }, () => {});
    return () => { live = false; };
  }, [user?.id, tick]);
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

  const loadCities = async () => {
    const list = await api<City[]>("GET", "/cities");
    setCities(list);
    return list;
  };
  const goTo = (c: City) => map.current?.fly(c.lng, c.lat, 12);

  /** Pays, fuseau et limite du lieu ; prévient et renvoie null si on ne peut pas y poser de flamme. */
  const lookup = async (lng: number, lat: number) => {
    lng = ((((lng + 180) % 360) + 360) % 360) - 180; // le globe peut faire plusieurs tours
    try {
      const place = await api<Place | null>("GET", `/place?lng=${lng}&lat=${lat}`);
      if (!place) setToast(t("La flamme doit être sur la terre ferme."));
      return place && { lng, lat, place };
    } catch (e) { setToast((e as Error).message); return null; }
  };

  const place = async (lng: number, lat: number) => {
    if (view.at !== "placing") return;
    if (map.current!.zoom() < 11) {
      setToast(t("Touche encore la carte pour choisir l'endroit précis."));
      return map.current!.fly(lng, lat, map.current!.zoom() < 7 ? 9 : 13);
    }
    const draft = await lookup(lng, lat);
    if (!draft) return;
    setView((v) => (v.at === "placing" ? { at: "form", draft } : v));
    map.current?.focus(lng, lat);
  };
  handlers.current = {
    flame: (id) => { if (view.at !== "placing" && view.at !== "form" && view.at !== "code") setView({ at: "flame", id }); },
    point: place,
    move: loadFlames,
  };
  useEffect(() => {
    try {
      map.current = createMap(mapEl.current!, {
        flame: (id) => handlers.current.flame(id),
        point: (lng, lat) => handlers.current.point(lng, lat),
        move: (box) => handlers.current.move(box),
      });
    } catch (e) {
      console.error(e);
      setToast(t("Ton navigateur n'arrive pas à afficher la carte. La liste reste disponible."));
    }
    return () => map.current?.remove();
  }, []);

  const now = Date.now();
  const shown = flames.filter((f) =>
    f.ends_at > now && (category === "all" || f.category === category) &&
    (date === "all" || (date === "today" && dayKey(f.starts_at, f.tz) === dayKey(now, f.tz)) ||
      (date === "tomorrow" && dayKey(f.starts_at, f.tz) === dayKey(now + DAY, f.tz)) ||
      (date === "weekend" && isWeekend(f.starts_at, f.tz, now))));
  const selected = view.at === "flame" ? view.id : null;
  const editing = view.at === "form" ? view.draft.id : undefined;
  // La flamme ouverte reste visible même si un filtre l'exclut ; celle qu'on déplace est remplacée par le brouillon.
  const all = opened && opened.id === selected && !flames.some((f) => f.id === selected) ? [...flames, opened] : flames;
  const onMap = all.filter((f) => f.id !== editing && (shown.includes(f) || f.id === selected));
  useEffect(() => map.current?.render(onMap, selected), [flames, opened, category, date, selected, editing]);

  useEffect(() => {
    history.replaceState(null, "", selected ? `#flamme=${selected}` : location.pathname);
  }, [selected]);
  const target = opened && opened.id === selected ? opened : undefined;
  useEffect(() => { if (target) map.current?.focus(target.lng, target.lat); }, [target?.id]);

  const draft = view.at === "form" ? view.draft : null;
  useEffect(() => {
    map.current?.draft(draft, async (lng, lat) => {
      const to = await lookup(lng, lat);
      // Refusé : une copie du brouillon suffit à remettre la flamme à sa place.
      setView((v) => (v.at === "form" ? { at: "form", draft: { ...v.draft, ...to } } : v));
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
  const pending = (mine ?? []).reduce((n, f) => n + f.pending, 0) + notices.filter((n) => !n.seen && n.kind === "news").length;
  const open = (id: string) => setView({ at: "flame", id });
  const panel = view.at !== "map" && view.at !== "placing";

  return (
    <>
      {/* MapLibre gère lui-même les classes de .map : les nôtres vont sur le parent. */}
      <div class={(view.at === "placing" ? "placing" : "") + (panel ? " with-panel" : "")}><div ref={mapEl} class="map" /></div>

      <header>
        <button class="brand" onClick={close}><img src="/favicon.svg" alt="" />Firecamp</button>
        <span class="right">
        <label class="lang"><span aria-hidden="true">{lang.toUpperCase()}</span>
          <select aria-label={t("Langue")} value={lang} onChange={(e) => changeLang(e.currentTarget.value)}>
            {Object.entries(LANGS).map(([k, v]) => <option value={k} lang={k} selected={k === lang}>{v}</option>)}
          </select>
        </label>
        {user ? (
          <button class="me" aria-label={t("Mes flammes") + (pending ? ` (${pending})` : "")} aria-pressed={view.at === "mine"} onClick={() => setView({ at: "mine" })}>
            {user.name[0].toUpperCase()}{pending > 0 && <b class="badge">{pending}</b>}
          </button>
        ) : <button class="login" onClick={() => setView({ at: "auth", then: { at: "map" } })}>{t("Connexion")}</button>}
        </span>
      </header>

      {view.at === "placing" ? (
        <div class="hint" role="status">
          {t("Touche la carte à l'endroit du rendez-vous")}
          <button onClick={close}>{t("Annuler")}</button>
        </div>
      ) : !panel && (
        <nav class="dock">
          <button onClick={() => setView({ at: "cities" })}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5l5 5" /></svg>{t("Villes")}
          </button>
          <button class="light" onClick={() => needUser({ at: "placing" })}><img src="/favicon.svg" alt="" />{t("Allumer")}</button>
          <button onClick={() => setView({ at: "list" })}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01" /></svg>{t("Sorties")}
          </button>
        </nav>
      )}

      {panel && (
        <aside aria-label={t("Détails")}>
          {view.at !== "code" && <button class="close" onClick={close} aria-label={t("Fermer")}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" /></svg>
          </button>}
          {view.at === "list" && <FlameList title={t("Sorties par ici")} flames={shown} open={open}
            empty={!loaded || offline ? "" : flames.length ? t("Aucune flamme avec ces filtres.") : t("Aucune flamme par ici pour l'instant. Allume la première !")}>
            <div class="filters">
              <select id="f-date" aria-label={t("Date")} value={date} onChange={(e) => setDate(e.currentTarget.value as DateFilter)}>
                {Object.entries(DATES).map(([k, v]) => <option value={k}>{t(v)}</option>)}
              </select>
              <select id="f-cat" aria-label={t("Catégorie")} value={category} onChange={(e) => setCategory(e.currentTarget.value as Category | "all")}>
                <option value="all">{t("Toutes les envies")}</option>
                {Object.entries(CATEGORIES).map(([k, v]) => <option value={k}>{t(v)}</option>)}
              </select>
            </div>
          </FlameList>}
          {view.at === "mine" && user && <Mine user={user} mine={mine} notices={notices} open={open} logout={logout}
            moderate={() => setView({ at: "moderation" })} />}
          {view.at === "cities" && <Cities user={user} cities={cities} expired={expired} go={(c) => { goTo(c); if (!view.then) close(); }}
            login={() => setView({ at: "auth", then: { at: "cities" } })}
            next={view.then && (() => { if (cities[0] && map.current!.zoom() < 6) goTo(cities[0]); setView(view.then!); })}
            changed={async () => {
              const before = cities.length, list = await loadCities();
              if (list.length > before) goTo(list[list.length - 1]);
            }} />}
          {view.at === "moderation" && user?.is_admin && <Moderation changed={refresh} />}
          {view.at === "code" && <RecoveryCode code={view.code} next={() => setView(view.then)} />}
          {view.at === "auth" && <Auth done={async (u, code) => {
            setUser(u);
            const list = await loadCities().catch(() => null);
            // Sans ville enregistrée, on propose d'en choisir juste après la connexion.
            const then: View = list && !list.length ? { at: "cities", then: view.then } : view.then;
            setView(code ? { at: "code", code, then } : then);
            if (list?.[0] && map.current && map.current.zoom() < 6) goTo(list[0]);
            refresh();
          }} />}
          {view.at === "flame" && (
            <Detail key={view.id + (user?.id ?? "")} id={view.id} version={tick} loaded={setOpened} user={user}
              login={() => setView({ at: "auth", then: view })}
              close={close}
              edit={async (f: FlameDetail) => {
                const to = await lookup(f.lng, f.lat);
                if (to) setView({ at: "form", draft: { ...f, ...to } });
              }}
              gone={() => { close(); refresh(); setToast(t("Flamme éteinte.")); }}
              changed={refresh} expired={expired} toast={setToast} />
          )}
          {view.at === "form" && (
            <FlameForm draft={view.draft} expired={expired} cancel={() => (editing ? open(editing) : close())}
              saved={async (id) => { await refresh(); open(id); setToast(editing ? t("Modifications enregistrées.") : t("Ta flamme est allumée !")); }} />
          )}
        </aside>
      )}

      <div class="toasts" role="status">
        {offline && <p>{t("Connexion perdue. Nouvelle tentative en cours…")}</p>}
        {toast && <p>{toast}</p>}
      </div>
    </>
  );
}
