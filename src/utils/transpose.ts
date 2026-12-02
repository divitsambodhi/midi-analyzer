import { pitchToName, resolveKey } from "./keys";
export { pitchToName } from "./keys";

/** Cross-mode opt-in shifts every pitch by the tonic interval, preserving intervals. */
export function transpose(originalPitches: readonly (number | readonly number[])[],
  srcKey: string, tgtKey: string, octaveShift: number, opts: {allowCrossMode?: boolean} = {}) {
  const source = resolveKey(srcKey);
  const target = resolveKey(tgtKey);
  if (source.mode !== target.mode && !opts.allowCrossMode) throw new RangeError("Key modes must match");
  if (!Number.isInteger(octaveShift)) throw new RangeError("Expected a whole octave shift");
  const semitones = (target.tonic - source.tonic + 18) % 12 - 6;
  const warnings: {index: number; chordIndex?: number; original: number; pitch: number}[] = [];
  function shift(original: number, index: number, chordIndex?: number) {
    const pitch = original + semitones + 12 * octaveShift;
    if (pitch < 0 || pitch > 127) warnings.push({index, chordIndex, original, pitch});
    return pitch;
  }
  const pitches = originalPitches.map((item, i) => typeof item === "number"
    ? shift(item, i) : item.map((p, j) => shift(p, i, j)));
  const spell = (pitch: number) => pitchToName(pitch, tgtKey);
  const spelled = pitches.map(item => typeof item === "number" ? spell(item) : item.map(spell));
  return { pitches, semitones, warnings, spelled };
}
