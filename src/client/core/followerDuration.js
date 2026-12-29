const factor = 1000 * Math.log(20);
export function followerDuration(input, seconds, commit) {
  const shown = Number((seconds * factor).toFixed(3));
  input.type = "number";
  input.step = "any";
  input.min = "0";
  input.max = String(60 * factor);
  input.value = String(shown || seconds * factor);
  const original = input.valueAsNumber;
  input.onchange = () => {
    const ms = input.valueAsNumber;
    if (!Number.isFinite(ms) || ms < 0 || ms > 60 * factor) {
      input.value = String(original);
      return;
    }
    if (ms !== original) commit(ms / factor);
  };
}
