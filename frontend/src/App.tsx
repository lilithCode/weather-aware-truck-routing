import { Suspense, lazy, useCallback, useRef, useState } from "react";
import { planTrip } from "./api";
import CheckpointTable from "./components/CheckpointTable";
import ComparisonTable from "./components/ComparisonTable";
import GuideSign from "./components/GuideSign";
import RouteList from "./components/RouteList";
import Timeline from "./components/Timeline";
import TripForm from "./components/TripForm";
import { clock, shortName } from "./lib/format";
import { useHeatmap } from "./lib/useHeatmap";
import type { CheckpointRef, LayerKey, Plan, TripRequest } from "./types";

// The map library is large, so the form is usable before it has loaded.
const MapView = lazy(() => import("./map/MapView"));

export default function App() {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [checkpoint, setCheckpoint] = useState<CheckpointRef | null>(null);
  const [hour, setHour] = useState(0);
  const [layer, setLayer] = useState<LayerKey>("risk");
  const heat = useHeatmap(plan);
  const pending = useRef<AbortController>(null);
  const panel = useRef<HTMLElement>(null);

  const findRoutes = useCallback(async (trip: TripRequest) => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(null);
    try {
      const result = await planTrip(trip, controller.signal);
      setPlan(result);
      setSelectedId(result.recommendation.route_id ?? result.routes[0]!.id);
      setCheckpoint(null);
      setHour(0);
      setEditing(false);
      panel.current?.scrollTo({ top: 0 });
    } catch (problem) {
      if (controller.signal.aborted) return;
      setError((problem as Error).message);
    }
    setBusy(false);
  }, []);

  const selectRoute = useCallback((id: string) => {
    setSelectedId(id);
    setCheckpoint(null);
  }, []);
  const selectCheckpoint = useCallback((ref: CheckpointRef | null) => {
    if (ref) setSelectedId(ref.routeId);
    setCheckpoint(ref);
  }, []);

  const route = plan?.routes.find((r) => r.id === selectedId);

  return (
    <div className={plan ? "app has-plan" : "app"}>
      <aside className="panel" ref={panel}>
        <header className="brand">
          <h1>Clear Haul</h1>
          {!plan && <p>Compare three truck routes by the weather you will meet on the way.</p>}
        </header>

        {plan && !editing && (
          <div className="trip">
            <p>
              <strong>
                {shortName(plan.origin.label)} to {shortName(plan.destination.label)}
              </strong>
              <span>
                Leaves {clock(plan.departure, plan.timezone, true)} with{" "}
                {plan.load_lb.toLocaleString("en-US")} lb
              </span>
            </p>
            <button type="button" onClick={() => setEditing(true)}>
              Change trip
            </button>
          </div>
        )}
        {/* Hidden instead of removed, so the form keeps what was typed. */}
        <div hidden={!editing}>
          <TripForm busy={busy} showExamples={!plan} onSubmit={findRoutes} />
        </div>

        <div aria-live="polite">
          {busy && (
            <p className="working">
              Getting three truck routes and the forecast at every checkpoint. Most trips take a few
              seconds. Cross-country trips can take 20.
            </p>
          )}
          {error && (
            <p className="alert" role="alert">
              {error}
            </p>
          )}
        </div>

        {plan && route && (
          <div className={busy ? "results is-stale" : "results"}>
            <GuideSign plan={plan} />
            {plan.note && <p className="note">{plan.note}</p>}
            {plan.routes.length < 3 && (
              <p className="note">
                Only {plan.routes.length} sensible{" "}
                {plan.routes.length === 1 ? "route was" : "routes were"} found for this trip.
              </p>
            )}
            <RouteList
              plan={plan}
              selectedId={route.id}
              onSelect={selectRoute}
              onSelectCheckpoint={selectCheckpoint}
            />
            <ComparisonTable plan={plan} />
            <CheckpointTable
              route={route}
              activeIndex={checkpoint?.routeId === route.id ? checkpoint.index : null}
              onSelect={selectCheckpoint}
            />
          </div>
        )}
      </aside>

      <main className="stage">
        <Suspense fallback={<div className="map" />}>
          <MapView
            plan={plan}
            heatmap={heat.heatmap}
            selectedId={selectedId}
            checkpoint={checkpoint}
            hour={hour}
            layer={layer}
            onSelectRoute={selectRoute}
            onSelectCheckpoint={selectCheckpoint}
          />
        </Suspense>
        {heat.loading && <p className="heat-status">Loading the heatmap</p>}
        {heat.error && (
          <p className="heat-status" role="alert">
            The heatmap did not load. {heat.error}
            <button type="button" onClick={heat.retry}>
              Try again
            </button>
          </p>
        )}
        {plan && route && (
          <Timeline
            plan={plan}
            route={route}
            hour={hour}
            layer={layer}
            onHourChange={setHour}
            onLayerChange={setLayer}
          />
        )}
      </main>
    </div>
  );
}
