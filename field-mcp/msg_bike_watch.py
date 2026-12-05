"""Archive the two Citi Bike stations across Eighth Avenue from MSG."""
import json
from datetime import datetime, timezone
from pathlib import Path

from msg_camera_watch import tool

STATIONS = ("66ddbd20-0aca-11e7-82f6-3863bb44ef7c", "66dc686c-0aca-11e7-82f6-3863bb44ef7c")
OUT = Path(__file__).resolve().parents[1] / "outputs" / "msg-camera-watch" / "bike-status"

def run():
    OUT.mkdir(parents=True, exist_ok=True)
    readings = []
    for station_id in STATIONS:
        data = tool("get_citibike_station", {"station_id": station_id})["structuredContent"]
        station = data["station"]
        receipt = tool("save_citibike_evidence", {"observation_id": station["observation_id"]})["structuredContent"]
        readings.append({"station": station, "fetched_at": data["fetched_at"], "source": data["source"],
                         "feed_is_stale": data["feed_is_stale"], "receipt": receipt})
    path = OUT / (datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + ".json")
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(readings, indent=2) + "\n")
    tmp.replace(path)
    if not all(r["receipt"].get("history_indexed") for r in readings):
        raise RuntimeError("One or more station readings still need MongoDB indexing")
    return readings

if __name__ == "__main__":
    print([(r["station"]["station_name"],r["station"]["available_bikes"],r["station"]["available_docks"]) for r in run()])
