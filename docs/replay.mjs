import {showBenchmark} from "./benchmark.mjs";
import { orbitView } from "./orbit-view.mjs";
import { run } from "./replay-model.mjs";
const $ = (id) => document.getElementById(id),
  put = (id, v) => ($(id).textContent = v);
const lib = window.satellite,
  view = orbitView($("earth"));
const date = (ms) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
const km = (x) => x.toFixed(3) + " km",
  signed = (x, n = 3) => (x >= 0 ? "+" : "") + x.toFixed(n);
const color = ["#6de6d3", "#ffbc75", "#bea6ff"];
const params = new URLSearchParams(location.search);
let catalog,
  all,
  choices = [],
  version = 0,
  frame;
const cache = new Map();
async function json(path) {
  const r = await fetch(path, { cache: "no-cache" });
  if (!r.ok)
    throw Error(
      "Archive unavailable. Please reload after the next site build.",
    );
  return r.json();
}
function metrics(id, items) {
  $(id).replaceChildren(
    ...items.map(([name, value, c]) => {
      const node = document.createElement("div"),
        strong = document.createElement("strong");
      strong.textContent = value;
      strong.style.color = c || "";
      node.append(name, strong);
      return node;
    }),
  );
}
function stop() {
  cancelAnimationFrame(frame);
  frame = null;
  put("play", "Play");
}
function graph(points) {
  const root = $("plot");
  root.replaceChildren();
  function shape(tag, attrs, label) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, val] of Object.entries(attrs)) node.setAttribute(key, val);
    if (label) node.textContent = label;
    root.append(node);
    return node;
  }
  const limit = Math.max(
    0.00001,
    ...points.flatMap((p) => p.rtn.map(Math.abs)),
  );
  for (const y of [20, 120, 220]) {
    shape("line", { x1: 104, x2: 892, y1: y, y2: y, stroke: "#345166" });
    shape(
      "text",
      {
        x: 96,
        y: y + 5,
        fill: "#bed6ec",
        "font-size": 18,
        "text-anchor": "end",
      },
      ((limit * (120 - y)) / 100).toPrecision(3),
    );
  }
  color.forEach((stroke, j) =>
    shape("polyline", {
      fill: "none",
      stroke,
      "stroke-width": 3,
      points: points
        .map((p, i) =>
          [104 + (i * 788) / 240, 120 - (p.rtn[j] / limit) * 100].join(","),
        )
        .join(" "),
    }),
  );
  const marker = shape("line", {
    y1: 4,
    y2: 236,
    stroke: "white",
    "stroke-width": 2,
  });
  return (i) => {
    for (const a of ["x1", "x2"]) marker.setAttribute(a, 104 + (i * 788) / 240);
  };
}
function duration(h) {
  if (h < 1 / 60) return (h * 3600).toFixed(3) + " s";
  if (h < 1) return (h * 60).toFixed(2) + " min";
  return h.toFixed(2) + " h";
}
function result(s) {
  put(
    "short",
    Math.min(s.gap, s.hours ?? 24) < 1
      ? "Gap below one hour. Check for a catalog revision before interpreting this case."
      : "",
  );
  $("bars").replaceChildren();
  if (s.hours) {
    const gain = s.old - s.updated;
    put(
      "verdict",
      gain === 0
        ? "Equal distances"
        : km(Math.abs(gain)) + (gain > 0 ? " closer" : " farther away"),
    );
    put(
      "explain",
      "At the next epoch, " +
        duration(s.hours) +
        " after B, each prediction was compared with the same later record C.",
    );
    for (const [label, v, c] of [
      ["A · Older", s.old, color[1]],
      ["B · Updated", s.updated, color[0]],
    ]) {
      const bar = document.createElement("div"),
        width = document.createElement("i");
      width.style.background = c;
      width.style.width = (100 * v) / Math.max(s.old, s.updated, 1e-15) + "%";
      bar.append(width);
      $("bars").append(label + " · " + km(v), bar);
    }
    put(
      "baseline",
      s.usual !== undefined
        ? "Across " +
            s.n +
            " earlier unflagged updates with similar timing, the median improvement was " +
            signed(s.usual) +
            " km. This case differs from that median by " +
            signed(gain - s.usual) +
            " km."
        : "Only " +
            s.n +
            " comparable earlier updates. At least five are needed for a baseline.",
    );
  } else {
    put("verdict", "No eligible follow-up");
    put(
      "explain",
      "The next distinct orbit is missing, outside the 24-hour window or unsuitable for propagation. This case is excluded from the forecast score.",
    );
    put("baseline", "The chart shows model divergence only.");
  }
  metrics("deltas", [
    ["Δ axis · km", signed(s.da, 4)],
    ["Δ tilt · °", signed(s.di, 5)],
    ["Δ eccentricity", signed(s.de, 6)],
  ]);
  put(
    "signature-note",
    s.kind +
      " · " +
      duration(s.gap) +
      " between A and B. The flag records a catalog change. Its cause is unknown.",
  );
}
function evidence(rows, s, sim, points, controls) {
  $("records").replaceChildren();
  rows.forEach(([l1, l2, sha], i) => {
    const details = document.createElement("details"),
      label = document.createElement("summary"),
      pre = document.createElement("pre"),
      link = document.createElement("a");
    const epoch =
      (lib.twoline2satrec(l1, l2).jdsatepoch - 2440587.5) * 86400000;
    label.textContent =
      ["A · Older model", "B · Updated model", "C · Later reference"][i] +
      "  /  " +
      date(epoch) +
      " UTC";
    pre.textContent = l1 + "\n" + l2;
    link.href = "https://github.com/Venkatallu11/orbital-watch/commit/" + sha;
    link.textContent = "Source commit " + sha.slice(0, 10) + " ↗";
    link.target = "_blank";
    link.rel = "noopener";
    details.append(label, pre, link);
    $("records").append(details);
  });
  const ok = sim.maxDifference < 1e-6;
  put(
    "audit",
    ok
      ? "Browser and Python separations agree within 1 mm for this case. This measures numerical consistency only."
      : "Numerical discrepancy: " +
          km(sim.maxDifference) +
          ". Review the input records before using these results.",
  );
  $("download").onclick = () => {
    const a = document.createElement("a");
    a.download = "orbit-replay-" + s.id + "-" + s.sha.slice(0, 8) + ".json";
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              case: s,
              controlTriplets: controls,
              controlFormat:
                "Each row = TLE1, TLE2, source commit, detection timestamp or null",
              source: "Orbital Watch state.json",
              models: rows.map(([line1, line2, commit, flag]) => ({
                line1,
                line2,
                commit,
                flag,
              })),
              units:
                "Positions, separations and semi-major axis in km, inclination in degrees, gaps in hours. RTN = B minus A in A frame. Minutes since B.",
              propagator: "satellite.js 6.0.1 SGP4 WGS72 TEME",
              startUTC: new Date(sim.start).toISOString(),
              maxDifferenceKm: sim.maxDifference,
              points,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}
async function select() {
  const token = ++version;
  stop();
  $("study").hidden = true;
  put("error", "");
  const index = +$("case").value,
    s = choices[index];
  $("prev").disabled = index <= 0;
  $("next").disabled = index >= choices.length - 1;
  $("share").disabled = !s;
  if (!s) {
    const id = $("satellite").value;
    syncObjectLinks(id);
    put(
      "error",
      "No eligible replay for this selection. Choose another satellite or reset the filters. ",
    );
    if (id) {
      const link = document.createElement("a");
      link.href = $("browse").href;
      link.textContent = "Open this object in Orbit Atlas ↗";
      $("error").append(link);
    }
    return;
  }
  history.replaceState(null, "", "?id=" + s.id + "&case=" + s.sha);
  syncObjectLinks(s.id);
  $("profile").href = "atlas.html?id=" + s.id;
  try {
    if (!cache.has(s.id))
      cache.set(s.id, await json("replay/" + s.id + ".json"));
    if (token !== version) return;
    const rows = cache.get(s.id).slice(s.i - 1, s.i + (s.hours ? 2 : 1));
    if (rows[1]?.[2] !== s.sha)
      throw Error("Archive changed during loading. Refresh the page.");
    const sim = run(lib, rows, s);
    const points = Array.from({ length: 241 }, (_, i) =>
      sim.sample((i * sim.span) / 240),
    );
    const controls = (s.controls || []).map((i) =>
      cache.get(s.id).slice(i - 1, i + 2),
    );
    const arc = sim.orbit();
    put("id", "NORAD " + s.id + " · FLAGGED " + date(s.flag) + " UTC");
    put("name", catalog.get(s.id) || "NORAD " + s.id);
    $("study").hidden = false;
    result(s);
    evidence(rows, s, sim, points, controls);
    const marker = graph(points);
    put(
      "range",
      "At B the models differed by " +
        km(s.separation) +
        ". Showing signed differences in km " +
        (s.hours
          ? "through C."
          : "for one orbit or 24 hours, whichever is shorter."),
    );
    put("left", "B · " + date(sim.start) + " UTC");
    put(
      "right",
      (s.hours ? "C" : "End") +
        " · " +
        date(sim.start + sim.span * 60000) +
        " UTC",
    );
    function seek(i, init = false) {
      const p = points[i],
        t = sim.start + p.minutes * 60000;
      $("scrub").value = i;
      marker(i);
      view.update(p.position, lib.gstime(new Date(t)), init ? arc : null);
      put("clock", date(t) + " UTC · B + " + p.minutes.toFixed(1) + " min");
      put("distance", km(p.km) + " apart");
      metrics(
        "rtn",
        ["Radial", "Transverse", "Normal"].map((v, j) => [
          v,
          signed(p.rtn[j]),
          color[j],
        ]),
      );
    }
    seek(0, true);
    $("scrub").oninput = (e) => {
      stop();
      seek(+e.target.value);
    };
    $("plot").onclick = (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      stop();
      seek(
        Math.min(
          240,
          Math.max(
            0,
            Math.round(
              ((((e.clientX - r.left) / r.width) * 900 - 104) * 240) / 788,
            ),
          ),
        ),
      );
    };
    $("end").onclick = () => {
      stop();
      seek(240);
    };
    $("play").onclick = () => {
      if (frame) return stop();
      put("play", "Pause");
      const start = performance.now(),
        offset = +$("scrub").value % 240;
      let last = -1;
      function step(t) {
        const i = Math.min(240, offset + Math.floor((t - start) / 70));
        if (i !== last && i >= 0) {
          seek(i);
          last = i;
        }
        if (i === 240) stop();
        else frame = requestAnimationFrame(step);
      }
      frame = requestAnimationFrame(step);
    };
  } catch (e) {
    if (token === version) put("error", e.message);
  }
}
function timing(pool) {
  const table = $("robust");
  table.replaceChildren();
  for (const limit of [0, 1, 3, 6]) {
    const group = pool.filter(
      (s) => s.hours && Math.min(s.gap, s.hours) >= limit,
    );
    const gains = group.map((s) => s.old - s.updated).sort((a, b) => a - b);
    const n = group.length,
      half = Math.floor(n / 2);
    const matched = group.filter((s) => s.usual !== undefined);
    const ratio = (x, y) => (y ? ((100 * x) / y).toFixed(1) + "%" : "—");
    const row = table.insertRow();
    for (const value of [
      limit ? limit + " h" : ">0",
      n,
      new Set(group.map((s) => s.id)).size,
      ratio(gains.filter((g) => g > 0).length, n),
      n
        ? signed((gains[half] + gains[Math.floor((n - 1) / 2)]) / 2) + " km"
        : "—",
      matched.length
        ? matched.filter((s) => s.old - s.updated > s.usual).length +
          " / " +
          matched.length
        : "—",
    ])
      row.insertCell().textContent = value;
  }
}
function filter(initial = false) {
  const q = $("satellite").value,
    out = $("outcome").value,
    kind = $("signature").value;
  choices = all.filter(
    (s) =>
      (!q || String(s.id) === q) &&
      s.kind.includes(kind) &&
      (!out ||
        {
          win: s.updated < s.old,
          loss: s.updated >= s.old,
          peers: s.usual !== undefined,
          pending: !s.hours,
        }[out]),
  );
  timing(choices);
  const limit = +$("floor").value;
  if (limit)
    choices = choices.filter(
      (s) => s.hours && Math.min(s.gap, s.hours) >= limit,
    );
  const requested = initial && (params.get("case") || params.get("flag"));
  const target = requested
    ? choices.findIndex((s) => s.sha === requested || s.flag === requested)
    : 0;
  if (target < 0) choices = [];
  $("bulk").disabled = !choices.length;
  $("bulk").onclick = () => {
    const a = document.createElement("a");
    a.download = "replay-cohort.json";
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify({
            filters: { q, out, kind, minimumHours: limit },
            units:
              "gap and hours in hours, old/updated/separation/da/positive gain in km, di in degrees. controls = indices of unflagged updates within object replay file.",
            cases: choices,
          }),
        ],
        { type: "application/json" },
      ),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  put(
    "matches",
    choices.length.toLocaleString() + " cases · detection time UTC",
  );
  const scored = choices.filter((s) => s.hours);
  const wins = scored.filter((s) => s.updated < s.old).length;
  put(
    "selection",
    target < 0
      ? "This flag is outside the replay study. The source log remains in the Atlas."
      : scored.length
        ? "Selection · " +
          wins.toLocaleString() +
          " of " +
          scored.length.toLocaleString() +
          " scored updates were closer (" +
          ((100 * wins) / scored.length).toFixed(1) +
          "%). " +
          (choices.length - scored.length) +
          " without an eligible follow-up."
        : "No scored follow-ups in selection.",
  );
  const frag = document.createDocumentFragment();
  choices.forEach((s, i) =>
    frag.append(
      new Option(date(s.flag) + " · " + (catalog.get(s.id) || s.id), i),
    ),
  );
  $("case").replaceChildren(frag);
  $("case").selectedIndex = target;
  select();
}
$("face").onclick = view.face;
$("fit").onclick = view.reset;
$("case").onchange = () => select();
for (const [id, d] of [
  ["prev", -1],
  ["next", 1],
])
  $(id).onclick = () => {
    $("case").selectedIndex += d;
    select();
  };
$("share").onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    put("share", "Link copied");
    setTimeout(() => put("share", "Copy case link"), 2000);
  } catch {
    prompt("Case link", location.href);
  }
};
try {
  if (!lib)
    throw Error("Orbit library unavailable. Check the network and refresh.");
  const [cases, data, stats] = await Promise.all(
    ["replay/cases.json", "data.json", "replay/index.json"].map(json),
  );
  all = cases;
  showBenchmark(cases,params.has("benchmark"));
  catalog = new Map(
    [...data.fleet, ...data.satellites.filter((s) => s.deep_space_status)].map(
      (s) => [s.norad_id, s.name],
    ),
  );
  const scored = all.filter((s) => s.hours),
    wins = scored.filter((s) => s.updated < s.old);
  metrics("totals", [
    ["TLE pairs · ≤24 h", all.length.toLocaleString()],
    ["Scored follow-ups", scored.length.toLocaleString()],
    [
      "Updated closer",
      scored.length
        ? ((wins.length / scored.length) * 100).toFixed(1) + "%"
        : "—",
      color[0],
    ],
  ]);
  put(
    "source",
    stats.snapshots.toLocaleString() +
      " snapshots · " +
      stats.elements.toLocaleString() +
      " distinct updates · " +
      stats.matched.toLocaleString() +
      " flags reproduced before gap filtering · " +
      new Set(scored.map((s) => s.id)).size +
      " scored objects",
  );
  const counts = new Map();
  for (const s of all) counts.set(s.id, (counts.get(s.id) || 0) + 1);
  const names = [...counts.keys()]
    .map((id) => ({ id, name: catalog.get(id) || "NORAD " + id }))
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }) ||
        a.id - b.id,
    );
  const picker = $("satellite"),
    search = $("query"),
    results = $("suggestions");
  picker.replaceChildren(
    new Option("All " + names.length + " objects with replays", ""),
  );
  for (const { id, name } of names)
    picker.add(new Option(name + " · " + id, id));
  const initial = params.get("id") || "25544";
  if (/^-?\d+$/.test(initial) && !counts.has(+initial)) {
    picker.add(
      new Option(
        (catalog.get(+initial) || "NORAD " + initial) + " · No replay",
        initial,
      ),
    );
  }
  picker.value = /^-?\d+$/.test(initial) ? initial : "";
  picker.disabled = search.disabled = false;
  function resetFilters() {
    $("floor").value = "0";
    $("outcome").value = $("signature").value = "";
  }
  function highlight() {
    for (const btn of $("quick").children)
      btn.setAttribute("aria-pressed", String(btn.value === picker.value));
  }
  function choose(id) {
    search.value = "";
    results.hidden = true;
    picker.value = id;
    resetFilters();
    highlight();
    filter();
  }
  picker.onchange = () => choose(picker.value);
  function shortcut(name, id) {
    const button = document.createElement("button");
    button.textContent = name;
    button.value = id;
    button.onclick = () => choose(id);
    return button;
  }
  quickPicks(
    names.map((s) => ({ norad_id: s.id })),
    choose,
  );
  highlight();
  search.oninput = () => {
    const q = search.value.trim().toLowerCase();
    results.replaceChildren();
    results.hidden = !q;
    if (!q) return;
    const matches = names.filter(
      (s) => s.name.toLowerCase().includes(q) || String(s.id).startsWith(q),
    );
    for (const { name, id } of matches.slice(0, 8))
      results.append(shortcut(name + " · " + id, id));
    if (!matches.length)
      results.append("No replay found. Try another name or open the Atlas.");
    else if (matches.length > 8)
      results.append(
        "Showing 8 of " + matches.length + ". Type more to narrow the list.",
      );
    const other = [...catalog].find(
      ([id, name]) =>
        !counts.has(id) && (String(id) === q || name.toLowerCase() === q),
    );
    if (other) {
      const link = document.createElement("a");
      link.href = "atlas.html?id=" + other[0];
      link.textContent = "Open " + other[1] + " in 3D Atlas ↗";
      results.append(link);
    }
  };
  search.onkeydown = (e) => {
    if (e.key === "Enter" && !results.hidden) {
      e.preventDefault();
      results.querySelector("button,a")?.click();
    }
    if (e.key === "Escape") {
      search.value = "";
      results.hidden = true;
    }
  };
  for (const id of ["outcome", "signature", "floor"])
    $(id).oninput = () => filter();
  $("clear").onclick = () => choose("");
  filter(true);
} catch (e) {
  put("source", "Archive unavailable");
  put("error", e.message);
}
