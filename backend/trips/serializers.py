from datetime import datetime

from rest_framework import serializers

INTERVALS = (10, 25, 50)
MAX_LOAD_LB = 100_000


class PlaceSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=200)
    lat = serializers.FloatField(min_value=14, max_value=72)
    lon = serializers.FloatField(min_value=-170, max_value=-50)


class TripSerializer(serializers.Serializer):
    origin = PlaceSerializer()
    destination = PlaceSerializer()
    departure = serializers.CharField(max_length=40)
    load_lb = serializers.IntegerField(min_value=0, max_value=MAX_LOAD_LB)
    interval = serializers.ChoiceField(choices=INTERVALS, default=25)

    def validate_departure(self, value: str) -> datetime:
        try:
            return datetime.fromisoformat(value)
        except ValueError as exc:
            raise serializers.ValidationError(
                "Use a date and time, like 2027-01-15T08:00."
            ) from exc


class PointField(serializers.ListField):
    """A [lat, lon] pair."""

    child = serializers.FloatField(min_value=-180, max_value=180)

    def __init__(self, **kwargs):
        super().__init__(min_length=2, max_length=2, **kwargs)


class HeatmapSerializer(serializers.Serializer):
    """Each path is the list of checkpoints of one route."""

    paths = serializers.ListField(
        child=serializers.ListField(child=PointField(), min_length=2, max_length=600),
        min_length=1,
        max_length=3,
    )
    departure = serializers.DateTimeField()
    load_lb = serializers.IntegerField(min_value=0, max_value=MAX_LOAD_LB)
