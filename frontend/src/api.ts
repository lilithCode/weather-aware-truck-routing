import type { Heatmap, Place, Plan, TripRequest } from "./types";

const OFFLINE = "The server could not be reached. Check your connection and try again.";

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, options);
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    throw new Error(OFFLINE);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) throw new Error(body?.error ?? OFFLINE);
  return body as T;
}

export async function searchPlaces(query: string, signal: AbortSignal): Promise<Place[]> {
  const url = `/api/places?q=${encodeURIComponent(query)}`;
  return (await request<{ places: Place[] }>(url, { signal })).places;
}

function post<T>(url: string, body: unknown, signal: AbortSignal): Promise<T> {
  return request<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export function planTrip(trip: TripRequest, signal: AbortSignal): Promise<Plan> {
  return post("/api/trips", trip, signal);
}

export function loadHeatmap(plan: Plan, signal: AbortSignal): Promise<Heatmap> {
  const { departure, load_lb, routes } = plan;
  const paths = routes.map((route) => route.checkpoints.map(({ lat, lon }) => [lat, lon]));
  return post("/api/heatmap", { paths, departure, load_lb }, signal);
}
