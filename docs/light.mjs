// Schwarzschild null geodesics in the orbital plane of each ray.
// u = Rs/r, phi from the observer at infinity. Integrate once per impact parameter.
export const critical = 1.5 * Math.sqrt(3);
const steps = 512,
  bins = 3200,
  dPhi = (Math.PI * 2) / steps;
let rays, texture;
function integrate() {
  rays = new Float32Array(bins * steps);
  for (let j = 1; j < bins; j++) {
    let u = 0,
      v = 1 / (j / 100);
    for (let k = 1; k < steps; k++) {
      v += dPhi * 0.5 * (1.5 * u * u - u);
      u += dPhi * v;
      if (u <= 0 || u >= 1) break;
      v += dPhi * 0.5 * (1.5 * u * u - u);
      rays[j * steps + k] = u;
    }
  }
  // Periodic multi-scale brightness field, advected with differential rotation.
  texture = new Float32Array(512 * 1024);
  for (let r = 0; r < 512; r++) {
    const ring =
      0.58 +
      0.14 * Math.sin(r * 0.37) +
      0.09 * Math.cos(r * 1.83) +
      0.09 * Math.cos(r * 0.091);
    for (let j = 0; j < 1024; j++) {
      const a = (j * Math.PI) / 512;
      const warp =
        r +
        0.9 * Math.sin(a * 5 + r * 0.12) +
        2.4 * Math.sin(a * 3 + r * 0.037);
      let f = 0;
      for (let n = 1; n <= 32; n *= 2)
        f +=
          Math.sin(
            n * (warp * 0.12 + a * 3) + Math.sin(a * n * 2 + warp * 0.16),
          ) * Math.pow(n, -0.28);
      texture[r * 1024 + j] = Math.max(0.025, (ring + 0.145 * f) ** 2);
    }
  }
}
export function diskRadius(impact, angle) {
  if (!rays) integrate();
  const x = impact * 100,
    y = angle / dPhi,
    j = Math.floor(x),
    k = Math.floor(y);
  if (j < 1 || j + 1 >= bins || k < 0 || k + 1 >= steps) return Infinity;
  const i = j * steps + k,
    dy = y - k,
    dx = x - j;
  const u =
    (rays[i] * (1 - dy) + rays[i + 1] * dy) * (1 - dx) +
    (rays[i + steps] * (1 - dy) + rays[i + steps + 1] * dy) * dx;
  return u > 0 ? 1 / u : Infinity;
}
export function hole(ctx, sky, state) {
  const { width: w, height: h } = ctx.canvas;
  const unit = Math.min(w / 19, h / 12.3) * state.zoom;
  const sin = Math.sin(state.tilt),
    cos = Math.cos(state.tilt);
  ctx.drawImage(sky, 0, 0);
  const frame = ctx.getImageData(0, 0, w, h),
    pixels = frame.data;
  const background = pixels.slice();
  const size = w * h;
  const index = new Uint32Array(size),
    tex = new Uint32Array(size),
    red = new Float32Array(size),
    green = new Float32Array(size),
    blue = new Float32Array(size);
  let count = 0;
  for (let i = 0; i < size; i++) {
    const x = ((i % w) - w * 0.5) / unit,
      y = (h * 0.5 - Math.floor(i / w)) / unit;
    const b = Math.hypot(x, y) || 1e-5;
    const alpha = Math.atan2(sin, (-y * cos) / b);
    const phi = alpha < 0 ? alpha + Math.PI : alpha;
    let radius = state.lens ? diskRadius(b, phi) : b / Math.sin(phi);
    let secondary = false;
    if (state.lens && (radius < 3 || radius > 13)) {
      radius = diskRadius(b, phi + Math.PI);
      secondary = true;
    }
    const k = i * 4;
    if ((state.lens && b < critical) || (!state.lens && b < 1)) {
      pixels[k] = 1;
      pixels[k + 1] = 2;
      pixels[k + 2] = 5;
    } else if (state.lens) {
      const stretch = 1 - 5.5 / (b * b);
      const sx = Math.round(w * 0.5 + x * unit * stretch),
        sy = Math.round(h * 0.5 - y * unit * stretch);
      const source = (sy * w + sx) * 4;
      for (let c = 0; c < 3; c++) pixels[k + c] = background[source + c] || 0;
    }
    const rim = state.lens
      ? Math.exp(-Math.abs(b - critical) * 48) * 168 +
        Math.exp(-Math.abs(b - critical) * 7) * 12
      : 0;
    pixels[k] += rim;
    pixels[k + 1] += rim * 0.78;
    pixels[k + 2] += rim * 0.49;
    if (!(radius >= 3 && radius < 13)) continue;
    const r = (radius - 3) / 10;
    const row = Math.min(511, Math.floor(512 * Math.sqrt(r)));
    const az = Math.atan2(
      cos * Math.cos(phi) - ((sin * y) / b) * Math.sin(phi),
      (x / b) * Math.sin(phi),
    );
    const dop = state.beam
      ? Math.sqrt(1 - 1.5 / radius) /
        (1 + (cos * x) / Math.sqrt(2 * radius ** 3))
      : 1;
    const power =
      (secondary ? 0.72 : 1) *
      Math.min(1, r * 55) *
      Math.pow(1 - r, 2) *
      Math.pow(Math.max(0.2, dop), 2.45) *
      3.6;
    const heat = Math.min(1, Math.max(0.05, (1 - r) * dop));
    index[count] = k;
    tex[count] =
      row * 1024 +
      (Math.floor(
        ((az + state.yaw + (secondary ? Math.PI : 0)) * 512) / Math.PI,
      ) &
        1023);
    red[count] = power * 340;
    green[count] = power * (36 + 135 * heat);
    blue[count] = power * (8 + 86 * heat ** 2);
    count++;
  }
  const still = pixels.slice(),
    spin = new Int32Array(512);
  return (time) => {
    for (let j = 0; j < 512; j++)
      spin[j] = Math.floor(
        time * 220 * Math.pow(3 / (3 + 10 * (j / 512) ** 2), 1.5),
      );
    for (let n = 0; n < count; n++) {
      const k = index[n],
        t = tex[n],
        f = texture[(t & ~1023) + ((t + spin[t >> 10]) & 1023)];
      pixels[k] = still[k] + red[n] * f;
      pixels[k + 1] = still[k + 1] + green[n] * f;
      pixels[k + 2] = still[k + 2] + blue[n] * f;
    }
    ctx.putImageData(frame, 0, 0);
  };
}
