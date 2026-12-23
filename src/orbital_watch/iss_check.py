"""Compare an archived ISS forecast with a NASA/JSC prediction at common epochs."""
import hashlib
import json
import math
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

import requests
import skyfield
from skyfield.api import EarthSatellite, load
from skyfield.framelib import ICRS_to_J2000

URL = "https://nasa-public-data.s3.amazonaws.com/iss-coords/current/ISS_OEM/ISS.OEM_J2K_EPH.txt"


def utc(text):
    stamp = datetime.fromisoformat(text.removesuffix("Z"))
    if stamp.tzinfo is None:
        return stamp.replace(tzinfo=timezone.utc)
    return stamp.astimezone(timezone.utc)


def parse_oem(raw):
    fields, vectors = {}, {}
    for line in raw.decode("ascii").splitlines():
        if line.startswith("COMMENT") or not line.strip():
            continue
        if "=" in line:
            key, value = map(str.strip, line.split("=", 1))
            if key in fields and fields[key] != value:
                raise ValueError("Inconsistent OEM metadata")
            fields[key] = value
        elif line[0].isdigit():
            date, *values = line.split()
            vec = list(map(float, values[:6]))
            if len(vec) != 6 or not all(map(math.isfinite, vec)):
                raise ValueError("Invalid state vector")
            t = utc(date)
            if t in vectors and vectors[t] != vec:
                raise ValueError("Ambiguous state vector")
            vectors[t] = vec
    expected = {"OBJECT_ID": "1998-067-A", "CENTER_NAME": "Earth",
                "REF_FRAME": "EME2000", "TIME_SYSTEM": "UTC"}
    if not expected.items() <= fields.items() or not fields.get("ORIGINATOR", "").startswith("NASA/JSC"):
        raise ValueError("Unsupported reference")
    return utc(fields["CREATION_DATE"]), vectors


def compare(raw, rows, dates):
    issued, vectors = parse_oem(raw)
    ts = load.timescale(builtin=True)
    for line1, line2, sha, _ in reversed(rows):
        if sha not in dates or dates[sha] > issued:
            continue
        sat = EarthSatellite(line1, line2, "ISS", ts)
        epoch = sat.epoch.utc_datetime()
        if sat.model.satnum == 25544 and epoch <= issued and issued - epoch <= timedelta(hours=24):
            break
    else:
        raise ValueError("No recent ISS record committed before NASA issuance")
    points = []
    times = sorted(t for t in vectors if issued <= t <= issued + timedelta(hours=72))
    if not times or times[0] > issued + timedelta(minutes=5):
        raise ValueError("Missing initial state")
    previous = None
    for t in times:
        if previous and t - previous < timedelta(hours=1):
            continue
        state = sat.at(ts.from_datetime(t))
        if state.message:
            raise ValueError(state.message)
        xyz = (ICRS_to_J2000 @ state.position.km).tolist()
        ref = vectors[t]
        delta = [x-y for x, y in zip(xyz, ref)]
        # NASA radial, transverse and orbit-normal unit vectors.
        def unit(v):
            norm = math.hypot(*v)
            return [x / norm for x in v]

        def cross(a, b):
            return [a[i-2]*b[i-1] - a[i-1]*b[i-2] for i in range(3)]

        radial = unit(ref[:3])
        normal = unit(cross(radial, ref[3:]))
        along = cross(normal, radial)
        rtn = [sum(x*y for x, y in zip(axis, delta)) for axis in (radial, along, normal)]
        points.append(dict(utc=t.isoformat(), hours=(t-issued).total_seconds()/3600,
                           nasa=ref, sgp4=xyz, km=math.hypot(*delta), rtn=rtn))
        previous = t
    if len(points) < 71:
        raise ValueError("Incomplete three-day window")
    return dict(issued=issued.isoformat(), source=URL, sha256=hashlib.sha256(raw).hexdigest(),
                frame="EME2000", units="km, km/s. RTN = SGP4 minus NASA in NASA orbital axes",
                skyfield=skyfield.__version__, tle=[line1, line2], epoch=epoch.isoformat(),
                commit=sha, recorded=dates[sha].isoformat(), points=points)


def build(repo, rows, destination, raw=None):
    if raw is None:
        response = requests.get(URL, timeout=12)
        response.raise_for_status()
        raw = response.content
    log = subprocess.check_output(["git", "-C", str(repo), "log", "--format=%H %cI",
                                   "--", "state.json"], text=True)
    dates = {k: utc(v) for k, v in (line.split() for line in log.splitlines())}
    result = compare(raw, rows, dates)
    Path(destination).write_text(json.dumps(result, allow_nan=False))
