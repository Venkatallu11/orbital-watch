function syncObjectLinks(id) {
  const suffix = id ? "?id=" + Number(id) : "";
  for (const link of document.querySelectorAll("[data-screen]")) {
    link.href = link.dataset.screen + ".html" + suffix;
  }
  for (const button of document.querySelectorAll("#quick button")) {
    button.setAttribute("aria-pressed", String(button.value === String(id)));
  }
}
function quickPicks(objects, onSelect) {
  for (const [name, id] of [
    ["ISS", 25544],
    ["Hubble", 20580],
    ["Landsat 8", 39084],
    ["Terra", 25994],
    ["Aqua", 27424],
    ["Chandra", 25867],
  ]) {
    if (!objects.some((s) => s.norad_id === id)) continue;
    const button = document.createElement("button");
    button.value = id;
    button.textContent = name;
    button.onclick = () => onSelect(id);
    document.getElementById("quick").append(button);
  }
}
