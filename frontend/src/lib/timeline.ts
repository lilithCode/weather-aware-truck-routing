import type { LngLat, RiskKey, Route } from "../types";

export const FORECAST_HOURS = 48;
const HOUR_MS = 3_600_000;

export interface Stretch {
  risk: RiskKey;
  /** Hours after departure. */
  from: number;
  to: number;
}

/** When the truck is in each level of risk, with equal neighbors joined. */
export function riskOverTime(route: Route, departure: string): Stretch[] {
  const start = Date.parse(departure);
  const hours = route.checkpoints.map((c) => (Date.parse(c.eta) - start) / HOUR_MS);
  const stretches: Stretch[] = [];
  route.checkpoints.forEach((checkpoint, i) => {
    const now = hours[i]!;
    const from = i ? (hours[i - 1]! + now) / 2 : 0;
    const to = i < hours.length - 1 ? (now + hours[i + 1]!) / 2 : now;
    const last = stretches.at(-1);
    if (last?.risk === checkpoint.risk) last.to = to;
    else stretches.push({ risk: checkpoint.risk, from, to });
  });
  return stretches;
}

/** Where the truck is at an hour after departure, and null once it has arrived. */
export function truckPosition(route: Route, departure: string, hour: number): LngLat | null {
  const now = Date.parse(departure) + hour * HOUR_MS;
  const stops = route.checkpoints;
  const next = stops.findIndex((stop) => Date.parse(stop.eta) > now);
  if (next === -1) return null;
  const after = stops[next]!;
  const before = stops[Math.max(next - 1, 0)]!;
  const gap = Date.parse(after.eta) - Date.parse(before.eta);
  const share = gap ? (now - Date.parse(before.eta)) / gap : 0;
  return pointAtMile(route, before.mile + (after.mile - before.mile) * share);
}

function pointAtMile(route: Route, mile: number): LngLat {
  const leg = route.checkpoints.find((c) => mile <= c.end_mile) ?? route.checkpoints.at(-1)!;
  const span = leg.end_mile - leg.start_mile;
  const lengths = leg.path.slice(1).map((point, i) => length(leg.path[i]!, point));
  const total = lengths.reduce((sum, value) => sum + value, 0);
  let left = span ? ((mile - leg.start_mile) / span) * total : 0;
  for (let i = 0; i < lengths.length; i++) {
    const size = lengths[i]!;
    if (left <= size && size > 0) {
      const [x1, y1] = leg.path[i]!;
      const [x2, y2] = leg.path[i + 1]!;
      return [x1 + ((x2 - x1) * left) / size, y1 + ((y2 - y1) * left) / size];
    }
    left -= size;
  }
  return leg.path.at(-1)!;
}

function length([x1, y1]: LngLat, [x2, y2]: LngLat): number {
  return Math.hypot((x2 - x1) * Math.cos((y1 * Math.PI) / 180), y2 - y1);
}
