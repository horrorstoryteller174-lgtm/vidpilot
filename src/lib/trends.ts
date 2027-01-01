import { getMeta, setMeta } from "./db";
import { getAutomation, getChannel } from "./data";
import { fetchVideoStats, searchYoutubeVideos } from "./youtube";

export interface TrendVideo {
  videoId: string;
  title: string;
  channelTitle: string;
  channelId: string;
  publishedAt: string | null;
  thumbnailUrl: string | null;
  url: string;
  views: number;
  likes: number;
  comments: number;
  durationSeconds: number;
  publishedMs: number;
  engagement: number;
}

export interface TrendsData {
  query: string;
  updatedAt: number | null;
  newest: TrendVideo[];
  top: TrendVideo[];
  best: TrendVideo[];
  error: string | null;
}

interface TrendsCache {
  query: string;
  updatedAt: number;
  newest: TrendVideo[];
  top: TrendVideo[];
  best: TrendVideo[];
}

const DAY_MS = 86_400_000;
const MAX_AGE = 60 * 60 * 1000;

function cacheKey(channelId: string): string {
  return `trends:v1:${channelId}`;
}

function readCache(channelId: string): TrendsCache | null {
  const raw = getMeta(cacheKey(channelId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as TrendsCache;
    if (!Array.isArray(parsed.newest)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function emptyData(query: string, cached: TrendsCache | null, error: string | null): TrendsData {
  return {
    query,
    updatedAt: cached?.updatedAt ?? null,
    newest: cached?.newest ?? [],
    top: cached?.top ?? [],
    best: cached?.best ?? [],
    error,
  };
}

/**
 * Finds what is working in the channel's own niche: newest uploads, most
 * viewed videos and the best engagement rate. Uses YouTube search, which is
 * cached for an hour because each search costs API quota.
 */
export async function getNicheTrends(
  channelId: string,
  options: { force?: boolean; maxAgeMs?: number } = {},
): Promise<TrendsData> {
  const channel = getChannel(channelId);
  if (!channel) return emptyData("", null, "Channel not found.");

  const automation = getAutomation(channelId);
  const query = (
    automation.niche.trim() ||
    automation.focusKeyword.trim() ||
    channel.title
  ).slice(0, 100);

  const cached = readCache(channelId);
  const maxAge = options.maxAgeMs ?? MAX_AGE;
  if (cached && !options.force && Date.now() - cached.updatedAt < maxAge) {
    return { ...cached, query: query || cached.query, error: null };
  }

  if (!channel.hasRefreshToken || channel.tokenStatus !== "ok") {
    return emptyData(
      query,
      cached,
      "Connect your YouTube channel in Channels to load trends for your niche.",
    );
  }

  try {
    const now = Date.now();
    const videoDuration = automation.videoFormat === "short" ? "short" : undefined;
    const [newestRaw, topRaw] = await Promise.all([
      searchYoutubeVideos(channelId, {
        q: query,
        order: "date",
        publishedAfterMs: now - 7 * DAY_MS,
        maxResults: 12,
        videoDuration,
      }),
      searchYoutubeVideos(channelId, {
        q: query,
        order: "viewCount",
        publishedAfterMs: now - 30 * DAY_MS,
        maxResults: 12,
        videoDuration,
      }),
    ]);

    const ownChannelId = channel.youtubeChannelId;
    const filterOwn = (items: typeof newestRaw) =>
      ownChannelId ? items.filter((item) => item.channelId !== ownChannelId) : items;
    const newestItems = filterOwn(newestRaw);
    const topItems = filterOwn(topRaw);

    const ids = Array.from(
      new Set([...newestItems, ...topItems].map((item) => item.videoId)),
    ).slice(0, 50);
    const stats = await fetchVideoStats(channelId, ids);

    const enrich = (item: (typeof newestRaw)[number]): TrendVideo => {
      const itemStats = stats.get(item.videoId);
      const views = itemStats?.views ?? 0;
      const likes = itemStats?.likes ?? 0;
      const comments = itemStats?.comments ?? 0;
      const publishedMs = item.publishedAt
        ? new Date(item.publishedAt).getTime() || 0
        : 0;
      return {
        ...item,
        url: `https://www.youtube.com/watch?v=${item.videoId}`,
        views,
        likes,
        comments,
        durationSeconds: itemStats?.durationSeconds ?? 0,
        publishedMs,
        engagement: views > 0 ? (likes + comments) / views : 0,
      };
    };

    const newest = newestItems
      .map(enrich)
      .sort((a, b) => b.publishedMs - a.publishedMs)
      .slice(0, 8);
    const top = topItems
      .map(enrich)
      .sort((a, b) => b.views - a.views)
      .slice(0, 8);
    const best = topItems
      .map(enrich)
      .filter((video) => video.views > 0)
      .sort((a, b) => b.engagement - a.engagement || b.views - a.views)
      .slice(0, 8);

    const cache: TrendsCache = {
      query,
      updatedAt: Date.now(),
      newest,
      top,
      best,
    };
    setMeta(cacheKey(channelId), JSON.stringify(cache));
    return { ...cache, error: null };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not load trends from YouTube.";
    return emptyData(query, cached, message);
  }
}
