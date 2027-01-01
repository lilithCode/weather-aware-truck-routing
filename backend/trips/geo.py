"""Small geometry helpers. Points are (lat, lon) in degrees and distances are miles."""

from math import asin, cos, hypot, radians, sin, sqrt

Point = tuple[float, float]

EARTH_RADIUS_MI = 3958.8
MILES_PER_DEGREE = 69.0
METERS_PER_MILE = 1609.344


def distance(a: Point, b: Point) -> float:
    lat1, lon1, lat2, lon2 = map(radians, (*a, *b))
    h = sin((lat2 - lat1) / 2) ** 2 + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS_MI * asin(sqrt(h))


def between(a: Point, b: Point, fraction: float) -> Point:
    return a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction


def decode_polyline(encoded: str, precision: int) -> list[Point]:
    """Google's encoded polyline format. OSRM uses 5 decimals and Valhalla uses 6."""
    points, index, lat, lon = [], 0, 0, 0
    scale = 10**precision
    while index < len(encoded):
        deltas = []
        for _ in range(2):
            shift = result = 0
            while True:
                byte = ord(encoded[index]) - 63
                index += 1
                result |= (byte & 0x1F) << shift
                shift += 5
                if byte < 0x20:
                    break
            deltas.append(~(result >> 1) if result & 1 else result >> 1)
        lat += deltas[0]
        lon += deltas[1]
        points.append((lat / scale, lon / scale))
    return points


def simplify(points: list[Point], tolerance: float = 0.0002) -> list[Point]:
    """Douglas-Peucker. Drops points that move the line by less than the tolerance (about 20 m)."""
    if len(points) < 3:
        return points
    keep = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        (ay, ax), (by, bx) = points[first], points[last]
        dx, dy = bx - ax, by - ay
        length = hypot(dx, dy)
        worst, worst_index = 0.0, None
        for i in range(first + 1, last):
            py, px = points[i]
            if length:
                offset = abs(dy * (px - ax) - dx * (py - ay)) / length
            else:
                offset = hypot(px - ax, py - ay)
            if offset > worst:
                worst, worst_index = offset, i
        if worst_index is not None and worst > tolerance:
            keep.add(worst_index)
            stack += [(first, worst_index), (worst_index, last)]
    return [points[i] for i in sorted(keep)]
