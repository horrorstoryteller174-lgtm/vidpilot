"use server";

import { rm } from "node:fs/promises";
import path from "node:path";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { getMediaDir } from "@/lib/crypto";
import {
  addJobEvent,
  getActiveChannel,
  getAutomation,
  getChannel,
  getCoachAction,
  getJob,
  isActiveJob,
  saveAutomation,
  setActiveChannel,
  type AutomationInput,
} from "@/lib/data";
import {
  clearGoogleCredentials,
  clearPixazoKey,
  getSavedGoogleSecret,
  normalizeGoogleClientId,
  saveGoogleCredentials,
  savePixazoKey,
} from "@/lib/credentials";
import {
  claimReadyForUpload,
  enqueueJob,
  requeueJob,
  updateJob,
  uploadClaimedJob,
} from "@/lib/pipeline";
import { tick } from "@/lib/worker";
import { syncChannelAnalytics } from "@/lib/analytics";
import {
  revokeChannelToken,
  updateVideoMetadata,
  YouTubeError,
} from "@/lib/youtube";
import { evaluateSeo } from "@/lib/planner";
import { safeTimeZone, sortDays, sortTimes } from "@/lib/schedule";
import { getChannelMonitor } from "@/lib/monitor";
import { getNicheTrends } from "@/lib/trends";
import { YOUTUBE_CATEGORIES, TONES } from "@/lib/settings";
import type { FormState } from "@/lib/form-types";
import type { Automation, Chapter, JobMetadata } from "@/lib/types";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function checked(formData: FormData, key: string): boolean {
  return formData.get(key) === "on" || formData.get(key) === "true";
}

function safeNext(value: string, fallback: string): string {
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  return value;
}

function revalidateWorkspace(): void {
  revalidatePath("/", "layout");
}

function automationToInput(automation: Automation): AutomationInput {
  return {
    enabled: automation.enabled,
    niche: automation.niche,
    audience: automation.audience,
    tone: automation.tone,
    videoFormat: automation.videoFormat,
    publishDays: automation.publishDays,
    publishTime: automation.publishTime,
    publishTimes: automation.publishTimes,
    timezone: automation.timezone,
    privacyStatus: automation.privacyStatus,
    categoryId: automation.categoryId,
    focusKeyword: automation.focusKeyword,
    madeForKids: automation.madeForKids,
    notifySubscribers: automation.notifySubscribers,
  };
}

export async function createVideoNowAction(formData: FormData): Promise<void> {
  const channel = getChannel(text(formData, "channelId")) ?? getActiveChannel();
  if (!channel) redirect("/channels?error=no_channel");
  const topic = text(formData, "topic").slice(0, 100);
  let jobId: string;
  try {
    jobId = enqueueJob(channel.id, {
      triggerSource: "manual",
      topicOverride: topic || undefined,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the video.";
    redirect(`/pipeline?error=${encodeURIComponent(message.slice(0, 160))}`);
  }
  revalidateWorkspace();
  redirect(`/pipeline/${jobId}?notice=created`);
}

export async function saveAutomationAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const channelId = text(formData, "channelId");
  const channel = getChannel(channelId);
  if (!channel) {
    return { ok: false, message: "Channel not found.", ts: Date.now() };
  }

  const niche = text(formData, "niche");
  const publishDays = sortDays(
    formData
      .getAll("publishDays")
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value >= 0 && value <= 6),
  );
  const rawTimes = formData
    .getAll("publishTimes")
    .filter((value): value is string => typeof value === "string");
  const publishTimes = sortTimes(
    rawTimes.length > 0 ? rawTimes : [text(formData, "publishTime")],
  );
  const publishTime = publishTimes[0] ?? "";
  const timezone = safeTimeZone(text(formData, "timezone"));
  const tone = TONES.includes(text(formData, "tone")) ? text(formData, "tone") : TONES[0];
  const categoryId = YOUTUBE_CATEGORIES.some((item) => item.id === text(formData, "categoryId"))
    ? text(formData, "categoryId")
    : "27";
  const privacyRaw = text(formData, "privacyStatus");
  const privacyStatus = ["public", "private", "unlisted"].includes(privacyRaw)
    ? (privacyRaw as AutomationInput["privacyStatus"])
    : "public";
  const videoFormat = text(formData, "videoFormat") === "short" ? "short" : "long";

  if (niche.length < 3) {
    return {
      ok: false,
      message: "Add a short description of your niche (at least 3 characters).",
      ts: Date.now(),
    };
  }
  if (niche.length > 180) {
    return { ok: false, message: "Keep the niche under 180 characters.", ts: Date.now() };
  }
  if (publishDays.length === 0) {
    return {
      ok: false,
      message: "Pick at least one publishing day.",
      ts: Date.now(),
    };
  }
  if (publishTimes.length === 0) {
    return {
      ok: false,
      message: "Add at least one upload time. It must look like 17:00.",
      ts: Date.now(),
    };
  }
  if (publishTimes.length > 6) {
    return {
      ok: false,
      message: "Keep it to 6 uploads per day or fewer.",
      ts: Date.now(),
    };
  }

  try {
    const saved = saveAutomation(channel.id, {
      enabled: checked(formData, "enabled"),
      niche,
      audience: text(formData, "audience").slice(0, 180),
      tone,
      videoFormat,
      publishDays,
      publishTime,
      publishTimes,
      timezone,
      privacyStatus,
      categoryId,
      focusKeyword: text(formData, "focusKeyword").slice(0, 60),
      madeForKids: checked(formData, "madeForKids"),
      notifySubscribers: checked(formData, "notifySubscribers"),
    });
    revalidateWorkspace();
    return {
      ok: true,
      message: saved.enabled
        ? "Automation saved. The next video is on the schedule."
        : "Automation saved. Autopilot is paused.",
      ts: Date.now(),
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not save automation.",
      ts: Date.now(),
    };
  }
}

export async function runDueJobsAction(): Promise<void> {
  await tick();
  revalidateWorkspace();
  redirect("/pipeline?notice=worker_checked");
}

export async function saveGoogleKeysAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const rawClientId = text(formData, "clientId");
  const clientId = normalizeGoogleClientId(rawClientId);
  const clientSecretInput = text(formData, "clientSecret");

  if (!clientId) {
    return {
      ok: false,
      message: "Enter the OAuth Client ID from Google Cloud Console.",
      ts: Date.now(),
    };
  }
  if (!/^[0-9A-Za-z_-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
    return {
      ok: false,
      message:
        "That does not look like a Google OAuth Client ID. It ends with .apps.googleusercontent.com.",
      ts: Date.now(),
    };
  }
  const clientSecret = clientSecretInput || getSavedGoogleSecret();
  if (!clientSecret) {
    return {
      ok: false,
      message: "Enter the OAuth Client Secret too.",
      ts: Date.now(),
    };
  }

  try {
    saveGoogleCredentials(clientId.slice(0, 200), clientSecret.slice(0, 300));
    revalidateWorkspace();
    return {
      ok: true,
      message: "Google keys saved. Click Connect YouTube channel and sign in with Google.",
      ts: Date.now(),
    };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not save the Google keys.",
      ts: Date.now(),
    };
  }
}

export async function clearGoogleKeysAction(): Promise<void> {
  clearGoogleCredentials();
  revalidateWorkspace();
  redirect("/channels?notice=google_keys_removed");
}

export async function savePixazoKeyAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const apiKey = text(formData, "apiKey");
  if (!apiKey) {
    return {
      ok: false,
      message: "Paste your Pixazo subscription key.",
      ts: Date.now(),
    };
  }
  if (apiKey.length < 8) {
    return {
      ok: false,
      message: "That key looks too short. Copy the full subscription key from Pixazo.",
      ts: Date.now(),
    };
  }

  try {
    savePixazoKey(apiKey.slice(0, 300));
    revalidateWorkspace();
    return { ok: true, message: "Pixazo key saved.", ts: Date.now() };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Could not save the Pixazo key.",
      ts: Date.now(),
    };
  }
}

export async function clearPixazoKeyAction(): Promise<void> {
  clearPixazoKey();
  revalidateWorkspace();
  redirect("/channels?notice=pixazo_key_removed");
}

export async function refreshAnalyticsAction(formData: FormData): Promise<void> {
  const channel = getChannel(text(formData, "channelId")) ?? getActiveChannel();
  if (!channel) redirect("/channels?error=no_channel");
  try {
    await syncChannelAnalytics(channel.id);
    revalidateWorkspace();
    redirect("/analytics?notice=analytics_refreshed");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Analytics refresh failed.";
    redirect(`/analytics?error=${encodeURIComponent(message.slice(0, 180))}`);
  }
}

export async function applyCoachActionAction(formData: FormData): Promise<void> {
  const action = getCoachAction(text(formData, "actionId"));
  if (!action) redirect("/coach?error=Action not found.");
  if (action.status !== "recommended") redirect("/coach?notice=already_handled");

  const channel = getChannel(action.channelId);
  const automation = getAutomation(action.channelId);
  const now = Date.now();

  if (action.kind === "experiment") {
    let jobId: string;
    try {
      jobId = enqueueJob(action.channelId, {
        triggerSource: "coach",
        topicOverride: action.payload.topic || action.title,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not start the experiment.";
      redirect(`/coach?error=${encodeURIComponent(message.slice(0, 160))}`);
    }
    getDb()
      .prepare(
        "UPDATE coach_actions SET status = 'applied', applied_at = ?, updated_at = ? WHERE id = ?",
      )
      .run(now, now, action.id);
    revalidateWorkspace();
    redirect(`/pipeline/${jobId}?notice=coach`);
  }

  const input = automationToInput(automation);
  let appliedLabel = "Applied to automation";
  if (action.kind === "format") {
    input.videoFormat = action.payload.format === "short" ? "short" : "long";
    appliedLabel = `Next uploads will use ${input.videoFormat === "short" ? "9:16 Shorts" : "16:9 long-form"}`;
  } else if (action.kind === "focus") {
    if (!action.payload.focus) redirect("/coach?error=This action has no focus topic.");
    input.focusKeyword = action.payload.focus.slice(0, 60);
    appliedLabel = `Focus keyword set to “${input.focusKeyword}”`;
  } else if (action.kind === "cadence") {
    if (!action.payload.days || action.payload.days.length === 0) {
      redirect("/coach?error=This action has no schedule.");
    }
    input.publishDays = sortDays(action.payload.days);
    appliedLabel = `Schedule updated to ${input.publishDays.length} uploads per week`;
  } else if (action.kind === "seo") {
    appliedLabel = "SEO review marked as complete";
  }

  if (!channel) redirect("/channels?error=no_channel");
  saveAutomation(channel.id, input);
  getDb()
    .prepare(
      "UPDATE coach_actions SET status = 'applied', applied_at = ?, updated_at = ? WHERE id = ?",
    )
    .run(now, now, action.id);
  revalidateWorkspace();
  redirect(`/coach?notice=applied&detail=${encodeURIComponent(appliedLabel)}`);
}

export async function dismissCoachActionAction(formData: FormData): Promise<void> {
  const action = getCoachAction(text(formData, "actionId"));
  if (!action) redirect("/coach?error=Action not found.");
  if (action.status === "recommended") {
    getDb()
      .prepare(
        "UPDATE coach_actions SET status = 'dismissed', updated_at = ? WHERE id = ?",
      )
      .run(Date.now(), action.id);
  }
  revalidateWorkspace();
  redirect("/coach?notice=dismissed");
}

function parseChapters(description: string): Chapter[] {
  const chapters: Chapter[] = [];
  for (const line of description.split(/\r?\n/)) {
    const match = /^(\d{1,2}:\d{2})\s+(.+)$/.exec(line.trim());
    if (match) chapters.push({ time: match[1], label: match[2].trim() });
  }
  return chapters;
}

export async function saveJobMetadataAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const jobId = text(formData, "jobId");
  const job = getJob(jobId);
  if (!job) return { ok: false, message: "Job not found.", ts: Date.now() };
  if (isActiveJob(job.status)) {
    return {
      ok: false,
      message: "Wait for the current render to finish before editing the metadata.",
      ts: Date.now(),
    };
  }

  const channel = getChannel(job.channelId);
  const title = text(formData, "title");
  const description = text(formData, "description");
  const tags = formData
    .getAll("tagsText")
    .flatMap((value) => (typeof value === "string" ? value.split(/[,\n]/) : []))
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, 20);

  if (title.length < 3) {
    return { ok: false, message: "Title must be at least 3 characters.", ts: Date.now() };
  }
  if (title.length > 100) {
    return { ok: false, message: "YouTube titles can be at most 100 characters.", ts: Date.now() };
  }
  if (description.length > 5000) {
    return {
      ok: false,
      message: "YouTube descriptions can be at most 5,000 characters.",
      ts: Date.now(),
    };
  }
  if (tags.length === 0) {
    return { ok: false, message: "Add at least one tag.", ts: Date.now() };
  }

  const hashtags = Array.from(
    new Set(description.match(/#[A-Za-z0-9_]+/g) ?? job.metadata.hashtags),
  ).slice(0, 6);
  const chapters = job.format === "long" ? parseChapters(description) : [];
  const keyword = job.metadata.seo.keyword || job.topic || job.title.toLowerCase();
  const seo = evaluateSeo({
    title,
    description,
    tags,
    hashtags,
    chapters,
    format: job.format,
    keyword,
  });
  const metadata: JobMetadata = {
    ...job.metadata,
    hashtags,
    chapters,
    seo: { ...seo, keyword },
  };

  let pushedToYouTube = false;
  const automation = getAutomation(job.channelId);
  if (channel && job.youtubeVideoId && job.status === "published") {
    try {
      await updateVideoMetadata(job.channelId, job.youtubeVideoId, {
        title,
        description,
        tags,
        categoryId: automation.categoryId,
      });
      pushedToYouTube = true;
    } catch (error) {
      const message =
        error instanceof YouTubeError
          ? error.message
          : "YouTube could not update the metadata.";
      return {
        ok: false,
        message: `${message} Your local edits were not saved.`,
        ts: Date.now(),
      };
    }
  }

  updateJob(job.id, { title, description, tags, metadata });
  addJobEvent(
    job.id,
    "seo",
    pushedToYouTube
      ? `Title, description and tags updated on YouTube · SEO ${seo.score}/100`
      : `Metadata saved · SEO ${seo.score}/100 · ${tags.length} tags`,
    "info",
  );
  revalidateWorkspace();
  return {
    ok: true,
    message: pushedToYouTube
      ? "Saved locally and pushed to YouTube."
      : "Metadata saved. The new SEO score is shown below.",
    ts: Date.now(),
  };
}

export async function retryJobAction(formData: FormData): Promise<void> {
  const jobId = text(formData, "jobId");
  const job = getJob(jobId);
  if (!job) redirect("/pipeline?error=Job not found.");
  if (isActiveJob(job.status)) redirect(`/pipeline/${jobId}?error=${encodeURIComponent("This job is still running.")}`);
  try {
    requeueJob(job.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not retry the job.";
    redirect(`/pipeline/${jobId}?error=${encodeURIComponent(message.slice(0, 160))}`);
  }
  revalidateWorkspace();
  redirect(`/pipeline/${jobId}?notice=retry`);
}

export async function publishJobAction(formData: FormData): Promise<void> {
  const jobId = text(formData, "jobId");
  const job = getJob(jobId);
  if (!job) redirect("/pipeline?error=Job not found.");
  if (job.status === "published" && job.youtubeUrl) redirect(`/pipeline/${jobId}`);
  if (job.status !== "ready") {
    redirect(`/pipeline/${jobId}?error=${encodeURIComponent("This video is not ready to upload yet.")}`);
  }
  const claimed = claimReadyForUpload(jobId);
  if (!claimed) {
    redirect(`/pipeline/${jobId}?error=${encodeURIComponent("This video is already uploading or published.")}`);
  }
  void uploadClaimedJob(jobId).catch((error) => {
    console.error("[publish] Upload failed:", error);
  });
  revalidateWorkspace();
  redirect(`/pipeline/${jobId}?notice=publishing`);
}

export async function deleteJobAction(formData: FormData): Promise<void> {
  const jobId = text(formData, "jobId");
  const job = getJob(jobId);
  if (!job) redirect("/pipeline?error=Job not found.");
  if (isActiveJob(job.status)) {
    redirect(`/pipeline/${jobId}?error=${encodeURIComponent("A running job cannot be deleted.")}`);
  }
  getDb().prepare("DELETE FROM jobs WHERE id = ?").run(job.id);
  try {
    await rm(path.join(getMediaDir(), job.id), { recursive: true, force: true });
  } catch {
    // Render files are disposable; the database record is already gone.
  }
  if (job.sourcePath) {
    try {
      const stillUsed = getDb()
        .prepare("SELECT COUNT(*) AS count FROM jobs WHERE source_path = ?")
        .get(job.sourcePath) as { count: number } | undefined;
      if (!stillUsed || stillUsed.count === 0) {
        const mediaRoot = path.resolve(getMediaDir());
        const sourceFile = path.resolve(mediaRoot, job.sourcePath);
        if (sourceFile.startsWith(mediaRoot + path.sep)) {
          await rm(sourceFile, { force: true });
        }
      }
    } catch {
      // Source cleanup is best effort.
    }
  }
  revalidateWorkspace();
  redirect("/pipeline?notice=deleted");
}

export async function switchChannelAction(formData: FormData): Promise<void> {
  const channelId = text(formData, "channelId");
  const channel = getChannel(channelId);
  if (!channel) redirect("/channels?error=Channel not found.");
  setActiveChannel(channel.id);
  revalidateWorkspace();
  redirect(safeNext(text(formData, "redirectTo"), "/channels"));
}

export async function removeChannelAction(formData: FormData): Promise<void> {
  const channelId = text(formData, "channelId");
  const channel = getChannel(channelId);
  if (!channel) redirect("/channels?error=Channel not found.");

  await revokeChannelToken(channel.id);

  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM channels WHERE id = ?").run(channel.id);
    if (channel.isActive) {
      const next = db
        .prepare("SELECT id FROM channels ORDER BY created_at ASC LIMIT 1")
        .get() as { id: string } | undefined;
      if (next) {
        db.prepare("UPDATE channels SET is_active = 1, updated_at = ? WHERE id = ?").run(
          Date.now(),
          next.id,
        );
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  revalidateWorkspace();
  redirect("/channels?notice=removed");
}

export async function refreshMonitorAction(formData: FormData): Promise<void> {
  const channel = getChannel(text(formData, "channelId")) ?? getActiveChannel();
  if (!channel) redirect("/channels?error=no_channel");
  let syncError: string | null = null;
  try {
    await syncChannelAnalytics(channel.id);
  } catch (error) {
    syncError = error instanceof Error ? error.message : "Analytics refresh failed.";
  }
  const monitor = await getChannelMonitor(channel.id, { force: true });
  revalidateWorkspace();
  if (syncError) {
    redirect(`/analytics?error=${encodeURIComponent(syncError.slice(0, 180))}`);
  }
  if (monitor.error) {
    redirect(`/analytics?error=${encodeURIComponent(monitor.error.slice(0, 180))}`);
  }
  redirect("/analytics?notice=monitor_refreshed");
}

export async function refreshTrendsAction(formData: FormData): Promise<void> {
  const channel = getChannel(text(formData, "channelId")) ?? getActiveChannel();
  if (!channel) redirect("/channels?error=no_channel");
  const data = await getNicheTrends(channel.id, { force: true });
  revalidateWorkspace();
  if (data.error) {
    redirect(`/trends?error=${encodeURIComponent(data.error.slice(0, 180))}`);
  }
  redirect("/trends?notice=trends_refreshed");
}

