import { mkdir, rename, stat } from "node:fs/promises";
import path from "node:path";
import { getDb } from "./db";
import { getMediaDir } from "./crypto";
import {
  addJobEvent,
  ensureWorkspaceChannel,
  getAutomation,
  getChannelRecord,
  getJob,
  isActiveJob,
  listJobs,
  newJobId,
  type RawChannelRow,
} from "./data";
import { buildUploadPlan, metadataFromPlan } from "./planner";
import {
  detectGreenIntro,
  extractThumbnail,
  ffmpegAvailable,
  probeDuration,
  probeVideoInfo,
  renderEditedVideo,
} from "./ffmpeg";
import { planSplitParts } from "./editor";
import { formatSeconds } from "./format";
import type { Job, JobMetadata, JobStatus, TriggerSource, VideoFormat } from "./types";

interface JobPatch {
  status?: JobStatus;
  progress?: number;
  stageLabel?: string;
  error?: string | null;
  providerRequestIds?: string[];
  mediaPath?: string | null;
  thumbnailPath?: string | null;
  youtubeVideoId?: string | null;
  youtubeUrl?: string | null;
  durationSeconds?: number;
  attempts?: number;
  publishedAt?: number | null;
  title?: string;
  description?: string;
  tags?: string[];
  metadata?: JobMetadata;
}

const FIELD_MAP: Record<keyof JobPatch, string> = {
  status: "status",
  progress: "progress",
  stageLabel: "stage_label",
  error: "error",
  providerRequestIds: "provider_request_ids",
  mediaPath: "media_path",
  thumbnailPath: "thumbnail_path",
  youtubeVideoId: "youtube_video_id",
  youtubeUrl: "youtube_url",
  durationSeconds: "duration_seconds",
  attempts: "attempts",
  publishedAt: "published_at",
  title: "title",
  description: "description",
  tags: "tags",
  metadata: "metadata",
};

function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/\s+/g, " ").trim().slice(0, 800) || "Unexpected pipeline error.";
}

export function updateJob(jobId: string, patch: JobPatch): void {
  const sets: string[] = [];
  const values: (string | number | null)[] = [];
  for (const key of Object.keys(patch) as (keyof JobPatch)[]) {
    const value = patch[key];
    if (value === undefined) continue;
    sets.push(`${FIELD_MAP[key]} = ?`);
    if (key === "providerRequestIds" || key === "tags" || key === "metadata") {
      values.push(JSON.stringify(value));
    } else {
      values.push(value as string | number | null);
    }
  }
  if (sets.length === 0) return;
  sets.push("updated_at = ?");
  values.push(Date.now());
  getDb()
    .prepare(`UPDATE jobs SET ${sets.join(", ")} WHERE id = ?`)
    .run(...values, jobId);
}

function touchJob(jobId: string): void {
  getDb().prepare("UPDATE jobs SET updated_at = ? WHERE id = ?").run(Date.now(), jobId);
}

const UPLOAD_EXTENSIONS = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi"]);

export interface UploadJobInput {
  channelId?: string;
  tempPath: string;
  filename: string;
  topic?: string;
  sourceHash?: string;
}

/**
 * Moves an uploaded recording into the media folder and creates one job per
 * finished video. A long source is split into as many 2:00-3:00 videos as
 * possible, with random whole-second lengths. Duplicate files are rejected.
 */
export async function createUploadJob(
  input: UploadJobInput,
): Promise<{ jobIds: string[] }> {
  const channel = ensureWorkspaceChannel();
  const hash = (input.sourceHash ?? "").trim().toLowerCase().slice(0, 64);
  if (hash) {
    const duplicate = getDb()
      .prepare(
        "SELECT id FROM jobs WHERE source_hash = ? ORDER BY created_at DESC LIMIT 1",
      )
      .get(hash) as { id: string } | undefined;
    if (duplicate) {
      throw new Error(
        `This video was already uploaded (job ${duplicate.id}). Duplicate uploads are skipped.`,
      );
    }
  }
  const info = await probeVideoInfo(input.tempPath);
  if (info.duration < 1 || info.width < 16 || info.height < 16) {
    throw new Error("This file is too short or is not a readable video.");
  }

  const automation = getAutomation(channel.id);
  const format: VideoFormat = automation.videoFormat === "short" ? "short" : "long";
  const now = Date.now();
  const mediaRoot = getMediaDir();
  const rawExt = path.extname(input.filename).toLowerCase();
  const ext = UPLOAD_EXTENSIONS.has(rawExt) ? rawExt : ".mp4";
  const relativeSourcePath = `sources/${hash || newJobId()}${ext}`;
  await mkdir(path.join(mediaRoot, "sources"), { recursive: true });
  await rename(input.tempPath, path.join(mediaRoot, relativeSourcePath));

  const parts = planSplitParts(info.duration, format, now);
  const recentJobs = listJobs(channel.id, 8);
  const topic = input.topic?.trim() || input.filename;
  const insert = getDb().prepare(
    `INSERT INTO jobs (
      id, channel_id, title, topic, description, tags, scenes, metadata, status, progress,
      stage_label, scheduled_for, privacy_status, format, provider, provider_request_ids,
      source, source_path, source_hash, part_index, part_count, part_start, part_end,
      duration_seconds, attempts, trigger_source, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, '[]', ?, 'queued', 5, 'Queued for auto-edit', ?, 'public', ?, 'FFmpeg auto-edit', '[]', 'upload', ?, ?, ?, ?, ?, ?, ?, 0, 'upload', ?, ?)`,
  );
  const jobIds: string[] = [];
  for (const part of parts) {
    const partDuration = part.end - part.start;
    const plan = buildUploadPlan({
      channelTitle: channel.title,
      niche: automation.niche,
      audience: automation.audience,
      tone: automation.tone,
      focusKeyword: automation.focusKeyword,
      videoFormat: format,
      topic,
      durationSeconds: partDuration,
      seed: now + (recentJobs.length + part.index) * 7919,
    });
    const title =
      parts.length > 1
        ? `${plan.title} — Part ${part.index + 1}`.slice(0, 100)
        : plan.title;
    const description =
      parts.length > 1
        ? `Part ${part.index + 1} of ${parts.length}.\n\n${plan.description}`
        : plan.description;
    const jobId = newJobId();
    insert.run(
      jobId,
      channel.id,
      title,
      topic.slice(0, 180),
      description,
      JSON.stringify(plan.tags),
      JSON.stringify(metadataFromPlan(plan)),
      0,
      format,
      relativeSourcePath,
      hash || null,
      part.index,
      parts.length,
      part.start,
      part.end,
      Math.round(partDuration),
      now,
      now,
    );
    addJobEvent(
      jobId,
      "idea",
      `Recording received · ${input.filename.slice(0, 120)} · ${formatSeconds(Math.round(info.duration))} source · part ${part.index + 1}/${parts.length} (${formatSeconds(Math.round(partDuration))})`,
      "info",
      now,
    );
    addJobEvent(
      jobId,
      "seo",
      `Title and tags drafted · ${plan.seo.score}/100 · ${plan.tags.length} tags · ${plan.chapters.length} chapters`,
      "info",
      now + 1,
    );
    jobIds.push(jobId);
  }
  return { jobIds };
}

/** Atomically moves the oldest queued job into a rendering state. */
export function claimNextQueued(now = Date.now()): string | null {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT id FROM jobs WHERE status = 'queued' AND scheduled_for <= ? ORDER BY created_at ASC LIMIT 1",
    )
    .get(now) as { id: string } | undefined;
  if (!row) return null;
  const result = db
    .prepare(
      "UPDATE jobs SET status = 'generating', progress = 10, stage_label = 'Preparing edit', updated_at = ? WHERE id = ? AND status = 'queued'",
    )
    .run(Date.now(), row.id);
  return Number(result.changes) === 1 ? row.id : null;
}

/** Fails jobs that were mid-edit when the previous server process stopped. */
export function recoverStaleJobs(now = Date.now()): number {
  const cutoff = now - 5 * 60 * 1000;
  const stale = getDb()
    .prepare(
      "SELECT id, progress, status FROM jobs WHERE status IN ('scripting', 'generating', 'uploading') AND updated_at < ?",
    )
    .all(cutoff) as unknown as { id: string; progress: number; status: string }[];
  for (const job of stale) {
    updateJob(job.id, {
      status: "failed",
      stageLabel: "Needs attention",
      error: "The server restarted during this edit. Press Retry edit to try again.",
    });
    addJobEvent(
      job.id,
      "error",
      "Server restarted during the edit. The job can be retried.",
      "error",
    );
  }
  return stale.length;
}

export function requeueJob(jobId: string): void {
  const job = getJob(jobId);
  if (!job) throw new Error("Job not found.");
  if (isActiveJob(job.status)) throw new Error("This job is already running.");
  updateJob(jobId, {
    status: "queued",
    progress: 5,
    stageLabel: "Queued for retry",
    error: null,
    publishedAt: null,
    youtubeVideoId: null,
    youtubeUrl: null,
  });
  addJobEvent(jobId, "idea", "Job queued for another attempt", "info");
}

/** Auto-edit one part of a recording, write title/tags and make a thumbnail. */
async function renderUploadJob(job: Job, channel: RawChannelRow): Promise<string> {
  const automation = getAutomation(job.channelId);
  const mediaRoot = path.resolve(getMediaDir());
  const sourcePath = path.resolve(mediaRoot, job.sourcePath as string);
  const mediaDir = path.join(getMediaDir(), job.id);
  await mkdir(mediaDir, { recursive: true });
  const finalPath = path.join(mediaDir, "video.mp4");

  updateJob(job.id, {
    status: "generating",
    progress: 10,
    stageLabel: "Editing: hook, music and effects",
    error: null,
    attempts: job.attempts + 1,
  });

  const info = await probeVideoInfo(sourcePath);
  const greenIntroSeconds = job.partStart <= 0.5 ? await detectGreenIntro(sourcePath) : 0;
  const startSeconds = Math.max(0, job.partStart);
  const endSeconds =
    job.partEnd > startSeconds + 0.5 ? Math.min(job.partEnd, info.duration) : info.duration;
  addJobEvent(
    job.id,
    "edit",
    `Editing ${formatSeconds(Math.max(1, Math.round(endSeconds - startSeconds)))} · hook, background music, on-screen text, effects${
      greenIntroSeconds > 0 && job.partStart <= 0.5 ? ", green-screen removal" : ""
    }`,
    "info",
  );

  updateJob(job.id, { progress: 30, stageLabel: "Rendering the edit" });
  const result = await renderEditedVideo({
    inputPath: sourcePath,
    outputPath: finalPath,
    workDir: mediaDir,
    startSeconds,
    endSeconds,
    format: job.format,
    topic: job.topic || job.title,
    title: job.title,
    seed: job.createdAt + job.partIndex * 7919,
    greenIntroSeconds,
    sourceHasAudio: info.hasAudio,
  });
  updateJob(job.id, {
    progress: 72,
    stageLabel: "Writing title and tags",
    mediaPath: `${job.id}/video.mp4`,
  });
  addJobEvent(
    job.id,
    "edit",
    `Auto-edit ready · ${formatSeconds(Math.round(result.durationSeconds))} · music, ${
      result.highlights.length
    } effect moment${result.highlights.length === 1 ? "" : "s"}${
      result.greenIntroSeconds > 0 ? " · green-screen hook" : ""
    }`,
    "success",
  );

  const probed = await probeDuration(finalPath);
  const durationSeconds = Math.round(probed > 0 ? probed : result.durationSeconds);
  const plan = buildUploadPlan({
    channelTitle: channel.title,
    niche: automation.niche,
    audience: automation.audience,
    tone: automation.tone,
    focusKeyword: automation.focusKeyword,
    videoFormat: job.format,
    topic: job.topic,
    durationSeconds,
    seed: job.createdAt,
  });
  const title =
    job.partCount > 1
      ? `${plan.title} — Part ${job.partIndex + 1}`.slice(0, 100)
      : plan.title;
  const description =
    job.partCount > 1
      ? `Part ${job.partIndex + 1} of ${job.partCount}.\n\n${plan.description}`
      : plan.description;
  updateJob(job.id, {
    title,
    description,
    tags: plan.tags,
    metadata: metadataFromPlan(plan),
    durationSeconds,
  });
  addJobEvent(
    job.id,
    "seo",
    `Upload pack ready · “${plan.title}” · ${plan.tags.length} tags`,
    "info",
  );

  let thumbnailPath: string | null = null;
  try {
    await extractThumbnail(finalPath, path.join(mediaDir, "thumbnail.jpg"));
    thumbnailPath = `${job.id}/thumbnail.jpg`;
  } catch (error) {
    addJobEvent(
      job.id,
      "edit",
      `Thumbnail generation skipped: ${errorText(error)}`,
      "warning",
    );
  }

  updateJob(job.id, {
    status: "ready",
    progress: 100,
    stageLabel: "Ready — download video and thumbnail",
    thumbnailPath,
    mediaPath: `${job.id}/video.mp4`,
    durationSeconds,
    error: null,
  });
  addJobEvent(
    job.id,
    "publish",
    "Saved in Ready. Download the video and thumbnail, then upload to YouTube yourself.",
    "success",
  );

  return finalPath;
}

async function runUploadJob(job: Job, channel: RawChannelRow): Promise<void> {
  if (!(await ffmpegAvailable())) {
    throw new Error(
      "FFmpeg is required for auto-edit, but it was not found. Install FFmpeg or set FFMPEG_PATH.",
    );
  }
  if (!job.sourcePath) {
    throw new Error("The uploaded recording is missing. Upload the video again.");
  }
  const mediaRoot = path.resolve(getMediaDir());
  const sourcePath = path.resolve(mediaRoot, job.sourcePath);
  if (!sourcePath.startsWith(mediaRoot + path.sep)) {
    throw new Error("The uploaded recording path is not valid.");
  }
  try {
    const sourceStat = await stat(sourcePath);
    if (sourceStat.size < 1000) throw new Error("empty");
  } catch {
    throw new Error("The uploaded recording is no longer on disk. Upload the video again.");
  }

  await renderUploadJob(job, channel);
}

/** Runs one job end to end. Caller must have claimed it from the queue first. */
export async function runJob(jobId: string): Promise<void> {
  const job = getJob(jobId);
  if (!job) return;
  const channel = getChannelRecord(job.channelId) ?? ensureWorkspaceChannel();

  const heartbeat = setInterval(() => {
    try {
      touchJob(jobId);
    } catch {
      // The database may be closing during shutdown.
    }
  }, 30_000);
  (heartbeat as { unref?: () => void }).unref?.();

  try {
    if (job.source === "upload") {
      await runUploadJob(job, channel);
    } else {
      throw new Error("This old job type is no longer supported. Upload a recording to start a new edit.");
    }
  } catch (error) {
    const message = errorText(error);
    const current = getJob(jobId);
    updateJob(jobId, {
      status: "failed",
      stageLabel: "Needs attention",
      error: message,
      progress: current?.progress ?? 10,
    });
    addJobEvent(jobId, "error", message, "error");
    console.error(`[pipeline] Job ${jobId} failed:`, message);
  } finally {
    clearInterval(heartbeat);
  }
}

export function formatJobFormat(format: VideoFormat): string {
  return format === "short" ? "Shorts · 9:16" : "Long-form · 16:9";
}

export type { TriggerSource };
