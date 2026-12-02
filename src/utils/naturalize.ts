export type Mode = "smart" | "lower" | "higher";
export type PitchGroup = number | readonly number[];
export interface KeyInfo { tonic: number; mode: "major" | "minor" }

const naturals = [0, 2, 4, 5, 7, 9, 11];
const minor = [0, 2, 3, 5, 7, 8, 10];

/** Neighbours and zero-based change indices follow the original flattened group order. */
export function naturalize(input: readonly PitchGroup[], {mode, key}: {mode: Mode; key?: KeyInfo}) {
  const original = input.flat();
  const changes: {index: number; from: number; to: number}[] = [];
  const merges: {groupIndex: number; pitch: number}[] = [];
  const scale = key?.mode === "minor" ? minor : naturals;
  const inScale = (p: number) => key && scale.includes((p - key.tonic + 12) % 12);
  let index = 0;
  function snap(from: number) {
    const i = index++;
    if (!Number.isInteger(from) || from < 0 || from > 127) throw new RangeError("Invalid MIDI pitch at " + i);
    if (naturals.includes(from % 12)) return from;
    let direction = mode === "higher" ? 1 : -1;
    if (mode === "smart") {
      const lower = inScale(from - 1);
      const higher = inScale(from + 1);
      if (higher !== lower) direction = higher ? 1 : -1;
      else {
        for (const neighbour of [original[i - 1], original[i + 1]]) {
          if (neighbour !== undefined && neighbour !== from) {
            direction = neighbour > from ? 1 : -1;
            break;
          }
        }
      }
    }
    const to = from + direction;
    changes.push({index: i, from, to});
    return to;
  }
  const pitches = input.map((group, groupIndex) => {
    if (typeof group === "number") return snap(group);
    const chord = new Set<number>();
    for (const from of group) {
      const pitch = snap(from);
      if (chord.has(pitch)) merges.push({groupIndex, pitch});
      chord.add(pitch);
    }
    return [...chord];
  });
  return {pitches, changes, merges, changedCount: changes.length, total: original.length};
}

export function shiftOctaves(input: readonly PitchGroup[], steps: number) {
  if (!Number.isInteger(steps)) throw new RangeError("Expected whole octave steps");
  const warnings: {index: number; original: number; pitch: number}[] = [];
  let index = 0;
  function shift(original: number) {
    const pitch = original + steps * 12;
    if (pitch < 0 || pitch > 127) warnings.push({index, original, pitch});
    index++;
    return pitch;
  }
  const pitches = input.map(group => typeof group === "number" ? shift(group) : group.map(shift));
  return {pitches, warnings};
}
