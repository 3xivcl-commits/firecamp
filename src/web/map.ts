import maplibregl, { type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import rtl from "@mapbox/mapbox-gl-rtl-text/mapbox-gl-rtl-text.min.js?url";
import { lang, t } from "./i18n.ts";
import type { Flame } from "../../shared/model.ts";

const FLAME = `<span class="glow"></span><svg viewBox="0 0 40 50" aria-hidden="true">
<path class="f0" d="M21 1c3 9 15 15 15 30a16 16 0 0 1-32 2c0-7 4-10 6-16 2 3 3 5 3 8 6-5 9-13 8-24z"/>
<path class="f1" d="M21 1c3 9 15 15 15 30a16 16 0 0 1-32 2c0-7 4-10 6-16 2 3 3 5 3 8 6-5 9-13 8-24z"/>
<path class="f2" d="M21 13c1 7 10 10 10 20a11 11 0 0 1-22 1c0-6 4-8 5-12 2 2 2 4 2 5 4-3 5-8 5-14z"/>
<path class="f3" d="M20 26c1 4 5 6 5 11a5.5 5.5 0 0 1-11 0c0-4 2-4 3-7l1 2c2-1 2-3 2-6z"/></svg>`;

const FONT = ["Noto Sans Regular"];
const width = (a: number, b: number): any => ["interpolate", ["exponential", 1.5], ["zoom"], 11, a, 17, b];
const NAVY = "#17305c", CREAM = "#fff3d6";
const isClass = (...names: string[]): any => ["in", ["get", "class"], ["literal", names]];
const label = (color = NAVY) => ({ "text-color": color, "text-halo-color": CREAM, "text-halo-width": 1.6 });

// Fond OpenFreeMap (données OpenStreetMap). De loin, les pays sont colorés comme sur un globe d'école ;
// ces couleurs s'effacent en approchant pour laisser place au plan de la ville.
function style(): StyleSpecification {
  // MapLibre dessine mal l'écriture hindi : la carte est alors en anglais.
  const name: any = ["coalesce", ...(lang === "hi" ? [] : [["get", `name:${lang}`]]), ...(lang === "zh" ? [["get", "name:zh-Hans"]] : []), ...(lang === "fr" ? [] : [["get", "name:en"]]), ["get", "name"]];
  // « 10e Arrondissement » devient « 10e ».
  const cut: any = ["index-of", " Arrondissement", name];
  const short: any = ["case", [">", cut, 0], ["slice", name, 0, cut], name];
  return {
  version: 8,
  projection: { type: "globe" },
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    osm: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    countries: { type: "geojson", data: "/countries.json" },
  },
  layers: [
    { id: "land", type: "background", paint: { "background-color": CREAM } },
    { id: "countries", type: "fill", source: "countries", maxzoom: 7, paint: {
      "fill-antialias": false,
      "fill-color": ["match", ["get", "c"], 1, "#ffa8c5", 2, "#9ddc8c", 3, "#ffb27a", 4, "#c7b5ff", 5, "#fff0a8", 6, "#ff9285", "#b9ecd6"],
      "fill-opacity": ["interpolate", ["linear"], ["zoom"], 4, 1, 7, 0],
    } },
    { id: "green", type: "fill", source: "osm", "source-layer": "landcover", minzoom: 6, filter: isClass("wood", "grass"), paint: { "fill-color": "#b5e39a" } },
    { id: "park", type: "fill", source: "osm", "source-layer": "park", minzoom: 9, paint: { "fill-color": "#b5e39a" } },
    { id: "water", type: "fill", source: "osm", "source-layer": "water", paint: { "fill-color": "#3fc1dd" } },
    { id: "building", type: "fill", source: "osm", "source-layer": "building", minzoom: 14, paint: { "fill-color": "#f7dfae" } },
    { id: "minor", type: "line", source: "osm", "source-layer": "transportation", minzoom: 12.5, filter: isClass("minor", "service", "path"), paint: { "line-color": "#ffffff", "line-width": width(0.5, 7) } },
    { id: "major", type: "line", source: "osm", "source-layer": "transportation", minzoom: 7, filter: isClass("motorway", "trunk", "primary", "secondary", "tertiary"), layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffcf70", "line-width": width(0.8, 12) } },
    { id: "border", type: "line", source: "osm", "source-layer": "boundary", filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]], paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 1, 1, 6, 2.5] } },
    { id: "street", type: "symbol", source: "osm", "source-layer": "transportation_name", minzoom: 14, layout: { "symbol-placement": "line", "text-field": name, "text-font": FONT, "text-size": 12 }, paint: label("#5a5470") },
    { id: "metro", type: "symbol", source: "osm", "source-layer": "poi", minzoom: 14.5, filter: ["all", ["==", ["get", "class"], "railway"], ["==", ["get", "subclass"], "subway"]], layout: { "text-field": ["concat", "M  ", name], "text-font": FONT, "text-size": 12, "text-max-width": 9 }, paint: label("#0b6f8a") },
    { id: "quarter", type: "symbol", source: "osm", "source-layer": "place", filter: isClass("quarter", "neighbourhood"), minzoom: 13.5, maxzoom: 15.5, layout: { "text-field": name, "text-font": FONT, "text-size": 13, "text-max-width": 8, "text-padding": 16 }, paint: label("#5a5470") },
    { id: "suburb", type: "symbol", source: "osm", "source-layer": "place", filter: isClass("suburb"), minzoom: 11.5, maxzoom: 15, layout: { "text-field": short, "text-font": FONT, "text-size": 15, "text-max-width": 8, "text-padding": 10 }, paint: label() },
    { id: "town", type: "symbol", source: "osm", "source-layer": "place", filter: isClass("town", "village"), minzoom: 9, maxzoom: 14, layout: { "text-field": name, "text-font": FONT, "text-size": 13 }, paint: label() },
    { id: "city", type: "symbol", source: "osm", "source-layer": "place", filter: isClass("city"), minzoom: 5, maxzoom: 12, layout: { "text-field": name, "text-font": FONT, "text-size": ["interpolate", ["linear"], ["zoom"], 5, 13, 10, 19], "text-padding": 12, "symbol-sort-key": ["get", "rank"] }, paint: label() },
    // Pas de noms sur le globe vu de loin.
    { id: "country", type: "symbol", source: "osm", "source-layer": "place", filter: isClass("country"), minzoom: 2.6, maxzoom: 6, layout: { "text-field": name, "text-font": FONT, "text-size": 14, "text-max-width": 7, "text-padding": 14, "symbol-sort-key": ["get", "rank"] }, paint: label() },
  ],
  };
}

export type Box = { w: number; s: number; e: number; n: number } | null;
const wrap = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;

const VIEW = "firecamp-vue";
type View = { center: [number, number]; zoom: number };
function savedView(): View | null {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW) ?? "null");
    return v && [...v.center, v.zoom].every(Number.isFinite) ? v : null;
  } catch { return null; }
}

export type WorldMap = ReturnType<typeof createMap>;

export function createMap(container: HTMLElement, on: { flame(id: string): void; point(lng: number, lat: number): void; move(box: Box): void }) {
  const saved = savedView();
  // Sans cette extension (chargée au besoin), l'arabe et l'hébreu s'affichent à l'envers.
  if (maplibregl.getRTLTextPluginStatus() === "unavailable") maplibregl.setRTLTextPlugin(new URL(rtl, location.href).href, true).catch(console.error);
  const map = new maplibregl.Map({
    container, style: style(), ...(saved ?? { center: [10, 25], zoom: innerWidth < 760 ? 1.15 : 2 }),
    minZoom: 0.8, maxZoom: 18, dragRotate: false, pitchWithRotate: false, attributionControl: false,
    locale: {
      "NavigationControl.ZoomIn": t("Zoomer"), "NavigationControl.ZoomOut": t("Dézoomer"),
      "GeolocateControl.FindMyLocation": t("Me localiser"), "AttributionControl.ToggleAttribution": t("Crédits de la carte"),
    },
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");
  // MapLibre déplie les crédits en les recevant : on les replie derrière leur bouton « i ».
  map.once("load", () => {
    const credits = container.querySelector(".maplibregl-ctrl-attrib");
    credits?.removeAttribute("open");
    credits?.classList.remove("maplibregl-compact-show");
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
  map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }), "bottom-right");
  map.on("click", (ev) => on.point(ev.lngLat.lng, ev.lngLat.lat));
  const zoom = () => container.classList.toggle("near", map.getZoom() >= 13);
  map.on("zoom", zoom);
  zoom();
  const box = (): Box => {
    const b = map.getBounds();
    // Vu de loin, on demande le monde entier : le globe n'a pas de bords.
    if (map.getZoom() < 4 || b.getEast() - b.getWest() >= 360) return null;
    return { w: wrap(b.getWest()), s: b.getSouth(), e: wrap(b.getEast()), n: b.getNorth() };
  };

  // À la première visite, le globe tourne doucement jusqu'au premier geste.
  let spinning = !saved && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const stop = () => { spinning = false; };
  for (const e of ["pointerdown", "keydown", "wheel"]) addEventListener(e, stop, { once: true, passive: true });
  let then = 0;
  const spin = (t: number) => {
    if (!spinning) return;
    const c = map.getCenter();
    if (then) map.jumpTo({ center: [c.lng + Math.min(t - then, 50) * 0.004, c.lat] });
    then = t;
    requestAnimationFrame(spin);
  };
  map.once("load", () => requestAnimationFrame(spin));

  map.on("moveend", () => {
    if (spinning) return;
    const c = map.getCenter();
    try { localStorage.setItem(VIEW, JSON.stringify({ center: [wrap(c.lng), c.lat], zoom: map.getZoom() })); } catch { /* navigation privée */ }
    on.move(box());
  });

  const markers = new Map<string, { marker: maplibregl.Marker; el: HTMLButtonElement; label: HTMLElement }>();
  let draft: maplibregl.Marker | null = null;
  let last: { flames: Flame[]; selected: string | null } = { flames: [], selected: null };

  /** Regroupe les flammes qui se chevaucheraient à ce niveau de zoom. */
  function groups({ flames, selected }: typeof last): Flame[][] {
    const z = map.getZoom();
    if (z >= 14) return flames.map((f) => [f]);
    const size = 512 * 2 ** z;
    const out: { x: number; y: number; list: Flame[] }[] = [];
    for (const f of flames) {
      const x = ((f.lng + 180) / 360) * size;
      const y = (0.5 - Math.log(Math.tan(Math.PI / 4 + (f.lat * Math.PI) / 360)) / (2 * Math.PI)) * size;
      const near = f.id !== selected && out.find((g) => g.list[0].id !== selected && Math.hypot(g.x - x, g.y - y) < 44);
      if (near) near.list.push(f); else out.push({ x, y, list: [f] });
    }
    return out.map((g) => g.list);
  }
  map.on("zoomend", () => draw());

  function draw() {
    const { selected } = last;
    const seen = new Set<string>();
    for (const list of groups(last)) {
      const [f] = list, many = list.length > 1;
      const key = many ? `groupe-${f.id}` : f.id;
      seen.add(key);
      let m = markers.get(key);
      if (!m) {
        const el = document.createElement("button");
        el.innerHTML = FLAME;
        el.type = "button";
        el.style.setProperty("--delay", `${-Math.random() * 3}s`);
        const label = el.appendChild(document.createElement("span"));
        label.className = many ? "many" : "label";
        el.addEventListener("click", (ev) => {
          ev.stopPropagation();
          if (many) map.easeTo({ center: [f.lng, f.lat], zoom: Math.min(map.getZoom() + 3, 14) }); else on.flame(f.id);
        });
        el.classList.add("flame");
        m = { el, label, marker: new maplibregl.Marker({ element: el, anchor: "bottom", opacityWhenCovered: "0" }).setLngLat([f.lng, f.lat]).addTo(map) };
        markers.set(key, m);
      }
      m.marker.setLngLat([f.lng, f.lat]);
      m.label.textContent = many ? String(list.length) : f.translated ?? f.title;
      m.el.setAttribute("aria-label", many ? `${t("Zoomer")} (${list.length})` : `${f.translated ?? f.title}, ${t("places prises : {n} sur {total}", { n: f.taken, total: f.places })}`);
      // Le feu grandit quand les gens rejoignent.
      m.el.style.setProperty("--size", String(many ? 1.4 : 0.8 + 0.6 * (f.taken / f.places)));
      m.el.classList.toggle("selected", f.id === selected);
      m.el.classList.toggle("mine", !many && (f.is_host || f.my_status === "accepted"));
    }
    for (const [key, m] of markers) if (!seen.has(key)) { m.marker.remove(); markers.delete(key); }
  }

  return {
    remove: () => { stop(); map.remove(); },
    box,
    zoom: () => map.getZoom(),
    hadView: !!saved,
    render(flames: Flame[], selected: string | null) { last = { flames, selected }; draw(); },
    fly(lng: number, lat: number, zoom: number) { stop(); map.flyTo({ center: [lng, lat], zoom, maxDuration: 3500 }); },
    draft(at: { lng: number; lat: number } | null, moved?: (lng: number, lat: number) => void) {
      draft?.remove();
      draft = null;
      if (!at) return;
      const el = document.createElement("div");
      el.className = "flame draft";
      el.innerHTML = FLAME;
      const marker = (draft = new maplibregl.Marker({ element: el, anchor: "bottom", draggable: true }).setLngLat(at).addTo(map));
      marker.on("dragend", () => { const p = marker.getLngLat(); moved?.(p.lng, p.lat); });
    },
    /** Centre un point dans la partie de carte que le panneau laisse visible. */
    focus(lng: number, lat: number, minZoom = 13.5) {
      stop();
      const phone = innerWidth < 760;
      map[Math.abs(map.getZoom() - minZoom) > 5 ? "flyTo" : "easeTo"]({
        center: [lng, lat], zoom: Math.max(map.getZoom(), minZoom), duration: Math.abs(map.getZoom() - minZoom) > 5 ? 2200 : 600,
        offset: phone ? [0, -innerHeight * 0.27] : [-200, 0],
      });
    },
  };
}
