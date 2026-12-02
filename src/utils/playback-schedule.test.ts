import {it,expect} from "vitest";
import {existsSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {parseMidi,tempoMap} from "../tools/midi-inspector";
import {buildInspectorViewModel,defaultSimplifyControls} from "../tools/midi-inspector/view-model";
import {buildSchedule,currentGroupAt,startSecOfGroup} from "./playback-schedule";
const opts={division:{kind:"ticksPerQuarter",ticksPerQuarter:100},tempoMap:[],speed:1,bpm:120,mode:"rhythm"} as const;
const group=(startTick:number,durationTicks:number)=>Object.freeze([Object.freeze({startTick,durationTicks})]);
const groups=Object.freeze([group(50,100),group(150,20),group(400,100)]);
const pitches=Object.freeze([60,60,Object.freeze([64,67,140])]);
it("preserves rests and repeated attacks with default tempo and frozen chords",()=>{
 const s=buildSchedule(groups,pitches,opts);
 expect(s.events.map(e=>e.startSec)).toEqual([.25,.75,2]);
 expect(s.events[0].durSec).toBeCloseTo(.47);
 expect(s.events[2].pitches).toEqual([64,67]);expect(s.skipped).toEqual([{groupIndex:2,pitch:140}]);
 expect([0,.25,.75,1.9,2.5].map(t=>currentGroupAt(s,t))).toEqual([null,0,1,1,null]);
 expect(startSecOfGroup(s,2)).toBe(2);expect(buildSchedule([],[],opts).totalSec).toBe(0);
});
it("integrates tempo changes and uses frame timing for SMPTE",()=>{
 const s=buildSchedule(groups,pitches,{...opts,tempoMap:[{tick:100,microsecondsPerQuarter:1000000}]});
 expect(s.events[1].startSec).toBe(1);expect(s.events[0].durSec).toBeCloseTo(.705);
 expect(buildSchedule(groups,pitches,{...opts,division:{kind:"smpte",framesPerSecond:25,ticksPerFrame:4}}).totalSec).toBe(5);
});
it.each([.5,1.5])("scales even steps at %s",speed=>{
 const s=buildSchedule(groups,pitches,{...opts,mode:"even",speed});
 expect(s.totalSec).toBe(1.5/speed);expect(s.events[1].startSec).toBe(.5/speed);
 expect(s.events[1].durSec).toBeCloseTo(.47/speed);
});
const path=resolve(import.meta.dirname,"../../../../test midi/Time Flows Ever Onward-edited.mid");
it.skipIf(!existsSync(path))("schedules all 101 displayed Melody groups",()=>{
 const parsed=parseMidi(readFileSync(path));
 const vm=buildInspectorViewModel({parsed,selectedTrack:parsed.tracks.findIndex(t=>t.name==="Melody"),
 ...defaultSimplifyControls(),showOctave:true,layout:"continuous"});
 const s=buildSchedule(vm.groups,vm.simplified.pitches,{...opts,division:parsed.header.division,tempoMap:tempoMap(parsed)});
 expect(s.events).toHaveLength(101);expect(s.events[0].startSec).toBeCloseTo(.07,3);
 expect(Math.abs(s.totalSec-110.86)).toBeLessThan(.1);
 expect(s.events.every(e=>e.pitches.every(p=>[0,2,4,5,7,9,11].includes(p%12)))).toBe(true);
 console.info("Melody seconds",s.events[0].startSec,s.totalSec);
});
