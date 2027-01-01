import "maplibre-gl/dist/maplibre-gl.css";
import { Map as MapLibreMap, Marker, NavigationControl, Popup, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import CheckpointDetails from "../components/CheckpointDetails";
import { duration, miles, shortName } from "../lib/format";
import { RISK } from "../lib/risk";
import { truckPosition } from "../lib/timeline";
import type { CheckpointRef, Heatmap, LayerKey, LngLat, Place, Plan } from "../types";
import { HeatLayer } from "./HeatLayer";
import {
  CHECKPOINT_LAYERS,
  ROUTE_LAYERS,
  addRouteLayers,
  badgePosition,
  highlightRoute,
  planBounds,
  showRoutes,
} from "./routeLayers";

setWorkerUrl(workerUrl);

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const UNITED_STATES: [number, number, number, number] = [-124.5, 25, -67, 49.3];

interface Props {
  plan: Plan | null;
  heatmap: Heatmap | null;
  selectedId: string | null;
  checkpoint: CheckpointRef | null;
  hour: number;
  layer: LayerKey;
  onSelectRoute: (id: string) => void;
  onSelectCheckpoint: (ref: CheckpointRef | null) => void;
}

export default function MapView(props: Props) {
  const { plan, heatmap, selectedId, checkpoint, hour, layer } = props;
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [failed, setFailed] = useState(false);
  const heat = useMemo(() => new HeatLayer(), []);
  const popupBody = useMemo(() => document.createElement("div"), []);
  const calmMotion = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)").matches, []);

  // Map events are attached once, so they read the newest callbacks from here.
  const callbacks = useRef(props);
  useEffect(() => {
    callbacks.current = props;
  });

  useEffect(() => {
    let created: MapLibreMap;
    try {
      created = new MapLibreMap({
        container: container.current!,
        style: STYLE_URL,
        bounds: UNITED_STATES,
        fitBoundsOptions: { padding: 20 },
        dragRotate: false,
        pitchWithRotate: false,
        attributionControl: { compact: true },
      });
    } catch {
      setFailed(true);
      return;
    }
    created.touchZoomRotate.disableRotation();
    created.addControl(new NavigationControl({ showCompass: false }), "top-right");

    // On small screens the map credit starts closed, behind its info button.
    created.once("load", () => {
      if (created.getContainer().clientWidth > 700) return;
      created
        .getContainer()
        .querySelector(".maplibregl-ctrl-attrib")
        ?.classList.remove("maplibregl-compact-show");
    });

    // Do not wait for every map tile. The routes matter more.
    created.once("style.load", () => {
      const layers = created.getStyle().layers;
      const firstLabel = layers.find((l) => l.type === "symbol")?.id;
      // Place names stay on top of the routes, and road shields go below them.
      const placeNames = layers.find((l) => l.id.startsWith("label_"))?.id;
      created.addLayer(heat, firstLabel);
      addRouteLayers(created, placeNames);
      setMap(created);
    });

    created.on("click", (event) => {
      const { x, y } = event.point;
      const near: [[number, number], [number, number]] = [
        [x - 8, y - 8],
        [x + 8, y + 8],
      ];
      if (!created.getLayer("stops-selected")) return;
      const [stop] = created.queryRenderedFeatures(near, {
        layers: [...CHECKPOINT_LAYERS].reverse(),
      });
      if (stop) {
        const { route, index } = stop.properties as { route: string; index: number };
        callbacks.current.onSelectCheckpoint({ routeId: route, index });
        return;
      }
      const [line] = created.queryRenderedFeatures(near, { layers: [...ROUTE_LAYERS].reverse() });
      if (line) callbacks.current.onSelectRoute(line.properties.route as string);
    });
    for (const id of [...CHECKPOINT_LAYERS, ...ROUTE_LAYERS]) {
      created.on("mouseenter", id, () => (created.getCanvas().style.cursor = "pointer"));
      created.on("mouseleave", id, () => (created.getCanvas().style.cursor = ""));
    }
    return () => {
      setMap(null);
      created.remove();
    };
  }, [heat]);

  // A new plan: draw the routes and heatmap, place the markers and zoom to the trip.
  useEffect(() => {
    if (!map || !plan) return;
    showRoutes(map, plan);
    map.resize();
    map.fitBounds(planBounds(plan), {
      padding: { top: 64, bottom: 88, left: 72, right: 72 },
      duration: calmMotion ? 0 : 900,
    });

    const markers = [
      placeMarker(map, plan.origin, "From", plan.destination),
      placeMarker(map, plan.destination, "To", plan.origin),
      ...plan.routes.map((route) => {
        const badge = document.createElement("button");
        badge.className = "map-badge";
        badge.append(
          textSpan("map-badge-letter", route.id),
          textSpan("map-badge-time", duration(route.seconds)),
          textSpan("map-badge-facts", `${miles(route.miles)} mi, ${RISK[route.worst_risk].label}`),
        );
        badge.style.setProperty("--risk", RISK[route.worst_risk].color);
        badge.dataset.route = route.id;
        badge.setAttribute("aria-label", `Show route ${route.id}`);
        badge.addEventListener("click", (event) => {
          event.stopPropagation();
          callbacks.current.onSelectRoute(route.id);
        });
        return new Marker({ element: badge })
          .setLngLat(badgePosition(route, plan.routes))
          .addTo(map);
      }),
    ];
    return () => markers.forEach((marker) => marker.remove());
  }, [map, plan, calmMotion]);

  useEffect(() => {
    if (!map || !selectedId) return;
    highlightRoute(map, selectedId);
    map
      .getContainer()
      .querySelectorAll<HTMLElement>(".map-badge")
      .forEach((badge) => {
        badge.classList.toggle("is-selected", badge.dataset.route === selectedId);
      });
  }, [map, plan, selectedId]);

  useEffect(() => heat.setHeatmap(heatmap, plan?.routes ?? []), [heat, heatmap, plan]);
  useEffect(() => heat.setHour(hour), [heat, hour]);
  useEffect(() => heat.setLayer(layer), [heat, layer]);

  const truck = useMemo(() => {
    const element = document.createElement("div");
    element.className = "map-truck";
    element.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 6h12v10H2zM15 9h4l3 4v3h-7z"/><circle cx="6.5" cy="17" r="2"/><circle cx="17.5" cy="17" r="2"/></svg>';
    return new Marker({ element });
  }, []);
  const route = plan?.routes.find((r) => r.id === selectedId) ?? null;
  useEffect(() => {
    const position = plan && route ? truckPosition(route, plan.departure, hour) : null;
    if (map && position) truck.setLngLat(position).addTo(map);
    else truck.remove();
  }, [map, plan, route, hour, truck]);

  const open = checkpoint
    ? plan?.routes.find((r) => r.id === checkpoint.routeId)?.checkpoints[checkpoint.index]
    : undefined;
  useEffect(() => {
    if (!map || !open) return;
    const at: LngLat = [open.lon, open.lat];
    const popup = new Popup({ offset: 12, maxWidth: "260px", focusAfterOpen: false })
      .setLngLat(at)
      .setDOMContent(popupBody)
      .addTo(map);
    const close = () => callbacks.current.onSelectCheckpoint(null);
    popup.on("close", close);
    if (!map.getBounds().contains(at)) map.easeTo({ center: at, duration: calmMotion ? 0 : 500 });
    return () => {
      popup.off("close", close);
      popup.remove();
    };
  }, [map, open, popupBody, calmMotion]);

  return (
    <div className="map" ref={container} role="region" aria-label="Map of the routes">
      {failed && (
        <p className="map-failed">The map needs WebGL. Turn it on in your browser settings.</p>
      )}
      {open && createPortal(<CheckpointDetails checkpoint={open} />, popupBody)}
    </div>
  );
}

function textSpan(className: string, text: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = text;
  return span;
}

/** The label sits on the side facing away from the trip, so it never covers the route. */
function placeMarker(map: MapLibreMap, place: Place, kind: string, other: Place): Marker {
  const above = place.lat >= other.lat;
  const element = document.createElement("div");
  element.className = "map-place";
  element.textContent = `${kind} ${shortName(place.label)}`;
  return new Marker({ element, anchor: above ? "bottom" : "top", offset: [0, above ? -12 : 12] })
    .setLngLat([place.lon, place.lat])
    .addTo(map);
}
