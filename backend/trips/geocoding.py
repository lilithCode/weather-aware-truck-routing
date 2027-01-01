"""Place search from Photon, which is built on OpenStreetMap."""

import httpx
from django.core.cache import cache
from tzfpy import get_tz

from .errors import UpstreamError
from .http import client

URL = "https://photon.komoot.io/api/"
NORTH_AMERICA = "-170,14,-50,72"
COUNTRIES = {"US": "", "CA": "Canada", "MX": "Mexico"}
CACHE_SECONDS = 24 * 60 * 60
LIMIT = 6


def search_places(query: str) -> list[dict]:
    key = "places:" + query.lower().encode().hex()[:200]
    if (cached := cache.get(key)) is not None:
        return cached
    try:
        response = client.get(
            URL, params={"q": query, "limit": 15, "lang": "en", "bbox": NORTH_AMERICA}
        )
        response.raise_for_status()
        features = response.json()["features"]
    except (httpx.HTTPError, ValueError, KeyError) as exc:
        raise UpstreamError("Place search is not responding. Try again shortly.") from exc

    # Drivers mostly type towns, so those go above airports and streets with the same name.
    features.sort(key=lambda f: f["properties"].get("osm_key") != "place")
    places: dict[str, dict] = {}
    for feature in features:
        info = feature["properties"]
        if info.get("countrycode") not in COUNTRIES:
            continue
        lon, lat = feature["geometry"]["coordinates"]
        label = place_label(info)
        places.setdefault(
            label, {"label": label, "lat": lat, "lon": lon, "timezone": get_tz(lon, lat)}
        )
    found = list(places.values())[:LIMIT]
    cache.set(key, found, CACHE_SECONDS)
    return found


def place_label(info: dict) -> str:
    street = " ".join(filter(None, (info.get("housenumber"), info.get("street"))))
    parts = [info.get("name"), street, info.get("city"), info.get("state")]
    parts.append(COUNTRIES[info["countrycode"]])
    return ", ".join(dict.fromkeys(part for part in parts if part))
