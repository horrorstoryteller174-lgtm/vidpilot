import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildOverlayTexts, pickHighlightTimes, wrapOverlayText } from "./editor";

const execFileRaw = promisify(execFile);

/** Runs a child process with low priority so the web server stays responsive. */
function runExec(
  bin: string,
  args: string[],
  options?: Parameters<typeof execFileRaw>[2],
): Promise<any> {
  const niceValue = (process.env.FFMPEG_NICE ?? "19").trim();
  if (niceValue && niceValue !== "0" && /^-?\d+$/.test(niceValue)) {
    return execFileRaw("nice", ["-n", niceValue, bin, ...args], options);
  }
  return execFileRaw(bin, args, options);
}

function ffmpegBin(): string {
  return process.env.FFMPEG_PATH?.trim() || "ffmpeg";
}

function ffprobeBin(): string {
  if (process.env.FFPROBE_PATH?.trim()) return process.env.FFPROBE_PATH.trim();
  const ffmpeg = ffmpegBin();
  if (ffmpeg.includes("/")) {
    return path.join(path.dirname(ffmpeg), "ffprobe");
  }
  return "ffprobe";
}

let availability: { bin: string; value: Promise<boolean> } | null = null;

export function ffmpegAvailable(): Promise<boolean> {
  const bin = ffmpegBin();
  if (availability?.bin === bin) return availability.value;
  const value = runExec(bin, ["-version"], { timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  availability = { bin, value };
  return value;
}

async function runFfmpeg(
  args: string[],
  timeout = 8 * 60 * 1000,
  env?: NodeJS.ProcessEnv,
): Promise<void> {
  try {
    await runExec(ffmpegBin(), args, {
      timeout,
      maxBuffer: 8 * 1024 * 1024,
      ...(env ? { env } : {}),
    });
  } catch (error) {
    const err = error as { stderr?: string; message?: string };
    if (process.env.FFMPEG_DEBUG) {
      console.error("[ffmpeg debug]", err.stderr || err.message);
    }
    const detail = (err.stderr || err.message || "unknown error")
      .split("\n")
      .filter((line) => line.trim())
      .slice(-3)
      .join(" ");
    throw new Error(`FFmpeg failed: ${detail.slice(0, 400)}`);
  }
}

async function fileHasContent(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    return info.size > 2_000;
  } catch {
    return false;
  }
}

async function probe(pathOrUrl: string, entries: string): Promise<string> {
  const { stdout } = await runExec(
    ffprobeBin(),
    ["-v", "error", "-show_entries", entries, "-of", "default=nw=1:nk=1", pathOrUrl],
    { timeout: 30_000 },
  );
  return stdout.trim();
}

/**
 * Joins generated clips into one MP4. It first tries a stream copy, then falls
 * back to a consistent H.264 re-encode if the codecs do not line up.
 */
export async function concatVideos(
  clipPaths: string[],
  outputPath: string,
): Promise<void> {
  if (clipPaths.length === 0) throw new Error("No clips were provided to assemble.");
  await mkdir(path.dirname(outputPath), { recursive: true });

  const listPath = `${outputPath}.concat.txt`;
  const list = clipPaths
    .map((clip) => `file '${clip.replace(/'/g, "'\\''")}'`)
    .join("\n");
  await writeFile(listPath, `${list}\n`, "utf8");

  try {
    await runFfmpeg([
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listPath,
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      outputPath,
    ]);
    if (await fileHasContent(outputPath)) return;
    throw new Error("Empty stream copy.");
  } catch {
    const sample = await probe(clipPaths[0], "stream=width,height").catch(() => "");
    const [w, h] = sample.split("\n").map((value) => Number(value));
    const width = Number.isFinite(w) && w > 0 ? w : 1280;
    const height = Number.isFinite(h) && h > 0 ? h : 720;

    const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
    for (const clip of clipPaths) args.push("-i", clip);
    const filters = clipPaths
      .map(
        (_, index) =>
          `[${index}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,fps=30,format=yuv420p[v${index}]`,
      )
      .join(";");
    const inputs = clipPaths.map((_, index) => `[v${index}]`).join("");
    args.push(
      "-filter_complex",
      `${filters};${inputs}concat=n=${clipPaths.length}:v=1:a=0[v]`,
      "-map",
      "[v]",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      "-an",
      outputPath,
    );
    await runFfmpeg(args);
    if (!(await fileHasContent(outputPath))) {
      throw new Error("FFmpeg produced an empty video.");
    }
  }
}

export async function extractThumbnail(
  inputPath: string,
  outputPath: string,
): Promise<void> {
  await mkdir(path.dirname(outputPath), { recursive: true });
  await runFfmpeg(
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-ss",
      "1",
      "-i",
      inputPath,
      "-frames:v",
      "1",
      "-vf",
      "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720",
      "-q:v",
      "3",
      outputPath,
    ],
    60_000,
  );
  if (!(await fileHasContent(outputPath))) {
    throw new Error("Thumbnail frame was empty.");
  }
}

export async function probeDuration(filePath: string): Promise<number> {
  const raw = await probe(filePath, "format=duration").catch(() => "0");
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

export interface VideoInfo {
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

export async function probeVideoInfo(filePath: string): Promise<VideoInfo> {
  const { stdout } = await runExec(
    ffprobeBin(),
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", filePath],
    { timeout: 60_000, maxBuffer: 16 * 1024 * 1024 },
  ).catch(() => {
    throw new Error("Could not read this file as a video.");
  });
  let data: {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      duration?: string;
      tags?: Record<string, string>;
      side_data_list?: Array<{ rotation?: number }>;
    }>;
  };
  try {
    data = JSON.parse(stdout);
  } catch {
    throw new Error("Could not read this file as a video.");
  }
  const streams = data.streams ?? [];
  const video = streams.find((stream) => stream.codec_type === "video");
  const audio = streams.find((stream) => stream.codec_type === "audio");
  if (!video) throw new Error("No video stream was found in this file.");
  let width = Number(video.width) || 0;
  let height = Number(video.height) || 0;
  const rotation = Number(
    video.side_data_list?.find((item) => typeof item.rotation === "number")?.rotation ??
      video.tags?.rotate ??
      0,
  );
  if (Math.abs(rotation) === 90 || Math.abs(rotation) === 270) {
    [width, height] = [height, width];
  }
  const rawDuration = Number(data.format?.duration) || Number(video.duration) || 0;
  return {
    duration: Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0,
    width,
    height,
    hasAudio: Boolean(audio),
  };
}

/** Measures audio loudness in 2-second windows so the montage can keep the lively parts. */
export async function audioWindowScores(
  filePath: string,
  duration: number,
  windowSeconds = 2,
): Promise<number[]> {
  const count = Math.max(1, Math.ceil(duration / windowSeconds));
  const samples = Math.round(16000 * windowSeconds);
  let stdout = "";
  try {
    const result = await runExec(
      ffmpegBin(),
      [
        "-hide_banner",
        "-nostats",
        "-i",
        filePath,
        "-vn",
        "-af",
        `aresample=16000,asetnsamples=n=${samples},astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level`,
        "-f",
        "null",
        "-",
      ],
      { timeout: 5 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 },
    );
    stdout = `${result.stdout}\n${result.stderr}`;
  } catch {
    return [];
  }
  const scores = new Array<number>(count).fill(-120);
  let pendingTime: number | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    const timeMatch = /pts_time:([\d.]+)/.exec(line);
    if (timeMatch) {
      pendingTime = Number(timeMatch[1]);
      continue;
    }
    const rmsMatch = /RMS_level=(-?[\d.]+|-inf|nan)/i.exec(line);
    if (rmsMatch && pendingTime !== null) {
      const index = Math.floor(pendingTime / windowSeconds);
      const raw = rmsMatch[1].toLowerCase();
      const value = raw === "-inf" || raw === "nan" ? -120 : Number(rmsMatch[1]);
      if (index >= 0 && index < count) {
        scores[index] = Number.isFinite(value) ? value : -120;
      }
      pendingTime = null;
    }
  }
  return scores;
}

export interface MontageSegment {
  start: number;
  end: number;
  outputStart: number;
  duration: number;
}

export interface MontageResult {
  segments: MontageSegment[];
  durationSeconds: number;
  sourceDuration: number;
  removedSeconds: number;
}

export function montageTargetSeconds(format: "long" | "short", sourceDuration: number): number {
  const cap = format === "short" ? 58 : 360;
  if (!Number.isFinite(sourceDuration) || sourceDuration <= 0) return 0;
  return Math.min(sourceDuration, cap);
}

function selectMontageSegments(
  scores: number[],
  sourceDuration: number,
  targetSeconds: number,
  blockSeconds = 5,
): { start: number; end: number }[] {
  if (sourceDuration <= targetSeconds + 0.75) {
    return [{ start: 0, end: sourceDuration }];
  }
  const count = Math.max(1, Math.ceil(sourceDuration / blockSeconds));
  const blockScores: number[] = [];
  for (let block = 0; block < count; block += 1) {
    const from = Math.floor((block * blockSeconds) / 2);
    const to = Math.min(scores.length - 1, Math.floor(((block + 1) * blockSeconds) / 2) - 1);
    if (scores.length === 0 || to < from) {
      blockScores.push(scores[Math.min(scores.length - 1, Math.max(0, from))] ?? -120);
      continue;
    }
    let sum = 0;
    let seen = 0;
    for (let i = from; i <= to; i += 1) {
      sum += scores[i] ?? -120;
      seen += 1;
    }
    blockScores.push(seen > 0 ? sum / seen : -120);
  }

  const need = Math.min(count, Math.max(1, Math.ceil(targetSeconds / blockSeconds)));
  let chosen: number[];
  const usableAudio = scores.length > 0 && scores.some((score) => score > -119);
  if (!usableAudio) {
    chosen = Array.from({ length: need }, (_, index) =>
      Math.round((index * (count - 1)) / Math.max(1, need - 1)),
    );
  } else {
    chosen = blockScores
      .map((score, index) => ({ score, index }))
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, need)
      .map((item) => item.index)
      .sort((a, b) => a - b);
  }

  const raw: { start: number; end: number }[] = [];
  for (const block of chosen) {
    const start = block * blockSeconds;
    const end = Math.min(sourceDuration, start + blockSeconds);
    if (end <= start) continue;
    const last = raw[raw.length - 1];
    if (last && Math.abs(last.end - start) < 0.05) {
      last.end = end;
    } else {
      raw.push({ start, end });
    }
  }

  let total = raw.reduce((sum, segment) => sum + (segment.end - segment.start), 0);
  while (total > targetSeconds + 0.5 && raw.length > 0) {
    const last = raw[raw.length - 1];
    const excess = total - targetSeconds;
    const length = last.end - last.start;
    if (length > excess + 0.25) {
      last.end -= excess;
      total -= excess;
    } else {
      total -= length;
      raw.pop();
    }
  }
  return raw.length > 0 ? raw : [{ start: 0, end: Math.min(sourceDuration, targetSeconds) }];
}

const AUDIO_DIR = () => path.join(process.cwd(), "public", "audio");
const FONTS_DIR = () => path.join(process.cwd(), "public", "fonts");

function escapeFilterPath(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'");
}

function assTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
}

function assText(value: string): string {
  return value.replace(/[{}\\]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Detects a green-screen intro at the start of a recording. It samples frames
 * at 2 fps and measures how much of the frame is key-green. Returns the length
 * of the green section in seconds (0 when there is none).
 */
export async function detectGreenIntro(
  filePath: string,
  maxSeconds = 24,
): Promise<number> {
  const fps = 2;
  const w = 64;
  const h = 36;
  let buffer: Buffer;
  try {
    const result = await runExec(
      ffmpegBin(),
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-t",
        String(maxSeconds),
        "-i",
        filePath,
        "-vf",
        `fps=${fps},scale=${w}:${h}`,
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-",
      ],
      { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, timeout: 60_000 },
    );
    buffer = result.stdout as unknown as Buffer;
  } catch {
    return 0;
  }
  const frameBytes = w * h * 3;
  const frames = Math.floor(buffer.length / frameBytes);
  if (frames < 1) return 0;
  const greenRatio = (frame: number): number => {
    const base = frame * frameBytes;
    let green = 0;
    for (let p = 0; p < w * h; p += 1) {
      const r = buffer[base + p * 3];
      const g = buffer[base + p * 3 + 1];
      const b = buffer[base + p * 3 + 2];
      if (g > 80 && g > r * 1.35 && g > b * 1.35) green += 1;
    }
    return green / (w * h);
  };
  const initial = greenRatio(0);
  if (initial < 0.38) return 0;
  const keepThreshold = Math.max(0.2, initial * 0.4);
  let lastGreen = 0;
  let misses = 0;
  for (let f = 0; f < frames; f += 1) {
    const ratio = greenRatio(f);
    if (ratio >= keepThreshold) {
      lastGreen = f;
      misses = 0;
    } else {
      misses += 1;
      if (misses >= 2 && f > 0) break;
    }
  }
  const seconds = (lastGreen + 1) / fps;
  return seconds >= 0.75 ? Math.min(seconds, maxSeconds) : 0;
}

function buildAssFile(input: {
  hook: string;
  captions: string[];
  captionTimes: number[];
  format: "long" | "short";
}): string {
  const long = input.format === "long";
  const width = long ? 1280 : 720;
  const height = long ? 720 : 1280;
  const hookSize = long ? 96 : 80;
  const capSize = long ? 68 : 58;
  const hookY = long ? 200 : 360;
  const capY = long ? 585 : 955;
  const hookText = wrapOverlayText(
    assText(input.hook).toUpperCase(),
    long ? 16 : 14,
  );
  const lines = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "ScaledBorderAndShadow: yes",
    "WrapStyle: 2",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Hook,Anton,${hookSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,2,0,1,7,0,5,60,60,60,1`,
    `Style: Caption,Anton,${capSize},&H004DE1FF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,1,0,1,6,0,5,60,60,60,1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  if (hookText) {
    lines.push(
      `Dialogue: 0,${assTime(0)},${assTime(3.2)},Hook,,0,0,0,,{\\an5\\pos(${width / 2},${hookY})\\fad(120,300)\\t(0,200,\\fscx112\\fscy112)\\t(200,450,\\fscx100\\fscy100)}${hookText}`,
    );
  }
  const safeCaptions = input.captions.map((caption) => assText(caption).toUpperCase());
  input.captionTimes.forEach((time, index) => {
    const caption = safeCaptions[index % Math.max(1, safeCaptions.length)];
    if (!caption) return;
    const text = wrapOverlayText(caption, long ? 24 : 18);
    const start = time + 0.08;
    const end = Math.min(time + 2.1, start + 2.0);
    lines.push(
      `Dialogue: 0,${assTime(start)},${assTime(end)},Caption,,0,0,0,,{\\an5\\pos(${width / 2},${capY})\\fad(80,220)\\t(0,140,\\fscx115\\fscy115)\\t(140,320,\\fscx100\\fscy100)}${text}`,
    );
  });
  return `${lines.join("\n")}\n`;
}

export interface EditedVideoInput {
  inputPath: string;
  outputPath: string;
  workDir: string;
  /** Start time in the source video (seconds). */
  startSeconds: number;
  /** End time in the source video (seconds). */
  endSeconds: number;
  format: "long" | "short";
  /** Topic or title used for the hook and caption words. */
  topic: string;
  title: string;
  seed: number;
  /** Detected green-screen length in absolute source seconds. */
  greenIntroSeconds: number;
  sourceHasAudio: boolean;
}

export interface EditedVideoResult {
  durationSeconds: number;
  highlights: number[];
  greenIntroSeconds: number;
  hook: string;
  captions: string[];
  musicFile: string;
}

/**
 * Full auto-edit: green-screen hook with the green removed, background music
 * from the first frame, on-screen text, and effects plus sound effects placed
 * only on detected loud moments (never stacked on top of each other).
 */
export async function renderEditedVideo(
  input: EditedVideoInput,
): Promise<EditedVideoResult> {
  const partDur = Math.max(0.5, input.endSeconds - input.startSeconds);
  const long = input.format === "long";
  // 720p keeps memory and CPU low enough for a free 512 MB hosting instance.
  const W = long ? 1280 : 720;
  const H = long ? 720 : 1280;
  const FPS = 24;
  const { hook, captions } = buildOverlayTexts({
    topic: input.topic,
    title: input.title,
    seed: input.seed,
  });
  const green =
    input.startSeconds <= 0.5
      ? Math.max(0, Math.min(input.greenIntroSeconds, partDur - 4))
      : 0;
  const greenSeconds = green >= 0.75 ? green : 0;

  let highlights: number[] = [];
  try {
    const allScores = input.sourceHasAudio
      ? await audioWindowScores(input.inputPath, input.endSeconds)
      : [];
    const from = Math.floor(input.startSeconds / 2);
    const scores = allScores.slice(from, Math.ceil(input.endSeconds / 2));
    highlights = pickHighlightTimes({
      scores,
      durationSeconds: partDur,
      seed: input.seed,
      format: input.format,
      avoidUntil: greenSeconds + 1,
    }).filter((time) => time >= greenSeconds + 5);
  } catch {
    highlights = [];
  }

  // Captions run through the whole video: one at every loud highlight and one
  // roughly every 14 seconds so there is always something on screen.
  const captionSet = new Set<number>(highlights);
  const captionStart = Math.max(5, greenSeconds + 4);
  for (let time = captionStart; time <= partDur - 4; time += 14) {
    const rounded = Math.round(time * 10) / 10;
    const tooClose = [...captionSet].some((existing) => Math.abs(existing - rounded) < 4.5);
    if (!tooClose) captionSet.add(rounded);
    if (captionSet.size >= 14) break;
  }
  const captionTimes = [...captionSet].sort((a, b) => a - b);
  const highlightSet = new Set(highlights);

  await mkdir(input.workDir, { recursive: true });
  await mkdir(path.dirname(input.outputPath), { recursive: true });

  const assPath = path.join(input.workDir, "overlay.ass");
  await writeFile(
    assPath,
    buildAssFile({ hook, captions, captionTimes, format: input.format }),
    "utf8",
  );
  const fontCache = path.join(input.workDir, "fontcache");
  await mkdir(fontCache, { recursive: true });
  const fontConfig = path.join(input.workDir, "fonts.conf");
  await writeFile(
    fontConfig,
    `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">\n<fontconfig>\n  <dir>${FONTS_DIR().replace(/&/g, "&amp;").replace(/</g, "&lt;")}</dir>\n  <cachedir>${fontCache.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</cachedir>\n</fontconfig>\n`,
    "utf8",
  );
  const subtitles = `subtitles=filename='${escapeFilterPath(assPath)}':fontsdir='${escapeFilterPath(FONTS_DIR())}'`;

  const musicFile = Math.abs(input.seed) % 2 === 0 ? "music-trap.mp3" : "music-epic.mp3";
  const musicPath = path.join(AUDIO_DIR(), musicFile);

  interface SfxCue {
    file: string;
    time: number;
    volume: number;
  }
  const cues: SfxCue[] = [];
  cues.push({ file: "sfx-impact.mp3", time: 0.12, volume: 0.45 });
  if (greenSeconds > 1) {
    cues.push({ file: "sfx-whoosh.mp3", time: Math.max(0, greenSeconds - 0.55), volume: 0.4 });
  }
  captionTimes.forEach((time, index) => {
    const isHighlight = highlightSet.has(time);
    if (isHighlight && time > 0.6) {
      cues.push({ file: "sfx-whoosh.mp3", time: Math.max(0, time - 0.55), volume: 0.4 });
    }
    cues.push({
      file: isHighlight
        ? index % 2 === 0
          ? "sfx-impact.mp3"
          : "sfx-pop.mp3"
        : "sfx-pop.mp3",
      time,
      volume: isHighlight ? (index % 2 === 0 ? 0.45 : 0.4) : 0.28,
    });
  });

  const norm = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS}`;
  // The green intro is added before the main cut, so its filter timestamps
  // start later than the timestamps used by the subtitles.
  const mainHighlights = highlights
    .map((time) => Math.max(0.2, time - greenSeconds))
    .filter((time) => time < partDur - greenSeconds - 0.4);
  const shakeX = mainHighlights
    .map(
      (time, index) =>
        `if(between(t,${time.toFixed(2)},${(time + 0.32).toFixed(2)}),${index % 2 === 0 ? 7 : -7}*sin(48*(t-${time.toFixed(2)})),0)`,
    )
    .join("+");
  const shakeY = mainHighlights
    .map(
      (time, index) =>
        `if(between(t,${time.toFixed(2)},${(time + 0.32).toFixed(2)}),${index % 2 === 0 ? -5 : 5}*sin(57*(t-${time.toFixed(2)})),0)`,
    )
    .join("+");
  const focused = (withSubtitles: boolean) => {
    const parts = [
      "eq=contrast=1.12:saturation=1.24:brightness=0.02",
      "vignette=PI/5",
      `crop=iw-48:ih-48:x='(iw-ow)/2+(${shakeX || "0"})':y='(ih-oh)/2+(${shakeY || "0"})'`,
      `scale=${W}:${H}`,
      "setsar=1",
      "drawbox=x=0:y=0:w=iw:h=ih:color=white@0.5:t=fill:enable='between(t,0.10,0.22)'",
    ];
    for (const time of mainHighlights) {
      parts.push(
        `drawbox=x=0:y=0:w=iw:h=ih:color=white@0.42:t=fill:enable='between(t,${time.toFixed(2)},${(time + 0.08).toFixed(2)})'`,
      );
    }
    if (withSubtitles) parts.push(subtitles);
    return parts.join(",");
  };

  const filters: string[] = [];
  if (greenSeconds > 0) {
    const g = greenSeconds.toFixed(3);
    filters.push(`[0:v]split=3[gsrc][gmain][gbg]`);
    filters.push(
      `[gsrc]trim=start=0:end=${g},setpts=PTS-STARTPTS,chromakey=0x00FF00:0.32:0.12,format=yuva420p,scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${FPS}[gv]`,
    );
    filters.push(
      `[gbg]trim=start=${g}:end=${(greenSeconds * 2).toFixed(3)},setpts=PTS-STARTPTS,${norm},tpad=stop_mode=clone:stop_duration=${g},scale=320:-2,boxblur=8:2,scale=${W}:${H},eq=brightness=-0.32:saturation=1.3[bv]`,
    );
    filters.push(
      `[bv][gv]overlay=(W-w)/2:(H-h)/2:shortest=1,setsar=1,fps=${FPS},format=yuv420p[introv]`,
    );
    filters.push(
      `[gmain]trim=start=${g}:end=${partDur.toFixed(3)},setpts=PTS-STARTPTS,${norm},${focused(false)}[mv]`,
    );
    filters.push(`[introv][mv]concat=n=2:v=1:a=0,setsar=1,format=yuv420p[vsub]`);
    filters.push(`[vsub]${subtitles}[vout]`);
  } else {
    filters.push(
      `[0:v]trim=start=0:end=${partDur.toFixed(3)},setpts=PTS-STARTPTS,${norm},${focused(true)}[vout]`,
    );
  }

  if (input.sourceHasAudio) {
    filters.push(
      `[0:a]atrim=start=0:end=${partDur.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo[aorig]`,
    );
  } else {
    filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${partDur.toFixed(3)}[aorig]`);
  }

  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    // One filter thread and one encoder thread keep memory low on free hosts.
    "-filter_complex_threads",
    "1",
    "-threads",
    "1",
    "-ss",
    input.startSeconds.toFixed(3),
    "-t",
    partDur.toFixed(3),
    "-i",
    input.inputPath,
  ];
  let inputIndex = 1;
  const mixInputs = ["[aorig]"];
  if (await fileHasContent(musicPath)) {
    args.push("-stream_loop", "-1", "-i", musicPath);
    const fadeOut = Math.max(0, partDur - 1.5).toFixed(2);
    filters.push(
      `[${inputIndex}:a]atrim=start=0:end=${partDur.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=0.21,afade=t=in:st=0:d=0.8,afade=t=out:st=${fadeOut}:d=1.5[amus]`,
    );
    mixInputs.push("[amus]");
    inputIndex += 1;
  }
  let cueIndex = 0;
  for (const cue of cues) {
    const sfxPath = path.join(AUDIO_DIR(), cue.file);
    if (!(await fileHasContent(sfxPath))) continue;
    args.push("-i", sfxPath);
    const delay = Math.max(0, Math.round(cue.time * 1000));
    filters.push(
      `[${inputIndex}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${cue.volume},adelay=${delay}:all=1[s${cueIndex}]`,
    );
    mixInputs.push(`[s${cueIndex}]`);
    cueIndex += 1;
    inputIndex += 1;
  }
  filters.push(
    `${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]`,
  );

  args.push(
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[vout]",
    "-map",
    "[aout]",
    "-t",
    partDur.toFixed(3),
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-tune",
    "fastdecode",
    "-crf",
    "24",
    "-threads",
    "1",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    input.outputPath,
  );
  await runFfmpeg(args, 90 * 60 * 1000, { ...process.env, FONTCONFIG_FILE: fontConfig, OMP_THREAD_LIMIT: "1" });
  if (!(await fileHasContent(input.outputPath))) {
    throw new Error("FFmpeg produced an empty video during the auto-edit.");
  }
  return {
    durationSeconds: partDur,
    highlights,
    greenIntroSeconds: greenSeconds,
    hook,
    captions,
    musicFile,
  };
}

/**
 * Auto-montage: keeps the loudest parts up to the target length (6 min for long
 * videos, 58 s for Shorts), re-encodes to H.264/AAC, normalizes audio and
 * writes a clean MP4 for upload.
 */
export async function montageVideo(input: {
  inputPath: string;
  outputPath: string;
  format: "long" | "short";
  sourceInfo?: VideoInfo;
}): Promise<MontageResult> {
  const info = input.sourceInfo ?? (await probeVideoInfo(input.inputPath));
  if (info.duration <= 0.5) {
    throw new Error("This video is too short, or its duration could not be read.");
  }
  const target = montageTargetSeconds(input.format, info.duration);
  const scores = info.hasAudio ? await audioWindowScores(input.inputPath, info.duration) : [];
  const picked = selectMontageSegments(scores, info.duration, target);
  await mkdir(path.dirname(input.outputPath), { recursive: true });

  const filters: string[] = [];
  picked.forEach((segment, index) => {
    filters.push(
      `[0:v]trim=start=${segment.start.toFixed(3)}:end=${segment.end.toFixed(3)},setpts=PTS-STARTPTS[v${index}]`,
    );
    if (info.hasAudio) {
      filters.push(
        `[0:a]atrim=start=${segment.start.toFixed(3)}:end=${segment.end.toFixed(3)},asetpts=PTS-STARTPTS[a${index}]`,
      );
    }
  });
  const videoInputs = picked.map((_, index) => `[v${index}]`).join("");
  filters.push(`${videoInputs}concat=n=${picked.length}:v=1:a=0[vcat]`);
  if (info.hasAudio) {
    const audioInputs = picked.map((_, index) => `[a${index}]`).join("");
    filters.push(`${audioInputs}concat=n=${picked.length}:v=0:a=1[acat]`);
    filters.push("[acat]loudnorm=I=-16:TP=-1.5:LRA=11[aout]");
  }
  filters.push(
    "[vcat]scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=increase:force_divisible_by=2,fps=30,format=yuv420p[vout]",
  );

  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    input.inputPath,
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[vout]",
  ];
  if (info.hasAudio) {
    args.push("-map", "[aout]", "-c:a", "aac", "-b:a", "160k");
  } else {
    args.push("-an");
  }
  args.push(
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "22",
    "-movflags",
    "+faststart",
    input.outputPath,
  );
  await runFfmpeg(args, 15 * 60 * 1000);
  if (!(await fileHasContent(input.outputPath))) {
    throw new Error("FFmpeg produced an empty video during auto-montage.");
  }

  let outputStart = 0;
  const segments: MontageSegment[] = picked.map((segment) => {
    const length = segment.end - segment.start;
    const item: MontageSegment = {
      start: segment.start,
      end: segment.end,
      outputStart,
      duration: length,
    };
    outputStart += length;
    return item;
  });
  return {
    segments,
    durationSeconds: outputStart,
    sourceDuration: info.duration,
    removedSeconds: Math.max(0, info.duration - outputStart),
  };
}
