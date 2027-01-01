from unittest.mock import Mock, patch

from django.core.cache import cache
from django.test import SimpleTestCase

from trips.errors import TripError, UpstreamError
from trips.geo import decode_polyline, distance, simplify
from trips.routing import (
    Osrm,
    Route,
    Step,
    Valhalla,
    fetch_detour,
    find_routes,
    find_turnaround,
    is_new_route,
    main_road,
)


def straight_route(lat=40.0, miles=100.0, seconds=6000.0, road="I 80"):
    points = [(lat, -100 + i * 0.1) for i in range(20)]
    return Route([Step(points, miles, seconds, [road])])


class RouteTests(SimpleTestCase):
    def test_time_follows_the_speed_of_each_step(self):
        slow = Step([(40, -100), (40, -99)], miles=50, seconds=7200, road_names=[])
        fast = Step([(40, -99), (40, -98)], miles=50, seconds=3600, road_names=[])
        route = Route([slow, fast])
        self.assertAlmostEqual(route.at(25)[1], 3600)
        self.assertAlmostEqual(route.at(75)[1], 7200 + 1800)
        self.assertEqual(route.at(0), ((40, -100), 0))
        self.assertAlmostEqual(route.at(100)[1], route.total_seconds)

    def test_sections_join_without_gaps(self):
        route = straight_route()
        first, second = route.section(0, 33.3), route.section(33.3, 100)
        self.assertEqual(first[-1], second[0])
        self.assertEqual((first[0], second[-1]), (route.points[0], route.points[-1]))

    def test_main_roads_are_the_longest_ones_in_driving_order(self):
        line = [(40, -100), (40, -99)]
        steps = [
            Step(line, miles, miles * 60, [name])
            for name, miles in (("US 6", 2), ("I 76 West", 150), ("I 80", 600), ("TX 19", 90))
        ]
        self.assertEqual(
            Route(steps).main_roads(),
            [
                {"system": "I", "number": "76"},
                {"system": "I", "number": "80"},
                {"system": "TX", "number": "19"},
            ],
        )

    def test_road_numbers(self):
        self.assertEqual(main_road(["US 6", "I 80 West"]), ("I", "80"))
        self.assertEqual(main_road(["Interstate 45 North"]), ("I", "45"))
        self.assertIsNone(main_road(["Main Street", ""]))

    def test_same_road_is_not_a_new_route(self):
        self.assertFalse(is_new_route(straight_route(), [straight_route()]))
        self.assertTrue(is_new_route(straight_route(lat=41), [straight_route()]))


class TurnaroundTests(SimpleTestCase):
    """A side trip to a dead end and back must not stay in a route."""

    def setUp(self):
        road = [(40.0, -100.0), (40.0, -99.5), (40.0, -99.0)]
        # Leaves the road at -99.5, goes 14 miles north and comes back.
        side_trip = [(40.0, -100.0), (40.0, -99.5), (40.2, -99.5), (40.0, -99.5), (40.0, -99.0)]
        self.clean = Route([Step(road, 53, 3600, ["I 80"])])
        self.bad = Route([Step(side_trip, 81, 6000, ["I 80"])])

    def test_finds_the_junction(self):
        lat, lon = find_turnaround(self.bad)
        self.assertAlmostEqual(lat, 40.0, delta=0.01)
        self.assertAlmostEqual(lon, -99.5, delta=0.01)
        self.assertIsNone(find_turnaround(self.clean))

    def test_asks_again_through_the_junction(self):
        provider = Mock()
        provider.fetch.side_effect = [[self.bad], [self.clean]]
        route = fetch_detour(provider, (40.0, -100.0), (40.0, -99.0), (40.2, -99.5))
        self.assertIs(route, self.clean)

    def test_gives_up_when_it_still_turns_around(self):
        provider = Mock()
        provider.fetch.return_value = [self.bad]
        self.assertIsNone(fetch_detour(provider, (40.0, -100.0), (40.0, -99.0), (40.2, -99.5)))


class GeometryTests(SimpleTestCase):
    def test_decodes_googles_own_example(self):
        self.assertEqual(
            decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5),
            [(38.5, -120.2), (40.7, -120.95), (43.252, -126.453)],
        )

    def test_distance(self):
        self.assertAlmostEqual(distance((34.05, -118.24), (40.71, -74.01)), 2446, delta=5)

    def test_simplify_keeps_corners_only(self):
        line = [(0, 0), (0, 1), (0, 2), (1, 2), (2, 2)]
        self.assertEqual(simplify(line), [(0, 0), (0, 2), (2, 2)])


class FindRoutesTests(SimpleTestCase):
    origin, destination = (40.0, -100.0), (40.0, -98.1)

    def setUp(self):
        cache.clear()

    def find(self, truck, backup=None):
        with (
            patch.object(Valhalla, "fetch", side_effect=truck),
            patch.object(Osrm, "fetch", side_effect=backup or UpstreamError("down")),
        ):
            return find_routes(self.origin, self.destination, 30_000)

    def test_adds_detours_until_there_are_three(self):
        calls = []

        def fetch(origin, destination, via=None):
            calls.append(via)
            return [straight_route(lat=via[0] if via else 40.0)]

        routes, note = self.find(fetch)
        self.assertEqual(len(routes), 3)
        self.assertIsNone(note)
        self.assertEqual(calls[0], None)

    def test_slow_detours_are_dropped(self):
        def fetch(origin, destination, via=None):
            return [straight_route(via[0], seconds=60_000) if via else straight_route()]

        routes, _ = self.find(fetch)
        self.assertEqual(len(routes), 1)

    def test_uses_the_backup_with_a_note_when_truck_routing_is_down(self):
        backup = [straight_route(lat) for lat in (40.0, 41.0, 42.0)]
        routes, note = self.find(UpstreamError("down"), lambda *_: backup)
        self.assertEqual(len(routes), 3)
        self.assertIn("regular highway routes", note)

    def test_reports_the_problem_when_nothing_works(self):
        with self.assertRaises(UpstreamError):
            self.find(UpstreamError("down"))

    def test_same_place_is_rejected(self):
        with self.assertRaises(TripError):
            find_routes(self.origin, self.origin, 30_000)
