import test from "node:test";
import assert from "node:assert/strict";
import { relative, propagate } from "../docs/replay-model.mjs";

test("RTN resolves signed differences in the older frame", () => {
  const a = {
    position: { x: 0, y: 8, z: 0 },
    velocity: { x: -1, y: 0.2, z: 0 },
  };
  const b = { position: { x: 4, y: 11, z: -12 } };
  const d = relative(a, b);
  assert.deepEqual(d.rtn, [3, -4, -12]);
  assert.equal(d.km, 13);
});
test("Propagation failure is not plotted as zero error", () => {
  assert.throws(() => propagate({ sgp4: () => null }, { error: 6 }, 0));
});
