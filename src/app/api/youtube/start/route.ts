import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getChannelRecord } from "@/lib/data";
import { randomToken } from "@/lib/crypto";
import { getRedirectUri } from "@/lib/settings";
import { isGoogleConfigured } from "@/lib/credentials";
import { buildGoogleAuthUrl } from "@/lib/youtube";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const origin =
    process.env.APP_URL?.trim().replace(/\/+$/, "") || request.nextUrl.origin;
  const channelsUrl = new URL("/channels", origin);

  if (!isGoogleConfigured()) {
    channelsUrl.searchParams.set("error", "oauth_not_configured");
    return NextResponse.redirect(channelsUrl);
  }

  const mode = request.nextUrl.searchParams.get("mode") === "reconnect" ? "reconnect" : "new";
  const channelId = request.nextUrl.searchParams.get("channelId");
  let stateChannelId: string | null = null;
  let returnTo = "/channels?connected=1";

  if (mode === "reconnect") {
    const channel = channelId ? getChannelRecord(channelId) : undefined;
    if (!channel) {
      channelsUrl.searchParams.set("error", "reconnect_unavailable");
      return NextResponse.redirect(channelsUrl);
    }
    stateChannelId = channel.id;
    returnTo = "/channels?reconnected=1";
  }

  const redirectUri = getRedirectUri(origin);
  const state = randomToken(24);
  const now = Date.now();
  getDb()
    .prepare(
      "INSERT INTO oauth_states (state, channel_id, return_to, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(state, stateChannelId, returnTo, now + 10 * 60 * 1000, now);

  try {
    const url = buildGoogleAuthUrl({ redirectUri, state });
    return NextResponse.redirect(url);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "OAuth setup failed.";
    channelsUrl.searchParams.set("error", "oauth_failed");
    channelsUrl.searchParams.set("detail", detail.slice(0, 200));
    return NextResponse.redirect(channelsUrl);
  }
}
