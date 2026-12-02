import type { MidiFile } from "../tools/midi-inspector";
import { pitchToName } from "./keys";

interface Note { pitch: number; startTick: number; durationTicks: number; channel: number }
interface Options { middleC?: number; includeDrums?: boolean; showOctave?: boolean; layout?: "continuous" | "multiline"; groupsPerLine?: number }

export function trackNotes(parsed: MidiFile, trackIndex: number, includeDrums = false) {
  const track = parsed.tracks[trackIndex];
  if (!track) throw new RangeError("Unknown track: " + trackIndex);
  const notes: Note[] = [];
  const active = new Map<number, Note[]>();
  for (const event of track.events) {
    if (event.kind !== "noteOn" && event.kind !== "noteOff") continue;
    if (event.channel === 9 && !includeDrums) continue;
    const id = event.channel * 128 + event.note;
    const queue = active.get(id);
    if (event.kind === "noteOn" && event.velocity > 0) {
      const note = {pitch: event.note, channel: event.channel, startTick: event.tick,
        durationTicks: track.endTick - event.tick};
      notes.push(note);
      if (queue) queue.push(note);
      else active.set(id, [note]);
    } else if (queue) {
      const note = queue.shift()!;
      note.durationTicks = event.tick - note.startTick;
      if (!queue.length) active.delete(id);
    }
  }
  return notes;
}

/** Anchor chords to their first onset. Wrap after N groups (default 8) or
 * silence longer than a quarter note. SMPTE uses exact onsets and count-only wrapping. */
export function extractNotes(parsed: MidiFile, trackIndex: number, opts: Options = {}) {
  const notes = trackNotes(parsed, trackIndex, opts.includeDrums);
  const division = parsed.header.division;
  const ppq = division.kind === "ticksPerQuarter" ? division.ticksPerQuarter : 0;
  const limit = opts.groupsPerLine ?? 8;
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("Expected a positive groupsPerLine");
  const groups: Note[][] = [];
  for (const note of notes) {
    const current = groups.at(-1);
    if (current && note.startTick - current[0].startTick <= ppq / 32) current.push(note);
    else groups.push([note]);
  }
  let soundingUntil = 0;
  let lineCount = 0;
  const tokens = groups.map((group, index) => {
    const onset = group[0].startTick;
    const wrap = opts.layout === "multiline" && (lineCount >= limit || (ppq > 0 && onset - soundingUntil > ppq));
    if (wrap) lineCount = 0;
    lineCount++;
    group.sort((a,b) => a.pitch - b.pitch);
    const names = group.map(n => {
      soundingUntil = Math.max(soundingUntil, n.startTick + n.durationTicks);
      return pitchToName(n.pitch, "sharps", opts.showOctave, opts.middleC);
    });
    const token = names.length === 1 ? names[0] : "[" + names.join(" ") + "]";
    return (index === 0 ? "" : wrap ? "\n" : " ") + token;
  });
  return {notes, groups, text: tokens.join("")};
}
