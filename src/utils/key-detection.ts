import { keySignatureName, type MidiFile } from "../tools/midi-inspector";
import { estimateKey } from "./key-estimator";
import { relativeKey } from "./keys";
import { trackNotes } from "./simple-notes";

function knownKey<S extends "metadata" | "manual">(key: string, source: S, signatureChanged = false) {
  return {key, relativeKey: relativeKey(key), source, confidence: 1, alternatives: [], signatureChanged, lowConfidence: false};
}

export const withManualKey = (key: string) => knownKey(key, "manual");

/** Default note track is zero. Synchronous formats share signature metadata
 * across tracks; independent format-2 patterns use only their own signatures. */
export function detectKey(parsed: MidiFile, trackIndex = 0) {
  const track = parsed.tracks[trackIndex];
  if (!track) throw new RangeError("Unknown track: " + trackIndex);
  const metadataTracks = parsed.header.format === 2 ? [track] : parsed.tracks;
  let first: string | undefined;
  let firstTick = Infinity;
  let changed = false;
  for (const candidate of metadataTracks) {
    for (const event of candidate.events) {
      if (event.kind !== "keySignature" || Math.abs(event.sharpsFlats) > 7) continue;
      const key = keySignatureName(event.sharpsFlats, event.minor);
      if (first && first !== key) changed = true;
      if (event.tick < firstTick) { firstTick = event.tick; first = key; }
    }
  }
  if (first) return knownKey(first, "metadata", changed);
  const histogram = Array<number>(12).fill(0);
  for (const note of trackNotes(parsed, trackIndex)) histogram[note.pitch % 12] += note.durationTicks;
  const [best, ...alternatives] = estimateKey(histogram);
  const confidence = best.score - alternatives[0].score;
  return {key: best.key, relativeKey: relativeKey(best.key), source: "estimated" as const,
    confidence, alternatives, signatureChanged: false, lowConfidence: confidence < 0.1};
}
