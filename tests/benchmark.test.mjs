import test from "node:test";
import assert from "node:assert/strict";
import { balanced } from "../docs/benchmark.mjs";
const row = (id, i, updated = 1) => ({ id, i, old: 2, updated, hours: 4 });
test("disjoint triplets, equal weights and no pending cases", () => {
  const report = balanced([
    row(1, 4),
    row(1, 3),
    row(1, 2),
    row(1, 1),
    row(2, 1, 2),
    { id: 3, i: 1 },
  ]);
  assert.deepEqual(
    report.kept.map((s) => s.i),
    [1, 4, 1],
  );
  assert.equal(report.rate, 0.5);
  assert.equal(report.interval, null);
  assert.equal(balanced([]), null);
});
test("bootstrap replicates are deterministic across input orders", () => {
  const cases = Array.from({ length: 40 }, (_, i) => row(i, 1, i % 3));
  const r = balanced(cases);
  assert.deepEqual(r, balanced(cases.reverse()));
  assert.ok(r.interval[0] < r.rate && r.rate < r.interval[1]);
});
test("benchmark readouts are separate from the replay case", async () => {
  const { readFile } = await import("node:fs/promises");
  const page = await readFile(new URL("../docs/replay.html", import.meta.url), "utf8");
  const ids = Array.from(page.matchAll(/\bid="([^"]+)"/g), m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes("iss-distance") && ids.includes("distance"));
});
