"""Gets three different truck routes from public routing servers."""

import re
from bisect import bisect_right
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from itertools import batched, chain
from math import cos, hypot, radians

import httpx
from django.core.cache import cache

from .errors import TripError, UpstreamError
from .geo import METERS_PER_MILE, MILES_PER_DEGREE, Point, between, decode_polyline, distance
from .http import client
from .hubs import FREIGHT_HUBS

ROUTES_WANTED = 3
MAX_DETOUR_TIME = 1.5
MIN_NEW_ROAD_SHARE = 0.3
CACHE_SECONDS = 60 * 60

# Typical empty tractor and trailer, added to the load so weight-limited roads are avoided.
EMPTY_TRUCK_LB = 35_000
LB_PER_TONNE = 2204.62

ROAD_NUMBER = re.compile(r"^(Interstate|I|US|[A-Z]{2})[ -](\d+[A-Z]?)\b")


@dataclass(frozen=True)
class Step:
    """One instruction from the routing server, such as "stay on I 80 for 300 miles"."""

    points: list[Point]
    miles: float
    seconds: float
    road_names: list[str]


class Route:
    """A path where every point knows its mile and its driving time from the start."""

    def __init__(self, steps: Iterable[Step]):
        self.points: list[Point] = []
        self.miles: list[float] = []
        self.seconds: list[float] = []
        self._road_miles: dict[tuple[str, str], float] = {}
        for step in steps:
            self._add(step)
        if len(self.points) < 2:
            raise UpstreamError("The routing service returned an empty route. Try again.")

    def _add(self, step: Step) -> None:
        if not step.points:
            return
        if not self.points:
            self.points.append(step.points[0])
            self.miles.append(0.0)
            self.seconds.append(0.0)
        path = [self.points[-1], *step.points[1:]]
        gaps = [distance(a, b) for a, b in zip(path, path[1:], strict=False)]
        measured = sum(gaps)
        start_mile, start_second, covered = self.miles[-1], self.seconds[-1], 0.0
        for point, gap in zip(path[1:], gaps, strict=True):
            covered += gap
            share = covered / measured if measured else 1.0
            self.points.append(point)
            self.miles.append(start_mile + step.miles * share)
            self.seconds.append(start_second + step.seconds * share)

        road = main_road(step.road_names)
        if road:
            self._road_miles[road] = self._road_miles.get(road, 0.0) + step.miles

    @property
    def total_miles(self) -> float:
        return self.miles[-1]

    @property
    def total_seconds(self) -> float:
        return self.seconds[-1]

    def at(self, mile: float) -> tuple[Point, float]:
        """Position and driving seconds at a mile marker."""
        i = min(max(bisect_right(self.miles, mile), 1), len(self.miles) - 1)
        gap = self.miles[i] - self.miles[i - 1]
        share = min(max((mile - self.miles[i - 1]) / gap, 0.0), 1.0) if gap else 1.0
        seconds = self.seconds[i - 1] + (self.seconds[i] - self.seconds[i - 1]) * share
        return between(self.points[i - 1], self.points[i], share), seconds

    def section(self, start_mile: float, end_mile: float) -> list[Point]:
        """The points between two mile markers, with exact ends."""
        first = bisect_right(self.miles, start_mile)
        last = bisect_right(self.miles, end_mile)
        inner = [
            p
            for p, m in zip(self.points[first:last], self.miles[first:last], strict=True)
            if start_mile < m < end_mile
        ]
        return [self.at(start_mile)[0], *inner, self.at(end_mile)[0]]

    def every(self, step_miles: float) -> list[Point]:
        count = max(int(self.total_miles / step_miles), 1)
        return [self.at(self.total_miles * i / count)[0] for i in range(count + 1)]

    def main_roads(self, limit: int = 3) -> list[dict[str, str]]:
        """The numbered roads that make up most of the drive, in driving order."""
        longest = sorted(self._road_miles, key=self._road_miles.get, reverse=True)[:limit]
        worth_naming = [r for r in longest if self._road_miles[r] >= self.total_miles * 0.08]
        return [
            {"system": system, "number": number}
            for system, number in self._road_miles
            if (system, number) in worth_naming
        ]


def main_road(names: list[str]) -> tuple[str, str] | None:
    """Picks the best known number for a road: interstate, then US highway, then state road."""
    found = []
    for name in names:
        match = ROAD_NUMBER.match(name.strip())
        if match:
            system = "I" if match[1] == "Interstate" else match[1]
            found.append((system, match[2]))
    return min(found, key=lambda r: {"I": 0, "US": 1}.get(r[0], 2), default=None)


def post_or_get(url: str, **kwargs) -> dict:
    try:
        response = client.request("POST" if "json" in kwargs else "GET", url, **kwargs)
        body = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise UpstreamError("The routing service is not responding. Try again shortly.") from exc
    if response.status_code == 200:
        return body
    if response.status_code == 400:
        raise TripError("No truck route connects these two places. Check both locations.")
    raise UpstreamError("The routing service is busy. Try again in a minute.")


def stop(point: Point) -> dict:
    return {"lat": point[0], "lon": point[1]}


class Valhalla:
    """Real truck routing. Its public server limits a trip to 1,500 km in a straight line."""

    url = "https://valhalla1.openstreetmap.de/route"
    max_miles = 925
    note = None

    def __init__(self, load_lb: float):
        self.weight_tonnes = round((load_lb + EMPTY_TRUCK_LB) / LB_PER_TONNE, 1)

    def can_route(self, *stops: Point) -> bool:
        straight = sum(distance(a, b) for a, b in zip(stops, stops[1:], strict=False))
        return straight <= self.max_miles

    def fetch(self, origin: Point, destination: Point, via: Point | None = None) -> list[Route]:
        if via is None:
            trips = self._request([stop(origin), stop(destination)], alternates=ROUTES_WANTED - 1)
            return [Route(self._steps(trip)) for trip in trips]

        # Snap the detour to a big road. "through" stops the truck from turning around there.
        middle = {**stop(via), "type": "through", "search_filter": {"min_road_class": "primary"}}
        if self.can_route(origin, via, destination):
            trips = self._request([stop(origin), middle, stop(destination)])
        else:
            # Too long for one request, so ask for each half and join them.
            middle["type"] = "break"
            halves = ([stop(origin), middle], [middle, stop(destination)])
            trips = [self._request(half)[0] for half in halves]
        return [Route(chain.from_iterable(self._steps(trip) for trip in trips))]

    def _request(self, locations: list[dict], alternates: int = 0) -> list[dict]:
        body = {
            "locations": locations,
            "costing": "truck",
            "costing_options": {"truck": {"weight": self.weight_tonnes}},
            "units": "miles",
            "alternates": alternates,
        }
        data = post_or_get(self.url, json=body)
        return [data["trip"], *(extra["trip"] for extra in data.get("alternates", []))]

    @staticmethod
    def _steps(trip: dict) -> Iterable[Step]:
        for leg in trip["legs"]:
            shape = decode_polyline(leg["shape"], precision=6)
            for move in leg["maneuvers"]:
                yield Step(
                    points=shape[move["begin_shape_index"] : move["end_shape_index"] + 1],
                    miles=move["length"],
                    seconds=move["time"],
                    road_names=move.get("street_names", []),
                )

    def detours(self, main: Route, origin: Point, destination: Point) -> list[Point]:
        """Points to the left and right of the halfway mark, measured across the trip."""
        middle, _ = main.at(main.total_miles / 2)
        squeeze = cos(radians(middle[0]))
        north = destination[0] - origin[0]
        east = (destination[1] - origin[1]) * squeeze
        return [
            (middle[0] - offset * east, middle[1] + offset * north / squeeze)
            for offset in (0.15, -0.15, 0.08, -0.08, 0.25, -0.25)
        ]


class Osrm:
    """Backup for very long trips or when Valhalla is down. It only knows car routes."""

    url = "https://router.project-osrm.org/route/v1/driving"
    truck_mph = 65
    note = (
        "The truck routing service does not cover this trip, so these are regular highway routes "
        "timed at 65 mph or less. Check height and weight limits before driving."
    )

    def can_route(self, *stops: Point) -> bool:
        return True

    def fetch(self, origin: Point, destination: Point, via: Point | None = None) -> list[Route]:
        stops = ";".join(
            f"{lon:.5f},{lat:.5f}" for lat, lon in filter(None, (origin, via, destination))
        )
        params = {
            "steps": "true",
            "overview": "false",
            "geometries": "polyline",
            "alternatives": "false" if via else str(ROUTES_WANTED),
        }
        data = post_or_get(f"{self.url}/{stops}", params=params)
        return [Route(self._steps(route)) for route in data["routes"]]

    def _steps(self, route: dict) -> Iterable[Step]:
        for leg in route["legs"]:
            for step in leg["steps"]:
                miles = step["distance"] / METERS_PER_MILE
                yield Step(
                    points=decode_polyline(step["geometry"], precision=5),
                    miles=miles,
                    seconds=max(step["duration"], miles / self.truck_mph * 3600),
                    road_names=step.get("ref", "").split(";"),
                )

    def detours(self, main: Route, origin: Point, destination: Point) -> list[Point]:
        """Freight hubs that are off the main route and add the least distance."""
        straight = distance(origin, destination)
        driven = main.every(25)
        options = []
        for hub in FREIGHT_HUBS:
            before, after = distance(origin, hub), distance(hub, destination)
            added = (before + after) / straight
            if min(before, after) < straight * 0.2 or added > 1.35:
                continue
            if min(distance(hub, p) for p in driven) > 60:
                options.append((added, hub))
        return [hub for _, hub in sorted(options)[:6]]


def grid_cells(route: Route, size_miles: float) -> set[tuple[int, int]]:
    size = size_miles / MILES_PER_DEGREE
    return {(round(lat / size), round(lon / size)) for lat, lon in route.every(size_miles / 2)}


def is_new_route(route: Route, others: list[Route]) -> bool:
    """True when enough of the drive is on roads that none of the other routes use."""
    size = min(max(route.total_miles * 0.01, 0.1), 2.0)
    cells = grid_cells(route, size)
    for other in others:
        used = grid_cells(other, size)
        new = sum(
            not any((y + dy, x + dx) in used for dy in (-1, 0, 1) for dx in (-1, 0, 1))
            for y, x in cells
        )
        if new / len(cells) < MIN_NEW_ROAD_SHARE:
            return False
    return True


def find_turnaround(route: Route) -> Point | None:
    """Finds where a route leaves the road only to drive back along the same road.

    This happens when a detour point lands on a side road. The result is the junction where the
    truck should have stayed on the main road.
    """
    step = 0.1
    size = 0.15 / MILES_PER_DEGREE
    first_visit: dict[tuple[int, int], int] = {}
    repeated = []
    for i, (lat, lon) in enumerate(route.every(step)):
        y, x = round(lat / size), round(lon / size)
        near = [first_visit.get((y + dy, x + dx), i) for dy in (-1, 0, 1) for dx in (-1, 0, 1)]
        if (i - min(near)) * step > 1:
            repeated.append((lat, lon))
        first_visit.setdefault((y, x), i)
    # A short overlap is just a ramp or a tight mountain bend.
    return repeated[-1] if len(repeated) * step >= 1 else None


def fetch_detour(provider, origin: Point, destination: Point, via: Point) -> Route | None:
    """One route through a point, without driving back along the same road."""
    try:
        route = provider.fetch(origin, destination, via)[0]
        if junction := find_turnaround(route):
            route = provider.fetch(origin, destination, junction)[0]
        return None if find_turnaround(route) else route
    except TripError:
        return None


def collect_routes(provider, origin: Point, destination: Point) -> list[Route]:
    """Asks for alternatives first, then fills any gap with detours to either side."""
    routes: list[Route] = []
    for route in provider.fetch(origin, destination):
        if is_new_route(route, routes):
            routes.append(route)
    if len(routes) >= ROUTES_WANTED:
        return routes[:ROUTES_WANTED]

    fastest = min(r.total_seconds for r in routes)

    def try_detour(via: Point) -> Route | None:
        return fetch_detour(provider, origin, destination, via)

    # Two at a time, to stay polite to the free public servers.
    with ThreadPoolExecutor(max_workers=2) as pool:
        for pair in batched(provider.detours(routes[0], origin, destination), 2):
            found = [r for r in pool.map(try_detour, pair) if r]
            for route in sorted(found, key=lambda r: r.total_seconds):
                if route.total_seconds > fastest * MAX_DETOUR_TIME + 15 * 60:
                    continue
                if is_new_route(route, routes):
                    routes.append(route)
                if len(routes) == ROUTES_WANTED:
                    return routes
    return routes


def find_routes(
    origin: Point, destination: Point, load_lb: float
) -> tuple[list[Route], str | None]:
    """Returns up to three routes, and a note when they are not true truck routes."""
    if hypot(origin[0] - destination[0], origin[1] - destination[1]) < 0.01:
        raise TripError("Origin and destination are the same place. Pick two different places.")

    key = "routes:{}:{}:{}:{}:{}".format(*origin, *destination, load_lb)
    if cached := cache.get(key):
        return cached

    best: tuple[list[Route], str | None] = ([], None)
    problem: TripError | None = None
    for provider in (Valhalla(load_lb), Osrm()):
        if not provider.can_route(origin, destination):
            continue
        try:
            routes = collect_routes(provider, origin, destination)
        except TripError as exc:
            problem = problem or exc
            continue
        if len(routes) > len(best[0]):
            best = (routes, provider.note)
        if len(routes) == ROUTES_WANTED:
            break
    if not best[0]:
        raise problem or UpstreamError("The routing service is not responding. Try again shortly.")
    cache.set(key, best, CACHE_SECONDS)
    return best
