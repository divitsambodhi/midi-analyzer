<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref,watch} from "vue";
import {buildSchedule} from "../../utils/playback-schedule";
import {createPlayer,type PlayerState} from "../../utils/flute-synth";
import type {buildInspectorViewModel} from "../../tools/midi-inspector/view-model";
import type {MidiDivision,TempoChange} from "../../tools/midi-inspector";
const props=defineProps<{model:ReturnType<typeof buildInspectorViewModel>;division:MidiDivision;tempos:TempoChange[]}>();
const source=defineModel<"originalNotes"|"simplified">({required:true});
const emit=defineEmits<{group:[number|null]}>();
const rhythm=ref<"even"|"rhythm">("rhythm"), bpm=ref(90),speed=ref(1),volume=ref(.7),loop=ref(false);
const available=ref(false), message=ref(""), elapsed=ref(0),state=ref<PlayerState>("idle");
let active:number|null=null;
const engine=createPlayer({audioContext:()=>new AudioContext(),rafProvider:{
  request:cb=>requestAnimationFrame(t=>{cb(t);elapsed.value=engine.elapsed();}),cancel:id=>{if(id)cancelAnimationFrame(id);}
}});
engine.onGroupChange(i=>{active=i;emit("group",i);});
engine.onStateChange(s=>{state.value=s;elapsed.value=engine.elapsed();});
const schedule=computed(()=>buildSchedule(props.model.groups,props.model[source.value].pitches,{
  division:props.division,tempoMap:props.tempos,mode:rhythm.value,bpm:Math.max(30,Math.min(240,Number(bpm.value)||90)),speed:speed.value}));
watch(schedule,s=>{
  const playing=state.value==="playing",i=active;
  engine.load(s);
  if(playing) void play(i ?? undefined);
},{immediate:true});
async function play(i?:number){
  if(!available.value || !schedule.value.events.length)return;
  try{await engine.play(i);message.value="";}catch{engine.stop();message.value="Audio could not start.";}
}
function stop(){engine.stop();elapsed.value=0;}
watch(source,stop,{flush:"sync"});
watch(volume,v=>engine.setVolume(v));watch(loop,v=>engine.setLoop(v));
onMounted(()=>{available.value=typeof AudioContext!=="undefined";window.addEventListener("pagehide",dispose);});
function dispose(){engine.dispose();}
onUnmounted(()=>{window.removeEventListener("pagehide",dispose);dispose();});
defineExpose({play,stop});
</script>
<template>
<fieldset class="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3 text-sm" :disabled="!available || !schedule.events.length">
  <legend>Flute player</legend>
  <button type="button" :aria-pressed="state==='playing'" @click="state==='playing'?engine.pause():play()">{{ state==='playing'?'Pause':'Play' }}</button>
  <button type="button" @click="stop">Stop</button>
  <fieldset><legend>Play from</legend><label><input type="radio" v-model="source" value="simplified"> Simplified notes </label><label><input type="radio" v-model="source" value="originalNotes"> Simple Notes</label></fieldset>
  <fieldset><legend>Timing</legend><label><input type="radio" v-model="rhythm" value="rhythm"> Original rhythm </label><label><input type="radio" v-model="rhythm" value="even"> Even steps</label></fieldset>
  <label>BPM <input class="w-16" type="number" min="30" max="240" v-model.number="bpm" :disabled="rhythm!=='even'"></label>
  <label>Speed {{ Math.round(speed*100) }}% <input type="range" min=".25" max="1.5" step=".05" v-model.number="speed"></label>
  <label>Volume <input type="range" min="0" max="1" step=".01" v-model.number="volume"></label>
  <label><input type="checkbox" v-model="loop"> Loop</label>
  <span>{{ elapsed.toFixed(1) }} / {{ schedule.totalSec.toFixed(1) }} s</span>
  <span aria-live="polite">{{ !schedule.events.length?'No notes to play.':!available?'Web Audio unavailable.':message || state[0].toUpperCase()+state.slice(1) }}</span>
  <span v-if="schedule.skipped.length">{{ schedule.skipped.length }} out-of-range pitches skipped.</span>
</fieldset>
</template>
