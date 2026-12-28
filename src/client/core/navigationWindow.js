import { notifyError } from "./notify.js";
import { CONFIRM_DELAYS } from "./sceneConfirmation.js";
import { variationControls } from "./variation.js";

const WINDOW_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>HYDRACTRL Bank/Scene Navigation</title>
  <style>
    html { color-scheme: dark; }
    body { box-sizing: border-box; height: 100dvh; margin: 0; padding: 14px; display: grid;
      grid-template-rows: auto auto minmax(0, 1fr) auto; gap: 12px; background: #171719;
      color: #eee; font: 14px system-ui, sans-serif; }
    header, footer { display: flex; flex-wrap: wrap; align-items: center;
      justify-content: space-between; gap: 4px 12px; }
    h1 { font-size: 1.25em; margin: 0; overflow-wrap: anywhere; }
    #banks { display: grid; gap: 5px; grid-template-columns: repeat(4, minmax(0, 1fr)); }
    #scenes { overflow-y: auto; padding: 2px; display: grid; align-content: start; gap: 5px; }
    button { border: 1px solid #626267; border-radius: 4px; background: #29292d;
      color: inherit; font: inherit; padding: 5px 9px; min-height: 31px; cursor: pointer; }
    button:hover, button[aria-pressed="true"] { background: #3a3a41; }
    button:disabled { opacity: .45; cursor: default; }
    .scene { display: grid; grid-template-columns: 2ch 68px minmax(0, 1fr);
      gap: 12px; align-items: center; text-align: left; min-height: 50px; overflow-wrap: anywhere; }
    .slot-number { color: #b0aeb7; font-variant-numeric: tabular-nums; }
    .thumbnail { width: 68px; height: 40px; border-radius: 3px; object-fit: cover; display: block; }
    .placeholder { grid-column: 2; grid-row: 1; background: #222225;
      border: 1px solid #505057; box-sizing: border-box; display: grid;
      place-items: center; color: #999; }
    .scene img { grid-column: 2; grid-row: 1; }
    [hidden] { display: none !important; }
    .active { border-color: #ffc800; box-shadow: inset 0 0 0 1px #ffc800; }
    .pending { outline: 2px solid #53ed83; outline-offset: 0; }
    .pending:focus-visible { outline-offset: -5px; }
    #active, #pending { margin: 0; font-size: 12px; overflow-wrap: anywhere; }
    #active { color: #ffc800; }
    #pending { color: #53ed83; }
  </style>
</head>
<body>
  <header><h1 id="bank-name"></h1><button id="reattach">Reattach</button></header>
  <nav id="banks" aria-label="Browse banks"></nav>
  <div id="scenes" role="group" aria-label="Scenes"></div>
  <footer>
    <div><p id="active"></p><p id="pending" role="status"></p></div>
    <button id="confirm" disabled>Confirm</button>
  </footer>
</body>
</html>`;

function showPreselector(doc, slots, close) {
  const bankName = doc.getElementById("bank-name");
  const bankList = doc.getElementById("banks");
  const sceneList = doc.getElementById("scenes");
  const activeLabel = doc.getElementById("active");
  const pendingLabel = doc.getElementById("pending");
  const confirm = doc.getElementById("confirm");
  const paintVariation = slots.variationApi
    ? variationControls(confirm.parentNode, slots.variationApi)
    : null;
  let browsedBank = slots.getBank();
  let previousPending;
  let displayedMetadata;
  let activeBank;
  let activeSlot;
  let pending;
  let pendingPalette;
  function button(parent, action) {
    const element = doc.createElement("button");
    element.type = "button";
    element.addEventListener("click", action);
    parent.append(element);
    return element;
  }

  doc.getElementById("reattach").addEventListener("click", close);
  confirm.addEventListener("click", () => void slots.confirmPendingSlot());

  const banks = Array.from({ length: 4 }, (_, bank) => {
    const tab = button(bankList, () => {
      browsedBank = bank;
      paint();
      sceneList.scrollTop = 0;
      if (pending?.bank === bank) scrollToPending();
    });
    tab.textContent = `Bank ${bank + 1}`;
    return tab;
  });

  const scenes = Array.from({ length: 16 }, (_, slot) => {
    const row = button(sceneList, () => slots.setPendingDestination({ bank: browsedBank, slot }));
    row.className = "scene";
    const number = doc.createElement("span");
    number.className = "slot-number";
    number.textContent = String(slot + 1);
    const placeholder = doc.createElement("span");
    placeholder.className = "thumbnail placeholder";
    placeholder.textContent = "—";
    placeholder.setAttribute("aria-hidden", "true");
    const img = doc.createElement("img");
    img.className = "thumbnail";
    img.alt = "";
    img.hidden = true;
    img.addEventListener("error", () => {
      img.hidden = true;
    });
    const name = doc.createElement("span");
    row.append(number, placeholder, img, name);
    return { row, img, name };
  });

  function scrollToPending() {
    scenes[pending.slot].row.scrollIntoView({ block: "nearest" });
  }

  function destinationLabel(bank, slot) {
    const meta = slots.getBankMetadata(bank);
    return `${meta.name} · ${meta.scenes[slot].name} (#${slot + 1})`;
  }

  function paint() {
    const meta = slots.getBankMetadata(browsedBank);
    bankName.textContent = meta.name;
    banks.forEach((tab, bank) => {
      tab.classList.toggle("active", bank === activeBank);
      tab.classList.toggle("pending", bank === pending?.bank);
      tab.setAttribute("aria-pressed", bank === browsedBank);
      tab.title = slots.getBankMetadata(bank).name;
    });
    scenes.forEach(({ row, img, name }, slot) => {
      const active = browsedBank === activeBank && slot === activeSlot;
      const waiting = browsedBank === pending?.bank && slot === pending.slot;
      row.classList.toggle("active", active);
      row.classList.toggle("pending", waiting);
      row.setAttribute("aria-current", String(active));
      row.setAttribute("aria-pressed", String(waiting));
      if (meta === displayedMetadata) return;
      const scene = meta.scenes[slot];
      name.textContent = scene.name;
      const source = /^data:image\/(?:jpeg|png|webp|gif);base64,/i.test(scene.thumbnail)
        ? scene.thumbnail
        : null;
      if (source !== img.getAttribute("src")) {
        if (source) img.src = source;
        else img.removeAttribute("src");
        img.hidden = !source;
      }
    });
    displayedMetadata = meta;
    activeLabel.textContent = `Active · ${destinationLabel(activeBank, activeSlot)}`;
    pendingLabel.textContent = pending
      ? `Pending · ${destinationLabel(pending.bank, pending.slot)}`
      : "";
    if (pendingPalette !== undefined)
      pendingLabel.textContent +=
        (pending ? " · " : "Pending · ") +
        `Palette ${Math.floor(Math.round(pendingPalette) / 4) + 1}`;
    paintVariation?.();
    confirm.disabled =
      !pending &&
      pendingPalette === undefined &&
      !slots.sharedKnob?.() &&
      !slots.variationApi?.state().variation;
  }

  return (bank, slot, destination, palette) => {
    pendingPalette = palette;
    activeBank = bank;
    activeSlot = slot;
    pending = destination;
    const moved = pending && pending !== previousPending;
    previousPending = pending;
    if (moved) browsedBank = pending.bank;
    paint();
    if (moved) scrollToPending();
  };
}

export function setupNavigationSettings(section, slots) {
  section.classList.add("navigation-settings");
  const modeLabel = document.createElement("label");
  modeLabel.textContent = "Bank/Scene confirmation";
  const mode = document.createElement("select");
  mode.id = "bank-scene-confirmation-mode";
  mode.add(new Option("Automatic", "automatic"));
  mode.add(new Option("Manual", "manual"));
  mode.value = slots.getConfirmationMode();
  modeLabel.append(mode);

  const delayLabel = document.createElement("label");
  delayLabel.textContent = "Automatic confirmation delay";
  const delay = document.createElement("select");
  delay.id = "bank-scene-confirmation-delay";
  for (const seconds of CONFIRM_DELAYS) {
    delay.add(new Option(`${seconds} second${seconds === 1 ? "" : "s"}`, seconds));
  }
  delayLabel.append(delay);
  delay.value = slots.getConfirmationDelay();
  delay.disabled = mode.value === "manual";
  mode.addEventListener("change", () => {
    if (!slots.setConfirmationMode(mode.value)) {
      mode.value = slots.getConfirmationMode();
      notifyError("Could not save the confirmation mode");
    }
    delay.disabled = mode.value === "manual";
  });
  delay.addEventListener("change", () => {
    if (slots.setConfirmationDelay(Number(delay.value))) return;
    delay.value = slots.getConfirmationDelay();
    notifyError("Could not save the confirmation delay");
  });
  section.append(modeLabel, delayLabel);

  const detachLabel = document.createElement("label");
  const detach = document.createElement("input");
  detach.type = "checkbox";
  detach.id = "detach-bank-scene-navigation";
  detachLabel.append(detach, "Detach Bank/Scene Navigation");
  section.append(detachLabel);
  let popup = null;
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) popup?.close();
  });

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
    const target = window.open("", "HydractrlNavigation", "width=420,height=620,resizable=yes");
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
      const view = showPreselector(doc, slots, () => target.close());
      slots.setNavigationView((...state) => {
        if (target.closed) restore(target);
        else view(...state);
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
