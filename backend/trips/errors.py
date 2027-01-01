import logging

from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger(__name__)


class TripError(Exception):
    """The trip cannot be planned as asked. The message is shown to the user."""

    status = 422


class UpstreamError(TripError):
    """A routing, weather or geocoding service failed."""

    status = 503


def exception_handler(exc, context):
    if isinstance(exc, TripError):
        if exc.__cause__:
            logger.warning("%s (%r)", exc, exc.__cause__)
        return Response({"error": str(exc)}, status=exc.status)

    response = drf_exception_handler(exc, context)
    if response is not None and isinstance(response.data, dict) and "detail" not in response.data:
        response.data = {"error": "Check the highlighted fields.", "fields": response.data}
    elif response is not None and isinstance(response.data, dict):
        response.data = {"error": str(response.data["detail"])}
    return response
