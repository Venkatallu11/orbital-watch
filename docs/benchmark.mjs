const $ = (id) => document.getElementById(id);
const percent = (n) => (n * 100).toFixed(1) + "%";
const average = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
export function balanced(cases) {
  const sorted = cases
    .filter(
      (s) =>
        s.hours > 0 && Number.isFinite(s.old) && Number.isFinite(s.updated),
    )
    .sort((a, b) => a.id - b.id || a.i - b.i);
  const kept = [],
    objects = new Map();
  for (const s of sorted) {
    const previous = kept.at(-1);
    if (previous?.id === s.id && s.i - previous.i < 3) continue;
    kept.push(s);
    if (!objects.has(s.id)) objects.set(s.id, []);
    objects.get(s.id).push(Number(s.updated < s.old));
  }
  const rates = Array.from(objects.values(), average);
  if (!rates.length) return null;
  // Seeded percentile bootstrap of entire objects, retaining each object's trajectory.
  let seed = 25544;
  const draw = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const samples = [];
  if (rates.length >= 20) {
    for (let i = 0; i < 2000; i++) {
      let sum = 0;
      for (let j = 0; j < rates.length; j++)
        sum += rates[Math.floor(draw() * rates.length)];
      samples.push(sum / rates.length);
    }
    samples.sort((a, b) => a - b);
  }
  return {
    eligible: sorted.length,
    objects: rates.length,
    rate: average(rates),
    interval: samples.length ? [samples[49], samples[1949]] : null,
    kept,
  };
}
function fleet(cases) {
  const result = balanced(cases);
  if (!result) {
    $("bounds").textContent = "No scored forecasts available.";
    return;
  }
  for (const [label, value] of [
    ["Satellites", result.objects],
    ["Retained updates", result.kept.length.toLocaleString()],
    ["Mean closer rate", percent(result.rate)],
  ]) {
    const box = document.createElement("div"),
      b = document.createElement("strong");
    b.textContent = value;
    box.append(label, b);
    $("balanced").append(box);
  }
  const flags = result.kept.map((s) => s.flag).sort();
  $("rangeDates").textContent =
    "Retained flags · " +
    flags[0].slice(0, 10) +
    " to " +
    flags.at(-1).slice(0, 10) +
    " UTC";
  const band = result.interval
    ? "95% object bootstrap interval " +
      result.interval.map(percent).join(" to ") +
      "."
    : "Too few objects for the bootstrap.";
  $("bounds").textContent =
    band +
    " " +
    (result.eligible - result.kept.length).toLocaleString() +
    " overlapping cases excluded. The interval reflects variation across sampled objects. Shared catalog biases may affect the whole fleet. The reference is the next catalog fit, and a closer prediction cannot establish a maneuver.";
  $("studyFile").disabled = false;
  $("studyFile").onclick = () => {
    const a = document.createElement("a");
    a.download = "orbital-watch-fleet-benchmark.json";
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify({
            method:
              "First non-overlapping A/B/C triplets by archive order per object. Mean per-object fraction updated < old. Bootstrap 2000 draws of objects with replacement, LCG seed 25544. Distances in km, gaps in hours.",
            ...result,
          }),
        ],
        { type: "application/json" },
      ),
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}
const date = (t) =>
  new Date(t).toISOString().slice(0, 19).replace("T", " ") + " UTC";
async function reference() {
  for (const path of ["replay/iss.json", "iss-reference.json"]) {
    try {
      const response = await fetch(path, {
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) continue;
      const raw = await response.text(),
        r = JSON.parse(raw);
      if (
        !r.points?.length ||
        !r.points.every(
          (p) => Number.isFinite(p.km) && p.rtn.every(Number.isFinite),
        )
      )
        continue;
      $("evidenceFile").href = URL.createObjectURL(
        new Blob([raw], { type: "application/json" }),
      );
      $("record").href =
        "https://github.com/Venkatallu11/orbital-watch/commit/" + r.commit;
      $("issue").textContent =
        (path.startsWith("replay") ? "" : "Archived example · ") +
        "NASA issued " +
        date(r.issued) +
        ". The ISS orbit was saved " +
        date(r.recorded) +
        ". Both paths are predictions. No later tracking updates enter this comparison.";
      $("comparison").hidden = false;
      chart(r.points);
      return;
    } catch (e) {
      console.warn("ISS comparison", e);
    }
  }
  $("issue").textContent =
    "ISS comparison unavailable. The fleet study runs separately.";
}
function chart(points) {
  const slider = $("sample"),
    axis = $("axis"),
    svg = $("trend");
  slider.max = points.length - 1;
  function render() {
    const idx = +slider.value,
      k = +axis.value;
    const values = points.map((p) => (k < 0 ? p.km : p.rtn[k]));
    const lo = Math.min(0, ...values),
      hi = Math.max(0, ...values),
      span = hi - lo || 1;
    const x = (i) => 92 + (530 * points[i].hours) / 72,
      y = (v) => 18 + (142 * (hi - v)) / span;
    const path = values.map((v, i) => x(i) + "," + y(v)).join(" ");
    const color = k < 0 ? "#75f1d7" : "#ffc382";
    svg.innerHTML = `<g font-family="monospace" font-size="19" fill="#c5d8ec">
 ${[hi, (lo + hi) / 2, lo].map((v) => `<path stroke="#335269" d="M92 ${y(v)}h530"/><text x="82" y="${y(v) + 6}" text-anchor="end">${v.toFixed(2)}</text>`).join("")}
 ${[0, 24, 48, 72].map((h) => `<text x="${92 + (519 * h) / 72}" y="193" text-anchor="middle">${h}h</text>`).join("")}
 <path stroke="#7595a8" stroke-dasharray="5 5" d="M92 ${y(0)}h530"/>
 <polyline points="${path}" stroke="${color}" stroke-width="3.4" fill="none"/>
 <path stroke="white" d="M${x(idx)} 12V163"/><circle cx="${x(idx)}" cy="${y(values[idx])}" r="6" fill="${color}" stroke="white"/></g>`;
    $("iss-distance").textContent = values[idx].toFixed(3) + " km";
    $("instant").textContent =
      "+" + points[idx].hours.toFixed(2) + " h · " + date(points[idx].utc);
    $("interpret").textContent =
      points.length +
      " samples over three days in the EME2000 frame. " +
      [
        "Positive means farther from Earth.",
        "Positive means ahead along NASA’s path.",
        "Positive means toward NASA’s orbit normal.",
      ][k];
    if (k < 0)
      $("interpret").textContent =
        points.length +
        " samples over three days in the EME2000 frame. Select a direction to see which component contributes most to separation.";
    $("worst").onclick = () => {
      slider.value = values
        .map(Math.abs)
        .indexOf(Math.max(...values.map(Math.abs)));
      render();
    };
  }
  slider.oninput = axis.onchange = render;
  svg.onclick = (e) => {
    const local = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      svg.getScreenCTM().inverse(),
    );
    const hours = (72 * (local.x - 92)) / 530;
    slider.value = points.reduce(
      (best, p, i) =>
        Math.abs(p.hours - hours) < Math.abs(points[best].hours - hours)
          ? i
          : best,
      0,
    );
    render();
  };
  render();
}
export function showBenchmark(cases, open) {
  const panel = $("benchmark");
  function show() {
    if (!panel.open) return;
    panel.ontoggle = null;
    fleet(cases);
    reference().finally(() => {
      $("printBench").disabled = false;
    });
    $("printBench").onclick = () => {
      document.body.classList.add("print-study");
      window.addEventListener(
        "afterprint",
        () => document.body.classList.remove("print-study"),
        { once: true },
      );
      window.print();
    };
  }
  panel.ontoggle = show;
  if (open) {
    panel.open = true;
    show();
    panel.scrollIntoView();
  } else if (panel.open) show();
}
