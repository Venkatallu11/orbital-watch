import { critical, hole } from "./light.mjs";
import { random, galaxies, web, renderParticles } from "./particles.mjs";
const $ = (id) => document.getElementById(id),
  put = (id, s) => ($(id).textContent = s);
const url = new URL(location.href),
  id = url.searchParams.get("id");
syncObjectLinks(id);
const scenes = {
  blackhole: {
    title: "The edge of light",
    model: "01  /  Schwarzschild lens",
    question: "Why can you see behind the disk?",
    guide:
      "Light from the far side bends over the shadow. Switch the lens off, then restore it and view the disk from above. The bright side changes with the direction of the orbiting gas.",
    method:
      "Numerical photon trajectories around a nonrotating black hole, viewed from far away. The model integrates u″ = 1.5u² − u with u = Schwarzschild radius / radius, and samples two disk crossings. The disk begins at 3 Schwarzschild radii. Brightness, rotating turbulence, photon ring accent and distant star field are stylized. This is a simulation, not a telescope image.",
    ref: [
      "NASA · Accretion disk visualization",
      "https://science.nasa.gov/svs/black-hole-accretion-disk-visualization/",
    ],
    defaults: { tilt: 0.18, yaw: 0, zoom: 1, beam: true, lens: true },
    presets: {
      "Nearly edge-on": { tilt: 0.06, lens: true },
      "Above the disk": { tilt: 1.56, lens: true },
      "No lens": { lens: false, tilt: 0.22 },
    },
    controls: [
      ["tilt", "Elevation above disk", 0.025, 1.57, 0.01],
      ["lens", "Gravitational lensing"],
      ["beam", "Doppler brightness"],
    ],
  },
  galaxy: {
    title: "A tidal encounter",
    model: "02  /  Restricted gravity",
    question: "Which stars escape the spiral arms?",
    guide:
      "Follow two tilted disks through their first encounter. Outer stars respond to the pull of the other core and stretch into tails. Rotate the view to separate apparent overlap from a close pass.",
    method:
      "Two mutually gravitating softened cores and 76,000 massless stellar tracers integrated with kick–drift–kick steps in dimensionless units. The Plummer softening length is 0.15. No gas dynamics, dynamical friction or tracer self-gravity. This illustrates tidal distortion, not a prediction of a merger. Colors distinguish simulated star populations.",
    ref: [
      "NASA · Interacting galaxies",
      "https://science.nasa.gov/mission/hubble/science-highlights/galaxy-details-and-mergers/",
    ],
    defaults: { tilt: 0.44, yaw: -0.32, zoom: 1.06, exposure: 1.05 },
    presets: {
      "First approach": { step: 0 },
      "Close pass": { step: 294 },
      "Tidal tails": { step: 480, zoom: 0.81 },
    },
    controls: [["exposure", "Star brightness", 0.35, 2, 0.05]],
  },
  universe: {
    title: "Threads of matter",
    model: "03  /  Cosmic web",
    question: "Can a flat view hide a void?",
    guide:
      "Thin the slice, then slowly rotate the volume. Bright knots appear where several strands intersect. Move the structure slider back to see the original distribution.",
    method:
      "A seeded geometric model of a Voronoi foam. 125,000 samples move outward from the nearest of 84 synthetic void centers in successively shorter steps. The structure control interpolates between original and displaced 3D positions. This does not model cosmic time, mass evolution or observed galaxy locations. Brightness represents projected tracer concentration.",
    ref: [
      "Illustris · Cosmological visualizations",
      "https://www.illustris-project.org/media/",
    ],
    defaults: {
      tilt: 0.26,
      yaw: 0.16,
      zoom: 1.07,
      exposure: 1.22,
      slice: 3,
      growth: 1,
    },
    presets: {
      "Initial field": { growth: 0, slice: 3 },
      Filaments: { growth: 1, slice: 3 },
      "Thin slice": { growth: 1, slice: 0.4, tilt: 0.05 },
    },
    controls: [
      ["growth", "Structure", 0, 1, 0.01],
      ["slice", "Slice half-depth", 0.1, 3, 0.05],
      ["exposure", "Brightness", 0.35, 2, 0.05],
    ],
  },
};
const canvas = $("space"),
  ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
const sky = document.createElement("canvas"),
  bloom = document.createElement("canvas");
let scene,
  state,
  system,
  paint,
  paused = false,
  dirty = true,
  time = 0,
  steps = 0,
  last = 0,
  credit = 0,
  webCache;
function stars() {
  const rand = random(381),
    w = sky.width,
    h = sky.height,
    g = sky.getContext("2d");
  g.fillStyle = "#02040b";
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 120; i++) {
    const x = rand() * w,
      y = h * (0.16 + (0.58 * x) / w + (rand() + rand() - 1) * 0.46),
      r = rand() * w * 0.23 + 20;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, i % 2 ? "#39488316" : "#8f544311");
    grad.addColorStop(1, "transparent");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < (w * h) / 270; i++) {
    const x = rand() * w,
      y = rand() * h,
      s = rand() ** 9;
    g.fillStyle = i % 4 ? "#badeff" : "#ffd8ae";
    g.globalAlpha = 0.15 + s * 0.84;
    g.fillRect(x, y, 0.55 + s, 0.55 + s);
    if (s > 0.94) {
      g.globalAlpha = 0.22;
      g.fillRect(x - 3, y, 7, 1);
      g.fillRect(x, y - 3, 1, 7);
    }
  }
  g.globalAlpha = 1;
}
function resize() {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const d = Math.min(devicePixelRatio, 1.65, Math.sqrt(1050000 / (w * h)));
  sky.width = canvas.width = Math.round(w * d);
  sky.height = canvas.height = Math.round(h * d);
  bloom.width = canvas.width >> 2;
  bloom.height = canvas.height >> 2;
  stars();
  paint = null;
  dirty = true;
}
function invalidate() {
  paint = null;
  dirty = true;
}
function readouts(values) {
  values.forEach(([label, v], i) => {
    const node = $("readings").children[i];
    node.firstChild.textContent = label;
    node.lastChild.textContent = v;
  });
}
for (let i = 0; i < 3; i++) {
  const node = document.createElement("div");
  node.append(
    document.createElement("small"),
    document.createElement("strong"),
  );
  $("readings").append(node);
}
function tick(now) {
  const dt = Math.min(0.075, (now - last) / 1000);
  if (dt < 0.032) return requestAnimationFrame(tick);
  last = now;
  if (document.hidden || (paused && !dirty)) return requestAnimationFrame(tick);
  if (!paused) {
    time += dt * state.speed;
    if (scene === "galaxy") {
      credit += dt * state.speed * 24;
      while (credit >= 1 && steps < 950) {
        system.step();
        steps++;
        credit--;
      }
      if (steps >= 950) pause(true);
    }
    if (scene === "universe") state.yaw += dt * 0.054 * state.speed;
  }
  if (scene === "blackhole") {
    paint ??= hole(ctx, sky, state);
    paint(time);
    readouts([
      ["Viewing angle", Math.round((state.tilt * 180) / Math.PI) + "°"],
      ["Shadow radius", state.lens ? critical.toFixed(2) + " Rs" : "Lens off"],
      ["Inner edge", "3 Rs"],
    ]);
  } else {
    renderParticles(ctx, sky, system, state);
    if (scene === "galaxy") {
      const [a, b] = system.cores;
      readouts([
        ["Stars", "76,000"],
        [
          "Core gap",
          Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]).toFixed(2) + " u",
        ],
        ["Model time", (steps * 0.012).toFixed(2) + " t"],
      ]);
    } else
      readouts([
        ["Tracers", "125,000"],
        ["Structure", Math.round(state.growth * 100) + "%"],
        ["Slice width", (state.slice * 2).toFixed(1) + " u"],
      ]);
  }
  const g = bloom.getContext("2d");
  g.drawImage(canvas, 0, 0, bloom.width, bloom.height);
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const [r, amount] of [
    [3, 0.58],
    [15, 0.33],
  ]) {
    ctx.filter = "blur(" + r + "px)";
    ctx.globalAlpha = amount;
    ctx.drawImage(bloom, 0, 0, canvas.width, canvas.height);
  }
  ctx.restore();
  dirty = false;
  requestAnimationFrame(tick);
}
function pause(value) {
  paused = value;
  put("play", paused ? (steps >= 950 ? "Restart" : "Play") : "Pause");
}
function advance(target) {
  if (!system || steps > target || !target)
    ((system = galaxies()), (steps = 0));
  while (steps < target) {
    system.step();
    steps++;
  }
  credit = 0;
}
function controls() {
  const cfg = scenes[scene];
  $("controls").replaceChildren();
  for (const [k, label, min, max, step] of [
    ...cfg.controls,
    ["speed", "Playback speed", 0.25, 3, 0.25],
  ]) {
    const wrap = document.createElement("label"),
      input = document.createElement("input"),
      out = document.createElement("output");
    input.id = k;
    if (min === undefined) {
      input.type = "checkbox";
      input.checked = state[k];
      wrap.append(input, label);
    } else {
      input.type = "range";
      input.min = min;
      input.max = max;
      input.step = step;
      input.value = state[k];
      wrap.append(label, out, input);
    }
    input.oninput = () => {
      state[k] = min === undefined ? input.checked : +input.value;
      if (k !== "speed") invalidate();
      updateLabels();
    };
    $("controls").append(wrap);
  }
  updateLabels();
}
function updateLabels() {
  for (const el of $("controls").querySelectorAll("input[type=range]")) {
    el.value = state[el.id];
    el.previousElementSibling.value =
      el.id === "tilt"
        ? Math.round((state.tilt * 180) / Math.PI) + "°"
        : state[el.id].toFixed(2) + (el.id === "speed" ? "×" : "");
  }
}
function choose(key, restore = false) {
  scene = Object.hasOwn(scenes, key) ? key : "blackhole";
  const cfg = scenes[scene];
  state = { speed: 1, ...cfg.defaults };
  time = steps = credit = 0;
  system = null;
  if (restore) {
    for (const k of Object.keys(state)) {
      if (!url.searchParams.has(k)) continue;
      const v = Number(url.searchParams.get(k));
      const bound = [
        ...cfg.controls,
        ["speed", "", 0.25, 3],
        ["zoom", "", 0.48, 3.5],
        ["yaw", "", -1000, 1000],
        ["tilt", "", -1.57, 1.57],
      ].find((l) => l[0] === k);
      if (typeof state[k] === "boolean") state[k] = !!v;
      else if (Number.isFinite(v) && bound && v >= bound[2] && v <= bound[3])
        state[k] = v;
    }
    time = Math.min(100000, Math.abs(+url.searchParams.get("time") || 0));
  }
  if (scene === "galaxy")
    advance(
      restore
        ? Math.min(950, Math.abs(parseInt(url.searchParams.get("step")) || 0))
        : 0,
    );
  if (scene === "universe") system = webCache ??= web();
  pause(
    (restore && url.searchParams.has("still")) ||
      matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  for (const el of document.querySelectorAll("[data-lab]"))
    el.setAttribute("aria-pressed", el.dataset.lab === scene);
  for (const k of ["title", "model", "question", "guide", "method"])
    put(k, cfg[k]);
  put("ref", cfg.ref[0] + " ↗");
  $("ref").href = cfg.ref[1];
  $("presets").replaceChildren();
  for (const [label, preset] of Object.entries(cfg.presets)) {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = () => {
      if (scene === "galaxy") {
        advance(preset.step);
        pause(true);
      }
      state = { speed: state.speed, ...cfg.defaults, ...preset };
      controls();
      invalidate();
    };
    $("presets").append(b);
  }
  controls();
  invalidate();
  if (!restore) history.replaceState(null, "", sceneURL(false));
}
function sceneURL(still = true) {
  const u = new URL("labs.html", location.href);
  if (id) u.searchParams.set("id", id);
  u.searchParams.set("lab", scene);
  if (still) {
    for (const [k, v] of Object.entries(state))
      u.searchParams.set(k, Number(v));
    u.searchParams.set("time", time);
    u.searchParams.set("step", steps);
    u.searchParams.set("still", 1);
  }
  return u.href;
}
function move(dx, dy, zoom = 1) {
  state.yaw += dx;
  state.tilt = Math.min(
    1.57,
    Math.max(scene === "blackhole" ? 0.025 : -1.57, state.tilt + dy),
  );
  state.zoom = Math.min(3.5, Math.max(0.48, state.zoom * zoom));
  updateLabels();
  invalidate();
}
const pointers = new Map();
canvas.onpointerdown = (e) => {
  pointers.set(e.pointerId, e);
  canvas.setPointerCapture(e.pointerId);
};
canvas.onlostpointercapture = (e) => pointers.delete(e.pointerId);
canvas.onpointermove = (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const other = [...pointers.values()].find((v) => v.pointerId !== e.pointerId);
  if (other) {
    const gap = (p) =>
      Math.hypot(other.clientX - p.clientX, other.clientY - p.clientY);
    move(0, 0, gap(e) / Math.max(1, gap(prev)));
  } else
    move((e.clientX - prev.clientX) / 160, (prev.clientY - e.clientY) / 210);
  pointers.set(e.pointerId, e);
};
canvas.onwheel = (e) => {
  e.preventDefault();
  move(0, 0, Math.exp(-e.deltaY * 0.001));
};
canvas.onkeydown = (e) => {
  const v = {
    ArrowLeft: [-0.15, 0],
    ArrowRight: [0.15, 0],
    ArrowUp: [0, 0.1],
    ArrowDown: [0, -0.1],
    "+": [0, 0, 1.12],
    "-": [0, 0, 0.9],
  }[e.key];
  if (v) {
    e.preventDefault();
    move(...v);
  }
};
$("less").onclick = () => move(0, 0, 0.83);
$("more").onclick = () => move(0, 0, 1.2);
$("play").onclick = () => {
  if (steps >= 950) advance(0);
  pause(!paused);
};
$("reset").onclick = () => choose(scene);
$("expand").onclick = () =>
  put(
    "expand",
    $("theatre").classList.toggle("cinema") ? "Exit cinema" : "⛶  Cinema",
  );
document.onkeydown = (e) => {
  if (e.key === "Escape" && $("theatre").classList.contains("cinema"))
    $("expand").click();
};
$("share").onclick = async () => {
  const link = sceneURL();
  try {
    await navigator.clipboard.writeText(link);
    put("share", "Scene link copied");
    setTimeout(() => put("share", "Copy scene link"), 1800);
  } catch {
    prompt("Copy this scene link", link);
  }
};
$("save").onclick = () => {
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  const g = copy.getContext("2d");
  g.drawImage(canvas, 0, 0);
  g.fillStyle = "white";
  g.font = "bold " + Math.max(12, canvas.width / 65) + "px system-ui";
  g.fillText(
    "ORBITAL WATCH    /    " + scenes[scene].title + "    ·    Simulation",
    18,
    canvas.height - 20,
  );
  const a = document.createElement("a");
  a.href = copy.toDataURL();
  a.download = "orbital-watch-" + scene + ".png";
  a.click();
};
for (const e of document.querySelectorAll("[data-lab]"))
  e.onclick = () => choose(e.dataset.lab);
new ResizeObserver(resize).observe(canvas);
resize();
choose(url.searchParams.get("lab"), true);
requestAnimationFrame(tick);
