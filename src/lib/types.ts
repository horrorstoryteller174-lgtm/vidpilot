export type VideoFormat = "long" | "short";
export type PrivacyStatus = "public" | "private" | "unlisted";
export type JobStatus =
  | "queued"
  | "scripting"
  | "generating"
  | "uploading"
  | "ready"
  | "published"
  | "failed";

export type TriggerSource = "schedule" | "manual" | "coach" | "system" | "upload";
export type JobSource = "ai" | "upload";

export interface Scene {
  id: number;
  title: string;
  narration: string;
  visualPrompt: string;
  duration: number;
}

export interface Chapter {
  time: string;
  label: string;
}

export interface SeoCheck {
  label: string;
  pass: boolean;
  points: number;
}

export interface JobMetadata {
  hook: string;
  alternateTitles: string[];
  hashtags: string[];
  chapters: Chapter[];
  thumbnailText: string;
  seo: {
    score: number;
    keyword: string;
    checks: SeoCheck[];
  };
}

export interface VideoPlan {
  title: string;
  alternateTitles: string[];
  hook: string;
  description: string;
  tags: string[];
  hashtags: string[];
  scenes: Scene[];
  chapters: Chapter[];
  thumbnailText: string;
  seo: {
    score: number;
    keyword: string;
    checks: SeoCheck[];
  };
}

export interface Channel {
  id: string;
  youtubeChannelId: string | null;
  title: string;
  handle: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  customUrl: string | null;
  isActive: boolean;
  tokenStatus: "ok" | "error" | "revoked";
  lastError: string | null;
  subscriberCount: number;
  viewCount: number;
  videoCount: number;
  uploadsPlaylistId: string | null;
  hasRefreshToken: boolean;
  connectedAt: number;
  lastSyncedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface Automation {
  channelId: string;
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
  nextRunAt: number | null;
  updatedAt: number;
}

export interface Job {
  id: string;
  channelId: string;
  title: string;
  topic: string;
  description: string;
  tags: string[];
  scenes: Scene[];
  metadata: JobMetadata;
  status: JobStatus;
  progress: number;
  stageLabel: string;
  scheduledFor: number;
  privacyStatus: PrivacyStatus;
  format: VideoFormat;
  provider: string;
  providerRequestIds: string[];
  source: JobSource;
  sourcePath: string | null;
  sourceHash: string | null;
  partIndex: number;
  partCount: number;
  partStart: number;
  partEnd: number;
  mediaPath: string | null;
  thumbnailPath: string | null;
  youtubeVideoId: string | null;
  youtubeUrl: string | null;
  durationSeconds: number;
  error: string | null;
  attempts: number;
  triggerSource: TriggerSource;
  createdAt: number;
  updatedAt: number;
  publishedAt: number | null;
}

export interface JobEvent {
  id: number;
  jobId: string;
  stage: string;
  message: string;
  level: "info" | "success" | "warning" | "error";
  createdAt: number;
}

export type CoachActionKind = "format" | "focus" | "cadence" | "experiment" | "seo";
export type CoachActionStatus = "recommended" | "applied" | "dismissed";

export interface CoachPayload {
  format?: VideoFormat;
  focus?: string;
  days?: number[];
  topic?: string;
}

export interface CoachAction {
  id: string;
  channelId: string;
  actionKey: string;
  kind: CoachActionKind;
  title: string;
  description: string;
  rationale: string;
  impact: string;
  status: CoachActionStatus;
  payload: CoachPayload;
  createdAt: number;
  updatedAt: number;
  appliedAt: number | null;
}

export interface ChannelVideo {
  videoId: string;
  title: string;
  publishedAt: string | null;
  thumbnailUrl: string | null;
  url: string;
  views: number;
  likes: number;
  comments: number;
  durationSeconds: number;
  privacyStatus: string;
}

export interface AnalyticsTotals {
  views: number;
  watchMinutes: number;
  subscribersGained: number;
  subscribersLost: number;
  likes: number;
  avgViewDuration: number;
  avgViewPercentage: number;
}

export interface AnalyticsDay {
  date: string;
  views: number;
  watchMinutes: number;
  subscribers: number;
  subscribersLost: number;
  avgViewDuration: number;
  avgViewPercentage: number;
}

export interface AnalyticsVideo {
  videoId: string;
  title: string;
  views: number;
  watchMinutes: number;
  avgViewDuration: number;
  avgViewPercentage: number;
  likes: number;
  subscribersGained: number;
  publishedAt: string | null;
  thumbnailUrl: string | null;
  url: string | null;
  jobId: string | null;
}

export interface AnalyticsSnapshot {
  source: "youtube";
  period: { start: string; end: string; days: number };
  totals: AnalyticsTotals;
  previous: AnalyticsTotals;
  series: AnalyticsDay[];
  topVideos: AnalyticsVideo[];
  trafficSources: { source: string; views: number }[];
  updatedAt: number;
}

export interface FlashMessage {
  type: "success" | "error" | "info";
  message: string;
}

export interface OAuthStateRow {
  state: string;
  channelId: string | null;
  returnTo: string;
  expiresAt: number;
}
