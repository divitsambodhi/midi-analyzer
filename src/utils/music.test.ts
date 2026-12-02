import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it, vi } from "vitest";
import { parseMidi, type MidiEvent, type MidiFile } from "../tools/midi-inspector";
import { extractNotes } from "./simple-notes";
import { detectKey, withManualKey } from "./key-detection";
import * as estimator from "./key-estimator";
import { transpose, pitchToName } from "./transpose";

function file(events: MidiEvent[], endTick = 480): MidiFile {
  return { header: { format: 0, trackCount: 1, division: {kind: "ticksPerQuarter", ticksPerQuarter: 96} },
    tracks: [{index: 0, events, endTick}] };
}
function note(tick: number, pitch: number, velocity = 80, channel = 0): MidiEvent {
  return {kind: "noteOn", delta: 0, tick, note: pitch, velocity, channel};
}
it("pairs releases by channel and pitch, keeps repeats, and groups from the first onset", () => {
  const midi = file([note(0,67), note(1,60), note(2,64), note(3,35,80,9), note(4,60),
    note(5,60,0), note(6,60,0), note(7,70,0), note(8,64,0), note(9,67,0), note(120,72)]);
  const result = extractNotes(midi,0,{layout:"multiline"});
  expect(result.text).toBe("[C4 E4 G4] C4\nC5");
  expect(result.notes.map(n => n.durationTicks)).toEqual([9,4,6,2,360]);
  expect(extractNotes(midi,0,{includeDrums:true}).notes).toHaveLength(6);
  expect(extractNotes(midi,0,{showOctave:false,layout:"multiline",groupsPerLine:1}).text).toBe("[C E G]\nC\nC");
});
it("transposes the D major scale and maps D minor to A minor down five", () => {
  expect(transpose([62,64,66,67,69,71,73,74],"D major","C major",0)).toMatchObject({
    pitches:[60,62,64,65,67,69,71,72], semitones:-2});
  expect(transpose([62],"D minor","A minor",0).semitones).toBe(-5);
  expect(transpose([62],"D minor","A major",0).semitones).toBe(4);
  expect(transpose([62],"D minor","A major",0,{allowCrossMode:true}).pitches).toEqual([57]);
});
it.each([[-1,"4"],[1,"6"]] as const)("shifts by %i octaves", (shift, oct) => {
  expect(transpose([72,74,76,77],"C major","C major",shift).spelled).toEqual(["C","D","E","F"].map(n=>n+oct));
});
it("preserves frozen chord structure and repeats across independent calls", () => {
  const original = Object.freeze([60,Object.freeze([64,67]),60]);
  const run = () => transpose(original,"C major","D major",0);
  expect(run().pitches).toEqual([62,[66,69],62]);
  expect(run()).toEqual(run());
});
it.each([[125,"F major",130],[0,"B major",-1]] as const)("reports out-of-range pitch %i", (pitch,key,result) => {
  expect(transpose([pitch],"C major",key,0)).toMatchObject({pitches:[result],warnings:[{index:0,pitch:result}]});
});
it("spells accidentals by signature", () => {
  expect([70,63,68].map(n=>pitchToName(n,"Ab major",false))).toEqual(["Bb","Eb","Ab"]);
  expect([66,61].map(n=>pitchToName(n,"D major",false))).toEqual(["F#","C#"]);
});
const majors = "C Db D Eb E F F# G Ab A Bb B".split(" ");
const minors = "C C# D Eb E F F# G G# A Bb B".split(" ");
for (const mode of ["major","minor"] as const) {
  it.each((mode === "major" ? majors : minors).map((name,pc)=>[name,pc] as const))("estimates %s "+mode, (name,pc) => {
    const scale = mode === "major" ? [0,2,4,5,7,9,11,12] : [0,2,3,5,7,8,10,12];
    const events: MidiEvent[] = [];
    let tick = 0;
    for (const degree of scale) {
      const pitch = 60+pc+degree;
      events.push(note(tick,pitch));
      tick += degree % 12 === 0 || degree === 7 ? 48 : 24;
      events.push(note(tick,pitch,0));
    }
    expect(detectKey(file(events),0)).toMatchObject({key:name+" "+mode,source:"estimated"});
  });
}
it("uses first metadata without estimating and flags a later change", () => {
  const spy = vi.spyOn(estimator,"estimateKey");
  try {
    const signature = {kind:"keySignature",tick:0,delta:0,sharpsFlats:-7,minor:false,key:"Cb major"} as const;
    expect(detectKey(file([signature,{...signature,tick:24,minor:true}]))).toMatchObject({
      key:"Cb major", relativeKey:"Ab minor", source:"metadata", signatureChanged:true});
    expect(spy).not.toHaveBeenCalled();
    expect(withManualKey("D minor")).toMatchObject({key:"D minor",source:"manual"});
  } finally { spy.mockRestore(); }
});
it.each([[],[note(0,60)]])("returns finite confidence for sparse input", (...events) => {
  expect(Number.isFinite(detectKey(file(events)).confidence)).toBe(true);
});
const folder = resolve(import.meta.dirname,"../../../../test midi");
const fixture = existsSync(folder) && readdirSync(folder).sort().find(n=>/\.midi?$/i.test(n));
it.skipIf(!fixture)(fixture ? "parses and analyzes "+fixture : "MIDI fixture folder or file missing: "+folder, () => {
  const parsed = parseMidi(readFileSync(resolve(folder,String(fixture))));
  const track = parsed.tracks.find(t=>t.events.some(e=>e.kind==="noteOn" && e.channel!==9))!;
  expect(extractNotes(parsed,track.index).notes.length).toBeGreaterThan(0);
  expect(detectKey(parsed,track.index).key).toMatch(/major|minor/);
});
