import type { FilterSpecification, GeoJSONSource, LngLatBoundsLike, Map } from "maplibre-gl";
import { RISKS } from "../lib/risk";
import type { LngLat, Plan, Route } from "../types";

export const CHECKPOINT_LAYERS = ["stops-other", "stops-selected"];
export const ROUTE_LAYERS = ["route-other", "route-selected"];
const EMPTY = { type: "FeatureCollection" as const, features: [] };

const riskColor = [
  "match",
  ["get", "risk"],
  ...RISKS.slice(1).flatMap(({ key, color }) => [key, color]),
  RISKS[0]!.color,
] as unknown as string;

/** Widths grow with the zoom level, so lines stay readable from state to street level. */
const byZoom = (far: number, near: number) =>
  ["interpolate", ["linear"], ["zoom"], 4, far, 10, near] as unknown as number;

export function addRouteLayers(map: Map, below: string | undefined): void {
  map.addSource("routes", { type: "geojson", data: EMPTY });
  map.addSource("stops", { type: "geojson", data: EMPTY });

  const line = (id: string, color: string, width: number, opacity = 1) =>
    map.addLayer(
      {
        id,
        type: "line",
        source: "routes",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": color, "line-width": width, "line-opacity": opacity },
      },
      below,
    );
  line("route-other-edge", "#ffffff", byZoom(4.5, 8));
  line("route-other", riskColor, byZoom(2.5, 5), 0.75);
  line("route-selected-edge", "#1d2327", byZoom(7, 12));
  line("route-selected", riskColor, byZoom(4, 8));

  const circle = (id: string, radius: number, edge: string, width: number) =>
    map.addLayer(
      {
        id,
        type: "circle",
        source: "stops",
        paint: {
          "circle-radius": radius,
          "circle-color": riskColor,
          "circle-stroke-color": edge,
          "circle-stroke-width": width,
        },
      },
      below,
    );
  circle("stops-other", byZoom(1.8, 5), "#ffffff", 1);
  circle("stops-selected", byZoom(4, 8), "#ffffff", 2);
}

export function showRoutes(map: Map, plan: Plan): void {
  map.getSource<GeoJSONSource>("routes")?.setData({
    type: "FeatureCollection",
    features: plan.routes.flatMap((route) =>
      route.checkpoints.map(({ risk, path }) => ({
        type: "Feature" as const,
        properties: { route: route.id, risk },
        geometry: { type: "LineString" as const, coordinates: path },
      })),
    ),
  });
  map.getSource<GeoJSONSource>("stops")?.setData({
    type: "FeatureCollection",
    features: plan.routes.flatMap((route) =>
      route.checkpoints.map(({ risk, lon, lat }, index) => ({
        type: "Feature" as const,
        properties: { route: route.id, risk, index },
        geometry: { type: "Point" as const, coordinates: [lon, lat] },
      })),
    ),
  });
}

export function highlightRoute(map: Map, routeId: string): void {
  const selected: FilterSpecification = ["==", ["get", "route"], routeId];
  const others: FilterSpecification = ["!=", ["get", "route"], routeId];
  for (const id of ["route-other-edge", "route-other", "stops-other"]) map.setFilter(id, others);
  for (const id of ["route-selected-edge", "route-selected", "stops-selected"]) {
    map.setFilter(id, selected);
  }
}

export function planBounds(plan: Plan): LngLatBoundsLike {
  const points = plan.routes.flatMap((route) => route.checkpoints.flatMap((c) => c.path));
  const lons = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}

/** The checkpoint that is furthest from the other routes, so letters do not overlap. */
export function badgePosition(route: Route, routes: Route[]): LngLat {
  const others = routes.filter((r) => r !== route).flatMap((r) => r.checkpoints);
  const middle = route.checkpoints[Math.floor(route.checkpoints.length / 2)]!;
  let best: LngLat = [middle.lon, middle.lat];
  let furthest = 0;
  for (const { lon, lat } of route.checkpoints) {
    const nearest = Math.min(...others.map((o) => Math.hypot(o.lon - lon, o.lat - lat)));
    if (others.length && nearest > furthest) {
      furthest = nearest;
      best = [lon, lat];
    }
  }
  return best;
}
