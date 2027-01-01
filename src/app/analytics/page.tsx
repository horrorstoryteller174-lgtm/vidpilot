import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowUpRight,
  ChevronRight,
  CircleAlert,
  Clock3,
  Eye,
  RefreshCw,
  Search,
  Sparkles,
  Timer,
  TrendingUp,
  Users,
} from "lucide-react";
import AnalyticsChart from "@/components/AnalyticsChart";
import ChannelMonitorCard from "@/components/ChannelMonitorCard";
import Flash from "@/components/Flash";
import SmartLink from "@/components/SmartLink";
import Sparkline from "@/components/Sparkline";
import SubmitButton from "@/components/SubmitButton";
import VideoThumb from "@/components/VideoThumb";
import { refreshAnalyticsAction } from "@/app/actions";
import { getActiveChannel, getAutomation, listCoachActions } from "@/lib/data";
import { ensureAnalyticsSnapshot } from "@/lib/analytics";
import { getChannelMonitor } from "@/lib/monitor";
import { flashFromSearch } from "@/lib/notices";
import {
  deltaInfo,
  formatCompact,
  formatNumber,
  formatSeconds,
  formatWatchTime,
  signedNumber,
} from "@/lib/format";
import type { AnalyticsVideo, FlashMessage } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Analytics" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TRAFFIC_COLORS = ["#2f7d59", "#d9962f", "#5d7fd4", "#ef765b", "#8a6fc9", "#93a39a"];

function shortDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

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

function DeltaBadge({ current, previous }: { current: number; previous: number }) {
  const delta = deltaInfo(current, previous);
  return (
    <span
      className="inline-flex items-center"
      title={`${delta.label} compared with the previous 28 days`}
    >
      <span
        className={`chip ${
          delta.direction === "up"
            ? "chip-green"
            : delta.direction === "down"
              ? "chip-red"
              : "chip-gray"
        }`}
      >
        {delta.direction === "flat" ? (
          <ChevronRight size={11} />
        ) : (
          <TrendingUp size={11} className={delta.direction === "down" ? "rotate-180" : ""} />
        )}
        {delta.label}
      </span>
    </span>
  );
}

function videoLinkProps(video: AnalyticsVideo): { href: string; external: boolean } {
  if (video.jobId) return { href: `/pipeline/${video.jobId}`, external: false };
  if (video.url) return { href: video.url, external: true };
  return { href: "#", external: false };
}

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const notices: Record<string, FlashMessage> = {
    analytics_refreshed: {
      type: "success",
      message: "Analytics refreshed from YouTube.",
    },
    monitor_refreshed: {
      type: "success",
      message: "Live channel status refreshed from YouTube.",
    },
  };
  const flash = flashFromSearch(params, { notices });
  const channel = getActiveChannel();
  if (!channel) redirect("/channels");

  const automation = getAutomation(channel.id);
  const snapshot = await ensureAnalyticsSnapshot(channel.id);
  const monitor = await getChannelMonitor(channel.id);
  const coachActions = listCoachActions(channel.id)
    .filter((action) => action.status === "recommended")
    .slice(0, 2);

  const header = (
    <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <p className="eyebrow">
          <span className="h-1.5 w-1.5 rounded-full bg-forest" aria-hidden="true" />
          Analytics · {channel.title}
        </p>
        <h1 className="display mt-3 max-w-3xl text-[clamp(2.7rem,5vw,4.4rem)]">
          What the numbers are telling you.
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft sm:text-[15px]">
          The last 28 days, compared with the 28 days before. VidPilot reads these numbers
          automatically and turns the gaps into changes on your channel.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
        <form action={refreshAnalyticsAction}>
          <input type="hidden" name="channelId" value={channel.id} />
          <SubmitButton className="btn btn-ghost" pendingLabel="Refreshing from YouTube…">
            <RefreshCw size={15} />
            Refresh from YouTube
          </SubmitButton>
        </form>
      </div>
    </header>
  );

  if (!snapshot) {
    return (
      <>
        <Flash flash={flash} />
        {header}
        <ChannelMonitorCard channel={channel} monitor={monitor} />
        <div className="card mt-7 flex flex-col items-start gap-4 p-7 sm:p-9">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-amber-soft text-[#946316]">
            <CircleAlert size={22} />
          </span>
          <div>
            <h2 className="display text-[2rem]">Analytics could not be loaded.</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
              {channel.lastError ||
                "YouTube did not return a report for this channel yet. A new channel can take a day or two to show data."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <form action={refreshAnalyticsAction}>
              <input type="hidden" name="channelId" value={channel.id} />
              <SubmitButton className="btn btn-primary" pendingLabel="Refreshing from YouTube…">
                <RefreshCw size={15} />
                Try again
              </SubmitButton>
            </form>
            <Link href="/channels" className="btn btn-ghost">
              Check channel connection
            </Link>
          </div>
        </div>
      </>
    );
  }

  const totals = snapshot.totals;
  const previous = snapshot.previous;
  const avgPct = totals.avgViewPercentage;
  const retentionSignal =
    avgPct <= 0
      ? "There is not enough watch data yet. Keep publishing and check again after a few days."
      : avgPct >= 50
        ? `Viewers watch ${avgPct.toFixed(1)}% of an average video. Retention is healthy — longer story arcs should hold up.`
        : `Viewers watch ${avgPct.toFixed(1)}% of an average video. A tighter edit or a faster hook is the clearest next test.`;
  const subscriberMax = Math.max(
    totals.subscribersGained,
    totals.subscribersLost,
    1,
  );
  const trafficMax = Math.max(...snapshot.trafficSources.map((item) => item.views), 1);

  const kpis = [
    {
      label: "Views",
      value: formatCompact(totals.views),
      exact: `${formatNumber(totals.views)} views`,
      current: totals.views,
      previous: previous.views,
      foot: `${formatNumber(totals.views)} total views in ${snapshot.period.days} days`,
      icon: Eye,
      color: "#2f7d59",
      values: snapshot.series.map((day) => day.views),
    },
    {
      label: "Watch time",
      value: formatWatchTime(totals.watchMinutes),
      exact: `${formatNumber(totals.watchMinutes)} minutes watched`,
      current: totals.watchMinutes,
      previous: previous.watchMinutes,
      foot: `${formatCompact(totals.watchMinutes)} minutes watched · ${formatSeconds(totals.avgViewDuration)} average`,
      icon: Clock3,
      color: "#d9962f",
      values: snapshot.series.map((day) => day.watchMinutes),
    },
    {
      label: "New subscribers",
      value: `+${formatCompact(totals.subscribersGained)}`,
      exact: `${formatNumber(totals.subscribersGained)} new subscribers`,
      current: totals.subscribersGained,
      previous: previous.subscribersGained,
      foot: `Net ${signedNumber(totals.subscribersGained - totals.subscribersLost)} after ${formatNumber(totals.subscribersLost)} lost`,
      icon: Users,
      color: "#5d7fd4",
      values: snapshot.series.map((day) => day.subscribers),
    },
    {
      label: "Avg. view duration",
      value: formatSeconds(totals.avgViewDuration),
      exact: `${formatSeconds(totals.avgViewDuration)} average view duration`,
      current: totals.avgViewDuration,
      previous: previous.avgViewDuration,
      foot: `${avgPct.toFixed(1)}% average view percentage`,
      icon: Timer,
      color: "#ef765b",
      values: snapshot.series.map((day) => day.avgViewDuration),
    },
  ];

  return (
    <>
      <Flash flash={flash} />
      {header}

      <div className="mt-7 flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <span className="chip chip-gray">
          {shortDate(snapshot.period.start)} – {shortDate(snapshot.period.end)}
        </span>
        <span>
          {`Synced from YouTube Analytics · updated ${new Date(snapshot.updatedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`}
        </span>
      </div>

      <ChannelMonitorCard channel={channel} monitor={monitor} />

      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi, index) => {
          const Icon = kpi.icon;
          return (
            <article
              key={kpi.label}
              className="card fade-up p-5"
              style={{ animationDelay: `${index * 55}ms` }}
              title={kpi.exact}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-muted">
                  {kpi.label}
                </p>
                <span
                  className="grid h-8 w-8 place-items-center rounded-full"
                  style={{ background: `${kpi.color}17`, color: kpi.color }}
                >
                  <Icon size={15} strokeWidth={2} />
                </span>
              </div>
              <p className="display mt-4 text-[clamp(2rem,2.8vw,2.6rem)] leading-none tabular-nums">
                {kpi.value}
              </p>
              <div className="mt-4 flex items-end justify-between gap-2">
                <DeltaBadge current={kpi.current} previous={kpi.previous} />
                <Sparkline values={kpi.values} color={kpi.color} />
              </div>
              <p className="mt-4 border-t border-line pt-3 text-[11px] leading-relaxed text-muted">
                {kpi.foot}
              </p>
            </article>
          );
        })}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-12">
        <section className="card p-5 sm:p-6 lg:col-span-8">
          <AnalyticsChart series={snapshot.series} />
          <div className="mt-5 grid grid-cols-3 gap-3 border-t border-line pt-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.11em] text-muted">
                Avg / day
              </p>
              <p className="mt-1 text-[13px] font-semibold tabular-nums">
                {formatNumber(totals.views / Math.max(1, snapshot.period.days))}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.11em] text-muted">
                Best day
              </p>
              <p className="mt-1 text-[13px] font-semibold tabular-nums">
                {snapshot.series.length > 0
                  ? `${formatCompact(
                      snapshot.series.reduce((best, day) =>
                        day.views > best.views ? day : best,
                      snapshot.series[0]).views,
                    )} · ${shortDate(
                      snapshot.series.reduce((best, day) =>
                        day.views > best.views ? day : best,
                      snapshot.series[0]).date,
                    )}`
                  : "—"}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.11em] text-muted">
                Avg. viewed
              </p>
              <p className="mt-1 text-[13px] font-semibold tabular-nums">
                {avgPct.toFixed(1)}%
              </p>
            </div>
          </div>
        </section>

        <div className="min-w-0 space-y-4 lg:col-span-4">
          <section className="card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Audience</p>
                <h2 className="display mt-1.5 text-[1.75rem]">Growth &amp; retention</h2>
              </div>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-sky-soft text-[#3f63ad]">
                <Users size={18} />
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4">
              <div>
                <p className="display text-[2rem] leading-none tabular-nums">
                  {signedNumber(totals.subscribersGained - totals.subscribersLost)}
                </p>
                <p className="mt-1.5 text-[11px] text-muted">net subscribers</p>
              </div>
              <div>
                <p className="display text-[2rem] leading-none tabular-nums">
                  {avgPct.toFixed(1)}%
                </p>
                <p className="mt-1.5 text-[11px] text-muted">avg. view percentage</p>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted">Gained</span>
                  <span className="font-semibold tabular-nums">+{formatNumber(totals.subscribersGained)}</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#e9e5da]">
                  <div
                    className="h-full rounded-full bg-forest"
                    style={{
                      width: `${Math.max(3, (totals.subscribersGained / subscriberMax) * 100)}%`,
                    }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted">Lost</span>
                  <span className="font-semibold tabular-nums">
                    −{formatNumber(totals.subscribersLost)}
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#e9e5da]">
                  <div
                    className="h-full rounded-full bg-coral"
                    style={{
                      width: `${Math.max(3, (totals.subscribersLost / subscriberMax) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            <p className="mt-4 rounded-2xl bg-[#f8f6f0] px-3.5 py-3 text-[11px] leading-relaxed text-ink-soft">
              <span className="font-semibold text-ink">Signal: </span>
              {retentionSignal}
            </p>
          </section>

          <section className="card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Discovery</p>
                <h2 className="display mt-1.5 text-[1.75rem]">Where views come from</h2>
              </div>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-lime-soft text-forest">
                <Search size={18} />
              </span>
            </div>

            {snapshot.trafficSources.length > 0 ? (
              <ul className="mt-5 space-y-3.5">
                {snapshot.trafficSources.slice(0, 6).map((item, index) => (
                  <li key={item.source}>
                    <div className="flex items-center justify-between gap-3 text-[12px]">
                      <span className="truncate font-medium text-ink-soft">{item.source}</span>
                      <span className="shrink-0 tabular-nums text-muted">
                        {formatCompact(item.views)}
                        <span className="ml-1.5 text-[10px] opacity-70">
                          {Math.round((item.views / Math.max(1, totals.views)) * 100)}%
                        </span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#efebe2]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(4, (item.views / trafficMax) * 100)}%`,
                          background: TRAFFIC_COLORS[index % TRAFFIC_COLORS.length],
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-xs leading-relaxed text-muted">
                Traffic sources appear once the channel has views in this window.
              </p>
            )}
          </section>
        </div>
      </div>

      <section className="card mt-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Content</p>
            <h2 className="display mt-1.5 text-[1.85rem]">Top videos</h2>
          </div>
          <p className="text-[11px] text-muted">Ranked by views in this window</p>
        </div>

        {snapshot.topVideos.length > 0 ? (
          <>
            <div className="mt-5 hidden md:block">
              <div className="grid grid-cols-[minmax(0,1fr)_84px_100px_160px_72px] items-center gap-4 px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                <span>Video</span>
                <span className="text-right">Views</span>
                <span className="text-right">Watch time</span>
                <span>Avg. viewed</span>
                <span className="text-right">Subs</span>
              </div>
              {snapshot.topVideos.map((video) => {
                const link = videoLinkProps(video);
                return (
                  <div
                    key={video.videoId}
                    className="grid grid-cols-[minmax(0,1fr)_84px_100px_160px_72px] items-center gap-4 border-t border-line px-3 py-3.5"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <SmartLink
                        href={link.href}
                        external={link.external}
                        className="w-[112px] shrink-0"
                      >
                        <VideoThumb
                          title={video.title}
                          imageUrl={video.thumbnailUrl}
                          seed={video.videoId}
                          className="aspect-video w-full rounded-xl"
                          compact
                        />
                      </SmartLink>
                      <div className="min-w-0">
                        <SmartLink
                          href={link.href}
                          external={link.external}
                          className="line-clamp-2 text-[13px] font-medium leading-snug tracking-[-0.01em] hover:underline hover:underline-offset-4"
                        >
                          {video.title}
                        </SmartLink>
                        <p className="mt-1 text-[11px] text-muted">
                          {publishedLabel(video.publishedAt)}
                          {video.jobId ? (
                            <>
                              <span className="mx-1.5 opacity-40">·</span>
                              Made by VidPilot
                            </>
                          ) : null}
                          {link.external ? (
                            <span className="ml-1.5 inline-flex items-center gap-0.5 text-forest">
                              YouTube <ArrowUpRight size={10} />
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                    <div className="text-right text-[13px] font-semibold tabular-nums">
                      {formatCompact(video.views)}
                    </div>
                    <div className="text-right text-xs tabular-nums text-ink-soft">
                      {formatWatchTime(video.watchMinutes)}
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold tabular-nums">
                          {video.avgViewPercentage.toFixed(1)}%
                        </span>
                        <span className="text-[10px] text-muted">
                          {formatSeconds(video.avgViewDuration)}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e9e5da]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, Math.max(2, video.avgViewPercentage))}%`,
                            background: video.avgViewPercentage >= 50 ? "#3f8a54" : "#d9962f",
                          }}
                        />
                      </div>
                    </div>
                    <div className="text-right text-xs font-medium tabular-nums text-ink-soft">
                      +{formatCompact(video.subscribersGained)}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-3 space-y-1 md:hidden">
              {snapshot.topVideos.map((video) => {
                const link = videoLinkProps(video);
                return (
                  <SmartLink
                    key={video.videoId}
                    href={link.href}
                    external={link.external}
                    className="flex items-center gap-3 rounded-2xl p-2.5 transition-colors hover:bg-[#f7f4ed]"
                  >
                    <div className="w-24 shrink-0">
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
                        {formatCompact(video.views)} views
                        <span className="mx-1.5 opacity-40">·</span>
                        {video.avgViewPercentage.toFixed(1)}% viewed
                      </p>
                    </div>
                    <ChevronRight size={15} className="shrink-0 text-muted" />
                  </SmartLink>
                );
              })}
            </div>
          </>
        ) : (
          <div className="mt-5 rounded-2xl border border-dashed border-line-strong px-5 py-10 text-center">
            <p className="font-display text-[1.35rem]">No per-video data yet.</p>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-muted">
              When videos collect views in this window they will be ranked here by views,
              watch time and retention.
            </p>
          </div>
        )}
      </section>

      {coachActions.length > 0 ? (
        <section className="card-dark mt-4 flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <p className="eyebrow text-white/45">
              <Sparkles size={13} className="text-lime" />
              Coach is already on it
            </p>
            <h2 className="display mt-2.5 text-[clamp(2rem,3.4vw,2.8rem)] leading-[1.02] text-white">
              Numbers only matter when they change the next video.
            </h2>
            <ul className="mt-4 space-y-2">
              {coachActions.map((action) => (
                <li key={action.id} className="flex items-start gap-2.5 text-[13px] text-white/70">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-lime" aria-hidden="true" />
                  {action.title}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Link href="/coach" className="btn btn-lime">
              Open channel coach
              <ArrowUpRight size={15} />
            </Link>
          </div>
        </section>
      ) : null}

      <p className="mt-5 text-[11px] leading-relaxed text-muted">
        Channel timezone for publishing: {automation.timezone.replace(/_/g, " ")}. YouTube
        Analytics can lag by one to three days.
      </p>
    </>
  );
}
