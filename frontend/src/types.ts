export type RiskKey = "low" | "moderate" | "high" | "severe" | "no_travel";
export type LayerKey = "risk" | "wind" | "rain" | "snow";
export type Interval = 10 | 25 | 50;
export type LngLat = [lon: number, lat: number];

export interface Place {
  label: string;
  lat: number;
  lon: number;
  timezone: string;
}

export interface TripRequest {
  origin: Place;
  destination: Place;
  /** Local time at the origin, without an offset. */
  departure: string;
  load_lb: number;
  interval: Interval;
}

export interface Road {
  system: string;
  number: string;
}

export interface Checkpoint {
  mile: number;
  lat: number;
  lon: number;
  eta: string;
  timezone: string;
  wind_mph: number;
  gust_mph: number;
  rain_in_hr: number;
  snow_in_hr: number;
  risk: RiskKey;
  reason: string;
  start_mile: number;
  end_mile: number;
  path: LngLat[];
}

export interface Route {
  id: string;
  roads: Road[];
  miles: number;
  seconds: number;
  arrival: string;
  can_travel: boolean;
  worst_risk: RiskKey;
  average_risk: number;
  risk_miles: Record<RiskKey, number>;
  checkpoints: Checkpoint[];
}

export type Factor =
  "no_travel_miles" | "severe_miles" | "high_miles" | "average_risk" | "travel_time";

export interface Heatmap {
  south: number;
  west: number;
  step: number;
  rows: number;
  cols: number;
  corridor_miles: number;
  cells: number[];
  /** frames[layer][hour][cell], ten per risk level. */
  frames: Record<LayerKey, number[][]>;
}

export interface Plan {
  origin: Place;
  destination: Place;
  departure: string;
  timezone: string;
  load_lb: number;
  interval: Interval;
  note: string | null;
  recommendation: {
    route_id: string | null;
    factor: Factor | null;
    title: string;
    reason: string;
  };
  routes: Route[];
}

export interface CheckpointRef {
  routeId: string;
  index: number;
}
