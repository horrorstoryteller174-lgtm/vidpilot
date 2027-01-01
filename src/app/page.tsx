import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Bot,
  ChevronRight,
  Clock3,
  Eye,
  Plus,
  Sparkles,
  Timer,
  TrendingUp,
  Users,
  Zap,
} from "lucide-react";
import AreaChart from "@/components/AreaChart";
import AutoRefresh from "@/components/AutoRefresh";
import BrandMark from "@/components/BrandMark";
import Countdown from "@/components/Countdown";
import Flash from "@/components/Flash";
import Sparkline from "@/components/Sparkline";
import StatusChip from "@/components/StatusChip";
import SubmitButton from "@/components/SubmitButton";
import VideoThumb from "@/components/VideoThumb";
import { createVideoNowAction } from "@/app/actions";
import {
  getActiveChannel,
  getAutomation,
  getRecentActivity,
  listCoachActions,
  isActiveJob,
  listJobs,
} from "@/lib/data";
import { ensureAnalyticsSnapshot } from "@/lib/analytics";
import { buildVideoPlan } from "@/lib/planner";
import { flashFromSearch } from "@/lib/notices";
import {
  coachKindLabel,
  deltaInfo,
  formatCompact,
  formatNumber,
  formatSeconds,
  formatWatchTime,
  jobThumbnailUrl,
  signedNumber,
} from "@/lib/format";
import {
  currentTimeMs,
  formatCountdown,
  formatDateOnly,
  formatDays,
  formatDuration,
  formatRunDate,
  formatRunDateTime,
  relativeTime,
} from "@/lib/schedule";
import type { FlashMessage } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Overview" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function DeltaBadge({
  current,
  previous,
}: {
  current: number;
  previous: number;
}) {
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

function ChartDate(date: string, withYear = false): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

function Onboarding() {
  return (
    <div className="flex min-h-[74vh] items-center justify-center">
      <div className="card w-full max-w-3xl overflow-hidden p-7 text-center sm:p-12">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-lime text-forest-deep">
          <BrandMark size={38} />
        </div>
        <p className="eyebrow mt-6 justify-center">No channel connected yet</p>
        <h1 className="display mx-auto mt-3 max-w-2xl text-[clamp(2.5rem,5.2vw,4.4rem)]">
          Put your channel on autopilot.
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-ink-soft">
          Connect a YouTube channel and VidPilot will plan videos, render them with AI,
          write the SEO, upload on schedule and turn analytics into the next move.
        </p>
        <div className="mt-7 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
          <Link href="/channels" className="btn btn-primary btn-lg">
            Connect a YouTube channel
            <ArrowUpRight size={16} />
          </Link>
        </div>
        <p className="mt-5 text-[11px] text-muted">
          Add your Google OAuth keys and Pixazo key in Channels, then sign in with Google.
          VidPilot uploads real videos and reads live analytics.
        </p>
      </div>
    </div>
  );
}

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const flash: FlashMessage | null = flashFromSearch(params);
  const channel = getActiveChannel();
  if (!channel) return <Onboarding />;

  const now = currentTimeMs();
  const automation = getAutomation(channel.id);
  const analytics = await ensureAnalyticsSnapshot(channel.id);
  const jobs = listJobs(channel.id, 16);
  const activeJobs = jobs.filter((job) => isActiveJob(job.status));
  const activity = getRecentActivity(channel.id, 6);
  const coachActions = listCoachActions(channel.id)
    .filter((action) => action.status === "recommended")
    .slice(0, 2);
  const recentJobs = jobs.slice(0, 5);
  const tz = automation.timezone;
  const nextRun = automation.enabled ? automation.nextRunAt : null;

  const previewPlan = buildVideoPlan({
    channelTitle: channel.title,
    niche: automation.niche || "Curious ideas for everyday life",
    audience: automation.audience,
    tone: automation.tone,
    focusKeyword: automation.focusKeyword,
    videoFormat: automation.videoFormat,
    recentTitles: jobs.slice(0, 6).map((job) => job.title),
    seed: nextRun ?? now,
  });
  const nextTitle = activeJobs[0]?.title ?? previewPlan.title;

  const kpis = analytics
    ? [
        {
          label: "Views",
          value: formatCompact(analytics.totals.views),
          exact: `${formatNumber(analytics.totals.views)} views`,
          current: analytics.totals.views,
          previous: analytics.previous.views,
          foot: `${formatNumber(analytics.totals.views)} views in the last 28 days`,
          icon: Eye,
          color: "#2f7d59",
          values: analytics.series.map((day) => day.views),
        },
        {
          label: "Watch time",
          value: formatWatchTime(analytics.totals.watchMinutes),
          exact: `${formatNumber(analytics.totals.watchMinutes)} minutes watched`,
          current: analytics.totals.watchMinutes,
          previous: analytics.previous.watchMinutes,
          foot: `${formatCompact(analytics.totals.watchMinutes)} minutes watched across all videos`,
          icon: Clock3,
          color: "#d9962f",
          values: analytics.series.map((day) => day.watchMinutes),
        },
        {
          label: "New subscribers",
          value: `+${formatCompact(analytics.totals.subscribersGained)}`,
          exact: `${formatNumber(analytics.totals.subscribersGained)} new subscribers`,
          current: analytics.totals.subscribersGained,
          previous: analytics.previous.subscribersGained,
          foot: `Net ${signedNumber(
            analytics.totals.subscribersGained - analytics.totals.subscribersLost,
          )} after ${formatNumber(analytics.totals.subscribersLost)} lost`,
          icon: Users,
          color: "#5d7fd4",
          values: analytics.series.map((day) => day.subscribers),
        },
        {
          label: "Avg. view duration",
          value: formatSeconds(analytics.totals.avgViewDuration),
          exact: `${formatSeconds(analytics.totals.avgViewDuration)} average view duration`,
          current: analytics.totals.avgViewDuration,
          previous: analytics.previous.avgViewDuration,
          foot: `${analytics.totals.avgViewPercentage.toFixed(1)}% average view percentage`,
          icon: Timer,
          color: "#ef765b",
          values: analytics.series.map((day) => day.avgViewDuration),
        },
      ]
    : [];

  const heroSteps = [
    { label: "Idea", hint: "Topic + hook" },
    { label: "Script", hint: `${previewPlan.scenes.length} scenes` },
    { label: "Render", hint: "AI video" },
    { label: "SEO", hint: "Title + tags" },
    { label: "Upload", hint: "YouTube" },
  ];
  const activeStep = activeJobs[0]
    ? activeJobs[0].status === "queued"
      ? 0
      : activeJobs[0].status === "generating"
        ? 2
        : 4
    : 0;

  return (
    <>
      <AutoRefresh enabled={activeJobs.length > 0} />
      <Flash flash={flash} />

      <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="eyebrow">
            <span className="h-1.5 w-1.5 rounded-full bg-forest" aria-hidden="true" />
            {channel.title}
            <span className="font-medium normal-case tracking-normal text-muted/70">
              {formatDateOnly(now, tz)}
            </span>
          </p>
          <h1 className="display mt-3 max-w-3xl text-[clamp(2.7rem,5vw,4.5rem)]">
            Your channel, on autopilot.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft sm:text-[15px]">
            VidPilot picks the idea, makes the video, writes the SEO, uploads it and learns
            from the numbers. You only step in when you want to.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <Link href="/analytics" className="btn btn-ghost">
            View analytics
            <ArrowUpRight size={15} />
          </Link>
          <form action={createVideoNowAction}>
            <input type="hidden" name="channelId" value={channel.id} />
            <SubmitButton className="btn btn-primary" pendingLabel="Planning…">
              <Plus size={16} />
              New video
            </SubmitButton>
          </form>
        </div>
      </header>

      <div className="mt-7 grid gap-4 lg:grid-cols-12">
        <section className="card-dark relative overflow-hidden p-6 sm:p-8 lg:col-span-7">
          <div
            className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full border-[30px] border-lime/10"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -bottom-24 right-20 h-44 w-44 rounded-full bg-lime/[0.07] blur-2xl"
            aria-hidden="true"
          />
          <div className="relative z-10">
            <div className="flex items-center justify-between gap-3">
              <p className="eyebrow text-white/45">Next drop</p>
              <span
                className={`chip border border-white/10 ${
                  automation.enabled ? "bg-lime/15 text-lime" : "bg-white/[0.07] text-white/55"
                }`}
              >
                {automation.enabled
                  ? `Autopilot on · ${automation.publishDays.length * automation.publishTimes.length}× / week`
                  : "Autopilot paused"}
              </span>
            </div>

            {nextRun ? (
              <>
                <div className="mt-5 flex flex-wrap items-end gap-x-8 gap-y-4">
                  <div>
                    <p className="display text-[clamp(3.3rem,7vw,5.5rem)] leading-[0.85] text-lime">
                      <Countdown targetMs={nextRun} initial={formatCountdown(nextRun, now)} />
                    </p>
                    <p className="mt-3 text-[13px] text-white/55">
                      until the next scheduled upload
                    </p>
                  </div>
                  <div className="pb-1">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">
                      Publishes
                    </p>
                    <p className="mt-1.5 text-[15px] font-medium text-white/95">
                      {formatRunDateTime(nextRun, tz)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-white/40">
                      {formatDays(automation.publishDays)} · {automation.publishTimes.join(", ")} · {tz.replace(/_/g, " ")}
                    </p>
                  </div>
                </div>

                <div className="mt-7 rounded-[22px] border border-white/10 bg-black/15 p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/35">
                        {activeJobs[0] ? "In the studio now" : "Queued concept"}
                      </p>
                      <p className="mt-1.5 line-clamp-2 font-display text-[1.35rem] leading-[1.14] tracking-[-0.02em] text-white sm:text-[1.5rem]">
                        {nextTitle}
                      </p>
                    </div>
                    <span className="hidden shrink-0 items-center gap-1.5 rounded-full bg-white/[0.07] px-3 py-1.5 text-[11px] font-medium text-white/65 sm:inline-flex">
                      <Sparkles size={12} className="text-lime" />
                      Magi 2
                    </span>
                  </div>
                  <div className="mt-5 grid grid-cols-5 gap-1.5 sm:gap-2.5">
                    {heroSteps.map((step, index) => (
                      <div key={step.label}>
                        <div
                          className={`h-1.5 rounded-full ${
                            index <= activeStep ? "bg-lime" : "bg-white/15"
                          } ${activeJobs[0] && index === activeStep ? "pulse-soft" : ""}`}
                        />
                        <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-white/65">
                          {step.label}
                        </p>
                        <p className="mt-0.5 hidden text-[10px] text-white/35 sm:block">
                          {step.hint}
                        </p>
                      </div>
                    ))}
                  </div>
                  <p className="mt-4 text-[11px] leading-relaxed text-white/40">
                    {activeJobs[0]
                      ? `${activeJobs[0].stageLabel} · ${activeJobs[0].progress}% complete. This page updates itself.`
                      : `Configured for ${automation.videoFormat === "short" ? "vertical Shorts" : "widescreen long-form"} · focus “${automation.focusKeyword || previewPlan.seo.keyword}”. No clicks needed.`}
                  </p>
                </div>
              </>
            ) : (
              <div className="mt-5 max-w-xl">
                <p className="display text-[clamp(2.5rem,5vw,4rem)] leading-[0.95] text-white">
                  Autopilot is paused.
                </p>
                <p className="mt-3 text-sm leading-relaxed text-white/55">
                  Turn it on once in Pipeline. VidPilot will take the next slot, plan the
                  video, render it, write the SEO and upload it for you.
                </p>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <Link href="/pipeline" className="btn btn-lime">
                {automation.enabled ? "Open pipeline" : "Turn on autopilot"}
                <ArrowRight size={15} />
              </Link>
              <form action={createVideoNowAction}>
                <input type="hidden" name="channelId" value={channel.id} />
                <SubmitButton className="btn btn-ghost-light" pendingLabel="Planning…">
                  <Zap size={15} />
                  Create now
                </SubmitButton>
              </form>
            </div>
          </div>
        </section>

        <section className="card flex flex-col p-5 sm:p-6 lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Autopilot log</p>
              <h2 className="display mt-1.5 text-[1.85rem]">What it has been doing</h2>
            </div>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-lime-soft text-forest">
              <Bot size={18} />
            </span>
          </div>

          {activity.length > 0 ? (
            <ol className="mt-5 flex-1">
              {activity.map((item, index) => {
                const previous = index > 0 ? activity[index - 1] : null;
                const showTitle = !previous || previous.jobId !== item.jobId;
                return (
                  <li key={item.id} className="relative flex gap-3.5 pb-4 last:pb-0">
                    {index < activity.length - 1 ? (
                      <span
                        className="absolute left-[5px] top-3.5 h-[calc(100%-4px)] w-px bg-line"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span
                      className={`relative z-10 mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full border-2 border-surface ${
                        item.level === "success"
                          ? "bg-[#53a265]"
                          : item.level === "error"
                            ? "bg-danger"
                            : item.level === "warning"
                              ? "bg-amber"
                              : "bg-[#93a39a]"
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      {showTitle ? (
                        <Link
                          href={`/pipeline/${item.jobId}`}
                          className="line-clamp-1 text-[13px] font-semibold tracking-[-0.01em] hover:underline hover:underline-offset-4"
                        >
                          {item.jobTitle}
                        </Link>
                      ) : null}
                      <p
                        className={
                          showTitle
                            ? "mt-0.5 text-xs leading-relaxed text-ink-soft"
                            : "text-[13px] font-medium leading-snug tracking-[-0.01em] text-ink"
                        }
                      >
                        {item.message}
                      </p>
                      <p className="mt-1 text-[10px] font-medium uppercase tracking-[0.1em] text-muted">
                        {relativeTime(item.createdAt)} · {item.stage}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="mt-6 flex flex-1 flex-col items-start justify-center rounded-2xl border border-dashed border-line-strong px-5 py-8">
              <p className="font-display text-[1.35rem]">It is quiet in here.</p>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                Create a video and every step the system takes will show up here.
              </p>
            </div>
          )}

          <Link
            href="/pipeline"
            className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-forest"
          >
            View the full pipeline
            <ArrowRight size={13} />
          </Link>
        </section>
      </div>

      <section className="mt-8">
        <div className="mb-3.5 flex items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Performance</p>
            <h2 className="display mt-1.5 text-[1.9rem]">Last 28 days</h2>
          </div>
          <Link
            href="/analytics"
            className="link-underline hidden items-center gap-1 text-xs font-semibold text-ink-soft sm:inline-flex"
          >
            Full analytics
            <ArrowUpRight size={13} />
          </Link>
        </div>

        {analytics ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {kpis.map((kpi, index) => {
              const Icon = kpi.icon;
              return (
                <article
                  key={kpi.label}
                  className="card fade-up p-5 sm:p-5"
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
        ) : (
          <div className="card flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-display text-[1.4rem]">Analytics are not available yet.</p>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-muted">
                VidPilot could not read this channel&apos;s numbers. Reconnect the channel or
                refresh analytics to try again.
              </p>
            </div>
            <Link href="/analytics" className="btn btn-ghost btn-sm">
              Open analytics
              <ArrowUpRight size={14} />
            </Link>
          </div>
        )}
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-12">
        <section className="card p-5 sm:p-6 lg:col-span-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Views</p>
              <h2 className="display mt-1.5 text-[1.8rem]">Channel momentum</h2>
            </div>
            {analytics ? (
              <div className="text-right">
                <p className="text-[1.6rem] font-semibold leading-none tabular-nums tracking-[-0.03em]">
                  {formatCompact(analytics.totals.views)}
                </p>
                <p className="mt-1 text-[11px] text-muted">views in 28 days</p>
              </div>
            ) : null}
          </div>
          {analytics ? (
            <>
              <div className="mt-4">
                <AreaChart
                  data={analytics.series.map((day) => ({
                    label: ChartDate(day.date, true),
                    shortLabel: ChartDate(day.date),
                    value: day.views,
                  }))}
                  valueKind="views"
                  color="#2f7d59"
                  height={330}
                  unitLabel="views"
                />
              </div>
              <div className="mt-5 grid grid-cols-3 gap-3 border-t border-line pt-4">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.11em] text-muted">
                    Avg / day
                  </p>
                  <p className="mt-1 text-[13px] font-semibold tabular-nums">
                    {formatNumber(analytics.totals.views / Math.max(1, analytics.period.days))}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.11em] text-muted">
                    Best day
                  </p>
                  <p className="mt-1 text-[13px] font-semibold tabular-nums">
                    {analytics.series.length > 0
                      ? `${formatCompact(
                          analytics.series.reduce((best, day) =>
                            day.views > best.views ? day : best,
                          analytics.series[0]).views,
                        )} · ${ChartDate(
                          analytics.series.reduce((best, day) =>
                            day.views > best.views ? day : best,
                          analytics.series[0]).date,
                        )}`
                      : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.11em] text-muted">
                    Avg. viewed
                  </p>
                  <p className="mt-1 text-[13px] font-semibold tabular-nums">
                    {analytics.totals.avgViewPercentage.toFixed(1)}%
                  </p>
                </div>
              </div>
            </>
          ) : (
            <div className="mt-5 grid min-h-[220px] place-items-center rounded-2xl border border-dashed border-line-strong text-sm text-muted">
              Waiting for the first analytics sync.
            </div>
          )}
        </section>

        <section className="card flex flex-col p-5 sm:p-6 lg:col-span-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="eyebrow">Coach</p>
              <h2 className="display mt-1.5 text-[1.8rem]">Where to grow next</h2>
            </div>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-coral-soft text-[#b85138]">
              <Sparkles size={18} />
            </span>
          </div>

          {coachActions.length > 0 ? (
            <div className="mt-5 flex-1 space-y-3">
              {coachActions.map((action) => (
                <Link
                  key={action.id}
                  href="/coach"
                  className="group block rounded-[20px] border border-line bg-[#fbf9f4] p-4 transition-all hover:-translate-y-0.5 hover:border-forest/30 hover:bg-surface hover:shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="chip chip-gray">{coachKindLabel(action.kind)}</span>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                      {action.impact}
                    </span>
                  </div>
                  <p className="mt-2.5 font-display text-[1.25rem] leading-[1.12] tracking-[-0.02em]">
                    {action.title}
                  </p>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-ink-soft">
                    {action.description}
                  </p>
                  <p className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-forest">
                    Review suggestion
                    <ArrowUpRight size={12} />
                  </p>
                </Link>
              ))}
            </div>
          ) : (
            <div className="mt-5 flex flex-1 flex-col items-start justify-center rounded-2xl border border-dashed border-line-strong px-5 py-8">
              <p className="font-display text-[1.3rem]">No open suggestions.</p>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                The coach will add a new action when fresh analytics arrive.
              </p>
            </div>
          )}

          <Link
            href="/coach"
            className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-forest"
          >
            Open channel coach
            <ArrowRight size={13} />
          </Link>
        </section>
      </div>

      <section className="card mt-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Studio</p>
            <h2 className="display mt-1.5 text-[1.8rem]">Recent videos</h2>
          </div>
          <Link
            href="/pipeline"
            className="link-underline inline-flex items-center gap-1 text-xs font-semibold text-ink-soft"
          >
            Open pipeline
            <ArrowUpRight size={13} />
          </Link>
        </div>

        {recentJobs.length > 0 ? (
          <div className="mt-4 -mx-1.5">
            {recentJobs.map((job) => {
              const stats = analytics?.topVideos.find(
                (video) =>
                  video.jobId === job.id ||
                  (job.youtubeVideoId && video.videoId === job.youtubeVideoId),
              );
              return (
                <Link
                  key={job.id}
                  href={`/pipeline/${job.id}`}
                  className="group flex items-center gap-3 rounded-2xl px-2 py-3 transition-colors hover:bg-[#f7f4ed] sm:gap-4"
                >
                  <div className="w-[88px] shrink-0 sm:w-[122px]">
                    <VideoThumb
                      title={job.title}
                      seed={job.id}
                      format={job.format}
                      imageUrl={jobThumbnailUrl(job)}
                      className="aspect-video w-full rounded-xl"
                      compact
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-[14px] font-medium tracking-[-0.01em] group-hover:underline group-hover:underline-offset-4">
                      {job.title}
                    </p>
                    <p className="mt-1 text-[11px] text-muted">
                      {job.status === "published"
                        ? `${formatRunDate(job.publishedAt ?? job.createdAt, tz)} · ${formatDuration(job.durationSeconds)}`
                        : job.stageLabel}
                      <span className="mx-1.5 opacity-40">·</span>
                      {job.format === "short" ? "Shorts" : "Long-form"}
                    </p>
                  </div>
                  <div className="hidden shrink-0 text-right sm:block">
                    <p className="text-sm font-semibold tabular-nums">
                      {stats ? formatCompact(stats.views) : "—"}
                    </p>
                    <p className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.1em] text-muted">
                      views
                    </p>
                  </div>
                  <span className="hidden md:inline-flex">
                    <StatusChip status={job.status} />
                  </span>
                  <ChevronRight
                    size={16}
                    className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                  />
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="mt-5 rounded-2xl border border-dashed border-line-strong px-5 py-10 text-center">
            <p className="font-display text-[1.35rem]">No videos yet.</p>
            <p className="mt-1.5 text-xs text-muted">
              Use New video above to make the first one.
            </p>
          </div>
        )}
      </section>
    </>
  );
}
