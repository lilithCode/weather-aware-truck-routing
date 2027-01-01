import { memo, useState } from "react";
import { localInputTime } from "../lib/format";
import type { Interval, Place, TripRequest } from "../types";
import PlaceInput from "./PlaceInput";

const INTERVALS: Interval[] = [10, 25, 50];
const LAST_START_DAY = 11;

const PLACES = {
  losAngeles: place("Los Angeles, California", 34.0537, -118.2428, "America/Los_Angeles"),
  sacramento: place("Sacramento, California", 38.5816, -121.4944, "America/Los_Angeles"),
  denver: place("Denver, Colorado", 39.7392, -104.9903, "America/Denver"),
  saltLake: place("Salt Lake City, Utah", 40.7608, -111.891, "America/Denver"),
  chicago: place("Chicago, Illinois", 41.8756, -87.6244, "America/Chicago"),
};
const EXAMPLES: [Place, Place][] = [
  [PLACES.losAngeles, PLACES.sacramento],
  [PLACES.denver, PLACES.saltLake],
  [PLACES.chicago, PLACES.denver],
];

function place(label: string, lat: number, lon: number, timezone: string): Place {
  return { label, lat, lon, timezone };
}

interface Props {
  busy: boolean;
  showExamples: boolean;
  onSubmit: (trip: TripRequest) => void;
}

export default memo(TripForm);

function TripForm({ busy, showExamples, onSubmit }: Props) {
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  // Empty means "now", on the clock at the origin.
  const [chosenTime, setChosenTime] = useState("");
  const [load, setLoad] = useState("42000");
  const [interval, setInterval] = useState<Interval>(25);
  const [problem, setProblem] = useState<string | null>(null);

  const now = localInputTime(origin?.timezone);
  const departure = chosenTime || now;

  function submit(from: Place | null, to: Place | null) {
    const pounds = Number(load);
    if (!from) return setProblem("Pick an origin from the suggestions.");
    if (!to) return setProblem("Pick a destination from the suggestions.");
    if (load === "" || !Number.isInteger(pounds) || pounds < 0 || pounds > 100_000) {
      return setProblem("Enter a load weight from 0 to 100,000 lb.");
    }
    setProblem(null);
    onSubmit({
      origin: from,
      destination: to,
      departure: chosenTime || localInputTime(from.timezone),
      load_lb: pounds,
      interval,
    });
  }

  return (
    <form
      className="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit(origin, destination);
      }}
    >
      <div className="places">
        <PlaceInput
          label="Origin"
          placeholder="City or address"
          value={origin}
          onChange={setOrigin}
        />
        <PlaceInput
          label="Destination"
          placeholder="City or address"
          value={destination}
          onChange={setDestination}
        />
        <button
          type="button"
          className="swap"
          aria-label="Swap origin and destination"
          disabled={!origin || !destination}
          onClick={() => {
            setOrigin(destination);
            setDestination(origin);
          }}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M6 3v13m0 0-3-3m3 3 3-3M14 17V4m0 0-3 3m3-3 3 3" />
          </svg>
        </button>
      </div>

      <div className="form-row">
        <div className="field">
          <label htmlFor="departure">Departure</label>
          <input
            id="departure"
            type="datetime-local"
            value={departure}
            min={now}
            max={localInputTime(origin?.timezone, LAST_START_DAY)}
            onChange={(event) => setChosenTime(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="load">Load weight (lb)</label>
          <input
            id="load"
            type="number"
            inputMode="numeric"
            min={0}
            max={100000}
            step={500}
            value={load}
            onChange={(event) => setLoad(event.target.value)}
          />
        </div>
      </div>
      <p className="field-note">
        {origin ? `Local time in ${origin.label.split(",")[0]}. ` : ""}
        {loadRule(Number(load))}
      </p>

      <fieldset className="choices">
        <legend>Check the weather every</legend>
        {INTERVALS.map((value) => (
          <label key={value}>
            <input
              type="radio"
              name="interval"
              checked={interval === value}
              onChange={() => setInterval(value)}
            />
            <span>{value} mi</span>
          </label>
        ))}
      </fieldset>

      {problem && (
        <p className="alert" role="alert">
          {problem}
        </p>
      )}
      <button type="submit" className="primary" disabled={busy}>
        {busy ? "Finding routes" : "Find routes"}
      </button>

      {showExamples && (
        <div className="examples">
          <p>Or try one of these trips, leaving now:</p>
          {EXAMPLES.map(([from, to]) => (
            <button
              key={from.label + to.label}
              type="button"
              disabled={busy}
              onClick={() => {
                setOrigin(from);
                setDestination(to);
                submit(from, to);
              }}
            >
              {from.label.split(",")[0]} to {to.label.split(",")[0]}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

function loadRule(pounds: number): string {
  if (pounds > 40_000)
    return "At this weight, wind is Severe from 35 mph and No Travel from 45 mph.";
  if (pounds > 30_000) return "At this weight, wind is No Travel from 45 mph.";
  return "At this weight, wind is No Travel from 55 mph.";
}
