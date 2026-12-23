import {showFlags} from "./flags.mjs";
import { analyze, findWindows, observer } from "./contact-model.mjs";
import { orbitView } from "./orbit-view.mjs";
const $ = (id) => document.getElementById(id);
const put = (id, s) => ($(id).textContent = s);
const lib = window.satellite,
  view = orbitView($("scene")),
  day = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 19).replace("T", " ");
const clock = (t) => iso(t).slice(5);
const minutes = (s) => (s / 60).toFixed(1) + " min";
let data, item, rec, epoch, period, base, current, timer, report;
const roles = {
  amateur:
    "Amateur radio spacecraft can relay signals or provide beacons for radio experiments.",
  communications:
    "Communications spacecraft relay information between distant users or networks.",
  space_telescopes:
    "Space telescopes observe the sky above much of Earth’s atmosphere.",
  earth_observation:
    "Earth observation missions study the surface, oceans or atmosphere from orbit.",
  space_stations:
    "The stations collection can include laboratories, visiting vehicles and related objects.",
  navigation:
    "Navigation spacecraft broadcast time and orbit information that receivers use to calculate position.",
  precipitation_watch: "This collection supports monitoring rain and snow.",
  asteroid_watch:
    "This collection follows objects associated with asteroid research.",
};
let records = [],
  byId = new Map();
function category(s) {
  if (s.meta?.OBJECT_TYPE === "R/B") return "rocket_body";
  if (s.meta?.OBJECT_TYPE === "DEB") return "debris";
  if (!s.line1) return "metadata_only";
  if (/\bR\/B\b/i.test(s.name)) return "rocket_body";
  if (/\bDEB\b/i.test(s.name)) return "debris";
  return s.category || "uncategorized";
}
function profile(s, detail) {
  if (category(s) === "rocket_body")
    return "The catalog identifies a rocket body, a launch vehicle stage left in orbit. Contact windows only describe viewing geometry.";
  if (category(s) === "debris")
    return "The catalog identifies orbital debris. Treat passes as geometric viewing opportunities only.";
  if (detail?.instruments?.description) return detail.instruments.description;
  const role = roles[s.category];
  return role
    ? "Catalog context · " +
        role +
        " Individual payload details are unverified."
    : "No verified mission description is available. Orbit or launch details alone cannot identify the payload’s purpose.";
}
function stop() {
  clearInterval(timer);
  timer = null;
  put("play", "Play ×60");
}
function position(t) {
  const pv = lib.propagate(rec, new Date(t));
  if (!pv?.position || rec.error || !Number.isFinite(pv.position.x))
    throw Error("Cannot propagate these elements. Try another object.");
  return pv;
}
function display(t, reset = false) {
  current = Math.round(t);
  const { position: p, velocity: v } = position(current);
  const angle = lib.gstime(new Date(current)),
    geo = lib.eciToGeodetic(p, angle);
  const deg = (x) => ((x * 180) / Math.PI).toFixed(2) + "°";
  const metrics = [
    ["Altitude", Math.round(geo.height) + " km"],
    ["Speed", Math.hypot(v.x, v.y, v.z).toFixed(2) + " km/s"],
    ["Period", minutes(period / 1000)],
    ["Latitude", deg(geo.latitude)],
    ["Longitude", deg(geo.longitude)],
    ["Inclination", deg(rec.inclo)],
  ];
  $("values").replaceChildren(
    ...metrics.map(([label, value]) => {
      const div = document.createElement("div"),
        strong = document.createElement("strong");
      strong.textContent = value;
      div.append(label, strong);
      return div;
    }),
  );
  put(
    "clock",
    iso(current) +
      " UTC · " +
      ((current - epoch) / day).toFixed(2) +
      " d from epoch",
  );
  $("clock").classList.toggle("warn", Math.abs(current - epoch) > 3 * day);
  $("time").value = ((current - base) / period) * 1000;
  view.update(
    p,
    angle,
    reset
      ? Array.from(
          { length: 241 },
          (_, i) => position(base + (period * i) / 240).position,
        )
      : null,
  );
}
function jump(t) {
  put("error", "");
  stop();
  base = t;
  try {
    display(t, true);
  } catch (e) {
    put("error", e.message);
    view.clear();
  }
}
function select() {
  stop();
  $("results").hidden = true;
  put("notice", "");
  put("error", "");
  item = byId.get(Number($("object").value));
  $("ready").hidden = !item;
  if (!item) {
    put("error", "No matches. Clear the search or change Collection to All objects.");
    syncObjectLinks(null);
    return;
  }
  history.replaceState(null, "", "?id=" + item.norad_id);
  const detail = data.satellites.find((s) => s.norad_id === item.norad_id);
  put(
    "identity",
    "NORAD " +
      item.norad_id +
      " · " +
      category(item).replaceAll("_", " ").toUpperCase(),
  );
  put("name", item.name);
  put("role", profile(item, detail));
  const m = item.meta;
  const status =
    {
      "+": "Operational",
      "-": "Nonoperational",
      P: "Partly operational",
      B: "Backup",
      S: "Spare",
      X: "Extended mission",
      D: "Decayed or deorbited",
    }[m?.OPS_STATUS_CODE] || "Unknown status";
  const decayed = !!m?.DECAY_DATE || m?.OPS_STATUS_CODE === "D";
  const kind =
    {
      PAY: "Payload",
      "R/B": "Rocket body",
      DEB: "Debris",
      UNK: "Unknown type",
    }[m?.OBJECT_TYPE] || "Type unknown";
  put(
    "bio",
    m
      ? [
          kind,
          m.OBJECT_ID,
          "Owner code " + (m.OWNER || "unknown"),
          "Launched " +
            (m.LAUNCH_DATE || "date unknown") +
            " · site " +
            (m.LAUNCH_SITE || "unknown"),
          m.DECAY_DATE ? "Decay recorded " + m.DECAY_DATE : "",
          "Catalog status · " + status,
        ]
          .filter(Boolean)
          .join(" · ")
      : "Launch record unavailable.",
  );
  const orbit = !!item.line1;
  showFlags(item,data);
  syncObjectLinks(item.norad_id);
  $("lab-link").href = "replay.html?id=" + item.norad_id;
  $("stage").hidden = $("values").hidden = $("evidence").hidden = !orbit;
  $("planner").hidden = !orbit || decayed;
  $("stage").parentElement.classList.toggle("single", !orbit);
  if (!orbit) {
    put(
      "story",
      "No orbital elements for this object in the tracker snapshot. A catalog entry alone cannot locate it in 3D.",
    );
    put("epoch", "Metadata only · CelesTrak SATCAT");
    return;
  }
  put(
    "extra",
    [
      detail?.instruments?.instruments?.join(", "),
      detail?.instruments?.data_products?.join(", "),
      detail?.achievements?.[0]?.headline,
      item.maneuver_count +
        " historical change flags. These can reflect element errors or drag. A maneuver requires confirmation.",
      "Snapshot " + data.generated_at,
    ]
      .filter(Boolean)
      .join(" · "),
  );
  put("tle", item.line1 + "\n" + item.line2);
  $("catalog").href =
    "https://celestrak.org/satcat/table-satcat.php?CATNR=" + item.norad_id;
  rec = lib.twoline2satrec(item.line1, item.line2);
  epoch = Math.round((rec.jdsatepoch - 2440587.5) * day);
  period = day / Number(item.line2.slice(52, 63));
  const inc = (rec.inclo * 180) / Math.PI,
    lat = Math.min(inc, 180 - inc);
  const sma = Math.cbrt(398600.44 * (period / 1000 / 2 / Math.PI) ** 2);
  const heights = [-1, 1].map((sign) =>
    Math.round(sma * (1 + sign * rec.ecco) - 6371),
  );
  put(
    "story",
    "About " +
      (day / period).toFixed(2) +
      " revolutions per day, " +
      (inc > 90
        ? "westward (retrograde)"
        : inc === 90
          ? "over the poles"
          : "eastward (prograde)") +
      ". The ground track reaches roughly " +
      lat.toFixed(1) +
      "° north and south. Estimated mean-element altitude range " +
      heights.join("–") +
      " km above a spherical Earth.",
  );
  const stale = decayed || Math.abs(Date.now() - epoch) > 2 * day;
  $("now").disabled = decayed;
  put(
    "epoch",
    "Element epoch " +
      iso(epoch) +
      " UTC" +
      (stale
        ? " · Historical or distant epoch · opens in replay."
        : " · Estimated position"),
  );
  $("epoch").classList.toggle("warn", stale);
  jump(stale ? epoch : Date.now());
}
function filter(id) {
  const q = $("search").value.toLowerCase().trim();
  const group = $("group").value;
  const list = records.filter(
    (s) =>
      (!group || (group === "3d" ? !!s.line1 : category(s) === group)) &&
      s.key.includes(q),
  );
  const selected =
    list.find((s) => String(s.norad_id) === q) ||
    list.find((s) => s.norad_id === id);
  const shown = list.slice(0, 2000);
  if (selected && !shown.includes(selected)) shown.unshift(selected);
  put(
    "count",
    list.length +
      " matches" +
      (list.length > 2000 ? " · first 2,000 + selection" : ""),
  );
  $("object").disabled = !shown.length;
  $("object").replaceChildren(
    ...shown.map(
      (s) =>
        new Option(
          (s.line1 ? "3D · " : "") + s.name + " · " + s.norad_id,
          s.norad_id,
        ),
    ),
  );
  if (selected) $("object").value = selected.norad_id;
  select();
}
$("group").onchange = () => filter(item?.norad_id);
$("search").oninput = () => filter(item?.norad_id);
$("object").onchange = () => {
  const id = Number($("object").value);
  $("search").value = "";
  filter(id);
};
$("focus").onclick = view.face;
$("reset").onclick = view.reset;
$("now").onclick = () => jump(Date.now());
function seek(t) {
  stop();
  try {
    display(t);
  } catch (e) {
    put("error", e.message);
  }
}
$("time").oninput = (e) => seek(base + (period * e.target.value) / 1000);
$("play").onclick = () => {
  if (timer) return stop();
  const offset = current - base >= period - 1 ? 0 : current - base,
    started = performance.now();
  put("play", "Pause");
  timer = setInterval(() => {
    const elapsed = Math.min(
      period,
      offset + (performance.now() - started) * 60,
    );
    try {
      display(base + elapsed);
    } catch (e) {
      put("error", e.message);
      stop();
    }
    if (elapsed >= period) stop();
  }, 80);
};
$("share").onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    put("share", "Link copied");
    setTimeout(() => put("share", "Copy object link"), 2000);
  } catch {
    prompt("Copy this link", location.href);
  }
};
function row(id, values) {
  const tr = $(id).insertRow();
  for (const v of values) tr.insertCell().append(v);
}
function plot(scenarios, config) {
  $("chart").replaceChildren();
  for (const [s, color] of [
    [scenarios.A, "#ffbf75"],
    [scenarios.both, "#62e9d0"],
  ]) {
    const line = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "polyline",
    );
    line.setAttribute(
      "points",
      s.trace
        .map(([t, v]) =>
          [
            ((t - config.start) * 960) / day,
            128 - (v / config.capacity) * 124,
          ].join(","),
        )
        .join(" "),
    );
    line.setAttribute("stroke", color);
    line.setAttribute("fill", "none");
    line.setAttribute("stroke-width", 3);
    $("chart").append(line);
  }
}
function compare() {
  stop();
  const config = Object.fromEntries(
    [...new FormData($("settings"))].map(([k, v]) => [k, Number(v)]),
  );
  config.start = current;
  config.end = current + day;
  const { start, end, mask } = config;
  if (Math.max(Math.abs(start - epoch), Math.abs(end - epoch)) > 3 * day)
    throw Error(
      "Outside the ±3 day planning limit. Reselect the object for epoch replay or use fresher elements.",
    );
  const windows = ["A", "B"]
    .flatMap((site) =>
      findWindows(
        observer(lib, rec, config["lat" + site], config["lon" + site]),
        start,
        end,
        mask,
        site,
      ),
    )
    .sort((x, y) => x.a - y.a);
  const scenarios = {
    A: analyze(
      windows.filter((w) => w.site === "A"),
      config,
    ),
    B: analyze(
      windows.filter((w) => w.site === "B"),
      config,
    ),
    both: analyze(windows, config),
  };
  report = {
    model:
      "SGP4 satellite.js 4.1.4 / ideal constant rates / empty start / UTC Unix ms / decimal GB / gap and seconds in seconds / angles in degrees",
    snapshot: data.generated_at,
    item: { ...item, key: undefined },
    config,
    windows,
    scenarios,
  };
  const { A, both } = scenarios;
  put("span", iso(start) + " → " + iso(end) + " UTC");
  put(
    "insight",
    "Adding B gives " +
      minutes(both.seconds - A.seconds) +
      " of extra visibility, shortens the longest gap by " +
      minutes(A.gap - both.gap) +
      " and avoids " +
      Math.max(0, A.lost - both.lost).toFixed(3) +
      " GB of modeled loss. Longest combined gap starts " +
      clock(both.gapStart) +
      " UTC.",
  );
  $("summary").replaceChildren();
  for (const [label, s] of Object.entries(scenarios))
    row("summary", [
      label === "both" ? "A + B" : label,
      minutes(s.seconds),
      minutes(s.gap),
      s.peak.toFixed(3),
      s.lost.toFixed(3),
      s.firstLoss === null ? "None" : clock(s.firstLoss),
    ]);
  plot(scenarios, config);
  $("passes").replaceChildren();
  for (const w of windows) {
    const peak = document.createElement("button");
    peak.textContent = clock(w.peakTime);
    peak.onclick = () => {
      jump(w.peakTime);
      view.face();
      $("scene").scrollIntoView({ block: "center" });
    };
    row("passes", [
      w.site + (w.clipped ? " *" : ""),
      clock(w.a),
      clock(w.b),
      minutes((w.b - w.a) / 1000),
      peak,
      w.el.toFixed(1) + "°",
      w.az.toFixed(1) + "°",
      Math.round(w.km) + " km",
    ]);
  }
  if (!windows.length)
    row("passes", ["Neither site sees this object above the mask."]);
  $("results").hidden = false;
}
$("settings").oninput = () => {
  $("results").hidden = true;
  put("notice", "Settings changed. Compare again to update the report.");
};
$("settings").onsubmit = (e) => {
  e.preventDefault();
  $("results").hidden = true;
  put("notice", "");
  try {
    compare();
  } catch (err) {
    put("notice", err.message);
  }
};
$("save").onclick = () => {
  const a = document.createElement("a");
  a.download =
    "orbit-" + report.item.norad_id + "-" + report.config.start + ".json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
try {
  if (!lib)
    throw Error("Satellite.js unavailable. Reload with network access.");
  const response = await fetch("data.json");
  if (!response.ok)
    throw Error("Catalog unavailable. Generate docs/data.json or retry later.");
  data = await response.json();
  data.fleet.sort((a, b) => a.name.localeCompare(b.name));
  const initial =
    Number(new URLSearchParams(location.search).get("id")) || 25544;
  function index() {
    records = [...byId.values()];
    const previous = $("group").value;
    $("group").replaceChildren(
      new Option("All objects", ""),
      new Option("With 3D orbit", "3d"),
    );
    for (const group of [...new Set(records.map(category))].sort())
      $("group").add(new Option(group.replaceAll("_", " "), group));
    $("group").value = previous;
    for (const s of records)
      s.key = [
        s.name,
        s.norad_id,
        s.line1?.slice(9, 17),
        s.meta?.OBJECT_ID,
        s.meta?.OBJECT_NAME,
      ]
        .join(" ")
        .toLowerCase();
  }
  for (const s of data.fleet) byId.set(s.norad_id, s);
  index();
  if(!byId.has(initial))$("group").value=""
  quickPicks(data.fleet,id=>{
    $("search").value=""
    $("group").value="3d"
    filter(id)
  })
  if (byId.has(initial)) filter(initial);
  try {
    const response = await fetch("catalog.json");
    if (!response.ok) throw Error("No index");
    const cat = await response.json();
    for (const [id, values] of Object.entries(cat.entries)) {
      const norad_id = Number(id);
      const meta = Object.fromEntries(
        cat.fields.map((field, i) => [field, values[i]]),
      );
      const s = byId.get(norad_id) || {
        norad_id,
        name: meta.OBJECT_NAME || "NORAD " + id,
      };
      s.meta = meta;
      byId.set(norad_id, s);
    }
    index();
    put(
      "coverage",
      records.length.toLocaleString() +
        " catalog objects including historical entries · " +
        data.fleet.length.toLocaleString() +
        " with 3D orbits · SATCAT index built " +
        iso(Date.parse(cat.built)) +
        " UTC",
    );
  } catch {
    put(
      "coverage",
      "SATCAT index unavailable. Showing the tracker snapshot only. Decay status unavailable.",
    );
  }
  const wanted = item?.norad_id || initial;
  if(byId.has(wanted))filter(wanted);
  if (!byId.has(wanted)) {
    $("object").selectedIndex = -1;
    select();
    syncObjectLinks(wanted);
    put("error", "No Atlas record for this ID. Choose a satellite above or open Cockpit for deep space probes.");
  }
} catch (e) {
  put("error", e.message);
}
