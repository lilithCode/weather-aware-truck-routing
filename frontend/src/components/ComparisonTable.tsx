import { memo } from "react";
import { hoursAndMinutes, miles } from "../lib/format";
import type { Factor, Plan, Route } from "../types";

/** The same order the server ranks by. */
const RULES: { factor: Factor; label: string; value: (route: Route) => string }[] = [
  {
    factor: "no_travel_miles",
    label: "No Travel miles",
    value: (r) => miles(r.risk_miles.no_travel),
  },
  { factor: "severe_miles", label: "Severe miles", value: (r) => miles(r.risk_miles.severe) },
  { factor: "high_miles", label: "High miles", value: (r) => miles(r.risk_miles.high) },
  {
    factor: "average_risk",
    label: "Average risk, 0 to 4",
    value: (r) => r.average_risk.toFixed(2),
  },
  { factor: "travel_time", label: "Driving time, h:min", value: (r) => hoursAndMinutes(r.seconds) },
];

export default memo(ComparisonTable);

function ComparisonTable({ plan }: { plan: Plan }) {
  return (
    <section className="block">
      <h3>How the routes compare</h3>
      <p>The first row where two routes differ decides which one is better.</p>
      <table className="compare">
        <thead>
          <tr>
            <td />
            {plan.routes.map((route) => (
              <th key={route.id} scope="col">
                {route.id}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {RULES.map(({ factor, label, value }) => (
            <tr key={factor} className={factor === plan.recommendation.factor ? "is-deciding" : ""}>
              <th scope="row">{label}</th>
              {plan.routes.map((route) => (
                <td key={route.id}>{value(route)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
