"""Turns a trip request into ranked routes with a forecast at every checkpoint."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from tzfpy import get_tz

from .errors import TripError
from .geo import Point, simplify
from .heatmap import HOURS
from .ranking import Totals, recommend, total_up
from .risk import Risk, assess
from .routing import Route, find_routes
from .weather import FORECAST_DAYS, Forecast, fetch_forecasts


@dataclass(frozen=True)
class Stop:
    """A checkpoint, before its weather is known."""

    mile: float
    point: Point
    seconds: float
    # The checkpoint speaks for the road up to halfway to each neighbor.
    start_mile: float
    end_mile: float


def place_stops(route: Route, interval: int) -> list[Stop]:
    """One checkpoint at the start, one every interval, and one at the destination."""
    total = route.total_miles
    # A mark right before the destination is dropped, because the destination covers it.
    marks = [float(m) for m in range(interval, int(total) + 1, interval)]
    miles = [0.0, *(m for m in marks if total - m > interval * 0.1), total]
    stops = []
    for i, mile in enumerate(miles):
        point, seconds = route.at(mile)
        start = (miles[i - 1] + mile) / 2 if i else 0.0
        end = (mile + miles[i + 1]) / 2 if i < len(miles) - 1 else total
        stops.append(Stop(mile, point, seconds, start, end))
    return stops


def plan_trip(
    origin: dict, destination: dict, departure: datetime, load_lb: int, interval: int
) -> dict:
    start = (origin["lat"], origin["lon"])
    end = (destination["lat"], destination["lon"])
    origin = {**origin, "timezone": get_tz(start[1], start[0])}
    destination = {**destination, "timezone": get_tz(end[1], end[0])}
    departure = to_utc(departure, origin["timezone"])
    check_departure(departure)

    routes, note = find_routes(start, end, load_lb)
    stops = [place_stops(route, interval) for route in routes]

    last_arrival = departure + timedelta(seconds=max(r.total_seconds for r in routes))
    until = max(last_arrival, departure + timedelta(hours=HOURS))
    if until > datetime.now(UTC) + timedelta(days=FORECAST_DAYS):
        raise TripError(
            f"Forecasts only reach {FORECAST_DAYS} days ahead. Choose an earlier departure."
        )

    points = [stop.point for route_stops in stops for stop in route_stops]
    forecasts = iter(fetch_forecasts(points, departure, last_arrival))

    options = [
        describe_route(
            route, route_stops, [next(forecasts) for _ in route_stops], departure, load_lb
        )
        for route, route_stops in zip(routes, stops, strict=True)
    ]
    options.sort(key=lambda option: option[0].sort_key)
    names = ["A", "B", "C"][: len(options)]

    return {
        "origin": origin,
        "destination": destination,
        "departure": departure,
        "timezone": origin["timezone"],
        "load_lb": load_lb,
        "interval": interval,
        "note": note,
        "recommendation": recommend(names, [totals for totals, _ in options]),
        "routes": [{"id": name, **body} for name, (_, body) in zip(names, options, strict=True)],
    }


def to_utc(departure: datetime, timezone: str) -> datetime:
    """A time without an offset is the local time where the trip starts."""
    if departure.tzinfo is None:
        departure = departure.replace(tzinfo=ZoneInfo(timezone))
    return departure.astimezone(UTC)


def check_departure(departure: datetime) -> None:
    if departure < datetime.now(UTC) - timedelta(hours=1):
        raise TripError("The departure time has already passed. Choose a later one.")


def describe_route(
    route: Route, stops: list[Stop], forecasts: list[Forecast], departure: datetime, load_lb: int
) -> tuple[Totals, dict]:
    checkpoints, legs = [], []
    for stop, forecast in zip(stops, forecasts, strict=True):
        eta = departure + timedelta(seconds=stop.seconds)
        weather = forecast.at(eta)
        result = assess(weather, load_lb)
        legs.append((result.level, stop.end_mile - stop.start_mile))
        lat, lon = stop.point
        path = simplify(route.section(stop.start_mile, stop.end_mile))
        checkpoints.append(
            {
                "mile": round(stop.mile, 1),
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "eta": eta,
                "timezone": get_tz(lon, lat),
                "wind_mph": weather.wind_mph,
                "gust_mph": weather.gust_mph,
                "rain_in_hr": weather.rain_in_hr,
                "snow_in_hr": weather.snow_in_hr,
                "risk": result.level.key,
                "reason": result.reason,
                "start_mile": round(stop.start_mile, 1),
                "end_mile": round(stop.end_mile, 1),
                # Map libraries expect longitude first.
                "path": [(round(p[1], 5), round(p[0], 5)) for p in path],
            }
        )
    totals = total_up(legs, route.total_seconds)
    return totals, {
        "roads": route.main_roads(),
        "miles": round(route.total_miles, 1),
        "seconds": round(route.total_seconds),
        "arrival": departure + timedelta(seconds=route.total_seconds),
        "can_travel": totals.can_travel,
        "worst_risk": max(risk for risk, _ in legs).key,
        "average_risk": round(totals.average_risk, 2),
        "risk_miles": {risk.key: round(totals.risk_miles[risk], 1) for risk in Risk},
        "checkpoints": checkpoints,
    }
