"""Deduplicate state snapshots without changing their order or the detector."""
import json
from pathlib import Path

from sgp4.api import Satrec
from orbital_watch.propagate import compute_residual


class ReplayArchive:
    def __init__(self):
        self.tracks = {}
        self.counts = {}
        self.commits = 0
        self.matched = 0

    def observe(self, sha, state):
        self.commits += 1
        events = state.get("maneuver_events", {})
        for key, tle in state.get("previous_tles", {}).items():
            if not key.isdecimal() or not tle.get("line1") or not tle.get("line2"):
                continue
            flags = events.get(key, [])
            previous = self.counts.get(key, 0)
            self.counts[key] = len(flags)
            rows = self.tracks.setdefault(key, [])
            lines = [tle["line1"], tle["line2"]]
            if rows and rows[-1][:2] == lines:
                continue
            timestamp = None
            # Require a single new flag in this commit AND reproduce its residual.
            if rows and len(flags) == previous + 1:
                flag = flags[-1]
                if matches(rows[-1][:2], lines, flag):
                    timestamp = flag.get("timestamp")
                    self.matched += int(bool(timestamp))
            rows.append([*lines, sha, timestamp])

    def write(self, directory):
        root = Path(directory)
        root.mkdir(parents=True, exist_ok=True)
        for key, rows in self.tracks.items():
            (root / f"{key}.json").write_text(json.dumps(rows, separators=(",", ":")))
        stats = dict(snapshots=self.commits, objects=len(self.tracks),
                     elements=sum(map(len, self.tracks.values())), matched=self.matched)
        (root / "index.json").write_text(json.dumps(stats))
        print("Replay archive", stats)
        write_analysis(root, self.tracks)


def matches(before, after, flag):
    try:
        a, b = Satrec.twoline2rv(*before), Satrec.twoline2rv(*after)
        if a.satnum != b.satnum or a.jdsatepoch + a.jdsatepochF >= b.jdsatepoch + b.jdsatepochF:
            return False
        residual = compute_residual(a, b)
        return abs(residual.position_error_km - flag["residual_km"]) < 1e-5
    except (ValueError, RuntimeError, TypeError, KeyError, ZeroDivisionError):
        return False


def score_track(rows):
    """Chronological A,B,C comparisons. Neither prediction uses C as input."""
    from math import dist, isfinite
    from orbital_watch.propagate import compute_element_changes

    def position(model, ref):
        err, p, _ = model.sgp4(ref.jdsatepoch, ref.jdsatepochF)
        if err or not all(map(isfinite, p)):
            raise ValueError("Invalid SGP4 solution")
        return p

    models = []
    for row in rows:
        try:
            models.append(Satrec.twoline2rv(*row[:2]))
        except (ValueError, RuntimeError):
            models.append(None)
    result = []
    for i in range(1, len(rows)):
        a, b = models[i-1:i+1]
        c = models[i+1] if i+1 < len(models) else None
        if not a or not b or a.satnum != b.satnum:
            continue
        gap = ((b.jdsatepoch - a.jdsatepoch) + (b.jdsatepochF - a.jdsatepochF)) * 24
        if not 0 < gap <= 24:
            continue
        try:
            error = dist(position(a, b), position(b, b))
            change = compute_element_changes(a, b)
            kinds = []
            if abs(change.delta_sma_km) >= .3:
                kinds.append("Larger orbit" if change.delta_sma_km > 0 else "Smaller orbit")
            if abs(change.delta_incl_deg) >= .005:
                kinds.append("Tilt change")
            if abs(change.delta_ecc) >= .0002:
                kinds.append("Shape change")
            score = dict(i=i, gap=gap, separation=error, da=change.delta_sma_km,
                         di=change.delta_incl_deg, de=change.delta_ecc,
                         kind=" + ".join(kinds) or "Below element thresholds")
            result.append(score)
            if c and c.satnum == b.satnum:
                horizon = ((c.jdsatepoch - b.jdsatepoch) + (c.jdsatepochF - b.jdsatepochF)) * 24
                if 0 < horizon <= 24:
                    ref = position(c, c)
                    score.update(hours=horizon, old=dist(position(a, c), ref),
                                 updated=dist(position(b, c), ref))
        except (ValueError, RuntimeError, ZeroDivisionError):
            continue
    return result


def write_analysis(root, tracks):
    from statistics import median
    samples = []
    for key, rows in tracks.items():
        scores = score_track(rows)
        if not scores:
            continue
        controls = [s for s in scores if "old" in s and not rows[s["i"]][3]]
        for s in scores:
            _, _, sha, flag = rows[s["i"]]
            if not flag:
                continue
            s.update(id=int(key), flag=flag, sha=sha)
            if "old" in s:
                # Earlier triplets cannot overlap this case. Both gaps match within a factor of two.
                peers = [p for p in controls if p["i"] <= s["i"] - 3
                         and .5 <= p["gap"]/s["gap"] <= 2
                         and .5 <= p["hours"]/s["hours"] <= 2][-30:]
                s["n"] = len(peers)
                if len(peers) >= 5:
                    s["usual"] = median(p["old"] - p["updated"] for p in peers)
                    s["usual_separation"] = median(p["separation"] for p in peers)
                    s["controls"] = [p["i"] for p in peers]
            samples.append(s)
    samples.sort(key=lambda s: s["flag"], reverse=True)
    (root / "cases.json").write_text(json.dumps(samples, separators=(",", ":"), allow_nan=False))
