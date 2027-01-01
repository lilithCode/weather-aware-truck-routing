import { useEffect, useState } from "react";
import { loadHeatmap } from "../api";
import type { Heatmap, Plan } from "../types";

export interface HeatmapState {
  /** The plan this result belongs to, so an old heatmap is never drawn on a new trip. */
  plan: Plan;
  heatmap?: Heatmap;
  error?: string;
}

/** Loads the heatmap after the routes are on screen. */
export function useHeatmap(plan: Plan | null) {
  const [state, setState] = useState<HeatmapState | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!plan) return;
    const controller = new AbortController();
    setState(null);
    loadHeatmap(plan, controller.signal)
      .then((heatmap) => setState({ plan, heatmap }))
      .catch((error: Error) => {
        if (!controller.signal.aborted) setState({ plan, error: error.message });
      });
    return () => controller.abort();
  }, [plan, attempt]);

  const current = state?.plan === plan ? state : null;
  return {
    heatmap: current?.heatmap ?? null,
    error: current?.error ?? null,
    loading: plan !== null && current === null,
    retry: () => setAttempt((n) => n + 1),
  };
}
