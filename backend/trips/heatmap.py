"""A grid of forecast points around the routes, with one frame per hour.

It has its own request, so a slow or failed heatmap never holds back the routes.
"""

from collections.abc import Sequence
from datetime import datetime, timedelta
from math import ceil, cos, floor, radians

from .geo import MILES_PER_DEGREE, Point, between, distance
from .risk import scores
from .weather import Forecast, fetch_forecasts

HOURS = 48
CORRIDOR_MILES = 45
# Together with the checkpoints this leaves room for about three new trips a minute.
MAX_CELLS = 140
STEPS = (0.25, 0.3, 0.35, 0.4, 0.5, 0.6, 0.7, 0.85, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0)
LAYERS = ("risk", "wind", "rain", "snow")


def fill_gaps(path: Sequence[Point], miles: float = 10) -> list[Point]:
    """Adds points between far apart checkpoints, so the corridor has no holes."""
    points = [path[0]]
    for a, b in zip(path, path[1:], strict=False):
        parts = ceil(distance(a, b) / miles) or 1
        points += [between(a, b, i / parts) for i in range(1, parts + 1)]
    return points


class Grid:
    """Square cells in degrees. Only the cells near a route are kept."""

    def __init__(self, paths: Sequence[Sequence[Point]]):
        road = [p for path in paths for p in fill_gaps(path)]
        for step in STEPS:
            self.step = step
            self.cells = self._near(road)
            if len(self.cells) <= MAX_CELLS:
                break
        rows = [row for row, _ in self.cells]
        cols = [col for _, col in self.cells]
        self.south, self.west = min(rows), min(cols)
        self.rows, self.cols = max(rows) - self.south + 1, max(cols) - self.west + 1

    def _near(self, path: Sequence[Point]) -> list[tuple[int, int]]:
        # One extra cell on each side, so colors at the edge blend with real data.
        reach = CORRIDOR_MILES / MILES_PER_DEGREE + self.step * 0.7
        found = set()
        for lat, lon in path:
            squeeze = cos(radians(lat))
            wide = reach / squeeze
            for row in range(ceil((lat - reach) / self.step), floor((lat + reach) / self.step) + 1):
                for col in range(
                    ceil((lon - wide) / self.step), floor((lon + wide) / self.step) + 1
                ):
                    north = row * self.step - lat
                    east = (col * self.step - lon) * squeeze
                    if north * north + east * east <= reach * reach:
                        found.add((row, col))
        return sorted(found)

    @property
    def points(self) -> list[Point]:
        return [(row * self.step, col * self.step) for row, col in self.cells]


def plan_heatmap(paths: Sequence[Sequence[Point]], departure: datetime, load_lb: int) -> dict:
    grid = Grid(paths)
    forecasts = fetch_forecasts(grid.points, departure, departure + timedelta(hours=HOURS))
    return build_heatmap(grid, forecasts, departure, load_lb)


def build_heatmap(
    grid: Grid, forecasts: Sequence[Forecast], departure: datetime, load_lb: float
) -> dict:
    """Scores are sent as whole numbers, ten per risk level, to keep the response small."""
    frames = {layer: [] for layer in LAYERS}
    for hour in range(HOURS + 1):
        time = departure + timedelta(hours=hour)
        row = [scores(forecast.at(time), load_lb) for forecast in forecasts]
        for layer in LAYERS:
            frames[layer].append([int(cell[layer] * 10) for cell in row])
    return {
        "south": round(grid.south * grid.step, 5),
        "west": round(grid.west * grid.step, 5),
        "step": round(grid.step, 6),
        "rows": grid.rows,
        "cols": grid.cols,
        "corridor_miles": CORRIDOR_MILES,
        # Position of each known cell, counted row by row from the south west corner.
        "cells": [(r - grid.south) * grid.cols + (c - grid.west) for r, c in grid.cells],
        "frames": frames,
    }
