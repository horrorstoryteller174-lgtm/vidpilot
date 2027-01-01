import { copyFile, mkdir, rename, stat } from "node:fs/promises";
import path from "node:path";
import { getDb } from "./db";
import { getMediaDir } from "./crypto";
import {
  ACTIVE_JOB_STATUSES,
  addJobEvent,
  getAutomation,
  getChannelRecord,
  getJob,
  isActiveJob,
  listJobs,
  newJobId,
  type RawChannelRow,
} from "./data";
import { buildUploadPlan, buildVideoPlan, metadataFromPlan } from "./planner";
import { computeNextRunTimes } from "./schedule";
import { getModelLabel } from "./settings";
import { isPixazoConfigured } from "./credentials";
import { downloadToFile, submitVideo, waitForVideo } from "./pixazo";
import {
  concatVideos,
  detectGreenIntro,
  extractThumbnail,
  ffmpegAvailable,
  probeDuration,
  probeVideoInfo,
  renderEditedVideo,
} from "./ffmpeg";
import { planSplitParts } from "./editor";
import { formatSeconds } from "./format";
import { setVideoThumbnail, uploadVideo } from "./youtube";
import { syncChannelAnalytics } from "./analytics";
import type {
  Automation,
  Job,
  JobMetadata,
  JobStatus,
  PrivacyStatus,
  TriggerSource,
  VideoFormat,
} from "./types";

interface EnqueueOptions {
  triggerSource?: TriggerSource;
  topicOverride?: string;
  scheduledFor?: number;
}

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

export function enqueueJob(channelId: string, options: EnqueueOptions = {}): string {
  const channel = getChannelRecord(channelId);
  if (!channel) throw new Error("Channel not found.");
  if (!channel.refresh_token_enc) {
    throw new Error("This channel is not connected to YouTube. Reconnect it in Channels.");
  }
  if (!isPixazoConfigured()) {
    throw new Error("Add your Pixazo API key in Channels → Setup to render real videos.");
  }
  const automation = getAutomation(channelId);
  const recentJobs = listJobs(channelId, 8);
  const now = Date.now();
  const plan = buildVideoPlan({
    channelTitle: channel.title,
    niche: automation.niche || "Curious ideas for everyday life",
    audience: automation.audience,
    tone: automation.tone,
    focusKeyword: automation.focusKeyword,
    videoFormat: automation.videoFormat,
    recentTitles: recentJobs.map((job) => job.title),
    topicOverride: options.topicOverride,
    seed: now + recentJobs.length * 7919,
  });
  const jobId = newJobId();
  const scheduledFor = options.scheduledFor ?? now;
  const duration = plan.scenes.reduce((sum, scene) => sum + scene.duration, 0);
  const provider = getModelLabel();

  getDb()
    .prepare(
      `INSERT INTO jobs (
        id, channel_id, title, topic, description, tags, scenes, metadata, status, progress,
        stage_label, scheduled_for, privacy_status, format, provider, provider_request_ids,
        duration_seconds, attempts, trigger_source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'queued', 5, 'Queued for render', ?, ?, ?, ?, '[]', ?, 0, ?, ?, ?)`,
    )
    .run(
      jobId,
      channelId,
      plan.title,
      options.topicOverride?.trim() || automation.focusKeyword.trim() || plan.seo.keyword,
      plan.description,
      JSON.stringify(plan.tags),
      JSON.stringify(plan.scenes),
      JSON.stringify(metadataFromPlan(plan)),
      scheduledFor,
      automation.privacyStatus,
      automation.videoFormat,
      provider,
      duration,
      options.triggerSource ?? "manual",
      now,
      now,
    );

  addJobEvent(jobId, "idea", `Idea ready · “${plan.title}”`, "info", now);
  addJobEvent(
    jobId,
    "seo",
    `SEO package drafted · ${plan.seo.score}/100 · ${plan.tags.length} tags · ${plan.chapters.length} chapters`,
    "info",
    now + 1,
  );

  return jobId;
}

const UPLOAD_EXTENSIONS = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi"]);

export interface UploadJobInput {
  channelId: string;
  tempPath: string;
  filename: string;
  topic?: string;
  sourceHash?: string;
}

/**
 * Moves an uploaded recording into the media folder and creates one job per
 * finished video. A long source is split into as many 4:00-6:00 videos as
 * possible, with random whole-second lengths. Duplicate files are rejected.
 */
export async function createUploadJob(
  input: UploadJobInput,
): Promise<{ jobIds: string[] }> {
  const channel = getChannelRecord(input.channelId);
  if (!channel) throw new Error("Channel not found.");
  if (!channel.refresh_token_enc) {
    throw new Error(
      "Connect your YouTube channel in Channels before uploading videos.",
    );
  }
  const hash = (input.sourceHash ?? "").trim().toLowerCase().slice(0, 64);
  if (hash) {
    const duplicate = getDb()
      .prepare(
        "SELECT id FROM jobs WHERE channel_id = ? AND source_hash = ? ORDER BY created_at DESC LIMIT 1",
      )
      .get(input.channelId, hash) as { id: string } | undefined;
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

  const automation = getAutomation(input.channelId);
  const format: VideoFormat = automation.videoFormat === "short" ? "short" : "long";
  const now = Date.now();
  const mediaRoot = getMediaDir();
  const rawExt = path.extname(input.filename).toLowerCase();
  const ext = UPLOAD_EXTENSIONS.has(rawExt) ? rawExt : ".mp4";
  const relativeSourcePath = `sources/${hash || newJobId()}${ext}`;
  await mkdir(path.join(mediaRoot, "sources"), { recursive: true });
  await rename(input.tempPath, path.join(mediaRoot, relativeSourcePath));

  const parts = planSplitParts(info.duration, format, now);
  const recentJobs = listJobs(input.channelId, 8);
  const topic = input.topic?.trim() || input.filename;
  const insert = getDb().prepare(
    `INSERT INTO jobs (
      id, channel_id, title, topic, description, tags, scenes, metadata, status, progress,
      stage_label, scheduled_for, privacy_status, format, provider, provider_request_ids,
      source, source_path, source_hash, part_index, part_count, part_start, part_end,
      duration_seconds, attempts, trigger_source, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, '[]', ?, 'queued', 5, 'Queued for auto-edit', ?, ?, ?, 'FFmpeg auto-edit', '[]', 'upload', ?, ?, ?, ?, ?, ?, ?, 0, 'upload', ?, ?)`,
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
      input.channelId,
      title,
      topic.slice(0, 180),
      description,
      JSON.stringify(plan.tags),
      JSON.stringify(metadataFromPlan(plan)),
      0,
      automation.privacyStatus,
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
      `SEO package drafted · ${plan.seo.score}/100 · ${plan.tags.length} tags · ${plan.chapters.length} chapters`,
      "info",
      now + 1,
    );
    jobIds.push(jobId);
  }
  return { jobIds };
}

function hasActiveJob(channelId: string): boolean {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS count FROM jobs WHERE channel_id = ? AND status IN (${ACTIVE_JOB_STATUSES.map(() => "?").join(",")})`,
    )
    .get(channelId, ...ACTIVE_JOB_STATUSES) as { count: number } | undefined;
  return Boolean(row && row.count > 0);
}

/** Creates jobs for every automation whose next slot has arrived. */
export function enqueueDueJobs(now = Date.now()): number {
  const due = getDb()
    .prepare(
      `SELECT a.channel_id AS channel_id, a.next_run_at AS next_run_at,
              c.token_status AS token_status,
              c.refresh_token_enc AS refresh_token_enc
       FROM automations a JOIN channels c ON c.id = a.channel_id
       WHERE a.enabled = 1 AND a.next_run_at IS NOT NULL AND a.next_run_at <= ?
       ORDER BY a.next_run_at ASC`,
    )
    .all(now) as unknown as {
    channel_id: string;
    next_run_at: number;
    token_status: string;
    refresh_token_enc: string | null;
  }[];

  let created = 0;
  for (const row of due) {
    if (hasActiveJob(row.channel_id)) continue;
    if (row.token_status !== "ok" || !row.refresh_token_enc) {
      // Leave the slot due so it runs after the creator reconnects the channel.
      continue;
    }

    const automation = getAutomation(row.channel_id);
    try {
      const jobId = enqueueJob(row.channel_id, {
        triggerSource: "schedule",
        scheduledFor: row.next_run_at,
      });
      const next = computeNextRunTimes(
        automation.publishDays,
        automation.publishTimes,
        automation.timezone,
        Math.max(now, row.next_run_at) + 1_000,
      );
      getDb()
        .prepare("UPDATE automations SET next_run_at = ?, updated_at = ? WHERE channel_id = ?")
        .run(next, Date.now(), row.channel_id);
      addJobEvent(jobId, "schedule", "Scheduled publishing slot reached", "info", now + 2);
      created += 1;
    } catch (error) {
      console.error(`[pipeline] Could not create scheduled job for ${row.channel_id}:`, error);
      const next = computeNextRunTimes(
        automation.publishDays,
        automation.publishTimes,
        automation.timezone,
        now + 1_000,
      );
      getDb()
        .prepare("UPDATE automations SET next_run_at = ?, updated_at = ? WHERE channel_id = ?")
        .run(next, Date.now(), row.channel_id);
    }
  }
  return created;
}

/** Atomically moves the oldest due queued job into a rendering state. */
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
      "UPDATE jobs SET status = 'generating', progress = 10, stage_label = 'Preparing render', updated_at = ? WHERE id = ? AND status = 'queued'",
    )
    .run(Date.now(), row.id);
  return Number(result.changes) === 1 ? row.id : null;
}

/** Fails jobs that were mid-render when the previous server process stopped. */
export function recoverStaleJobs(now = Date.now()): number {
  const cutoff = now - 5 * 60 * 1000;
  const stale = getDb()
    .prepare(
      "SELECT id, progress, status, source, media_path FROM jobs WHERE status IN ('scripting', 'generating', 'uploading') AND updated_at < ?",
    )
    .all(cutoff) as unknown as {
    id: string;
    progress: number;
    status: string;
    source: string;
    media_path: string | null;
  }[];
  for (const job of stale) {
    if (job.status === "uploading" && job.source === "upload" && job.media_path) {
      updateJob(job.id, {
        status: "ready",
        progress: 100,
        stageLabel: "Ready — upload interrupted, press upload again",
        error: "The server restarted during the upload. The edited video is still ready.",
      });
      addJobEvent(
        job.id,
        "error",
        "Server restarted during the YouTube upload. The video is back in Ready.",
        "warning",
      );
      continue;
    }
    updateJob(job.id, {
      status: "failed",
      stageLabel: "Needs attention",
      error: "The server restarted during this render. Retry the job to try again.",
    });
    addJobEvent(
      job.id,
      "error",
      "Server restarted during render. The job can be retried.",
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

async function runRealJob(job: Job, channel: RawChannelRow): Promise<void> {
  const automation = getAutomation(job.channelId);
  if (!isPixazoConfigured()) {
    throw new Error(
      "Pixazo is not configured. Add your Pixazo API key in Channels → Setup to render real videos.",
    );
  }
  if (!channel.refresh_token_enc) {
    throw new Error("This channel is not connected to YouTube. Reconnect it in Channels.");
  }
  if (job.scenes.length === 0) {
    throw new Error("This job has no storyboard scenes. Create a new video instead.");
  }

  const aspectRatio = job.format === "short" ? "9:16" : "16:9";
  const sceneCount = job.scenes.length;
  updateJob(job.id, {
    status: "generating",
    progress: 12,
    stageLabel: `Submitting ${sceneCount} scene${sceneCount === 1 ? "" : "s"}`,
    error: null,
    attempts: job.attempts + 1,
  });
  addJobEvent(
    job.id,
    "render",
    `${job.provider} is rendering ${sceneCount} scene${sceneCount === 1 ? "" : "s"} in ${aspectRatio}`,
    "info",
  );

  const submissions = await Promise.all(
    job.scenes.map((scene) =>
      submitVideo({
        prompt: scene.visualPrompt,
        duration: scene.duration,
        aspectRatio,
      }),
    ),
  );
  const requestIds = submissions.map((item) => item.requestId);
  updateJob(job.id, {
    providerRequestIds: requestIds,
    progress: 18,
    stageLabel: "Rendering scenes",
  });
  addJobEvent(
    job.id,
    "render",
    `${job.provider} accepted the render · ${sceneCount} scene${sceneCount === 1 ? "" : "s"} queued`,
    "info",
  );

  const mediaDir = path.join(getMediaDir(), job.id);
  await mkdir(mediaDir, { recursive: true });
  let completed = 0;
  let lastStatusWrite = 0;

  const clips = await Promise.all(
    requestIds.map(async (requestId, index) => {
      const { mediaUrl } = await waitForVideo(requestId, {
        onStatus: (status) => {
          const now = Date.now();
          if (now - lastStatusWrite > 25_000) {
            lastStatusWrite = now;
            updateJob(job.id, {
              stageLabel: `Rendering scenes · ${completed}/${sceneCount} ready${
                status === "PROCESSING" ? " · model working" : ""
              }`,
            });
          }
        },
      });
      const clipPath = path.join(mediaDir, `scene-${index + 1}.mp4`);
      await downloadToFile(mediaUrl, clipPath);
      completed += 1;
      const percent = 20 + Math.round((completed / sceneCount) * 46);
      updateJob(job.id, {
        progress: percent,
        stageLabel:
          completed === sceneCount
            ? "Compositing video"
            : `Rendering scenes · ${completed}/${sceneCount} ready`,
      });
      addJobEvent(
        job.id,
        "render",
        `Scene ${index + 1} of ${sceneCount} downloaded`,
        "info",
      );
      return clipPath;
    }),
  );

  const finalPath = path.join(mediaDir, "video.mp4");
  if (clips.length === 1) {
    await copyFile(clips[0], finalPath);
  } else {
    if (!(await ffmpegAvailable())) {
      throw new Error(
        "FFmpeg is required to join the rendered scenes, but it was not found. Install FFmpeg or set FFMPEG_PATH.",
      );
    }
    await concatVideos(clips, finalPath);
  }
  updateJob(job.id, { progress: 70, stageLabel: "Compositing video" });
  addJobEvent(
    job.id,
    "render",
    `Assembled ${sceneCount} scene${sceneCount === 1 ? "" : "s"} into one ${
      job.format === "short" ? "vertical" : "widescreen"
    } video`,
    "info",
  );

  let thumbnailPath: string | null = null;
  if (await ffmpegAvailable()) {
    try {
      await extractThumbnail(finalPath, path.join(mediaDir, "thumbnail.jpg"));
      thumbnailPath = `${job.id}/thumbnail.jpg`;
    } catch (error) {
      addJobEvent(
        job.id,
        "render",
        `Thumbnail generation skipped: ${errorText(error)}`,
        "warning",
      );
    }
  }

  let durationSeconds = job.scenes.reduce((sum, scene) => sum + scene.duration, 0);
  const probed = await probeDuration(finalPath);
  if (probed > 0) durationSeconds = Math.round(probed);

  await publishRenderedVideo(job, automation, {
    finalPath,
    mediaDir,
    thumbnailPath,
    durationSeconds,
    containsSyntheticMedia: true,
    thumbnailLabel: "Custom thumbnail set from the opening scene",
  });
}

interface PublishOptions {
  finalPath: string;
  mediaDir: string;
  thumbnailPath: string | null;
  durationSeconds: number;
  containsSyntheticMedia: boolean;
  thumbnailLabel: string;
}

/** Marks the edited MP4 as a preview, uploads it to YouTube and publishes the job. */
async function publishRenderedVideo(
  job: Job,
  automation: Automation,
  options: PublishOptions,
): Promise<void> {
  const current = getJob(job.id) ?? job;
  const { finalPath, mediaDir, thumbnailPath, durationSeconds } = options;
  updateJob(job.id, {
    mediaPath: `${job.id}/video.mp4`,
    thumbnailPath,
    durationSeconds,
    progress: 77,
    stageLabel: "Uploading to YouTube",
    status: "uploading",
  });
  addJobEvent(
    job.id,
    "upload",
    `Uploading to YouTube as ${current.privacyStatus} · title, description and tags attached`,
    "info",
  );

  const uploaded = await uploadVideo({
    channelId: job.channelId,
    filePath: finalPath,
    title: current.title,
    description: current.description,
    tags: current.tags,
    categoryId: automation.categoryId,
    privacyStatus: current.privacyStatus as PrivacyStatus,
    madeForKids: automation.madeForKids,
    notifySubscribers: automation.notifySubscribers,
    containsSyntheticMedia: options.containsSyntheticMedia,
  });

  if (thumbnailPath) {
    try {
      await setVideoThumbnail(
        job.channelId,
        uploaded.videoId,
        path.join(mediaDir, "thumbnail.jpg"),
      );
      addJobEvent(job.id, "upload", options.thumbnailLabel, "info");
    } catch (error) {
      addJobEvent(
        job.id,
        "upload",
        `Video uploaded, but the custom thumbnail was skipped: ${errorText(error)}`,
        "warning",
      );
    }
  }

  updateJob(job.id, {
    status: "published",
    progress: 100,
    stageLabel:
      current.privacyStatus === "public"
        ? "Published to YouTube"
        : `Uploaded as ${current.privacyStatus}`,
    youtubeVideoId: uploaded.videoId,
    youtubeUrl: uploaded.url,
    publishedAt: Date.now(),
  });
  addJobEvent(job.id, "publish", `Published to YouTube · ${uploaded.url}`, "success");

  // Refresh analytics and the coach after a successful upload. A failure here
  // must never turn a successful publish into a failed job.
  void syncChannelAnalytics(job.channelId).catch((error) => {
    console.warn("[pipeline] Post-publish analytics sync failed:", error);
  });
}

/** Auto-edit path for a screen recording: edit, write SEO, keep it ready. */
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
    stageLabel: "Writing SEO package",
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
    `SEO package ready · “${plan.title}” · ${plan.seo.score}/100 · ${plan.tags.length} tags · ${plan.chapters.length} chapters`,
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
    stageLabel: "Ready — press upload when you want",
    thumbnailPath,
    mediaPath: `${job.id}/video.mp4`,
    durationSeconds,
    error: null,
  });
  addJobEvent(
    job.id,
    "publish",
    "Saved in Ready. Nothing is uploaded to YouTube until you press the upload button.",
    "info",
  );

  return finalPath;
}

async function runUploadJob(job: Job, channel: RawChannelRow): Promise<void> {
  if (!channel.refresh_token_enc) {
    throw new Error("This channel is not connected to YouTube. Reconnect it in Channels.");
  }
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

/** Moves a Ready video into the uploading state exactly once. */
export function claimReadyForUpload(jobId: string): Job | null {
  const job = getJob(jobId);
  if (!job || job.status !== "ready") return null;
  const result = getDb()
    .prepare(
      "UPDATE jobs SET status = 'uploading', progress = 82, stage_label = 'Uploading to YouTube', error = NULL, updated_at = ? WHERE id = ? AND status = 'ready'",
    )
    .run(Date.now(), jobId);
  if (Number(result.changes) !== 1) return null;
  addJobEvent(
    jobId,
    "upload",
    `Uploading to YouTube as ${job.privacyStatus} · title, description and tags attached`,
    "info",
  );
  return getJob(jobId) ?? null;
}

/** Uploads a claimed Ready video to YouTube. Never runs on its own. */
export async function uploadClaimedJob(jobId: string): Promise<void> {
  const job = getJob(jobId);
  if (!job) return;
  const mediaDir = path.join(getMediaDir(), job.id);
  const finalPath = path.join(mediaDir, "video.mp4");

  // If the rendered file is gone (for example after a server restart on an
  // ephemeral disk) but the original recording is still on disk, re-render it
  // automatically instead of failing. Otherwise report a clear, actionable error.
  let currentJob = job;
  try {
    const fileStat = await stat(finalPath);
    if (fileStat.size < 1000) throw new Error("empty");
    if (!currentJob.mediaPath) throw new Error("missing");
  } catch {
    const channel = getChannelRecord(currentJob.channelId);
    const mediaRoot = path.resolve(getMediaDir());
    const sourcePath = currentJob.sourcePath
      ? path.resolve(mediaRoot, currentJob.sourcePath)
      : null;
    let sourceOk = false;
    if (sourcePath && sourcePath.startsWith(mediaRoot + path.sep)) {
      try {
        const sourceStat = await stat(sourcePath);
        sourceOk = sourceStat.size >= 1000;
      } catch {
        sourceOk = false;
      }
    }
    if (!sourceOk || !channel) {
      updateJob(currentJob.id, {
        status: "ready",
        progress: 100,
        stageLabel: "Ready — upload failed, press upload to try again",
        error:
          "The edited video and its original recording are no longer on disk. This usually happens after a server restart on Render. Please re-upload the recording.",
      });
      addJobEvent(
        currentJob.id,
        "error",
        "Upload failed: The edited video and its original recording are no longer on disk. Please re-upload the recording.",
        "error",
      );
      return;
    }
    addJobEvent(
      currentJob.id,
      "edit",
      "Rendered file missing; re-rendering from the saved recording before upload.",
      "warning",
    );
    try {
      await renderUploadJob(currentJob, channel);
    } catch (renderError) {
      const renderMessage = errorText(renderError);
      updateJob(currentJob.id, {
        status: "ready",
        progress: 100,
        stageLabel: "Ready — upload failed, press upload to try again",
        error: renderMessage,
      });
      addJobEvent(currentJob.id, "error", `Upload failed: ${renderMessage}`, "error");
      return;
    }
    const refreshed = getJob(currentJob.id);
    if (refreshed) currentJob = refreshed;
    // Restore the uploading state that claimReadyForUpload set, since render reset it.
    updateJob(currentJob.id, {
      status: "uploading",
      progress: 82,
      stageLabel: "Uploading to YouTube",
      error: null,
    });
  }

  const mediaDir2 = path.join(getMediaDir(), currentJob.id);
  const finalPath2 = path.join(mediaDir2, "video.mp4");
  // Verify the rendered file is really on disk; if not, try one more re-render
  // (covers the rare case where the first re-render did not persist the file).
  let fileOk = false;
  try {
    const stat2 = await stat(finalPath2);
    fileOk = stat2.size >= 1000;
  } catch {
    fileOk = false;
  }
  if (!fileOk) {
    const channel2 = getChannelRecord(currentJob.channelId);
    const mediaRoot2 = path.resolve(getMediaDir());
    const sourcePath2 = currentJob.sourcePath
      ? path.resolve(mediaRoot2, currentJob.sourcePath)
      : null;
    let sourceOk2 = false;
    if (sourcePath2 && sourcePath2.startsWith(mediaRoot2 + path.sep)) {
      try {
        const s = await stat(sourcePath2);
        sourceOk2 = s.size >= 1000;
      } catch {
        sourceOk2 = false;
      }
    }
    console.error(
      `[upload] missing rendered file for ${currentJob.id}; finalPath=${finalPath2} sourceOk=${sourceOk2} sourcePath=${sourcePath2}`,
    );
    if (sourceOk2 && channel2) {
      try {
        await renderUploadJob(currentJob, channel2);
        const refreshed2 = getJob(currentJob.id);
        if (refreshed2) currentJob = refreshed2;
        updateJob(currentJob.id, { status: "uploading", progress: 82, stageLabel: "Uploading to YouTube", error: null });
      } catch (renderError) {
        const renderMessage = errorText(renderError);
        updateJob(currentJob.id, { status: "ready", progress: 100, stageLabel: "Ready — upload failed, press upload to try again", error: renderMessage });
        addJobEvent(currentJob.id, "error", `Upload failed: ${renderMessage}`, "error");
        return;
      }
    } else {
      updateJob(currentJob.id, {
        status: "ready",
        progress: 100,
        stageLabel: "Ready — upload failed, press upload to try again",
        error: `The edited video file is missing on disk (path: ${finalPath2}). Re-upload the recording.`,
      });
      addJobEvent(currentJob.id, "error", `Upload failed: The edited video file is missing on disk. Re-upload the recording.`, "error");
      return;
    }
    // re-check
    try {
      const stat3 = await stat(finalPath2);
      if (stat3.size < 1000) throw new Error("empty");
    } catch {
      updateJob(currentJob.id, { status: "ready", progress: 100, stageLabel: "Ready — upload failed, press upload to try again", error: `The edited video file is missing on disk (path: ${finalPath2}).` });
      addJobEvent(currentJob.id, "error", `Upload failed: The edited video file is missing on disk.`, "error");
      return;
    }
  }

  const automation = getAutomation(currentJob.channelId);
  try {
  const uploaded = await uploadVideo({
      channelId: currentJob.channelId,
      filePath: finalPath2,
      title: currentJob.title,
      description: currentJob.description,
      tags: currentJob.tags,
      categoryId: automation.categoryId,
      privacyStatus: currentJob.privacyStatus as PrivacyStatus,
      madeForKids: automation.madeForKids,
      notifySubscribers: automation.notifySubscribers,
      containsSyntheticMedia: false,
    });
    if (currentJob.thumbnailPath) {
      try {
        await setVideoThumbnail(currentJob.channelId, uploaded.videoId, path.join(mediaDir2, "thumbnail.jpg"));
        addJobEvent(currentJob.id, "upload", "Custom thumbnail set from the edited video", "info");
      } catch (error) {
        addJobEvent(
          currentJob.id,
          "upload",
          `Video uploaded, but the custom thumbnail was skipped: ${errorText(error)}`,
          "warning",
        );
      }
    }
    updateJob(currentJob.id, {
      status: "published",
      progress: 100,
      stageLabel:
        currentJob.privacyStatus === "public"
          ? "Published to YouTube"
          : `Uploaded as ${currentJob.privacyStatus}`,
      youtubeVideoId: uploaded.videoId,
      youtubeUrl: uploaded.url,
      publishedAt: Date.now(),
      error: null,
    });
    addJobEvent(currentJob.id, "publish", `Published to YouTube · ${uploaded.url}`, "success");
    void syncChannelAnalytics(currentJob.channelId).catch((error) => {
      console.warn("[pipeline] Post-publish analytics sync failed:", error);
    });
  } catch (error) {
    const message = errorText(error);
    updateJob(currentJob.id, {
      status: "ready",
      progress: 100,
      stageLabel: "Ready — upload failed, press upload to try again",
      error: message,
    });
    addJobEvent(currentJob.id, "error", `Upload failed: ${message}`, "error");
  }
}

/** Runs one job end to end. Caller must have claimed it from the queue first. */
export async function runJob(jobId: string): Promise<void> {
  const job = getJob(jobId);
  if (!job) return;
  const channel = getChannelRecord(job.channelId);
  if (!channel) return;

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
      await runRealJob(job, channel);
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

export function jobsForChannel(channelId: string): {
  active: Job[];
  history: Job[];
} {
  const jobs = listJobs(channelId, 60);
  return {
    active: jobs
      .filter((job) => isActiveJob(job.status))
      .sort((a, b) => a.createdAt - b.createdAt),
    history: jobs.filter((job) => !isActiveJob(job.status)),
  };
}

export function formatJobFormat(format: VideoFormat): string {
  return format === "short" ? "Shorts · 9:16" : "Long-form · 16:9";
}
