import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const execFileAsync = promisify(execFile);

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
  const value = execFileAsync(bin, ["-version"], { timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  availability = { bin, value };
  return value;
}

async function runFfmpeg(args: string[], timeout = 8 * 60 * 1000): Promise<void> {
  try {
    await execFileAsync(ffmpegBin(), args, {
      timeout,
      maxBuffer: 8 * 1024 * 1024,
    });
  } catch (error) {
    const err = error as { stderr?: string; message?: string };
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
  const { stdout } = await execFileAsync(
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
          `[${index}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${index}]`,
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
  const { stdout } = await execFileAsync(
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
async function audioWindowScores(
  filePath: string,
  duration: number,
  windowSeconds = 2,
): Promise<number[]> {
  const count = Math.max(1, Math.ceil(duration / windowSeconds));
  const samples = Math.round(16000 * windowSeconds);
  let stdout = "";
  try {
    const result = await execFileAsync(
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
    "[vcat]scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps=30,format=yuv420p[vout]",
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
