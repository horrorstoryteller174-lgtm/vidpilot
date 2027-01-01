import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CircleCheck,
  Clock3,
  Eye,
  Lightbulb,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  X,
  Zap,
} from "lucide-react";
import Flash from "@/components/Flash";
import SubmitButton from "@/components/SubmitButton";
import {
  applyCoachActionAction,
  dismissCoachActionAction,
} from "@/app/actions";
import { getActiveChannel, getAutomation, listCoachActions } from "@/lib/data";
import { ensureAnalyticsSnapshot } from "@/lib/analytics";
import { firstParam, flashFromSearch } from "@/lib/notices";
import {
  coachActionCta,
  coachKindLabel,
  formatCompact,
  signedNumber,
} from "@/lib/format";
import { formatDateTimeLocal } from "@/lib/schedule";
import type { CoachAction, FlashMessage } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Coach" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const KIND_CHIP: Record<string, string> = {
  focus: "chip chip-green",
  format: "chip chip-blue",
  cadence: "chip chip-violet",
  experiment: "chip chip-amber",
  seo: "chip chip-gray",
};

const LOOP_STEPS = [
  {
    icon: BarChart3,
    title: "Measure",
    copy: "Pulls views, watch time, subscribers, retention and traffic sources from YouTube every 15 minutes.",
  },
  {
    icon: Target,
    title: "Diagnose",
    copy: "Compares this 28-day window with the previous one and names the biggest gap.",
  },
  {
    icon: Zap,
    title: "Act",
    copy: "Turns the finding into one concrete change: a format, cadence, focus keyword or queued video.",
  },
  {
    icon: TrendingUp,
    title: "Learn",
    copy: "Records the action, watches the next 28 days and replaces suggestions that no longer fit.",
  },
];

const GUARDRAILS = [
  "Uses the same niche, tone and audience you approved in Pipeline.",
  "Flags AI-generated scenes with YouTube's altered or synthetic content disclosure.",
  "Never edits a live video's metadata unless you save it in the SEO package.",
  "Stops on auth, quota or render errors and records the exact reason in the job log.",
];

function ActionButtons({
  action,
  tone = "light",
}: {
  action: CoachAction;
  tone?: "light" | "dark";
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <form action={applyCoachActionAction}>
        <input type="hidden" name="actionId" value={action.id} />
        <SubmitButton
          className={tone === "dark" ? "btn btn-lime" : "btn btn-primary"}
          pendingLabel="Applying…"
        >
          <Zap size={15} />
          {coachActionCta(action.kind)}
        </SubmitButton>
      </form>
      <form action={dismissCoachActionAction}>
        <input type="hidden" name="actionId" value={action.id} />
        <SubmitButton
          className={tone === "dark" ? "btn btn-ghost-light" : "btn btn-soft"}
          pendingLabel="Dismissing…"
        >
          <X size={14} />
          Not now
        </SubmitButton>
      </form>
    </div>
  );
}

export default async function CoachPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const notices: Record<string, FlashMessage> = {
    applied: {
      type: "success",
      message:
        firstParam(params.detail) || "Action applied to your automation.",
    },
    dismissed: {
      type: "success",
      message: "Suggestion dismissed. The coach will replace it when the data changes.",
    },
    already_handled: {
      type: "info",
      message: "That suggestion was already handled.",
    },
  };
  const flash = flashFromSearch(params, { notices });
  const channel = getActiveChannel();
  if (!channel) redirect("/channels");

  const automation = getAutomation(channel.id);
  const snapshot = await ensureAnalyticsSnapshot(channel.id);
  const actions = listCoachActions(channel.id);
  const recommended = actions.filter((action) => action.status === "recommended");
  const applied = actions.filter((action) => action.status === "applied");
  const dismissedCount = actions.filter((action) => action.status === "dismissed").length;
  const featured = recommended[0];
  const rest = recommended.slice(1);
  const topVideo = snapshot?.topVideos[0];
  const tz = automation.timezone;

  return (
    <>
      <Flash flash={flash} />

      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="eyebrow">
            <span className="h-1.5 w-1.5 rounded-full bg-forest" aria-hidden="true" />
            Coach · {channel.title}
          </p>
          <h1 className="display mt-3 max-w-3xl text-[clamp(2.7rem,5vw,4.4rem)]">
            A smarter channel, one experiment at a time.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft sm:text-[15px]">
            The coach reads your analytics, names the biggest gap and prepares the fix in
            plain language. Approve a suggestion to update autopilot or queue a test video.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <span className="chip chip-gray">
            {recommended.length} open suggestion{recommended.length === 1 ? "" : "s"}
          </span>
          <Link href="/analytics" className="btn btn-ghost">
            View analytics
            <ArrowUpRight size={15} />
          </Link>
        </div>
      </header>

      <div className="mt-7 grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          {recommended.length === 0 ? (
            <section className="card-dark relative overflow-hidden p-6 sm:p-8">
              <div
                className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full border-[28px] border-lime/10"
                aria-hidden="true"
              />
              <div className="relative z-10 max-w-2xl">
                <p className="eyebrow text-white/45">Coach</p>
                <h2 className="display mt-3 text-[clamp(2.2rem,4vw,3.2rem)] leading-[1.02] text-white">
                  No open suggestions right now.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-white/60">
                  {applied.length > 0
                    ? "The last round of changes is in motion. The coach will add a new action after the next analytics sync once it has something useful to say."
                    : "The coach needs a little more data before it can make a useful call. Keep autopilot running and check back after the next sync."}
                </p>
                <div className="mt-6 flex flex-wrap gap-2.5">
                  <Link href="/pipeline" className="btn btn-lime">
                    Open pipeline
                    <ArrowRight size={15} />
                  </Link>
                  <Link href="/analytics" className="btn btn-ghost-light">
                    See the numbers
                  </Link>
                </div>
              </div>
            </section>
          ) : (
            <>
              {featured ? (
                <section className="card-dark relative overflow-hidden p-6 sm:p-8">
                  <div
                    className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full border-[30px] border-lime/10"
                    aria-hidden="true"
                  />
                  <div
                    className="pointer-events-none absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-lime/[0.06] blur-2xl"
                    aria-hidden="true"
                  />
                  <div className="relative z-10">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="eyebrow text-white/45">
                        <Sparkles size={13} className="text-lime" />
                        This week&apos;s focus
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="chip border border-white/10 bg-white/[0.07] text-white/70">
                          {coachKindLabel(featured.kind)}
                        </span>
                        <span className="chip chip-lime">{featured.impact}</span>
                      </div>
                    </div>

                    <h2 className="display mt-4 max-w-3xl text-[clamp(2.2rem,3.7vw,3.3rem)] leading-[1.02] text-white">
                      {featured.title}
                    </h2>
                    <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/65">
                      {featured.description}
                    </p>

                    <div className="mt-5 flex max-w-2xl items-start gap-2.5 rounded-[20px] border border-white/10 bg-black/15 p-4 text-[13px] leading-relaxed text-white/65">
                      <Lightbulb size={16} className="mt-0.5 shrink-0 text-lime" />
                      <p>
                        <span className="font-semibold text-white/90">Why now: </span>
                        {featured.rationale}
                      </p>
                    </div>

                    <div className="mt-6 flex flex-col gap-2.5">
                      <ActionButtons action={featured} tone="dark" />
                      <p className="text-[11px] leading-relaxed text-white/35">
                        {featured.kind === "experiment"
                          ? "Approving adds a video to the queue and starts rendering right away."
                          : featured.kind === "seo"
                            ? "Marking this complete records it in the experiment log."
                            : "Approving changes the automation setting immediately. You can edit it again in Pipeline."}
                      </p>
                    </div>
                  </div>
                </section>
              ) : null}

              {rest.length > 0 ? (
                <div className="mt-4 space-y-3">
                  {rest.map((action) => (
                    <article key={action.id} className="card p-5 sm:p-6">
                      <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={KIND_CHIP[action.kind] ?? "chip chip-gray"}>
                              {coachKindLabel(action.kind)}
                            </span>
                            <span className="chip chip-gray">{action.impact}</span>
                          </div>
                          <h3 className="mt-3 font-display text-[1.65rem] leading-[1.1] tracking-[-0.025em]">
                            {action.title}
                          </h3>
                          <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-ink-soft">
                            {action.description}
                          </p>
                          <div className="mt-4 flex max-w-2xl items-start gap-3 border-l-2 border-lime pl-3.5">
                            <p className="text-xs leading-relaxed text-muted">
                              <span className="font-semibold text-ink-soft">Why: </span>
                              {action.rationale}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0 lg:pt-1">
                          <ActionButtons action={action} />
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : null}
            </>
          )}

          {applied.length > 0 ? (
            <section className="card mt-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="eyebrow">Experiment log</p>
                  <h2 className="display mt-1.5 text-[1.85rem]">What the coach already changed</h2>
                </div>
                <span className="chip chip-green">{applied.length} applied</span>
              </div>

              <ul className="mt-4">
                {applied.map((action) => (
                  <li
                    key={action.id}
                    className="flex items-start gap-3.5 border-t border-line py-4 first:border-t-0 first:pt-0 last:pb-0"
                  >
                    <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-lime-soft text-forest">
                      <CircleCheck size={15} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[13px] font-semibold tracking-[-0.01em]">
                          {action.title}
                        </p>
                        <span className="chip chip-gray">{coachKindLabel(action.kind)}</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-muted">
                        {action.description}
                      </p>
                      <p className="mt-1.5 text-[10px] font-medium uppercase tracking-[0.1em] text-muted">
                        Applied {action.appliedAt ? formatDateTimeLocal(action.appliedAt, tz) : "recently"}
                        <span className="mx-1.5 opacity-40">·</span>
                        {action.impact}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>

              {dismissedCount > 0 ? (
                <p className="mt-4 text-[11px] text-muted">
                  {dismissedCount} dismissed suggestion{dismissedCount === 1 ? "" : "s"} hidden from this list.
                </p>
              ) : null}
            </section>
          ) : null}
        </div>

        <aside className="min-w-0 space-y-4">
          <section className="card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Snapshot</p>
                <h2 className="display mt-1.5 text-[1.7rem]">What the coach sees</h2>
              </div>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-lime-soft text-forest">
                <BarChart3 size={18} />
              </span>
            </div>

            {snapshot ? (
              <>
                <p className="mt-2 text-[11px] text-muted">
                  Last {snapshot.period.days} days · live from YouTube
                </p>

                <div className="mt-4 grid grid-cols-3 gap-2">
                  <div className="rounded-2xl bg-[#f8f6f0] px-3 py-3">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-[#e7f3dc] text-[#2f7d59]">
                      <Eye size={13} />
                    </span>
                    <p className="mt-2.5 text-[1.25rem] font-semibold leading-none tabular-nums tracking-[-0.02em]">
                      {formatCompact(snapshot.totals.views)}
                    </p>
                    <p className="mt-1 text-[10px] text-muted">views</p>
                  </div>
                  <div className="rounded-2xl bg-[#f8f6f0] px-3 py-3">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-amber-soft text-[#946316]">
                      <Clock3 size={13} />
                    </span>
                    <p className="mt-2.5 text-[1.25rem] font-semibold leading-none tabular-nums tracking-[-0.02em]">
                      {snapshot.totals.avgViewPercentage.toFixed(0)}%
                    </p>
                    <p className="mt-1 text-[10px] text-muted">avg. viewed</p>
                  </div>
                  <div className="rounded-2xl bg-[#f8f6f0] px-3 py-3">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-sky-soft text-[#3f63ad]">
                      <Users size={13} />
                    </span>
                    <p className="mt-2.5 text-[1.25rem] font-semibold leading-none tabular-nums tracking-[-0.02em]">
                      {signedNumber(
                        snapshot.totals.subscribersGained - snapshot.totals.subscribersLost,
                      )}
                    </p>
                    <p className="mt-1 text-[10px] text-muted">net subs</p>
                  </div>
                </div>

                {topVideo ? (
                  <div className="mt-4 rounded-[20px] border border-line bg-[#fbf9f4] p-4">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted">
                      Top performer
                    </p>
                    <p className="mt-1.5 line-clamp-2 font-display text-[1.25rem] leading-[1.12] tracking-[-0.02em]">
                      {topVideo.title}
                    </p>
                    <p className="mt-1.5 text-[11px] text-muted">
                      {formatCompact(topVideo.views)} views
                      <span className="mx-1.5 opacity-40">·</span>
                      {topVideo.avgViewPercentage.toFixed(1)}% viewed
                    </p>
                  </div>
                ) : (
                  <p className="mt-4 rounded-2xl border border-dashed border-line-strong px-4 py-5 text-xs leading-relaxed text-muted">
                    No video has collected views in this window yet.
                  </p>
                )}
              </>
            ) : (
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Analytics are not available for this channel yet. The snapshot will appear
                after the next successful sync.
              </p>
            )}

            <div className="mt-5 border-t border-line pt-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.13em] text-muted">
                  Autopilot hand-off
                </p>
                <Link
                  href="/pipeline"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-forest"
                >
                  Adjust
                  <ArrowUpRight size={12} />
                </Link>
              </div>
              <dl className="mt-3 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-muted">Focus keyword</dt>
                  <dd className="text-right font-medium">
                    {automation.focusKeyword || "Not set"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-muted">Format</dt>
                  <dd className="text-right font-medium">
                    {automation.videoFormat === "short" ? "Shorts · 9:16" : "Long-form · 16:9"}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-muted">Rhythm</dt>
                  <dd className="text-right font-medium">
                    {automation.publishDays.length * automation.publishTimes.length}× / week · {automation.publishTimes.join(", ")}
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">The loop</p>
                <h2 className="display mt-1.5 text-[1.7rem]">How it keeps improving</h2>
              </div>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-coral-soft text-[#b85138]">
                <TrendingUp size={18} />
              </span>
            </div>
            <ol className="mt-5 space-y-4">
              {LOOP_STEPS.map((step, index) => {
                const Icon = step.icon;
                return (
                  <li key={step.title} className="flex gap-3.5">
                    <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-[#fbf9f4] text-forest">
                      <Icon size={14} />
                      <span className="absolute -left-0.5 -top-0.5 grid h-4 w-4 place-items-center rounded-full bg-ink text-[8px] font-bold text-white">
                        {index + 1}
                      </span>
                    </span>
                    <div>
                      <p className="text-[13px] font-semibold">{step.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted">{step.copy}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>

          <section className="card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Guardrails</p>
                <h2 className="display mt-1.5 text-[1.7rem]">Safe by default</h2>
              </div>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-lime-soft text-forest">
                <ShieldCheck size={18} />
              </span>
            </div>
            <ul className="mt-4 space-y-3">
              {GUARDRAILS.map((guardrail) => (
                <li key={guardrail} className="flex items-start gap-2.5 text-xs leading-relaxed text-ink-soft">
                  <CircleCheck size={14} className="mt-0.5 shrink-0 text-forest" />
                  <span>{guardrail}</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </>
  );
}
