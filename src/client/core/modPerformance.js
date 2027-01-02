import { intensity } from "./modulation.js";
const terminals = "M0 7h3V5h3v6H3V9H0zM16 7h-3V5h-3v6h3V9h3z";
const icons = {
  Unmapped: ["#a4adb7", terminals + "M6 6h1v1H6zM6 9h1v1H6zM9 6h1v1H9zM9 9h1v1H9z"],
  "Waiting for pickup": [
    "#ffbc5b",
    "M0 7h3V4h1v1h1v1h1v1h1v2H6v1H5v1H4v1H3V9H0zM16 7h-3V4h-1v1h-1v1h-1v1H9v2h1v1h1v1h1v1h1V9h3z",
  ],
  "Picked up": [
    "#71edce",
    terminals +
      "M6 7h4v2H6zM7 1h2v3H7zM7 12h2v3H7zM4 2h2v2H4zM10 2h2v2h-2zM4 12h2v2H4zM10 12h2v2h-2z",
  ],
};
export function indicator(state) {
  const [color, path] = icons[state];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" role="img" aria-label="Amount MIDI · ${state}" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="${color}" d="${path}"/></svg>`;
}
export function performanceStrip({ actions, contexts, midi, report }) {
  const row = document.createElement("section");
  row.className = "mod-controls";
  row.innerHTML =
    '<b>Amount</b><span></span><input aria-label="Amount" type="range" min="0" max="1" step="0.001" style="flex:1;min-width:70px;accent-color:#71edce"><input aria-label="Amount value" type="number" min="0" max="1" step="0.001" style="width:62px"><button>Learn MIDI</button><small style="flex-basis:100%;font-variant-numeric:tabular-nums"></small>';
  actions.after(row);
  const [, icon, slider, number, learn, summary] = row.children;
  let lane,
    name,
    item,
    callback,
    doc,
    drag = false;
  function cancel() {
    if (callback) midi()?.cancelControlLearn(callback);
    callback = null;
    learn.textContent = "Learn MIDI";
  }
  function valid() {
    return (
      lane === contexts.get() && lane.running?.parameterRun === run && doc === row.ownerDocument
    );
  }
  let run;
  learn.onclick = () => {
    if (callback) {
      cancel();
      report("Learn cancelled");
      return;
    }
    if (!valid() || !name) return;
    const manager = midi();
    callback = (binding) => {
      callback = null;
      learn.textContent = "Learn MIDI";
      if (valid()) report(manager.assignParameter(name, binding, true) || "Assigned to " + name);
    };
    if (!manager?.learnControl(true, callback)) {
      cancel();
      report("Select a MIDI input first.");
    } else learn.textContent = "Cancel Learn";
  };
  function write(input) {
    if (
      valid() &&
      name &&
      input.value !== "" &&
      input.validity.rangeOverflow === false &&
      !input.validity.rangeUnderflow
    ) {
      lane.parameters.setValue(name, input.valueAsNumber);
      if (input === number) slider.value = input.value;
      else number.value = input.value;
    }
  }
  slider.onpointerdown = () => {
    drag = true;
  };
  slider.onpointerup =
    slider.onpointercancel =
    slider.onlostpointercapture =
      () => {
        drag = false;
      };
  slider.oninput = () => write(slider);
  number.onchange = () => write(number);
  number.onkeydown = (e) => {
    if (e.key === "Enter") number.blur();
  };
  function update(c) {
    if (!item) return;
    if (doc !== row.ownerDocument) {
      cancel();
      doc = row.ownerDocument;
      drag = false;
    }
    if (!valid()) return;
    const p = lane.parameters,
      manager = midi();
    if (callback && !manager?.learningControl(callback)) cancel();
    const value = name ? p.getValue(name) : undefined;
    const available = Number.isFinite(value);
    slider.hidden = number.hidden = learn.hidden = icon.hidden = !available;
    if (available) {
      if (!drag && slider.valueAsNumber !== value) slider.value = String(value);
      if (doc.activeElement !== number && number.valueAsNumber !== +value.toFixed(3))
        number.value = String(+value.toFixed(3));
      const state = p.pickup(name),
        binding = p.binding(name);
      if (icon.dataset.state !== state) {
        icon.innerHTML = indicator(state);
        icon.dataset.state = state;
      }
      icon.title =
        name +
        " · " +
        state +
        (binding
          ? " · CC " +
            binding.number +
            " · Ch " +
            binding.channel +
            (!manager?.getActiveDevice() ? " · No MIDI input" : "")
          : " · No binding");
    }
    const signed = available && c.bipolar ? intensity(Math.round(value * 127), true) : (value ?? 1);
    const react =
      c.source === "Audio" ? Math.min(1, Math.max(0, p.getValue(item.reactControl) ?? 1)) : 1;
    const text = [
      !available
        ? "Unity (1) · no dedicated control"
        : c.bipolar
          ? "Signed " + signed.toFixed(3)
          : name,
      c.source === "Audio" ? "REACT " + react.toFixed(3) : "",
      "Strength " + (Math.min(1, Math.max(-1, signed)) * c.amount * react).toFixed(3),
    ]
      .filter(Boolean)
      .join(" · ");
    if (summary.textContent !== text) summary.textContent = text;
  }
  return {
    cancel,
    update,
    select(target, c) {
      cancel();
      item = target;
      row.hidden = !target;
      row.style.display = target ? "flex" : "none";
      if (!target) return;
      lane = contexts.get();
      run = lane.running?.parameterRun;
      doc = row.ownerDocument;
      name = item.amountControl;
      drag = false;
      update(c);
    },
  };
}
