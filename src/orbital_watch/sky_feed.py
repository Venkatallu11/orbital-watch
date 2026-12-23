"""Build the public image playlist from archive-classified observations."""
import html
import json
import re
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

import requests

HOSTS = ("esawebb.org", "esahubble.org")


def candidates(xml, host):
    if host not in HOSTS:
        raise ValueError("Unknown archive")
    for item in ET.fromstring(xml).findall("./channel/item")[:25]:
        page = item.findtext("link", "")
        title = item.findtext("title", "").strip()
        match = re.fullmatch(r"https://" + re.escape(host) + r"/images/([a-zA-Z0-9_-]+)/", page)
        if not match or not title or re.search(
            r"artist|simulation|illustration|spectrum|spectra|diagram|calendar|annotated|infographic|concept|comparison|animation|compass|context|map of|analysis|plot|graphic", title, re.I
        ):
            continue
        url = f"https://cdn.{host}/archives/images/screen/{match[1]}.jpg"
        enclosure = item.find("enclosure")
        if enclosure is None or enclosure.get("url") != url:
            continue
        try:
            published = parsedate_to_datetime(item.findtext("pubDate", "")).astimezone(timezone.utc)
        except (ValueError, TypeError):
            continue
        yield dict(url=url, title=title, page=page, date=published.isoformat())


def credit_for_observation(page):
    if not re.search(r"Type:\s*</th>\s*<td[^>]*>\s*Observation\s*</td>", page, re.I):
        return None
    match = re.search(r'<div class="credit">(.*?)</div>', page, re.S)
    if match:
        return " ".join(html.unescape(re.sub("<[^>]*>", " ", match[1])).split())
    return None


def get(url):
    r = requests.get(url, timeout=(4, 9))
    r.raise_for_status()
    return r.content.decode("utf-8")


def verify(entry):
    try:
        credit = credit_for_observation(get(entry["page"]))
        if credit:
            return dict(entry, credit=credit)
    except (requests.RequestException, UnicodeError) as exc:
        print("Skipping image:", exc)
    return None


def build():
    pool = []
    for host in HOSTS:
        try:
            pool.extend(list(candidates(get(f"https://{host}/images/feed/"), host))[:12])
        except (ET.ParseError, requests.RequestException, UnicodeError) as exc:
            print("Archive unavailable:", exc)
    with ThreadPoolExecutor(max_workers=4) as workers:
        images = [entry for entry in workers.map(verify, pool) if entry]
    images.sort(key=lambda entry: entry["date"], reverse=True)
    return {"checked": datetime.now(timezone.utc).isoformat(), "images": images}


if __name__ == "__main__":
    playlist = build()
    print("Verified observations:", len(playlist["images"]))
    Path("docs/sky.json").write_text(json.dumps(playlist), encoding="utf8")
