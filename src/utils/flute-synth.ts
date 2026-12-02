import {currentGroupAt, type Schedule} from "./playback-schedule";

export type PlayerState = "idle"|"playing"|"paused"|"finished";
function voice(ctx:AudioContext, output:AudioNode, pitch:number, start:number, duration:number) {
  const end = start+duration;
  const hz = 440*2**((pitch-69)/12);
  const filter = ctx.createBiquadFilter();
  filter.frequency.value = Math.min(ctx.sampleRate*.45,hz*4);
  const env = ctx.createGain();
  filter.connect(env).connect(output);
  env.gain.setValueAtTime(0,start);
  env.gain.linearRampToValueAtTime(.18,start+Math.min(.04,duration/3));
  env.gain.setTargetAtTime(.0001,end-Math.min(.08,duration/2),Math.min(.02,duration/8));
  const nodes:AudioNode[] = [filter,env];
  const sources:AudioScheduledSourceNode[] = [];
  const vib = ctx.createOscillator(), depth = ctx.createGain();
  if (duration >= .3) {
    vib.frequency.value = 5; depth.gain.value = 4;
    vib.connect(depth); vib.start(start+.15); sources.push(vib);
  }
  nodes.push(vib,depth);
  for (const [i,level] of [1,.2,.07].entries()) {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.frequency.value = hz*(i+1); gain.gain.value = level;
    if (duration >= .3) depth.connect(osc.detune);
    osc.connect(gain).connect(filter); osc.start(start);
    nodes.push(osc,gain); sources.push(osc);
  }
  const noise = ctx.createBufferSource(), band = ctx.createBiquadFilter(), breath = ctx.createGain();
  noise.buffer = ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.025),ctx.sampleRate);
  const data = noise.buffer.getChannelData(0);
  for (let i=0;i<data.length;i++) data[i]=(Math.random()*2-1)*(1-i/data.length);
  band.type="bandpass"; band.frequency.value=1800; breath.gain.value=.035;
  noise.connect(band).connect(breath).connect(env); noise.start(start);
  sources.push(noise); nodes.push(noise,band,breath);
  let remaining = sources.length;
  for (const source of sources) {
    source.onended = ()=>{ if (--remaining === 0) nodes.forEach(node=>node.disconnect()); };
    source.stop(end);
  }
  return {start,end, cancel(release:boolean) {
    const now=ctx.currentTime;
    env.gain.cancelScheduledValues(now);
    env.gain.setTargetAtTime(0,now,.003);
    for (const source of sources) source.stop(now+(release ? .012 : 0));
  }};
}

export function createPlayer({audioContext,rafProvider}:{
  audioContext:()=>AudioContext;
  rafProvider?: {request:(cb:FrameRequestCallback)=>number; cancel:(id:number)=>void};
}) {
  const raf=rafProvider ?? {request:(cb:FrameRequestCallback)=>requestAnimationFrame(cb),cancel:(id:number)=>cancelAnimationFrame(id)};
  let ctx:AudioContext|undefined, master:GainNode|undefined;
  let schedule:Schedule={events:[],totalSec:0,skipped:[]};
  let state:PlayerState="idle", group:number|null=null, selected:number|null=null;
  let origin=0, cursor=0, volume=.7, loop=false, generation=0, disposed=false;
  let timer:ReturnType<typeof setInterval>|undefined, frame=0;
  let voices:ReturnType<typeof voice>[]=[];
  let onIndex:(index:number|null)=>void = ()=>{};
  let onState:(state:PlayerState)=>void = ()=>{};
  function index(i:number|null) {if(i!==group){group=i;onIndex(i);}}
  function status(s:PlayerState){if(s!==state){state=s;onState(s);}}
  function silence(release=false){
    generation++; clearInterval(timer); raf.cancel(frame);
    voices.forEach(v=>v.cancel(release)); voices=[];
  }
  function elapsed(){
    if(state==="finished") return schedule.totalSec;
    if(state!=="playing" || !ctx) return schedule.events[selected ?? -1]?.startSec ?? 0;
    return Math.max(0,Math.min(schedule.totalSec,ctx.currentTime-origin-(ctx.outputLatency||0)));
  }
  function fill(){
    if(!ctx || !master) return;
    const now=ctx.currentTime;
    voices=voices.filter(v=>v.end>now);
    while(cursor<schedule.events.length){
      const e=schedule.events[cursor], start=origin+e.startSec;
      if(start>now+1.5) break;
      cursor++;
      if(start+e.durSec<=now) continue;
      const at=Math.max(start,now);
      const capacity=8-voices.filter(v=>v.end>at).length;
      for(const p of e.pitches.slice(0,Math.max(0,capacity))) voices.push(voice(ctx,master,p,at,start+e.durSec-at));
    }
  }
  function tick(){
    const t=elapsed();
    if(t>=schedule.totalSec){
      silence();
      if(loop){begin(0);return;}
      selected=null;index(null);status("finished");return;
    }
    index(currentGroupAt(schedule,t));frame=raf.request(tick);
  }
  function begin(i:number|null){
    cursor=i ?? 0; selected=i;
    origin=ctx!.currentTime-(schedule.events[cursor] && i!==null ? schedule.events[cursor].startSec : 0);
    status("playing");fill();timer=setInterval(fill,100);tick();
  }
  function stop(){silence();selected=null;index(null);status("idle");}
  return {
    load(s:Schedule){stop();schedule=s;},
    async play(i?:number){
      if(disposed || !schedule.events.length) return;
      if(schedule.totalSec<=0){stop();status("finished");return;}
      silence(); const token=generation;
      if(!ctx){ctx=audioContext();master=ctx.createGain();master.gain.value=volume;
        master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);}
      if(ctx.state!=="running") await ctx.resume();
      if(token===generation) begin(i ?? selected);
    },
    pause(){if(state==="playing"){selected=currentGroupAt(schedule,elapsed()) ?? 0;silence(true);index(selected);status("paused");}},
    stop,elapsed,
    seek(i:number){if(!schedule.events[i])return;const playing=state==="playing";silence();selected=i;
      if(playing)begin(i);else {index(i);status("paused");}},
    setVolume(v:number){volume=Math.max(0,Math.min(1,v));if(master)master.gain.value=volume;},
    setLoop(v:boolean){loop=v;},
    onGroupChange(cb:typeof onIndex){onIndex=cb;},onStateChange(cb:typeof onState){onState=cb;},
    dispose(){if(disposed)return;stop();disposed=true;if(ctx)void ctx.close();}
  };
}
