from django.test import SimpleTestCase

from trips.ranking import recommend, total_up
from trips.risk import Risk

LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = Risk


def best_of(**routes):
    """Sorts routes the way the planner does and returns their names, best first."""
    return sorted(routes, key=lambda name: routes[name].sort_key)


class RankingTests(SimpleTestCase):
    def test_fewest_severe_miles_beats_everything_below_it(self):
        fast = total_up([(LOW, 95), (SEVERE, 5)], seconds=3600)
        slow = total_up([(HIGH, 100)], seconds=9000)
        self.assertEqual(best_of(fast=fast, slow=slow), ["slow", "fast"])

    def test_fewest_high_miles_comes_second(self):
        fast = total_up([(SEVERE, 5), (HIGH, 20), (LOW, 75)], seconds=3600)
        slow = total_up([(SEVERE, 5), (HIGH, 10), (MODERATE, 85)], seconds=9000)
        self.assertEqual(best_of(fast=fast, slow=slow), ["slow", "fast"])

    def test_lowest_average_risk_comes_third(self):
        fast = total_up([(MODERATE, 60), (LOW, 40)], seconds=3600)
        slow = total_up([(MODERATE, 20), (LOW, 80)], seconds=9000)
        self.assertEqual(best_of(fast=fast, slow=slow), ["slow", "fast"])

    def test_travel_time_breaks_a_tie(self):
        fast = total_up([(LOW, 120)], seconds=3600)
        slow = total_up([(LOW, 100)], seconds=3900)
        self.assertEqual(best_of(slow=slow, fast=fast), ["fast", "slow"])

    def test_tiny_risk_difference_does_not_beat_a_faster_route(self):
        fast = total_up([(MODERATE, 102), (LOW, 898)], seconds=3600)
        slow = total_up([(MODERATE, 98), (LOW, 902)], seconds=9000)
        self.assertEqual(best_of(slow=slow, fast=fast), ["fast", "slow"])

    def test_one_moderate_stretch_loses_to_a_clear_route(self):
        """25 Moderate miles in 540 is an average of 0.05, which must still count."""
        fast = total_up([(MODERATE, 25), (LOW, 515)], seconds=3600)
        slow = total_up([(LOW, 525)], seconds=4400)
        self.assertEqual(best_of(fast=fast, slow=slow), ["slow", "fast"])

    def test_no_travel_is_worse_than_severe(self):
        blocked = total_up([(NO_TRAVEL, 0.2), (LOW, 99.8)], seconds=3600)
        severe = total_up([(SEVERE, 100)], seconds=9000)
        self.assertEqual(best_of(blocked=blocked, severe=severe), ["severe", "blocked"])


class RecommendationTests(SimpleTestCase):
    def test_explains_the_deciding_rule(self):
        best = total_up([(LOW, 100)], seconds=5000)
        other = total_up([(LOW, 60), (SEVERE, 40)], seconds=3600)
        result = recommend(["A", "B"], [best, other])
        self.assertEqual(result["route_id"], "A")
        self.assertEqual(result["factor"], "severe_miles")
        self.assertEqual(
            result["reason"], "It has the fewest Severe miles, 0 mi. Route B has 40 mi."
        )

    def test_recommends_nothing_when_every_route_is_blocked(self):
        routes = [total_up([(LOW, 90), (NO_TRAVEL, n)], seconds=3600) for n in (10, 20)]
        result = recommend(["A", "B"], routes)
        self.assertIsNone(result["route_id"])
        self.assertEqual(result["title"], "Do not travel")
        self.assertIn("Route A has the least, 10 mi", result["reason"])

    def test_single_route(self):
        result = recommend(["A"], [total_up([(LOW, 10)], seconds=60)])
        self.assertEqual(result["route_id"], "A")
        self.assertIsNone(result["factor"])
