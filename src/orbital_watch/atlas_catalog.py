"""Build the optional Atlas search index from one bulk CelesTrak SATCAT file."""
import csv
import io
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests

URL = "https://celestrak.org/pub/satcat.csv"
FIELDS = ("OBJECT_NAME", "OBJECT_ID", "OBJECT_TYPE", "OWNER", "LAUNCH_DATE",
          "LAUNCH_SITE", "DECAY_DATE", "OPS_STATUS_CODE")


def catalog(text):
    rows = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    if not {"NORAD_CAT_ID", *FIELDS}.issubset(rows.fieldnames or []):
        raise ValueError("Unrecognized SATCAT schema")
    entries = {}
    for row in rows:
        number = row.get("NORAD_CAT_ID") or ""
        if number.isdecimal() and all(row.get(k) is not None for k in FIELDS):
            entries[str(int(number))] = [row[k].strip() for k in FIELDS]
    if not entries:
        raise ValueError("Empty SATCAT")
    return {"fields": FIELDS, "entries": entries, "source": URL,
            "built": datetime.now(timezone.utc).isoformat()}


if __name__ == "__main__":
    if len(sys.argv) > 1:
        raw = Path(sys.argv[1]).read_text(encoding="utf-8")
    else:
        response = requests.get(URL, timeout=30)
        response.raise_for_status()
        raw = response.content.decode("utf-8-sig")
    result = catalog(raw)
    Path("docs/catalog.json").write_text(json.dumps(result, separators=(",", ":")), encoding="utf-8")
    print(f"Indexed {len(result['entries'])} SATCAT records")
