import { memo } from "react";
import { clock, duration, miles, shortName } from "../lib/format";
import type { Plan } from "../types";
import RoadShield from "./RoadShield";

/** The answer, drawn like the sign a driver would see over the highway. */
export default memo(GuideSign);

function GuideSign({ plan }: { plan: Plan }) {
  const { recommendation, destination } = plan;
  const route = plan.routes.find((r) => r.id === recommendation.route_id);
  return (
    <section className={route ? "sign" : "sign is-closed"} aria-label="Recommendation">
      {route && <p className="sign-tab">Route {route.id}</p>}
      <div className="sign-face">
        <h2>{recommendation.title}</h2>
        {route && (
          <>
            {route.roads.length > 0 && (
              <p className="shields">
                {route.roads.map((road) => (
                  <RoadShield key={road.system + road.number} road={road} />
                ))}
              </p>
            )}
            <dl>
              <dt>{shortName(destination.label)}</dt>
              <dd>{miles(route.miles)} mi</dd>
              <dt>Driving</dt>
              <dd>{duration(route.seconds)}</dd>
              <dt>Arrive</dt>
              <dd>{clock(route.arrival, destination.timezone, true)}</dd>
            </dl>
          </>
        )}
        {!route && <p>{recommendation.reason}</p>}
      </div>
      {route && <p className="sign-reason">{recommendation.reason}</p>}
    </section>
  );
}
