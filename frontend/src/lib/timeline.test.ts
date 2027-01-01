import { describe, expect, it } from "vitest";
import type { Checkpoint, RiskKey, Route } from "../types";
import { riskOverTime, truckPosition } from "./timeline";

const DEPARTURE = "2027-01-15T12:00:00Z";

function stop(mile: number, hour: number, risk: RiskKey, from: number, to: number): Checkpoint {
  return {
    mile,
    risk,
    lat: 0,
    lon: mile / 100,
    timezone: "UTC",
    reason: "",
    eta: new Date(Date.parse(DEPARTURE) + hour * 3_600_000).toISOString(),
    wind_mph: 0,
    gust_mph: 0,
    rain_in_hr: 0,
    snow_in_hr: 0,
    start_mile: from,
    end_mile: to,
    path: [
      [from / 100, 0],
      [to / 100, 0],
    ],
  };
}

const route = {
  id: "A",
  checkpoints: [
    stop(0, 0, "low", 0, 25),
    stop(50, 1, "low", 25, 75),
    stop(100, 3, "severe", 75, 100),
  ],
} as Route;

describe("riskOverTime", () => {
  it("joins equal neighbors and switches halfway between checkpoints", () => {
    expect(riskOverTime(route, DEPARTURE)).toEqual([
      { risk: "low", from: 0, to: 2 },
      { risk: "severe", from: 2, to: 3 },
    ]);
  });
});

describe("truckPosition", () => {
  it("follows the arrival times, so a slow stretch moves less per hour", () => {
    expect(truckPosition(route, DEPARTURE, 0)![0]).toBeCloseTo(0);
    expect(truckPosition(route, DEPARTURE, 0.5)![0]).toBeCloseTo(0.25);
    expect(truckPosition(route, DEPARTURE, 2)![0]).toBeCloseTo(0.75);
  });

  it("is gone after arrival", () => {
    expect(truckPosition(route, DEPARTURE, 3.1)).toBeNull();
  });
});
