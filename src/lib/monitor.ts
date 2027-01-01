import { getMeta, setMeta } from "./db";
import { fetchRecentUploads } from "./youtube";
import type { ChannelVideo } from "./types";

export interface ChannelMonitorData {
  videos: ChannelVideo[];
  videosUpdatedAt: number | null;
  error: string | null;
}

interface MonitorCache {
  updatedAt: number;
  videos: ChannelVideo[];
}

const MAX_AGE = 5 * 60 * 1000;

function cacheKey(channelId: string): string {
  return `monitor:v1:${channelId}`;
}

function readCache(channelId: string): MonitorCache | null {
  const raw = getMeta(cacheKey(channelId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as MonitorCache;
    if (!Array.isArray(parsed.videos)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Live channel status: newest uploads with views and likes straight from
 * YouTube. Cached for a few minutes so the dashboard stays fast and the
 * API quota is not spent on every page view.
 */
export async function getChannelMonitor(
  channelId: string,
  options: { force?: boolean; maxAgeMs?: number } = {},
): Promise<ChannelMonitorData> {
  const cached = readCache(channelId);
  const maxAge = options.maxAgeMs ?? MAX_AGE;
  if (cached && !options.force && Date.now() - cached.updatedAt < maxAge) {
    return { videos: cached.videos, videosUpdatedAt: cached.updatedAt, error: null };
  }

  try {
    const videos = await fetchRecentUploads(channelId, 12);
    const updatedAt = Date.now();
    const cache: MonitorCache = { updatedAt, videos };
    setMeta(cacheKey(channelId), JSON.stringify(cache));
    return { videos, videosUpdatedAt: updatedAt, error: null };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not read the channel from YouTube.";
    return {
      videos: cached?.videos ?? [],
      videosUpdatedAt: cached?.updatedAt ?? null,
      error: message,
    };
  }
}
