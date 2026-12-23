export function random(seed = 51) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const tau = Math.PI * 2;
export function galaxies(seed = 42, count = 76000) {
  const rand = random(seed),
    scatter = () => rand() + rand() + rand() - 1.5;
  // Plummer softened, G=1. Tracers feel both cores, but exert no forces.
  const cores = [
    [-1.35, 0, -0.15, 0.21, 0.248, 0, 1.1],
    [1.65, 0, 0.1833, -0.25667, -0.30311, 0, 0.9],
  ];
  const pos = new Float32Array(count * 3),
    vel = new Float32Array(count * 3),
    color = new Uint8Array(count * 3);
  for (let i = 0; i < count; i++) {
    const offset = i * 3,
      second = i >= count * 0.55,
      c = cores[+second],
      bulge = rand() < 0.23;
    const r = bulge ? 0.27 * rand() ** 2 : 0.06 + 1.22 * rand() ** 1.32;
    const tilt = second ? -0.88 : 0.23,
      cs = Math.cos(tilt),
      sn = Math.sin(tilt);
    const arm = rand() < 0.65 && !bulge;
    const a = arm
      ? (i % 2) * Math.PI + 3.5 * Math.log(0.33 + r) + scatter() * 0.46
      : rand() * tau;
    const x = r * Math.cos(a),
      y = r * Math.sin(a),
      z = scatter() * (bulge ? 0.26 : 0.052);
    const speed =
      Math.sqrt(c[6] / Math.pow(r * r + 0.0225, 1.5)) * (second ? 1 : -1);
    pos.set([c[0] + x, c[1] + cs * y - sn * z, c[2] + sn * y + cs * z], offset);
    vel.set(
      [
        c[3] - y * speed,
        c[4] + cs * x * speed,
        c[5] + sn * x * speed + scatter() * 0.045,
      ],
      offset,
    );
    const intensity = 0.26 + rand() ** 4 * 1.65;
    const rgb = bulge
      ? [61, 41, 24]
      : arm
        ? rand() < 0.075
          ? [126, 20, 48]
          : [27, 51, 97]
        : [43, 30, 29];
    for (let j = 0; j < 3; j++)
      color[offset + j] = Math.min(245, rgb[j] * intensity);
  }
  function kick(dt) {
    for (const c of cores) {
      for (let j = 0; j < pos.length; j += 3) {
        const x = c[0] - pos[j],
          y = c[1] - pos[j + 1],
          z = c[2] - pos[j + 2],
          r = x * x + y * y + z * z + 0.0225;
        const a = (c[6] * dt) / (r * Math.sqrt(r));
        vel[j] += x * a;
        vel[j + 1] += y * a;
        vel[j + 2] += z * a;
      }
    }
    const [a, b] = cores;
    const r =
      (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2 + 0.0225;
    for (let i = 0; i < 3; i++) {
      const f = ((b[i] - a[i]) * dt) / (r * Math.sqrt(r));
      a[3 + i] += b[6] * f;
      b[3 + i] -= a[6] * f;
    }
  }
  function step(dt = 0.012) {
    kick(dt / 2);
    for (let i = 0; i < pos.length; i++) pos[i] += vel[i] * dt;
    for (const c of cores) for (let i = 0; i < 3; i++) c[i] += c[i + 3] * dt;
    kick(dt / 2);
  }
  return { cores, pos, color, step, count };
}
// Illustrative Voronoi foam. Points approach the planes separating three
// nearby void centers, forming filaments. This is geometry, not cosmological data.
export function web(seed = 83, count = 125000) {
  const rand = random(seed),
    n = 84;
  const centers = Array.from({ length: n }, () => [
    rand() * 6 - 3,
    rand() * 5 - 2.5,
    rand() * 4 - 2,
  ]);
  const pos = new Float32Array(count * 3),
    origin = new Float32Array(count * 3),
    color = new Uint8Array(count * 3);
  for (let j = 0; j < pos.length; j += 3) {
    let x = rand() * 5.6 - 2.8,
      y = rand() * 4.6 - 2.3,
      z = rand() * 3.4 - 1.7;
    origin.set([x, y, z], j);
    // Relax along the outward normal of the closest cell in shrinking steps.
    const filament = rand() > 0.1;
    let distance = 0;
    for (let step = 0; step < 17; step++) {
      let near = 1e8,
        at;
      for (const v of centers) {
        const d = (x - v[0]) ** 2 + (y - v[1]) ** 2 + (z - v[2]) ** 2;
        if (d < near) {
          near = d;
          at = v;
        }
      }
      distance = Math.sqrt(near);
      const f =
        ((filament ? 0.31 : 0.067) * Math.pow(0.84, step)) /
        Math.max(0.01, distance);
      x += (x - at[0]) * f;
      y += (y - at[1]) * f;
      z += (z - at[2]) * f;
    }
    const spread = rand() ** 4 * 0.1 + 0.003;
    pos.set(
      [
        x + spread * (rand() - 0.5),
        y + spread * (rand() - 0.5),
        z + spread * (rand() - 0.5),
      ],
      j,
    );
    const l = (0.16 + rand() ** 3) * Math.min(2, distance ** 2);
    color.set([14 * l, 39 * l, 83 * l], j);
  }
  return { pos, origin, color, count };
}
export function renderParticles(ctx, sky, system, state) {
  const w = ctx.canvas.width,
    h = ctx.canvas.height;
  ctx.drawImage(sky, 0, 0);
  const frame = ctx.getImageData(0, 0, w, h),
    buf = frame.data;
  const { pos, origin, color } = system,
    scale = Math.min(w / 6.1, h / 4.9) * state.zoom;
  const a = Math.cos(state.yaw),
    b = Math.sin(state.yaw),
    c = Math.cos(state.tilt),
    d = Math.sin(state.tilt);
  for (let j = 0; j < pos.length; j += 3) {
    let x = pos[j],
      y = pos[j + 1],
      z = pos[j + 2];
    if (origin) {
      const t = state.growth;
      x = origin[j] + t * (x - origin[j]);
      y = origin[j + 1] + t * (y - origin[j + 1]);
      z = origin[j + 2] + t * (z - origin[j + 2]);
      if (Math.abs(z) > state.slice) continue;
    }
    const v = x * b + y * a,
      depth = v * d + z * c,
      k = (scale * 10) / (10 - depth);
    const sx = Math.floor(w / 2 + k * (x * a - y * b)),
      sy = Math.floor(h / 2 - k * (v * c - z * d));
    if (sx < 1 || sy < 1 || sx >= w - 1 || sy >= h - 1) continue;
    const at = (sy * w + sx) * 4;
    const bright = state.exposure * (origin ? 1.3 : 1) * (1 + depth * 0.105);
    for (let q = 0; q < 3; q++) {
      const f = color[j + q] * bright,
        i = at + q;
      buf[i] += f;
      buf[i - 4] += f * 0.26;
      buf[i + 4] += f * 0.26;
      buf[i - w * 4] += f * 0.26;
      buf[i + w * 4] += f * 0.26;
    }
  }
  ctx.putImageData(frame, 0, 0);
}
