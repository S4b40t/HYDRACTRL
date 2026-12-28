export const CONFIRM_DELAY_KEY = "hydractrl-bank-scene-confirmation-delay";
export const CONFIRM_MODE_KEY = "hydractrl-bank-scene-confirmation-mode";
export const CONFIRM_DELAYS = [1, 2, 3];
export const DEFAULT_CONFIRM_DELAY = 2;

export function readConfirmationPreferences(storage) {
  const delay = Number(storage.get(CONFIRM_DELAY_KEY));
  return {
    delay: CONFIRM_DELAYS.includes(delay) ? delay : DEFAULT_CONFIRM_DELAY,
    mode: storage.get(CONFIRM_MODE_KEY) === "manual" ? "manual" : "automatic",
  };
}

export function sameDestination(left, right) {
  return left?.bank === right?.bank && left?.slot === right?.slot;
}

export function createSceneRecalls(getOutputId) {
  const active = new Map();
  return {
    target: () => active.get(getOutputId())?.target,
    cancel: () => active.delete(getOutputId()),
    async run(target, load, onFocused, onUnfocused) {
      const outputId = getOutputId();
      const recall = { target };
      active.set(outputId, recall);
      try {
        if (!(await load()) || active.get(outputId) !== recall) return false;
        if (outputId === getOutputId()) onFocused(target);
        else onUnfocused?.(outputId, target);
        return true;
      } finally {
        if (active.get(outputId) === recall) active.delete(outputId);
      }
    },
  };
}

export function variationIndex(cc, count) {
  return Math.floor((cc * Math.min(count, 32)) / 128);
}
export function createSceneConfirmation({
  getActive,
  getDelay,
  getMode,
  recall,
  getShared = () => false,
  getPresets = () => [],
  applyPreset,
  applyPalette,
  onChange,
}) {
  let variation = null,
    last,
    anchor;
  function choose(id) {
    cancelTimer();
    variation = getPresets(pending ?? getActive()).find((p) => p.id === id) ?? null;
    anchor = last;
    revision++;
    onChange();
  }
  function browse(cc) {
    last = cc;
    if (!variation || !getShared()) return false;
    if (anchor === undefined) {
      anchor = cc;
      return true;
    }
    if (anchor !== null && Math.abs(anchor - cc) < 3) return true;
    anchor = null;
    const list = getPresets(pending ?? getActive());
    variation = list[variationIndex(cc, list.length)];
    revision++;
    onChange();
    return true;
  }
  let pending = null;
  let palette;
  let revision = 0;
  let paletteRevision = 0;
  let timer = null;
  let inFlight = null;
  let ready = null;

  function cancelTimer() {
    clearTimeout(timer);
    timer = null;
    ready = null;
  }

  function clear() {
    cancelTimer();
    if (!pending && !variation && palette === undefined) return;
    variation = null;
    pending = null;
    palette = undefined;
    paletteRevision++;
    revision++;
    onChange();
  }

  async function confirm() {
    if (!variation && getShared() && inFlight === null && (pending || palette === undefined)) {
      const list = getPresets(pending ?? getActive());
      if (list.length > 1) {
        choose(list[0].id);
        return;
      }
    }
    if (!pending && !variation && palette === undefined) return;
    cancelTimer();
    if (inFlight !== null) {
      if (revision !== inFlight) ready = revision;
      return;
    }
    const selected = variation;
    const target = pending;
    const value = palette;
    const paletteVersion = paletteRevision;
    const current = revision;
    inFlight = current;
    try {
      const applied =
        target && !sameDestination(target, getActive())
          ? await recall(target, value, selected ?? undefined)
          : selected
            ? await applyPreset(selected, value)
            : value === undefined || (await applyPalette?.(value));
      if (applied !== false) {
        if (variation === selected) variation = null;
        if (pending === target) pending = null;
        if (paletteRevision === paletteVersion) palette = undefined;
        onChange();
      }
    } finally {
      inFlight = null;
      if (ready === revision) void confirm();
    }
  }

  function restart() {
    cancelTimer();
    if (
      getShared() ||
      variation ||
      !pending ||
      palette !== undefined ||
      revision === inFlight ||
      getMode() !== "automatic"
    )
      return;
    timer = setTimeout(() => void confirm(), getDelay() * 1000);
  }

  function reschedule() {
    if (timer !== null) restart();
  }

  function select(target) {
    if (variation) {
      variation = null;
      revision++;
      onChange();
    }
    if (sameDestination(target, getActive())) {
      if (!pending) return;
      pending = null;
      revision++;
      cancelTimer();
      onChange();
    } else if (!sameDestination(target, pending)) {
      pending = target;
      revision++;
      restart();
      onChange();
    }
  }

  function setPalette(value) {
    if (value === palette) return;
    palette = value;
    paletteRevision++;
    revision++;
    cancelTimer();
    onChange();
  }

  return {
    choose,
    browse,
    variation: () => variation,
    select,
    confirm,
    clear,
    reschedule,
    cancelTimer,
    setPalette,
    getPalette: () => palette,
    getPending: () => pending,
  };
}
