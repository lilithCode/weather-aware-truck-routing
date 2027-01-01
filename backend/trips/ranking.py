"""Puts routes in order of safety, following the order of preference in the brief."""

from dataclasses import dataclass

from .risk import Risk


def whole_miles(miles: float) -> int:
    """Rounds to a mile, but never rounds real risk down to zero."""
    return max(round(miles), 1) if miles else 0


@dataclass(frozen=True)
class Totals:
    risk_miles: dict[Risk, float]
    average_risk: float
    seconds: float

    @property
    def sort_key(self) -> tuple:
        """Lower is better. Earlier values always win over later ones.

        Values are lightly rounded, so a meaningless difference does not beat a faster route.
        """
        return (
            whole_miles(self.risk_miles[Risk.NO_TRAVEL]),
            whole_miles(self.risk_miles[Risk.SEVERE]),
            whole_miles(self.risk_miles[Risk.HIGH]),
            round(self.average_risk, 2),
            round(self.seconds / 60),
        )

    @property
    def can_travel(self) -> bool:
        return self.risk_miles[Risk.NO_TRAVEL] == 0


FACTORS = ("no_travel_miles", "severe_miles", "high_miles", "average_risk", "travel_time")


def total_up(legs: list[tuple[Risk, float]], seconds: float) -> Totals:
    """Each leg is a risk level and the miles it covers."""
    miles = dict.fromkeys(Risk, 0.0)
    for risk, length in legs:
        miles[risk] += length
    average = sum(risk * length for risk, length in miles.items()) / sum(miles.values())
    return Totals(miles, average, seconds)


def deciding_factor(best: Totals, other: Totals) -> str:
    """The first rule where the two routes differ."""
    for factor, mine, theirs in zip(FACTORS, best.sort_key, other.sort_key, strict=True):
        if mine != theirs:
            return factor
    return FACTORS[-1]


def recommend(names: list[str], totals: list[Totals]) -> dict:
    """Takes routes that are already sorted, best first."""
    best = totals[0]
    factor = deciding_factor(best, totals[1]) if len(totals) > 1 else None

    if not best.can_travel:
        miles = whole_miles(best.risk_miles[Risk.NO_TRAVEL])
        which = "This route goes" if len(totals) == 1 else "Every route goes"
        return {
            "route_id": None,
            "factor": factor,
            "title": "Do not travel",
            "reason": (
                f"{which} through No Travel weather at this departure time. "
                f"Route {names[0]} has the least, {miles} mi. Try a different departure."
            ),
        }

    return {
        "route_id": names[0],
        "factor": factor,
        "title": f"Take route {names[0]}",
        "reason": _reason(factor, names, totals),
    }


def _reason(factor: str | None, names: list[str], totals: list[Totals]) -> str:
    if factor is None:
        return "It is the only route found between these places."
    best, second, name = totals[0], totals[1], names[1]
    if factor == "no_travel_miles":
        return f"It stays clear of No Travel weather. Route {name} does not."
    if factor == "severe_miles":
        return _fewest("Severe", best.risk_miles[Risk.SEVERE], second.risk_miles[Risk.SEVERE], name)
    if factor == "high_miles":
        return _fewest("High risk", best.risk_miles[Risk.HIGH], second.risk_miles[Risk.HIGH], name)
    if factor == "average_risk":
        return (
            f"It has the lowest average risk, {best.average_risk:.2f} out of 4. "
            f"Route {name} has {second.average_risk:.2f}."
        )
    minutes = round((second.seconds - best.seconds) / 60)
    if minutes == 0:
        return f"It matches route {name} on weather risk and travel time."
    hours, minutes = divmod(minutes, 60)
    saved = " ".join(
        filter(None, (f"{hours} h" if hours else "", f"{minutes} min" if minutes else ""))
    )
    return f"Weather risk is the same as route {name}, and it is {saved} faster."


def _fewest(label: str, best: float, second: float, name: str) -> str:
    mine, theirs = whole_miles(best), whole_miles(second)
    return f"It has the fewest {label} miles, {mine} mi. Route {name} has {theirs} mi."
