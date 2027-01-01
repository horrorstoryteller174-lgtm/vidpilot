import { NextRequest, NextResponse } from "next/server";
import { getDb, newId } from "@/lib/db";
import {
  getAutomation,
  getChannelRecordByYoutubeId,
  setActiveChannel,
} from "@/lib/data";
import { encryptSecret } from "@/lib/crypto";
import { getRedirectUri, YOUTUBE_SCOPES } from "@/lib/settings";
import { isGoogleConfigured } from "@/lib/credentials";
import { exchangeCode, fetchMyChannelWithToken } from "@/lib/youtube";
import { syncChannelAnalytics } from "@/lib/analytics";

export const dynamic = "force-dynamic";

function channelsRedirect(origin: string, params: Record<string, string>) {
  const url = new URL("/channels", origin);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return NextResponse.redirect(url);
}

export async function GET(request: NextRequest) {
  const origin =
    process.env.APP_URL?.trim().replace(/\/+$/, "") || request.nextUrl.origin;
  const params = request.nextUrl.searchParams;

  if (!isGoogleConfigured()) {
    return channelsRedirect(origin, { error: "oauth_not_configured" });
  }

  const oauthError = params.get("error");
  if (oauthError) {
    return channelsRedirect(origin, {
      error: oauthError === "access_denied" ? "denied" : "oauth_failed",
      detail: oauthError === "access_denied" ? "" : oauthError,
    });
  }

  const code = params.get("code");
  const state = params.get("state");
  if (!code || !state) {
    return channelsRedirect(origin, { error: "state_invalid" });
  }

  const db = getDb();
  const stateRow = db
    .prepare("SELECT state, channel_id, return_to, expires_at FROM oauth_states WHERE state = ?")
    .get(state) as
    | { state: string; channel_id: string | null; return_to: string; expires_at: number }
    | undefined;
  db.prepare("DELETE FROM oauth_states WHERE state = ?").run(state);

  if (!stateRow || stateRow.expires_at < Date.now()) {
    return channelsRedirect(origin, { error: "state_invalid" });
  }

  try {
    const token = await exchangeCode(code, getRedirectUri(origin));
    const info = await fetchMyChannelWithToken(token.access_token);
    const now = Date.now();
    const existing = getChannelRecordByYoutubeId(info.id);

    if (stateRow.channel_id && stateRow.channel_id !== existing?.id) {
      return channelsRedirect(origin, { error: "channel_mismatch" });
    }

    const refreshTokenEnc = token.refresh_token
      ? encryptSecret(token.refresh_token)
      : existing?.refresh_token_enc ?? "";
    if (!refreshTokenEnc) {
      return channelsRedirect(origin, { error: "no_refresh_token" });
    }

    const accessTokenEnc = encryptSecret(token.access_token);
    const expiresAt = now + Math.max(60, token.expires_in - 60) * 1000;
    const scopes = token.scope || YOUTUBE_SCOPES.join(" ");
    let channelId: string;

    if (existing) {
      channelId = existing.id;
      db.prepare(
        `UPDATE channels SET title = ?, handle = ?, description = ?, thumbnail_url = ?,
          custom_url = ?, access_token_enc = ?, refresh_token_enc = ?, token_expires_at = ?,
          scopes = ?, token_status = 'ok', last_error = NULL, subscriber_count = ?, view_count = ?,
          video_count = ?, uploads_playlist_id = ?, last_synced_at = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        info.title,
        info.handle,
        info.description,
        info.thumbnailUrl,
        info.customUrl,
        accessTokenEnc,
        refreshTokenEnc,
        expiresAt,
        scopes,
        info.subscriberCount,
        info.viewCount,
        info.videoCount,
        info.uploadsPlaylistId,
        now,
        now,
        channelId,
      );
    } else {
      channelId = newId("ch_");
      db.exec("BEGIN");
      try {
        db.prepare("UPDATE channels SET is_active = 0").run();
        db.prepare(
          `INSERT INTO channels (
            id, youtube_channel_id, title, handle, description, thumbnail_url, custom_url,
            is_demo, is_active, token_status, access_token_enc, refresh_token_enc,
            token_expires_at, scopes, subscriber_count, view_count, video_count,
            uploads_playlist_id, connected_at, last_synced_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, 'ok', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          channelId,
          info.id,
          info.title,
          info.handle,
          info.description,
          info.thumbnailUrl,
          info.customUrl,
          accessTokenEnc,
          refreshTokenEnc,
          expiresAt,
          scopes,
          info.subscriberCount,
          info.viewCount,
          info.videoCount,
          info.uploadsPlaylistId,
          now,
          now,
          now,
          now,
        );
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }

    setActiveChannel(channelId);
    getAutomation(channelId);

    try {
      await syncChannelAnalytics(channelId);
    } catch (error) {
      console.warn("[oauth] Initial analytics sync failed:", error);
    }

    return channelsRedirect(origin, {
      notice: existing ? "reconnected" : "connected",
    });
  } catch (error) {
    console.error("[oauth] Callback failed:", error);
    return channelsRedirect(origin, {
      error: "oauth_failed",
      detail: (error instanceof Error ? error.message : "Could not connect the channel.").slice(
        0,
        200,
      ),
    });
  }
}
