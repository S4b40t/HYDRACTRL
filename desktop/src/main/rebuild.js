import { randomUUID } from "node:crypto";

export async function bounded(stage, work, ms) {
  let timer;
  try {
    return await Promise.race([
      work(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("timed out")), ms);
      }),
    ]);
  } catch (error) {
    throw Error(stage + ": " + error.message);
  } finally {
    clearTimeout(timer);
  }
}

// Calls are addressed to a specific WebContents, never broadcast over the output hub.
export async function rebuildRenderer(manager, draft, confirm, listSenders) {
  const { outputId, sketch } = draft;
  if (manager?.rebuilding) throw Error("Already rebuilding.");
  const old = manager?.getPrimaryContents();
  if (!old || old.isDestroyed() || manager.getStatus().state !== "running")
    throw Error("Start the desktop output first.");
  manager.rebuilding = true;
  const generation = randomUUID();
  const call = (contents, method, payload) =>
    contents.executeJavaScript(
      "window.hydractrlOutput?." +
        method +
        "(JSON.parse(" +
        JSON.stringify(JSON.stringify(payload)) +
        "))",
    );
  let replaced = false;
  let shutdownRequested = false;
  try {
    if (
      !["a", "b"].includes(outputId) ||
      sketch?.metadata?.outputId !== outputId ||
      typeof sketch.setup !== "string" ||
      typeof sketch.main !== "string" ||
      typeof sketch.parameterRun !== "string" ||
      !/^[\w.-]{1,96}$/.test(sketch.parameterRun)
    )
      throw Error("Invalid draft");
    const valid = await bounded("Preflight", () => call(old, "validateDraft", draft), 4000);
    if (valid !== true) throw Error(valid || "Primary unavailable");
    const name = manager.getStatus().name;
    const advertised = () => listSenders?.().some((sender) => sender.name === name);
    const observe = async (present) => {
      if (!listSenders) return;
      for (let attempt = 0; attempt < 80; attempt++) {
        if (advertised() === present) return;
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      throw Error(present ? "Startup: sender not advertised" : "Shutdown: sender still advertised");
    };
    if (!(await confirm())) return { cancelled: true };
    if (old !== manager.getPrimaryContents()) throw Error("Output changed");
    shutdownRequested = true;
    const closed = await bounded("Shutdown", () => call(old, "shutdown", outputId), 4000);
    if (!closed || old !== manager.getPrimaryContents()) throw Error("Shutdown not acknowledged");
    replaced = true;
    manager.stop(true);
    if (!old.isDestroyed()) {
      let done;
      try {
        await bounded(
          "Shutdown: old window",
          () =>
            new Promise((resolve) => {
              done = resolve;
              old.once("destroyed", resolve);
              if (old.isDestroyed()) resolve();
            }),
          4000,
        );
      } finally {
        old.removeListener("destroyed", done);
      }
    }
    await observe(false);
    const started = await bounded("Startup", () => manager.start(generation), 15000);
    const next = manager.getPrimaryContents();
    if (!started || !next || next === old) throw Error("Startup: replacement unavailable");
    const ready = await bounded(
      "Startup handshake",
      () =>
        next.executeJavaScript(`
      new Promise(resolve=>{
        const until=Date.now()+8000;
        function check(){
          if(window.hydractrlOutput || Date.now()>until) resolve(!!window.hydractrlOutput);
          else setTimeout(check,30);
        }
        check();
      })`),
      9000,
    );
    if (!ready || next !== manager.getPrimaryContents()) throw Error("Startup handshake failed");
    await observe(true);
    const result = await bounded(
      "Startup / execution / frame",
      () => call(next, "rebuild", { ...draft, generation }),
      20000,
    );
    if (
      next !== manager.getPrimaryContents() ||
      result?.generation !== generation ||
      !result.success
    )
      throw Error(result?.message || "Replacement lost or stale");
    return { ...result, sender: listSenders ? name : null };
  } catch (error) {
    if (shutdownRequested) error.rendererUnavailable = true;
    if (replaced) manager.cancelRebuild(generation);
    throw error;
  } finally {
    manager.rebuilding = false;
  }
}
