"""Collect one MSG and Target round on independent workers, then sync available evidence."""
import fcntl
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time
from pathlib import Path
from zoneinfo import ZoneInfo

from msg_camera_watch import tool

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "outputs" / "msg-camera-watch"
NY = ZoneInfo("America/New_York")

def run_round():
    now = datetime.now(NY)
    if now.date().isoformat() != "2026-12-05" or now.time() >= time(16, 17):
        return 0
    # Using separate processes keeps camera-specific failures independent.
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(subprocess.run, [sys.executable, str(HERE / script)])
                   for script in ("msg_camera_watch.py", "target_watch.py")]
        results = [job.result().returncode for job in futures]
    # Both tools use the same MCP process. Read the docks once OpenCV releases it.
    results.append(subprocess.run([sys.executable, str(HERE / "msg_bike_watch.py")]).returncode)
    results.append(subprocess.run([sys.executable, str(HERE / "msg_watch_timeline.py")]).returncode)
    results.append(subprocess.run(["node", str(HERE / "msg-event-context.js")]).returncode)
    receipt = tool("sync_watch_evidence", {})["structuredContent"]
    print("MongoDB receipt:", receipt, flush=True)
    return int(any(results))

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / ".combined-watch.lock").open("a") as lock:
        try:
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("Round already in progress")
            sys.exit(0)
        sys.exit(run_round())
