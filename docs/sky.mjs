const $ = (id) => document.getElementById("sky-" + id);
const interval = 25000;
let queue = [],
  current,
  prepared,
  paused = false,
  timer,
  version = 0,
  known = new Set(),
  checked;
const layers = [new Image(), new Image()];
for (const image of layers) {
  image.className = "sky-layer";
  image.alt = "";
  document.body.append(image);
}
let active = 0;
function schedule() {
  clearTimeout(timer);
  if (!paused && !document.hidden) timer = setTimeout(next, interval);
}
function load(entry) {
  const img = new Image();
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(null), 10000);
    img.onload = () => {
      clearTimeout(timeout);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timeout);
      resolve(null);
    };
    img.src = entry.url;
  });
}
function prepare() {
  const token = ++version;
  prepared = (async () => {
    for (const entry of [...queue]) {
      if (token !== version) return null;
      if (current?.url === entry.url) continue;
      const image = await load(entry);
      if (image) return { entry, image };
    }
    return null;
  })();
}
async function next() {
  clearTimeout(timer);
  if (!prepared) prepare();
  const token = version,
    ready = await prepared;
  if (token !== version) return;
  if (ready) {
    const { entry, image } = ready;
    current = entry;
    queue = queue.filter((i) => i.url !== entry.url);
    queue.push(entry);
    const previous = layers[active];
    active = 1 - active;
    const layer = layers[active];
    layer.src = image.src;
    layer.classList.add("active");
    previous.classList.remove("active");
    $("title").textContent = entry.title;
    if (entry.page) $("title").href = entry.page;
    else $("title").removeAttribute("href");
    $("credit").textContent = entry.credit;
    $("status").textContent = entry.local
      ? "YOUR PHOTO · THIS TAB ONLY"
      : "OBSERVATION · RELEASED " + entry.date.slice(0, 10) + " · 25 s";
  } else if (!current)
    $("title").textContent = "Archive images unavailable · retrying";
  prepare();
  schedule();
}
function add(entries, priority = false) {
  const fresh = entries.filter((e) => {
    if (!e.url || known.has(e.url)) return false;
    known.add(e.url);
    return true;
  });
  if (!fresh.length) return;
  queue = priority ? [...fresh, ...queue] : [...queue, ...fresh];
  prepare();
  if (!current || fresh[0].local) next();
}
async function refresh() {
  try {
    const r = await fetch("sky.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) return;
    const data = await r.json();
    if (data.checked === checked) return;
    checked = data.checked;
    $("status").title = "Archive checked " + checked;
    add(data.images, true);
  } catch {
    /* Continue rotating the last successful playlist. */
  }
}
$("pause").onclick = () => {
  paused = !paused;
  $("pause").textContent = paused ? "Resume" : "Pause";
  schedule();
};
$("next").onclick = next;
$("view").onclick = () => {
  const full = document.body.classList.toggle("sky-full");
  $("view").textContent = full ? "Back to tracker" : "View image";
  $("view").setAttribute("aria-pressed", full);
  for (const el of document.querySelectorAll("header,main,footer"))
    el.inert = full;
};
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.body.classList.contains("sky-full"))
    $("view").click();
});
$("upload").onclick = () => $("files").click();
$("files").onchange = (e) => {
  const files = Array.from(e.target.files)
    .filter(
      (f) =>
        ["image/jpeg", "image/png", "image/webp"].includes(f.type) &&
        f.size <= 15000000,
    )
    .slice(0, 12);
  $("note").textContent = files.length
    ? "Local photos stay in this tab. Reload to remove them."
    : "Choose JPEG, PNG or WebP under 15 MB.";
  add(
    files.map((f) => ({
      url: URL.createObjectURL(f),
      local: true,
      title: f.name,
      credit: "Personal image · source unverified",
    })),
    true,
  );
  e.target.value = "";
};
document.addEventListener("visibilitychange", () => {
  schedule();
  if (!document.hidden) refresh();
});
setInterval(() => {
  if (!document.hidden) refresh();
}, 600000);
refresh();
fetch("sky-archive.json")
  .then((r) => r.json())
  .then((entries) => add(entries))
  .catch(() => {});
