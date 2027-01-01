from datetime import UTC, datetime, timedelta
from unittest.mock import patch

from django.core.cache import cache
from django.test import SimpleTestCase

from trips import weather
from trips.errors import UpstreamError
from trips.weather import MAX_POINTS, Forecast, fetch_forecasts, snap_points

START = datetime(2027, 1, 15, 14, tzinfo=UTC)


class ForecastTests(SimpleTestCase):
    forecast = Forecast(
        start=START, wind=[10, 20, 30], gust=[20, 30, 40], rain=[0.9, 0.2, 0.0], snow=[9, 1, 2]
    )

    def test_wind_is_blended_between_hours(self):
        self.assertEqual(self.forecast.at(START + timedelta(minutes=30)).wind_mph, 15)
        self.assertEqual(self.forecast.at(START).wind_mph, 10)

    def test_rain_and_snow_use_the_hour_being_driven(self):
        """A value stamped 15:00 covers 14:00 to 15:00, so 14:20 must read that one."""
        now = self.forecast.at(START + timedelta(minutes=20))
        self.assertEqual((now.rain_in_hr, now.snow_in_hr), (0.2, 1))
        later = self.forecast.at(START + timedelta(minutes=80))
        self.assertEqual((later.rain_in_hr, later.snow_in_hr), (0.0, 2))


class FetchTests(SimpleTestCase):
    def setUp(self):
        cache.clear()

    def fake_request(self, points, first, last):
        self.asked.append(list(points))
        hours = int((last - first).total_seconds() // 3600) + 1
        return [
            Forecast(first, [p[0]] * hours, [0] * hours, [0] * hours, [0] * hours) for p in points
        ]

    def test_keeps_order_shares_points_and_caches(self):
        self.asked = []
        points = [(40.0, -100.0), (41.0, -100.0), (40.0, -100.0)]
        end = START + timedelta(hours=3)
        with patch.object(weather, "_request", side_effect=self.fake_request):
            result = fetch_forecasts(points, START, end)
            fetch_forecasts(points, START, end)
        self.assertEqual([f.wind[0] for f in result], [40.0, 41.0, 40.0])
        self.assertEqual(len(self.asked), 1)
        self.assertEqual(len(self.asked[0]), 2)

    def test_a_later_departure_on_the_same_day_reuses_the_forecast(self):
        self.asked = []
        with patch.object(weather, "_request", side_effect=self.fake_request):
            for hour in (0, 5):
                leave = START + timedelta(hours=hour)
                fetch_forecasts([(40.0, -100.0)], leave, leave + timedelta(hours=3))
        self.assertEqual(len(self.asked), 1)

    def test_window_covers_the_last_arrival(self):
        self.asked = []
        end = START + timedelta(hours=3, minutes=59)
        with patch.object(weather, "_request", side_effect=self.fake_request):
            forecast = fetch_forecasts([(40.0, -100.0)], START + timedelta(minutes=10), end)[0]
        forecast.at(end)

    def test_long_trips_stay_under_the_free_limit(self):
        points = [(30 + i * 0.011, -120 + i * 0.03) for i in range(1500)]
        self.assertLessEqual(len(set(snap_points(points))), MAX_POINTS)

    def test_missing_values_are_an_error_not_calm_weather(self):
        hourly = {field: [0.0, None] for field in weather.FIELDS}
        with self.assertRaises(UpstreamError):
            weather._parse(hourly, START)
