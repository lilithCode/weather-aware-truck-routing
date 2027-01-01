from django.test import SimpleTestCase

from trips.risk import RAIN, SNOW, WIND, Conditions, Risk, assess, scores

LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = Risk


def weather(wind=0.0, rain=0.0, snow=0.0):
    return Conditions(wind_mph=wind, gust_mph=wind, rain_in_hr=rain, snow_in_hr=snow)


class ThresholdTests(SimpleTestCase):
    """Every limit in the brief, from both sides."""

    def check(self, scale, cases):
        for value, expected in cases:
            with self.subTest(scale=scale.name, value=value):
                self.assertEqual(scale.level(value), expected)

    def test_wind(self):
        self.check(
            WIND,
            [
                (0, LOW),
                (24.9, LOW),
                (25, MODERATE),
                (34.9, MODERATE),
                (35, HIGH),
                (44.9, HIGH),
                (45, SEVERE),
                (54.9, SEVERE),
                (55, NO_TRAVEL),
                (90, NO_TRAVEL),
            ],
        )

    def test_rain(self):
        self.check(
            RAIN,
            [
                (0.09, LOW),
                (0.10, MODERATE),
                (0.24, MODERATE),
                (0.25, HIGH),
                (0.49, HIGH),
                (0.50, SEVERE),
                (1.00, SEVERE),
                (1.01, NO_TRAVEL),
            ],
        )

    def test_snow(self):
        self.check(
            SNOW,
            [
                (0.49, LOW),
                (0.5, MODERATE),
                (0.99, MODERATE),
                (1.0, HIGH),
                (1.99, HIGH),
                (2.0, SEVERE),
                (3.0, SEVERE),
                (3.01, NO_TRAVEL),
            ],
        )


class LoadRuleTests(SimpleTestCase):
    def check(self, wind, load, expected):
        with self.subTest(wind=wind, load=load):
            self.assertEqual(assess(weather(wind=wind), load).level, expected)

    def test_55_mph_stops_any_load(self):
        self.check(55, 0, NO_TRAVEL)
        self.check(55, 80_000, NO_TRAVEL)

    def test_45_to_54_mph_stops_loads_over_30000(self):
        self.check(45, 30_000, SEVERE)
        self.check(45, 30_001, NO_TRAVEL)
        self.check(54.9, 30_001, NO_TRAVEL)

    def test_35_to_44_mph_is_severe_over_40000(self):
        self.check(35, 40_000, HIGH)
        self.check(35, 40_001, SEVERE)
        self.check(44.9, 40_001, SEVERE)

    def test_heavy_load_changes_nothing_in_light_wind(self):
        self.check(24.9, 80_000, LOW)
        self.check(34.9, 80_000, MODERATE)


class AssessTests(SimpleTestCase):
    def test_worst_condition_wins(self):
        result = assess(weather(wind=30, rain=0.3, snow=2.5), 10_000)
        self.assertEqual(result.level, SEVERE)
        self.assertEqual(result.reason, "Snow 2.5 in/hr")

    def test_reason_names_the_load_rule(self):
        self.assertEqual(
            assess(weather(wind=48), 42_000).reason, "Wind 48 mph with a load over 30,000 lb"
        )

    def test_scores_always_agree_with_levels(self):
        """The heatmap and the checkpoints must never show different risk for the same weather."""
        for load in (10_000, 35_000, 45_000):
            for wind in range(0, 80):
                for rain in (0, 0.1, 0.25, 0.5, 1.0, 1.2):
                    for snow in (0, 0.5, 1.0, 2.0, 3.0, 3.1):
                        now = weather(wind, rain, snow)
                        level = assess(now, load).level
                        # Same rounding as the heatmap response.
                        sent = int(scores(now, load)["risk"] * 10)
                        self.assertEqual(sent // 10, level, (now, load))
