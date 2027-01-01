# Clear Haul: weather-aware truck routing

A web app that compares three truck routes by the weather the driver will meet on the way, and recommends the safest one.

![Three routes from Los Angeles to Sacramento with the weather heatmap](docs/screenshot.png)

- **Backend:** Django and Django REST Framework. No database, because nothing is stored.
- **Frontend:** React, TypeScript, Vite and MapLibre.
- **Data:** free public services, so you do not need any API keys.

## Run it

You need Python 3.12 or newer and Node 22 or newer.

```bash
# Terminal 1
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
python manage.py runserver
```

```bash
# Terminal 2
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

Run the tests:

```bash
cd backend && python manage.py test
cd frontend && npm test
```

## How it works

1. **Routes.** [Valhalla](https://valhalla.github.io/valhalla/) returns real truck routes for the weight of the load plus an empty truck (35,000 lb). If it finds fewer than three different routes, the app adds a detour to the left or right of the trip. A route only counts as different if at least 30% of it is on new roads. A detour that would make the truck turn around and drive back is fixed or dropped.
2. **Checkpoints.** One at the start, one every 10, 25 or 50 miles, and one at the destination. The arrival time uses the driving time of each road section, not one average speed for the whole trip.
3. **Weather.** [Open-Meteo](https://open-meteo.com/) gives an hourly forecast for each checkpoint, read at the truck's arrival time there.
4. **Risk.** Each checkpoint gets the worst level out of wind, rain and snow, after the load rules.
5. **Ranking.** Routes are sorted by the order of preference below.
6. **Heatmap.** A grid of forecasts around the routes, for hours 0 to 48 after departure.

### Where to find things

| File | What it does |
| --- | --- |
| `backend/trips/risk.py` | Risk limits and load rules. They live only here. |
| `backend/trips/ranking.py` | Order of preference and the reason shown to the driver |
| `backend/trips/routing.py` | Truck routes, backup router and detours |
| `backend/trips/weather.py` | Forecasts, caching and reading the right hour |
| `backend/trips/planner.py` | Puts routes, checkpoints, weather and ranking together |
| `backend/trips/heatmap.py` | The forecast grid |
| `frontend/src/map/HeatLayer.ts` | Draws the heatmap with WebGL |

### API

| Request | Returns |
| --- | --- |
| `GET /api/places?q=denver` | Place suggestions with their time zone |
| `POST /api/trips` | Ranked routes, checkpoints and the recommendation |
| `POST /api/heatmap` | The 48 hour forecast grid around the routes |

## Decisions

**Order of preference.** The brief lists fewest Severe miles, fewest High miles, lowest average risk, then shortest time. I added fewest No Travel miles before all of them. If every route has No Travel weather, the app says "Do not travel" and recommends none.

**Miles per risk level.** A checkpoint stands for the road up to halfway to the next checkpoint on each side, so the miles always add up to the full route.

**Average risk** goes from 0 (Low) to 4 (No Travel), weighted by miles.

**Limits that touch.** The table has 0.25 in/hr of rain in two columns. I use the higher risk. The last limit follows the table exactly: 55 mph is No Travel, but rain of exactly 1.00 is still Severe.

**Wind** is the sustained wind speed. Gusts are shown in the checkpoint details but do not change the risk, because the brief only says "wind".

**Rain and snow hours.** Open-Meteo gives the total for the hour that just ended. A truck arriving at 14:20 needs the value stamped 15:00, so that is the one the app reads.

**Time zones.** The departure is local time at the origin. Each arrival is local time at that checkpoint.

**The slider starts at departure,** not at the current time. This way it also works for a trip that leaves in three days, and the truck on the map moves with it.

**Heatmap speed.** All 49 hours are loaded once and sent to the graphics card. Moving the slider only changes one number, and the card blends between the two nearest hours. The heatmap has its own request, so routes show first and still work if the heatmap fails.

## Limits

- Arrival times are driving time only. They do not include fuel stops or the rest breaks that drivers must take by law.
- Valhalla's public server only covers trips up to about 930 miles in a straight line. Longer trips use [OSRM](https://project-osrm.org/), which has car routes, timed at 65 mph or less. The app shows a note when this happens.
- Open-Meteo's free plan allows 600 locations a minute and 10,000 a day. A 500 mile trip uses about 200. Forecasts are cached for 20 minutes. Set `OPEN_METEO_API_KEY` to use a paid plan.
- On very long trips, checkpoints close to each other share a forecast and the heatmap grid is wider.
- A departure can be at most about 12 days ahead, because forecasts end after that.

## Deploy

`vercel.json` runs the frontend and the backend as one Vercel project. Import the repository in Vercel and deploy. No settings or keys are needed.

Optional environment variables:

| Name | Use |
| --- | --- |
| `DJANGO_SECRET_KEY` | A fixed key. Without it, a random one is made at startup. |
| `DJANGO_ALLOWED_HOSTS` | Comma separated host names. The default allows all. |
| `OPEN_METEO_API_KEY` | Uses the paid Open-Meteo plan |

Map data © OpenStreetMap contributors. Map tiles by OpenFreeMap. Place search by Photon.
