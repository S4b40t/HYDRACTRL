export function variationControls(parent, api) {
  const doc = parent.ownerDocument,
    wrapper = doc.createElement("div");
  wrapper.style.cssText =
    "display:flex;align-items:center;gap:5px;font:11px system-ui;flex-wrap:wrap;overflow-wrap:anywhere;max-width:100%";
  wrapper.innerHTML =
    '<span></span><select aria-label="Stage preset" style="max-width:112px"></select><label><input type="checkbox">Shared knob</label><button type="button">Cancel</button>';
  parent.append(wrapper);
  const select = wrapper.querySelector("select"),
    shared = wrapper.querySelector("input");
  wrapper.onpointerdown = (e) => e.stopPropagation();
  select.onchange = () => api.choose(select.value);
  shared.onchange = () => api.shared(shared.checked);
  wrapper.querySelector("button").onclick = api.cancel;
  return () => {
    const state = api.state();
    wrapper.querySelector("span").textContent =
      state.output.toUpperCase() +
      " · " +
      state.active +
      (state.variation ? " → " + state.variation.name : "");
    shared.checked = state.shared;
    select.replaceChildren();
    for (const p of [{ id: "", name: "Preset…" }, ...state.list]) {
      const opt = doc.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      select.append(opt);
    }
    select.value = state.variation?.id ?? "";
  };
}
