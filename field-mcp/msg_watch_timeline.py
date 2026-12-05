"""Export camera observations and log separately timed ESPN checks for the MSG watch."""
import csv
import json
import os
import urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1] / "outputs" / "msg-camera-watch"
NY = ZoneInfo("America/New_York")
GAME_ID = "401909745"
GAME_URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/summary?event=" + GAME_ID
FIELDS = ["sweep", "camera_id", "intersection", "retrieved_at", "counts_status",
          "person_detections", "same_image_as_previous_sweep", "camera_review", "frame_sha256"]

def export_cameras():
    dest = ROOT / "timeline.csv"
    tmp = dest.with_suffix(f".{os.getpid()}.tmp")
    with tmp.open("w", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader()
        for path in sorted(ROOT.glob("*/sweep.json")):
            sweep = json.loads(path.read_text())
            if "reviewed" not in sweep:
                continue
            for frame in sweep["cameras"]:
                counts = frame.get("counts")
                review = frame.get("hydrogen", {})
                valid = isinstance(counts, dict) and review.get("view") != "unusable"
                writer.writerow(dict(sweep=path.parent.name, camera_id=frame["id"],
                    intersection=frame["intersection"], retrieved_at=frame.get("retrieved_at"),
                    counts_status="available" if valid else "unavailable",
                    person_detections=counts.get("person", 0) if valid else None,
                    same_image_as_previous_sweep=frame.get("same_as_previous", False) if valid else None,
                    camera_review=review.get("view"), frame_sha256=frame.get("sha256")))
    tmp.replace(dest)

def record_game():
    with urllib.request.urlopen(GAME_URL, timeout=10) as response:
        header = json.load(response)["header"]
    if str(header["id"]) != GAME_ID:
        raise ValueError("Unexpected ESPN event")
    game = header["competitions"][0]
    status = game["status"]
    now = datetime.now(NY)
    row = {"checked_at":now.isoformat(), "event":GAME_ID, "source":GAME_URL,
           "phase":status["type"]["name"], "detail":status["type"]["detail"],
           "period":status.get("period"), "clock":status.get("displayClock"),
           "scores":{t["team"]["abbreviation"]:t.get("score") for t in game["competitors"]}}
    folder = ROOT / "game-status"
    folder.mkdir(exist_ok=True)
    path = folder / (now.strftime("%Y%m%d-%H%M%S")+".json")
    path.write_text(json.dumps(row, indent=2)+"\n")
    print(row["detail"], row["scores"])

if __name__ == "__main__":
    export_cameras()
    record_game()
