import { openAsBlob } from "node:fs";
import { readFile } from "node:fs/promises";
import { getDb } from "./db";
import { getChannelRecord } from "./data";
import { decryptSecret, encryptSecret } from "./crypto";
import { getGoogleCredentials, isGoogleConfigured } from "./credentials";
import { parseYoutubeDuration } from "./schedule";
import { YOUTUBE_SCOPES } from "./settings";
import type { ChannelVideo, PrivacyStatus } from "./types";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const YOUTUBE_API = "https://www.googleapis.com/youtube/v3";

export class YouTubeError extends Error {
  status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = "YouTubeError";
    this.status = status;
  }
}

interface TokenPayload {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
}

interface ChannelResource {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    customUrl?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
  statistics?: {
    subscriberCount?: string;
    viewCount?: string;
    videoCount?: string;
  };
  contentDetails?: {
    relatedPlaylists?: { uploads?: string };
  };
}

export interface YoutubeChannelInfo {
  id: string;
  title: string;
  handle: string | null;
  customUrl: string | null;
  description: string;
  thumbnailUrl: string | null;
  subscriberCount: number;
  viewCount: number;
  videoCount: number;
  uploadsPlaylistId: string | null;
}

function getOAuthCredentials(): { clientId: string; clientSecret: string } {
  const { clientId, clientSecret } = getGoogleCredentials();
  if (!clientId || !clientSecret) {
    throw new YouTubeError(
      "Google keys are not saved yet. Add your Client ID and Client Secret in Channels → Setup.",
      500,
    );
  }
  return { clientId, clientSecret };
}

async function readGoogleError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const parsed = JSON.parse(text) as {
      error?: string | { message?: string; errors?: { reason?: string }[] };
      error_description?: string;
    };
    if (typeof parsed.error === "string") {
      return parsed.error_description || parsed.error;
    }
    if (parsed.error?.message) {
      const reason = parsed.error.errors?.[0]?.reason;
      return `${parsed.error.message}${reason ? ` (${reason})` : ""}`;
    }
  } catch {
    // Fall through to plain text.
  }
  return text.slice(0, 400) || res.statusText || `Request failed (${res.status})`;
}

export function buildGoogleAuthUrl(input: {
  redirectUri: string;
  state: string;
  loginHint?: string;
}): string {
  const { clientId } = getOAuthCredentials();
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", YOUTUBE_SCOPES.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent select_account");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", input.state);
  if (input.loginHint) url.searchParams.set("login_hint", input.loginHint);
  return url.toString();
}

async function requestToken(
  params: Record<string, string>,
): Promise<TokenPayload> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new YouTubeError(await readGoogleError(res), res.status);
  }
  return (await res.json()) as TokenPayload;
}

export async function exchangeCode(
  code: string,
  redirectUri: string,
): Promise<TokenPayload> {
  const { clientId, clientSecret } = getOAuthCredentials();
  return requestToken({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: "authorization_code",
  });
}

export async function refreshAccessToken(
  refreshToken: string,
): Promise<TokenPayload> {
  const { clientId, clientSecret } = getOAuthCredentials();
  return requestToken({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
  });
}

export async function revokeToken(token: string): Promise<void> {
  if (!token) return;
  try {
    await fetch(
      `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        cache: "no-store",
      },
    );
  } catch {
    // Revoking is best effort when a user removes a channel.
  }
}

function updateStoredTokens(
  channelId: string,
  token: TokenPayload,
  previousRefreshTokenEnc?: string | null,
): void {
  const now = Date.now();
  const refreshEnc = token.refresh_token
    ? encryptSecret(token.refresh_token)
    : previousRefreshTokenEnc || "";
  getDb()
    .prepare(
      `UPDATE channels SET access_token_enc = ?, refresh_token_enc = ?, token_expires_at = ?,
        scopes = COALESCE(?, scopes), token_status = 'ok', last_error = NULL, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      encryptSecret(token.access_token),
      refreshEnc,
      now + Math.max(60, token.expires_in - 60) * 1000,
      token.scope ?? null,
      now,
      channelId,
    );

  // Keep the OAuth state expiry from growing stale.
  getDb()
    .prepare("DELETE FROM oauth_states WHERE expires_at < ?")
    .run(now - 3_600_000);
}

export function markTokenError(channelId: string, message: string): void {
  getDb()
    .prepare(
      "UPDATE channels SET token_status = 'error', last_error = ?, updated_at = ? WHERE id = ?",
    )
    .run(message.slice(0, 500), Date.now(), channelId);
}

export async function getFreshAccessToken(
  channelId: string,
  force = false,
): Promise<string> {
  if (!isGoogleConfigured()) {
    throw new YouTubeError(
      "Google keys are not saved yet. Add your Client ID and Client Secret in Channels → Setup.",
      500,
    );
  }
  const row = getChannelRecord(channelId);
  if (!row) throw new YouTubeError("Channel not found.", 404);

  const now = Date.now();
  if (
    !force &&
    row.access_token_enc &&
    row.token_expires_at &&
    row.token_expires_at > now + 60_000
  ) {
    const token = decryptSecret(row.access_token_enc);
    if (token) return token;
  }

  const refreshToken = decryptSecret(row.refresh_token_enc);
  if (!refreshToken) {
    const message = "This channel needs to be reconnected to YouTube.";
    markTokenError(channelId, message);
    throw new YouTubeError(message, 401);
  }

  try {
    const token = await refreshAccessToken(refreshToken);
    updateStoredTokens(channelId, token, row.refresh_token_enc);
    return token.access_token;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not refresh the YouTube token.";
    markTokenError(channelId, message);
    throw error;
  }
}

export async function youtubeAuthedFetch(
  channelId: string,
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  let accessToken = await getFreshAccessToken(channelId);
  const send = (token: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    return fetch(url, { ...init, headers, cache: "no-store" });
  };

  let res = await send(accessToken);
  if (res.status === 401) {
    accessToken = await getFreshAccessToken(channelId, true);
    res = await send(accessToken);
    if (res.status === 401) {
      markTokenError(channelId, "YouTube rejected the access token. Reconnect the channel.");
    }
  }
  return res;
}

function parseChannelResource(resource: ChannelResource): YoutubeChannelInfo | null {
  if (!resource.id) return null;
  const snippet = resource.snippet ?? {};
  const statistics = resource.statistics ?? {};
  const rawCustomUrl = snippet.customUrl?.trim() || null;
  const handle = rawCustomUrl
    ? rawCustomUrl.startsWith("@")
      ? rawCustomUrl
      : `@${rawCustomUrl}`
    : null;
  return {
    id: resource.id,
    title: snippet.title || "YouTube channel",
    handle,
    customUrl: rawCustomUrl,
    description: snippet.description || "",
    thumbnailUrl:
      snippet.thumbnails?.high?.url ??
      snippet.thumbnails?.medium?.url ??
      snippet.thumbnails?.default?.url ??
      null,
    subscriberCount: Number(statistics.subscriberCount ?? 0) || 0,
    viewCount: Number(statistics.viewCount ?? 0) || 0,
    videoCount: Number(statistics.videoCount ?? 0) || 0,
    uploadsPlaylistId:
      resource.contentDetails?.relatedPlaylists?.uploads ?? null,
  };
}

export async function fetchMyChannelWithToken(
  accessToken: string,
): Promise<YoutubeChannelInfo> {
  const url = `${YOUTUBE_API}/channels?part=snippet,statistics,contentDetails&mine=true`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new YouTubeError(await readGoogleError(res), res.status);
  }
  const data = (await res.json()) as { items?: ChannelResource[] };
  const info = parseChannelResource(data.items?.[0] ?? {});
  if (!info) {
    throw new YouTubeError(
      "No YouTube channel was found for this Google account. Create or select a channel, then connect again.",
      404,
    );
  }
  return info;
}

export async function fetchMyChannel(
  channelId: string,
): Promise<YoutubeChannelInfo> {
  const url = `${YOUTUBE_API}/channels?part=snippet,statistics,contentDetails&mine=true`;
  const res = await youtubeAuthedFetch(channelId, url);
  if (!res.ok) {
    throw new YouTubeError(await readGoogleError(res), res.status);
  }
  const data = (await res.json()) as { items?: ChannelResource[] };
  const info = parseChannelResource(data.items?.[0] ?? {});
  if (!info) {
    throw new YouTubeError("No YouTube channel was found for these credentials.", 404);
  }
  return info;
}

function normaliseTags(tags: string[]): string[] {
  const result: string[] = [];
  let total = 0;
  for (const raw of tags) {
    const tag = raw.replace(/[<>]/g, "").trim().slice(0, 40);
    if (!tag) continue;
    const addedLength = tag.length + (result.length > 0 ? 1 : 0);
    if (total + addedLength > 480) break;
    result.push(tag);
    total += addedLength;
  }
  return result;
}

export interface UploadVideoInput {
  channelId: string;
  filePath: string;
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  privacyStatus: PrivacyStatus;
  madeForKids: boolean;
  notifySubscribers: boolean;
  containsSyntheticMedia?: boolean;
}

export async function uploadVideo(
  input: UploadVideoInput,
): Promise<{ videoId: string; url: string }> {
  // Stream the file from disk instead of loading it into memory, so large
  // recordings can be uploaded without a size limit or memory spike.
  const blob = await openAsBlob(input.filePath, { type: "video/mp4" });
  const totalBytes = blob.size;
  const metadata = {
    snippet: {
      title: input.title.slice(0, 100),
      description: input.description.slice(0, 5000),
      tags: normaliseTags(input.tags),
      categoryId: input.categoryId,
      defaultLanguage: "en",
      defaultAudioLanguage: "en",
    },
    status: {
      privacyStatus: input.privacyStatus,
      selfDeclaredMadeForKids: input.madeForKids,
      containsSyntheticMedia: input.containsSyntheticMedia ?? true,
      license: "youtube",
      embeddable: true,
    },
  };

  const uploadUrl = `${YOUTUBE_API}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=${
    input.notifySubscribers ? "true" : "false"
  }`;

  let accessToken = await getFreshAccessToken(input.channelId);
  const initiate = (token: string) =>
    fetch(uploadUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(totalBytes),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify(metadata),
      cache: "no-store",
    });

  let res = await initiate(accessToken);
  if (res.status === 401) {
    accessToken = await getFreshAccessToken(input.channelId, true);
    res = await initiate(accessToken);
  }
  if (!res.ok) {
    throw new YouTubeError(`YouTube upload was rejected: ${await readGoogleError(res)}`, res.status);
  }
  const sessionUrl = res.headers.get("location");
  if (!sessionUrl) {
    throw new YouTubeError("YouTube did not return an upload session.", 502);
  }

  const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB chunks for reliability on free hosting
  let offset = 0;
  let stalled = 0;
  while (offset < totalBytes) {
    const chunkEnd = Math.min(offset + CHUNK_SIZE, totalBytes) - 1;
    const chunkSize = chunkEnd - offset + 1;
    const put = await fetch(sessionUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "video/mp4",
        "Content-Length": String(chunkSize),
        "Content-Range": `bytes ${offset}-${chunkEnd}/${totalBytes}`,
      },
      body: blob.slice(offset, offset + chunkSize),
      cache: "no-store",
    });

    if (put.status === 308) {
      const range = put.headers.get("range");
      const match = range ? /bytes=(\d+)-(\d+)/.exec(range) : null;
      if (match) {
        offset = Number(match[2]) + 1;
        stalled = 0;
      } else {
        stalled += 1;
        if (stalled > 3) {
          throw new YouTubeError("YouTube upload stopped responding before completion.", 502);
        }
      }
      continue;
    }

    if (put.status === 401) {
      accessToken = await getFreshAccessToken(input.channelId, true);
      continue;
    }

    if (put.status === 200 || put.status === 201) {
      const payload = (await put.json()) as { id?: string };
      if (!payload.id) {
        throw new YouTubeError("YouTube accepted the upload but returned no video id.", 502);
      }
      return {
        videoId: payload.id,
        url: `https://www.youtube.com/watch?v=${payload.id}`,
      };
    }

    if (!put.ok) {
      throw new YouTubeError(`YouTube upload failed: ${await readGoogleError(put)}`, put.status);
    }
  }

  throw new YouTubeError("YouTube upload ended without a video id.", 502);
}

export async function updateVideoMetadata(
  channelId: string,
  videoId: string,
  input: {
    title: string;
    description: string;
    tags: string[];
    categoryId: string;
  },
): Promise<void> {
  const res = await youtubeAuthedFetch(
    channelId,
    `${YOUTUBE_API}/videos?part=snippet`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: videoId,
        snippet: {
          title: input.title.slice(0, 100),
          description: input.description.slice(0, 5000),
          tags: normaliseTags(input.tags),
          categoryId: input.categoryId,
          defaultLanguage: "en",
          defaultAudioLanguage: "en",
        },
      }),
    },
  );
  if (!res.ok) {
    throw new YouTubeError(
      `YouTube rejected the metadata update: ${await readGoogleError(res)}`,
      res.status,
    );
  }
}

export async function setVideoThumbnail(
  channelId: string,
  videoId: string,
  imagePath: string,
): Promise<void> {
  const image = await readFile(imagePath);
  const res = await youtubeAuthedFetch(
    channelId,
    `${YOUTUBE_API}/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`,
    {
      method: "POST",
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(image.length),
      },
      body: image,
    },
  );
  if (!res.ok) {
    throw new YouTubeError(
      `YouTube rejected the thumbnail: ${await readGoogleError(res)}`,
      res.status,
    );
  }
}

export async function revokeChannelToken(channelId: string): Promise<void> {
  const row = getChannelRecord(channelId);
  if (!row) return;
  const token =
    decryptSecret(row.refresh_token_enc) || decryptSecret(row.access_token_enc);
  if (token) await revokeToken(token);
}

function pickThumbnail(
  thumbnails?: {
    high?: { url?: string };
    medium?: { url?: string };
    default?: { url?: string };
  },
): string | null {
  return (
    thumbnails?.high?.url ??
    thumbnails?.medium?.url ??
    thumbnails?.default?.url ??
    null
  );
}

interface VideoResource {
  id?: string;
  snippet?: {
    title?: string;
    channelTitle?: string;
    channelId?: string;
    publishedAt?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
    };
  };
  contentDetails?: { duration?: string };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  status?: { privacyStatus?: string };
}

export interface YoutubeVideoStats {
  views: number;
  likes: number;
  comments: number;
  durationSeconds: number;
  privacyStatus: string;
}

export async function fetchVideoStats(
  channelId: string,
  videoIds: string[],
): Promise<Map<string, YoutubeVideoStats>> {
  const map = new Map<string, YoutubeVideoStats>();
  if (videoIds.length === 0) return map;
  const res = await youtubeAuthedFetch(
    channelId,
    `${YOUTUBE_API}/videos?part=snippet,statistics,contentDetails,status&id=${encodeURIComponent(
      videoIds.slice(0, 50).join(","),
    )}`,
  );
  if (!res.ok) {
    throw new YouTubeError(await readGoogleError(res), res.status);
  }
  const data = (await res.json()) as { items?: VideoResource[] };
  for (const item of data.items ?? []) {
    if (!item.id) continue;
    map.set(item.id, {
      views: Number(item.statistics?.viewCount ?? 0) || 0,
      likes: Number(item.statistics?.likeCount ?? 0) || 0,
      comments: Number(item.statistics?.commentCount ?? 0) || 0,
      durationSeconds: parseYoutubeDuration(item.contentDetails?.duration ?? ""),
      privacyStatus: item.status?.privacyStatus ?? "public",
    });
  }
  return map;
}

export interface YoutubeSearchResult {
  videoId: string;
  title: string;
  channelTitle: string;
  channelId: string;
  publishedAt: string | null;
  thumbnailUrl: string | null;
}

export async function searchYoutubeVideos(
  channelId: string,
  options: {
    q: string;
    order: "date" | "viewCount" | "relevance";
    publishedAfterMs?: number;
    videoDuration?: "short" | "medium" | "long";
    maxResults?: number;
  },
): Promise<YoutubeSearchResult[]> {
  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    q: options.q.slice(0, 100),
    order: options.order,
    maxResults: String(Math.min(25, Math.max(1, options.maxResults ?? 10))),
    safeSearch: "moderate",
  });
  if (options.publishedAfterMs) {
    params.set("publishedAfter", new Date(options.publishedAfterMs).toISOString());
  }
  if (options.videoDuration) params.set("videoDuration", options.videoDuration);
  const res = await youtubeAuthedFetch(
    channelId,
    `${YOUTUBE_API}/search?${params.toString()}`,
  );
  if (!res.ok) {
    throw new YouTubeError(await readGoogleError(res), res.status);
  }
  const data = (await res.json()) as {
    items?: {
      id?: { videoId?: string };
      snippet?: {
        title?: string;
        channelTitle?: string;
        channelId?: string;
        publishedAt?: string;
        thumbnails?: {
          high?: { url?: string };
          medium?: { url?: string };
          default?: { url?: string };
        };
      };
    }[];
  };
  return (data.items ?? [])
    .map((item) => ({
      videoId: item.id?.videoId ?? "",
      title: item.snippet?.title || "Untitled video",
      channelTitle: item.snippet?.channelTitle || "",
      channelId: item.snippet?.channelId || "",
      publishedAt: item.snippet?.publishedAt ?? null,
      thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
    }))
    .filter((item) => item.videoId);
}

/** Reads the newest uploads from the channel's uploads playlist with live stats. */
export async function fetchRecentUploads(
  channelId: string,
  limit = 12,
): Promise<ChannelVideo[]> {
  const record = getChannelRecord(channelId);
  let playlistId = record?.uploads_playlist_id ?? null;
  if (!playlistId) {
    const info = await fetchMyChannel(channelId);
    playlistId = info.uploadsPlaylistId;
    if (playlistId) {
      getDb()
        .prepare(
          "UPDATE channels SET uploads_playlist_id = ?, updated_at = ? WHERE id = ?",
        )
        .run(playlistId, Date.now(), channelId);
    }
  }
  if (!playlistId) return [];

  const res = await youtubeAuthedFetch(
    channelId,
    `${YOUTUBE_API}/playlistItems?part=snippet,contentDetails&maxResults=${Math.min(
      50,
      Math.max(1, limit),
    )}&playlistId=${encodeURIComponent(playlistId)}`,
  );
  if (!res.ok) {
    throw new YouTubeError(await readGoogleError(res), res.status);
  }
  const data = (await res.json()) as {
    items?: {
      snippet?: {
        title?: string;
        publishedAt?: string;
        thumbnails?: {
          high?: { url?: string };
          medium?: { url?: string };
          default?: { url?: string };
        };
        resourceId?: { videoId?: string };
      };
      contentDetails?: { videoId?: string; videoPublishedAt?: string };
    }[];
  };
  const items = (data.items ?? [])
    .map((item) => ({
      videoId:
        item.contentDetails?.videoId ?? item.snippet?.resourceId?.videoId ?? "",
      title: item.snippet?.title || "Untitled video",
      publishedAt:
        item.contentDetails?.videoPublishedAt ?? item.snippet?.publishedAt ?? null,
      thumbnailUrl: pickThumbnail(item.snippet?.thumbnails),
    }))
    .filter((item) => item.videoId);

  let stats = new Map<string, YoutubeVideoStats>();
  try {
    stats = await fetchVideoStats(
      channelId,
      items.map((item) => item.videoId),
    );
  } catch (error) {
    console.warn("[youtube] Could not read stats for recent uploads:", error);
  }

  return items.map((item) => {
    const itemStats = stats.get(item.videoId);
    return {
      ...item,
      url: `https://www.youtube.com/watch?v=${item.videoId}`,
      views: itemStats?.views ?? 0,
      likes: itemStats?.likes ?? 0,
      comments: itemStats?.comments ?? 0,
      durationSeconds: itemStats?.durationSeconds ?? 0,
      privacyStatus: itemStats?.privacyStatus ?? "public",
    };
  });
}

export function isOAuthError(error: unknown): boolean {
  return error instanceof YouTubeError && [400, 401].includes(error.status);
}
