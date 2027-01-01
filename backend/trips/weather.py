"""Hourly forecasts from Open-Meteo, read at the minute the truck arrives."""

from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from itertools import batched

import httpx
from django.conf import settings
from django.core.cache import cache

from .errors import UpstreamError
from .geo import Point
from .http import client
from .risk import Conditions

FREE_URL = "https://api.open-meteo.com/v1/forecast"
PAID_URL = "https://customer-api.open-meteo.com/v1/forecast"
FIELDS = ("wind_speed_10m", "wind_gusts_10m", "rain", "showers", "snowfall")

# Open-Meteo forecasts 16 days. Two are kept spare because the last hours are often empty.
FORECAST_DAYS = 14
CACHE_SECONDS = 20 * 60
POINTS_PER_REQUEST = 100

# The free limit is 600 points a minute, so very long trips share nearby forecasts.
MAX_POINTS = 400
SNAP_DEGREES = (0.01, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 1.0)


@dataclass(frozen=True)
class Forecast:
    start: datetime
    wind: list[float]
    gust: list[float]
    rain: list[float]
    snow: list[float]

    def at(self, time: datetime) -> Conditions:
        """Wind is a reading on the hour, so it is blended between the two nearest hours.

        Rain and snow are totals for the hour that just ended. For 14:20 the right value is
        the one stamped 15:00, because it covers 14:00 to 15:00.
        """
        hours = (time - self.start).total_seconds() / 3600
        i = int(hours)
        share = hours - i
        return Conditions(
            wind_mph=round(self.wind[i] + (self.wind[i + 1] - self.wind[i]) * share, 1),
            gust_mph=round(self.gust[i] + (self.gust[i + 1] - self.gust[i]) * share, 1),
            rain_in_hr=self.rain[i + 1],
            snow_in_hr=self.snow[i + 1],
        )


def midnight(time: datetime) -> datetime:
    return time.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)


def snap_points(points: Sequence[Point]) -> list[Point]:
    """Rounds points to the finest grid that keeps the number of forecasts under the limit."""
    snapped = []
    for size in SNAP_DEGREES:
        snapped = [
            (round(round(p[0] / size) * size, 2), round(round(p[1] / size) * size, 2))
            for p in points
        ]
        if len(set(snapped)) <= MAX_POINTS:
            break
    return snapped


def fetch_forecasts(points: Sequence[Point], start: datetime, end: datetime) -> list[Forecast]:
    """One forecast per point, in the same order, covering start to end."""
    # Whole days, so a new departure hour or load can reuse the saved forecasts.
    first = midnight(start)
    last = midnight(end) + timedelta(days=1)

    snapped = snap_points(points)
    keys = {p: f"weather:{p[0]}:{p[1]}:{first:%Y%m%d%H}:{last:%Y%m%d%H}" for p in set(snapped)}
    cached = cache.get_many(keys.values())
    found = {p: cached[key] for p, key in keys.items() if key in cached}

    missing = [p for p in keys if p not in found]
    if missing:
        batches = list(batched(missing, POINTS_PER_REQUEST))
        with ThreadPoolExecutor(max_workers=len(batches)) as pool:
            for batch, forecasts in zip(
                batches, pool.map(lambda b: _request(b, first, last), batches), strict=True
            ):
                found.update(zip(batch, forecasts, strict=True))
        cache.set_many({keys[p]: found[p] for p in missing}, CACHE_SECONDS)
    return [found[p] for p in snapped]


def _request(points: Sequence[Point], first: datetime, last: datetime) -> list[Forecast]:
    form = {
        "latitude": ",".join(str(p[0]) for p in points),
        "longitude": ",".join(str(p[1]) for p in points),
        "hourly": ",".join(FIELDS),
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": "GMT",
        "start_hour": f"{first:%Y-%m-%dT%H:%M}",
        "end_hour": f"{last:%Y-%m-%dT%H:%M}",
    }
    url = FREE_URL
    if settings.OPEN_METEO_API_KEY:
        url, form["apikey"] = PAID_URL, settings.OPEN_METEO_API_KEY
    try:
        response = client.post(url, data=form)
        if response.status_code == 429:
            raise UpstreamError("The weather service limit was reached. Try again in a minute.")
        response.raise_for_status()
        body = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise UpstreamError("The weather service is not responding. Try again shortly.") from exc
    return [_parse(item["hourly"], first) for item in (body if isinstance(body, list) else [body])]


def _parse(hourly: dict, start: datetime) -> Forecast:
    # Missing weather must never look like calm weather.
    if any(value is None for field in FIELDS for value in hourly[field]):
        raise UpstreamError("The forecast has gaps for this trip. Choose an earlier departure.")
    return Forecast(
        start=start,
        wind=hourly["wind_speed_10m"],
        gust=hourly["wind_gusts_10m"],
        rain=[round(a + b, 2) for a, b in zip(hourly["rain"], hourly["showers"], strict=True)],
        snow=[round(value, 2) for value in hourly["snowfall"]],
    )
