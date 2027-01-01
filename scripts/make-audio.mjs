// Generates the small built-in music and sound-effect files used by the
// auto-editor. Run with: node scripts/make-audio.mjs
// All sounds are synthesized from scratch (no samples, no copyright).
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";

const SR = 44100;
const OUT = path.join(process.cwd(), "public", "audio");
mkdirSync(OUT, { recursive: true });
const TMP = path.join(os.tmpdir(), "vidpilot-audio");
mkdirSync(TMP, { recursive: true });

function writeWav(file, left, right) {
  const n = left.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i += 1) {
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(left[i] * 32767))), 44 + i * 4);
    buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(right[i] * 32767))), 46 + i * 4);
  }
  return buf;
}

function stereo(seconds) {
  const n = Math.ceil(seconds * SR);
  return { n, l: new Float32Array(n), r: new Float32Array(n) };
}

function addSample(track, index, value, pan = 0.5) {
  if (index < 0 || index >= track.n) return;
  track.l[index] += value * (1 - pan * 0.6);
  track.r[index] += value * (0.4 + pan * 0.6);
}

function addSine(track, start, dur, freqFn, ampFn, pan = 0.5) {
  const startIdx = Math.round(start * SR);
  const len = Math.round(dur * SR);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SR;
    const f = typeof freqFn === "function" ? freqFn(t) : freqFn;
    phase += (2 * Math.PI * f) / SR;
    const a = typeof ampFn === "function" ? ampFn(t, dur) : ampFn;
    addSample(track, startIdx + i, Math.sin(phase) * a, pan);
  }
}

function addSaw(track, start, dur, freqFn, ampFn, pan = 0.5) {
  const startIdx = Math.round(start * SR);
  const len = Math.round(dur * SR);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SR;
    const f = typeof freqFn === "function" ? freqFn(t) : freqFn;
    phase = (phase + f / SR) % 1;
    const saw = 2 * phase - 1;
    const a = typeof ampFn === "function" ? ampFn(t, dur) : ampFn;
    addSample(track, startIdx + i, saw * a, pan);
  }
}

function addSquare(track, start, dur, freqFn, ampFn, pan = 0.5) {
  const startIdx = Math.round(start * SR);
  const len = Math.round(dur * SR);
  let phase = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SR;
    const f = typeof freqFn === "function" ? freqFn(t) : freqFn;
    phase = (phase + f / SR) % 1;
    const sq = phase < 0.5 ? 1 : -1;
    const a = typeof ampFn === "function" ? ampFn(t, dur) : ampFn;
    addSample(track, startIdx + i, sq * a, pan);
  }
}

let noiseState = 123456789;
function noise() {
  noiseState = (noiseState * 1103515245 + 12345) & 0x7fffffff;
  return (noiseState / 0x7fffffff) * 2 - 1;
}

function addNoise(track, start, dur, ampFn, filterFn, pan = 0.5) {
  const startIdx = Math.round(start * SR);
  const len = Math.round(dur * SR);
  let low = 0;
  for (let i = 0; i < len; i += 1) {
    const t = i / SR;
    const raw = noise();
    const a = typeof ampFn === "function" ? ampFn(t, dur) : ampFn;
    const filtered = filterFn ? filterFn(raw, low, t, dur) : raw;
    low = filtered.low ?? low;
    addSample(track, startIdx + i, (filtered.value ?? raw) * a, pan);
  }
}

function kick(track, start, gain = 0.9) {
  addSine(track, start, 0.32, (t) => 120 * Math.exp(-t * 26) + 44, (t) => gain * Math.exp(-t * 14));
}

function snare(track, start, gain = 0.45) {
  addNoise(track, start, 0.16, (t) => gain * Math.exp(-t * 26), null, 0.55);
  addSine(track, start, 0.1, 190, (t) => gain * 0.5 * Math.exp(-t * 34));
}

function hat(track, start, gain = 0.16, dur = 0.045) {
  let prev = 0;
  addNoise(
    track,
    start,
    dur,
    (t) => gain * Math.exp(-t * 70),
    (raw) => {
      const hp = raw - prev * 0.92;
      prev = raw;
      return { value: hp, low: prev };
    },
    0.65,
  );
}

function bass808(track, start, dur, freq, gain = 0.55) {
  addSine(
    track,
    start,
    dur,
    (t) => freq * (1 + 0.35 * Math.exp(-t * 40)),
    (t) => gain * Math.min(1, t * 120) * Math.exp(-t * 2.2),
  );
}

function normalize(track, peak = 0.88) {
  let max = 0;
  for (let i = 0; i < track.n; i += 1) {
    max = Math.max(max, Math.abs(track.l[i]), Math.abs(track.r[i]));
  }
  if (max > 0) {
    const k = peak / max;
    for (let i = 0; i < track.n; i += 1) {
      track.l[i] = Math.tanh(track.l[i] * k * 1.15) / Math.tanh(1.15);
      track.r[i] = Math.tanh(track.r[i] * k * 1.15) / Math.tanh(1.15);
    }
  }
  // short fade in/out so the loop never clicks
  const fade = Math.min(Math.round(0.02 * SR), Math.floor(track.n / 4));
  for (let i = 0; i < fade; i += 1) {
    const k = i / fade;
    track.l[i] *= k;
    track.r[i] *= k;
    track.l[track.n - 1 - i] *= k;
    track.r[track.n - 1 - i] *= k;
  }
}

function makeTrap() {
  const bpm = 140;
  const beat = 60 / bpm;
  const bars = 16;
  const track = stereo(bars * 4 * beat + 0.2);
  const roots = [55, 43.65, 65.41, 49]; // A, F, C, G
  const lead = [440, 523.25, 659.25, 783.99, 659.25, 523.25, 440, 392];
  for (let bar = 0; bar < bars; bar += 1) {
    const barStart = bar * 4 * beat;
    const root = roots[Math.floor(bar / 2) % roots.length];
    // kick: 0, 7, 10 in 16th steps
    [0, 7, 10].forEach((step, i) => {
      const t = barStart + (step * beat) / 4;
      kick(track, t, i === 0 ? 0.95 : 0.8);
      bass808(track, t, i === 0 ? 0.85 : 0.42, root);
    });
    snare(track, barStart + beat, 0.42);
    snare(track, barStart + 3 * beat, 0.42);
    for (let step = 0; step < 16; step += 1) {
      const t = barStart + (step * beat) / 4;
      hat(track, t, step % 2 === 0 ? 0.17 : 0.1);
      if (step % 4 === 3) hat(track, t + beat / 8, 0.07, 0.03);
    }
    // dark pluck melody
    for (let step = 0; step < 8; step += 1) {
      const t = barStart + (step * beat) / 2;
      const note = lead[(bar * 3 + step) % lead.length];
      addSquare(track, t, 0.16, note, (tt) => 0.075 * Math.exp(-tt * 16), 0.3);
      addSine(track, t, 0.2, note / 2, (tt) => 0.08 * Math.exp(-tt * 11), 0.7);
    }
  }
  normalize(track);
  return track;
}

function makeEpic() {
  const bpm = 112;
  const beat = 60 / bpm;
  const bars = 16;
  const track = stereo(bars * 4 * beat + 0.3);
  const roots = [55, 49, 65.41, 43.65]; // A, G, C, F
  const chordRatios = [1, 1.2, 1.5, 1.8];
  for (let bar = 0; bar < bars; bar += 1) {
    const barStart = bar * 4 * beat;
    const root = roots[Math.floor(bar / 2) % roots.length];
    const intensity = bar < 4 ? 0.55 : bar < 12 ? 0.8 : 1;
    for (let b = 0; b < 4; b += 1) {
      const t = barStart + b * beat;
      kick(track, t, b % 2 === 0 ? 0.75 * intensity : 0.5 * intensity);
      if (b === 1 || b === 3) snare(track, t, 0.34 * intensity);
      for (let half = 0; half < 2; half += 1) {
        bass808(track, t + (half * beat) / 2, 0.24, root, 0.22 * intensity);
      }
      for (let s = 0; s < 4; s += 1) {
        hat(track, t + (s * beat) / 4, 0.08 * intensity, 0.035);
      }
    }
    // pad chord
    chordRatios.slice(0, 3).forEach((ratio, idx) => {
      addSaw(
        track,
        barStart,
        4 * beat,
        root * ratio * 4,
        (t, d) => 0.035 * intensity * Math.min(1, t * 3) * Math.min(1, (d - t) * 2.5),
        0.25 + idx * 0.25,
      );
    });
    // heroic arpeggio
    const pattern = [4, 6, 8, 6, 5, 7, 9, 7];
    for (let step = 0; step < 8; step += 1) {
      const t = barStart + (step * beat) / 2;
      const note = root * pattern[step];
      addSine(track, t, 0.3, note, (tt) => 0.11 * intensity * Math.exp(-tt * 9), step % 2 === 0 ? 0.35 : 0.65);
      addSquare(track, t, 0.12, note, (tt) => 0.035 * intensity * Math.exp(-tt * 20), 0.5);
    }
  }
  normalize(track);
  return track;
}

function makeWhoosh() {
  const track = stereo(1.1);
  let lp = 0;
  addNoise(
    track,
    0,
    1.1,
    (t, d) => 0.9 * Math.pow(Math.sin(Math.PI * Math.min(1, t / d)), 1.4),
    (raw, low, t, d) => {
      const sweep = 400 + 6000 * Math.pow(t / d, 2);
      const k = Math.min(0.95, sweep / SR * 6.28);
      lp = low + k * (raw - low);
      return { value: lp - raw * 0.35, low: lp };
    },
    0.5,
  );
  normalize(track, 0.8);
  return track;
}

function makeImpact() {
  const track = stereo(1.6);
  addSine(track, 0, 1.5, (t) => 95 * Math.exp(-t * 5) + 38, (t) => 0.95 * Math.exp(-t * 3.4));
  addNoise(track, 0, 0.25, (t) => 0.45 * Math.exp(-t * 16), null, 0.5);
  addSine(track, 0, 0.25, 150, (t) => 0.35 * Math.exp(-t * 18));
  normalize(track, 0.85);
  return track;
}

function makePop() {
  const track = stereo(0.45);
  addSine(track, 0, 0.25, (t) => 760 + 500 * Math.exp(-t * 40), (t) => 0.8 * Math.exp(-t * 16));
  addNoise(track, 0, 0.03, (t) => 0.4 * Math.exp(-t * 120), null, 0.5);
  normalize(track, 0.75);
  return track;
}

function makeRiser() {
  const track = stereo(2.6);
  let hp = 0;
  addNoise(
    track,
    0,
    2.6,
    (t, d) => 0.7 * Math.pow(t / d, 2.2),
    (raw, low) => {
      hp = 0.7 * (hp + raw - low);
      return { value: hp, low: raw };
    },
    0.5,
  );
  addSine(track, 0, 2.6, (t) => 220 * Math.pow(4, t / 2.6), (t) => 0.28 * Math.pow(t / 2.6, 1.8));
  normalize(track, 0.8);
  return track;
}

function emit(name, track) {
  const wavPath = path.join(TMP, `${name}.wav`);
  writeFileSync(wavPath, writeWav(name, track.l, track.r));
  const mp3Path = path.join(OUT, `${name}.mp3`);
  execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", wavPath, "-codec:a", "libmp3lame", "-b:a", "160k", mp3Path]);
  rmSync(wavPath, { force: true });
  console.log(`wrote ${mp3Path} (${track.n / SR >= 10 ? (track.n / SR).toFixed(1) + "s" : "sfx"})`);
}

emit("music-trap", makeTrap());
emit("music-epic", makeEpic());
emit("sfx-whoosh", makeWhoosh());
emit("sfx-impact", makeImpact());
emit("sfx-pop", makePop());
emit("sfx-riser", makeRiser());
