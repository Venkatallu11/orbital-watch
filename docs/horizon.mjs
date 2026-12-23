// Pinhole projection from the propagated position. Camera points just below
// the forward limb. Intersect each ray with a spherical Earth in TEME.
const unit = ([x, y, z]) => {
  const r = Math.hypot(x, y, z);
  return [x / r, y / r, z / r];
};
const cross = ([a, b, c], [x, y, z]) => [
  b * z - c * y,
  c * x - a * z,
  a * y - b * x,
];
export function horizon(ctx, w, h, p, v, angle, texture, buffer) {
  const up = unit([p.x, p.y, p.z]),
    right = unit(cross([v.x, v.y, v.z], up)),
    forward = cross(up, right);
  const r = Math.max(6371.1, Math.hypot(p.x, p.y, p.z));
  const dip = Math.min(Math.PI / 2, Math.acos(6371 / r) + 0.19),
    c = Math.cos(dip),
    s = Math.sin(dip);
  const W = 400,
    H = Math.round((W * h) / w),
    f = Math.max(W, H) * 0.59;
  buffer.width = W;
  buffer.height = H;
  const g = buffer.getContext("2d"),
    image = g.createImageData(W, H),
    data = image.data;
  for (let y = 0; y < H; y++) {
    const b = (H / 2 - y) / f,
      d = b * c - s,
      a = c + b * s;
    if (d >= 0) continue;
    for (let x = 0; x < W; x++) {
      const q = (x - W / 2) / f,
        n = 1 + b * b + q * q;
      const disc = r * r * d * d - n * (r * r - 6371 ** 2);
      if (disc < 0) continue;
      const t = (-r * d - Math.sqrt(disc)) / n;
      const X = p.x + t * (a * forward[0] + d * up[0] + q * right[0]);
      const Y = p.y + t * (a * forward[1] + d * up[1] + q * right[1]);
      const Z = p.z + t * (a * forward[2] + d * up[2] + q * right[2]);
      const u = ((Math.atan2(Y, X) - angle) / (2 * Math.PI) + 2.5) % 1;
      const lat =
        0.5 - Math.asin(Math.max(-1, Math.min(1, Z / 6371))) / Math.PI;
      const tx = u * 1024,
        ty = Math.min(lat * 512, 511);
      const j = Math.floor(tx),
        row = Math.floor(ty),
        dx = tx - j,
        dy = ty - row;
      const k = 4 * (j + row * 1024),
        next = 4 * (((j + 1) % 1024) + row * 1024),
        below = row < 511 ? 4096 : 0;
      function sample(channel) {
        if (!texture) return 0;
        return (
          (1 - dy) *
            ((1 - dx) * texture[k + channel] + dx * texture[next + channel]) +
          dy *
            ((1 - dx) * texture[k + below + channel] +
              dx * texture[next + below + channel])
        );
      }
      const i = 4 * (y * W + x),
        glow = Math.exp(-Math.sqrt(disc / n) / 980);
      const grid = (u * 72) % 1 < 0.012 || (lat * 36) % 1 < 0.012 ? 20 : 0;
      data[i] = sample(0) + 5 + glow * 95 + grid;
      data[i + 1] = sample(1) + 22 + glow * 185 + grid;
      data[i + 2] = sample(2) + 46 + glow * 224 + grid;
      data[i + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  ctx.drawImage(buffer, -w / 2, -h / 2, w, h);
}
