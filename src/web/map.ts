import maplibregl, { type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Flame } from "../../shared/model.ts";

const FLAME = `<span class="glow"></span><svg viewBox="0 0 40 50" aria-hidden="true">
<path class="f1" d="M21 1c3 9 15 15 15 30a16 16 0 0 1-32 2c0-7 4-10 6-16 2 3 3 5 3 8 6-5 9-13 8-24z"/>
<path class="f2" d="M21 13c1 7 10 10 10 20a11 11 0 0 1-22 1c0-6 4-8 5-12 2 2 2 4 2 5 4-3 5-8 5-14z"/>
<path class="f3" d="M20 26c1 4 5 6 5 11a5.5 5.5 0 0 1-11 0c0-4 2-4 3-7l1 2c2-1 2-3 2-6z"/></svg>`;

const FONT = ["Noto Sans Regular"];
const width = (a: number, b: number): any => ["interpolate", ["exponential", 1.5], ["zoom"], 11, a, 17, b];
const name: any = ["coalesce", ["get", "name:fr"], ["get", "name"]];

const INK = "#292421";
const isClass = (...names: string[]): any => ["in", ["get", "class"], ["literal", names]];
const label = (color: string) => ({ "text-color": color, "text-halo-color": INK, "text-halo-width": 1.5 });

// Fond OpenFreeMap (données OpenStreetMap), dessiné avec nos couleurs.
const style: StyleSpecification = {
  version: 8,
  projection: { type: "globe" },
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: { osm: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
  layers: [
    { id: "land", type: "background", paint: { "background-color": "#342e2a" } },
    { id: "green", type: "fill", source: "osm", "source-layer": "landcover", filter: isClass("wood", "grass"), paint: { "fill-color": "#35402f" } },
    { id: "park", type: "fill", source: "osm", "source-layer": "park", minzoom: 9, paint: { "fill-color": "#35402f" } },
    { id: "water", type: "fill", source: "osm", "source-layer": "water", paint: { "fill-color": "#1d4650" } },
    { id: "building", type: "fill", source: "osm", "source-layer": "building", minzoom: 14, paint: { "fill-color": "#3e3732" } },
    { id: "minor", type: "line", source: "osm", "source-layer": "transportation", minzoom: 12.5, filter: isClass("minor", "service", "path"), paint: { "line-color": "#4b433d", "line-width": width(0.3, 6) } },
    { id: "major", type: "line", source: "osm", "source-layer": "transportation", minzoom: 7, filter: isClass("motorway", "trunk", "primary", "secondary", "tertiary"), layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#5a5049", "line-width": width(0.8, 12) } },
    { id: "border", type: "line", source: "osm", "source-layer": "boundary", filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]], paint: { "line-color": "#8a7a6d", "line-width": 1 } },
    { id: "street", type: "symbol", source: "osm", "source-layer": "transportation_name", minzoom: 14, layout: { "symbol-placement": "line", "text-field": name, "text-font": FONT, "text-size": 12 }, paint: label("#c3b5a8") },
    { id: "metro", type: "symbol", source: "osm", "source-layer": "poi", minzoom: 14, filter: ["all", ["==", ["get", "class"], "railway"], ["==", ["get", "subclass"], "subway"]], layout: { "text-field": ["concat", "M  ", name], "text-font": FONT, "text-size": 12, "text-max-width": 9 }, paint: label("#9fd0d8") },
    { id: "area", type: "symbol", source: "osm", "source-layer": "place", filter: isClass("suburb", "quarter", "neighbourhood"), minzoom: 12, maxzoom: 15, layout: { "text-field": name, "text-font": FONT, "text-size": 13, "text-max-width": 8 }, paint: label("#d9cbbd") },
    { id: "town", type: "symbol", source: "osm", "source-layer": "place", filter: isClass("town", "village"), minzoom: 8, maxzoom: 14, layout: { "text-field": name, "text-font": FONT, "text-size": 13 }, paint: label("#c3b5a8") },
    { id: "city", type: "symbol", source: "osm", "source-layer": "place", filter: isClass("city"), minzoom: 4, maxzoom: 12, layout: { "text-field": name, "text-font": FONT, "text-size": ["interpolate", ["linear"], ["zoom"], 4, 12, 10, 18], "symbol-sort-key": ["get", "rank"] }, paint: label("#fff8ef") },
    { id: "country", type: "symbol", source: "osm", "source-layer": "place", filter: isClass("country"), minzoom: 1, maxzoom: 7, layout: { "text-field": name, "text-font": FONT, "text-size": 13, "text-max-width": 7, "symbol-sort-key": ["get", "rank"] }, paint: label("#d9cbbd") },
  ],
};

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
  const map = new maplibregl.Map({
    container, style, ...(saved ?? { center: [10, 30], zoom: innerWidth < 760 ? 1 : 1.9 }),
    minZoom: 0.8, maxZoom: 18, dragRotate: false, pitchWithRotate: false, attributionControl: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: false }), "bottom-left");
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
  map.on("moveend", () => {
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
      m.label.textContent = many ? String(list.length) : f.title;
      m.el.setAttribute("aria-label", many ? `${list.length} flammes, zoomer` : `${f.title}, ${f.taken} sur ${f.places} places prises`);
      // Le feu grandit quand les gens rejoignent.
      m.el.style.setProperty("--size", String(many ? 1.4 : 0.8 + 0.6 * (f.taken / f.places)));
      m.el.classList.toggle("selected", f.id === selected);
      m.el.classList.toggle("mine", !many && (f.is_host || f.my_status === "accepted"));
    }
    for (const [key, m] of markers) if (!seen.has(key)) { m.marker.remove(); markers.delete(key); }
  }

  return {
    remove: () => map.remove(),
    box,
    zoom: () => map.getZoom(),
    hadView: !!saved,
    render(flames: Flame[], selected: string | null) { last = { flames, selected }; draw(); },
    fly: (lng: number, lat: number, zoom: number) => map.flyTo({ center: [lng, lat], zoom, maxDuration: 3500 }),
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
      const phone = innerWidth < 760;
      map[Math.abs(map.getZoom() - minZoom) > 5 ? "flyTo" : "easeTo"]({
        center: [lng, lat], zoom: Math.max(map.getZoom(), minZoom), duration: Math.abs(map.getZoom() - minZoom) > 5 ? 2200 : 600,
        offset: phone ? [0, -innerHeight * 0.27] : [-200, 0],
      });
    },
  };
}
