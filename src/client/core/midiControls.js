export const NAVIGATION_ACTIONS = {
  slot: "Pending slot",
  confirm: "Confirm pending slot",
  previous: "Previous pending bank",
  next: "Next pending bank",
  bank: "Pending bank (selector)",
  audioGainHold: "Audio Gain Hold",
  toggleOutputFocus: "Toggle Output Focus",
};

export function quantizeMidi(value, count) {
  return Math.floor((value * count) / 128);
}

export function readMidiControl(data) {
  if (data?.length !== 3) return null;
  const [status, number, value] = data;
  if (![number, value].every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 127)) {
    return null;
  }
  const channel = status & 0x0f;
  switch (status & 0xf0) {
    case 0xb0:
      return { type: "cc", channel, number, value };
    case 0x90:
      return { type: "note", channel, number, value };
    case 0x80:
      return { type: "note", channel, number, value: 0 };
    default:
      return null;
  }
}

export function controlKey({ type, channel, number }) {
  return `${type}:${channel}:${number}`;
}

export function isContinuousAction(action) {
  return action === "slot" || action === "bank";
}

export function normalizeControl(control, continuous = false) {
  if (!control || (control.type !== "cc" && (continuous || control.type !== "note"))) {
    return null;
  }
  const { type, channel, number } = control;
  if (
    !Number.isInteger(channel) ||
    channel < 0 ||
    channel > 15 ||
    !Number.isInteger(number) ||
    number < 0 ||
    number > 127
  )
    return null;
  const binding = { type, channel, number };
  if (!continuous && control.mode === "toggle") binding.mode = "toggle";
  return binding;
}

export function normalizeNavigationProfile(profile) {
  const bindings = {};
  const used = new Set();
  for (const action of Object.keys(NAVIGATION_ACTIONS)) {
    const binding = normalizeControl(profile?.[action], isContinuousAction(action));
    if (!binding || used.has(controlKey(binding))) continue;
    used.add(controlKey(binding));
    bindings[action] = binding;
  }
  return bindings;
}

export function createMomentaryTargets(getFocus) {
  const targets = new Map();
  return {
    press(key) {
      if (!targets.has(key)) targets.set(key, getFocus());
      return targets.get(key);
    },
    release(key) {
      const target = targets.get(key);
      targets.delete(key);
      return target;
    },
    clear: () => targets.clear(),
  };
}

export function createNavigationControls(slots, toggleOutputFocus, toggleAudioHold) {
  const buttonStates = new Map();
  const takeovers = new Map();

  function buttonPressed(binding, control) {
    const key = controlKey(control);
    const down = control.value >= (control.type === "note" ? 1 : 64);
    const previous = buttonStates.get(key);
    if (binding.mode === "toggle") {
      if (control.type === "cc" && control.value !== 0 && control.value !== 127) return false;
      buttonStates.set(key, down);
      return previous !== down;
    }
    buttonStates.set(key, down);
    return down && !previous;
  }

  function dispatch(action, binding, control) {
    if (action === "audioGainHold") {
      if (buttonPressed({}, control)) toggleAudioHold?.();
      return;
    }
    if (isContinuousAction(action)) {
      const isSlot = action === "slot";
      if (isSlot && slots.browsePreset?.(control.value)) return;
      const count = isSlot ? 16 : 4;
      const value = quantizeMidi(control.value, count);
      const latch = takeovers.get(action);
      if (latch) {
        const crossed =
          latch.previous !== undefined &&
          (latch.previous - latch.target) * (value - latch.target) < 0;
        latch.previous = value;
        if (value === latch.target || crossed) takeovers.delete(action);
        return;
      }
      if (isSlot) slots.setPendingSlot(value);
      else slots.setPendingBank(value);
    } else if (
      buttonPressed(action === "confirm" && slots.sharedKnob?.() ? {} : binding, control)
    ) {
      if (action === "confirm") slots.confirmPendingSlot();
      else if (action === "toggleOutputFocus") toggleOutputFocus?.();
      else slots.cyclePendingBank(action === "previous" ? -1 : 1);
    }
  }

  return {
    dispatch,
    buttonPressed,
    armTakeover(bindings, physical) {
      takeovers.clear();
      for (const action of ["slot", "bank"]) {
        const binding = bindings[action];
        if (!binding) continue;
        const position = physical?.get(controlKey(binding));
        const isSlot = action === "slot";
        const target = isSlot ? slots.getActiveSlotIndex() : slots.getBank();
        const previous =
          position === undefined ? undefined : quantizeMidi(position, isSlot ? 16 : 4);
        if (previous !== target) takeovers.set(action, { previous, target });
      }
    },
    reset() {
      buttonStates.clear();
      takeovers.clear();
    },
  };
}
