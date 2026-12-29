export const motions = [
  ["Instant", "Track the input immediately.", { dynamics: "Direct", smoothing: 0 }],
  ["Glide", "Ease into changes in either direction.", { dynamics: "Direct", smoothing: 0.24 }],
  [
    "Punch",
    "Rise quickly and fade out slowly.",
    { dynamics: "Follower", attack: 0.01, release: 0.42, smoothing: 0 },
  ],
  [
    "Swell",
    "Build gradually and fall away gently.",
    { dynamics: "Follower", attack: 0.65, release: 0.9, smoothing: 0 },
  ],
  [
    "Settle",
    "Follow the target without bouncing.",
    {
      dynamics: "Spring",
      frequency: 2,
      frequencyUnit: "Hz",
      damping: 1,
      excitation: "Target",
      smoothing: 0,
    },
  ],
  [
    "Bounce",
    "Overshoot the target and spring back.",
    {
      dynamics: "Spring",
      frequency: 2.5,
      frequencyUnit: "Hz",
      damping: 0.26,
      excitation: "Target",
      smoothing: 0,
    },
  ],
  [
    "Pluck",
    "Kick on each new onset, then ring out. Try Hit for distinct pulses.",
    {
      dynamics: "Spring",
      frequency: 4,
      frequencyUnit: "Hz",
      damping: 0.15,
      excitation: "Impulse",
      smoothing: 0,
    },
  ],
];
export function motionName(c) {
  return (
    motions.find(([, , params]) => Object.entries(params).every(([k, v]) => c[k] === v))?.[0] ??
    "Custom"
  );
}
export function motionControls(c, edit) {
  const section = document.createElement("section");
  section.className = "motion-choices";
  const name = motionName(c);
  for (const [title, description, params] of motions) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = title;
    button.title = description;
    button.setAttribute("aria-pressed", String(title === name));
    button.onclick = () => edit("motion", params);
    section.append(button);
  }
  const help = document.createElement("small");
  const explanation =
    c.dynamics === "Follower"
      ? "Attack and release show milliseconds to close 95% of the distance."
      : c.dynamics === "Spring"
        ? "Frequency sets speed. Higher damping reduces bounce."
        : "Smoothing softens abrupt changes.";
  help.textContent =
    (motions.find(([n]) => n === name)?.[1] ?? "Custom response.") + " " + explanation;
  section.append(help);
  return section;
}
