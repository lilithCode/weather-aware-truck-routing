from datetime import UTC, datetime, timedelta
from unittest.mock import patch

from django.core.cache import cache
from django.test import SimpleTestCase

from trips.heatmap import MAX_CELLS
from trips.routing import Route, Step
from trips.weather import Forecast

KANSAS = {"label": "West", "lat": 39.0, "lon": -98.0}
EAST = {"label": "East", "lat": 39.0, "lon": -96.0}


def route(lat, seconds):
    """Starts and ends at the same places as the others but drives along its own latitude."""
    points = [(39.0, -98.0), *((lat, -98 + i * 0.1) for i in range(1, 20)), (39.0, -96.0)]
    return Route([Step(points, 110, seconds, ["I 70"])])


def storm_in_the_south(points, start, end):
    """Calm everywhere except 48 mph wind south of 38.9 degrees."""
    hours = range(int((end - start).total_seconds() // 3600) + 3)
    first = start.astimezone(UTC).replace(minute=0, second=0, microsecond=0)
    return [
        Forecast(
            first,
            wind=[48.0 if lat < 38.9 else 5.0 for _ in hours],
            gust=[50.0 for _ in hours],
            rain=[0.0 for _ in hours],
            snow=[0.0 for _ in hours],
        )
        for lat, _ in points
    ]


class TripApiTests(SimpleTestCase):
    def setUp(self):
        cache.clear()
        routes = [route(38.5, 6000), route(39.0, 7200), route(39.5, 7800)]
        for target, fake in (
            ("trips.planner.find_routes", lambda *_: (routes, None)),
            ("trips.planner.fetch_forecasts", storm_in_the_south),
            ("trips.heatmap.fetch_forecasts", storm_in_the_south),
        ):
            patcher = patch(target, side_effect=fake)
            patcher.start()
            self.addCleanup(patcher.stop)

    def plan(self, **changes):
        tomorrow = datetime.now(UTC) + timedelta(days=1)
        body = {
            "origin": KANSAS,
            "destination": EAST,
            "departure": f"{tomorrow:%Y-%m-%dT%H:%M}",
            "load_lb": 20_000,
            "interval": 25,
            **changes,
        }
        return self.client.post("/api/trips", body, content_type="application/json")

    def test_recommends_the_fastest_calm_route(self):
        data = self.plan().json()
        self.assertEqual(data["recommendation"]["route_id"], "A")
        self.assertEqual(data["recommendation"]["factor"], "travel_time")
        self.assertEqual([r["seconds"] for r in data["routes"]], [7200, 7800, 6000])
        self.assertEqual(data["routes"][2]["worst_risk"], "severe")

    def test_heavier_load_blocks_the_windy_route(self):
        light, heavy = self.plan(load_lb=30_000).json(), self.plan(load_lb=30_001).json()
        self.assertTrue(light["routes"][2]["can_travel"])
        self.assertFalse(heavy["routes"][2]["can_travel"])

    def test_checkpoints_cover_the_whole_route(self):
        for interval, count in ((10, 12), (25, 6), (50, 4)):
            for option in self.plan(interval=interval).json()["routes"]:
                stops = option["checkpoints"]
                self.assertEqual(len(stops), count)
                self.assertEqual(stops[0]["mile"], 0)
                self.assertEqual(stops[-1]["mile"], option["miles"])
                covered = sum(s["end_mile"] - s["start_mile"] for s in stops)
                self.assertAlmostEqual(covered, option["miles"], delta=0.5)
                self.assertAlmostEqual(sum(option["risk_miles"].values()), 110, delta=0.5)

    def test_times_are_local_to_the_origin(self):
        tomorrow = (datetime.now(UTC) + timedelta(days=1)).strftime("%Y-%m-%d")
        data = self.plan(departure=f"{tomorrow}T12:00").json()
        self.assertEqual(data["timezone"], "America/Chicago")
        sent = datetime.fromisoformat(data["departure"])
        self.assertIn(sent.hour, (17, 18))  # noon in Kansas, with or without daylight saving
        arrival = datetime.fromisoformat(data["routes"][0]["arrival"])
        self.assertEqual(arrival - sent, timedelta(seconds=7200))

    def heatmap(self, **changes):
        body = {
            "paths": [[[39.0, -98.0], [38.5, -97.0], [39.0, -96.0]]],
            "departure": datetime.now(UTC).isoformat(),
            "load_lb": 20_000,
            **changes,
        }
        return self.client.post("/api/heatmap", body, content_type="application/json")

    def test_heatmap_has_a_frame_for_hours_0_to_48(self):
        heatmap = self.heatmap().json()
        for frames in heatmap["frames"].values():
            self.assertEqual(len(frames), 49)
            self.assertTrue(all(len(f) == len(heatmap["cells"]) for f in frames))
        self.assertLess(max(heatmap["cells"]), heatmap["rows"] * heatmap["cols"])
        # 48 mph is Severe for a light load. The wind layer never includes the load rules.
        self.assertEqual(max(heatmap["frames"]["risk"][0]) // 10, 3)
        heavy = self.heatmap(load_lb=42_000).json()["frames"]
        self.assertEqual(max(heavy["risk"][0]) // 10, 4)
        self.assertEqual(max(heavy["wind"][0]) // 10, 3)

    def test_heatmap_stays_small_on_a_cross_country_trip(self):
        path = [[47.6 - i * 0.2, -122.3 + i * 0.4] for i in range(105)]
        self.assertLessEqual(len(self.heatmap(paths=[path]).json()["cells"]), MAX_CELLS)

    def test_heatmap_rejects_bad_points(self):
        self.assertEqual(self.heatmap(paths=[[[39.0], [38.0, -97.0]]]).status_code, 400)

    def test_bad_input_says_which_field(self):
        response = self.plan(load_lb=-5, interval=15)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()["fields"]), {"load_lb", "interval"})

    def test_departure_must_be_inside_the_forecast(self):
        for days in (-2, 20):
            when = datetime.now(UTC) + timedelta(days=days)
            response = self.plan(departure=f"{when:%Y-%m-%dT%H:%M}")
            self.assertEqual(response.status_code, 422)
