import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, findWindows } from "../docs/contact-model.mjs";
const cfg = { start: 0, end: 100000, capacity: 2, source: 800, rate: 1600 };
test("union is ordered, adjacent and overlapping access counted once", () => {
  const s = analyze(
    [
      { a: 30000, b: 60000 },
      { a: 20000, b: 40000 },
      { a: 60000, b: 80000 },
    ],
    cfg,
  );
  assert.equal(s.seconds, 60);
  assert.equal(s.gap, 20);
  assert.equal(s.lost, 0);
  assert.equal(s.stored, 2);
});
test("overflow followed by contact preserves loss", () => {
  const r = analyze([{ a: 50000, b: 100000 }], cfg);
  assert.equal(r.firstLoss, 20000);
  assert.equal(r.lost, 3);
  assert.equal(r.stored, 0);
});
test("no access and no input", () => {
  const r = analyze([], { ...cfg, source: 0 });
  assert.equal(r.gap, 100);
  assert.equal(r.firstLoss, null);
  assert.equal(r.peak, 0);
});
test("continuous visibility with slow link", () => {
  const windows = findWindows(() => ({ el: 40 }), 0, 100000, 10, "A");
  assert.equal(windows.length, 1);
  assert.ok(windows[0].clipped);
  const r = analyze(windows, { ...cfg, rate: 400 });
  assert.equal(r.gap, 0);
  assert.equal(r.lost, 3);
});
test("two crossings and peak refined inside sample bins", () => {
  const [w] = findWindows(
    (t) => ({ el: 20 - 10 * ((t - 45400) / 20100) ** 2 }),
    0,
    100000,
    10,
    "B",
  );
  assert.ok(Math.abs(w.a - 25300) < 250);
  assert.ok(Math.abs(w.b - 65500) < 250);
  assert.ok(Math.abs(w.peakTime - 45400) < 500);
  assert.equal(w.clipped, false);
});
