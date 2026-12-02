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

function createFakeAudioEnv() {
  const nodes: ReturnType<typeof node>[] = [];
  const sources: ReturnType<typeof node>[] = [];
  const oscs: ReturnType<typeof node>[] = [];
  const track = <T extends ReturnType<typeof node>>(n: T) => { nodes.push(n); return n; };
  const ctx = {
    currentTime: 0,
    outputLatency: 0,
    state: "running",
    sampleRate: 48000,
    destination: track(node()),
    createGain: () => track(node()),
    createDynamicsCompressor: () => track(node()),
    createBiquadFilter: () => track(node()),
    createBuffer: () => ({ getChannelData: () => new Float32Array(16) }),
    createBufferSource: () => { const n = track(node()); sources.push(n); return n; },
    createOscillator: () => { const n = track(node()); oscs.push(n); sources.push(n); return n; },
    resume: vi.fn(async () => { ctx.state = "running"; }),
    close: vi.fn(),
  };
  let frame: FrameRequestCallback = () => {};
  const player = createPlayer({
    audioContext: () => ctx as unknown as AudioContext,
    rafProvider: { request: (cb) => { frame = cb; return 1; }, cancel: vi.fn() },
  });
  return { ctx, nodes, sources, oscs, player, stepFrame: () => frame(0) };
}

it("handles full state machine transitions, mid-play reloads, and 1000-note node cleanup", async () => {
  vi.useFakeTimers();
  const env = createFakeAudioEnv();
  const states: string[] = [];
  const groups: (number | null)[] = [];
  env.player.onStateChange((s) => states.push(s));
  env.player.onGroupChange((g) => groups.push(g));

  try {
    // Stop while idle
    env.player.stop();
    expect(env.player.elapsed()).toBe(0);

    const schedule = {
      events: [
        { groupIndex: 0, startSec: 0, durSec: 0.4, pitches: [60] },
        { groupIndex: 1, startSec: 0.5, durSec: 0.4, pitches: [62] },
        { groupIndex: 2, startSec: 1.0, durSec: 0.4, pitches: [64] },
      ],
      totalSec: 1.4,
      skipped: [],
    };
    env.player.load(schedule);

    // Seek while paused/idle
    env.player.seek(1);
    expect(states.at(-1)).toBe("paused");
    expect(groups.at(-1)).toBe(1);

    // Double play() while suspended cancels the first pending play
    env.ctx.state = "suspended";
    const p1 = env.player.play(0);
    const p2 = env.player.play(1);
    await Promise.all([p1, p2]);
    expect(states.at(-1)).toBe("playing");

    // Highlight index never goes backwards without seek/loop
    const playHighlights: number[] = [];
    env.player.onGroupChange((g) => { if (g !== null) playHighlights.push(g); });
    env.ctx.currentTime = 0.55;
    env.stepFrame();
    env.ctx.currentTime = 1.05;
    env.stepFrame();
    for (let i = 1; i < playHighlights.length; i++) {
      expect(playHighlights[i]).toBeGreaterThanOrEqual(playHighlights[i - 1]);
    }

    // Mid-play reload (speed/BPM/mode change) stops old voices and clears highlight on load()
    const reloaded = {
      events: schedule.events.map((e) => ({ ...e, startSec: e.startSec * 0.5, durSec: e.durSec * 0.5 })),
      totalSec: 0.7,
      skipped: [],
    };
    env.player.load(reloaded);
    expect(states.at(-1)).toBe("idle");
    await env.player.play(1);
    expect(states.at(-1)).toBe("playing");
    env.player.stop();

    // 1000 note starts: verify every scheduled node disconnects when onended fires
    const bigSchedule = {
      events: Array.from({ length: 1000 }, (_, i) => ({
        groupIndex: i,
        startSec: i * 0.1,
        durSec: 0.08,
        pitches: [60 + (i % 12)],
      })),
      totalSec: 100,
      skipped: [],
    };
    env.player.load(bigSchedule);
    await env.player.play();
    for (let t = 0; t <= 100; t += 1) {
      env.ctx.currentTime = t;
      vi.advanceTimersByTime(1000);
    }
    env.player.stop();
    for (const s of env.sources) s.onended();
    expect(env.oscs.length).toBeGreaterThanOrEqual(3000);
    expect(env.oscs.every((o) => o.disconnect.mock.calls.length > 0)).toBe(true);
  } finally {
    env.player.dispose();
    env.player.dispose(); // idempotent
    vi.useRealTimers();
  }
  expect(env.ctx.close).toHaveBeenCalledOnce();
});

it("finishes a zero-length loop without starting voices", async () => {
  const {player,oscs} = createFakeAudioEnv();
  const states = vi.fn();
  player.onStateChange(states);
  player.load({events:[{groupIndex:0,startSec:0,durSec:.03,pitches:[60]}],totalSec:0,skipped:[]});
  player.setLoop(true);
  try { await player.play(); expect(states).toHaveBeenLastCalledWith("finished"); expect(oscs).toHaveLength(0); }
  finally { player.dispose(); }
});
