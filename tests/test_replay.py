import json

import pytest

from orbital_watch.replay import ReplayArchive, score_track

# Recorded public ISS TLEs from successive state commits.
ROWS = [['1 25544U 98067A   26356.22095566  .00004199  00000+0  81655-4 0  9998', '2 25544  51.6325  89.4313 0006828 155.0755 205.0565 15.49947863600908', '5fe096fe8cf8607c990668c209bd4e9a9057a093', '2026-12-22T16:20:04.014432+00:00'], ['1 25544U 98067A   26356.41438001  .00006286  00000+0  11819-3 0  9997', '2 25544  51.6325  88.4731 0006733 155.1090 205.0224 15.49955939600937', '6d4c728e99232e2a3984148550800eafcce28605', '2026-12-22T21:48:48.054649+00:00'], ['1 25544U 98067A   26356.67228132  .00006196  00000+0  11660-3 0  9991', '2 25544  51.6323  87.1955 0006754 156.1230 204.0073 15.49958205600973', '72a16ee454252ed1f3be640ca8366bea3a4ebb60', None]]


def state(row, events):
    return {"previous_tles": {"25544": dict(line1=row[0], line2=row[1])},
            "maneuver_events": {"25544": events}}


def test_replay_archive_matches_only_reproduced_events(tmp_path):
    archive = ReplayArchive()
    archive.observe("a", state(ROWS[0], []))
    archive.observe("repeat", state(ROWS[0], []))
    events = [{"timestamp": ROWS[1][3], "residual_km": 1.5828344780545633}]
    archive.observe("b", state(ROWS[1], events))
    archive.observe("c", state(ROWS[2], events))
    archive.write(tmp_path)
    assert len(archive.tracks["25544"]) == 3
    case, = json.loads((tmp_path / "cases.json").read_text())
    assert case["sha"] == "b"
    assert case["old"] == pytest.approx(2.037833055)
    assert case["updated"] == pytest.approx(.30305761558)
    assert case["n"] == 0
    bad = ReplayArchive()
    bad.observe("a", state(ROWS[0], []))
    bad.observe("b", state(ROWS[1], [{"timestamp": "invalid", "residual_km": 999}]))
    assert bad.matched == 0


def test_nonadvancing_and_missing_followup():
    assert score_track(ROWS[:2][::-1]) == []
    assert score_track([ROWS[0], ROWS[0]]) == []
    assert "old" not in score_track(ROWS[:2])[0]
    assert "old" not in score_track([*ROWS[:2], ROWS[0]])[0]
    late = ROWS[2].copy()
    late[0] = late[0].replace("26356.", "26360.")
    assert "old" not in score_track([*ROWS[:2], late])[0]
