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
  extractThumbnail,
  ffmpegAvailable,
  montageVideo,
  probeDuration,
  probeVideoInfo,
} from "./ffmpeg";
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
}

/** Moves an uploaded screen recording into the media folder and queues an auto-montage job. */
export async function createUploadJob(input: UploadJobInput): Promise<string> {
  const channel = getChannelRecord(input.channelId);
  if (!channel) throw new Error("Channel not found.");
  if (!channel.refresh_token_enc) {
    throw new Error(
      "Connect your YouTube channel in Channels before uploading videos.",
    );
  }
  const info = await probeVideoInfo(input.tempPath);
  if (info.duration < 1 || info.width < 16 || info.height < 16) {
    throw new Error("This file is too short or is not a readable video.");
  }

  const automation = getAutomation(input.channelId);
  const format: VideoFormat = automation.videoFormat === "short" ? "short" : "long";
  const now = Date.now();
  const jobId = newJobId();
  const mediaDir = path.join(getMediaDir(), jobId);
  await mkdir(mediaDir, { recursive: true });
  const rawExt = path.extname(input.filename).toLowerCase();
  const ext = UPLOAD_EXTENSIONS.has(rawExt) ? rawExt : ".mp4";
  const relativeSourcePath = `${jobId}/source${ext}`;
  await rename(input.tempPath, path.join(mediaDir, `source${ext}`));

  const recentJobs = listJobs(input.channelId, 8);
  const topic = input.topic?.trim() || input.filename;
  const plan = buildUploadPlan({
    channelTitle: channel.title,
    niche: automation.niche,
    audience: automation.audience,
    tone: automation.tone,
    focusKeyword: automation.focusKeyword,
    videoFormat: format,
    topic,
    durationSeconds: info.duration,
    seed: now + recentJobs.length * 7919,
  });

  getDb()
    .prepare(
      `INSERT INTO jobs (
        id, channel_id, title, topic, description, tags, scenes, metadata, status, progress,
        stage_label, scheduled_for, privacy_status, format, provider, provider_request_ids,
        source, source_path, duration_seconds, attempts, trigger_source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, '[]', ?, 'queued', 5, 'Queued for auto-montage', ?, ?, ?, 'FFmpeg auto-montage', '[]', 'upload', ?, ?, 0, 'upload', ?, ?)`,
    )
    .run(
      jobId,
      input.channelId,
      plan.title,
      topic.slice(0, 180),
      plan.description,
      JSON.stringify(plan.tags),
      JSON.stringify(metadataFromPlan(plan)),
      now,
      automation.privacyStatus,
      format,
      relativeSourcePath,
      Math.round(info.duration),
      now,
      now,
    );

  addJobEvent(
    jobId,
    "idea",
    `Recording received · ${input.filename.slice(0, 120)} · ${formatSeconds(Math.round(info.duration))} source`,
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
  return jobId;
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
  const cutoff = now - 2 * 60 * 1000;
  const stale = getDb()
    .prepare(
      "SELECT id, progress FROM jobs WHERE status IN ('scripting', 'generating', 'uploading') AND updated_at < ?",
    )
    .all(cutoff) as unknown as { id: string; progress: number }[];
  for (const job of stale) {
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

/** Auto-montage path for a screen recording: edit, write SEO, make preview, upload. */
async function runUploadJob(job: Job, channel: RawChannelRow): Promise<void> {
  const automation = getAutomation(job.channelId);
  if (!channel.refresh_token_enc) {
    throw new Error("This channel is not connected to YouTube. Reconnect it in Channels.");
  }
  if (!(await ffmpegAvailable())) {
    throw new Error(
      "FFmpeg is required for auto-montage, but it was not found. Install FFmpeg or set FFMPEG_PATH.",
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

  const mediaDir = path.join(getMediaDir(), job.id);
  await mkdir(mediaDir, { recursive: true });
  const finalPath = path.join(mediaDir, "video.mp4");

  updateJob(job.id, {
    status: "generating",
    progress: 12,
    stageLabel: "Analyzing recording",
    error: null,
    attempts: job.attempts + 1,
  });
  addJobEvent(
    job.id,
    "montage",
    "Analyzing audio to find the lively parts and quiet gaps",
    "info",
  );

  const info = await probeVideoInfo(sourcePath);
  updateJob(job.id, { progress: 22, stageLabel: "Cutting the montage" });
  const result = await montageVideo({
    inputPath: sourcePath,
    outputPath: finalPath,
    format: job.format,
    sourceInfo: info,
  });
  const editedSeconds = Math.max(1, Math.round(result.durationSeconds));
  updateJob(job.id, {
    progress: 62,
    stageLabel: "Writing SEO package",
    durationSeconds: editedSeconds,
    mediaPath: `${job.id}/video.mp4`,
  });
  addJobEvent(
    job.id,
    "montage",
    `Auto-montage ready · ${formatSeconds(editedSeconds)} kept from ${formatSeconds(Math.round(info.duration))} source${
      result.segments.length > 1 ? ` · ${result.segments.length} highlight cuts` : ""
    }${result.removedSeconds > 1 ? ` · ${formatSeconds(Math.round(result.removedSeconds))} removed` : ""}`,
    "success",
  );

  const plan = buildUploadPlan({
    channelTitle: channel.title,
    niche: automation.niche,
    audience: automation.audience,
    tone: automation.tone,
    focusKeyword: automation.focusKeyword,
    videoFormat: job.format,
    topic: job.topic,
    durationSeconds: result.durationSeconds,
    seed: job.createdAt,
  });
  updateJob(job.id, {
    title: plan.title,
    description: plan.description,
    tags: plan.tags,
    metadata: metadataFromPlan(plan),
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
      "montage",
      `Thumbnail generation skipped: ${errorText(error)}`,
      "warning",
    );
  }
  updateJob(job.id, { progress: 72, stageLabel: "Preview ready" });
  const probed = await probeDuration(finalPath);
  const durationSeconds = Math.round(probed > 0 ? probed : result.durationSeconds);
  updateJob(job.id, { durationSeconds });

  await publishRenderedVideo(job, automation, {
    finalPath,
    mediaDir,
    thumbnailPath,
    durationSeconds,
    containsSyntheticMedia: false,
    thumbnailLabel: "Custom thumbnail set from the edited video",
  });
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
