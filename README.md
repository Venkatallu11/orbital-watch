# Orbital Watch

**[Live tracker](https://venkatallu11.github.io/orbital-watch/)** · [Orbit Atlas source](docs/atlas.html)

## [Orbit Replay](https://venkatallu11.github.io/orbital-watch/replay.html)

Replay reconstructs consecutive two-line element sets A, B and C from the
Git history of state.json. It associates a flag with B only when one new
event appeared and the recorded separation can be reproduced to 1 cm.
The A to B gap must be positive and at most 24 hours. At the next eligible
epoch C (the immediate next distinct record, also within 24 hours), both
SGP4 forecasts are scored against C's own position. A positive gain
means B is closer. A case without a suitable C remains unscored.

Use the timing table to exclude near-simultaneous revisions. The control
group uses at most 30 prior unflagged B records for the same object, with
both gaps within a factor of two and the triplet ending before A. The
displayed baseline is the median gain across at least five such records.
Neither catalog fit is independent telemetry. A closer forecast cannot
confirm a burn. Cases can overlap, and percentages are event-weighted.

For a local study, use a full clone, generate website data as described
below and run these commands from the repo root. The audit compares the
Python WGS72 results against the exact browser SGP4 implementation.

```sh
orbital-watch-site-history --watchlist watchlist.json --repo . --replay-dir docs/replay --out docs/history.json
npm install --prefix /tmp/replay-audit satellite.js@6.0.1
node scripts/audit_replay.cjs /tmp/replay-audit/node_modules/satellite.js/dist/satellite.min.js
node --test tests/*.test.mjs
```

## Forecast benchmarks

[Open the comparison and printable report](https://venkatallu11.github.io/orbital-watch/replay.html?benchmark=1)

**ISS comparison.** During replay generation, the site downloads the
[NASA/JSC ISS trajectory](https://www.nasa.gov/general/spaceflight-nasa-gov-has-been-retired/).
It selects the last archived ISS TLE committed by the OEM creation time
with an epoch in the preceding 24 hours. That orbit remains fixed throughout.
Skyfield transforms SGP4 positions to geocentric ICRS axes and the J2000
frame bias rotates them to EME2000. The script samples actual OEM timestamps
at least an hour apart over the next 72 hours. Each difference is SGP4 minus
NASA, resolved in the NASA radial, transverse and orbit-normal basis.
The JSON includes the original TLE, Git commit, NASA state samples, source
file SHA-256, model positions and timestamps. The NASA URL rotates. When a
fresh comparison is unavailable the site labels a dated snapshot as archived.

**Fleet study.** Sort scored flags by archive index within each object. Retain
the first and then only cases at least three record indices after the previous
retained case. Count ties as no improvement. Average the per-object fractions
of closer predictions with equal weights. Resample whole objects with replacement
2,000 times and display percentile endpoints (ordered draws 50 and 1,950).
This is descriptive of the monitored population. Shared catalog errors,
selection on flags and temporal dependence can limit generalization.

**Use limits.** Both exercises compare predictions. Neither measures absolute
position accuracy, confirms propulsion events, or validates operational safety.
The offline tests include the installed SGP4 package's Julian-date verification
suite and reproduce the archived comparison within a metre. Independent tracking
observations and operator-confirmed maneuver records would be required for
stronger accuracy and detection claims.

## Telescope gallery and orbital change log

Both the tracker and [Atlas](https://venkatallu11.github.io/orbital-watch/atlas.html)
rotate credited [Webb](https://esawebb.org/images/feed/) and
[Hubble](https://esahubble.org/images/feed/) observations every 25 seconds
while visible. Select a title to read the archive description. Many observations
combine exposures and assign visible colors to infrared wavelengths.
The scheduled Pages build checks recent feeds and keeps JPEGs classified
as observations with an archive credit. Open tabs check for new releases
every ten minutes and prioritize unseen images. Network delays can extend
a slide. A curated set of archive links covers missed feed updates.
Add photos uses browser object URLs only, with no upload to the project.

In the Atlas, select a spacecraft and scroll to Possible maneuvers. Filter by
time or method, expand evidence for the recorded reason, or export the
matching records. The JSON is derived from the existing event log. A flag
records a detected discrepancy, not a verified thruster firing.

## Orbit Atlas and ground station study

Open **Explore full catalog in 3D** from the tracker. Search by name, NORAD
number or international designator. The full [SATCAT](https://celestrak.org/satcat/satcat-format.php)
index includes historical entries. Only records with elements in the fleet
snapshot support 3D. Category descriptions are context, not evidence of a
particular instrument. [Catalog status](https://celestrak.org/satcat/status.php)
does not establish a working radio. The optional index can fail independently
of the tracker. Check coverage and epoch labels before using a result.

**Demo for a university CubeSat team.** Use ISS 25544 as an example orbit.
Drag Earth, scrub one revolution, then compare two hypothetical sites.
Review the longest gap, recorder fill and lost data for A, B and both.
Select a peak to replay the geometry. Try increasing the elevation mask or
reducing recorder capacity. Export the report before changing the inputs.
A useful pilot would compare predicted windows with a team's station logs,
quantify missed opportunities and measure planning time saved. No operator
validation or agency endorsement is implied.

The 24-hour study uses satellite.js 4.1.4, sea-level sites, geometric look
angles, a 10-second scan and crossing refinement to 250 ms. Short grazing
passes can be missed. Numerical resolution is not prediction accuracy.
The ±3-day limit is a product guardrail. A single ideal radio uses the
union of access intervals. Input is continuous, initially empty storage
saturates at capacity and excess data is discarded. No terrain, weather,
link margin, competition, spacecraft attitude or real schedule is modeled.
Do not use for commanding, collision avoidance or operational scheduling.

### Run locally from the repository root

```sh
python -m pip install -e '.[dev]'
orbital-watch-site-data --watchlist watchlist.json --state state.json --object-names names.json --categories-file categories.json --instruments-file instruments.json --achievements-file achievements.json --events-out docs/events.json --out docs/data.json
python -m orbital_watch.atlas_catalog  # optional, or append a local SATCAT CSV path
python -m orbital_watch.sky_feed  # optional latest releases
python -m http.server 8000 --directory docs
```

Open http://localhost:8000/atlas.html?id=25544 with network access for the
propagator and optional Earth texture. Run `python -m pytest -q` and
`node --test tests/contact.test.mjs`. With a downloaded report, run
`python scripts/check_contacts.py report.json` for a same-elements Skyfield
comparison. Empty crossing sets provide no timing evidence.

## Existing monitoring pipeline

## What it does

On each scheduled run (`orbital_watch.cli`):
1. Fetches the latest TLE for each watched object — the curated
   `watchlist.json` plus whole CelesTrak catalog groups
   (`--watchlist-groups`: stations, weather, science, comms constellations,
   etc., one HTTP request per group), taking the fleet from dozens to
   hundreds of tracked objects.
2. Propagates the *previous* TLE forward to the new TLE's epoch (SGP4) and
   compares predicted vs. actual state — a large mismatch means the object
   did something SGP4 can't explain from the old elements, i.e. it maneuvered.
   A second, independent signal compares the Keplerian elements directly
   (semi-major axis / inclination / eccentricity deltas), catching plane
   changes and orbit raise/lower events even when the position residual
   happens to stay small.
3. Normalizes that residual by the time gap between the two TLEs (km/day,
   not raw km) before comparing it against the object's *own* rolling
   history — published research on this exact technique flags raw km as
   incomparable across objects with different TLE update cadences (a
   Starlink updated every ~4h vs. an object updated weekly), which is a
   real, documented cause of false positives this fixes. A Starlink
   satellite that station-keeps constantly still doesn't spam alerts, but
   a normally-quiet object that suddenly moves does.
4. Optionally (`--include-socrates`) pulls CelesTrak's free SOCRATES
   conjunction report and filters it to your watchlist — real collision-risk
   awareness without us reimplementing conjunction analysis.
5. Optionally (`--include-satnogs`) checks each object's recent SatNOGS
   observation success rate — an independent physical signal (not just
   catalog data) that something about the object changed.
6. Combines all three into **one digest** instead of three separate manual
   checks, alerts on anything anomalous (console + optional webhook), and
   persists maneuver events so `biography_cli` can show a timeline later.

Three companion tools round out what a manual analyst currently has to
piece together by hand:

- **`biography_cli`** — punch in a NORAD ID, get launch history + owner +
  plain-language maneuver timeline in one page, instead of piecing it
  together from SATCAT codes, Wikipedia, and newsletter archives.
- **`reentry_cli`** — given a nominal reentry time estimate (from an
  existing source — see "What this deliberately does NOT do" below) and its
  uncertainty window, produces the actual ground-track corridor the object
  could come down in, instead of the single false-precision pin/time news
  coverage usually reports.
- **`history_cli`** — reconstructs a satellite's full timeline (residual
  trend + every maneuver ever detected) from git's own commit history of
  `state.json`. No separate log file to maintain: every scheduled run
  already commits state back to the repo, so the history was already
  sitting there one commit per hour — this just walks it and reads it back
  as a clean timeline instead of raw `git log`/`git show` digging.

## Website

[3D Atlas](https://venkatallu11.github.io/orbital-watch/atlas.html) combines
the catalog, fleet overlay, pass planning and possible maneuver log. Ride along
projects a static night map from the propagated position toward the forward
horizon. Display filters only change colors. Nearby objects are estimates at
the displayed UTC instant, limited to elements within three days of that time.
Mission desk tools depend on the selected object and source availability.
Sunlight and a dark sky alone cannot establish naked-eye visibility.

## [Labs](https://venkatallu11.github.io/orbital-watch/labs.html)

Rotate, zoom, pause and copy a scene link to reproduce the camera and model
settings, or save a labeled PNG. All three scenes are illustrative simulations.

- Light integrates photon paths in Schwarzschild geometry and samples two
  intersections with a stylized luminous disk.
- Galaxies uses two softened gravitational cores and 76,000 massless tracers.
  The tracers do not attract each other. Time and distance are model units.
- Cosmic web uses seeded geometric filaments and 125,000 tracers to explore
  projection and slicing. It does not reconstruct a survey or cosmic evolution.

## Accuracy: what's a real fix vs. a hard ceiling

Public TLE data has a real, permanent precision ceiling no amount of code
fixes: ~1km accuracy right at epoch, degrading to 10s of km after a week
and up to ~100km after 10 days (published studies, see below) — free data
will never match a $2,500/month radar network, and this project says so
rather than overselling.

But research into this exact technique also flagged a **fixable** false-positive
cause that earlier versions didn't account for: raw km residual isn't
comparable across objects with different TLE update cadences. Three fixes,
each grounded in the research, not guessed:
1. **Per-day normalization** (`propagate.py`'s `position_error_km_per_day`)
   — the rolling baseline now compares km/day, not raw km, so a satellite
   updated every 4 hours and one updated weekly are judged on the same
   footing instead of one producing permanently "louder" numbers than the
   other for identical underlying behavior.
2. **TLE staleness surfaced everywhere** (`tle_age_days`) — every digest
   now shows how old each satellite's TLE is, flagged if over a week old,
   so anyone reading a number can judge its confidence themselves instead
   of every figure being presented with the same false precision.
3. **Space-Track/CelesTrak cross-availability** — already in place via the
   fallback logic; both being independently-run catalogs, agreement
   between them (when both are queried) is corroborating evidence.

**Explicitly not attempted, and why:** a real SatNOGS Doppler-shift
cross-check (comparing actual observed radio frequency to predicted) would
improve confidence further, but requires processing raw IQ/audio data — a
legitimately separate signal-processing project, not a quick accuracy fix.
Flagged as real future work, not faked.

## Status: what's actually confirmed live vs. still unverified

This started out built in a network-sandboxed environment, then got run
for real on GitHub Actions against live infrastructure (4 runs, 2026-07-04,
Venkatallu11/orbital-watch). That surfaced and fixed real bugs no amount of
offline testing would have caught — this section reflects that, not just
"tests pass."

As of run #5 (2026-07-04), **the whole pipeline is confirmed working end
to end with real data**, watching 10 real satellites (ISS, Hubble, Terra,
Aqua, Landsat 8, Suomi NPP, NOAA-19, NOAA-20, 2 Starlinks):

- **TLE fetch**: `Fetched 10 TLE(s) for 10 watched object(s).` One of the
  10 (a Starlink launched 2020, plausibly deorbited since) 404'd from
  CelesTrak; the code correctly skips just that one now (see below) or, at
  the time, fell back to Space-Track for the full batch and got all 10.
- **Space-Track fallback**: confirmed genuinely working with a real
  account's credentials, not just mocked.
- **SOCRATES**: real response, `No conjunctions involving your watchlist
  in the current 7-day SOCRATES run` — a legitimate result, not an error.
- **SatNOGS**: real observation-health data for all 10 satellites, e.g.
  `NORAD 37849 (Suomi NPP): 0/25 recent vetted observations were good --
  DEGRADED`, with numbers that changed between consecutive runs (proof
  it's live, not cached).
- **State persistence**: `state.json`/`digest.md` genuinely created and
  committed back to the repo after each run.

**What got fixed along the way, each caught by a real run, not by reasoning
about it in advance:**
- **SatNOGS field names**: the API field is `status` (not `vetted_status`,
  which isn't real) and the filter param is `norad_cat_id` (not
  `satellite__norad_cat_id`) — found by reading satnogs-network's actual
  source on GitLab before any live run, then confirmed correct by real data.
- **CelesTrak batch fetch**: a single comma-joined `CATNR` query for
  multiple IDs silently returns 0 results. Fixed to fetch one ID per
  request, and further hardened so one bad ID (404, decayed satellite)
  is skipped with a warning instead of discarding every other ID's
  already-fetched TLE — while a connection-level failure (the whole site
  unreachable) still propagates, so the Space-Track fallback engages
  instead of silently returning partial results.
- **SOCRATES endpoint path**: the real path is `SOCRATES/table-socrates.php`.
  An earlier "correction" (made before any live run, based on a mistaken
  search result) changed this to `SOCRATES-Plus/table-socrates.php`; a
  real run got a 404 on that exact path, proving it wrong. Reverted.
- **Packaging**: `pip install -r requirements.txt` only installed
  dependencies, not the `orbital_watch` package itself, so the CLI wasn't
  actually importable outside of pytest's test-only path hack. Fixed by
  installing via `pyproject.toml` instead.

**A real, confirmed infrastructure constraint (not a code bug):**
GitHub Actions runners share IP ranges across every workflow on GitHub
worldwide, and CelesTrak's usage policy firewalls IPs that exceed its
bandwidth limits — other projects report the same timeout, and it happened
here too (run #3). That's exactly why the Space-Track fallback exists and
why it's worth configuring those credentials even though CelesTrak alone
sometimes works fine.

**Update (2026-07-05): watchlist expanded from 10 to 50, then 51, real
satellites**, all pulled from CelesTrak's live GROUP/NAME catalogs via
`discover_cli.py` (not hand-guessed). Confirmed on a live run right after
the 10→50 expansion: **all 50 TLEs fetched successfully (zero 404s)**, and
`docs/data.json`/the live site regenerated and deployed without errors.
GPM Core Observatory (NORAD 39574) was added as the 51st satellite after
confirming its real NORAD ID live via `discover_cli.py --names GPM`. The
10-satellite figures above are the original run's real numbers, left as-is
as an honest historical record rather than silently rewritten.

**Still a documented best-guess, flagged in code:** the exact TCA date
format inside the SOCRATES CSV specifically (not yet seen a real response
body with an actual conjunction row to confirm against) — `_parse_tca`
tries ISO 8601 first, falls back to the human-readable format.

**Tested and passing (141 tests, all offline):**
SGP4 residual math and per-object rolling baseline, all parsers (against
fixtures built from confirmed real schemas), the reentry corridor math
(`skyfield`, fully offline), the biography generator, the unified digest,
the Space-Track rate limiter (confirmed to actually be called, not just
constructed), SATCAT owner-based auto-exclusion, the CelesTrak-to-Space-Track
fallback logic (including the per-satellite-vs-connection-failure
distinction above), git-history-based satellite timeline reconstruction
(against real temporary git repos, not mocked, including the
all-satellites-at-once precompute used for the website), the website
data-shaping layer (`site_data.py`, including honest imagery-source
mapping, categories, per-satellite instrument info, conjunctions, and
crew), the CelesTrak GROUP/NAME discovery tool, the GIBS layer verification
tool, the Open Notify crew fetcher, and full end-to-end CLI runs for all
entry points.

Run the self-test below to sanity-check connectivity from wherever you're
deploying this before turning on the schedule:
```bash
pip install -r requirements.txt
python -m orbital_watch.tle_client --selftest
# Expect: "OK: fetched N TLEs (e.g. ISS should be in there)"
```

## What this deliberately does NOT do

- **Doesn't predict reentry timing.** That needs atmospheric density
  modeling (solar activity, drag, tumbling) and even the best models carry
  ~±20% uncertainty on remaining orbital lifetime. `reentry_cli` takes a
  nominal time + uncertainty window as *input* (e.g. from Aerospace Corp's
  or CelesTrak's public decay predictions) and turns it into an honest
  corridor — a communication fix, not a physics upgrade.
- **Doesn't do full Doppler-curve analysis.** A true SatNOGS cross-check
  (comparing observed frequency shift to what the TLE predicts) needs
  signal processing over raw IQ data — a separate project. What's built
  instead is a simpler, still-useful proxy: tracking each object's
  observation *success rate* over time.
- **Isn't real-time and isn't a collision-avoidance system.** Detection
  latency is bounded by how often Space-Track/CelesTrak update a given
  object's TLE (hours to over a week, per object). This is an
  OSINT/awareness tool.
- **No public size/shape data.** USSPACECOM zeroed out RCS values in the
  public SATCAT in 2014; only object category (payload/debris/rocket body)
  is available for free.
- **Can't match LeoLabs/Slingshot precision** — they have real radar/optical
  sensors; this only has public TLEs and free community data.

## Setup

Either install it as a package (gives you the `orbital-watch`,
`orbital-watch-biography`, `orbital-watch-reentry`, `orbital-watch-history` commands directly):
```bash
pip install -e ".[dev]"
pytest tests/ -v      # 84 tests, all offline, no network needed
orbital-watch --help
```
Or just install dependencies and run modules directly with `python -m`:
```bash
pip install -r requirements-dev.txt
python -m pytest tests/ -v
python -m orbital_watch.cli --help
```
The rest of this README uses the `python -m orbital_watch.X` form; swap in
the installed command name if you went the package route.

To use Space-Track (richer/faster-updated catalog than CelesTrak, needed for
non-public/military objects): sign up yourself at
https://www.space-track.org/auth/createAccount (personal registration,
can't be done on your behalf), then:
```bash
export SPACETRACK_USER=you@example.com
export SPACETRACK_PASS=yourpassword
```
`SpaceTrackClient` enforces their documented rate limits itself (<30
requests/min, <300/hour, `ratelimit.py`) by sleeping as needed -- you don't
need to throttle your own polling interval to stay under them.

## Running it

```bash
cp watchlist.example.json watchlist.json   # edit with the NORAD IDs you care about

python -m orbital_watch.cli \
    --watchlist watchlist.json --state state.json \
    --source celestrak \
    --include-socrates --include-satnogs \
    --object-names names.json \
    --exclude-owners-file excluded_owners.json \
    --digest-out digest.md
```

Run this on a schedule — **a working GitHub Actions workflow is included**
at `.github/workflows/orbital-watch.yml` (hourly cron + manual
`workflow_dispatch`), which commits `state.json`/`digest.md` back to the
repo after each run since Actions runners are ephemeral, then generates and
deploys the website (see "Website" above). It needs a real
`watchlist.json` committed (not gitignored, unlike a personal one under a
different filename) — see the workflow file's header comment for the
one-time setup (copy the example, optionally add Space-Track/webhook repo
secrets, and the one-time "Settings → Pages → Source: GitHub Actions"
toggle for the website). Confirmed running live on this repo's own
schedule (see "Status" above for the real run history).

Auto-exclude noisy constellations by owner instead of hand-listing every
object (e.g. skip all Starlink station-keeping burns):
```json
// excluded_owners.json
["SpaceX"]
```
Omit `--satcat-file` to fetch SATCAT live for this; pass it to run fully
offline against a local CSV export instead. If the live fetch fails for
any reason, the run falls back to the unfiltered watchlist rather than
aborting — confirmed by a test that lets the real (blocked, in this
sandbox) network call fail and checks the fallback actually engages.

Optional webhook alerting (Discord/Slack-compatible incoming webhook):
```bash
export ALERT_WEBHOOK_URL=https://discord.com/api/webhooks/...
```

Optional real, global wildfire detection counts (NASA FIRMS) on the website's
Active Fire & Thermal Detection panel. Unlike NASA's APOD (which has a public
shared DEMO_KEY), FIRMS has no public key — sign up free at
[firms.modaps.eosdis.nasa.gov/api/map_key](https://firms.modaps.eosdis.nasa.gov/api/map_key/)
(2 minutes, no cost), then:
```bash
export FIRMS_MAP_KEY=your-key-here
```
Without this set, that panel still shows real US-only volcano status (USGS,
no key needed) and honestly says the fire-detection count isn't configured,
rather than silently omitting it or faking a number.

### Satellite biography

```bash
python -m orbital_watch.biography_cli \
    --norad-id 25544 --state state.json --out iss_biography.md
# omit --satcat-file to fetch live; pass it to run fully offline against a
# local CSV export instead
```

### Reentry corridor

```bash
python -m orbital_watch.reentry_cli \
    --tle-file object.tle \
    --nominal-time 2026-07-10T14:30:00Z --uncertainty-hours 8 \
    --geojson-out corridor.geojson
# open corridor.geojson at geojson.io or any GeoJSON-aware map viewer
```
This was manually smoke-tested end-to-end (not just via pytest) after
installing the package: real corridor computed, real GeoJSON file written.

### Satellite history

```bash
python -m orbital_watch.history_cli \
    --norad-id 25544 --object-name "ISS (ZARYA)" --repo . --out iss_history.md
```
Run this from inside the repo clone (or pass `--repo /path/to/orbital-watch`).
It reconstructs the object's full residual trend and every maneuver ever
detected by walking git's own commit history of `state.json` -- no separate
log file, no schema change, just reading back what the scheduled workflow
already committed one hour at a time. Manually verified against this
project's own real commit history (see "Status" above).

## Known limitations (physics and policy, not implementation gaps)

- **Noisy objects need their own baseline window to fill up**
  (`min_samples`, default 4) before they get a real verdict instead of
  "still building baseline" — or use `--exclude-owners-file` to skip known
  noisy constellations by owner entirely.
- SatNOGS cross-check only works for objects with known amateur-trackable
  transmitters — no help for classified/silent objects.
- Reentry corridor accuracy is only as good as the nominal-time/uncertainty
  estimate you feed it — garbage in, garbage out, by design (see above).
- The scheduled GitHub Actions workflow only fires on a `schedule` trigger
  once it's on the repo's default branch — see the workflow file's header
  comment.

## Architecture

```
src/orbital_watch/
  tle_client.py      TLE fetch (Space-Track / CelesTrak) + parser
  ratelimit.py       Sliding-window rate limiter (Space-Track's documented limits)
  propagate.py       SGP4 residual computation (per-day normalized) + TLE staleness
  baseline.py        Per-object rolling anomaly baseline
  history.py         Satellite timeline reconstruction from git's own state.json commits
  socrates.py        CelesTrak SOCRATES conjunction ingestion + watchlist filter
  satnogs.py         SatNOGS observation-health proxy signal
  satcat.py          SATCAT metadata fetch + parser + owner-based auto-exclusion
  reentry.py         Ground-track uncertainty corridor (skyfield)
  biography.py       Plain-English per-object report
  digest.py          Unified feed combining maneuvers + conjunctions + SatNOGS
  alert.py           Console + webhook alerting
  crew.py            Open Notify "who's in space now" fetch (server-side -- HTTP-only API, see docstring)
  store.py           JSON state persistence between scheduled runs
  cli.py             Main scheduled entry point
  biography_cli.py   Satellite biography entry point
  reentry_cli.py     Reentry corridor entry point
  history_cli.py     Satellite history entry point
  site_data.py       Shapes state.json + watchlist into docs/data.json (pure function, no I/O)
  site_data_cli.py   Website data-generation entry point
  site_history_cli.py  Website history-generation entry point (docs/history.json)
  discover.py        CelesTrak GROUP/NAME catalog fetch, for finding real satellites to add
  discover_cli.py    Watchlist-curation entry point (prints candidates, doesn't modify anything)
  verify_imagery.py     Confirms a candidate GIBS layer returns a real image
  verify_imagery_cli.py Imagery-layer-verification entry point
docs/                Static website (GitHub Pages): index.html, app.js, style.css, data.json + history.json (generated)
watchlist.json       52 real NORAD IDs the scheduled workflow watches
names.json           norad_id -> friendly display name
categories.json      norad_id -> category key (see "Website" above), used for the site's optgroup dropdown
instruments.json     norad_id -> real instrument/mission info (see "Website" above)
tests/               141 tests, fully offline
pyproject.toml       Packaging + console_scripts (orbital-watch, orbital-watch-biography, orbital-watch-reentry, orbital-watch-history, orbital-watch-site-data, orbital-watch-site-history, orbital-watch-discover, orbital-watch-verify-imagery)
.github/workflows/orbital-watch.yml         Scheduled run + website deploy (see above)
.github/workflows/discover-candidates.yml   Manual-only watchlist-curation helper (see "Website" above)
.github/workflows/verify-gibs-layers.yml    Manual-only imagery-layer-verification helper (see "Website" above)
```

## License

MIT — see [LICENSE](LICENSE). Maintained by [Venkatallu11](https://github.com/Venkatallu11).
