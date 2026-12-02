import type { MidiDivision, TempoChange } from "../tools/midi-inspector";
import type { PitchGroup } from "./naturalize";

type Timing = {startTick: number; durationTicks: number};
interface Options {
  division: MidiDivision; tempoMap: readonly Pick<TempoChange,"tick"|"microsecondsPerQuarter">[];
  mode: "rhythm"|"even"; bpm: number; speed: number;
}
function lastAt(length: number, matches: (index:number)=>boolean) {
  let lo = 0, hi = length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi)/2);
    if (matches(mid)) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
export function buildSchedule(groups: readonly (readonly Timing[])[], pitches: readonly PitchGroup[], opts: Options) {
  const {division, mode, bpm, speed} = opts;
  if (!(speed >= .25 && speed <= 1.5 && bpm >= 30 && bpm <= 240) || groups.length !== pitches.length)
    throw new RangeError("Invalid playback settings");
  const segments = [{tick:0, sec:0, tempo:500000}];
  if (division.kind === "ticksPerQuarter") for (const change of opts.tempoMap) {
    const prev = segments[segments.length-1];
    segments.push({tick:change.tick, tempo:change.microsecondsPerQuarter,
      sec:prev.sec + (change.tick-prev.tick)*prev.tempo/1e6/division.ticksPerQuarter});
  }
  function seconds(tick:number) {
    if (division.kind === "smpte") return tick/division.framesPerSecond/division.ticksPerFrame;
    const seg = segments[lastAt(segments.length,i=>segments[i].tick<=tick)];
    return seg.sec + (tick-seg.tick)*seg.tempo/1e6/division.ticksPerQuarter;
  }
  const skipped: {groupIndex:number; pitch:number}[] = [];
  let totalSec = 0;
  const events = groups.map((group,groupIndex)=>{
    const start = mode === "even" ? groupIndex*60/bpm : seconds(Math.min(...group.map(n=>n.startTick)));
    const end = mode === "even" ? (groupIndex+1)*60/bpm : seconds(Math.max(...group.map(n=>n.startTick+n.durationTicks)));
    totalSec = Math.max(totalSec,end/speed);
    const item = pitches[groupIndex];
    const valid = (typeof item === "number" ? [item] : item).filter(pitch=>{
      if (pitch >= 0 && pitch <= 127) return true;
      skipped.push({groupIndex,pitch}); return false;
    });
    return {groupIndex,startSec:start/speed,durSec:(end-start)/speed,pitches:valid};
  });
  events.forEach((e,i)=>{
    const length = Math.min(e.durSec,(events[i+1]?.startSec ?? Infinity)-e.startSec)*speed;
    e.durSec = Math.max(.03,length-Math.max(.02,.06*length))/speed;
  });
  return {events,totalSec,skipped};
}
export type Schedule = ReturnType<typeof buildSchedule>;
export function currentGroupAt(s:Schedule,time:number) {
  if (time >= s.totalSec) return null;
  return s.events[lastAt(s.events.length,i=>s.events[i].startSec<=time)]?.groupIndex ?? null;
}
export function startSecOfGroup(s:Schedule,index:number) { return s.events[index]?.startSec ?? null; }
