export function setupStatus(lane, text) {
  if (lane.rebuilding) return "Rebuilding";
  if (lane.lostRenderer) return "Rebuild failed · Run unavailable";
  if (lane.needsRebuild) return "Rebuild required";
  if (lane.unavailable) return "Renderer unavailable";
  if (
    lane.executionFailed &&
    (lane.lostRenderer || lane.executedSetup !== text || lane.failedSetup === text)
  )
    return "Failed";
  if (lane.executedSetup === undefined) return "Not executed";
  return lane.executedSetup === text ? "Current" : "Modified since execution";
}
export function executed(lane, setup) {
  lane.executedSetup = setup;
  lane.needsRebuild = lane.unavailable = false;
  lane.executionFailed = false;
  lane.lostRenderer = false;
  lane.failedSetup = undefined;
}
export function failed(lane, setup, lost = false) {
  lane.executionFailed = true;
  lane.failedSetup = setup;
  lane.lostRenderer ||= lost;
}

export function diagnostic(lane, stage, message) {
  const reason = String(message);
  lane.needsRebuild ||= /occupied method|reload renderer|rebuild required/i.test(reason);
  lane.unavailable = /Start (the desktop output|Output [AB])|primary unavailable/i.test(reason);
  const state = lane.lostRenderer
    ? "Previous renderer stopped. Run unavailable."
    : lane.unavailable
      ? "Renderer unavailable. Start the output before Run."
      : lane.needsRebuild
        ? "Renderer retained. Run blocked until rebuild."
        : "Renderer not replaced. Run available. Check the draft.";
  const detail =
    "Output " +
    lane.id.toUpperCase() +
    " · " +
    stage +
    " · " +
    reason +
    ". " +
    state +
    " Setup → Load Without Running → Rebuild & Run.";
  lane.lastDiagnostic = detail;
  return detail;
}
export function blockedRun(lane) {
  if (lane.rebuilding)
    return "Output " + lane.id.toUpperCase() + " is rebuilding. Wait for completion.";
  if (lane.lostRenderer || lane.needsRebuild) return lane.lastDiagnostic || "Rebuild required";
}

export function prepareCandidate(lane, slot, metadata) {
  lane.candidate = { ...slot, sceneId: metadata.sceneId, bankId: metadata.bankId };
}
export function acceptCandidate(lane, slot) {
  if (!lane.candidate || !slot) return false;
  lane.candidate = null;
  lane.navigation = { ...slot, editorSlot: slot };
  return true;
}
