import { notifyError } from "./notify.js";
import { CONFIRM_DELAYS } from "./sceneConfirmation.js";

const WINDOW_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>HYDRACTRL Bank/Scene Navigation</title>
  <style>
    html { color-scheme: dark; }
    body { margin: 0; padding: 14px; background: #171719; color: #eee;
      font: 14px system-ui, sans-serif; }
    header { display: flex; flex-wrap: wrap; gap: 4px 12px; justify-content: space-between;
      align-items: center; }
    h1, h2 { font-size: 1em; margin: 0; }
    h2 { margin: 12px 0 5px; }
    .buttons { display: grid; gap: 5px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
    #scenes { grid-template-columns: repeat(8, minmax(0, 1fr)); }
    button { border: 1px solid #626267; border-radius: 4px; background: #29292d;
      color: inherit; font: inherit; padding: 4px; min-height: 31px; cursor: pointer; }
    .active { border-color: #ffc800; box-shadow: inset 0 0 0 1px #ffc800; }
    .pending { outline: 2px solid #53ed83; outline-offset: 0; }
    #pending { color: #53ed83; min-height: 1.4em; margin: 8px 0 0; }
    #active { color: #ffc800; margin: 8px 0 0; }
  </style>
</head>
<body>
  <header><h1>Bank/Scene Navigation</h1><button id="reattach">Return to main window</button></header>
  <h2>Banks</h2><div id="banks" class="buttons"></div>
  <h2 id="scene-label">Scenes</h2><div id="scenes" class="buttons"></div>
  <p id="active"></p><p id="pending" role="status"></p>
</body>
</html>`;

export function setupNavigationSettings(section, slots, desktop) {
  section.classList.add("navigation-settings");
  const delayLabel = document.createElement("label");
  delayLabel.textContent = "Bank/Scene Confirmation Delay";
  const delay = document.createElement("select");
  delay.id = "bank-scene-confirmation-delay";
  for (const seconds of CONFIRM_DELAYS) {
    delay.add(new Option(`${seconds} second${seconds === 1 ? "" : "s"}`, seconds));
  }
  delayLabel.append(delay);
  delay.value = slots.getConfirmationDelay();
  delay.addEventListener("change", () => {
    if (slots.setConfirmationDelay(Number(delay.value))) return;
    delay.value = slots.getConfirmationDelay();
    notifyError("Could not save the confirmation delay");
  });
  section.append(delayLabel);
  if (!desktop) return;

  const detachLabel = document.createElement("label");
  const detach = document.createElement("input");
  detach.type = "checkbox";
  detach.id = "detach-bank-scene-navigation";
  detachLabel.append(detach, "Detach Bank/Scene Navigation");
  section.append(detachLabel);
  let popup = null;

  function restore(target) {
    if (popup !== target) return;
    popup = null;
    detach.checked = false;
    slots.panel.classList.remove("navigation-detached");
    slots.setNavigationView(null);
  }

  detach.addEventListener("change", () => {
    if (!detach.checked) {
      const target = popup;
      restore(target);
      target?.close();
      return;
    }
    const target = window.open("", "HydractrlNavigation", "width=420,height=325,resizable=yes");
    if (!target) {
      detach.checked = false;
      return notifyError("Could not open Bank/Scene Navigation");
    }
    popup = target;
    try {
      const doc = target.document;
      doc.write(WINDOW_HTML);
      doc.close();
      target.addEventListener("pagehide", () => restore(target), { once: true });
      doc.getElementById("reattach").addEventListener("click", () => target.close());
      const makeButtons = (group, count, prefix, action) =>
        Array.from({ length: count }, (_, index) => {
          const button = doc.createElement("button");
          button.textContent = index + 1;
          button.setAttribute("aria-label", `${prefix} ${index + 1}`);
          button.addEventListener("click", () => action(index));
          doc.getElementById(group).append(button);
          return button;
        });
      const banks = makeButtons("banks", 4, "Bank", slots.clickBank);
      const scenes = makeButtons("scenes", 16, "Scene", slots.setActiveSlot);
      const activeLabel = doc.getElementById("active");
      const pendingLabel = doc.getElementById("pending");
      const sceneLabel = doc.getElementById("scene-label");
      slots.setNavigationView((bank, slot, pending) => {
        if (target.closed) return restore(target);
        banks.forEach((button, index) => {
          button.classList.toggle("active", bank === index);
          button.classList.toggle("pending", pending?.bank === index);
          button.setAttribute("aria-pressed", bank === index);
        });
        scenes.forEach((button, index) => {
          button.classList.toggle("active", slot === index);
          button.classList.toggle("pending", pending?.bank === bank && pending.slot === index);
          button.setAttribute("aria-pressed", slot === index);
        });
        sceneLabel.textContent = `Bank ${bank + 1} scenes`;
        activeLabel.textContent = `Active Bank ${bank + 1} · Scene ${slot + 1}`;
        pendingLabel.textContent = pending
          ? `Pending Bank ${pending.bank + 1} · Scene ${pending.slot + 1}`
          : "";
      });
      slots.panel.classList.add("navigation-detached");
    } catch (error) {
      console.error("Could not initialize Bank/Scene Navigation:", error);
      restore(target);
      target.close();
      notifyError("Could not open Bank/Scene Navigation");
    }
  });
}
