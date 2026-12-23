const satellite = window.satellite,
  simClock = { sat: null };
let siteData;
const curatedIdSet = () => new Set(siteData.fleet.map((s) => s.norad_id));
function isoDateDaysAgo(days) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function satrecFor(sat) {
  if (!sat.line1 || !sat.line2) return null;
  return satellite.twoline2satrec(sat.line1, sat.line2);
}

function currentLatLon(satrec, date) {
  const positionAndVelocity = satellite.propagate(satrec, date);
  if (!positionAndVelocity.position) return null; // decayed/invalid element set
  const gmst = satellite.gstime(date);
  const geodetic = satellite.eciToGeodetic(positionAndVelocity.position, gmst);
  return {
    lat: satellite.degreesLat(geodetic.latitude),
    lng: satellite.degreesLong(geodetic.longitude),
  };
}

const OBS_KEY = "ow_observer";
const DEG = Math.PI / 180;
const EARTH_R_KM = 6378.137;
let observer = loadObserver(); // {lat, lon, alt(km)} or null

function loadObserver() {
  try {
    const s = localStorage.getItem(OBS_KEY);
    return s ? JSON.parse(s) : null;
  } catch (e) {
    return null;
  }
}
function saveObserver(o) {
  try {
    localStorage.setItem(OBS_KEY, JSON.stringify(o));
  } catch (e) {
    /* private mode */
  }
}

// Low-precision solar position in ECI (km) -- Astronomical Almanac's "low
// precision formulae for the Sun" (good to ~0.01°, far better than we need to
// decide sunlit-vs-shadow and day-vs-night).
function sunEci(date) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = ((280.46 + 0.9856474 * n) % 360) * DEG;
  const g = ((357.528 + 0.9856003 * n) % 360) * DEG;
  const lambda = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * n) * DEG;
  const AU = 149597870.7;
  const r = (1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g)) * AU;
  return {
    x: r * Math.cos(lambda),
    y: r * Math.cos(eps) * Math.sin(lambda),
    z: r * Math.sin(eps) * Math.sin(lambda),
  };
}

// Is this ECI point in sunlight? Cylindrical-umbra test: sunlit unless it's on
// the far side of Earth from the Sun AND within one Earth radius of the
// Earth–Sun line (i.e. inside Earth's shadow cylinder).
export function isSunlit(p, date) {
  const s = sunEci(date);
  const sr = Math.hypot(s.x, s.y, s.z);
  const sx = s.x / sr,
    sy = s.y / sr,
    sz = s.z / sr;
  const proj = p.x * sx + p.y * sy + p.z * sz;
  if (proj >= 0) return true;
  const perp = Math.hypot(p.x - proj * sx, p.y - proj * sy, p.z - proj * sz);
  return perp > EARTH_R_KM;
}

// Sun elevation at the observer (deg) -- below ~ -6° means the sky is dark
// enough to see a sunlit satellite.
function sunElevationDeg(obs, date) {
  const gmst = satellite.gstime(date);
  const ecf = satellite.eciToEcf(sunEci(date), gmst);
  const look = satellite.ecfToLookAngles(
    { longitude: obs.lon * DEG, latitude: obs.lat * DEG, height: obs.alt || 0 },
    ecf,
  );
  return look.elevation / DEG;
}

function azToCompass(az) {
  const dirs = [
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW",
  ];
  return dirs[Math.round((az % 360) / 22.5) % 16];
}

// Find passes in the next `hours` hours with peak elevation above `minEl`.
function computePasses(satrec, obs, hours, minEl) {
  hours = hours || 48;
  minEl = minEl || 10;
  const obsGd = {
    longitude: obs.lon * DEG,
    latitude: obs.lat * DEG,
    height: obs.alt || 0,
  };
  const stepMs = 30 * 1000;
  const start = Date.now();
  const end = start + hours * 3600 * 1000;
  const passes = [];
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const peak = cur.samples.reduce(
      (a, b) => (b.el > a.el ? b : a),
      cur.samples[0],
    );
    if (peak.el >= minEl) {
      const first = cur.samples[0],
        last = cur.samples[cur.samples.length - 1];
      passes.push({
        start: first.date,
        end: last.date,
        peakTime: peak.date,
        maxEl: peak.el,
        startAz: first.az,
        endAz: last.az,
        durationS: (last.date - first.date) / 1000,
        // visible = at some moment the satellite is sunlit while the observer's
        // sky is dark and the object is a reasonable height up.
        visible: cur.samples.some((s) => s.sunlit && s.sunEl < -6 && s.el > 5),
      });
    }
    cur = null;
  };
  for (let t = start; t <= end; t += stepMs) {
    const date = new Date(t);
    const pv = satellite.propagate(satrec, date);
    if (!pv.position) continue;
    const gmst = satellite.gstime(date);
    const look = satellite.ecfToLookAngles(
      obsGd,
      satellite.eciToEcf(pv.position, gmst),
    );
    const el = look.elevation / DEG;
    if (el > 0) {
      if (!cur) cur = { samples: [] };
      cur.samples.push({
        date,
        el,
        az: look.azimuth / DEG,
        sunlit: isSunlit(pv.position, date),
        sunEl: sunElevationDeg(obs, date),
      });
    } else {
      flush();
    }
  }
  flush();
  return passes;
}

function renderPasses(sat) {
  const panel = document.getElementById("passes-panel");
  const el = document.getElementById("passes-content");
  if (!panel || !el) return;
  if (!sat || !sat.line1 || !sat.line2) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;

  if (!observer) {
    el.innerHTML = locationPromptHtml();
    wireLocationControls(sat);
    return;
  }

  el.innerHTML = `<p class="panel-note">Computing passes over ${observer.lat.toFixed(2)}°, ${observer.lon.toFixed(2)}° (next 48 h)…</p>`;
  // Defer the heavy loop one tick so the "computing…" note paints first.
  setTimeout(() => {
    if (!simClock.sat || simClock.sat.norad_id !== sat.norad_id) return; // selection moved on
    const satrec = satrecFor(sat);
    let passes = [];
    try {
      passes = computePasses(satrec, observer);
    } catch (e) {
      /* bad element set */
    }
    el.innerHTML = renderPassListHtml(passes);
    wireLocationControls(sat);
  }, 0);
}

function renderPassListHtml(passes) {
  const loc =
    `<p class="panel-note">Your location: <strong>${observer.lat.toFixed(3)}°, ${observer.lon.toFixed(3)}°</strong> — ` +
    `<a href="#" id="passes-change">change</a>. Times are your local time; all computed in-browser from the TLE (real look-angle + solar geometry), not fetched.</p>`;

  if (passes.length === 0) {
    return (
      loc +
      '<div class="no-imagery">No passes above 10° in the next 48 hours from your location (it may stay below your horizon, or this is a high/geostationary orbit).</div>'
    );
  }

  // A pass longer than ~2 h isn't really a "pass" -- it's a high/GEO object
  // sitting in view. Label it honestly instead of as a fly-over.
  const rows = passes
    .slice(0, 12)
    .map((p) => {
      const vis = p.visible
        ? '<span class="badge badge-ok">Possible sighting</span>'
        : '<span class="badge badge-warn">radio/daylight only</span>';
      if (p.durationS > 7200) {
        return (
          `<div class="status-row">${vis} <strong>Continuously in view</strong>` +
          `<br><span class="label">High/geostationary orbit — stays above your horizon (max el ${p.maxEl.toFixed(0)}°).</span></div>`
        );
      }
      const d = p.peakTime;
      const when = d.toLocaleString([], {
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
      const dur = Math.round(p.durationS / 60);
      return (
        `<div class="status-row">${vis} <strong>${when}</strong> (local)` +
        `<br><span class="label">max elevation ${p.maxEl.toFixed(0)}° · ${azToCompass(p.startAz)}→${azToCompass(p.endAz)} · ~${dur} min</span></div>`
      );
    })
    .join("");

  const visibleNote = passes.some((p) => p.visible)
    ? '<p class="panel-note">👁 marks sunlit passes in a dark sky. Actual visibility depends on brightness, weather and local obstructions.</p>'
    : '<p class="panel-note">None of these are naked-eye visible in this window (the satellite is in Earth\'s shadow, or your sky is still bright, when it passes).</p>';

  return loc + visibleNote + rows;
}

function locationPromptHtml() {
  return `<p class="panel-note">See when this satellite flies over <strong>you</strong> — and whether lighting favors a sighting. Set your location (kept only in your browser):</p>
    <div class="loc-controls">
      <button type="button" id="loc-geo">📍 Use my location</button>
      <span class="label">or enter it:</span>
      <input type="number" id="loc-lat" placeholder="lat" step="0.01" min="-90" max="90">
      <input type="number" id="loc-lon" placeholder="lon" step="0.01" min="-180" max="180">
      <button type="button" id="loc-set">Set</button>
    </div>
    <p class="panel-note" id="loc-status"></p>`;
}

function wireLocationControls(sat) {
  const geo = document.getElementById("loc-geo");
  if (geo)
    geo.addEventListener("click", () => {
      const status = document.getElementById("loc-status");
      if (!navigator.geolocation) {
        if (status)
          status.textContent =
            "Geolocation isn't available in this browser — enter coordinates manually.";
        return;
      }
      if (status) status.textContent = "Requesting your location…";
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (simClock.sat !== sat) return;
          observer = {
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            alt: (pos.coords.altitude || 0) / 1000,
          };
          saveObserver(observer);
          renderPasses(sat);
        },
        () => {
          if (status)
            status.textContent =
              "Couldn't get your location (permission denied?) — enter coordinates manually.";
        },
      );
    });
  const setBtn = document.getElementById("loc-set");
  if (setBtn)
    setBtn.addEventListener("click", () => {
      const lat = parseFloat(document.getElementById("loc-lat").value);
      const lon = parseFloat(document.getElementById("loc-lon").value);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lon) &&
        Math.abs(lat) <= 90 &&
        Math.abs(lon) <= 180
      ) {
        observer = { lat, lon, alt: 0 };
        saveObserver(observer);
        renderPasses(sat);
      } else {
        const status = document.getElementById("loc-status");
        if (status)
          status.textContent =
            "Please enter a valid latitude (−90…90) and longitude (−180…180).";
      }
    });
  const change = document.getElementById("passes-change");
  if (change)
    change.addEventListener("click", (e) => {
      e.preventDefault();
      observer = null;
      renderPasses(sat);
    });
}

function renderConjunctionWatch() {
  const el = document.getElementById("conjunction-watch-content");
  if (!el) return;
  const list = (siteData && siteData.conjunctions) || [];
  if (list.length === 0) {
    el.innerHTML =
      '<span class="panel-note">No SOCRATES entries in the current snapshot. Coverage may be incomplete.</span>';
    return;
  }
  const curated = curatedIdSet();
  const sev = (km) =>
    km < 1 ? "badge-danger" : km < 5 ? "badge-warn" : "badge-ok";
  const nameCell = (id, name) =>
    curated.has(id)
      ? `<a href="#" class="cj-link" data-norad="${id}">${name}</a>`
      : name;
  const rows = list
    .slice(0, 25)
    .map((c) => {
      const tca = c.time_of_closest_approach
        ? new Date(c.time_of_closest_approach).toLocaleString()
        : "—";
      const prob =
        c.max_probability !== null && c.max_probability !== undefined
          ? c.max_probability
          : "—";
      return (
        `<div class="status-row"><span class="badge ${sev(c.min_range_km)}">${c.min_range_km.toFixed(2)} km</span> ` +
        `<strong>${nameCell(c.norad_id_1, c.name_1)}</strong> ⇄ <strong>${nameCell(c.norad_id_2, c.name_2)}</strong>` +
        `<br><span class="label">closest approach ${tca} · max probability ${prob}</span></div>`
      );
    })
    .join("");
  el.innerHTML =
    `<p class="panel-note">Tightest upcoming close approaches across the whole tracked fleet (CelesTrak SOCRATES), smallest miss distance first. Public screening data — <strong>not</strong> a collision-avoidance system.</p>` +
    rows +
    (list.length > 25
      ? `<p class="panel-note">Showing the 25 closest of ${list.length}.</p>`
      : "");
  el.querySelectorAll(".cj-link").forEach((a) =>
    a.addEventListener("click", (e) => {
      e.preventDefault();
      const id = Number(a.dataset.norad);
      location.assign("atlas.html?id=" + id);
    }),
  );
}

function escapeText(value) {
  const span = document.createElement("span");
  span.textContent = String(value);
  return span.innerHTML;
}
function launchesHtml(results, ts) {
  if (!results || results.length === 0)
    return '<span class="panel-note">No upcoming launches listed right now.</span>';
  const rows = results
    .map((l) => {
      const when = l.net ? new Date(l.net).toLocaleString() : "date TBD";
      const where = [l.provider, l.pad].filter(Boolean).join(" · ");
      return (
        `<div class="status-row"><strong>${escapeText(l.name)}</strong>${l.status ? ` <span class="badge badge-ok">${escapeText(l.status)}</span>` : ""}` +
        `<br><span class="label">${when}${where ? " · " + escapeText(where) : ""}</span></div>`
      );
    })
    .join("");
  return (
    `<p class="panel-note">Next launches worldwide — Launch Library 2 (The Space Devs), free. As of ${new Date(ts).toLocaleTimeString()}.</p>` +
    rows
  );
}
function renderLaunches() {
  const el = document.getElementById("launches-content");
  if (!el) return;
  const KEY = "ow_launches";
  const now = Date.now();
  let cached = null;
  try {
    const s = localStorage.getItem(KEY);
    if (s) cached = JSON.parse(s);
  } catch (e) {
    /* private mode */
  }
  if (cached && cached.data && now - cached.ts < 30 * 60 * 1000) {
    el.innerHTML = launchesHtml(cached.data, cached.ts);
    return;
  }
  el.innerHTML = '<span class="panel-note">Loading upcoming launches…</span>';
  fetch("https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=5")
    .then((r) => {
      if (!r.ok) throw new Error("http " + r.status);
      return r.json();
    })
    .then((data) => {
      const results = (data.results || []).map((l) => ({
        name: l.name,
        net: l.net,
        status: (l.status && (l.status.abbrev || l.status.name)) || "",
        provider:
          (l.launch_service_provider && l.launch_service_provider.name) || "",
        pad: (l.pad && l.pad.location && l.pad.location.name) || "",
      }));
      try {
        localStorage.setItem(KEY, JSON.stringify({ ts: now, data: results }));
      } catch (e) {
        /* ignore */
      }
      el.innerHTML = launchesHtml(results, now);
    })
    .catch(() => {
      if (cached && cached.data) {
        el.innerHTML =
          launchesHtml(cached.data, cached.ts) +
          '<p class="panel-note">(cached — live refresh unavailable right now)</p>';
      } else {
        el.innerHTML =
          '<span class="no-imagery">Couldn\'t load upcoming launches right now (Launch Library 2 rate limit or network). Reopen to retry.</span>';
      }
    });
}

function radioHtml(sat, tx) {
  if (!tx || tx.length === 0) {
    return '<span class="panel-note">No transmitters listed for this satellite in the SatNOGS database — it may not broadcast on tracked/amateur bands (most GPS/commercial sats aren\'t publicly logged).</span>';
  }
  const mhz = (hz) => (hz ? (hz / 1e6).toFixed(4) + " MHz" : null);
  const rows = tx
    .slice(0, 8)
    .map((t) => {
      const parts = [];
      const dl = mhz(t.downlink);
      if (dl) parts.push(`downlink ${dl}`);
      if (t.mode) parts.push(t.mode);
      if (t.service) parts.push(t.service);
      const badge =
        t.status === "active"
          ? ' <span class="badge badge-ok">active</span>'
          : t.status
            ? ` <span class="badge badge-warn">${escapeText(t.status)}</span>`
            : "";
      return `<div class="status-row"><strong>${escapeText(t.desc || "Transmitter")}</strong>${badge}<br><span class="label">${escapeText(parts.join(" · ") || "—")}</span></div>`;
    })
    .join("");
  return (
    `<p class="panel-note">Real transmitter frequencies for ${escapeText(sat.name)}, from the community <strong>SatNOGS</strong> database — tune a receiver here (downlink = what you listen for).</p>` +
    rows
  );
}
function renderRadio(sat) {
  const panel = document.getElementById("radio-panel");
  const el = document.getElementById("radio-content");
  if (!panel || !el) return;
  if (!sat || !sat.line1 || !sat.line2) {
    panel.hidden = true;
    return;
  } // deep-space probes: no TLE
  panel.hidden = false;
  const KEY = "ow_radio_" + sat.norad_id;
  const now = Date.now();
  let cached = null;
  try {
    const s = sessionStorage.getItem(KEY);
    if (s) cached = JSON.parse(s);
  } catch (e) {
    /* ignore */
  }
  if (cached && now - cached.ts < 6 * 3600 * 1000) {
    el.innerHTML = radioHtml(sat, cached.data);
    return;
  }
  el.innerHTML =
    '<span class="panel-note">Checking SatNOGS for transmitters…</span>';
  fetch(
    `https://db.satnogs.org/api/transmitters/?satellite__norad_cat_id=${sat.norad_id}&format=json`,
  )
    .then((r) => {
      if (!r.ok) throw new Error("http " + r.status);
      return r.json();
    })
    .then((data) => {
      const tx = (Array.isArray(data) ? data : []).map((t) => ({
        desc: t.description,
        mode: t.mode,
        downlink: t.downlink_low,
        status: t.status,
        service: t.service,
      }));
      // only keep tracking if this is still the selected satellite
      if (!simClock.sat || simClock.sat.norad_id !== sat.norad_id) return;
      try {
        sessionStorage.setItem(KEY, JSON.stringify({ ts: now, data: tx }));
      } catch (e) {
        /* ignore */
      }
      el.innerHTML = radioHtml(sat, tx);
    })
    .catch(() => {
      el.innerHTML =
        '<span class="no-imagery">Couldn\'t reach the SatNOGS transmitter database right now — it refreshes on reselect.</span>';
    });
}

function renderInstruments(sat) {
  const el = document.getElementById("instruments-content");
  const info = sat.instruments;

  if (!info) {
    el.innerHTML =
      '<div class="no-imagery">No instrument/mission info on file for this satellite yet.</div>';
    return;
  }

  const rows = [`<p>${info.description}</p>`];

  if (info.instruments && info.instruments.length > 0) {
    rows.push(
      `<div class="status-row"><span class="label">Instruments</span><br>${info.instruments.join(", ")}</div>`,
    );
  }

  if (info.data_products && info.data_products.length > 0) {
    rows.push(
      `<div class="status-row"><span class="label">What it actually measures/does</span><br>${info.data_products.join(", ")}</div>`,
    );
  }

  // Honest update-cadence line: this site's own check cadence is a fixed,
  // real fact (the GitHub Actions schedule); the satellite's OWN tracking
  // data doesn't refresh on a single fixed schedule across all 52 objects
  // (it varies a lot -- a Starlink vs. a GPS satellite), so that part
  // points at the real live number already shown above rather than
  // quoting one made-up cadence for everything.
  let updateNote = "This site checks for new data automatically every hour.";
  if (sat.deep_space_status) {
    updateNote +=
      " The distance/speed above is recomputed by NASA/JPL's Horizons system on every check, from this object's own tracked (or, for a probe NASA has lost contact with, ballistically projected) trajectory.";
  } else if (sat.tle_age_days !== null && sat.tle_age_days !== undefined) {
    updateNote +=
      sat.tle_age_days < 0
        ? ' This satellite\'s own tracking data (TLE) is current -- see "TLE age" above.'
        : ` This satellite's own tracking data (TLE) was last updated ${sat.tle_age_days.toFixed(1)} day(s) ago (see "TLE age" above) -- how often NORAD republishes it varies a lot by object.`;
  }
  rows.push(
    `<div class="status-row"><span class="label">How often this updates</span><br>${updateNote}</div>`,
  );

  el.innerHTML = rows.join("");
}

function gibsImageUrl(option) {
  let date;
  if (option.cadence === "annual") {
    date = `${new Date().getUTCFullYear() - 1}-01-01`;
  } else if (option.cadence === "realtime") {
    date = isoDateDaysAgo(0); // today -- this product is near-real-time, not a daily composite
  } else {
    date = isoDateDaysAgo(1);
  }
  const url =
    "https://wvs.earthdata.nasa.gov/api/v1/snapshot" +
    `?REQUEST=GetSnapshot&LAYERS=${encodeURIComponent(option.layer)}` +
    `&CRS=EPSG:4326&TIME=${date}&BBOX=-90,-180,90,180&FORMAT=image/jpeg&WIDTH=720&HEIGHT=360`;
  let cadenceNote;
  if (option.cadence === "annual") {
    cadenceNote = `Annual "${option.label}" composite (Landsat doesn't have a daily global GIBS layer) -- not today's image.`;
  } else if (option.cadence === "realtime") {
    cadenceNote = `Real "${option.label}" data, refreshed every 30 min (NASA GIBS/IMERG), ${date}.`;
  } else {
    cadenceNote = `Real "${option.label}" from this satellite's instrument, ${date} (NASA GIBS).`;
  }
  return { url, cadenceNote, date };
}

function renderGibsOption(option) {
  const el = document.getElementById("imagery-content");
  const { url, cadenceNote } = gibsImageUrl(option);
  const img = document.createElement("img");
  img.alt = option.label;
  img.src = url;
  const caption = document.createElement("div");
  caption.className = "caption";
  caption.textContent = cadenceNote;
  const body =
    el.querySelector(".imagery-body") || document.createElement("div");
  body.className = "imagery-body";
  body.innerHTML = "";
  body.appendChild(img);
  body.appendChild(caption);
  if (!el.contains(body)) el.appendChild(body);
}

function renderImagery(sat) {
  const el = document.getElementById("imagery-content");
  el.innerHTML = "Loading...";

  if (sat.imagery.kind === "gibs") {
    const options = sat.imagery.options;
    el.innerHTML = "";

    // Multiple real options (e.g. true-color vs. active-fire detection) get
    // a small switcher instead of silently picking one for the visitor.
    if (options.length > 1) {
      const switcher = document.createElement("div");
      switcher.className = "imagery-switcher";
      options.forEach((option, i) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = option.label;
        if (i === 0) btn.classList.add("active");
        btn.addEventListener("click", () => {
          switcher
            .querySelectorAll("button")
            .forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          renderGibsOption(option);
        });
        switcher.appendChild(btn);
      });
      el.appendChild(switcher);
    }

    renderGibsOption(options[0]);
    return;
  }

  if (sat.imagery.kind === "apod") {
    fetch("sky.json")
      .then((r) => r.json())
      .then(({ images }) => {
        const entries = images
          .filter((i) => i.page.startsWith("https://esahubble.org/"))
          .slice(0, 6);
        if (!entries.length) throw Error();
        el.replaceChildren();
        for (const { url, title, page, credit, date } of entries) {
          const a = document.createElement("a"),
            img = new Image();
          a.href = page;
          a.target = "_blank";
          a.rel = "noopener";
          img.alt = title;
          img.loading = "lazy";
          img.src = url;
          a.append(img, title + " ↗");
          const caption = document.createElement("p");
          caption.textContent =
            "Released " + date.slice(0, 10) + " · " + credit;
          el.append(a, caption);
        }
      })
      .catch(() => {
        el.innerHTML =
          '<a href="https://esahubble.org/images/">Browse the ESA/Hubble archive ↗</a>';
      });
    return;
  }

  if (sat.imagery.kind === "commercial") {
    // This satellite genuinely takes Earth imagery, but it's sold
    // commercially -- so we say exactly why there's nothing to show,
    // instead of a bare "no imagery" that looks like a gap.
    el.innerHTML = `<div class="no-imagery">${sat.imagery.reason}</div>`;
    return;
  }

  el.innerHTML =
    '<div class="no-imagery">No public imagery source available for this satellite.</div>';
}

function renderCrew(sat) {
  const panel = document.getElementById("crew-panel");
  const el = document.getElementById("crew-content");

  if (!sat.crew_aboard) {
    panel.hidden = true;
    return;
  }

  panel.hidden = false;
  if (sat.crew_aboard.length === 0) {
    el.innerHTML =
      '<div class="no-imagery">No crew data yet (run with --include-crew).</div>';
    return;
  }

  el.innerHTML = `<p>${sat.crew_aboard.length} real astronaut(s)/taikonaut(s) currently aboard, per Open Notify:</p>
    <ul>${sat.crew_aboard.map((name) => `<li>${name}</li>`).join("")}</ul>`;
}

function renderFireDetection(sat) {
  const panel = document.getElementById("fire-panel");
  const el = document.getElementById("fire-content");

  // Shown ONLY for the four satellites whose own instrument genuinely does
  // active-fire / thermal-hotspot detection -- MODIS on Terra/Aqua, VIIRS
  // on Suomi NPP/NOAA-20 (see site_data.py's _FIRE_SOURCE_BY_NORAD_ID).
  // The fire count is this satellite's OWN instrument's product from NASA
  // FIRMS (genuinely global, not US-only). Because these same thermal
  // sensors are what spot volcanic eruptions from orbit, the USGS volcano
  // alerts ride along here -- and ONLY here -- as honest, clearly-labelled
  // context, not as a claim that this satellite "watches volcanoes".
  if (!sat.fire_detection) {
    panel.hidden = true;
    return;
  }

  panel.hidden = false;
  const fd = sat.fire_detection;
  const parts = [];

  if (fd.count !== null && fd.count !== undefined) {
    parts.push(
      `<div class="status-row"><span class="label">Active fires detected worldwide in the last 24h, by this satellite's ${fd.instrument} instrument (NASA FIRMS)</span>` +
        `<br><strong>${fd.count.toLocaleString()}</strong> fire detections <span class="label">(${fd.source_note})</span></div>`,
    );
  } else {
    parts.push(
      `<div class="status-row"><span class="label">Active fire detection (${fd.instrument})</span><br>` +
        "Live count not set up on this deployment yet -- needs a free NASA FIRMS MAP_KEY (see README).</div>",
    );
  }

  // Volcano context -- only shown if there ARE elevated US volcanoes, and
  // explicitly framed as "this same thermal sensor also detects these".
  if (sat.volcano_alerts && sat.volcano_alerts.length > 0) {
    const colorToBadge = {
      RED: "badge-danger",
      ORANGE: "badge-warn",
      YELLOW: "badge-warn",
      GREEN: "badge-ok",
    };
    const rows = sat.volcano_alerts.map(
      (v) => `
      <div class="status-row">
        <span class="badge ${colorToBadge[v.color_code] || "badge-warn"}">${v.alert_level}</span>
        <strong>${v.volcano_name}</strong> (${v.observatory})
        <br><span class="label">As of ${v.sent_utc} UTC -- <a href="${v.notice_url}">USGS notice</a></span>
      </div>
    `,
    );
    parts.push(
      '<p class="panel-note" style="margin-top:1rem">Thermal sensors like this also spot volcanic hotspots. ' +
        "For authoritative alert levels, USGS currently lists these US volcanoes as elevated (US-only feed):</p>" +
        rows.join(""),
    );
  }

  el.innerHTML = `
    <p class="panel-note">This is real data from this satellite's own ${fd.instrument} instrument, via NASA FIRMS --
    the actual global count of fires it detected in the last 24 hours.</p>
    ${parts.join("")}
  `;
}

// Fetched client-side, live, at the moment a precipitation-watch satellite
// is selected -- NOT computed server-side and baked into data.json, because
// the satellite keeps moving (GPM orbits Earth roughly every 93 minutes),
// so a forecast for "wherever it was when the hourly pipeline last ran"
// would already be for the wrong place by the time someone loads the page.
// Open-Meteo is a real, free, keyless forecast API -- this is a genuine
// short-term weather-model forecast for the ground point below the
// satellite right now, not something the satellite itself measured (that's
// what the Imagery panel's real-time GPM rain-rate layer is for).
function renderPrecipitationForecast(sat) {
  const panel = document.getElementById("precipitation-panel");
  const el = document.getElementById("precipitation-content");

  if (sat.category !== "precipitation_watch") {
    panel.hidden = true;
    return;
  }

  const satrec = satrecFor(sat);
  const pos = satrec ? currentLatLon(satrec, new Date()) : null;
  if (!pos) {
    panel.hidden = true;
    return;
  }

  panel.hidden = false;
  el.innerHTML = "Loading ground forecast from Open-Meteo...";

  fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${pos.lat.toFixed(2)}&longitude=${pos.lng.toFixed(2)}&hourly=precipitation,snowfall&forecast_days=1&timezone=UTC`,
  )
    .then((r) => r.json())
    .then((data) => {
      const times = data.hourly.time;
      const precip = data.hourly.precipitation;
      const snow = data.hourly.snowfall;
      const nowHour = new Date().getUTCHours();
      const startIdx = times.findIndex(
        (t) => new Date(t + "Z").getUTCHours() === nowHour,
      );
      const rows = times
        .slice(Math.max(startIdx, 0), Math.max(startIdx, 0) + 6)
        .map((t, i) => {
          const idx = Math.max(startIdx, 0) + i;
          const hour = new Date(t + "Z").toISOString().slice(11, 16);
          return (
            `<div class="status-row"><span class="label">${hour} UTC</span><br>` +
            `${precip[idx].toFixed(1)} mm rain, ${snow[idx].toFixed(1)} cm snow (forecast)</div>`
          );
        });
      el.innerHTML = `
        <p class="panel-note">Ground weather forecast (Open-Meteo) at this satellite's current position
        (${pos.lat.toFixed(1)}, ${pos.lng.toFixed(1)}) -- a weather-model forecast, not something the satellite
        itself measured.</p>
        ${rows.join("")}
      `;
    })
    .catch(() => {
      el.innerHTML =
        '<div class="no-imagery">Could not load Open-Meteo forecast right now.</div>';
    });
}

// Fetched client-side, live, at the satellite's current position -- same
// reasoning as the precipitation forecast above (these satellites move too
// fast for an hourly server-side snapshot to still be at the right place).
// "marine" (Sentinel-3A, RADARSAT-2) uses Open-Meteo's real Marine Weather
// API (sea surface temperature/wave height); "wind" (Metop-B) uses
// Open-Meteo's regular forecast wind fields, matching ASCAT's real
// ocean-wind measurement. Real ocean-model/weather-model data either way,
// not something the satellite itself measured at that exact instant.
function renderOceanConditions(sat) {
  const panel = document.getElementById("ocean-panel");
  const el = document.getElementById("ocean-content");

  if (!sat.ocean_context) {
    panel.hidden = true;
    return;
  }

  const satrec = satrecFor(sat);
  const pos = satrec ? currentLatLon(satrec, new Date()) : null;
  if (!pos) {
    panel.hidden = true;
    return;
  }

  panel.hidden = false;
  el.innerHTML = "Loading ocean conditions from Open-Meteo...";

  const lat = pos.lat.toFixed(2);
  const lng = pos.lng.toFixed(2);
  const url =
    sat.ocean_context === "marine"
      ? `https://marine-api.open-meteo.com/v1/marine?latitude=${lat}&longitude=${lng}&hourly=wave_height,sea_surface_temperature&forecast_days=1&timezone=UTC`
      : `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=wind_speed_10m,wind_direction_10m&forecast_days=1&timezone=UTC`;

  fetch(url)
    .then((r) => r.json())
    .then((data) => {
      const times = data.hourly.time;
      const nowHour = new Date().getUTCHours();
      const idx = Math.max(
        times.findIndex((t) => new Date(t + "Z").getUTCHours() === nowHour),
        0,
      );
      const hour = new Date(times[idx] + "Z").toISOString().slice(11, 16);

      let rows;
      let note;
      if (sat.ocean_context === "marine") {
        const wave = data.hourly.wave_height[idx];
        const sst = data.hourly.sea_surface_temperature[idx];
        rows =
          `<div class="status-row"><span class="label">${hour} UTC</span><br>` +
          `${wave === null ? "n/a (land/no ocean-wave model here)" : wave.toFixed(1) + " m wave height"}, ` +
          `${sst === null ? "n/a" : sst.toFixed(1) + " °C sea surface temp"}</div>`;
        note =
          "Real ocean-model data (Open-Meteo Marine) at this satellite's current position -- " +
          "context for what this kind of satellite observes, not the satellite's own measurement at this instant.";
      } else {
        const speed = data.hourly.wind_speed_10m[idx];
        const dir = data.hourly.wind_direction_10m[idx];
        rows =
          `<div class="status-row"><span class="label">${hour} UTC</span><br>` +
          `${speed.toFixed(1)} km/h wind, ${dir.toFixed(0)}° direction</div>`;
        note =
          "Real weather-model wind data (Open-Meteo) at this satellite's current position -- " +
          "matches what its real ASCAT instrument measures (ocean wind speed/direction), though not the satellite's own reading at this instant.";
      }

      el.innerHTML = `<p class="panel-note">${note}</p>${rows}`;
    })
    .catch(() => {
      el.innerHTML =
        '<div class="no-imagery">Could not load Open-Meteo ocean data right now.</div>';
    });
}

export function mission(data, item, detail, live) {
  siteData = data;
  const sat = detail || item;
  simClock.sat = sat;
  const drawers = {
    passes: [live, renderPasses],
    imagery: [detail?.imagery, renderImagery],
    instruments: [detail?.instruments, renderInstruments],
    crew: [detail?.crew_aboard?.length, renderCrew],
    radio: [item.line1, renderRadio],
    fire: [detail?.fire_detection, renderFireDetection],
    precipitation: [
      detail?.category === "precipitation_watch" && live,
      renderPrecipitationForecast,
    ],
    ocean: [detail?.ocean_context && live, renderOceanConditions],
    "conjunction-watch": [true, renderConjunctionWatch],
    launches: [true, renderLaunches],
  };
  document.getElementById("desk-note").textContent =
    "Available tools for " +
    item.name +
    ". Passes and external feeds use current time, independent of playback.";
  for (const [key, [visible, render]] of Object.entries(drawers)) {
    const box = document.getElementById(key + "-panel");
    box.open = false;
    box.hidden = !visible;
    const content = document.getElementById(key + "-content");
    // Detach previous asynchronous responses when changing targets.
    content.replaceWith(content.cloneNode(false));
    box.ontoggle = () => {
      if (box.open && simClock.sat === sat) render(sat);
    };
  }
}
