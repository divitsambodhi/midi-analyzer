import { writeVarInt } from "./index";

export type SmfTrackEvent =
  | { kind: "noteOn"; delta: number; channel: number; note: number; velocity: number; running?: boolean }
  | { kind: "noteOff"; delta: number; channel: number; note: number; velocity?: number; running?: boolean }
  | { kind: "tempo"; delta: number; microsecondsPerQuarter: number }
  | { kind: "timeSig"; delta: number; numerator: number; denominatorPow: number; clocksPerClick?: number; thirtySeconds?: number }
  | { kind: "keySig"; delta: number; sharpsFlats: number; minor: boolean }
  | { kind: "trackName"; delta: number; name: string }
  | { kind: "endOfTrack"; delta?: number };

export interface SmfBuildOptions {
  format?: 0 | 1 | 2;
  division?:
    | { kind: "ppq"; ppq: number }
    | { kind: "smpte"; fps: 24 | 25 | 29 | 30; ticksPerFrame: number };
  tracks: SmfTrackEvent[][];
}

function pushU16(out: number[], v: number) {
  out.push((v >>> 8) & 0xff, v & 0xff);
}

function pushU32(out: number[], v: number) {
  out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
}

function pushChunk(out: number[], id: string, body: number[]) {
  for (let i = 0; i < 4; i++) out.push(id.charCodeAt(i));
  pushU32(out, body.length);
  for (const b of body) out.push(b & 0xff);
}

export function buildSmfBytes(opts: SmfBuildOptions): Uint8Array {
  const format = opts.format ?? 1;
  const division = opts.division ?? { kind: "ppq", ppq: 96 };
  const headerBody: number[] = [];
  pushU16(headerBody, format);
  pushU16(headerBody, opts.tracks.length);
  if (division.kind === "ppq") {
    pushU16(headerBody, division.ppq & 0x7fff);
  } else {
    const signedFps = (256 - division.fps) & 0xff;
    headerBody.push(signedFps, division.ticksPerFrame & 0xff);
  }

  const out: number[] = [];
  pushChunk(out, "MThd", headerBody);

  for (const track of opts.tracks) {
    const body: number[] = [];
    let lastStatus = 0;
    let hasEot = false;

    for (const ev of track) {
      for (const b of writeVarInt(ev.delta ?? 0)) body.push(b);
      switch (ev.kind) {
        case "noteOn": {
          const status = 0x90 | (ev.channel & 0x0f);
          if (!(ev.running && lastStatus === status)) {
            body.push(status);
            lastStatus = status;
          }
          body.push(ev.note & 0x7f, ev.velocity & 0x7f);
          break;
        }
        case "noteOff": {
          const status = 0x80 | (ev.channel & 0x0f);
          if (!(ev.running && lastStatus === status)) {
            body.push(status);
            lastStatus = status;
          }
          body.push(ev.note & 0x7f, (ev.velocity ?? 0) & 0x7f);
          break;
        }
        case "tempo": {
          lastStatus = 0;
          const us = ev.microsecondsPerQuarter;
          body.push(0xff, 0x51, 0x03, (us >>> 16) & 0xff, (us >>> 8) & 0xff, us & 0xff);
          break;
        }
        case "timeSig": {
          lastStatus = 0;
          body.push(
            0xff,
            0x58,
            0x04,
            ev.numerator & 0xff,
            ev.denominatorPow & 0xff,
            (ev.clocksPerClick ?? 24) & 0xff,
            (ev.thirtySeconds ?? 8) & 0xff,
          );
          break;
        }
        case "keySig": {
          lastStatus = 0;
          body.push(0xff, 0x59, 0x02, ev.sharpsFlats & 0xff, ev.minor ? 1 : 0);
          break;
        }
        case "trackName": {
          lastStatus = 0;
          const bytes = Array.from(new TextEncoder().encode(ev.name));
          body.push(0xff, 0x03, ...writeVarInt(bytes.length), ...bytes);
          break;
        }
        case "endOfTrack": {
          lastStatus = 0;
          hasEot = true;
          body.push(0xff, 0x2f, 0x00);
          break;
        }
      }
    }

    if (!hasEot) {
      body.push(0x00, 0xff, 0x2f, 0x00);
    }
    pushChunk(out, "MTrk", body);
  }

  return new Uint8Array(out);
}
