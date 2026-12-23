const dot = (a, b) => a.reduce((v, x, i) => v + x * b[i], 0);
const unit = (a) => a.map((x) => x / Math.hypot(...a));
const cross = ([x, y, z], [i, j, k]) => [
  y * k - z * j,
  z * i - x * k,
  x * j - y * i,
];
const xyz = (p) => [p.x, p.y, p.z];
export function relative(a, b) {
  const radial = unit(xyz(a.position)),
    normal = unit(cross(radial, xyz(a.velocity))),
    transverse = cross(normal, radial);
  const p = xyz(a.position),
    delta = xyz(b.position).map((x, i) => x - p[i]);
  return {
    km: Math.hypot(...delta),
    rtn: [radial, transverse, normal].map((axis) => dot(delta, axis)),
  };
}
export function propagate(lib, record, minutes) {
  const state = lib.sgp4(record, minutes);
  if (
    record.error ||
    !state?.position ||
    !state?.velocity ||
    !xyz(state.position).every(Number.isFinite)
  )
    throw Error("SGP4 failed for this interval.");
  return state;
}
export function run(lib, rows, s) {
  const models = rows.map((row) => lib.twoline2satrec(row[0], row[1]));
  const [a, b, c] = models;
  const start = (b.jdsatepoch - 2440587.5) * 86400000;
  const period = 1440 / Number(rows[1][1].slice(52, 63));
  const span = s.hours ? 60 * s.hours : Math.min(period, 1440);
  const sample = (t) => {
    const old = propagate(lib, a, t + s.gap * 60),
      updated = propagate(lib, b, t);
    return {
      minutes: t,
      ...relative(old, updated),
      position: updated.position,
    };
  };
  const check = sample(0);
  const diffs = [Math.abs(check.km - s.separation)];
  if (s.hours) {
    const ref = propagate(lib, c, 0);
    diffs.push(
      Math.abs(
        relative(ref, propagate(lib, a, (s.hours + s.gap) * 60)).km - s.old,
      ),
      Math.abs(relative(ref, propagate(lib, b, span)).km - s.updated),
    );
  }
  return {
    start,
    span,
    period,
    sample,
    maxDifference: Math.max(...diffs),
    orbit: () =>
      Array.from(
        { length: 241 },
        (_, i) => propagate(lib, b, (period * i) / 240).position,
      ),
  };
}
