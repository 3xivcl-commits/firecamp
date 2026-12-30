import maplibregl, { type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { PARIS, type Flame } from "../../shared/model.ts";

const FLAME = `<span class="glow"></span><svg viewBox="0 0 40 50" aria-hidden="true">
<path class="f1" d="M21 1c3 9 15 15 15 30a16 16 0 0 1-32 2c0-7 4-10 6-16 2 3 3 5 3 8 6-5 9-13 8-24z"/>
<path class="f2" d="M21 13c1 7 10 10 10 20a11 11 0 0 1-22 1c0-6 4-8 5-12 2 2 2 4 2 5 4-3 5-8 5-14z"/>
<path class="f3" d="M20 26c1 4 5 6 5 11a5.5 5.5 0 0 1-11 0c0-4 2-4 3-7l1 2c2-1 2-3 2-6z"/></svg>`;

const FONT = ["Noto Sans Regular"];
const width = (a: number, b: number): any => ["interpolate", ["exponential", 1.5], ["zoom"], 11, a, 17, b];
const name: any = ["coalesce", ["get", "name:fr"], ["get", "name"]];

// Fond OpenFreeMap (données OpenStreetMap), dessiné avec nos couleurs. Le contour de Paris est
// embarqué dans le site : si les tuiles ne répondent pas, on voit encore la ville et les flammes.
const style: StyleSpecification = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    osm: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    paris: {
      type: "geojson",
      data: { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [PARIS] } },
    },
    outside: {
      type: "geojson",
      data: {
        type: "Feature", properties: {},
        geometry: { type: "Polygon", coordinates: [[[-20, 30], [30, 30], [30, 65], [-20, 65], [-20, 30]], PARIS] },
      },
    },
  },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#1f1b19" } },
    { id: "paris", type: "fill", source: "paris", paint: { "fill-color": "#342e2a" } },
    { id: "green", type: "fill", source: "osm", "source-layer": "landcover", filter: ["in", ["get", "class"], ["literal", ["wood", "grass"]]], paint: { "fill-color": "#35402f" } },
    { id: "park", type: "fill", source: "osm", "source-layer": "park", paint: { "fill-color": "#35402f" } },
    { id: "water", type: "fill", source: "osm", "source-layer": "water", paint: { "fill-color": "#1d4650" } },
    { id: "building", type: "fill", source: "osm", "source-layer": "building", minzoom: 14, paint: { "fill-color": "#3e3732" } },
    { id: "minor", type: "line", source: "osm", "source-layer": "transportation", minzoom: 12.5, filter: ["in", ["get", "class"], ["literal", ["minor", "service", "path"]]], paint: { "line-color": "#4b433d", "line-width": width(0.3, 6) } },
    { id: "major", type: "line", source: "osm", "source-layer": "transportation", filter: ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary", "tertiary"]]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#5a5049", "line-width": width(0.8, 12) } },
    { id: "outside", type: "fill", source: "outside", paint: { "fill-color": "#1f1b19", "fill-opacity": 0.72 } },
    { id: "edge", type: "line", source: "paris", paint: { "line-color": "#8a7a6d", "line-width": 1.5 } },
    { id: "street", type: "symbol", source: "osm", "source-layer": "transportation_name", minzoom: 14, layout: { "symbol-placement": "line", "text-field": name, "text-font": FONT, "text-size": 12 }, paint: { "text-color": "#c3b5a8", "text-halo-color": "#292421", "text-halo-width": 1.5 } },
    { id: "metro", type: "symbol", source: "osm", "source-layer": "poi", minzoom: 14, filter: ["all", ["==", ["get", "class"], "railway"], ["==", ["get", "subclass"], "subway"]], layout: { "text-field": ["concat", "M  ", name], "text-font": FONT, "text-size": 12, "text-max-width": 9 }, paint: { "text-color": "#9fd0d8", "text-halo-color": "#292421", "text-halo-width": 1.5 } },
    { id: "area", type: "symbol", source: "osm", "source-layer": "place", filter: ["in", ["get", "class"], ["literal", ["suburb", "quarter", "neighbourhood"]]], minzoom: 12, maxzoom: 15, layout: { "text-field": name, "text-font": FONT, "text-size": 13, "text-max-width": 8 }, paint: { "text-color": "#d9cbbd", "text-halo-color": "#292421", "text-halo-width": 1.5 } },
  ],
};

export type ParisMap = ReturnType<typeof createMap>;

export function createMap(container: HTMLElement, on: { flame(id: string): void; point(lng: number, lat: number): void }) {
  const lngs = PARIS.map((p) => p[0]), lats = PARIS.map((p) => p[1]);
  const [w, s, e, n] = [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
  const map = new maplibregl.Map({
    container, style,
    bounds: innerWidth < 760 ? [2.27, 48.815, 2.42, 48.902] : [w, s, e, n],
    fitBoundsOptions: { padding: innerWidth < 760 ? 0 : { top: 90, bottom: 40, left: 40, right: 40 } },
    maxBounds: [w - 0.35, s - 0.2, e + 0.35, n + 0.2],
    minZoom: 10, maxZoom: 18, dragRotate: false, pitchWithRotate: false, attributionControl: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: false }), "bottom-left");
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
  map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true } }), "bottom-right");
  map.on("click", (ev) => on.point(ev.lngLat.lng, ev.lngLat.lat));
  const zoom = () => container.classList.toggle("near", map.getZoom() >= 13);
  map.on("zoom", zoom);

  const markers = new Map<string, { marker: maplibregl.Marker; el: HTMLButtonElement; label: HTMLElement }>();
  let draft: maplibregl.Marker | null = null;

  return {
    remove: () => map.remove(),
    render(flames: Flame[], selected: string | null) {
      const seen = new Set(flames.map((f) => f.id));
      for (const [id, m] of markers) if (!seen.has(id)) { m.marker.remove(); markers.delete(id); }
      for (const f of flames) {
        let m = markers.get(f.id);
        if (!m) {
          const el = document.createElement("button");
          el.innerHTML = FLAME;
          el.type = "button";
          el.style.setProperty("--delay", `${-Math.random() * 3}s`);
          const label = el.appendChild(document.createElement("span"));
          label.className = "label";
          el.addEventListener("click", (ev) => { ev.stopPropagation(); on.flame(f.id); });
          el.classList.add("flame");
          m = { el, label, marker: new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([f.lng, f.lat]).addTo(map) };
          markers.set(f.id, m);
        }
        m.marker.setLngLat([f.lng, f.lat]);
        m.label.textContent = f.title;
        m.el.setAttribute("aria-label", `${f.title}, ${f.taken} sur ${f.places} places prises`);
        // Le feu grandit quand les gens rejoignent.
        m.el.style.setProperty("--size", String(0.8 + 0.6 * (f.taken / f.places)));
        m.el.classList.toggle("selected", f.id === selected);
        m.el.classList.toggle("mine", f.is_host || f.my_status === "accepted");
      }
    },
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
      map.easeTo({
        center: [lng, lat], zoom: Math.max(map.getZoom(), minZoom), duration: 600,
        offset: phone ? [0, -innerHeight * 0.27] : [-200, 0],
      });
    },
  };
}
