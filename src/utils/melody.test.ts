import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { it, expect } from "vitest";
import { parseMidi, noteName } from "../tools/midi-inspector";
import { buildInspectorViewModel, defaultTransposeControls } from "../tools/midi-inspector/view-model";
import { detectKey } from "./key-detection";
import { transpose } from "./transpose";
import { extractNotes } from "./simple-notes";
import { keys } from "./keys";

const fixture = resolve(import.meta.dirname, "../../../../test midi/Time Flows Ever Onward-edited.mid");
it.skipIf(!existsSync(fixture))("fits the selected Melody to C major and preserves the full original sequence", () => {
  const parsed = parseMidi(readFileSync(fixture));
  const selectedTrack = parsed.tracks.findIndex(t => t.name === "Melody");
  const detection = detectKey(parsed, selectedTrack);
  const raw = parsed.tracks[selectedTrack].events.flatMap(e =>
    e.kind === "noteOn" && e.velocity && e.channel !== 9 ? [noteName(e.note, 4).replace(/-?\d+$/, "")] : []);
  expect(raw.join(" ")).toBe("E C D B C B E F# G G A E E B E C D G G E E D B A G A G A B C B G A F# E C D B B E F# G G A E D E B E C D G G E E E D C E A B A G A C B A E G G A C B C D E G A G E D B A B E G G A G A D C D A G A E D G B A");
  expect(raw).toHaveLength(101);
  expect(extractNotes(parsed, selectedTrack, {showOctave:false}).text).toBe(raw.join(" "));
  expect(["E minor","G major"]).toContain(detection.key);
  const vm = buildInspectorViewModel({parsed, selectedTrack, ...defaultTransposeControls(), layout:"continuous", showOctave:true});
  expect(vm.effectiveTargetKey).toBe("C major");
  expect(vm.transposed.semitones).toBe(5);
  expect(vm.transposed.text.split(" ").slice(0,12).join(" ")).toBe("A5 F5 G5 E5 F5 E5 A4 B4 C5 C5 D5 A4");
  expect(vm.transposed.text).not.toMatch(/[#b]/);
  const pitches = vm.originalNotes.pitches;
  expect(transpose(pitches,"E minor","C major",0).pitches).toEqual(transpose(pitches,"G major","C major",0).pitches);
  expect(vm.transposed.pitches.flat().every(p => [0,2,4,5,7,9,11].includes(p%12))).toBe(true);
});
it.each(keys)("fits $name to natural-note targets", key => {
  const degrees = key.mode === "major" ? [0,2,4,5,7,9,11] : [0,2,3,5,7,8,10];
  const pitches = degrees.map(d => 60 + key.tonic + d);
  for (const target of ["C major","A minor"]) {
    expect(transpose(pitches,key.name,target,0).spelled.join(" ")).not.toMatch(/[#b]/);
  }
});
it("retains the explicit exact tonic shift", () => {
  const result = transpose([67],"E minor","C major",0,{allowCrossMode:true});
  expect(result.semitones).toBe(-4);
  expect(result.spelled).toEqual(["Eb4"]);
});
