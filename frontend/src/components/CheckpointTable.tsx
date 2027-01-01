import { memo, useEffect, useRef } from "react";
import { clock, miles } from "../lib/format";
import type { CheckpointRef, Route } from "../types";
import RiskTag from "./RiskTag";

interface Props {
  route: Route;
  activeIndex: number | null;
  onSelect: (ref: CheckpointRef) => void;
}

export default memo(CheckpointTable);

function CheckpointTable({ route, activeIndex, onSelect }: Props) {
  const activeRow = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    activeRow.current?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <section className="block">
      <h3>Checkpoints on route {route.id}</h3>
      <p>Weather at the time the truck gets there. Times are local to each checkpoint.</p>
      <table className="stops">
        <thead>
          <tr>
            <th scope="col">Mile</th>
            <th scope="col">Arrives</th>
            <th scope="col">Wind</th>
            <th scope="col">Rain</th>
            <th scope="col">Snow</th>
            <th scope="col">Risk</th>
          </tr>
        </thead>
        <tbody>
          {route.checkpoints.map((stop, index) => (
            <tr
              key={stop.mile}
              ref={index === activeIndex ? activeRow : undefined}
              className={index === activeIndex ? "is-active" : ""}
              onClick={() => onSelect({ routeId: route.id, index })}
            >
              <td>
                <button type="button" aria-label={`Show mile ${miles(stop.mile)} on the map`}>
                  {miles(stop.mile)}
                </button>
              </td>
              <td>{clock(stop.eta, stop.timezone)}</td>
              <td>{stop.wind_mph}</td>
              <td>{stop.rain_in_hr ? stop.rain_in_hr.toFixed(2) : "0"}</td>
              <td>{stop.snow_in_hr ? stop.snow_in_hr.toFixed(2) : "0"}</td>
              <td>
                <RiskTag risk={stop.risk} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Wind in mph. Rain and snow in inches per hour.</p>
    </section>
  );
}
