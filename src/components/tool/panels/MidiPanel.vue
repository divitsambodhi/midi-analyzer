<script setup lang="ts">
import FlutePlayer from "../FlutePlayer.vue";
import PlayableNotes from "../PlayableNotes.vue";
import { watch, nextTick, computed, onMounted, onUnmounted, ref, shallowRef } from "vue";
import { CircleAlert, FileMusic, Music4, Radio, Trash2, X } from "@lucide/vue";
import type { ToolMeta } from "@/tools/types";
import { ToolError } from "@/tools/types";
import { formatBytes } from "@/lib/format";
import { useStickToBottom } from "@/lib/stick-to-bottom";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import type { SegmentedOption } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import CopyButton from "@/components/tool/CopyButton.vue";
import ErrorBanner from "@/components/tool/ErrorBanner.vue";
import FileDrop from "@/components/tool/FileDrop.vue";
import {
  applyControlMeter,
  controllerName,
  decodeLiveMessage,
  durationSeconds,
  formatDivision,
  formatDuration,
  middleCOctave,
  noteCount,
  noteName,
  parseMidi,
  sortedControlMeters,
  tempoMap,
  type ControlMeter,
  type LiveMessage,
  type MidiEvent,
  type MidiFile,
} from "@/tools/midi-inspector/index";
import {
  buildInspectorViewModel,
  defaultSimplifyControls,
  MAJOR_KEY_NAMES,
  MINOR_KEY_NAMES,
  resetForTrackChange,
  summarizeTracks,
  type NoteLayout,
} from "@/tools/midi-inspector/view-model";

/**
 * Bespoke panel for the MIDI inspector. Two surfaces on the same pure core:
 *
 *  - FILE: reads a dropped .mid with `parseMidi` and renders the header, the
 *    per-track event list, the note count and the duration. This half works in
 *    every browser.
 *  - LIVE: reads connected input devices with the Web MIDI API and hands every
 *    incoming `MIDIMessageEvent.data` to `decodeLiveMessage`, so the status,
 *    channel and note decoding is never reimplemented here (rule 27). Optional
 *    playback synthesises each note with Web Audio.
 *
 * Web MIDI is capability-detected, not sniffed: when the browser does not expose
 * it the monitor shows an honest note and the file inspector stays fully usable.
 * Nothing is persisted; the log lives in memory and the tab forgets it on close.
 */
defineProps<{ meta: ToolMeta }>();

/* ---------------------------------------------------------------- */
/* narrow Web MIDI shapes (not in every lib.dom)                     */
/* ---------------------------------------------------------------- */

interface MidiMessageEventLike extends Event {
  data: Uint8Array;
}
interface MidiPortLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  state: string;
  onmidimessage: ((event: MidiMessageEventLike) => void) | null;
}
interface MidiAccessLike {
  inputs: Map<string, MidiPortLike>;
  onstatechange: ((event: Event) => void) | null;
}
interface MidiNavigator {
  requestMIDIAccess?: (options?: { sysex?: boolean }) => Promise<MidiAccessLike>;
}

// Starts false so the server render and the first client render agree (no
// hydration mismatch); the real capability is read after mount, client only.
const midiSupported = ref(false);
onMounted(() => {
  midiSupported.value = typeof navigator !== "undefined" && "requestMIDIAccess" in navigator;
});

/* ---------------------------------------------------------------- */
/* mode                                                              */
/* ---------------------------------------------------------------- */

const mode = ref<"file" | "live">("file");

const MODE_OPTIONS: SegmentedOption[] = [
  { value: "file", label: "MIDI file" },
  { value: "live", label: "Live monitor" },
];

/* ================================================================ */
/* FILE mode                                                        */
/* ================================================================ */

const fileName = ref("");
const fileSize = ref(0);
const file = shallowRef<MidiFile | null>(null);
const fileError = ref<{ message: string; fix?: string } | null>(null);
const middleC = ref("4");
const selectedTrack = ref(0);

/* MIDI Inspector+ (Simple Notes, Key, Simplify) ----------------- */

const showSimpleNotes = ref(false);
const showOctave = ref(true);
const noteLayout = ref<NoteLayout>("multiline");
const manualSourceKey = ref<string | null>(null);
const simplifyMode = ref(defaultSimplifyControls().mode);
const octaveSteps = ref(0);

const flute = ref<InstanceType<typeof FlutePlayer>>();
const playSource = ref<"simplified"|"originalNotes">("simplified");
const playingGroup = ref<number|null>(null);
const fileVersion = ref(0);
watch(file,()=>{fileVersion.value++;playingGroup.value=null;},{flush:"sync"});
watch([selectedTrack,manualSourceKey,simplifyMode,octaveSteps],()=>flute.value?.stop(),{flush:"sync"});
async function playNote(source:typeof playSource.value,index:number){
  playSource.value=source;
  await nextTick();
  await flute.value?.play(index);
}
function applyControlDefaults() {
  flute.value?.stop();
  const defaults = defaultSimplifyControls();
  manualSourceKey.value = defaults.manualSourceKey;
  simplifyMode.value = defaults.mode;
  octaveSteps.value = defaults.octaveSteps;
}

function selectTrack(index: number) {
  const next = resetForTrackChange(index);
  selectedTrack.value = next.selectedTrack;
  manualSourceKey.value = next.manualSourceKey;
  simplifyMode.value = next.mode;
  octaveSteps.value = next.octaveSteps;
}


/** How many event rows to render before the list is cut off, to keep it snappy. */
const MAX_EVENT_ROWS = 800;

function toToolError(e: unknown): { message: string; fix?: string } {
  return e instanceof ToolError
    ? { message: e.message, fix: e.fix }
    : { message: e instanceof Error ? e.message : String(e) };
}

async function readFile(picked: File) {
  try {
    const buffer = await picked.arrayBuffer();
    const parsed = parseMidi(new Uint8Array(buffer));
    file.value = parsed;
    fileName.value = picked.name;
    fileSize.value = picked.size;
    fileError.value = null;
    const firstNonEmpty = parsed.tracks.findIndex((t) => t.events.length > 0);
    selectTrack(firstNonEmpty >= 0 ? firstNonEmpty : 0);
  } catch (e) {
    file.value = null;
    fileName.value = "";
    fileSize.value = 0;
    fileError.value = toToolError(e);
  }
}

function onFiles(files: File[]) {
  const picked = files[0];
  if (picked) void readFile(picked);
}

function clearFile() {
  file.value = null;
  fileName.value = "";
  fileSize.value = 0;
  fileError.value = null;
}

/* derived summary ------------------------------------------------- */

const octave = computed(() => middleCOctave({ middleC: middleC.value }));

const FORMAT_LABELS: Record<number, string> = {
  0: "single track",
  1: "multi track, one timeline",
  2: "multi track, independent patterns",
};

const summary = computed(() => {
  const f = file.value;
  if (!f) return null;
  const firstTempo = tempoMap(f)[0];
  let timeSig = "";
  let keySig = "";
  for (const track of f.tracks) {
    for (const event of track.events) {
      if (!timeSig && event.kind === "timeSignature") {
        timeSig = `${event.numerator}/${event.denominator}`;
      }
      if (!keySig && event.kind === "keySignature") keySig = event.key;
    }
  }
  return {
    format: `${f.header.format}`,
    formatLabel: FORMAT_LABELS[f.header.format] ?? "unknown",
    trackCount: f.tracks.length,
    declared: f.header.trackCount,
    division: formatDivision(f.header.division),
    notes: noteCount(f),
    duration: formatDuration(durationSeconds(f)),
    tempo: firstTempo ? `${Math.round(firstTempo.bpm)} BPM` : "not set",
    tempoDetail: firstTempo
      ? `${firstTempo.microsecondsPerQuarter} usec/quarter`
      : "defaults to 120 BPM",
    timeSig: timeSig || "-",
    keySig: keySig || "-",
    isFormat2: f.header.format === 2,
  };
});

const tracks = computed(() => file.value?.tracks ?? []);
const activeTrack = computed(() => tracks.value[selectedTrack.value] ?? null);
const trackSummaries = computed(() => (file.value ? summarizeTracks(file.value) : []));
const playTempos = computed(()=>file.value ? tempoMap(file.value.header.format===2
  ? {...file.value, tracks:[file.value.tracks[selectedTrack.value]]} : file.value) : []);
const viewModel = computed(() => {
  if (!file.value) return null;
  return buildInspectorViewModel({
    parsed: file.value,
    selectedTrack: selectedTrack.value,
    middleC: octave.value,
    showOctave: showOctave.value,
    layout: noteLayout.value,
    manualSourceKey: manualSourceKey.value,
    mode: simplifyMode.value,
    octaveSteps: octaveSteps.value,
  });
});


function formatOctaveShiftLabel(steps: number): string {
  if (steps === 0) return "0 octaves";
  const sign = steps > 0 ? "+" : "";
  return `${sign}${steps} ${Math.abs(steps) === 1 ? "octave" : "octaves"}`;
}

const changedGroupIndices = computed<ReadonlySet<number>>(() => {
  const vm = viewModel.value;
  if (!vm || vm.simplified.changes.length === 0) return new Set<number>();
  const changedFlat = new Set(vm.simplified.changes.map((c) => c.index));
  const groups = new Set<number>();
  let flatIdx = 0;
  for (let g = 0; g < vm.groups.length; g++) {
    const len = vm.groups[g].length;
    for (let k = 0; k < len; k++) {
      if (changedFlat.has(flatIdx++)) groups.add(g);
    }
  }
  return groups;
});

const resultSummaryAnnouncement = computed(() => {
  const vm = viewModel.value;
  if (!vm) return "";
  if (!vm.status.hasNotes) {
    return vm.status.isDrumOnly
      ? `Track ${selectedTrack.value + 1}: drums only, no melodic notes.`
      : `Track ${selectedTrack.value + 1}: zero melodic notes.`;
  }
  const keyText = vm.detectedKey ? `${vm.detectedKey.key} (${vm.detectedKey.source})` : "Unknown key";
  return `Track ${selectedTrack.value + 1}: ${vm.originalNotes.pitches.length} groups, ${keyText}, ${vm.simplified.changedCount} of ${vm.simplified.total} notes changed.`;
});

/** Turn a decoded event into one readable line. Presentation only; decoding is in logic. */
function eventLine(event: MidiEvent): string {
  const ch = "channel" in event ? ` ch ${event.channel + 1}` : "";
  switch (event.kind) {
    case "noteOn":
      return `note on   ${noteName(event.note, octave.value)}  vel ${event.velocity}${ch}`;
    case "noteOff":
      return `note off  ${noteName(event.note, octave.value)}${ch}`;
    case "polyAftertouch":
      return `aftertouch ${noteName(event.note, octave.value)} ${event.pressure}${ch}`;
    case "controlChange":
      return `cc        ${controllerName(event.controller)} = ${event.value}${ch}`;
    case "programChange":
      return `program   ${event.program}${ch}`;
    case "channelAftertouch":
      return `pressure  ${event.pressure}${ch}`;
    case "pitchBend":
      return `pitchbend ${event.value}${ch}`;
    case "tempo":
      return `tempo     ${Math.round(event.bpm)} BPM`;
    case "timeSignature":
      return `timesig   ${event.numerator}/${event.denominator}`;
    case "keySignature":
      return `keysig    ${event.key}`;
    case "text":
      return `${event.label.toLowerCase()}: ${event.text}`;
    case "sequenceNumber":
      return `sequence  ${event.number}`;
    case "channelPrefix":
      return `channel prefix ${event.channel + 1}`;
    case "portPrefix":
      return `port prefix ${event.port}`;
    case "sysex":
      return `sysex     ${event.byteLength} bytes`;
    case "endOfTrack":
      return `end of track`;
    default:
      return `meta ${event.metaType} (${event.byteLength} bytes)`;
  }
}

interface EventRow {
  key: number;
  tick: number;
  text: string;
}

const eventRows = computed<EventRow[]>(() => {
  const track = activeTrack.value;
  if (!track) return [];
  return track.events.slice(0, MAX_EVENT_ROWS).map((event, i) => ({
    key: i,
    tick: event.tick,
    text: eventLine(event),
  }));
});

const hiddenEventCount = computed(() => {
  const track = activeTrack.value;
  if (!track) return 0;
  return Math.max(0, track.events.length - MAX_EVENT_ROWS);
});

/** The whole selected track as copyable text. */
const eventListText = computed(() => {
  const track = activeTrack.value;
  if (!track) return "";
  return track.events.map((event) => `t${event.tick}\t${eventLine(event)}`).join("\n");
});

/* ================================================================ */
/* LIVE mode                                                        */
/* ================================================================ */

interface DeviceInfo {
  id: string;
  name: string;
}

const access = shallowRef<MidiAccessLike | null>(null);
const liveError = ref<string | null>(null);
const requesting = ref(false);
const devices = ref<DeviceInfo[]>([]);
const playback = ref(false);

const MAX_LOG = 4000;
const MAX_RENDER = 600;

interface LogRow {
  key: number;
  time: string;
  device: string;
  text: string;
  kind: "note" | "other";
}

// Plain array, not reactive: a busy controller sends faster than the screen
// refreshes, so rows go straight into memory and one rAF per frame redraws.
const logStore: LogRow[] = [];
const revision = ref(0);
let rowKey = 0;
let frame: number | null = null;

function scheduleRender() {
  if (frame !== null) return;
  frame = requestAnimationFrame(() => {
    frame = null;
    revision.value++;
  });
}

const visibleRows = computed<LogRow[]>(() => {
  void revision.value;
  return logStore.slice(-MAX_RENDER);
});
const hiddenLogCount = computed(() => {
  void revision.value;
  return Math.max(0, logStore.length - MAX_RENDER);
});
const logEmpty = computed(() => visibleRows.value.length === 0);

// The monitor stays pinned to the newest message unless the reader scrolls up.
const { el: liveLogEl, onScroll: onLiveLogScroll } = useStickToBottom(revision);

// One live meter per continuous control, so a knob that moved twenty seconds
// ago still shows where it was left. Like the log, this is a plain Map rather
// than reactive state: the rAF revision above is what redraws it.
const meterStore = new Map<string, ControlMeter>();

const meters = computed<ControlMeter[]>(() => {
  void revision.value;
  return sortedControlMeters(meterStore.values());
});

/** The full story of one meter, for the tooltip and the screen reader label. */
function meterTitle(meter: ControlMeter): string {
  const parts = [meter.label];
  if (meter.detail) parts.push(meter.detail);
  parts.push(`channel ${meter.channel}`);
  parts.push(`${meter.count} ${meter.count === 1 ? "message" : "messages"}`);
  return parts.join(", ");
}

/** Where the bar starts and how wide it is, as percentages of the track. */
function barStyle(meter: ControlMeter): { left: string; width: string } {
  const from = Math.min(meter.origin, meter.level);
  const to = Math.max(meter.origin, meter.level);
  return {
    left: `${from * 100}%`,
    // A control sitting exactly on its origin would otherwise vanish, so leave
    // a sliver behind to show the meter is live and reading zero.
    width: `${Math.max(to - from, 0.015) * 100}%`,
  };
}

function clock(): string {
  const now = new Date();
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${pad(now.getMilliseconds(), 3)}`;
}

function liveLine(message: LiveMessage): { text: string; kind: LogRow["kind"] } {
  const ch = "channel" in message ? ` ch ${message.channel + 1}` : "";
  switch (message.kind) {
    case "noteOn":
      return {
        text: `note on   ${noteName(message.note)}  vel ${message.velocity}${ch}`,
        kind: "note",
      };
    case "noteOff":
      return { text: `note off  ${noteName(message.note)}${ch}`, kind: "note" };
    case "polyAftertouch":
      return {
        text: `aftertouch ${noteName(message.note)} ${message.pressure}${ch}`,
        kind: "other",
      };
    case "controlChange":
      return {
        text: `cc        ${controllerName(message.controller)} = ${message.value}${ch}`,
        kind: "other",
      };
    case "programChange":
      return { text: `program   ${message.program}${ch}`, kind: "other" };
    case "channelAftertouch":
      return { text: `pressure  ${message.pressure}${ch}`, kind: "other" };
    case "pitchBend":
      return { text: `pitchbend ${message.value}${ch}`, kind: "other" };
    case "sysex":
      return { text: `sysex     ${message.byteLength} bytes`, kind: "other" };
    case "songPosition":
      return { text: `song position ${message.position}`, kind: "other" };
    case "songSelect":
      return { text: `song select ${message.song}`, kind: "other" };
    case "clock":
      return { text: `clock`, kind: "other" };
    case "start":
      return { text: `start`, kind: "other" };
    case "continue":
      return { text: `continue`, kind: "other" };
    case "stop":
      return { text: `stop`, kind: "other" };
    case "activeSensing":
      return { text: `active sensing`, kind: "other" };
    case "systemReset":
      return { text: `system reset`, kind: "other" };
    case "tuneRequest":
      return { text: `tune request`, kind: "other" };
    default:
      return { text: `unknown status ${message.status}`, kind: "other" };
  }
}

/** Clock and active-sensing arrive dozens of times a second; hide them by default. */
const showClock = ref(false);

function handleMessage(deviceName: string, event: MidiMessageEventLike) {
  const data = event.data instanceof Uint8Array ? event.data : Uint8Array.from(event.data ?? []);
  const message = decodeLiveMessage(data);
  if (!showClock.value && (message.kind === "clock" || message.kind === "activeSensing")) return;

  applyControlMeter(meterStore, message);

  const line = liveLine(message);
  rowKey += 1;
  logStore.push({
    key: rowKey,
    time: clock(),
    device: deviceName,
    text: line.text,
    kind: line.kind,
  });
  if (logStore.length > MAX_LOG) logStore.splice(0, logStore.length - MAX_LOG);
  scheduleRender();

  if (playback.value && message.kind === "noteOn")
    startTone(message.channel, message.note, message.velocity);
  if (playback.value && message.kind === "noteOff") stopTone(message.channel, message.note);
}

function refreshDevices() {
  const current = access.value;
  if (!current) return;
  const list: DeviceInfo[] = [];
  for (const input of current.inputs.values()) {
    list.push({ id: input.id, name: input.name || input.manufacturer || "MIDI input" });
    input.onmidimessage = (event) => handleMessage(input.name || "MIDI input", event);
  }
  devices.value = list;
}

async function grantAccess() {
  const nav = navigator as unknown as MidiNavigator;
  if (!nav.requestMIDIAccess) return;
  requesting.value = true;
  liveError.value = null;
  try {
    const granted = await nav.requestMIDIAccess({ sysex: false });
    access.value = granted;
    granted.onstatechange = () => refreshDevices();
    refreshDevices();
  } catch (e) {
    liveError.value =
      e instanceof Error && e.name === "SecurityError"
        ? "MIDI access was denied. Allow it in the browser prompt, or check the site permissions and try again."
        : `Could not start Web MIDI: ${e instanceof Error ? e.message : String(e)}.`;
  } finally {
    requesting.value = false;
  }
}

function clearLog() {
  logStore.length = 0;
  meterStore.clear();
  revision.value++;
}

/** The live log as copyable text, newest last. */
const logText = computed(() => {
  void revision.value;
  return logStore.map((row) => `${row.time}\t${row.device}\t${row.text}`).join("\n");
});

/* Web Audio playback --------------------------------------------- */

let audioCtx: AudioContext | null = null;
const activeTones = new Map<string, { osc: OscillatorNode; gain: GainNode }>();

function toneKey(channel: number, note: number): string {
  return `${channel}:${note}`;
}

function startTone(channel: number, note: number, velocity: number) {
  if (!audioCtx) return;
  stopTone(channel, note);
  const freq = 440 * 2 ** ((note - 69) / 12);
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = "triangle";
  osc.frequency.value = freq;
  const level = Math.min(0.3, (velocity / 127) * 0.3);
  const now = audioCtx.currentTime;
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), now + 0.01);
  osc.connect(gain).connect(audioCtx.destination);
  osc.start();
  activeTones.set(toneKey(channel, note), { osc, gain });
}

function stopTone(channel: number, note: number) {
  const tone = activeTones.get(toneKey(channel, note));
  if (!tone || !audioCtx) return;
  const now = audioCtx.currentTime;
  try {
    tone.gain.gain.cancelScheduledValues(now);
    tone.gain.gain.setValueAtTime(Math.max(0.0002, tone.gain.gain.value), now);
    tone.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    tone.osc.stop(now + 0.1);
  } catch {
    // An oscillator already stopped throws; nothing to do.
  }
  activeTones.delete(toneKey(channel, note));
}

function stopAllTones() {
  for (const [, tone] of activeTones) {
    try {
      tone.osc.stop();
    } catch {
      // already stopped
    }
  }
  activeTones.clear();
}

async function onTogglePlayback(next: boolean) {
  playback.value = next;
  if (next) {
    // Created inside the user gesture so the autoplay policy does not suspend it.
    audioCtx ??= new AudioContext();
    if (audioCtx.state === "suspended") await audioCtx.resume();
  } else {
    stopAllTones();
  }
}

/* cleanup --------------------------------------------------------- */

onUnmounted(() => {
  if (frame !== null) cancelAnimationFrame(frame);
  const current = access.value;
  if (current) {
    for (const input of current.inputs.values()) input.onmidimessage = null;
    current.onstatechange = null;
  }
  stopAllTones();
  if (audioCtx) void audioCtx.close();
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <!-- mode toggle -->
    <Segmented
      :model-value="mode"
      :options="MODE_OPTIONS"
      label="MIDI inspector mode"
      class="w-fit"
      @update:model-value="(v: string) => (mode = v as 'file' | 'live')"
    >
      <template #default="{ option }">
        <FileMusic v-if="option.value === 'file'" class="size-4" aria-hidden="true" />
        <Radio v-else class="size-4" aria-hidden="true" />
        {{ option.label }}
      </template>
    </Segmented>

    <!-- ============================================================ -->
    <!-- FILE mode                                                    -->
    <!-- ============================================================ -->
    <div
      v-show="mode === 'file'"
      class="flex flex-col gap-4 rounded-[18px] border bg-card p-5 shadow-[var(--sh-sm)] sm:p-6"
    >
      <!-- Input -->
      <div class="flex flex-col gap-2">
        <span class="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
          MIDI file
        </span>
        <FileDrop
          v-if="file"
          compact
          accept=".mid,.midi,audio/midi,audio/x-midi"
          :label="fileName"
          :hint="formatBytes(fileSize)"
          @files="onFiles"
        >
          <template #actions>
            <Button variant="ghost" size="icon-sm" aria-label="Close this file" @click="clearFile">
              <X class="size-3.5" />
            </Button>
          </template>
        </FileDrop>
        <FileDrop
          v-else
          accept=".mid,.midi,audio/midi,audio/x-midi"
          label="Drop a .mid or .midi file here or click to choose"
          hint="The file is parsed in this tab: your files and inputs never leave your device."
          @files="onFiles"
        />
      </div>

      <!-- Error -->
      <ErrorBanner v-if="fileError" :message="fileError.message" :hint="fileError.fix" />

      <!-- Empty helper -->
      <div
        v-if="!file && !fileError"
        class="rounded-[12px] border border-dashed bg-secondary/50 px-4 py-5 text-sm text-muted-foreground"
      >
        <p class="font-medium text-foreground">Ready for a MIDI file</p>
        <p class="mt-1">
          Drop or choose a <code class="font-mono">.mid</code> or <code class="font-mono">.midi</code> file above to inspect tracks, detect key, simplify accidentals to natural flute-friendly notes, and listen back locally.
        </p>
      </div>

      <!-- Summary -->
      <template v-if="file && summary">
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Format</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.format }}
            </div>
            <div class="text-xs text-muted-foreground">
              {{ summary.formatLabel }}
            </div>
          </div>
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Tracks</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.trackCount }}
            </div>
            <div
              v-if="summary.trackCount !== summary.declared"
              class="text-xs text-muted-foreground"
            >
              header says {{ summary.declared }}
            </div>
          </div>
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Notes</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.notes }}
            </div>
          </div>
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Duration</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.duration }}
            </div>
            <div v-if="summary.isFormat2" class="text-xs text-muted-foreground">
              approx (format 2)
            </div>
          </div>
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Tempo</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.tempo }}
            </div>
            <div class="text-xs text-muted-foreground">
              {{ summary.tempoDetail }}
            </div>
          </div>
          <div class="rounded-[10px] bg-secondary px-3 py-2 shadow-[var(--sh-inset)]">
            <div class="text-xs text-muted-foreground">Time / key</div>
            <div class="font-mono text-lg tabular-nums">
              {{ summary.timeSig }}
            </div>
            <div class="text-xs text-muted-foreground">
              {{ summary.keySig }}
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span>{{ summary.division }}</span>
          <span class="flex items-center gap-2">
            <Label for="midi-octave" class="text-xs text-muted-foreground">Middle C</Label>
            <select
              id="midi-octave"
              v-model="middleC"
              class="rounded-[8px] border bg-card px-2 py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="3">C3 = 60</option>
              <option value="4">C4 = 60</option>
              <option value="5">C5 = 60</option>
            </select>
          </span>
        </div>

        <!-- Track selector (vertical flow) -->
        <section aria-label="Track selector" class="flex flex-col gap-2 rounded-[12px] bg-secondary p-3 shadow-[var(--sh-inset)]">
          <h2 class="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
            Tracks
          </h2>
          <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <button
              v-for="track in trackSummaries"
              :key="track.index"
              type="button"
              class="flex min-h-[44px] w-full flex-col gap-0.5 rounded-[8px] border border-transparent px-3 py-2 text-left outline-none hover:bg-card focus-visible:ring-2 focus-visible:ring-ring"
              :class="selectedTrack === track.index ? 'border-primary/40 bg-card shadow-[var(--sh-sm)]' : 'bg-background/50'"
              :aria-current="selectedTrack === track.index ? 'true' : undefined"
              @click="selectTrack(track.index)"
            >
              <span class="truncate font-mono text-xs font-medium">
                #{{ track.index + 1 }} {{ track.name }}
              </span>
              <span
                v-if="track.instrumentName && track.instrumentName !== track.name"
                class="truncate text-[11px] text-muted-foreground"
              >
                {{ track.instrumentName }}
              </span>
              <span class="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                <span>{{ track.noteCount }} {{ track.noteCount === 1 ? "note" : "notes" }}</span>
                <span aria-hidden="true">·</span>
                <span>{{ track.eventCount }} events</span>
                <span
                  v-if="track.isDrumOnly"
                  class="rounded bg-[color:var(--warning-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--warning)]"
                >
                  Drums only
                </span>
                <span
                  v-else-if="track.isEmpty"
                  class="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                >
                  Zero notes
                </span>
              </span>
            </button>
          </div>
        </section>

        <!-- Raw events -->
        <section aria-label="Raw events" class="flex min-w-0 flex-col gap-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-mono text-sm font-semibold">
              #{{ selectedTrack + 1 }} {{ activeTrack?.name || `Track ${selectedTrack + 1}` }} — Raw Events
            </h2>
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                class="inline-flex min-h-[44px] items-center rounded-[8px] border bg-card px-3.5 py-2 text-xs font-medium transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                :aria-expanded="showSimpleNotes"
                @click="showSimpleNotes = !showSimpleNotes"
              >{{ showSimpleNotes ? "Hide Simple Notes" : "Simple Notes" }}</button>
              <CopyButton :text="eventListText" label="Copy events" />
            </div>
          </div>
          <div
            class="max-h-[24rem] overflow-auto rounded-[10px] bg-secondary shadow-[var(--sh-inset)]"
          >
            <table class="w-full border-collapse text-xs">
              <tbody class="divide-y divide-border/60">
                <tr v-for="row in eventRows" :key="row.key" class="align-top hover:bg-card/70">
                  <td class="px-3 py-1.5 text-right font-mono text-muted-foreground tabular-nums">
                    {{ row.tick }}
                  </td>
                  <td class="px-3 py-1.5 font-mono break-words whitespace-pre-wrap">
                    {{ row.text }}
                  </td>
                </tr>
                <tr v-if="eventRows.length === 0">
                  <td colspan="2" class="px-3 py-6 text-center text-sm text-muted-foreground">
                    This track has no events.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="hiddenEventCount > 0" class="text-xs text-muted-foreground">
            Showing the first {{ MAX_EVENT_ROWS }} events. {{ hiddenEventCount }} more are in the
            copied list.
          </p>
        </section>

        <!-- Simple Notes, Key Detection, Simplification, and Player (single vertical flow) -->
        <section
          v-if="showSimpleNotes && viewModel"
          aria-label="Simple notes, key detection, and simplification"
          class="flex flex-col gap-5 rounded-[14px] border bg-secondary/40 p-4"
        >
          <p class="sr-only" aria-live="polite">{{ resultSummaryAnnouncement }}</p>

          <!-- 1. Simple Notes Panel -->
          <div class="flex flex-col gap-3 rounded-[10px] border bg-card p-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h2 class="text-base font-semibold">Simple Notes</h2>
              <div class="flex flex-wrap items-center gap-4 text-xs">
                <label class="inline-flex min-h-[44px] cursor-pointer items-center gap-2">
                  <input
                    v-model="showOctave"
                    type="checkbox"
                    class="size-4 accent-primary"
                  />
                  <span>Show octave numbers</span>
                </label>

                <fieldset class="flex flex-wrap items-center gap-3 rounded-[8px] border bg-secondary/40 px-3 py-1.5">
                  <legend class="px-1 text-[11px] font-medium text-muted-foreground">Note layout</legend>
                  <label class="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5">
                    <input
                      v-model="noteLayout"
                      type="radio"
                      name="note-layout"
                      value="continuous"
                      class="accent-primary"
                    />
                    <span>Continuous</span>
                  </label>
                  <label class="inline-flex min-h-[32px] cursor-pointer items-center gap-1.5">
                    <input
                      v-model="noteLayout"
                      type="radio"
                      name="note-layout"
                      value="multiline"
                      class="accent-primary"
                    />
                    <span>Multiline</span>
                  </label>
                </fieldset>

                <CopyButton
                  :text="viewModel.originalNotes.text"
                  label="Copy Notes"
                  :disabled="!viewModel.originalNotes.text"
                />
              </div>
            </div>

            <PlayableNotes
              v-if="viewModel.originalNotes.text"
              :text="viewModel.originalNotes.text"
              :active="playSource === 'originalNotes' ? playingGroup : null"
              class="max-h-72 select-text overflow-auto rounded-[8px] bg-secondary p-4 shadow-[var(--sh-inset)]"
              @seek="(i) => playNote('originalNotes', i)"
            />
            <p
              v-else
              class="rounded-[8px] bg-secondary px-3 py-3 text-sm text-muted-foreground"
            >
              {{
                viewModel.status.isDrumOnly
                  ? "This track contains only drum channel (channel 10) events."
                  : "This track has no melodic notes."
              }}
            </p>
          </div>

          <!-- 2. Key Panel -->
          <div class="flex flex-col gap-3 rounded-[10px] border bg-card p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold">Key Detection</h2>
              <span
                v-if="viewModel.detectedKey"
                class="rounded-full bg-[color:var(--accent-soft)] px-2.5 py-0.5 text-xs font-medium text-primary"
              >
                {{ viewModel.detectedKey.source }}
              </span>
              <span
                v-else
                class="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground"
              >
                Unknown
              </span>
            </div>

            <div v-if="viewModel.detectedKey" class="flex flex-col gap-1.5 text-sm">
              <div>
                <span class="font-semibold">{{ viewModel.detectedKey.key }}</span>
                <span class="text-muted-foreground">
                  (Relative: {{ viewModel.detectedKey.relativeKey }})
                </span>
              </div>
              <div
                v-if="viewModel.detectedKey.source === 'estimated'"
                class="text-xs text-muted-foreground tabular-nums"
              >
                Confidence: {{ viewModel.detectedKey.confidence.toFixed(2) }}
              </div>
              <p v-if="viewModel.detectedKey.alternatives.length" class="text-xs text-muted-foreground">
                Alternatives:
                {{
                  viewModel.detectedKey.alternatives
                    .slice(0, 3)
                    .map((a) => a.key + " (" + a.score.toFixed(2) + ")")
                    .join(", ")
                }}
              </p>
              <p
                v-if="viewModel.detectedKey.lowConfidence"
                class="rounded-[8px] bg-[color:var(--warning-soft)] px-3 py-2 text-xs text-[color:var(--warning)]"
              >
                Low confidence estimate — verify or override the source key below.
              </p>
              <p
                v-if="viewModel.detectedKey.signatureChanged"
                class="rounded-[8px] bg-[color:var(--warning-soft)] px-3 py-2 text-xs text-[color:var(--warning)]"
              >
                Multiple key signatures found in metadata; using the first one.
              </p>
            </div>
            <p v-else class="text-sm text-muted-foreground">
              Unknown — no melodic notes on this track.
            </p>

            <div class="flex flex-col gap-1.5">
              <label for="manual-source-key" class="text-xs font-medium text-muted-foreground">
                Manual key override (Smart mode only)
              </label>
              <select
                id="manual-source-key"
                :value="manualSourceKey ?? ''"
                class="min-h-[44px] max-w-xs rounded-[8px] border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                @change="
                  (e) => {
                    const val = (e.target as HTMLSelectElement).value;
                    manualSourceKey = val || null;
                  }
                "
              >
                <option value="">Auto (detected)</option>
                <optgroup label="Major">
                  <option v-for="k in MAJOR_KEY_NAMES" :key="k" :value="k">{{ k }}</option>
                </optgroup>
                <optgroup label="Minor">
                  <option v-for="k in MINOR_KEY_NAMES" :key="k" :value="k">{{ k }}</option>
                </optgroup>
              </select>
            </div>
          </div>

          <!-- 3. Simplify to natural notes (+ Octave) Panel -->
          <div class="flex flex-col gap-3 rounded-[10px] border bg-card p-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold">Simplify to natural notes</h2>
              <div class="flex flex-wrap items-center gap-2">
                <CopyButton
                  :text="viewModel.simplified.text"
                  label="Copy Simplified Notes"
                  :disabled="!viewModel.simplified.text"
                />
                <button
                  type="button"
                  class="inline-flex min-h-[44px] items-center rounded-[8px] border bg-background px-3 py-2 text-xs font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  @click="applyControlDefaults"
                >
                  Reset
                </button>
              </div>
            </div>

            <div class="flex flex-wrap items-end gap-4">
              <label class="flex flex-col gap-1 text-xs">
                <span class="font-medium text-muted-foreground">Simplification mode</span>
                <select
                  v-model="simplifyMode"
                  class="min-h-[44px] rounded-[8px] border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="smart">Smart</option>
                  <option value="lower">Lower</option>
                  <option value="higher">Higher</option>
                </select>
              </label>

              <div class="flex flex-wrap items-center gap-2">
                <div class="flex items-center gap-1" role="group" aria-label="Octave shift">
                  <button
                    type="button"
                    :disabled="!viewModel.status.hasNotes"
                    class="inline-flex min-h-[44px] items-center rounded-[8px] border bg-secondary px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    @click="octaveSteps -= 1"
                  >
                    - Octave
                  </button>
                  <button
                    type="button"
                    :disabled="!viewModel.status.hasNotes"
                    class="inline-flex min-h-[44px] items-center rounded-[8px] border bg-secondary px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    @click="octaveSteps = 0"
                  >
                    Default
                  </button>
                  <button
                    type="button"
                    :disabled="!viewModel.status.hasNotes"
                    class="inline-flex min-h-[44px] items-center rounded-[8px] border bg-secondary px-3 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    @click="octaveSteps += 1"
                  >
                    + Octave
                  </button>
                </div>
                <span class="font-mono text-xs text-muted-foreground tabular-nums">
                  {{ formatOctaveShiftLabel(octaveSteps) }}
                </span>
              </div>
            </div>

            <p class="text-xs text-muted-foreground">
              {{
                simplifyMode === "smart"
                  ? "Use the selected key, then nearby notes to choose a natural neighbour."
                  : simplifyMode === "lower"
                    ? "Move accidentals down one semitone."
                    : "Move accidentals up one semitone."
              }}
            </p>

            <div class="flex flex-col gap-2">
              <template v-if="viewModel.simplified.text">
                <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {{ viewModel.simplified.changedCount }} of {{ viewModel.simplified.total }} notes changed
                    (changed notes underlined)
                  </span>
                </div>
                <ul
                  v-if="viewModel.simplified.changeSummary.length"
                  aria-label="Changed notes"
                  class="flex flex-wrap gap-2 text-xs"
                >
                  <li
                    v-for="item in viewModel.simplified.changeSummary"
                    :key="item.label"
                    class="rounded border bg-secondary px-2 py-0.5 font-mono"
                  >
                    * {{ item.label }} (x{{ item.count }})
                  </li>
                </ul>
                <p v-if="viewModel.simplified.merges.length" class="text-xs text-muted-foreground">
                  Duplicate chord notes merged: {{ viewModel.simplified.merges.length }}
                </p>

                <PlayableNotes
                  :text="viewModel.simplified.text"
                  :active="playSource === 'simplified' ? playingGroup : null"
                  :changed-groups="changedGroupIndices"
                  class="max-h-72 select-text overflow-auto rounded-[8px] bg-secondary p-4 shadow-[var(--sh-inset)]"
                  @seek="(i) => playNote('simplified', i)"
                />

                <ul
                  v-if="viewModel.simplified.warnings.length > 0"
                  class="flex flex-col gap-1 rounded-[8px] bg-[color:var(--destructive-soft)] px-3 py-2 text-xs text-[color:var(--destructive)]"
                >
                  <li v-for="(w, wi) in viewModel.simplified.warnings" :key="wi">
                    Range warning at note #{{ w.index + 1 }}: MIDI pitch {{ w.original }}
                    shifted to {{ w.pitch }} (outside 0–127).
                  </li>
                </ul>

                <p
                  v-if="viewModel.status.fluteOutOfRangeCount > 0"
                  class="rounded-[8px] bg-[color:var(--warning-soft)] px-3 py-2 text-xs text-[color:var(--warning)]"
                >
                  Flute range hint: {{ viewModel.status.fluteOutOfRangeCount }}
                  {{
                    viewModel.status.fluteOutOfRangeCount === 1 ? "note is" : "notes are"
                  }}
                  outside standard concert flute range (C4–C7).
                </p>
              </template>
              <p v-else class="text-sm text-muted-foreground">No notes on this track.</p>
            </div>
          </div>

          <!-- 4. Player Bar -->
          <FlutePlayer
            v-if="file"
            ref="flute"
            :key="fileVersion"
            v-model="playSource"
            :model="viewModel"
            :division="file.header.division"
            :tempos="playTempos"
            @group="(i) => (playingGroup = i)"
          />
        </section>
      </template>
    </div>

    <!-- ============================================================ -->
    <!-- LIVE mode                                                    -->
    <!-- ============================================================ -->
    <div
      v-show="mode === 'live'"
      class="flex flex-col gap-4 rounded-[18px] border bg-card p-5 shadow-[var(--sh-sm)] sm:p-6"
    >
      <!-- Unsupported -->
      <div
        v-if="!midiSupported"
        class="flex items-start gap-3 rounded-[10px] bg-secondary px-4 py-3 shadow-[var(--sh-inset)]"
      >
        <CircleAlert class="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div class="text-sm">
          <p class="font-medium">This browser does not expose the Web MIDI API.</p>
          <p class="mt-1 text-muted-foreground">
            The live monitor needs Web MIDI, which Chromium browsers like Chrome and Edge support,
            and Firefox behind a flag. The MIDI file inspector on the other tab works here without
            it.
          </p>
        </div>
      </div>

      <template v-else>
        <div class="flex flex-wrap items-center gap-3">
          <Button v-if="!access" :disabled="requesting" @click="grantAccess">
            <Music4 class="size-4" aria-hidden="true" />
            {{ requesting ? "Waiting for permission…" : "Connect MIDI devices" }}
          </Button>

          <template v-else>
            <span class="text-sm text-muted-foreground">
              {{ devices.length }}
              {{ devices.length === 1 ? "input connected" : "inputs connected" }}
            </span>
            <label class="flex cursor-pointer items-center gap-2 text-sm">
              <Switch :model-value="playback" @update:model-value="onTogglePlayback" />
              Play notes
            </label>
            <label class="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
              <Switch v-model="showClock" />
              Show clock
            </label>
            <CopyButton :text="logText" label="Copy log" />
            <Button variant="outline" size="sm" @click="clearLog">
              <Trash2 class="size-3.5" />
              Clear
            </Button>
          </template>
        </div>

        <ErrorBanner v-if="liveError" :message="liveError" />

        <!-- Device chips -->
        <div v-if="access" class="flex flex-wrap gap-2">
          <span
            v-for="device in devices"
            :key="device.id"
            class="inline-flex items-center gap-2 rounded-full border bg-secondary px-3 py-1 text-xs shadow-[var(--sh-inset)]"
          >
            <Radio class="size-3" />
            {{ device.name }}
          </span>
          <span v-if="devices.length === 0" class="text-sm text-muted-foreground">
            No input devices found. Plug in a MIDI keyboard or interface, and it will appear here.
          </span>
        </div>

        <!-- Live log, with the control meters alongside it -->
        <div v-if="access" class="flex flex-col gap-4 lg:flex-row lg:items-start">
          <div
            ref="liveLogEl"
            class="max-h-[26rem] min-w-0 flex-1 overflow-auto rounded-[10px] bg-secondary p-3 font-mono text-xs shadow-[var(--sh-inset)]"
            @scroll.passive="onLiveLogScroll"
          >
            <p v-if="logEmpty" class="text-muted-foreground">
              Play a note on a connected device to see messages here.
            </p>
            <template v-else>
              <p v-if="hiddenLogCount > 0" class="mb-1 text-muted-foreground">
                {{ hiddenLogCount }} earlier messages scrolled off.
              </p>
              <div
                v-for="row in visibleRows"
                :key="row.key"
                class="flex gap-3 py-0.5"
                :class="row.kind === 'note' ? 'text-foreground' : 'text-muted-foreground'"
              >
                <span class="shrink-0 tabular-nums text-muted-foreground">{{ row.time }}</span>
                <span class="shrink-0 truncate text-muted-foreground max-w-[8rem]">{{
                  row.device
                }}</span>
                <span class="break-words whitespace-pre-wrap">{{ row.text }}</span>
              </div>
            </template>
          </div>

          <!-- Control meters: where every knob, wheel and pedal is sitting now -->
          <div
            class="flex max-h-[26rem] shrink-0 flex-col gap-2 overflow-auto rounded-[10px] bg-secondary p-3 shadow-[var(--sh-inset)] lg:w-[22rem]"
          >
            <div class="flex items-baseline justify-between gap-2">
              <span class="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
                Controls
              </span>
              <span v-if="meters.length" class="font-mono text-xs text-muted-foreground">
                {{ meters.length }}
              </span>
            </div>
            <p v-if="meters.length === 0" class="font-mono text-xs text-muted-foreground">
              Move a knob, wheel or pedal and it gets a meter here.
            </p>
            <!--
              One row per control, level drawn as the row's own fill rather than
              a separate bar underneath. A controller with fifty assignments
              fits on screen that way, where a stacked label-and-bar chip put
              most of them below the fold.
            -->
            <div
              class="grid gap-x-2 gap-y-px [grid-template-columns:repeat(auto-fill,minmax(9rem,1fr))]"
            >
              <div
                v-for="meter in meters"
                :key="meter.id"
                class="relative flex items-center gap-2 overflow-hidden rounded-[4px] bg-card px-1.5 font-mono text-[11px] leading-[1.15rem]"
                :title="meterTitle(meter)"
                role="meter"
                :aria-label="meterTitle(meter)"
                :aria-valuenow="meter.value"
                :aria-valuemin="meter.min"
                :aria-valuemax="meter.max"
              >
                <div
                  class="absolute inset-y-0 bg-primary/35 transition-[left,width] duration-75"
                  :style="barStyle(meter)"
                />
                <span class="relative truncate">{{ meter.label }}</span>
                <span class="relative ml-auto shrink-0 tabular-nums text-muted-foreground">
                  {{ meter.value }}
                </span>
              </div>
            </div>
          </div>
        </div>

        <p class="text-xs text-muted-foreground">
          Messages are decoded and shown here only. Nothing is recorded or uploaded: your files and
          inputs never leave your device.
        </p>
      </template>
    </div>
  </div>
</template>
