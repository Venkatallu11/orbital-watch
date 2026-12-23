"""Check a complete Atlas report against Skyfield using the same TLE."""
import json
import sys
from datetime import datetime, timezone

from skyfield.api import EarthSatellite, load, wgs84


def check(report):
    ts = load.timescale()
    cfg = report["config"]
    item = report["item"]
    satellite = EarthSatellite(item["line1"], item["line2"], item["name"], ts)

    def instant(ms):
        return ts.from_datetime(datetime.fromtimestamp(ms / 1000, timezone.utc))

    for site in "AB":
        station = wgs84.latlon(cfg["lat" + site], cfg["lon" + site])
        times, events = satellite.find_events(
            station, instant(cfg["start"]), instant(cfg["end"]),
            altitude_degrees=cfg["mask"],
        )
        windows = [w for w in report["windows"] if w["site"] == site]
        for event, key in [(0, "a"), (2, "b")]:
            reference = [time.utc_datetime().timestamp() for time, code
                         in zip(times, events) if code == event]
            actual = [w[key] / 1000 for w in windows
                      if cfg["start"] < w[key] < cfg["end"]]
            if len(reference) != len(actual):
                raise ValueError(f"{site} {key} crossing count differs")
            errors = [abs(x - y) for x, y in zip(reference, actual)]
            print(site, key, len(errors), "crossings, max seconds", max(errors, default=None))
            if errors and max(errors) > 2:
                raise ValueError("Crossing discrepancy above 2 s. Inspect this case.")


if __name__ == "__main__":
    with open(sys.argv[1], encoding="utf8") as stream:
        check(json.load(stream))
