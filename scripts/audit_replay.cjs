// Usage: node scripts/audit_replay.cjs /absolute/path/to/satellite.min.js
const fs = require("node:fs");
const lib = require(process.argv[2]);
const load = (stem) =>
  JSON.parse(fs.readFileSync("docs/replay/" + stem + ".json"));
async function audit() {
  const { run } = await import("../docs/replay-model.mjs");
  const tracks = new Map();
  const cases = load("cases");
  if (!cases.length) throw Error("Empty study");
  let maximum = 0;
  for (const s of cases) {
    if (!tracks.has(s.id)) tracks.set(s.id, load(s.id));
    const rows = tracks.get(s.id).slice(s.i - 1, s.i + 2);
    if (rows[1][2] !== s.sha) throw Error("Source mismatch");
    const sim = run(lib, rows, s);
    if (!(sim.maxDifference < 1e-6))
      throw Error("Numerical disagreement for " + s.id + " " + s.sha);
    maximum = Math.max(maximum, sim.maxDifference);
  }
  console.log({ cases: cases.length, maximumKm: maximum });
}
audit().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
