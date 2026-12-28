export function resolvedRows({ value, origins }) {
  const rows = [];
  function visit(v, path) {
    if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length) {
      for (const [k, item] of Object.entries(v)) visit(item, [...path, k]);
    } else
      rows.push({
        path,
        value: JSON.stringify(v),
        origin: origins[JSON.stringify(path)] ?? "unknown",
      });
  }
  visit(value, []);
  return rows;
}
export function renderResolved(container, info) {
  const table = document.createElement("table");
  table.className = "resolved-values";
  table.innerHTML =
    "<thead><tr><th>Parameter</th><th>Effective value</th><th>From</th></tr></thead>";
  const body = table.createTBody();
  for (const { path, value, origin } of resolvedRows(info)) {
    const row = body.insertRow();
    row.insertCell().textContent = path.join(" › ") || "Root";
    row.insertCell().textContent = value;
    const badge = document.createElement("span");
    badge.dataset.origin = origin;
    badge.textContent =
      { template: "◇ Template", instrument: "◆ Instrument", scene: "● Scene" }[origin] ??
      "– Unspecified";
    badge.title = "Value supplied by " + origin;
    row.insertCell().append(badge);
  }
  container.replaceChildren(table);
}
