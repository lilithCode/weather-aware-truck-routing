import { memo } from "react";
import { clock, duration, miles } from "../lib/format";
import { RISK, RISKS } from "../lib/risk";
import type { CheckpointRef, Plan, Route } from "../types";
import RiskTag from "./RiskTag";
import RoadShield from "./RoadShield";

interface Props {
  plan: Plan;
  selectedId: string;
  onSelect: (id: string) => void;
  onSelectCheckpoint: (ref: CheckpointRef) => void;
}

export default memo(RouteList);

function RouteList({ plan, selectedId, onSelect, onSelectCheckpoint }: Props) {
  return (
    <section aria-label="Routes">
      <p className="routes-note">Route colors show the weather at the time the truck gets there.</p>
      <ul className="routes">
        {plan.routes.map((route) => (
          <li key={route.id} className={route.id === selectedId ? "route is-selected" : "route"}>
            <button
              type="button"
              className="route-main"
              aria-pressed={route.id === selectedId}
              onClick={() => onSelect(route.id)}
            >
              <span className="letter">{route.id}</span>
              <span className="shields">
                {route.roads.map((road) => (
                  <RoadShield key={road.system + road.number} road={road} />
                ))}
              </span>
              <span className="route-time">{duration(route.seconds)}</span>
              <span className="route-facts">
                {miles(route.miles)} mi, arrives {clock(route.arrival, plan.destination.timezone)}
              </span>
              <span className="route-risk">{summary(route)}</span>
            </button>
            <div className="strip" role="group" aria-label={`Risk along route ${route.id}`}>
              {route.checkpoints.map((stop, index) => (
                <button
                  key={stop.mile}
                  type="button"
                  tabIndex={-1}
                  title={`Mile ${miles(stop.mile)}: ${RISK[stop.risk].label}`}
                  style={{
                    flexGrow: Math.max(stop.end_mile - stop.start_mile, 0.1),
                    background: RISK[stop.risk].color,
                  }}
                  onClick={() => onSelectCheckpoint({ routeId: route.id, index })}
                />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** For example "12 mi Severe, 50 mi High", worst first. */
function summary(route: Route) {
  const risky = RISKS.slice(1)
    .reverse()
    .filter(({ key }) => route.risk_miles[key] > 0);
  if (!risky.length) return <RiskTag risk="low" />;
  return risky.map(({ key }) => (
    <span key={key} className="risk-amount">
      <RiskTag risk={key} /> {miles(route.risk_miles[key])} mi
    </span>
  ));
}
