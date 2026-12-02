import {expect,it,vi} from "vitest";
import {createPlayer} from "./flute-synth";
function parameter(){return {value:0,setValueAtTime:vi.fn(),linearRampToValueAtTime:vi.fn(),setTargetAtTime:vi.fn(),cancelScheduledValues:vi.fn()};}
function node(){
 return {connect:<T>(other:T):T=>other,disconnect:vi.fn(),
 frequency:parameter(),gain:parameter(),detune:parameter(),start:vi.fn(),stop:vi.fn(),onended:()=>{}};
}
it("schedules bounded voices on the audio clock and cleans up transport and nodes",async()=>{
 vi.useFakeTimers();
 const oscs:ReturnType<typeof node>[]=[];
 const sources:ReturnType<typeof node>[]=[];
 const gains:ReturnType<typeof node>[]=[];
 const ctx={currentTime:0,outputLatency:.01,state:"running",sampleRate:48000,destination:node(),
 createGain:()=>{const g=node();gains.push(g);return g;},createDynamicsCompressor:node,createBiquadFilter:node,
 createBuffer:()=>({getChannelData:()=>new Float32Array(16)}),
 createBufferSource:()=>{const n=node();sources.push(n);return n;},
 createOscillator:()=>{const n=node();oscs.push(n);sources.push(n);return n;},close:vi.fn()};
 const factory=vi.fn(()=>ctx as unknown as AudioContext);
 let frame:FrameRequestCallback=()=>{};
 const player=createPlayer({audioContext:factory,rafProvider:{request:cb=>{frame=cb;return 1;},cancel:vi.fn()}});
 const groups=vi.fn(),states=vi.fn();player.onGroupChange(groups);player.onStateChange(states);
 const schedule={events:[{groupIndex:0,startSec:.2,durSec:.4,pitches:[69,60,...Array<number>(8).fill(60)]},
 {groupIndex:1,startSec:3,durSec:.4,pitches:[69]}],totalSec:3.4,skipped:[]};
 try{
 player.load(schedule);expect(factory).not.toHaveBeenCalled();
 await player.play();expect(oscs).toHaveLength(8*4);
 expect(oscs[1].frequency.value).toBe(440);expect(oscs[5].frequency.value).toBeCloseTo(261.63);
 expect(oscs[1].start).toHaveBeenCalledWith(.2);
 expect(gains.some(g=>g.gain.linearRampToValueAtTime.mock.calls.length)).toBe(true);
 ctx.currentTime=.25;frame(0);frame(0);expect(groups.mock.calls).toEqual([[0]]);
 player.pause();expect(states).toHaveBeenLastCalledWith("paused");
 await player.play();expect(oscs[33].start).toHaveBeenCalledWith(.25);
 player.seek(1);ctx.currentTime+=.03;frame(0);expect(groups).toHaveBeenLastCalledWith(1);
 player.setLoop(true);ctx.currentTime+=1;frame(0);expect(states).toHaveBeenLastCalledWith("playing");
 player.setLoop(false);ctx.currentTime+=4;frame(0);expect(states).toHaveBeenLastCalledWith("finished");
 player.seek(1);await player.play();player.stop();
 expect(states).toHaveBeenLastCalledWith("idle");expect(groups).toHaveBeenLastCalledWith(null);
 for(const n of sources){expect(n.stop).toHaveBeenCalled();n.onended();}
 expect(oscs.every(o=>o.disconnect.mock.calls.length>0)).toBe(true);
 }finally{player.dispose();vi.useRealTimers();}
 expect(ctx.close).toHaveBeenCalledOnce();
});
