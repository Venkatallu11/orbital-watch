import test from "node:test";
import assert from "node:assert/strict";
import { diskRadius, critical } from "../docs/light.mjs";
import { galaxies, web } from "../docs/particles.mjs";
test("Schwarzschild photon capture and weak bending", () => {
  assert.ok(Math.abs(critical - 2.598076) < 1e-6);
  assert.equal(diskRadius(1, Math.PI), Infinity);
  assert.ok(diskRadius(3, Math.PI) > 1);
  assert.ok(Math.abs(diskRadius(20, Math.PI / 2) - 19.5) < 0.1);
});
test("encounter conserves core momentum and passes pericenter", () => {
  const {
    step,
    cores: [a, b],
    pos,
  } = galaxies(42, 120);
  const momentum = () =>
    a.slice(3, 6).map((x, i) => x * a[6] + b[3 + i] * b[6]);
  const p = momentum();
  let min = Infinity,
    when;
  for (let i = 1; i <= 480; i++) {
    step();
    const d = Math.hypot(...a.slice(0, 3).map((x, j) => x - b[j]));
    if (d < min) {
      min = d;
      when = i;
    }
  }
  assert.ok(Math.abs(when - 294) < 3);
  assert.ok(momentum().every((x, i) => Math.abs(p[i] - x) < 1e-10));
  assert.ok(pos.every(Number.isFinite));
});
test("shared cosmic slices regenerate the same field", () => {
  const m = web(83, 150);
  assert.deepEqual(m.pos, web(83, 150).pos);
  assert.notDeepEqual(m.origin, m.pos);
  assert.ok(m.pos.every(Number.isFinite));
});
