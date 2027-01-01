import { getDb } from "./db";
import {
  getAnalyticsSnapshot,
  getChannelRecord,
  listChannels,
  saveAnalyticsSnapshot,
} from "./data";
import { syncCoachActions } from "./coach";
import {
  fetchMyChannel,
  youtubeAuthedFetch,
  YouTubeError,
} from "./youtube";
import type {
  AnalyticsDay,
  AnalyticsSnapshot,
  AnalyticsTotals,
  AnalyticsVideo,
} from "./types";

const REPORT_URL = "https://youtubeanalytics.googleapis.com/v2/reports";
const YOUTUBE_API = "https://www.googleapis.com/youtube/v3";
const DAY_MS = 86_400_000;

const TOTAL_METRICS = [
  "views",
  "estimatedMinutesWatched",
  "subscribersGained",
  "subscribersLost",
  "likes",
  "averageViewDuration",
  "averageViewPercentage",
].join(",");

const DAILY_METRICS = [
  "views",
  "estimatedMinutesWatched",
  "subscribersGained",
  "subscribersLost",
  "averageViewDuration",
  "averageViewPercentage",
].join(",");

const VIDEO_METRICS = [
  "views",
  "estimatedMinutesWatched",
  "averageViewDuration",
  "averageViewPercentage",
  "likes",
  "subscribersGained",
].join(",");

const TRAFFIC_LABELS: Record<string, string> = {
  YT_SEARCH: "YouTube search",
  RELATED_VIDEO: "Suggested videos",
  BROWSE: "Browse features",
  SHORTS: "Shorts feed",
  EXT_URL: "External",
  PLAYLIST: "Playlists",
  NOTIFICATION: "Notifications",
  YT_CHANNEL: "Channel pages",
  YT_OTHER: "Other YouTube features",
  NO_LINK_OTHER: "Direct or unknown",
  NO_LINK_EMBEDDED: "Embedded players",
  END_SCREEN: "End screens",
  SUBSCRIBER: "Subscriptions feed",
  CAMPAIGN_CARD: "Campaign cards",
};

interface ReportResponse {
  columnHeaders?: { name: string }[];
  rows?: (string | number)[][];
}

interface VideoListResponse {
  items?: {
    id?: string;
    snippet?: {
      title?: string;
      publishedAt?: string;
      thumbnails?: {
        medium?: { url?: string };
        high?: { url?: string };
        default?: { url?: string };
      };
    };
  }[];
}

function toYmd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function toNumber(value: string | number | undefined): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

async function reportQuery(
  channelId: string,
  params: Record<string, string>,
): Promise<ReportResponse> {
  const search = new URLSearchParams({ ids: "channel==MINE", ...params });
  const res = await youtubeAuthedFetch(channelId, `${REPORT_URL}?${search.toString()}`);
  const text = await res.text();
  let data: (ReportResponse & { error?: { message?: string } }) | null = null;
  try {
    data = JSON.parse(text) as ReportResponse & { error?: { message?: string } };
  } catch {
    // Handled below.
  }
  if (!res.ok) {
    throw new YouTubeError(
      `YouTube Analytics: ${data?.error?.message || text.slice(0, 280) || res.statusText}`,
      res.status,
    );
  }
  return data ?? {};
}

function columnIndexes(report: ReportResponse): Record<string, number> {
  const indexes: Record<string, number> = {};
  (report.columnHeaders ?? []).forEach((header, index) => {
    indexes[header.name] = index;
  });
  return indexes;
}

function readTotals(report: ReportResponse): AnalyticsTotals {
  const row = report.rows?.[0] ?? [];
  const idx = columnIndexes(report);
  const value = (name: string) => toNumber(row[idx[name]]);
  return {
    views: value("views"),
    watchMinutes: value("estimatedMinutesWatched"),
    subscribersGained: value("subscribersGained"),
    subscribersLost: value("subscribersLost"),
    likes: value("likes"),
    avgViewDuration: value("averageViewDuration"),
    avgViewPercentage: value("averageViewPercentage"),
  };
}

function fillDailySeries(
  report: ReportResponse,
  startMs: number,
  endMs: number,
): AnalyticsDay[] {
  const idx = columnIndexes(report);
  const byDate = new Map<string, (string | number)[]>();
  for (const row of report.rows ?? []) {
    const date = String(row[idx.day] ?? "");
    if (date) byDate.set(date, row);
  }
  const series: AnalyticsDay[] = [];
  for (let ms = startMs; ms <= endMs; ms += DAY_MS) {
    const date = toYmd(ms);
    const row = byDate.get(date);
    const value = (name: string) => (row ? toNumber(row[idx[name]]) : 0);
    series.push({
      date,
      views: value("views"),
      watchMinutes: value("estimatedMinutesWatched"),
      subscribers: value("subscribersGained"),
      subscribersLost: value("subscribersLost"),
      avgViewDuration: value("averageViewDuration"),
      avgViewPercentage: value("averageViewPercentage"),
    });
  }
  return series;
}

async function fetchVideoDetails(
  channelId: string,
  videoIds: string[],
): Promise<Map<string, { title: string; publishedAt: string | null; thumbnailUrl: string | null }>> {
  const details = new Map<
    string,
    { title: string; publishedAt: string | null; thumbnailUrl: string | null }
  >();
  if (videoIds.length === 0) return details;
  try {
    const res = await youtubeAuthedFetch(
      channelId,
      `${YOUTUBE_API}/videos?part=snippet&id=${encodeURIComponent(videoIds.join(","))}`,
    );
    if (!res.ok) return details;
    const data = (await res.json()) as VideoListResponse;
    for (const item of data.items ?? []) {
      if (!item.id) continue;
      details.set(item.id, {
        title: item.snippet?.title || `Video ${item.id}`,
        publishedAt: item.snippet?.publishedAt ?? null,
        thumbnailUrl:
          item.snippet?.thumbnails?.medium?.url ??
          item.snippet?.thumbnails?.high?.url ??
          item.snippet?.thumbnails?.default?.url ??
          null,
      });
    }
  } catch {
    // Video titles are a nice-to-have; analytics rows still work without them.
  }
  return details;
}

export async function syncChannelAnalytics(
  channelId: string,
): Promise<AnalyticsSnapshot> {
  const channel = getChannelRecord(channelId);
  if (!channel) throw new YouTubeError("Channel not found.", 404);

  try {
    const info = await fetchMyChannel(channelId);

    const today = new Date();
    const todayUtc = Date.UTC(
      today.getUTCFullYear(),
      today.getUTCMonth(),
      today.getUTCDate(),
    );
    const endMs = todayUtc - DAY_MS;
    const startMs = endMs - 27 * DAY_MS;
    const prevEndMs = startMs - DAY_MS;
    const prevStartMs = prevEndMs - 27 * DAY_MS;

    const [currentReport, previousReport, dailyReport] = await Promise.all([
      reportQuery(channelId, {
        startDate: toYmd(startMs),
        endDate: toYmd(endMs),
        metrics: TOTAL_METRICS,
      }),
      reportQuery(channelId, {
        startDate: toYmd(prevStartMs),
        endDate: toYmd(prevEndMs),
        metrics: TOTAL_METRICS,
      }),
      reportQuery(channelId, {
        startDate: toYmd(startMs),
        endDate: toYmd(endMs),
        metrics: DAILY_METRICS,
        dimensions: "day",
        sort: "day",
      }),
    ]);

    let videoReport: ReportResponse = {};
    try {
      videoReport = await reportQuery(channelId, {
        startDate: toYmd(startMs),
        endDate: toYmd(endMs),
        metrics: VIDEO_METRICS,
        dimensions: "video",
        sort: "-views",
        maxResults: "10",
      });
    } catch (error) {
      console.warn("[analytics] Per-video report failed:", error);
    }

    let trafficReport: ReportResponse = {};
    try {
      trafficReport = await reportQuery(channelId, {
        startDate: toYmd(startMs),
        endDate: toYmd(endMs),
        metrics: "views",
        dimensions: "insightTrafficSourceType",
        sort: "-views",
        maxResults: "7",
      });
    } catch (error) {
      console.warn("[analytics] Traffic source report failed:", error);
    }

    const videoIdx = columnIndexes(videoReport);
    const rawVideos = (videoReport.rows ?? [])
      .map((row) => ({
        videoId: String(row[videoIdx.video] ?? ""),
        views: toNumber(row[videoIdx.views]),
        watchMinutes: toNumber(row[videoIdx.estimatedMinutesWatched]),
        avgViewDuration: toNumber(row[videoIdx.averageViewDuration]),
        avgViewPercentage: toNumber(row[videoIdx.averageViewPercentage]),
        likes: toNumber(row[videoIdx.likes]),
        subscribersGained: toNumber(row[videoIdx.subscribersGained]),
      }))
      .filter((video) => video.videoId);
    const detailMap = await fetchVideoDetails(
      channelId,
      rawVideos.map((video) => video.videoId),
    );

    const linkedJobs = getDb()
      .prepare(
        "SELECT id, youtube_video_id FROM jobs WHERE channel_id = ? AND youtube_video_id IS NOT NULL",
      )
      .all(channelId) as unknown as { id: string; youtube_video_id: string }[];
    const jobByYoutubeId = new Map(
      linkedJobs.map((job) => [job.youtube_video_id, job.id]),
    );

    const topVideos: AnalyticsVideo[] = rawVideos.map((video) => {
      const detail = detailMap.get(video.videoId);
      return {
        ...video,
        title: detail?.title || `Video ${video.videoId}`,
        publishedAt: detail?.publishedAt ?? null,
        thumbnailUrl: detail?.thumbnailUrl ?? null,
        url: `https://www.youtube.com/watch?v=${video.videoId}`,
        jobId: jobByYoutubeId.get(video.videoId) ?? null,
      };
    });

    const trafficIdx = columnIndexes(trafficReport);
    const trafficSources = (trafficReport.rows ?? [])
      .map((row) => {
        const code = String(row[trafficIdx.insightTrafficSourceType] ?? "OTHER");
        return {
          source:
            TRAFFIC_LABELS[code] ??
            code
              .toLowerCase()
              .split("_")
              .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
              .join(" "),
          views: toNumber(row[trafficIdx.views]),
        };
      })
      .filter((item) => item.views > 0);

    const now = Date.now();
    const snapshot: AnalyticsSnapshot = {
      source: "youtube",
      period: {
        start: toYmd(startMs),
        end: toYmd(endMs),
        days: 28,
      },
      totals: readTotals(currentReport),
      previous: readTotals(previousReport),
      series: fillDailySeries(dailyReport, startMs, endMs),
      topVideos,
      trafficSources,
      updatedAt: now,
    };

    saveAnalyticsSnapshot(channelId, snapshot);
    getDb()
      .prepare(
        `UPDATE channels SET title = ?, handle = ?, description = ?, thumbnail_url = ?,
          custom_url = ?, subscriber_count = ?, view_count = ?, video_count = ?,
          uploads_playlist_id = ?, last_synced_at = ?, token_status = 'ok', last_error = NULL,
          updated_at = ? WHERE id = ?`,
      )
      .run(
        info.title,
        info.handle,
        info.description,
        info.thumbnailUrl,
        info.customUrl,
        info.subscriberCount,
        info.viewCount,
        info.videoCount,
        info.uploadsPlaylistId,
        now,
        now,
        channelId,
      );

    try {
      syncCoachActions(channelId, snapshot);
    } catch (error) {
      console.warn("[analytics] Could not refresh coach actions:", error);
    }

    return snapshot;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Analytics sync failed.";
    if (!(error instanceof YouTubeError && error.status === 401)) {
      getDb()
        .prepare("UPDATE channels SET last_error = ?, updated_at = ? WHERE id = ?")
        .run(message.slice(0, 500), Date.now(), channelId);
    }
    throw error;
  }
}

export async function ensureAnalyticsSnapshot(
  channelId: string,
  options: { maxAgeMs?: number; force?: boolean } = {},
): Promise<AnalyticsSnapshot | null> {
  const channel = getChannelRecord(channelId);
  if (!channel) return null;

  const cached = getAnalyticsSnapshot(channelId);
  const maxAge = options.maxAgeMs ?? 5 * 60 * 1000;
  if (cached && !options.force && Date.now() - cached.updatedAt < maxAge) {
    return cached;
  }

  try {
    return await syncChannelAnalytics(channelId);
  } catch (error) {
    console.warn("[analytics] Using cached data after sync error:", error);
    return cached ?? null;
  }
}

export async function syncAllConnectedChannels(): Promise<{
  synced: number;
  failed: number;
}> {
  const channels = listChannels().filter(
    (channel) => channel.hasRefreshToken && channel.tokenStatus === "ok",
  );
  let synced = 0;
  let failed = 0;
  for (const channel of channels) {
    try {
      await syncChannelAnalytics(channel.id);
      synced += 1;
    } catch (error) {
      failed += 1;
      console.warn(`[worker] Analytics sync failed for ${channel.title}:`, error);
    }
  }
  return { synced, failed };
}
