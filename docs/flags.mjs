const $ = (id) => document.getElementById(id);
const time = (t) => new Date(t).toISOString().slice(0, 19).replace("T", " ");
const value = (n, d = 3) => (Number.isFinite(n) ? n.toFixed(d) : "—");
const methods = {
  residual: "Mismatch",
  elements: "Elements",
  "residual+elements": "Both",
  legacy: "Earlier record",
};
let loading, selection;
export async function showFlags(item, data) {
  selection = item;
  $("changes").hidden = !item.line1;
  if (!item.line1) return;
  try {
    loading ??= fetch("events.json", { cache: "no-cache" }).then(async (r) => {
      if (!r.ok) throw Error("Missing archive");
      const { events, snapshot } = await r.json();
      const names = new Map(data.fleet.map((s) => [s.norad_id, s.name]));
      const all = Object.entries(events).flatMap(([id, list]) =>
        list.map((e) => ({
          ...e,
          norad_id: +id,
          name: names.get(+id) || "NORAD " + id,
        })),
      );
      all.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
      return { all, snapshot };
    });
    const { all, snapshot } = await loading;
    if (selection !== item) return;
    const end = Date.parse(snapshot);
    function render() {
      const days = +$("window-days").value,
        method = $("signal").value;
      const fleet = $("scope").value === "all";
      const rows = all.filter(
        (e) =>
          (fleet || e.norad_id === item.norad_id) &&
          (!method || method === (e.detection || "legacy")) &&
          (!days || Date.parse(e.timestamp) >= end - days * 86400000),
      );
      const dual = rows.filter(
        (e) => e.detection === "residual+elements",
      ).length;
      const stats = $("flag-stats");
      stats.textContent = rows.length
        ? rows.length.toLocaleString() +
          " flags · " +
          new Set(rows.map((e) => e.norad_id)).size +
          (fleet ? " objects · " : " object · ") +
          dual +
          " flagged by both methods · Latest " +
          time(rows[0].timestamp) +
          " UTC"
        : "No recorded flags for this selection.";
      const mismatch = data.generated_at !== snapshot;
      $("flag-info").textContent =
        (mismatch
          ? "Snapshots differ. Refresh before comparing counts. "
          : "") +
        "Archive built " +
        time(end) +
        " UTC · " +
        all.length.toLocaleString() +
        " total flags. Time filters use this snapshot. Flags are not confirmed burns.";
      const list = $("flag-list");
      list.replaceChildren();
      let offset = 0;
      function more() {
        for (const e of rows.slice(offset, offset + 50)) {
          const tr = list.insertRow();
          const replay = document.createElement("a");
          replay.href = "replay.html?id=" + e.norad_id + "&flag=" + encodeURIComponent(e.timestamp);
          replay.textContent = time(e.timestamp) + " ↗";
          tr.insertCell().append(replay);
          const link = document.createElement("a");
          link.href = "atlas.html?id=" + e.norad_id;
          link.textContent = e.name + " · " + e.norad_id;
          tr.insertCell().append(link);
          const detail = document.createElement("details"),
            label = document.createElement("summary"),
            reason = document.createElement("p");
          label.textContent = methods[e.detection || "legacy"];
          reason.textContent =
            (e.reason || "No saved reason") +
            ". Update gap " +
            value(e.epoch_gap_days) +
            " days.";
          reason.style.cssText = "white-space:normal;width:240px";
          detail.append(label, reason);
          tr.insertCell().append(detail);
          for (const n of [
            value(e.residual_km),
            value(e.residual_km_per_day),
            value(e.delta_sma_km, 4),
            value(e.delta_incl_deg, 5),
          ])
            tr.insertCell().textContent = n;
        }
        offset += 50;
        $("more-flags").hidden = offset >= rows.length;
      }
      more();
      $("more-flags").onclick = more;
      $("export-flags").disabled = !rows.length;
      $("export-flags").onclick = () => {
        const a = document.createElement("a");
        a.download =
          "orbital-flags-" + (fleet ? "fleet" : item.norad_id) + ".json";
        a.href = URL.createObjectURL(
          new Blob(
            [
              JSON.stringify(
                {
                  snapshot,
                  days,
                  method,
                  meaning:
                    "Candidate orbital changes only. Timestamps are detections.",
                  rows,
                },
                null,
                2,
              ),
            ],
            { type: "application/json" },
          ),
        );
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
    }
    for (const id of ["window-days", "signal", "scope"])
      $(id).onchange = render;
    render();
  } catch {
    loading = null;
    $("flag-stats").textContent =
      "Archive unavailable. Reload to retry. The tracker snapshot reports " +
      item.maneuver_count +
      " flags for this object.";
    $("flag-list").replaceChildren();
    $("export-flags").disabled = true;
  }
}
