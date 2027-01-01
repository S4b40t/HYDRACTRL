export function setupStatus(lane, text) {
  if (lane.rebuilding) return "Rebuilding";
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
  lane.executionFailed = false;
  lane.lostRenderer = false;
  lane.failedSetup = undefined;
}
export function failed(lane, setup, lost = false) {
  lane.executionFailed = true;
  lane.failedSetup = setup;
  lane.lostRenderer ||= lost;
}
