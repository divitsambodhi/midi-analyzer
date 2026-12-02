import type { MidiFile } from "./index";
import { detectKey } from "../../utils/key-detection";
import { keys, pitchToName, resolveKey } from "../../utils/keys";
import { extractNotes, trackNotes } from "../../utils/simple-notes";
import { naturalize, shiftOctaves, type Mode, type PitchGroup } from "../../utils/naturalize";
import { reduceChords, type ReduceMode } from "../../utils/reduce-chords";

export type NoteLayout = "continuous" | "multiline";
export type EmptyReason = "none" | "meta-only" | "drums-only";


export interface InspectorViewModelInput {
  parsed: MidiFile;
  selectedTrack: number;
  middleC?: number;
  showOctave: boolean;
  layout: NoteLayout;
  manualSourceKey: string | null;
  mode: Mode;
  octaveSteps: number;
  reduceChordsEnabled?: boolean;
  reduceMode?: ReduceMode;
}

export interface DetectedKeySummary {
  key: string;
  relativeKey: string;
  source: "metadata" | "estimated" | "manual";
  confidence: number;
  lowConfidence: boolean;
  signatureChanged: boolean;
  alternatives: { key: string; score: number }[];
}

export interface TrackSummary {
  index: number;
  name: string;
  instrumentName: string | null;
  eventCount: number;
  noteCount: number;
  drumNoteCount: number;
  isEmpty: boolean;
  isDrumOnly: boolean;
  emptyReason: EmptyReason;
}

export interface SimplifyControlState {
  manualSourceKey: string | null;
  mode: Mode;
  octaveSteps: number;
  reduceChordsEnabled: boolean;
  reduceMode: ReduceMode;
}

export const FLUTE_MIN_PITCH = 60; // C4
export const FLUTE_MAX_PITCH = 96; // C7

export const MAJOR_KEY_NAMES: readonly string[] = keys
  .filter((k) => k.mode === "major")
  .map((k) => k.name);

export const MINOR_KEY_NAMES: readonly string[] = keys
  .filter((k) => k.mode === "minor")
  .map((k) => k.name);

export function defaultSimplifyControls(): SimplifyControlState {
  return {
    manualSourceKey: null,
    mode: "smart",
    octaveSteps: 0,
    reduceChordsEnabled: false,
    reduceMode: "highest",
  };
}

export function resetForTrackChange(nextTrack: number): SimplifyControlState & { selectedTrack: number } {
  return {
    selectedTrack: nextTrack,
    ...defaultSimplifyControls(),
  };
}

export function firstNoteTrackIndex(parsed: MidiFile): number {
  for (let i = 0; i < parsed.tracks.length; i++) {
    if (trackNotes(parsed, i, false).length > 0) return i;
  }
  return 0;
}

export function summarizeTracks(parsed: MidiFile): TrackSummary[] {
  return parsed.tracks.map((track, index) => {
    const melodic = trackNotes(parsed, index, false);
    const all = trackNotes(parsed, index, true);
    const drumNoteCount = all.length - melodic.length;
    const instrumentEvent = track.events.find(
      (e) => e.kind === "text" && e.metaType === 0x04 && e.text.trim().length > 0,
    );
    const instrumentName =
      instrumentEvent && instrumentEvent.kind === "text" ? instrumentEvent.text.trim() : null;
    const emptyReason: EmptyReason =
      melodic.length > 0 ? "none" : drumNoteCount > 0 ? "drums-only" : "meta-only";
    return {
      index,
      name: track.name || `Track ${index + 1}`,
      instrumentName,
      eventCount: track.events.length,
      noteCount: melodic.length,
      drumNoteCount,
      isEmpty: all.length === 0,
      isDrumOnly: emptyReason === "drums-only",
      emptyReason,
    };
  });
}

/** Extract top-level separators (' ' or '\n') between groups from extractNotes text. */
function extractGroupSeparators(text: string): string[] {
  const seps: string[] = [];
  let inChord = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "[") inChord = true;
    else if (ch === "]") inChord = false;
    else if (!inChord && (ch === " " || ch === "\n")) seps.push(ch);
  }
  return seps;
}

function formatSimplifiedText(spelled: (string | string[])[], originalText: string): string {
  const separators = extractGroupSeparators(originalText);
  return spelled.map((item, i) => (i ? separators[i - 1] : "") +
    (typeof item === "string" ? item : "[" + item.join(" ") + "]")).join("");
}

function countFluteOutOfRange(pitches: (number | number[])[]): number {
  let count = 0;
  for (const item of pitches) {
    if (typeof item === "number") {
      if (item < FLUTE_MIN_PITCH || item > FLUTE_MAX_PITCH) count++;
    } else {
      for (const p of item) {
        if (p < FLUTE_MIN_PITCH || p > FLUTE_MAX_PITCH) count++;
      }
    }
  }
  return count;
}

export function emptyMessageFor(reason: EmptyReason): string {
  switch (reason) {
    case "meta-only":
      return "No notes in this track (tempo/meta events only). Choose another track.";
    case "drums-only":
      return "This track only contains drums (channel 10). Choose another track.";
    case "none":
      return "";
  }
}

export function buildInspectorViewModel(input: InspectorViewModelInput) {
  const fileHasNotes = input.parsed.tracks.some((_, i) => trackNotes(input.parsed, i, false).length > 0);
  if (!input.parsed.tracks[input.selectedTrack]) {
    return {
      groups: [],
      originalNotes: { text: "", pitches: [] as PitchGroup[] },
      detectedKey: null,
      effectiveSourceKey: null,
      trackHasNotes: false,
      emptyReason: "meta-only" as EmptyReason,
      emptyMessage: emptyMessageFor("meta-only"),
      fileHasNotes,
      chordCount: 0,
      reducedChordCount: 0,
      simplified: {
        pitches: [] as PitchGroup[],
        changes: [] as { index: number; from: number; to: number }[],
        merges: [] as { groupIndex: number; pitch: number }[],
        changedCount: 0,
        total: 0,
        warnings: [] as { index: number; original: number; pitch: number }[],
        text: "",
        changeSummary: [] as { label: string; count: number }[],
      },
      status: {
        hasNotes: false,
        isEmpty: true,
        isDrumOnly: false,
        fluteOutOfRangeCount: 0,
      },
    };
  }

  const extracted = extractNotes(input.parsed, input.selectedTrack, {
    showOctave: input.showOctave,
    layout: input.layout,
    middleC: input.middleC,
  });
  const allTrackNotes = trackNotes(input.parsed, input.selectedTrack, true);
  const hasNotes = extracted.notes.length > 0;
  const isEmpty = allTrackNotes.length === 0;
  const isDrumOnly = !hasNotes && allTrackNotes.length > 0;
  const emptyReason: EmptyReason = hasNotes ? "none" : isDrumOnly ? "drums-only" : "meta-only";

  const reduceEnabled = Boolean(input.reduceChordsEnabled);
  const reduceMode: ReduceMode = input.reduceMode ?? "highest";
  const chordCount = extracted.groups.filter((g) => g.length >= 2).length;
  const reduced = reduceEnabled
    ? reduceChords(extracted.groups, { mode: reduceMode })
    : { groups: extracted.groups, changedCount: 0, total: extracted.groups.length };
  const activeGroups = reduced.groups;
  const reducedChordCount = reduceEnabled ? reduced.changedCount : 0;

  const originalPitches: PitchGroup[] = activeGroups.map((group) =>
    group.length === 1 ? group[0].pitch : group.map((n) => n.pitch),
  );

  const name = (p: number) => pitchToName(p, "sharps", input.showOctave, input.middleC);
  const display = (p: number) => (p < 0 || p > 127 ? "?" : name(p));
  const originalSpelled = originalPitches.map((group) =>
    typeof group === "number" ? display(group) : group.map(display),
  );
  const originalText = reduceEnabled
    ? formatSimplifiedText(originalSpelled, extracted.text)
    : extracted.text;

  const detectedKey: DetectedKeySummary | null = hasNotes
    ? detectKey(input.parsed, input.selectedTrack)
    : null;

  const effectiveSourceKey = input.manualSourceKey ?? detectedKey?.key ?? null;
  const result = naturalize(originalPitches, {
    mode: input.mode, key: effectiveSourceKey ? resolveKey(effectiveSourceKey) : undefined,
  });
  const shifted = shiftOctaves(result.pitches, input.octaveSteps);
  const spelled = shifted.pitches.map(group => typeof group === "number" ? display(group) : group.map(display));
  const counts = new Map<string, number>();
  for (const {from, to} of result.changes) {
    const label = name(from) + " -> " + name(to);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return {
    groups: activeGroups,
    originalNotes: {text: originalText, pitches: originalPitches},
    detectedKey, effectiveSourceKey,
    trackHasNotes: hasNotes,
    emptyReason,
    emptyMessage: emptyMessageFor(emptyReason),
    fileHasNotes,
    chordCount,
    reducedChordCount,
    simplified: {...result, ...shifted, text: formatSimplifiedText(spelled, extracted.text),
      changeSummary: Array.from(counts, ([label, count]) => ({label, count}))},
    status: {hasNotes, isEmpty, isDrumOnly, fluteOutOfRangeCount: countFluteOutOfRange(shifted.pitches)},
  };
}
