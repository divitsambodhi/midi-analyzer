import { keys, pitchToName, relativeKey, resolveKey } from "./keys";
export { pitchToName } from "./keys";

/** Cross-mode opt-in shifts every pitch by the tonic interval, preserving intervals. */
export function transpose(originalPitches: readonly (number | readonly number[])[],
  srcKey: string, tgtKey: string, octaveShift: number, opts: {allowCrossMode?: boolean; middleC?: number; showOctave?: boolean} = {}) {
  const source = resolveKey(srcKey);
  const target = resolveKey(tgtKey);
  const crossMode = source.mode !== target.mode;
  const fit = crossMode && !opts.allowCrossMode;
  const effective = fit ? resolveKey(relativeKey(srcKey)) : source;
  const soundingKey = fit ? relativeKey(tgtKey) : crossMode
    ? keys.find(k => k.tonic === target.tonic && k.mode === source.mode)!.name : tgtKey;
  if (!Number.isInteger(octaveShift)) throw new RangeError("Expected a whole octave shift");
  const semitones = (target.tonic - effective.tonic + 18) % 12 - 6;
  const warnings: {index: number; chordIndex?: number; original: number; pitch: number}[] = [];
  function shift(original: number, index: number, chordIndex?: number) {
    const pitch = original + semitones + 12 * octaveShift;
    if (pitch < 0 || pitch > 127) warnings.push({index, chordIndex, original, pitch});
    return pitch;
  }
  const pitches = originalPitches.map((item, i) => typeof item === "number"
    ? shift(item, i) : item.map((p, j) => shift(p, i, j)));
  const spell = (pitch: number) => pitch < 0 || pitch > 127 ? "?" : pitchToName(pitch, soundingKey, opts.showOctave, opts.middleC);
  const spelled = pitches.map(item => typeof item === "number" ? spell(item) : item.map(spell));
  const origin = fit ? srcKey + " treated as " + effective.name : srcKey;
  const delta = (semitones > 0 ? "+" : "") + semitones;
  const degrees = target.mode === "major" ? [0,2,4,5,7,9,11] : [0,2,3,5,7,8,10];
  const allInTarget = fit && pitches.length > 0 && pitches.flat().every(pitch =>
    degrees.includes(((pitch - target.tonic) % 12 + 12) % 12));
  const scaleLabel = allInTarget ? ", all notes in " + tgtKey : "";
  const label = origin + " -> " + tgtKey + ": " + delta + " semitones"
    + (crossMode ? " (notes sound as " + soundingKey + scaleLabel + ")" : "");
  return { pitches, semitones, warnings, spelled, label };
}
