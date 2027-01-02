import { getDb, newId, parseJson } from "./db";
import { computeNextRun, computeNextRunTimes, sortDays, sortTimes } from "./schedule";
import type {
  AnalyticsSnapshot,
  Automation,
  Channel,
  CoachAction,
  CoachActionKind,
  CoachActionStatus,
  CoachPayload,
  Job,
  JobEvent,
  JobMetadata,
  JobStatus,
  PrivacyStatus,
  Scene,
  TriggerSource,
  VideoFormat,
} from "./types";

export { formatDuration } from "./schedule";

export interface RawChannelRow {
  id: string;
  youtube_channel_id: string | null;
  title: string;
  handle: string | null;
  description: string | null;
  thumbnail_url: string | null;
  custom_url: string | null;
  is_demo: number;
  is_active: number;
  token_status: string;
  last_error: string | null;
  access_token_enc: string | null;
  refresh_token_enc: string | null;
  token_expires_at: number | null;
  scopes: string | null;
  subscriber_count: number;
  view_count: number;
  video_count: number;
  uploads_playlist_id: string | null;
  connected_at: number;
  last_synced_at: number | null;
  created_at: number;
  updated_at: number;
}

interface RawAutomationRow {
  channel_id: string;
  enabled: number;
  niche: string;
  audience: string;
  tone: string;
  video_format: string;
  publish_days: string;
  publish_time: string;
  publish_times: string;
  timezone: string;
  privacy_status: string;
  category_id: string;
  focus_keyword: string;
  made_for_kids: number;
  notify_subscribers: number;
  next_run_at: number | null;
  updated_at: number;
}

export interface RawJobRow {
  id: string;
  channel_id: string;
  title: string;
  topic: string;
  description: string;
  tags: string;
  scenes: string;
  metadata: string;
  status: string;
  progress: number;
  stage_label: string;
  scheduled_for: number;
  privacy_status: string;
  format: string;
  provider: string;
  provider_request_ids: string;
  source: string;
  source_path: string | null;
  source_hash: string | null;
  part_index: number;
  part_count: number;
  part_start: number;
  part_end: number;
  media_path: string | null;
  thumbnail_path: string | null;
  youtube_video_id: string | null;
  youtube_url: string | null;
  duration_seconds: number;
  error: string | null;
  attempts: number;
  trigger_source: string;
  created_at: number;
  updated_at: number;
  published_at: number | null;
}

interface RawJobEventRow {
  id: number;
  job_id: string;
  stage: string;
  message: string;
  level: string;
  created_at: number;
}

interface RawCoachActionRow {
  id: string;
  channel_id: string;
  action_key: string;
  kind: string;
  title: string;
  description: string;
  rationale: string;
  impact: string;
  status: string;
  payload: string;
  created_at: number;
  updated_at: number;
  applied_at: number | null;
}

export interface ActivityEntry {
  id: number;
  jobId: string;
  jobTitle: string;
  stage: string;
  message: string;
  level: "info" | "success" | "warning" | "error";
  createdAt: number;
}

export const ACTIVE_JOB_STATUSES: JobStatus[] = [
  "queued",
  "scripting",
  "generating",
  "uploading",
];

export function isActiveJob(status: JobStatus | string): boolean {
  return (ACTIVE_JOB_STATUSES as string[]).includes(status);
}

function mapChannel(row: RawChannelRow): Channel {
  return {
    id: row.id,
    youtubeChannelId: row.youtube_channel_id,
    title: row.title,
    handle: row.handle,
    description: row.description,
    thumbnailUrl: row.thumbnail_url,
    customUrl: row.custom_url,
    isActive: Boolean(row.is_active),
    tokenStatus: row.token_status as Channel["tokenStatus"],
    lastError: row.last_error,
    subscriberCount: row.subscriber_count,
    viewCount: row.view_count,
    videoCount: row.video_count,
    uploadsPlaylistId: row.uploads_playlist_id,
    hasRefreshToken: Boolean(row.refresh_token_enc),
    connectedAt: row.connected_at,
    lastSyncedAt: row.last_synced_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAutomation(row: RawAutomationRow): Automation {
  const parsedTimes = sortTimes((row.publish_times || "").split(","));
  const publishTimes = parsedTimes.length > 0 ? parsedTimes : [row.publish_time || "17:00"];
  return {
    channelId: row.channel_id,
    enabled: Boolean(row.enabled),
    niche: row.niche,
    audience: row.audience,
    tone: row.tone,
    videoFormat: row.video_format === "short" ? "short" : "long",
    publishDays: sortDays(
      row.publish_days
        .split(",")
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value >= 0 && value <= 6),
    ),
    publishTime: publishTimes[0],
    publishTimes,
    timezone: row.timezone,
    privacyStatus: row.privacy_status as PrivacyStatus,
    categoryId: row.category_id,
    focusKeyword: row.focus_keyword,
    madeForKids: Boolean(row.made_for_kids),
    notifySubscribers: Boolean(row.notify_subscribers),
    nextRunAt: row.next_run_at,
    updatedAt: row.updated_at,
  };
}

function mapJob(row: RawJobRow): Job {
  return {
    id: row.id,
    channelId: row.channel_id,
    title: row.title,
    topic: row.topic,
    description: row.description,
    tags: parseJson<string[]>(row.tags, []),
    scenes: parseJson<Scene[]>(row.scenes, []),
    metadata: parseJson<JobMetadata>(row.metadata, {
      hook: "",
      alternateTitles: [],
      hashtags: [],
      chapters: [],
      thumbnailText: "",
      seo: { score: 0, keyword: "", checks: [] },
    }),
    status: row.status as JobStatus,
    progress: row.progress,
    stageLabel: row.stage_label,
    scheduledFor: row.scheduled_for,
    privacyStatus: row.privacy_status as PrivacyStatus,
    format: row.format === "short" ? "short" : "long",
    provider: row.provider,
    providerRequestIds: parseJson<string[]>(row.provider_request_ids, []),
    source: row.source === "upload" ? "upload" : "ai",
    sourcePath: row.source_path,
    sourceHash: row.source_hash,
    partIndex: row.part_index ?? 0,
    partCount: row.part_count ?? 1,
    partStart: row.part_start ?? 0,
    partEnd: row.part_end ?? 0,
    mediaPath: row.media_path,
    thumbnailPath: row.thumbnail_path,
    youtubeVideoId: row.youtube_video_id,
    youtubeUrl: row.youtube_url,
    durationSeconds: row.duration_seconds,
    error: row.error,
    attempts: row.attempts,
    triggerSource: row.trigger_source as TriggerSource,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
  };
}

function mapCoachAction(row: RawCoachActionRow): CoachAction {
  return {
    id: row.id,
    channelId: row.channel_id,
    actionKey: row.action_key,
    kind: row.kind as CoachActionKind,
    title: row.title,
    description: row.description,
    rationale: row.rationale,
    impact: row.impact,
    status: row.status as CoachActionStatus,
    payload: parseJson<CoachPayload>(row.payload, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    appliedAt: row.applied_at,
  };
}

export function listChannels(): Channel[] {
  const rows = getDb()
    .prepare("SELECT * FROM channels ORDER BY is_active DESC, created_at ASC")
    .all() as unknown as RawChannelRow[];
  return rows.map(mapChannel);
}

export function getChannel(channelId: string): Channel | undefined {
  const row = getDb()
    .prepare("SELECT * FROM channels WHERE id = ?")
    .get(channelId) as unknown as RawChannelRow | undefined;
  return row ? mapChannel(row) : undefined;
}

export function getChannelRecord(channelId: string): RawChannelRow | undefined {
  return getDb()
    .prepare("SELECT * FROM channels WHERE id = ?")
    .get(channelId) as unknown as RawChannelRow | undefined;
}

export function getChannelRecordByYoutubeId(
  youtubeChannelId: string,
): RawChannelRow | undefined {
  return getDb()
    .prepare("SELECT * FROM channels WHERE youtube_channel_id = ?")
    .get(youtubeChannelId) as unknown as RawChannelRow | undefined;
}

export function getActiveChannel(): Channel | undefined {
  return listChannels()[0];
}

export function getAutomation(channelId: string): Automation {
  const existing = getDb()
    .prepare("SELECT * FROM automations WHERE channel_id = ?")
    .get(channelId) as unknown as RawAutomationRow | undefined;
  if (existing) return mapAutomation(existing);

  const now = Date.now();
  const nextRunAt = computeNextRun([2, 4, 6], "17:00", "UTC", now);
  getDb()
    .prepare(
      `INSERT INTO automations (channel_id, enabled, niche, audience, tone, video_format,
        publish_days, publish_time, publish_times, timezone, privacy_status, category_id, focus_keyword,
        made_for_kids, notify_subscribers, next_run_at, updated_at)
       VALUES (?, 0, '', '', 'Cinematic explainer', 'long', '2,4,6', '17:00', '17:00', 'UTC', 'public', '27', '', 0, 1, ?, ?)`,
    )
    .run(channelId, nextRunAt, now);
  const created = getDb()
    .prepare("SELECT * FROM automations WHERE channel_id = ?")
    .get(channelId) as unknown as RawAutomationRow;
  return mapAutomation(created);
}

export function listJobs(channelId: string, limit = 50): Job[] {
  const rows = getDb()
    .prepare(
      "SELECT * FROM jobs WHERE channel_id = ? ORDER BY created_at DESC LIMIT ?",
    )
    .all(channelId, limit) as unknown as RawJobRow[];
  return rows.map(mapJob);
}

export function listAllJobs(limit = 80): Job[] {
  const rows = getDb()
    .prepare("SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?")
    .all(limit) as unknown as RawJobRow[];
  return rows.map(mapJob);
}

export const WORKSPACE_CHANNEL_ID = "local";

/** Returns the single local workspace row, creating it when needed. */
export function ensureWorkspaceChannel(): RawChannelRow {
  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM channels WHERE id = ?")
    .get(WORKSPACE_CHANNEL_ID) as unknown as RawChannelRow | undefined;
  if (existing) return existing;
  const now = Date.now();
  db.prepare(
    `INSERT INTO channels (id, youtube_channel_id, title, handle, description, thumbnail_url, custom_url,
      is_demo, is_active, token_status, subscriber_count, view_count, video_count, connected_at, created_at, updated_at)
     VALUES (?, NULL, 'My videos', NULL, NULL, NULL, NULL, 0, 1, 'ok', 0, 0, 0, ?, ?, ?)`,
  ).run(WORKSPACE_CHANNEL_ID, now, now, now);
  return db
    .prepare("SELECT * FROM channels WHERE id = ?")
    .get(WORKSPACE_CHANNEL_ID) as unknown as RawChannelRow;
}

export function getJob(jobId: string): Job | undefined {
  const row = getDb().prepare("SELECT * FROM jobs WHERE id = ?").get(jobId) as unknown as
    | RawJobRow
    | undefined;
  return row ? mapJob(row) : undefined;
}

export function getRawJob(jobId: string): RawJobRow | undefined {
  return getDb().prepare("SELECT * FROM jobs WHERE id = ?").get(jobId) as unknown as
    | RawJobRow
    | undefined;
}

export function getJobEvents(jobId: string): JobEvent[] {
  const rows = getDb()
    .prepare("SELECT * FROM job_events WHERE job_id = ? ORDER BY created_at ASC, id ASC")
    .all(jobId) as unknown as RawJobEventRow[];
  return rows.map((row) => ({
    id: row.id,
    jobId: row.job_id,
    stage: row.stage,
    message: row.message,
    level: row.level as JobEvent["level"],
    createdAt: row.created_at,
  }));
}

export function addJobEvent(
  jobId: string,
  stage: string,
  message: string,
  level: JobEvent["level"] = "info",
  createdAt = Date.now(),
): void {
  getDb()
    .prepare(
      "INSERT INTO job_events (job_id, stage, message, level, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(jobId, stage, message, level, createdAt);
}

export function listCoachActions(channelId: string): CoachAction[] {
  const rows = getDb()
    .prepare(
      `SELECT * FROM coach_actions WHERE channel_id = ?
       ORDER BY CASE status WHEN 'recommended' THEN 0 ELSE 1 END,
                CASE impact WHEN 'High impact' THEN 0 WHEN 'Medium impact' THEN 1 ELSE 2 END,
                created_at DESC`,
    )
    .all(channelId) as unknown as RawCoachActionRow[];
  return rows.map(mapCoachAction);
}

export function getCoachAction(actionId: string): CoachAction | undefined {
  const row = getDb()
    .prepare("SELECT * FROM coach_actions WHERE id = ?")
    .get(actionId) as unknown as RawCoachActionRow | undefined;
  return row ? mapCoachAction(row) : undefined;
}

export function getAnalyticsSnapshot(channelId: string): AnalyticsSnapshot | null {
  const row = getDb()
    .prepare("SELECT payload FROM analytics_cache WHERE channel_id = ?")
    .get(channelId) as { payload: string } | undefined;
  if (!row) return null;
  const snapshot = parseJson<AnalyticsSnapshot | null>(row.payload, null);
  return snapshot;
}

export function saveAnalyticsSnapshot(
  channelId: string,
  snapshot: AnalyticsSnapshot,
): void {
  getDb()
    .prepare(
      `INSERT INTO analytics_cache (channel_id, payload, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(channel_id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    )
    .run(channelId, JSON.stringify(snapshot), snapshot.updatedAt);
}

export function getRecentActivity(channelId: string, limit = 8): ActivityEntry[] {
  const rows = getDb()
    .prepare(
      `SELECT e.id, e.job_id, j.title AS job_title, e.stage, e.message, e.level, e.created_at
       FROM job_events e JOIN jobs j ON j.id = e.job_id
       WHERE j.channel_id = ?
       ORDER BY e.created_at DESC, e.id DESC LIMIT ?`,
    )
    .all(channelId, limit) as unknown as {
    id: number;
    job_id: string;
    job_title: string;
    stage: string;
    message: string;
    level: string;
    created_at: number;
  }[];
  return rows.map((row) => ({
    id: row.id,
    jobId: row.job_id,
    jobTitle: row.job_title,
    stage: row.stage,
    message: row.message,
    level: (row.level as ActivityEntry["level"]) ?? "info",
    createdAt: row.created_at,
  }));
}

export interface AutomationInput {
  enabled: boolean;
  niche: string;
  audience: string;
  tone: string;
  videoFormat: VideoFormat;
  publishDays: number[];
  publishTime: string;
  publishTimes: string[];
  timezone: string;
  privacyStatus: PrivacyStatus;
  categoryId: string;
  focusKeyword: string;
  madeForKids: boolean;
  notifySubscribers: boolean;
}

export function saveAutomation(channelId: string, input: AutomationInput): Automation {
  const now = Date.now();
  const current = getAutomation(channelId);
  const cleanTimes = sortTimes(input.publishTimes);
  const publishTimes = cleanTimes.length > 0 ? cleanTimes : sortTimes([input.publishTime]);
  if (publishTimes.length === 0) publishTimes.push("17:00");
  const changedSchedule =
    JSON.stringify(current.publishDays) !== JSON.stringify(input.publishDays) ||
    JSON.stringify(current.publishTimes) !== JSON.stringify(publishTimes) ||
    current.timezone !== input.timezone ||
    !current.enabled !== !input.enabled;
  const nextRunAt =
    input.enabled && input.publishDays.length > 0
      ? changedSchedule || !current.nextRunAt || current.nextRunAt <= now
        ? computeNextRunTimes(input.publishDays, publishTimes, input.timezone, now)
        : current.nextRunAt
      : null;

  getDb()
    .prepare(
      `UPDATE automations SET enabled = ?, niche = ?, audience = ?, tone = ?, video_format = ?,
        publish_days = ?, publish_time = ?, publish_times = ?, timezone = ?, privacy_status = ?, category_id = ?,
        focus_keyword = ?, made_for_kids = ?, notify_subscribers = ?, next_run_at = ?, updated_at = ?
       WHERE channel_id = ?`,
    )
    .run(
      input.enabled ? 1 : 0,
      input.niche.trim(),
      input.audience.trim(),
      input.tone,
      input.videoFormat,
      sortDays(input.publishDays).join(","),
      publishTimes[0],
      publishTimes.join(","),
      input.timezone,
      input.privacyStatus,
      input.categoryId,
      input.focusKeyword.trim(),
      input.madeForKids ? 1 : 0,
      input.notifySubscribers ? 1 : 0,
      nextRunAt,
      now,
      channelId,
    );
  return getAutomation(channelId);
}

export function setActiveChannel(channelId: string): void {
  const db = getDb();
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE channels SET is_active = 0, updated_at = ?").run(Date.now());
    db.prepare(
      "UPDATE channels SET is_active = 1, updated_at = ? WHERE id = ?",
    ).run(Date.now(), channelId);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function makeCoachAction(
  channelId: string,
  input: {
    actionKey: string;
    kind: CoachActionKind;
    title: string;
    description: string;
    rationale: string;
    impact: string;
    payload: CoachPayload;
  },
): void {
  const now = Date.now();
  getDb()
    .prepare(
      `INSERT INTO coach_actions (id, channel_id, action_key, kind, title, description, rationale,
        impact, status, payload, created_at, updated_at, applied_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'recommended', ?, ?, ?, NULL)
       ON CONFLICT(channel_id, action_key) DO UPDATE SET
         kind = excluded.kind, title = excluded.title, description = excluded.description,
         rationale = excluded.rationale, impact = excluded.impact, payload = excluded.payload,
         updated_at = excluded.updated_at
       WHERE coach_actions.status = 'recommended'`,
    )
    .run(
      newId("act_"),
      channelId,
      input.actionKey,
      input.kind,
      input.title,
      input.description,
      input.rationale,
      input.impact,
      JSON.stringify(input.payload),
      now,
      now,
    );
}

export function newJobId(): string {
  return newId("vid_");
}
