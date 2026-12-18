/** One operator panel for the two independent Spout heads. */
export function createPerformancePanel({ desktop, mount, onFocus, getFocus, getScene, notify }) {
  const panel = document.createElement("section");
  panel.className = "performance-contexts";
  panel.setAttribute("aria-label", "Performance outputs");
  panel.hidden = true;
  const toggle = document.createElement("button");
  toggle.type = "button";
  const outputs = document.createElement("div");
  outputs.className = "performance-context-grid";
  panel.append(toggle, outputs);
  mount.before(panel);

  let state;
  const views = new Map();
  const run = (promise) => promise.catch((error) => notify(error.message, { type: "error" }));
  toggle.onclick = () =>
    run(
      desktop.updateSettings({
        outputB: { enabled: !state.settings.outputB.enabled },
      }),
    );

  for (const id of ["a", "b"]) {
    const section = document.createElement("div");
    section.className = "performance-context";
    const focus = document.createElement("button");
    focus.type = "button";
    focus.className = "performance-context-focus";
    focus.textContent = `Output ${id.toUpperCase()}`;
    focus.onclick = () => onFocus(id);
    const canvas = document.createElement("canvas");
    canvas.width = 144;
    canvas.height = 81;
    canvas.setAttribute("aria-hidden", "true");
    const status = document.createElement("div");
    const scene = document.createElement("div");
    const start = document.createElement("button");
    start.type = "button";
    start.onclick = () =>
      run(start.dataset.live === "true" ? desktop.stopOutput(id) : desktop.startOutput(id));
    const resolution = document.createElement("select");
    resolution.setAttribute("aria-label", `Output ${id.toUpperCase()} resolution`);
    const sizes = [
      [960, 540],
      [1280, 720],
      [1920, 1080],
      [2560, 1440],
      [3840, 2160],
    ];
    for (const [w, h] of sizes) resolution.add(new Option(`${w}×${h}`, `${w}:${h}`));
    const rate = document.createElement("select");
    rate.setAttribute("aria-label", `Output ${id.toUpperCase()} frame rate`);
    for (const fps of [24, 25, 30, 50, 60, 120]) rate.add(new Option(`${fps} FPS`, fps));
    const alpha = document.createElement("input");
    alpha.type = "checkbox";
    alpha.setAttribute("aria-label", `Output ${id.toUpperCase()} alpha`);
    const alphaLabel = document.createElement("label");
    alphaLabel.append(alpha, " Alpha");
    const settingsKey = id === "a" ? "output" : "outputB";
    const configure = (configuration) =>
      run(desktop.updateSettings({ [settingsKey]: configuration }));
    resolution.onchange = () => {
      const [width, height] = resolution.value.split(":").map(Number);
      if (width && height) configure({ width, height });
    };
    rate.onchange = () => configure({ frameRate: Number(rate.value) });
    alpha.onchange = () => configure({ includeAlpha: alpha.checked });
    focus.prepend(canvas);
    section.append(focus, scene, status, start, resolution, rate, alphaLabel);
    outputs.append(section);
    views.set(id, { canvas, focus, status, scene, start, resolution, rate, alpha });
  }

  function render(next = state) {
    if (!next) return;
    state = next;
    const enabled = Boolean(state.settings?.outputB?.enabled);
    panel.hidden = !state.dualOutputAvailable;
    outputs.hidden = !enabled;
    document.body.classList.toggle("dual-output-enabled", enabled && !panel.hidden);
    toggle.textContent = enabled ? "Disable Output B" : "Enable Output B";
    if (!enabled || panel.hidden) return;
    for (const [id, view] of views) {
      const key = id === "a" ? "output" : "outputB";
      const output = state[key];
      const format = state.settings[key];
      const active = output?.state === "running" || output?.state === "starting";
      view.focus.setAttribute("aria-pressed", String(id === getFocus()));
      const selected = getScene(id);
      view.scene.textContent = selected
        ? `Bank ${selected.bank + 1} · Scene ${selected.slot + 1}`
        : "Bank 1 · Scene 1";
      view.status.textContent = output?.error || (active ? `${output.fps ?? "…"} FPS` : "Stopped");
      if (!active) clear(id);
      view.start.textContent = `${active ? "Stop" : "Start"} ${id.toUpperCase()}`;
      view.start.dataset.live = String(active);
      const size = `${format.width}:${format.height}`;
      if (!Array.from(view.resolution.options).some((option) => option.value === size)) {
        view.resolution.add(new Option(`${format.width}×${format.height}`, size));
      }
      view.resolution.value = size;
      const rate = String(format.frameRate);
      if (!Array.from(view.rate.options).some((option) => option.value === rate)) {
        view.rate.add(new Option(`${rate} FPS`, rate));
      }
      view.rate.value = rate;
      view.alpha.checked = format.includeAlpha;
    }
  }

  const lastFrame = new Map();
  function clear(id) {
    if (!lastFrame.delete(id)) return;
    const { canvas } = views.get(id);
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  }

  function draw(id, frame) {
    if (panel.hidden || outputs.hidden || document.body.classList.contains("ui-hidden")) return;
    const now = performance.now();
    if (now - (lastFrame.get(id) ?? 0) < 100) return;
    const canvas = views.get(id)?.canvas;
    if (!canvas) return;
    const drawing = canvas.getContext("2d");
    drawing.clearRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(canvas.width / frame.displayWidth, canvas.height / frame.displayHeight);
    const width = frame.displayWidth * scale;
    const height = frame.displayHeight * scale;
    drawing.drawImage(
      frame,
      (canvas.width - width) / 2,
      (canvas.height - height) / 2,
      width,
      height,
    );
    lastFrame.set(id, now);
  }

  return {
    render,
    draw,
    clear,
    getCanvas: (id) => (lastFrame.has(id) ? views.get(id)?.canvas : null),
  };
}
