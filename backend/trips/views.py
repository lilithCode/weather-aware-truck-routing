from rest_framework.decorators import api_view
from rest_framework.request import Request
from rest_framework.response import Response

from .geocoding import search_places
from .heatmap import plan_heatmap
from .planner import plan_trip
from .serializers import HeatmapSerializer, TripSerializer


@api_view(["GET"])
def places(request: Request) -> Response:
    query = request.query_params.get("q", "").strip()[:100]
    return Response({"places": search_places(query) if len(query) > 1 else []})


@api_view(["POST"])
def trips(request: Request) -> Response:
    serializer = TripSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    return Response(plan_trip(**serializer.validated_data))


@api_view(["POST"])
def heatmap(request: Request) -> Response:
    serializer = HeatmapSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    return Response(plan_heatmap(**serializer.validated_data))
