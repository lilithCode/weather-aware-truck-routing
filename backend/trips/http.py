"""One shared HTTP client, so connections to the map and weather services are reused."""

import httpx

client = httpx.Client(
    timeout=httpx.Timeout(25, connect=8),
    headers={"User-Agent": "weather-aware-truck-routing/1.0"},
    limits=httpx.Limits(max_connections=20),
)
