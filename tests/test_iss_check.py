import json
import math
from pathlib import Path

import pytest

from orbital_watch.iss_check import compare, utc

REF = json.loads((Path(__file__).parents[1] / "docs/iss-reference.json").read_text())
OEM = ("ORIGINATOR = NASA/JSC/FOD/TOPO\nOBJECT_ID = 1998-067-A\nCENTER_NAME = Earth\n"
       "REF_FRAME = EME2000\nTIME_SYSTEM = UTC\nCREATION_DATE = " + REF["issued"] + "\n" +
       "\n".join(p["utc"] + " " + " ".join(map(str, p["nasa"])) for p in REF["points"])).encode()
ROWS = [[*REF["tle"], REF["commit"], None]]
DATES = {REF["commit"]: utc(REF["recorded"])}


def test_fixed_iss_comparison():
    report = compare(OEM, ROWS + [[*REF["tle"], "later", None]],
                     dict(DATES, later=utc("2026-12-19")))
    assert report["commit"] == REF["commit"]
    assert len(report["points"]) == 72
    for p, reference in zip(report["points"], REF["points"]):
        assert math.hypot(*p["rtn"]) == pytest.approx(p["km"])
        assert p["km"] == pytest.approx(reference["km"], abs=.001)
    assert report["points"][24]["km"] == pytest.approx(.87139, abs=.001)


def test_no_hindsight_or_wrong_frame():
    with pytest.raises(ValueError, match="before NASA"):
        compare(OEM, ROWS, {REF["commit"]: utc("2026-12-19")})
    for field in (b"EME2000", b"1998-067-A", b"UTC"):
        with pytest.raises(ValueError, match="Unsupported"):
            compare(OEM.replace(field,b"unknown"), ROWS, DATES)


def test_sgp4_reference_vectors():
    from sgp4.tests import test_satrec_against_tcppver_using_julian_dates
    test_satrec_against_tcppver_using_julian_dates()
