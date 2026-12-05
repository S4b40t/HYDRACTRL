export const CONFIRM_DELAY_KEY = "hydractrl-bank-scene-confirmation-delay";
export const CONFIRM_DELAYS = [1, 2, 3];
export const DEFAULT_CONFIRM_DELAY = 2;

export function sameDestination(left, right) {
  return left?.bank === right?.bank && left?.slot === right?.slot;
}

export function createSceneConfirmation({ getActive, getDelay, recall, onChange }) {
  let pending = null;
  let timer = null;
  let confirming = false;
  let ready = false;

  function cancelTimer() {
    clearTimeout(timer);
    timer = null;
    ready = false;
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
    if (confirming) {
      ready = true;
      return;
    }
    const target = pending;
    confirming = true;
    try {
      if (!sameDestination(target, getActive())) await recall(target);
    } finally {
      confirming = false;
      if (pending === target) clear();
      else if (ready) void confirm();
    }
  }

  function restart() {
    cancelTimer();
    if (!pending) return;
    timer = setTimeout(() => void confirm(), getDelay() * 1000);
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

  return { select, confirm, clear, restart, getPending: () => pending };
}
