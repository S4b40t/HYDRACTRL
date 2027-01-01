import { isContinuousAction } from "../core/midiControls.js";
import { groupParameterMappings } from "../core/midiParameterFamilies.js";
import { MAX_ARTICULATION_MS, MIDI_EASINGS } from "../core/sketchParameters.js";

function button(text, action) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = text;
  element.addEventListener("click", action);
  return element;
}

function bindingLabel(binding) {
  if (!binding) return "Unassigned";
  const type = binding.type === "cc" ? "CC" : "Note";
  return `Ch ${binding.channel + 1} · ${type} ${binding.number}${binding.mode ? " · Toggle" : ""}`;
}

function articulationControls(name, binding, definition, save) {
  const details = document.createElement("details");
  details.className = "midi-articulation";
  const summary = document.createElement("summary");
  summary.textContent = "Articulation";
  details.append(summary);
  const form = document.createElement("form");
  const fields = new Map();
  for (const [direction, label] of [
    ["attack", "Attack"],
    ["release", "Release"],
  ]) {
    const row = document.createElement("div");
    const duration = document.createElement("input");
    duration.type = "number";
    duration.min = "0";
    duration.max = String(MAX_ARTICULATION_MS);
    duration.step = "any";
    duration.style.width = "6em";
    duration.placeholder = String(definition[direction]);
    duration.value = binding.articulation?.[direction] ?? "";
    duration.setAttribute("aria-label", `${name} ${direction} duration (ms)`);
    const easeKey = `${direction}Ease`;
    const ease = document.createElement("select");
    ease.setAttribute("aria-label", `${name} ${direction} easing`);
    ease.add(new Option("Sketch default", ""));
    for (const [key, entry] of Object.entries(MIDI_EASINGS)) {
      ease.add(new Option(entry.label, key));
    }
    ease.value = binding.articulation?.[easeKey] ?? "";
    const caption = document.createElement("label");
    caption.append(`${label} (ms) `, duration);
    row.append(caption, ease);
    fields.set(direction, duration);
    fields.set(easeKey, ease);
    form.append(row);
  }
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.textContent = "Save articulation";
  form.append(submit);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const overrides = {};
    for (const [key, field] of fields) {
      if (field.value !== "") {
        overrides[key] = field.type === "number" ? field.valueAsNumber : field.value;
      }
    }
    save(overrides);
  });
  form.append(
    button("Use sketch defaults", () => {
      if (save({})) for (const field of fields.values()) field.value = "";
    }),
  );
  details.append(form);
  return details;
}

const TABS = [
  ["device", "Device"],
  ["navigation", "Navigation"],
  ["parameters", "Parameters"],
];
const NAVIGATION_FIELDS = [
  ["bank", "Bank selector"],
  ["slot", "Scene selector"],
  ["confirm", "Confirm scene"],
  ["previous", "Previous bank"],
  ["next", "Next bank"],
  ["audioGainHold", "Audio Gain Hold"],
  ["toggleOutputFocus", "Toggle Output Focus"],
];

export function createMidiUiPlugin() {
  return {
    id: "midi-ui",
    name: "MIDI Device UI",
    description: "MIDI devices, navigation and sketch parameters in Settings",

    setup(ctx) {
      const { stats, slots } = ctx.getPanels();
      const midi = stats?.midi;
      const manager = ctx.midi?.manager;
      if (ctx.isMobile || !midi || !manager) return;
      const container = midi.deviceContainer;
      if (!ctx.midi.supported) {
        const status = "MIDI unavailable in this browser";
        midi.statusText.textContent = status;
        container.textContent = status;
        return;
      }

      const tabs = document.createElement("div");
      tabs.className = "midi-tabs";
      tabs.setAttribute("role", "tablist");
      tabs.setAttribute("aria-label", "MIDI settings");
      const panels = new Map();
      const tabButtons = new Map();
      for (const [id, title] of TABS) {
        const tab = button(title, () => openTab(id));
        tab.id = `midi-tab-${id}`;
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", `midi-${id}`);
        tabs.append(tab);
        tabButtons.set(id, tab);
        const panel = document.createElement("section");
        panel.id = `midi-${id}`;
        panel.setAttribute("role", "tabpanel");
        panel.setAttribute("aria-labelledby", tab.id);
        panels.set(id, panel);
      }
      tabs.addEventListener("keydown", (event) => {
        const index = TABS.findIndex(([id]) => tabButtons.get(id) === event.target);
        const next = { ArrowLeft: index + 2, ArrowRight: index + 1, Home: 0, End: 2 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        const [id] = TABS[next % TABS.length];
        openTab(id);
        tabButtons.get(id).focus();
      });

      const deviceSelect = document.createElement("select");
      deviceSelect.setAttribute("aria-label", "MIDI input");
      const deviceStatus = document.createElement("p");
      const pads = document.createElement("div");
      pads.className = "midi-actions";
      panels.get("device").append(deviceStatus, deviceSelect, pads);

      const parameters = panels.get("parameters");
      const location = document.createElement("p");
      const filter = document.createElement("select");
      filter.setAttribute("aria-label", "Parameter filter");
      for (const [value, label] of [
        ["all", "All"],
        ["mapped", "Mapped"],
        ["unmapped", "Unmapped"],
      ]) {
        filter.add(new Option(label, value));
      }
      const parameterToolbar = document.createElement("div");
      parameterToolbar.className = "midi-actions";
      const resetParameters = button("Reset parameter values", () => {
        manager.resetParameterValues();
        feedback.textContent = "Parameters returned to sketch defaults.";
      });
      const parameterRows = document.createElement("div");
      parameterToolbar.append(filter, resetParameters);
      parameters.append(location, parameterToolbar, parameterRows);

      const feedback = document.createElement("div");
      feedback.className = "midi-feedback";
      feedback.setAttribute("role", "status");
      const cancel = button("Cancel Learn", cancelLearn);
      const learnBar = document.createElement("div");
      learnBar.className = "midi-actions";
      learnBar.append(feedback, cancel);
      container.append(tabs, ...panels.values(), learnBar);

      let currentTab;
      function openTab(id) {
        if (id !== currentTab) cancelLearn();
        currentTab = id;
        for (const [key, tab] of tabButtons) {
          tab.setAttribute("aria-selected", String(key === id));
          tab.tabIndex = key === id ? 0 : -1;
          panels.get(key).hidden = key !== id;
        }
      }

      function cancelLearn() {
        manager.cancelControlLearn();
        if (manager.isLearning()) manager.cancelLearnMode();
        feedback.textContent = "";
        cancel.hidden = true;
      }

      function learn(label, continuous, assign) {
        if (
          !manager.learnControl(continuous, (binding) => {
            feedback.textContent = assign(binding) || `Assigned ${label}.`;
            cancel.hidden = true;
            renderMappings();
          })
        ) {
          feedback.textContent = "Select a MIDI input first.";
          return;
        }
        cancel.hidden = false;
        feedback.textContent = continuous
          ? `Move a fader or knob for ${label}.`
          : `Press a button for ${label}.`;
      }

      function mappingRow(label, binding, continuous, assign) {
        const row = document.createElement("div");
        row.className = "midi-mapping";
        const title = document.createElement("strong");
        title.textContent = label;
        const assignment = document.createElement("span");
        assignment.className = "midi-binding";
        assignment.textContent = bindingLabel(binding);
        const actions = document.createElement("div");
        actions.className = "midi-actions";
        const learnButton = button("Learn", () => learn(label, continuous, assign));
        learnButton.disabled = !manager.getActiveDevice();
        actions.append(learnButton);
        if (binding) {
          const change = (next) => {
            cancelLearn();
            feedback.textContent = assign(next) || "";
            renderMappings();
          };
          if (!continuous && label !== "Audio Gain Hold") {
            actions.append(
              button(binding.mode ? "Use momentary" : "Use toggle", () =>
                change({ ...binding, mode: binding.mode ? undefined : "toggle" }),
              ),
            );
          }
          const clear = button("Clear", () => change(null));
          clear.disabled = !manager.getActiveDevice();
          actions.append(clear);
        }
        row.append(title, assignment, actions);
        return row;
      }

      function renderLocation() {
        const slot = manager.getParameterSlot() ?? {
          bank: slots.getBank(),
          slot: slots.getActiveSlotIndex(),
        };
        const bank = slots.getBankMetadata(slot.bank);
        const bankId = `Bank ${slot.bank + 1}`;
        const sceneId = `Scene ${slot.slot + 1}`;
        const sceneName = bank.scenes[slot.slot].name;
        const bankLabel = bank.name === bankId ? bankId : `${bankId} · ${bank.name}`;
        const sceneLabel = sceneName === sceneId ? sceneId : `${sceneId} · ${sceneName}`;
        location.textContent = `${bankLabel} / ${sceneLabel}`;
      }

      function renderParameters() {
        renderLocation();
        parameterRows.replaceChildren();
        const slot = manager.getParameterSlot();
        const rows = manager.getParameterMappings();
        parameterToolbar.hidden = !slot || !rows.length;
        if (parameterToolbar.hidden) {
          parameterRows.textContent = rows.length
            ? "Save the running sketch to a slot to assign its parameters."
            : "The running sketch has no MIDI parameters.";
          return;
        }
        const groups = groupParameterMappings(rows, filter.value);
        if (!groups.length) parameterRows.textContent = "No parameters match this filter.";
        for (const [family, members] of groups) {
          const group = document.createElement("section");
          const heading = document.createElement("h2");
          heading.textContent = family;
          group.append(heading);
          for (const { name, binding, conflict, definition } of members) {
            const row = mappingRow(name.replace(/\bAR\b/g, "MOD"), binding, true, (next) =>
              manager.assignParameter(name, next),
            );
            if (conflict) {
              const message = document.createElement("div");
              message.className = "midi-conflict";
              message.textContent = conflict;
              row.append(message);
            }
            if (binding) {
              row.append(
                articulationControls(name, binding, definition, (overrides) => {
                  const error = manager.configureParameter(name, overrides);
                  feedback.textContent = error || `Saved articulation for ${name}.`;
                  return !error;
                }),
              );
            }
            group.append(row);
          }
          parameterRows.append(group);
        }
      }

      function renderMappings() {
        const nav = panels.get("navigation");
        nav.replaceChildren();
        const navigation = manager.getNavigation();
        for (const [action, label] of NAVIGATION_FIELDS) {
          nav.append(
            mappingRow(label, navigation[action], isContinuousAction(action), (binding) =>
              manager.assignNavigation(action, binding),
            ),
          );
        }
        const resetNav = button("Reset navigation", () => {
          cancelLearn();
          feedback.textContent = manager.resetNavigation()
            ? "Navigation profile cleared."
            : "Could not clear the profile.";
          renderMappings();
        });
        resetNav.disabled = !manager.getActiveDevice();
        nav.append(resetNav);
        renderParameters();
      }

      function updateDeviceList() {
        cancelLearn();
        const preferred = manager.getPreferredId();
        const devices = manager.listDevices();
        deviceSelect.replaceChildren(new Option("Automatic MIDI input", ""));
        for (const device of devices) {
          const label = device.name || "Unknown device";
          deviceSelect.add(new Option(label, device.id));
        }
        if (preferred !== null && !devices.some(({ id }) => id === preferred)) {
          deviceSelect.add(new Option("Saved input unavailable", preferred));
        }
        deviceSelect.value = preferred ?? "";
        midi.statusText.textContent = `MIDI · ${manager.getAccessStatus()}`;
        deviceStatus.textContent = manager.getAccessStatus();
        pads.hidden = !manager.getActiveDevice()?.name?.toLowerCase().includes("nanopad");
        renderMappings();
      }

      pads.append(
        button("Sync Scene ⟷ Bank", () => manager.setScene(slots.getBank())),
        button("Learn pad for active slot", () => {
          cancelLearn();
          feedback.textContent = "Press the nanoPAD2 pad for the active slot.";
          cancel.hidden = false;
          manager.startLearnMode((note) => {
            const slot = slots.getActiveSlotIndex();
            manager.updateMapping(note, slot);
            cancel.hidden = true;
            feedback.textContent = `Assigned pad note ${note} to slot ${slot + 1}.`;
          });
        }),
        button("Show pad notes", () => {
          const bank = manager.getCurrentScene();
          const notes = manager.getMidiMapping()[bank].sort((a, b) => a.slot - b.slot);
          container.ownerDocument.defaultView.alert(
            `Bank ${bank + 1}\n${notes.map(({ note, slot }) => `Note ${note} → Slot ${slot + 1}`).join("\n")}`,
          );
        }),
        button("Reset pad notes", () => {
          if (container.ownerDocument.defaultView.confirm("Reset nanoPAD2 notes to defaults?")) {
            manager.resetToDefaultMapping();
          }
        }),
      );
      deviceSelect.addEventListener("change", () => {
        cancelLearn();
        if (!manager.selectDevice(deviceSelect.value || null)) {
          updateDeviceList();
          feedback.textContent = "Could not select the MIDI input.";
        }
      });
      filter.addEventListener("change", () => {
        cancelLearn();
        renderParameters();
      });
      openTab("device");
      window.updateMidiDeviceList = updateDeviceList;
      updateDeviceList();
      const offRun = ctx.events.on("sketch:run", () => {
        cancelLearn();
        renderMappings();
      });
      const offMetadata = ctx.events.on("slots:metadata", renderLocation);

      return {
        api: { updateDeviceList, cancelLearn },
        dispose() {
          cancelLearn();
          offRun();
          offMetadata();
          container.replaceChildren();
          if (window.updateMidiDeviceList === updateDeviceList)
            window.updateMidiDeviceList = undefined;
        },
      };
    },
  };
}
