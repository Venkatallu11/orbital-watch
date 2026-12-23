// All times are Unix milliseconds. Integrate the union, never two simultaneous downlinks.
export function analyze(windows, { start, end, source, rate, capacity }) {
  const intervals = [];
  for (const { a, b } of [...windows].sort((x, y) => x.a - y.a)) {
    const last = intervals.at(-1);
    if (last && last.b >= a) last.b = Math.max(last.b, b);
    else intervals.push({ a, b });
  }
  let now = start,
    stored = 0,
    peak = 0,
    lost = 0,
    gap = 0,
    gapStart = start,
    seconds = 0,
    firstLoss = null;
  const trace = [[start, 0]];
  function advance(to, on) {
    const dt = (to - now) / 1000;
    if (!on && dt > gap) {
      gap = dt;
      gapStart = now;
    }
    if (on) seconds += dt;
    // Decimal GB, constant Mbps, empty recorder at start, discard on overflow.
    const slope = (source - (on ? rate : 0)) / 8000;
    const raw = stored + dt * slope;
    if (raw > capacity || raw < 0) {
      const limit = raw > capacity ? capacity : 0;
      const hit = now + (1000 * (limit - stored)) / slope;
      trace.push([hit, limit]);
      if (raw > capacity) {
        lost += raw - capacity;
        firstLoss ??= hit;
      }
    }
    stored = Math.min(capacity, Math.max(0, raw));
    peak = Math.max(peak, stored);
    now = to;
    trace.push([now, stored]);
  }
  for (const w of intervals) {
    advance(w.a, false);
    advance(w.b, true);
  }
  advance(end, false);
  return {
    seconds,
    gap,
    gapStart,
    peak,
    lost,
    firstLoss,
    stored,
    trace,
    intervals,
  };
}

export function findWindows(look, start, end, mask, site) {
  const windows = [];
  let a = look(start).el >= mask ? start : null;
  function close(b) {
    if (b <= a) return;
    // Sample long arcs too, then refine the highest sampled point locally.
    let best = a,
      top = look(a).el;
    for (let t = a + 10000; t < b; t += 10000) {
      const el = look(t).el;
      if (el > top) {
        top = el;
        best = t;
      }
    }
    if (look(b).el > top) best = b;
    let l = Math.max(a, best - 10000),
      r = Math.min(b, best + 10000);
    while (r - l > 500) {
      const d = Math.floor((r - l) / 3);
      if (look(l + d).el > look(r - d).el) r -= d;
      else l += d;
    }
    const peakTime = [a, b, best, Math.round((l + r) / 2)].sort(
      (x, y) => look(y).el - look(x).el,
    )[0];
    windows.push({
      site,
      a,
      b,
      peakTime,
      ...look(peakTime),
      clipped: a === start || b === end,
    });
  }
  for (let prev = start; prev < end;) {
    const t = Math.min(prev + 10000, end);
    if (look(t).el >= mask !== (a !== null)) {
      let lo = prev,
        hi = t;
      while (hi - lo > 250) {
        const mid = Math.floor((lo + hi) / 2);
        if (look(mid).el >= mask === (a !== null)) lo = mid;
        else hi = mid;
      }
      if (a === null) a = hi;
      else {
        close(lo);
        a = null;
      }
    }
    prev = t;
  }
  if (a !== null) close(end);
  return windows;
}

export function observer(lib, rec, lat, lon) {
  const rad = Math.PI / 180;
  const station = { latitude: lat * rad, longitude: lon * rad, height: 0 };
  return (t) => {
    const date = new Date(t);
    const pv = lib.propagate(rec, date);
    if (!pv?.position || rec.error)
      throw Error(
        "Orbit propagation failed. Choose another object or refresh the elements.",
      );
    const ecf = lib.eciToEcf(pv.position, lib.gstime(date));
    const { azimuth, elevation, rangeSat } = lib.ecfToLookAngles(station, ecf);
    if (![azimuth, elevation, rangeSat].every(Number.isFinite))
      throw Error("Invalid look angles.");
    return { el: elevation / rad, az: azimuth / rad, km: rangeSat };
  };
}
