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
        if (!(await load()) || active.get(outputId) !== recall) return;
        if (outputId === getOutputId()) onFocused(target);
        else onUnfocused?.(outputId, target);
      } finally {
        if (active.get(outputId) === recall) active.delete(outputId);
      }
    },
  };
}

export function createSceneConfirmation({ getActive, getDelay, getMode, recall, onChange }) {
  let pending = null;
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
    if (!pending) return;
    pending = null;
    onChange();
  }

  async function confirm() {
    if (!pending) return;
    cancelTimer();
    if (inFlight) {
      if (pending !== inFlight) ready = pending;
      return;
    }
    const target = pending;
    inFlight = target;
    try {
      if (!sameDestination(target, getActive())) await recall(target);
    } finally {
      inFlight = null;
      if (pending === target) clear();
      else if (ready && pending === ready) void confirm();
    }
  }

  function restart() {
    cancelTimer();
    if (!pending || pending === inFlight || getMode() !== "automatic") return;
    timer = setTimeout(() => void confirm(), getDelay() * 1000);
  }

  function reschedule() {
    if (timer !== null) restart();
  }

  function select(target) {
    if (sameDestination(target, getActive())) {
      clear();
    } else if (!sameDestination(target, pending)) {
      pending = target;
      restart();
      onChange();
    }
  }

  return { select, confirm, clear, reschedule, cancelTimer, getPending: () => pending };
}
