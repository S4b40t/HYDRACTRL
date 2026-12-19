import settingsStyles from "../../../desktop/src/renderer/settings.css" with { type: "text" };
import markup from "../../../desktop/src/renderer/settings.html" with { type: "text" };
import sharedStyles from "../../../desktop/src/renderer/shared.css" with { type: "text" };
import { notifyError } from "./notify.js";

const SETTINGS_PATH = "/preferences/settings.html";
const CATEGORIES = [
  ["general", "General"],
  ["output", "Output"],
  ["audio", "Audio"],
  ["synchronization", "Synchronization"],
  ["midi", "MIDI"],
  ["navigation", "Navigation"],
  ["color", "Color Control"],
  ["editor", "Editor"],
  ["diagnostics", "Diagnostics"],
];
const SHORTCUTS = {
  server: "general",
  media: "general",
  resolution: "output",
  frameRate: "output",
  name: "output",
  link: "synchronization",
};

export function createSettingsWindow(sections, { desktop, onShowCategory, onHideCategory } = {}) {
  let popup = null;
  let openCategory = "general";
  let focusSection;
  let showCategory;
  const parked = document.createDocumentFragment();
  Object.values(sections)
    .flat()
    .forEach((node) => parked.append(node));

  function mount(target) {
    const doc = target.document;
    const sidebar = doc.getElementById("settings-categories");
    const main = doc.querySelector("main");
    const buttons = new Map();
    const groups = new Map();
    const cards = [...main.children];
    for (const [id, label] of CATEGORIES) {
      const group = doc.createElement("div");
      group.className = "settings-category";
      group.id = `settings-${id}`;
      group.append(...cards.filter((card) => card.dataset.category === id));
      for (const section of sections[id] || []) {
        const article = doc.createElement("section");
        article.className = "card";
        article.dataset.appControls = "";
        article.append(section);
        group.append(article);
      }
      if (![...group.children].some((card) => !card.hasAttribute("data-native")) && !desktop) {
        continue;
      }
      if (!group.childElementCount) continue;
      main.append(group);
      groups.set(id, group);
      const button = doc.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.setAttribute("aria-controls", group.id);
      button.addEventListener("click", () => showCategory(id));
      sidebar.append(button);
      buttons.set(id, button);
    }
    sidebar.hidden = false;
    showCategory = (section) => {
      const selected = SHORTCUTS[section] || section;
      const category = groups.has(selected) ? selected : openCategory;
      if (category !== openCategory) onHideCategory?.(openCategory);
      openCategory = category;
      for (const [id, group] of groups) {
        group.hidden = id !== category;
        buttons.get(id).setAttribute("aria-current", String(id === category));
      }
      onShowCategory?.(category);
      main.scrollTop = 0;
      if (SHORTCUTS[section]) {
        const field = doc.getElementById(
          { resolution: "width", link: "link-enabled" }[section] || section,
        );
        field?.focus();
      }
    };
    showCategory(focusSection);
    target.addEventListener(
      "pagehide",
      () => {
        if (popup !== target) return;
        onHideCategory?.(openCategory);
        Object.values(sections)
          .flat()
          .forEach((node) => parked.append(node));
        popup = null;
        showCategory = undefined;
      },
      { once: true },
    );
    if (!desktop) {
      doc.addEventListener("keydown", (event) => {
        if (event.key === "Escape") target.close();
      });
    }
  }

  window.addEventListener("message", (event) => {
    if (
      !desktop ||
      !popup ||
      showCategory ||
      event.source !== popup ||
      event.origin !== window.location.origin ||
      event.data !== "hydractrl:settings-ready" ||
      popup.location.pathname !== SETTINGS_PATH
    )
      return;
    mount(popup);
  });

  function open(section) {
    focusSection = section ?? openCategory;
    if (popup && !popup.closed) {
      showCategory?.(focusSection);
      popup.focus();
      return;
    }
    showCategory = undefined;
    popup = window.open(
      desktop ? SETTINGS_PATH : "",
      "HydractrlSettings",
      "width=710,height=740,resizable=yes",
    );
    if (!popup) return notifyError("Could not open HYDRACTRL Settings");
    if (desktop) return;
    const doc = popup.document;
    doc.write(
      markup
        .replace(/<link rel="stylesheet"[^>]+>/g, "")
        .replace(/<script src="settings\.js"><\/script>/, "")
        .replace('src="assets/logo.png"', 'src="/assets/img/hydractrl-logo-bw.png"')
        .replace("</head>", `<style>${sharedStyles}\n${settingsStyles}</style></head>`),
    );
    doc.close();
    doc.querySelectorAll("[data-native]").forEach((card) => card.remove());
    mount(popup);
  }

  const unsubscribe = desktop?.onFocusSection(open);
  desktop?.settingsReady?.().catch((error) => console.warn("Could not register Settings:", error));
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    unsubscribe?.();
    popup?.close();
  });
  return { open };
}
