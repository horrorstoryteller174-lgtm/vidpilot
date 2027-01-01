import {
  ArrowUpRight,
  CircleAlert,
  RefreshCw,
} from "lucide-react";
import SubmitButton from "./SubmitButton";
import VideoThumb from "./VideoThumb";
import { refreshMonitorAction } from "@/app/actions";
import { formatCompact, formatSeconds } from "@/lib/format";
import { relativeTime } from "@/lib/schedule";
import type { ChannelMonitorData } from "@/lib/monitor";
import type { Channel } from "@/lib/types";

function publishedLabel(value: string | null): string {
  if (!value) return "Publish date unavailable";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Publish date unavailable";
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default function ChannelMonitorCard({
  channel,
  monitor,
}: {
  channel: Channel;
  monitor: ChannelMonitorData;
}) {
  return (
    <section className="card mt-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Live monitor</p>
          <h2 className="display mt-1.5 text-[1.85rem]">Channel status</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-muted">
            Read straight from YouTube — no need to open YouTube Studio.
          </p>
        </div>
        <form action={refreshMonitorAction}>
          <input type="hidden" name="channelId" value={channel.id} />
          <SubmitButton className="btn btn-ghost btn-sm" pendingLabel="Checking YouTube…">
            <RefreshCw size={13} />
            Refresh live status
          </SubmitButton>
        </form>
      </div>

      {monitor.error ? (
        <div className="mt-4 flex items-start gap-2 rounded-2xl bg-amber-soft px-3.5 py-3 text-[11px] leading-relaxed text-[#7c5614]">
          <CircleAlert size={14} className="mt-0.5 shrink-0" />
          <span>{monitor.error}</span>
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: "Subscribers",
            value: formatCompact(channel.subscriberCount),
            foot: "Live on the channel",
          },
          {
            label: "Total views",
            value: formatCompact(channel.viewCount),
            foot: "All videos on the channel",
          },
          {
            label: "Videos",
            value: formatCompact(channel.videoCount),
            foot: "Public uploads on the channel",
          },
          {
            label: "Connection",
            value: channel.tokenStatus === "ok" ? "Connected" : "Needs reconnect",
            foot: channel.lastSyncedAt
              ? `Last sync ${relativeTime(channel.lastSyncedAt)}`
              : "First sync pending",
          },
        ].map((tile) => (
          <div key={tile.label} className="rounded-2xl bg-[#f8f6f0] px-4 py-3.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
              {tile.label}
            </p>
            <p className="mt-2 text-[1.3rem] font-semibold leading-none tabular-nums tracking-[-0.02em]">
              {tile.value}
            </p>
            <p className="mt-2 text-[11px] text-muted">{tile.foot}</p>
          </div>
        ))}
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-muted">
            Latest uploads on YouTube
          </p>
          <span className="text-[11px] text-muted">
            {monitor.videosUpdatedAt
              ? `Checked ${relativeTime(monitor.videosUpdatedAt)}`
              : "Not checked yet"}
          </span>
        </div>

        {monitor.videos.length > 0 ? (
          <ul className="mt-3 -mx-1.5 space-y-0.5">
            {monitor.videos.slice(0, 6).map((video) => (
              <li key={video.videoId}>
                <a
                  href={video.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-3 rounded-2xl px-2 py-2.5 transition-colors hover:bg-[#f7f4ed]"
                >
                  <div className="w-[96px] shrink-0 sm:w-[116px]">
                    <VideoThumb
                      title={video.title}
                      imageUrl={video.thumbnailUrl}
                      seed={video.videoId}
                      className="aspect-video w-full rounded-xl"
                      compact
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[13px] font-medium leading-snug">
                      {video.title}
                    </p>
                    <p className="mt-1 text-[11px] text-muted">
                      {publishedLabel(video.publishedAt)}
                      <span className="mx-1.5 opacity-40">·</span>
                      {video.privacyStatus}
                      {video.durationSeconds > 0 ? (
                        <>
                          <span className="mx-1.5 opacity-40">·</span>
                          {formatSeconds(video.durationSeconds)}
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="hidden shrink-0 text-right sm:block">
                    <p className="text-[13px] font-semibold tabular-nums">
                      {formatCompact(video.views)}
                    </p>
                    <p className="mt-0.5 text-[10px] text-muted">
                      views · {formatCompact(video.likes)} likes
                    </p>
                  </div>
                  <ArrowUpRight size={14} className="shrink-0 text-muted" />
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-xs leading-relaxed text-muted">
            No uploads returned yet. Refresh live status after the channel is connected.
          </p>
        )}
      </div>
    </section>
  );
}
