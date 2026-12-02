import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { it, expect } from "vitest";
import { parseMidi, noteName } from "../tools/midi-inspector";
import { buildInspectorViewModel, defaultSimplifyControls } from "../tools/midi-inspector/view-model";
import { detectKey } from "./key-detection";
import { extractNotes } from "./simple-notes";

const fixture = resolve(import.meta.dirname, "../../../../test midi/Time Flows Ever Onward-edited.mid");
it.skipIf(!existsSync(fixture))("simplifies each selected track and preserves the full original sequence", () => {
  const parsed = parseMidi(readFileSync(fixture));
  const selectedTrack = parsed.tracks.findIndex(t => t.name === "Melody");
  const detection = detectKey(parsed, selectedTrack);
  const raw = parsed.tracks[selectedTrack].events.flatMap(e =>
    e.kind === "noteOn" && e.velocity && e.channel !== 9 ? [noteName(e.note, 4).replace(/-?\d+$/, "")] : []);
  expect(raw.join(" ")).toBe("E C D B C B E F# G G A E E B E C D G G E E D B A G A G A B C B G A F# E C D B B E F# G G A E D E B E C D G G E E E D C E A B A G A C B A E G G A C B C D E G A G E D B A B E G G A G A D C D A G A E D G B A");
  expect(raw).toHaveLength(101);
  expect(extractNotes(parsed, selectedTrack, {showOctave:false}).text).toBe(raw.join(" "));
  expect(["E minor","G major"]).toContain(detection.key);
  for (const mode of ["smart","higher","lower"] as const) {
    const settings = {...defaultSimplifyControls(), mode, layout:"continuous" as const, showOctave:false};
    const melody = buildInspectorViewModel({parsed, selectedTrack, ...settings}).simplified;
    const to = mode === "lower" ? 65 : 67;
    expect(melody.total).toBe(101);
    expect(melody.changedCount).toBe(3);
    expect(melody.changes.map(c => [c.from,c.to])).toEqual(Array(3).fill([66,to]));
    expect(melody.text).toBe(raw.map(n => n === "F#" ? (mode === "lower" ? "F" : "G") : n).join(" "));
    if (mode === "smart") expect(melody.text.split(" ").slice(6,14).join(" ")).toBe("E G G G A E E B");
    const accompaniment = buildInspectorViewModel({parsed, ...settings,
      selectedTrack: parsed.tracks.findIndex(t => t.name === "Accompaniment")}).simplified;
    expect(accompaniment.total).toBe(44);
    expect(accompaniment.text).not.toMatch(/[#b]/);
    expect(accompaniment.pitches.flat()).toHaveLength(44 - accompaniment.merges.length);
  }
});
