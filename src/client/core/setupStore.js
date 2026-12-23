export const setupKey = "hydractrl-setup-v1";
const placeholder =
  "// Setup code runs once before main code\n// Use this for audio settings, global variables, etc.\n// This only persists in your browser and will not be exported to JSON.";
function authored(code) {
  return typeof code === "string" &&
    code.trim() &&
    code.trim().replaceAll("\r\n", "\n") !== placeholder
    ? code
    : "";
}

export function openSetup(storage, onError = () => {}) {
  let state;
  function commit(next) {
    const json = JSON.stringify(next);
    storage.setItem(setupKey, json);
    if (storage.getItem(setupKey) !== json) throw Error("Setup storage verification failed");
    state = next;
  }
  const saved = storage.getItem(setupKey);
  if (saved !== null) {
    state = JSON.parse(saved);
    if (
      !(
        typeof state.shared === "string" ||
        (typeof state.a === "string" && typeof state.b === "string")
      )
    )
      throw Error("Invalid Setup data");
  } else {
    const lane = (id) => {
      try {
        return JSON.parse(storage.getItem("hydractrl-performance-" + id)) ?? {};
      } catch (error) {
        onError(error);
        return {};
      }
    };
    const A = lane("a"),
      B = lane("b");
    const legacy = authored(storage.getItem("hydractrl-setup-code"));
    const a = authored(A.editor?.setup) || legacy || (A.editor ? "" : authored(A.running?.setup));
    const b = authored(B.editor?.setup) || (B.editor ? "" : authored(B.running?.setup));
    const sources = a && b && a !== b ? { a, b, divergent: true } : { shared: a || b };
    state = { ...sources, lastA: A.running?.setup ?? legacy };
    try {
      commit(state);
    } catch (error) {
      onError(error);
    }
  }
  const read = (id) => state.shared ?? state[id];
  return {
    read,
    get shared() {
      return state.shared !== undefined;
    },
    get divergent() {
      return state.divergent;
    },
    get lastA() {
      return state.lastA;
    },
    ranA(code) {
      if (state.lastA !== code) commit({ ...state, lastA: code });
    },
    write(id, code) {
      if (read(id) !== code) commit({ ...state, [this.shared ? "shared" : id]: code });
    },
    split() {
      if (this.shared) commit({ a: state.shared, b: state.shared, lastA: state.lastA });
    },
    merge(choice) {
      if (this.shared) return;
      if (state.a !== state.b) {
        if (!["a", "b"].includes(choice)) return;
        const key = "hydractrl-setup-backup-" + crypto.randomUUID();
        const json = JSON.stringify({ a: state.a, b: state.b });
        storage.setItem(key, json);
        if (storage.getItem(key) !== json) throw Error("Cannot verify Setup backup");
      }
      commit({ shared: read(choice || "a"), lastA: state.lastA });
    },
  };
}
