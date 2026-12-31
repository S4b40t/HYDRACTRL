export function resolvedRows({ value, origins }) {
  const rows = [];
  function visit(v, path) {
    if (
      !origins[JSON.stringify(path)] &&
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      Object.keys(v).length
    ) {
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
export function renderResolved(container, info, reset, undo) {
  const table = document.createElement("table");
  table.className = "resolved-values";
  table.innerHTML =
    "<thead><tr><th>Parameter</th><th>Effective value</th><th>From</th></tr></thead>";
  if (info.context) {
    table.createCaption().textContent = info.context;
    const tools = table.tHead.rows[0].insertCell();
    const button = document.createElement("button");
    button.textContent = "Undo";
    button.onclick = undo;
    tools.append(button);
  }
  const body = table.createTBody();
  for (const { path, value, origin } of resolvedRows(info)) {
    const row = body.insertRow();
    row.insertCell().textContent = path.join(" › ") || "Root";
    row.insertCell().textContent = value;
    const badge = document.createElement("span");
    badge.dataset.origin = origin;
    badge.textContent =
      {
        defaults: "Defaults",
        module: "Module",
        preset: "Preset",
        implicit: "Implicit template",
        template: "◇ Template",
        instrument: "◆ Instrument",
        scene: "● Scene",
      }[origin] ?? "– Unspecified";
    badge.title = "Value supplied by " + origin;
    row.insertCell().append(badge);
    if (info.owners) {
      const cell = row.insertCell(),
        action = reset(info.owners[JSON.stringify(path)]);
      if (action) {
        const button = document.createElement("button");
        button.textContent = "Reset to inherited";
        button.onclick = action;
        cell.append(button);
      }
    }
  }
  for (const { field, owner } of info.masked ?? []) {
    const action = reset(owner);
    if (!action) continue;
    const row = body.insertRow();
    row.insertCell().textContent = field.join(" › ");
    row.insertCell().textContent = "Overridden above";
    row.insertCell().textContent = owner.layer;
    const button = document.createElement("button");
    button.textContent = "Reset to inherited";
    button.onclick = action;
    row.insertCell().append(button);
  }
  container.replaceChildren(table);
}
