/** Read only the two leading nonblank lines, without evaluating the sketch. */
export function readSceneHeader(code) {
  const [first, second] = (code || "").trimStart().split(/(?:\r\n?|\n)\s*/, 2);
  const comment = (line) =>
    line
      ?.trim()
      .match(/^\/\/([^/].*)$/)?.[1]
      .trim() || null;
  const bank = comment(first);
  return { bank, scene: bank ? comment(second) : null };
}

/** Most frequent nonempty header wins. A tie uses the first occupied slot with that header. */
export function describeSceneBank(bank, readSlot) {
  const names = new Map();
  const scenes = Array.from({ length: 16 }, (_, slot) => {
    const { code, thumbnail, name: explicit } = readSlot(slot);
    const header = readSceneHeader(code);
    if (header.bank) names.set(header.bank, (names.get(header.bank) || 0) + 1);
    return {
      name: explicit || header.scene || `Scene ${slot + 1}`,
      thumbnail: code ? thumbnail : null,
    };
  });
  let name = `Bank ${bank + 1}`;
  let most = 0;
  for (const [candidate, count] of names) {
    if (count <= most) continue;
    name = candidate;
    most = count;
  }
  return { name: readSlot(0).bankName || name, scenes };
}
