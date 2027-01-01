import { useEffect, useMemo, useRef, useState } from "react";
import { clock } from "../lib/format";
import { LAYERS, RISK, RISKS } from "../lib/risk";
import { FORECAST_HOURS, riskOverTime } from "../lib/timeline";
import type { LayerKey, Plan, Route } from "../types";

const HOURS_PER_SECOND = 5;
const HOUR_MS = 3_600_000;

interface Props {
  plan: Plan;
  route: Route;
  hour: number;
  layer: LayerKey;
  onHourChange: (hour: number) => void;
  onLayerChange: (layer: LayerKey) => void;
}

export default function Timeline({ plan, route, hour, layer, onHourChange, onLayerChange }: Props) {
  const [playing, setPlaying] = useState(false);
  const start = Date.parse(plan.departure);
  const stretches = useMemo(() => riskOverTime(route, plan.departure), [route, plan.departure]);
  const ticks = useMemo(() => sixHourTicks(start, plan.timezone), [start, plan.timezone]);

  const current = useRef(hour);
  useEffect(() => {
    current.current = hour;
  }, [hour]);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const next = Math.min(
        current.current + ((now - last) / 1000) * HOURS_PER_SECOND,
        FORECAST_HOURS,
      );
      last = now;
      onHourChange(next);
      if (next >= FORECAST_HOURS) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, onHourChange]);

  function togglePlay() {
    if (!playing && hour >= FORECAST_HOURS) onHourChange(0);
    setPlaying(!playing);
  }

  const { limits, unit } = LAYERS.find((l) => l.key === layer)!;
  const time = clock(start + hour * HOUR_MS, plan.timezone, true);
  const offset =
    hour < 0.05 ? "At departure" : `${hour.toFixed(hour % 1 ? 1 : 0)} h after departure`;

  return (
    <section className="timeline" aria-label="Forecast">
      <div className="timeline-top">
        <button
          type="button"
          className="play"
          onClick={togglePlay}
          aria-label={playing ? "Pause forecast" : "Play forecast"}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d={playing ? "M5 3h4v14H5zM11 3h4v14h-4z" : "M5 3l12 7-12 7z"} />
          </svg>
        </button>
        <p className="timeline-now">
          <strong>{time}</strong>
          <span>{offset}</span>
        </p>
        <fieldset className="choices layers">
          <legend className="sr-only">Heatmap layer</legend>
          {LAYERS.map(({ key, label }) => (
            <label key={key}>
              <input
                type="radio"
                name="layer"
                checked={layer === key}
                onChange={() => onLayerChange(key)}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      </div>

      <div className="slider">
        <div className="slider-track" aria-hidden="true">
          {stretches
            .filter(({ from }) => from < FORECAST_HOURS)
            .map(({ risk, from, to }) => (
              <span
                key={from}
                style={{
                  left: `${(from / FORECAST_HOURS) * 100}%`,
                  width: `${((Math.min(to, FORECAST_HOURS) - from) / FORECAST_HOURS) * 100}%`,
                  background: RISK[risk].color,
                }}
              />
            ))}
        </div>
        <input
          type="range"
          min={0}
          max={FORECAST_HOURS}
          step={0.1}
          value={hour}
          aria-label="Forecast hour"
          aria-valuetext={`${time}, ${offset}`}
          onChange={(event) => {
            setPlaying(false);
            onHourChange(Number(event.target.value));
          }}
        />
        <div className="ticks" aria-hidden="true">
          {ticks.map(({ at, label, minor }) => (
            <span
              key={at}
              className={minor ? "is-minor" : ""}
              style={{ left: `${(at / FORECAST_HOURS) * 100}%` }}
            >
              {label}
            </span>
          ))}
        </div>
      </div>

      <div className="timeline-foot">
        <ul className="legend" aria-label={`Colors for ${layer}`}>
          {RISKS.map(({ key, label, color }, i) => (
            <li key={key}>
              <span style={{ background: color }} />
              {label}
              {limits && <small>{limits[i]}</small>}
            </li>
          ))}
          {unit && <li className="legend-unit">{unit}</li>}
        </ul>
        <p>
          The heatmap shows this hour. Route {route.id} on the bar shows the risk as the truck
          drives.
        </p>
      </div>
    </section>
  );
}

/** Labels at midnight, 6 AM, noon and 6 PM on the origin's clock. */
function sixHourTicks(start: number, timeZone: string) {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  });
  const read = (time: number) =>
    Object.fromEntries(format.formatToParts(time).map((part) => [part.type, part.value]));

  const untilNextHour = (60 - Number(read(start).minute)) / 60;
  const ticks: { at: number; label: string; minor: boolean }[] = [];
  for (let at = untilNextHour % 1; at <= FORECAST_HOURS; at++) {
    const { weekday = "", hour } = read(start + at * HOUR_MS);
    const clockHour = Number(hour);
    if (clockHour % 6) continue;
    const label = { 0: weekday, 6: "6 AM", 12: "Noon", 18: "6 PM" }[clockHour] ?? "";
    ticks.push({ at, label, minor: clockHour % 12 !== 0 });
  }
  return ticks;
}
