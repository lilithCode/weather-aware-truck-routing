"""The risk and load rules from the brief. This is the only place they live."""

from dataclasses import dataclass
from enum import IntEnum


class Risk(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def key(self) -> str:
        return self.name.lower()


@dataclass(frozen=True)
class Scale:
    """Where Moderate, High, Severe and No Travel start for one condition."""

    name: str
    unit: str
    starts: tuple[float, float, float, float]
    # Wind is No Travel at 55 and above. Rain and snow only above their last limit.
    top_inclusive: bool = False

    def level(self, value: float) -> Risk:
        moderate, high, severe, no_travel = self.starts
        if value > no_travel or (self.top_inclusive and value == no_travel):
            return Risk.NO_TRAVEL
        if value >= severe:
            return Risk.SEVERE
        if value >= high:
            return Risk.HIGH
        if value >= moderate:
            return Risk.MODERATE
        return Risk.LOW

    def score(self, value: float) -> float:
        """Level plus how far into its band the value is, so 30 mph wind is 1.5.

        The heatmap uses this to get smooth colors that still change exactly at the limits.
        """
        level = self.level(value)
        edges = (0.0, *self.starts, self.starts[-1] * 1.5)
        low, high = edges[level], edges[level + 1]
        return level + min(max((value - low) / (high - low), 0.0), 0.99)


WIND = Scale("Wind", "mph", (25, 35, 45, 55), top_inclusive=True)
RAIN = Scale("Rain", "in/hr", (0.10, 0.25, 0.50, 1.00))
SNOW = Scale("Snow", "in/hr", (0.5, 1.0, 2.0, 3.0))

NO_TRAVEL_LOAD_LB = 30_000
SEVERE_LOAD_LB = 40_000


@dataclass(frozen=True)
class Conditions:
    wind_mph: float
    gust_mph: float
    rain_in_hr: float
    snow_in_hr: float


@dataclass(frozen=True)
class Assessment:
    level: Risk
    reason: str


def wind_level(wind_mph: float, load_lb: float) -> Risk:
    level = WIND.level(wind_mph)
    if level == Risk.SEVERE and load_lb > NO_TRAVEL_LOAD_LB:
        return Risk.NO_TRAVEL
    if level == Risk.HIGH and load_lb > SEVERE_LOAD_LB:
        return Risk.SEVERE
    return level


def assess(conditions: Conditions, load_lb: float) -> Assessment:
    """A checkpoint is as risky as its worst condition."""
    wind = wind_level(conditions.wind_mph, load_lb)
    rain = RAIN.level(conditions.rain_in_hr)
    snow = SNOW.level(conditions.snow_in_hr)
    level = max(wind, rain, snow)

    if level == Risk.LOW:
        return Assessment(level, "Wind, rain and snow are all under the limits")

    reasons = []
    if wind == level:
        text = f"Wind {conditions.wind_mph:g} mph"
        if wind != WIND.level(conditions.wind_mph):
            limit = NO_TRAVEL_LOAD_LB if level == Risk.NO_TRAVEL else SEVERE_LOAD_LB
            text += f" with a load over {limit:,} lb"
        reasons.append(text)
    if rain == level:
        reasons.append(f"Rain {conditions.rain_in_hr:g} in/hr")
    if snow == level:
        reasons.append(f"Snow {conditions.snow_in_hr:g} in/hr")
    return Assessment(level, ", ".join(reasons))


def scores(conditions: Conditions, load_lb: float) -> dict[str, float]:
    """Scores from 0 to 5 for each heatmap layer. Only "risk" includes the load rules."""
    wind = WIND.score(conditions.wind_mph)
    rain = RAIN.score(conditions.rain_in_hr)
    snow = SNOW.score(conditions.snow_in_hr)
    # Both load rules move the wind up by exactly one level.
    bump = wind_level(conditions.wind_mph, load_lb) - WIND.level(conditions.wind_mph)
    return {"risk": max(wind + bump, rain, snow), "wind": wind, "rain": rain, "snow": snow}
