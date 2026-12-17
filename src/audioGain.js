export const INPUT_GAIN_MIN = -24;
export const INPUT_GAIN_MAX = 24;

export function normalizeInputGain(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(INPUT_GAIN_MAX, Math.max(INPUT_GAIN_MIN, Math.round(value))) || 0;
}

export function inputGainAmplitude(db) {
  return 10 ** (db / 20);
}
